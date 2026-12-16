// =====================================================================================
// PAROU.PT — Comprovativo de atraso
//
// Quem chegou tarde por causa do autocarro escolhe a partida (linha, paragem, hora do horário) e recebe uma página com
// um código (parou.pt/comprovativo/<id>) que mostra quando esse autocarro passou de facto, tirado das posições em direto
// que o operador publica e que a PAROU grava. A página diz só o que os dados mostram: sem gravação nessa hora, não há
// comprovativo; sem o autocarro nos dados, diz «não há registo de ter passado», nunca «não passou».
//
// A prova é calculada noutro processo (pontualidade/comprovativo.py, no repositório dos dados), com prazo e no máximo
// dois ao mesmo tempo: nunca pesa na app. Só para operadores que publicam a passagem em cada paragem (Carris
// Metropolitana e TUB).
// =====================================================================================
import type { Express, Request, Response } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DateTime } from 'luxon';
import { dentroDoLimite, ipDe } from './limites';
import { getDatabase } from './db/gtfsDatabase';
import { horarioDoDia } from './horarioDoDia';
import { paginaPrivada } from './seo/paginas';
import { html, nomeBonito } from './seo/texto';

const PASTA = process.env.PAROU_DATA_DIR || '/tmp/parou-dados';
const FICH_DB = path.join(PASTA, 'comprovativos.db');
const SCRIPT = process.env.PAROU_COMPROVATIVO_SCRIPT || '/opt/parou/servidor/pontualidade/comprovativo.py';
const ZONA = 'Europe/Lisbon';
/** Até quando para trás se pode pedir (as posições em bruto guardam-se mais tempo, mas a prova serve para o próprio dia) */
export const JANELA_PASSADO_S = 12 * 3600;
/** O autocarro tem este tempo para passar antes de se poder dizer que não há registo dele */
export const ESPERA_MIN_S = 20 * 60;
const GUARDAR_DIAS = 400;
const SAL = crypto.randomBytes(16);
let emCurso = 0;

export type Fonte = 'cm' | 'tub';
const OPERADOR: Record<Fonte, string> = { cm: 'Carris Metropolitana', tub: 'TUB — Transportes Urbanos de Braga' };

/** Operador com prova por paragem a partir do código da linha da app (cm:…, cmh:…, tub_braga:…) */
export function fonteDaLinha(routeId: string): Fonte | null {
  const p = String(routeId || '').split(':')[0];
  if (p === 'cm' || p === 'cmh' || p === 'carris_metropolitana') return 'cm';
  if (p === 'tub_braga') return 'tub';
  return null;
}
const semPrefixo = (id: string) => String(id || '').replace(/^[^:]*:/, '');

export interface Prova {
  estado: 'passou' | 'nao_passou' | 'sem_dados' | 'erro';
  passa?: number;
  atraso_s?: number;
  seguinte?: { passa: number; horario: number } | null;
  anterior?: { passa: number; horario: number } | null;
  cobertura?: boolean;
  motivo?: string;
}

export interface Comprovativo {
  id: string;
  fonte: Fonte;
  operador: string;
  linha: string;
  destino: string;
  paragem: string;
  previsto: number;
  prova: Prova;
  criado: number;
}

let db: DatabaseSync | null = null;
function base(): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(PASTA, { recursive: true });
  db = new DatabaseSync(FICH_DB);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('CREATE TABLE IF NOT EXISTS comprovativos (id TEXT PRIMARY KEY, dados TEXT NOT NULL, criado INTEGER NOT NULL)');
  db.prepare('DELETE FROM comprovativos WHERE criado < ?').run(Date.now() - GUARDAR_DIAS * 86400_000);
  return db;
}

export function lerComprovativo(id: string): Comprovativo | null {
  if (!/^[a-z0-9]{12}$/.test(id)) return null;
  const r = base().prepare('SELECT dados FROM comprovativos WHERE id = ?').get(id) as { dados: string } | undefined;
  return r ? (JSON.parse(r.dados) as Comprovativo) : null;
}

function novoId(): string {
  const letras = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = crypto.randomBytes(12);
  return Array.from(b, (x) => letras[x % letras.length]).join('');
}

