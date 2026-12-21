// =====================================================================================
// PAROU.PT — Comprovativo de atraso
//
// Quem chegou tarde por causa do autocarro escolhe o dia (até 7 dias para trás), a partida (linha, paragem, hora do
// horário) e, se quiser, a paragem onde saiu, e recebe uma página com um código (parou.pt/comprovativo/<id>) que mostra
// quando esse autocarro passou de facto e quando chegou à paragem onde saiu, tirado das posições em direto que o operador
// publica e que a PAROU grava. A página diz só o que os dados mostram: sem gravação nessa hora, não há comprovativo; sem
// o autocarro nos dados, diz «não há registo de ter passado» (prova indireta, marcada como tal), nunca «não passou», e só
// quando outros autocarros da linha foram registados na mesma paragem e o horário desse dia bate com o registado.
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
import { horarioDoDia, viagensDoDia, viagemParecida } from './horarioDoDia';
import { paginaPrivada } from './seo/paginas';
import { html, nomeBonito } from './seo/texto';

const PASTA = process.env.PAROU_DATA_DIR || '/tmp/parou-dados';
const FICH_DB = path.join(PASTA, 'comprovativos.db');
const SCRIPT = process.env.PAROU_COMPROVATIVO_SCRIPT || '/opt/parou/servidor/pontualidade/comprovativo.py';
const ZONA = 'Europe/Lisbon';
/** Até quantos dias para trás se pode pedir (as posições em bruto guardam-se mais tempo) */
export const JANELA_PASSADO_DIAS = 7;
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
  horarios?: number[];
  vizinhos?: number;
  destino?: Chegada | null;
  destino_seguinte?: Chegada | null;
}

export interface Chegada { estado: 'chegou' | 'sem_registo' | 'cedo'; passa?: number; atraso_s?: number; previsto: number | null }