/** Corre o cálculo noutro processo, com prazo. Sem o script no servidor: indisponível. */
export function calcularProva(fonte: Fonte, linha: string, paragem: string, previsto: number): Promise<Prova> {
  return new Promise((resolve) => {
    if (!fs.existsSync(SCRIPT)) return resolve({ estado: 'erro', motivo: 'indisponível' });
    execFile('nice', ['-n', '10', 'python3', SCRIPT, '--fonte', fonte, '--linha', linha, '--paragem', paragem, '--previsto', String(previsto)],
      { timeout: 25_000, maxBuffer: 1 << 16, env: { ...process.env } }, (err, out) => {
        try {
          const p = JSON.parse(String(out || '').trim().split('\n').pop() || '{}');
          if (p && ['passou', 'nao_passou', 'sem_dados'].includes(p.estado)) return resolve(p as Prova);
        } catch { /* sai abaixo */ }
        resolve({ estado: 'erro', motivo: err ? 'falhou' : 'resposta inválida' });
      });
  });
}

/** Hora (HH:MM, Lisboa) de um instante em segundos */
export const horaLisboa = (s: number) => DateTime.fromSeconds(s, { zone: ZONA }).toFormat('HH:mm');

export function registarRotasComprovativo(app: Express) {
  app.post('/api/comprovativo', async (req: Request, res: Response) => {
    const chave = 'compr:' + crypto.createHmac('sha256', SAL).update(ipDe(req)).digest('hex').slice(0, 16);
    if (!dentroDoLimite(chave, 6, 60_000) || !dentroDoLimite(chave + ':dia', 40, 86400_000)) {
      return res.status(429).json({ ok: false, erro: 'Demasiados pedidos. Tenta daqui a pouco.' });
    }
    const b = req.body || {};
    const linhaId = String(b.linha || '').slice(0, 200);
    const paragemId = String(b.paragem || '').slice(0, 200);
    const viagem = b.viagem ? String(b.viagem).slice(0, 200) : undefined;
    const s = Math.trunc(Number(b.s));
    const data = DateTime.fromISO(String(b.data || ''), { zone: ZONA }).startOf('day');
    const fonte = fonteDaLinha(linhaId);
    if (!fonte) return res.status(400).json({ ok: false, erro: 'Este operador ainda não publica a passagem em cada paragem.' });
    if (!paragemId || !data.isValid || !Number.isFinite(s) || s < 0 || s > 36 * 3600) return res.status(400).json({ ok: false, erro: 'Pedido inválido.' });
    const previsto = Math.trunc(data.toSeconds() + s);
    const agora = Math.trunc(Date.now() / 1000);
    if (previsto > agora) return res.status(400).json({ ok: false, erro: 'Essa partida ainda não chegou à hora.' });
    if (previsto < agora - JANELA_PASSADO_S) return res.status(400).json({ ok: false, erro: 'Só dá para pedir nas 12 horas seguintes à partida.' });
    // A partida tem de existir no horário desse dia (nada de horas inventadas)
    let destino = '';
    try {
      const h = horarioDoDia(linhaId, paragemId, Math.min(9, Math.max(0, Math.trunc(Number(b.sentido) || 0))), data, viagem);
      const p = h.partidas.find((x) => x.s === s);
      if (!p || h.previsto) return res.status(400).json({ ok: false, erro: 'Essa partida não está no horário desse dia.' });
      destino = p.destino;
    } catch {
      return res.status(503).json({ ok: false, erro: 'Horários a carregar. Tenta daqui a pouco.' });
    }
    if (emCurso >= 2) return res.status(503).json({ ok: false, erro: 'Muitos pedidos ao mesmo tempo. Tenta daqui a pouco.' });
    emCurso++;
    let prova: Prova;
    try {
      const dbg = getDatabase();
      const rr = dbg.prepare('SELECT COALESCE(route_short_name, route_id) AS n FROM routes WHERE route_id = ?').get(linhaId) as { n: string } | undefined;
      const sp = dbg.prepare('SELECT stop_name AS n FROM stops WHERE stop_id = ?').get(paragemId) as { n: string } | undefined;
      const linhaRaw = fonte === 'cm' ? String(rr?.n || semPrefixo(linhaId)) : semPrefixo(linhaId);
      prova = await calcularProva(fonte, linhaRaw, semPrefixo(paragemId), previsto);
      if (prova.estado === 'erro') return res.status(503).json({ ok: false, erro: 'Não foi possível consultar os dados agora. Tenta daqui a pouco.' });
      if (prova.estado === 'sem_dados') {
        const cedo = agora < previsto + ESPERA_MIN_S;
        return res.status(200).json({ ok: false, semDados: true, erro: cedo
          ? 'Ainda é cedo: espera uns minutos depois da hora para o autocarro aparecer nos dados.'
          : 'O operador não enviou posições suficientes nessa hora para fazer um comprovativo.' });
      }
      const c: Comprovativo = {
        id: novoId(), fonte, operador: OPERADOR[fonte], linha: String(rr?.n || semPrefixo(linhaId)), destino: nomeBonito(destino),
        paragem: nomeBonito(String(sp?.n || semPrefixo(paragemId))), previsto, prova: {
          estado: prova.estado, passa: prova.passa, atraso_s: prova.atraso_s, seguinte: prova.seguinte || null, anterior: prova.anterior || null,
        }, criado: Date.now(),
      };
      base().prepare('INSERT INTO comprovativos (id, dados, criado) VALUES (?, ?, ?)').run(c.id, JSON.stringify(c), c.criado);
      return res.status(201).json({ ok: true, id: c.id, url: `/comprovativo/${c.id}`, comprovativo: c });
    } finally {
      emCurso--;
    }
  });

  app.get('/api/comprovativo/:id', (req: Request, res: Response) => {
    const c = lerComprovativo(String(req.params.id));
    if (!c) return res.status(404).json({ ok: false });
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({ ok: true, comprovativo: c });
  });
}

/** Frase principal do comprovativo (o mesmo texto na app e na página) */
export function fraseComprovativo(c: Pick<Comprovativo, 'linha' | 'previsto' | 'prova'>): string {
  const h = horaLisboa(c.previsto);
  const p = c.prova;
  if (p.estado === 'passou' && typeof p.passa === 'number') {
    const min = Math.round((p.passa - c.previsto) / 60);
    if (min >= 2) return `O autocarro da linha ${c.linha} das ${h} passou às ${horaLisboa(p.passa)}, com ${min} min de atraso.`;
    if (min <= -2) return `O autocarro da linha ${c.linha} das ${h} passou às ${horaLisboa(p.passa)}, ${-min} min antes da hora.`;
    return `O autocarro da linha ${c.linha} das ${h} passou às ${horaLisboa(p.passa)}, à hora prevista.`;
  }
  const seg = p.seguinte ? ` O autocarro seguinte desta linha passou às ${horaLisboa(p.seguinte.passa)}.` : '';
  return `Não há registo de o autocarro da linha ${c.linha} das ${h} ter passado nesta paragem.${seg}`;
}

// ------------------------------------------------------------ página (parou.pt/comprovativo/<id>)

const CSS_COMPROVATIVO = `
.compr{max-width:620px;margin:8px auto 0}.compr .selo{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#6B6B6B}
.compr h1{font-size:28px;margin:10px 0 6px}.compr .veredito{display:flex;align-items:baseline;gap:10px;margin:14px 0 4px}
.compr .veredito b{font:800 56px/1 "Barlow Condensed",Barlow,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.compr .veredito span{font-size:16px;color:#4A4A4A}.compr .frase{font-size:17px;line-height:1.5;margin:8px 0 18px;max-width:56ch}
.compr dl{display:grid;grid-template-columns:minmax(96px,38%) 1fr;gap:0;margin:0;border:1px solid #E6E6E3;border-radius:16px;overflow:hidden}
.compr dt,.compr dd{margin:0;padding:11px 14px;border-top:1px solid #E6E6E3}.compr dt{color:#6B6B6B;font-size:14px}.compr dd{font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
.compr dt:first-of-type,.compr dd:first-of-type{border-top:0}.compr .hora{font:700 19px/1.2 "Barlow Condensed",Barlow,sans-serif}
.compr .metodo{font-size:14px;color:#4A4A4A;line-height:1.55;margin:18px 0 0}.compr .codigo{margin:18px 0 0;padding:12px 14px;background:#F4F4F2;border-radius:12px;font-size:14px;overflow-wrap:anywhere}
.compr .codigo b{font-family:ui-monospace,Menlo,monospace;letter-spacing:.04em}.compr .acoes{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 0}
.compr .acoes button{font:inherit;border:0;cursor:pointer}
html[data-tema=escuro] .compr dl,html[data-tema=escuro] .compr dt,html[data-tema=escuro] .compr dd{border-color:#34343A}
html[data-tema=escuro] .compr .codigo{background:#26262B}html[data-tema=escuro] .compr dt,html[data-tema=escuro] .compr .selo,html[data-tema=escuro] .compr .veredito span{color:#B5B5BA}
html[data-tema=escuro] .compr .metodo,html[data-tema=escuro] .compr .frase{color:#D6D6DA}
html[data-tema=ambar] .compr .codigo,html[data-tema=porto] .compr .codigo{background:rgba(255,255,255,.6)}html[data-tema=ambar] .compr dl,html[data-tema=porto] .compr dl{background:rgba(255,255,255,.55)}
@media print{html,body{background:#fff!important;color:#111!important}header.topo,footer.rodape,.compr .acoes{display:none!important}main{padding-top:0}.compr dl{break-inside:avoid}}
`;