export interface Comprovativo {
  id: string;
  fonte: Fonte;
  operador: string;
  linha: string;
  destino: string;
  paragem: string;
  previsto: number;
  /** Dia cujo horário a base já não tinha: a hora do horário é a que o operador transmitiu para este autocarro */
  registada?: boolean;
  /** Paragem onde a pessoa saiu (opcional) */
  saida?: { nome: string; previsto?: number | null } | null;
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
export function calcularProva(fonte: Fonte, linha: string, paragem: string, previsto: number, saida?: { paragem: string; previsto?: number }): Promise<Prova> {
  return new Promise((resolve) => {
    if (!fs.existsSync(SCRIPT)) return resolve({ estado: 'erro', motivo: 'indisponível' });
    const args = ['-n', '10', 'python3', SCRIPT, '--fonte', fonte, '--linha', linha, '--paragem', paragem, '--previsto', String(previsto)];
    if (saida) { args.push('--destino', saida.paragem); if (typeof saida.previsto === 'number') args.push('--previsto-destino', String(saida.previsto)); }
    execFile('nice', args,
      { timeout: 45_000, maxBuffer: 1 << 16, env: { ...process.env } }, (err, out) => {
        try {
          const p = JSON.parse(String(out || '').trim().split('\n').pop() || '{}');
          if (p && ['passou', 'nao_passou', 'sem_dados'].includes(p.estado)) return resolve(p as Prova);
        } catch { /* sai abaixo */ }
        resolve({ estado: 'erro', motivo: err ? 'falhou' : 'resposta inválida' });
      });
  });
}

/** Autocarros registados nesse dia nesta paragem (para os dias cujo horário a base já não tem) */
export function listarRegistadas(fonte: Fonte, linha: string, paragem: string, data: string): Promise<Array<{ s: number; passa: number }> | null> {
  return new Promise((resolve) => {
    if (!fs.existsSync(SCRIPT)) return resolve(null);
    execFile('nice', ['-n', '10', 'python3', SCRIPT, '--fonte', fonte, '--linha', linha, '--paragem', paragem, '--listar', data],
      { timeout: 45_000, maxBuffer: 1 << 20, env: { ...process.env } }, (_err, out) => {
        try {
          const j = JSON.parse(String(out || '').trim().split('\n').pop() || '{}');
          if (Array.isArray(j?.partidas)) return resolve(j.partidas);
        } catch { /* sai abaixo */ }
        resolve(null);
      });
  });
}

/** Hora (HH:MM, Lisboa) de um instante em segundos */
export const horaLisboa = (s: number) => DateTime.fromSeconds(s, { zone: ZONA }).toFormat('HH:mm');

/** Base das horas do GTFS desse dia: meio-dia menos 12 h (nos dias de mudança de hora não é a meia-noite) */
export const baseGtfs = (dia: DateTime): number => Math.trunc(dia.setZone(ZONA).startOf('day').set({ hour: 12 }).toSeconds()) - 12 * 3600;

/** Dia pedido (AAAA-MM-DD) de hoje até JANELA_PASSADO_DIAS para trás; senão null */
export function diaDoComprovativo(texto: unknown, agora = DateTime.now().setZone(ZONA)): DateTime | null {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const d = DateTime.fromISO(texto, { zone: ZONA }).startOf('day');
  if (!d.isValid) return null;
  const dias = Math.round(agora.startOf('day').diff(d, 'days').days);
  return dias >= 0 && dias <= JANELA_PASSADO_DIAS ? d : null;
}

/** Um horário registado bate com o horário que a PAROU tem para esse dia? (a CM muda de horário a meio da semana) */
export function horarioConfirmado(registados: number[], doHorario: number[]): boolean {
  if (registados.length < 2) return true;
  const bate = registados.filter((h) => doHorario.some((x) => Math.abs(x - h) <= 90)).length;
  return bate / registados.length >= 0.6;
}

interface Pedido { linhaId: string; paragemId: string; viagem?: string; sentido: number; dia: DateTime; fonte: Fonte }
function lerPedido(o: any): Pedido | string {
  const linhaId = String(o?.linha || '').slice(0, 200);
  const paragemId = String(o?.paragem || '').slice(0, 200);
  const viagem = o?.viagem ? String(o.viagem).slice(0, 200) : undefined;
  const sentido = Math.min(9, Math.max(0, Math.trunc(Number(o?.sentido) || 0)));
  const fonte = fonteDaLinha(linhaId);
  if (!fonte) return 'Este operador ainda não publica a passagem em cada paragem.';
  const dia = diaDoComprovativo(o?.data);
  if (!paragemId || !dia) return `Escolhe um dia entre hoje e há ${JANELA_PASSADO_DIAS} dias.`;
  return { linhaId, paragemId, viagem, sentido, dia, fonte };
}

/** Código da linha nos dados gravados (CM: o número da linha; TUB: o código da linha) */
function linhaGravada(p: Pedido): string {
  const rr = getDatabase().prepare('SELECT COALESCE(route_short_name, route_id) AS n FROM routes WHERE route_id = ?').get(p.linhaId) as { n: string } | undefined;
  return p.fonte === 'cm' ? String(rr?.n || semPrefixo(p.linhaId)).replace(/^(\[[^\]]*\])+/, '') : semPrefixo(p.linhaId);
}

/** O horário que a base tem para esse dia (vazio = já não o tem: dias antigos) */
function horarioDaBase(p: Pedido) {
  const h = horarioDoDia(p.linhaId, p.paragemId, p.sentido, p.dia, p.viagem);
  return h.previsto ? [] : h.partidas;
}

const nomeDaParagem = (id: string): string => {
  const db = getDatabase();
  const r = (db.prepare('SELECT stop_name AS n FROM stops WHERE stop_id = ?').get(id) as { n: string } | undefined)
    || (/^cmh:/.test(id) ? (db.prepare('SELECT stop_name AS n FROM stops WHERE stop_id = ?').get(id.replace(/^cmh:/, 'cm:')) as { n: string } | undefined) : undefined);
  return nomeBonito(String(r?.n || semPrefixo(id)));
};