function linhaPassagem(rotulo: string, x?: { passa: number; horario: number } | null): string {
  if (!x) return '';
  return `<dt>${rotulo}</dt><dd>horário ${horaLisboa(x.horario)} · passou <span class="hora">${horaLisboa(x.passa)}</span></dd>`;
}

export function paginaComprovativo(c: Comprovativo): string {
  const dia = DateTime.fromSeconds(c.previsto, { zone: ZONA }).setLocale('pt-PT').toFormat("cccc, d 'de' LLLL 'de' yyyy");
  const p = c.prova;
  const min = p.estado === 'passou' && typeof p.passa === 'number' ? Math.round((p.passa - c.previsto) / 60) : null;
  const veredito = min === null
    ? `<div class="veredito"><b>Sem registo</b></div>`
    : min >= 2 ? `<div class="veredito"><b>+${min} min</b><span>de atraso</span></div>`
    : min <= -2 ? `<div class="veredito"><b>${min} min</b><span>adiantado</span></div>`
    : `<div class="veredito"><b>À hora</b></div>`;
  const criado = DateTime.fromMillis(c.criado, { zone: ZONA }).toFormat('dd/MM/yyyy HH:mm');
  const corpo = `<article class="compr" data-teste="comprovativo">
<span class="selo">Comprovativo de atraso · PAROU</span>
<h1>Linha ${html(c.linha)}${c.destino ? ` <span style="font-weight:500;color:#6B6B6B">→ ${html(c.destino)}</span>` : ''}</h1>
${veredito}
<p class="frase">${html(fraseComprovativo(c))}</p>
<dl>
<dt>Dia</dt><dd>${html(dia.charAt(0).toUpperCase() + dia.slice(1))}</dd>
<dt>Paragem</dt><dd>${html(c.paragem)}</dd>
<dt>Operador</dt><dd>${html(c.operador)}</dd>
<dt>Hora no horário</dt><dd class="hora">${horaLisboa(c.previsto)}</dd>
${p.estado === 'passou' && p.passa ? `<dt>Passou na paragem</dt><dd class="hora">${horaLisboa(p.passa)}</dd>` : ''}
${linhaPassagem('Autocarro anterior', p.anterior)}
${linhaPassagem('Autocarro seguinte', p.seguinte)}
</dl>
<p class="metodo">Como se sabe: os autocarros da ${html(c.operador)} enviam a posição em direto, e o próprio operador publica-a. A PAROU grava essas posições e regista a hora a que cada autocarro esteve nesta paragem. ${p.estado === 'passou' ? 'A hora de passagem acima é a desse registo.' : 'Nessa hora, a gravação estava a funcionar e não aparece nenhum autocarro com este horário a passar aqui. Pode ter sido suprimido, ou não ter enviado a posição.'} Os dados podem ter falhas do operador; este comprovativo não é um documento oficial do operador.</p>
<p class="codigo">Código de verificação <b>${html(c.id)}</b> · emitido a ${criado}<br>Confirmar em <b>parou.pt/comprovativo/${html(c.id)}</b></p>
<div class="acoes"><button type="button" class="btn" id="imprimir">Imprimir ou guardar em PDF</button><a class="btn claro" href="/">Abrir a PAROU</a></div>
</article><style>${CSS_COMPROVATIVO}</style>`;
  return paginaPrivada({
    titulo: `Comprovativo de atraso · Linha ${c.linha} · ${horaLisboa(c.previsto)}`,
    descricao: fraseComprovativo(c),
    caminho: `/comprovativo/${c.id}`,
    corpo,
    script: "document.getElementById('imprimir').addEventListener('click',function(){window.print()})",
  });
}

export function registarPaginaComprovativo(app: Express) {
  app.get('/comprovativo/:id', (req: Request, res: Response) => {
    const c = lerComprovativo(String(req.params.id));
    res.setHeader('X-Robots-Tag', 'noindex');
    if (!c) return res.status(404).type('html').send(paginaPrivada({ titulo: 'Comprovativo não encontrado · PAROU', descricao: 'Este código não corresponde a nenhum comprovativo.', caminho: req.path, corpo: '<h1>Comprovativo não encontrado</h1><p class="sub">Confirma o código. Os comprovativos ficam disponíveis durante cerca de um ano.</p>' }));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type('html').send(paginaComprovativo(c));
  });
}