/** As paragens depois desta na viagem dessa partida (onde a pessoa pode ter saído) */
function paragensSeguintes(p: Pedido, s: number, registada = false): Array<{ id: string; nome: string; s: number }> | null {
  const v = viagensDoDia(p.linhaId, p.paragemId, p.sentido, p.dia, p.viagem).find((x) => x.s === s)
    || (registada ? viagemParecida(p.linhaId, p.paragemId, p.sentido, p.viagem, s) : null);
  if (!v) return null;
  const linhas = getDatabase().prepare(`SELECT stop_id AS id, COALESCE(arrival_secs, departure_secs) AS s FROM stop_times
    WHERE trip_id = ? AND stop_sequence > ? ORDER BY stop_sequence`).all(v.t, v.seq) as Array<{ id: string; s: number }>;
  return linhas.filter((x) => Number.isFinite(x.s)).map((x) => ({ id: x.id, nome: nomeDaParagem(x.id), s: x.s }));
}

export function registarRotasComprovativo(app: Express) {
  const chaveDe = (req: Request) => 'compr:' + crypto.createHmac('sha256', SAL).update(ipDe(req)).digest('hex').slice(0, 16);

  // Partidas desse dia nesta paragem (até 7 dias para trás; hoje, só as que já deviam ter passado)
  app.get('/api/comprovativo/partidas', async (req: Request, res: Response) => {
    if (!dentroDoLimite(chaveDe(req) + ':ver', 60, 60_000)) return res.status(429).json({ ok: false });
    const p = lerPedido(req.query);
    if (typeof p === 'string') return res.status(400).json({ ok: false, erro: p });
    try {
      const agora = DateTime.now().setZone(ZONA);
      const hoje = p.dia.hasSame(agora, 'day');
      const tabela = horarioDaBase(p);
      res.setHeader('Cache-Control', 'private, max-age=60');
      if (tabela.length || hoje) {
        const limite = hoje ? Math.trunc(agora.toSeconds()) - baseGtfs(p.dia) : Infinity;
        return res.json({ ok: true, partidas: tabela.filter((x) => x.s <= limite).map((x) => ({ s: x.s, hora: x.hora, destino: x.destino })) });
      }
      // Dia antigo cujo horário a base já não tem: os autocarros que a PAROU registou nessa paragem (horário do operador)
      if (!dentroDoLimite(chaveDe(req) + ':listar', 10, 60_000)) return res.status(429).json({ ok: false });
      if (emCurso >= 2) return res.status(503).json({ ok: false, erro: 'Muitos pedidos ao mesmo tempo. Tenta daqui a pouco.' });
      emCurso++;
      try {
        const lista = await listarRegistadas(p.fonte, linhaGravada(p), semPrefixo(p.paragemId), p.dia.toISODate() || '');
        if (!lista) return res.status(503).json({ ok: false, erro: 'Não foi possível consultar os dados agora. Tenta daqui a pouco.' });
        return res.json({ ok: true, registadas: true, partidas: lista.map((x) => ({ s: x.s, hora: horaLisboa(baseGtfs(p.dia) + x.s), destino: '' })) });
      } finally {
        emCurso--;
      }
    } catch {
      return res.status(503).json({ ok: false, erro: 'Horários a carregar. Tenta daqui a pouco.' });
    }
  });

  // Paragens onde a pessoa pode ter saído (as seguintes na viagem dessa partida)
  app.get('/api/comprovativo/paragens', (req: Request, res: Response) => {
    if (!dentroDoLimite(chaveDe(req) + ':ver', 60, 60_000)) return res.status(429).json({ ok: false });
    const p = lerPedido(req.query);
    if (typeof p === 'string') return res.status(400).json({ ok: false, erro: p });
    try {
      const registada = req.query.registada === '1';
      const lista = paragensSeguintes(p, Math.trunc(Number(req.query.s)), registada);
      if (!lista) return res.status(404).json({ ok: false, erro: 'Essa partida não está no horário desse dia.' });
      // de uma partida registada (dia sem horário na base), a hora prevista de chegada é a do operador: não se mostra
      return res.json({ ok: true, paragens: lista.map((x) => ({ id: x.id, nome: x.nome, hora: registada ? '' : horaLisboa(baseGtfs(p.dia) + x.s) })) });
    } catch {
      return res.status(503).json({ ok: false, erro: 'Horários a carregar. Tenta daqui a pouco.' });
    }
  });

  app.post('/api/comprovativo', async (req: Request, res: Response) => {
    const chave = chaveDe(req);
    if (!dentroDoLimite(chave, 10, 60_000) || !dentroDoLimite(chave + ':dia', 40, 86400_000)) {
      return res.status(429).json({ ok: false, erro: 'Demasiados pedidos. Tenta daqui a pouco.' });
    }
    const b = req.body || {};
    const p = lerPedido(b);
    if (typeof p === 'string') return res.status(400).json({ ok: false, erro: p });
    const s = Math.trunc(Number(b.s));
    if (!Number.isFinite(s) || s < 0 || s > 36 * 3600) return res.status(400).json({ ok: false, erro: 'Pedido inválido.' });
    const meiaNoite = baseGtfs(p.dia);
    const previsto = meiaNoite + s;
    const agora = Math.trunc(Date.now() / 1000);
    if (previsto > agora) return res.status(400).json({ ok: false, erro: 'Essa partida ainda não chegou à hora.' });
    // A partida tem de existir no horário desse dia (nada de horas inventadas); a paragem onde saiu, nessa viagem.
    // Dias antigos cujo horário a base já não tem: só autocarros registados nesse dia (o script confirma) e só «passou».
    let destino = '';
    let tabela: number[] = [];
    let registada = false;
    let saida: { id: string; nome: string; previsto?: number } | null = null;
    try {
      const partidas = horarioDaBase(p);
      const hoje = p.dia.hasSame(DateTime.now().setZone(ZONA), 'day');
      registada = !partidas.length && !hoje;
      const x = partidas.find((y) => y.s === s);
      if (!x && !registada) return res.status(400).json({ ok: false, erro: 'Essa partida não está no horário desse dia.' });
      destino = x?.destino || '';
      tabela = partidas.map((y) => meiaNoite + y.s);
      if (b.saida) {
        const seguinte = paragensSeguintes(p, s, registada)?.find((y) => y.id === String(b.saida));
        if (!seguinte) return res.status(400).json({ ok: false, erro: 'Essa paragem não fica depois desta nessa viagem.' });
        saida = { id: seguinte.id, nome: seguinte.nome, previsto: registada ? undefined : meiaNoite + seguinte.s };
      }
    } catch {
      return res.status(503).json({ ok: false, erro: 'Horários a carregar. Tenta daqui a pouco.' });
    }
    if (emCurso >= 2) return res.status(503).json({ ok: false, erro: 'Muitos pedidos ao mesmo tempo. Tenta daqui a pouco.' });
    emCurso++;
    try {
      // dia sem horário na base: a hora tem de ser a de um autocarro registado nesse dia (nada de horas inventadas)
      if (registada) {
        const lista = await listarRegistadas(p.fonte, linhaGravada(p), semPrefixo(p.paragemId), p.dia.toISODate() || '');
        if (!lista) return res.status(503).json({ ok: false, erro: 'Não foi possível consultar os dados agora. Tenta daqui a pouco.' });
        if (!lista.some((x) => x.s === s)) return res.status(400).json({ ok: false, erro: 'Essa hora não é a de nenhum autocarro registado nesse dia.' });
      }
      const prova = await calcularProva(p.fonte, linhaGravada(p), semPrefixo(p.paragemId), previsto, saida ? { paragem: semPrefixo(saida.id), previsto: saida.previsto } : undefined);
      if (prova.estado === 'erro') return res.status(503).json({ ok: false, erro: 'Não foi possível consultar os dados agora. Tenta daqui a pouco.' });
      // «Sem registo» só se o horário que temos para esse dia bate com os autocarros registados (e nunca sem horário)
      const semConfirmar = prova.estado === 'nao_passou' && (registada || !horarioConfirmado(prova.horarios || [], tabela));
      if (prova.estado === 'sem_dados' || semConfirmar) {
        const cedo = agora < previsto + ESPERA_MIN_S;
        return res.status(200).json({ ok: false, semDados: true, erro: cedo
          ? 'Ainda é cedo: espera uns minutos depois da hora para o autocarro aparecer nos dados.'
          : semConfirmar ? 'Os autocarros registados nesse dia não batem com o horário que temos: não dá para provar que esse não passou.'
          : 'Não há dados em direto suficientes desta linha nessa hora para fazer um comprovativo.' });
      }
      const rr = getDatabase().prepare('SELECT COALESCE(route_short_name, route_id) AS n FROM routes WHERE route_id = ?').get(p.linhaId) as { n: string } | undefined;
      const chegadaPrevista = prova.estado === 'passou' ? prova.destino?.previsto : prova.destino_seguinte?.previsto;
      const c: Comprovativo = {
        id: novoId(), fonte: p.fonte, operador: OPERADOR[p.fonte], linha: String(rr?.n || semPrefixo(p.linhaId)).replace(/^(\[[^\]]*\])+/, ''), destino: nomeBonito(destino),
        paragem: nomeDaParagem(p.paragemId), previsto, registada,
        saida: saida ? { nome: saida.nome, previsto: saida.previsto ?? chegadaPrevista ?? null } : null, prova: {
          estado: prova.estado, passa: prova.passa, atraso_s: prova.atraso_s, seguinte: prova.seguinte || null, anterior: prova.anterior || null,
          vizinhos: prova.vizinhos, destino: prova.destino || null, destino_seguinte: prova.destino_seguinte || null,
        }, criado: Date.now(),
      };
      base().prepare('INSERT INTO comprovativos (id, dados, criado) VALUES (?, ?, ?)').run(c.id, JSON.stringify(c), c.criado);
      return res.status(201).json({ ok: true, id: c.id, url: `/comprovativo/${c.id}`, comprovativo: c });
    } catch (err: any) {
      console.error('[Comprovativo] Erro:', String(err?.message || err).slice(0, 200));
      return res.status(500).json({ ok: false, erro: 'Não foi possível fazer o comprovativo agora. Tenta daqui a pouco.' });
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

const minDe = (seg: number) => Math.round(seg / 60);
function quanto(min: number, depois: string, antes: string): string {
  if (min >= 2) return `${min} min ${depois}`;
  if (min <= -2) return `${-min} min ${antes}`;
  return 'à hora prevista';
}

/** Frase principal do comprovativo (o mesmo texto na app e na página) */
export function fraseComprovativo(c: Pick<Comprovativo, 'linha' | 'previsto' | 'prova' | 'saida'>): string {
  const h = horaLisboa(c.previsto);
  const p = c.prova;
  const saida = c.saida?.nome;
  if (p.estado === 'passou' && typeof p.passa === 'number') {
    const min = minDe(p.passa - c.previsto);
    let f = `O autocarro da linha ${c.linha} das ${h} passou às ${horaLisboa(p.passa)}${min >= 2 || min <= -2 ? `, ${quanto(min, 'atrasado', 'antes da hora')}` : ', à hora prevista'}.`;
    if (saida && p.destino?.estado === 'chegou' && typeof p.destino.passa === 'number' && typeof p.destino.previsto === 'number') {
      const mc = minDe(p.destino.passa - p.destino.previsto);
      f += ` Chegou a ${saida} às ${horaLisboa(p.destino.passa)}, ${mc >= 2 ? `${mc} min depois da hora prevista (${horaLisboa(p.destino.previsto)})` : mc <= -2 ? `${-mc} min antes da hora prevista (${horaLisboa(p.destino.previsto)})` : `à hora prevista (${horaLisboa(p.destino.previsto)})`}.`;
    }
    return f;
  }
  let f = `Não há registo de o autocarro da linha ${c.linha} das ${h} ter passado nesta paragem.`;
  if (p.seguinte) f += ` O primeiro autocarro desta linha que passou depois foi às ${horaLisboa(p.seguinte.passa)}.`;
  const ds = p.destino_seguinte;
  if (saida && ds?.estado === 'chegou' && typeof ds.passa === 'number' && typeof ds.previsto === 'number') {
    f += ` Esse chegou a ${saida} às ${horaLisboa(ds.passa)}, ${minDe(ds.passa - ds.previsto)} min depois da hora prevista do das ${h} (${horaLisboa(ds.previsto)}).`;
  }
  return f;
}

/** Atraso que mais interessa: à chegada, se houver; senão à passagem na paragem. null = sem registo */
export function atrasoPrincipal(c: Pick<Comprovativo, 'previsto' | 'prova' | 'saida'>): { min: number; chegada: boolean } | null {
  const p = c.prova;
  const d = p.estado === 'passou' ? p.destino : p.destino_seguinte;
  if (c.saida && d?.estado === 'chegou' && typeof d.passa === 'number' && typeof d.previsto === 'number') return { min: minDe(d.passa - d.previsto), chegada: true };
  if (p.estado === 'passou' && typeof p.passa === 'number') return { min: minDe(p.passa - c.previsto), chegada: false };
  return null;
}

// ------------------------------------------------------------ página (parou.pt/comprovativo/<id>)

const CSS_COMPROVATIVO = `
.compr{max-width:620px;margin:8px auto 0}.compr .selo{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#4A4A4A}
.compr h1{font-size:28px;margin:10px 0 6px}.compr .veredito{display:flex;align-items:baseline;gap:10px;margin:14px 0 4px}
.compr .veredito{flex-wrap:wrap}.compr .veredito b{font:800 56px/1 "Barlow Condensed",Barlow,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.01em;white-space:nowrap}@media(max-width:360px){.compr .veredito b{font-size:46px}}
.compr .veredito span{font-size:16px;color:#4A4A4A}.compr .veredito.fraco b{font-size:40px;color:#4A4A4A}.compr h1 .para{font-weight:500;color:#4A4A4A}
.compr .indireta{border:1px dashed #B8B8B4;border-radius:14px;padding:12px 14px;margin:0 0 16px;font-size:14px;line-height:1.5}.compr .indireta b{display:block;font-size:13px;letter-spacing:.04em;text-transform:uppercase}.compr .indireta p{margin:4px 0 0}.compr .frase{font-size:17px;line-height:1.5;margin:8px 0 18px;max-width:56ch}
.compr dl{display:grid;grid-template-columns:minmax(96px,38%) 1fr;gap:0;margin:0;border:1px solid #E6E6E3;border-radius:16px;overflow:hidden}
.compr dt,.compr dd{margin:0;padding:11px 14px;border-top:1px solid #E6E6E3}.compr dt{color:#4A4A4A;font-size:14px}.compr dd{font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
.compr dt:first-of-type,.compr dd:first-of-type{border-top:0}.compr .hora{font:700 19px/1.2 "Barlow Condensed",Barlow,sans-serif}
.compr .metodo{font-size:14px;color:#4A4A4A;line-height:1.55;margin:18px 0 0}.compr .codigo{margin:18px 0 0;padding:12px 14px;background:#F4F4F2;border-radius:12px;font-size:14px;overflow-wrap:anywhere}
.compr .codigo b{font-family:ui-monospace,Menlo,monospace;letter-spacing:.04em}.compr .acoes{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 0}
.compr .acoes button{font:inherit;border:0;cursor:pointer}
html[data-tema=escuro] .compr dl,html[data-tema=escuro] .compr dt,html[data-tema=escuro] .compr dd{border-color:#34343A}
html[data-tema=escuro] .compr .codigo{background:#26262B}html[data-tema=escuro] .compr dt,html[data-tema=escuro] .compr .selo,html[data-tema=escuro] .compr .veredito span,html[data-tema=escuro] .compr h1 .para{color:#B5B5BA}
html[data-tema=escuro] .compr .metodo,html[data-tema=escuro] .compr .frase{color:#D6D6DA}html[data-tema=escuro] .compr .veredito.fraco b{color:#C9C9CD}html[data-tema=escuro] .compr .indireta{border-color:#4A4A50}
html[data-tema=ambar] .compr .selo,html[data-tema=ambar] .compr dt,html[data-tema=ambar] .compr h1 .para{color:#5A3A22}html[data-tema=ambar] .compr .codigo,html[data-tema=porto] .compr .codigo{background:rgba(255,255,255,.6)}html[data-tema=ambar] .compr dl,html[data-tema=porto] .compr dl{background:rgba(255,255,255,.55)}
@media print{html,body{background:#fff!important;color:#111!important}header.topo,footer.rodape,.compr .acoes{display:none!important}main{padding-top:0}.compr dl{break-inside:avoid}}
`;

function linhaPassagem(rotulo: string, x?: { passa: number; horario: number } | null): string {
  if (!x) return '';
  return `<dt>${rotulo}</dt><dd>horário ${horaLisboa(x.horario)} · passou <span class="hora">${horaLisboa(x.passa)}</span></dd>`;
}

export function paginaComprovativo(c: Comprovativo): string {
  const dia = DateTime.fromSeconds(c.previsto, { zone: ZONA }).setLocale('pt-PT').toFormat("cccc, d 'de' LLLL 'de' yyyy");
  const p = c.prova;
  const principal = atrasoPrincipal(c);
  const onde = principal?.chegada ? 'à chegada' : 'na paragem';
  const veredito = principal === null
    ? `<div class="veredito fraco"><b>Sem registo</b><span>do autocarro das ${horaLisboa(c.previsto)}</span></div>`
    : principal.min >= 2 ? `<div class="veredito"><b>+${principal.min} min</b><span>de atraso ${onde}</span></div>`
    : principal.min <= -2 ? `<div class="veredito"><b>${principal.min} min</b><span>adiantado ${onde}</span></div>`
    : `<div class="veredito"><b>À hora</b><span>${onde}</span></div>`;
  const d = p.estado === 'passou' ? p.destino : p.destino_seguinte;
  const chegada = c.saida
    ? `<dt>Saída</dt><dd>${html(c.saida.nome)}</dd>${typeof c.saida.previsto === 'number' ? `<dt>Chegada prevista</dt><dd class="hora">${horaLisboa(c.saida.previsto)}</dd>` : ''}`
      + (d?.estado === 'chegou' && d.passa ? `<dt>${p.estado === 'passou' ? 'Chegou' : 'O seguinte chegou'}</dt><dd class="hora">${horaLisboa(d.passa)}</dd>`
        : `<dt>Chegada</dt><dd>sem registo</dd>`)
    : '';
  const criado = DateTime.fromMillis(c.criado, { zone: ZONA }).toFormat('dd/MM/yyyy HH:mm');
  const fraca = p.estado !== 'passou'
    ? `<div class="indireta" data-teste="prova-indireta"><b>Prova indireta</b><p>Nessa altura a PAROU registou ${p.vizinhos && p.vizinhos > 1 ? `${p.vizinhos} autocarros` : 'outro autocarro'} desta linha a passar nesta paragem, mas nenhum com o horário das ${horaLisboa(c.previsto)}. Isto mostra que a gravação estava a apanhar a linha; não prova que o autocarro não circulou: pode ter sido suprimido ou ter seguido sem enviar a posição.</p></div>`
    : '';
  const corpo = `<article class="compr" data-teste="comprovativo">
<span class="selo">Comprovativo de atraso · PAROU</span>
<h1>Linha ${html(c.linha)}${c.destino ? ` <span class="para">→ ${html(c.destino)}</span>` : ''}</h1>
${veredito}
<p class="frase">${html(fraseComprovativo(c))}</p>
${fraca}
<dl>
<dt>Dia</dt><dd>${html(dia.charAt(0).toUpperCase() + dia.slice(1))}</dd>
<dt>Operador</dt><dd>${html(c.operador)}</dd>
<dt>Paragem</dt><dd>${html(c.paragem)}</dd>
<dt>${c.registada ? 'Hora no horário (do operador)' : 'Hora no horário'}</dt><dd class="hora">${horaLisboa(c.previsto)}</dd>
${p.estado === 'passou' && p.passa ? `<dt>Passou na paragem</dt><dd class="hora">${horaLisboa(p.passa)}</dd>` : ''}
${chegada}
${linhaPassagem('Autocarro anterior', p.anterior)}
${linhaPassagem('Autocarro seguinte', p.seguinte)}
</dl>
<p class="metodo">Como se sabe: os autocarros da ${html(c.operador)} enviam a posição em direto e o operador publica-a. A PAROU grava essas posições e regista a hora a que cada autocarro esteve em cada paragem. As horas de passagem e de chegada acima são as desses registos. Os dados podem ter falhas do operador. Este comprovativo mostra o que fez o autocarro, não quem ia nele, e não é um documento oficial do operador.</p>
<p class="codigo">Código de verificação <b>${html(c.id)}</b> · emitido a ${criado}<br>Confirmar em <b>parou.pt/comprovativo/${html(c.id)}</b></p>
<div class="acoes"><a class="btn" id="pdf" href="/comprovativo/${html(c.id)}.pdf" download="comprovativo-${html(c.id)}.pdf">Guardar PDF</a><button type="button" class="btn claro" id="imprimir">Imprimir</button><button type="button" class="btn claro" id="partilhar">Partilhar</button><a class="btn claro" href="/">Abrir a PAROU</a></div>
</article><style>${CSS_COMPROVATIVO}</style>`;
  return paginaPrivada({
    titulo: `Comprovativo de atraso · Linha ${c.linha} · ${horaLisboa(c.previsto)}`,
    descricao: fraseComprovativo(c),
    caminho: `/comprovativo/${c.id}`,
    corpo,
    script: `(function(){var id=${JSON.stringify(c.id)};var pdf='/comprovativo/'+id+'.pdf';
document.getElementById('imprimir').addEventListener('click',function(){try{window.print()}catch(e){location.href=pdf}});
document.getElementById('partilhar').addEventListener('click',function(){
  var url=location.origin+'/comprovativo/'+id;
  fetch(pdf).then(function(r){return r.blob()}).then(function(b){
    var f=new File([b],'comprovativo-'+id+'.pdf',{type:'application/pdf'});
    if(navigator.canShare&&navigator.canShare({files:[f]}))return navigator.share({files:[f],title:'Comprovativo de atraso'});
    if(navigator.share)return navigator.share({title:'Comprovativo de atraso',url:url});
    location.href=pdf;
  }).catch(function(){location.href=pdf});
});
})()`,
  });
}

export function registarPaginaComprovativo(app: Express) {
  app.get('/comprovativo/:id.pdf', async (req: Request, res: Response) => {
    const c = lerComprovativo(String(req.params.id));
    res.setHeader('X-Robots-Tag', 'noindex');
    if (!c) return res.status(404).type('text').send('Comprovativo não encontrado');
    const { pdfDoComprovativo } = await import('./pdfComprovativo');
    const pdf = pdfDoComprovativo(c);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="comprovativo-${c.id}.pdf"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(pdf);
  });
  app.get('/comprovativo/:id', (req: Request, res: Response) => {
    const c = lerComprovativo(String(req.params.id));
    res.setHeader('X-Robots-Tag', 'noindex');
    if (!c) return res.status(404).type('html').send(paginaPrivada({ titulo: 'Comprovativo não encontrado · PAROU', descricao: 'Este código não corresponde a nenhum comprovativo.', caminho: req.path, corpo: '<h1>Comprovativo não encontrado</h1><p class="sub">Confirma o código. Os comprovativos ficam disponíveis durante cerca de um ano.</p>' }));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type('html').send(paginaComprovativo(c));
  });
}
