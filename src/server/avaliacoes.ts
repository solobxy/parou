// Avaliações da app (1 a 5 estrelas e uma opinião livre), pedidas pelo cartão src/components/CartaoAvaliacao.tsx.
// São anónimas: guarda-se a nota, o texto, o que falhou, a língua, de onde veio (site, app instalada, Android) e a versão cifrada do número
// de visita, só para a mesma pessoa não contar duas vezes. Não se guarda o IP nem a conta. Só a administração as lê.
import type { Express, Request, Response } from 'express';
import crypto from 'crypto';
import { base } from './comunidade/baseDados';
import { dentroDoLimite, ipDe } from './limites';
import { diasDeUso, COOKIE_SAIR } from './estatisticas';

const ORIGENS = new Set(['android', 'instalada', 'site']);
/** Botões de «O que falhou?», para quem dá 3 estrelas ou menos */
export const MOTIVOS = ['horarios', 'percursos', 'localizacao', 'lenta', 'outro'] as const;
/** O que a app fez antes de uma nota baixa (src/utils/rasto.ts): só estes tipos, texto curto e sem números que pareçam coordenadas */
const TIPOS_RASTO = new Set(['linha', 'paragem', 'percurso', 'sem_percurso', 'sem_partidas', 'pesquisa_vazia', 'demora', 'erro', 'gps']);
const DIAS_RASTO = 180;
export function limparContexto(c: any): string {
  const texto = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/-?\d+\.\d{3,}/g, '…').replace(/\S+@\S+/g, '…').replace(/\s+/g, ' ').trim().slice(0, n);
  const passos = (Array.isArray(c?.passos) ? c.passos : []).slice(-25)
    .filter((p: any) => p && TIPOS_RASTO.has(p.t) && Number.isFinite(p.ha) && p.ha >= 0)
    .map((p: any) => ({ t: p.t, x: texto(p.x, 100), ha: Math.min(4320, Math.round(p.ha)), ...(Number(p.n) > 1 ? { n: Math.min(999, Math.round(Number(p.n))) } : {}) }));
  const aparelho = texto(c?.aparelho, 60);
  return passos.length || aparelho ? JSON.stringify({ passos, aparelho }) : '';
}
const LINGUAS = /^[a-z]{2}$/;
const MAX_TEXTO = 800;
/** Uma resposta nova da mesma pessoa em menos de 20 dias corrige a anterior em vez de contar outra vez */
const JANELA_MS = 20 * 24 * 3600_000;

let pronta: unknown = null;
function bd() {
  const b = base();
  if (pronta !== b) {
    b.exec(`CREATE TABLE IF NOT EXISTS avaliacoes (
      id TEXT PRIMARY KEY, pessoa TEXT NOT NULL, criado INTEGER NOT NULL, estrelas INTEGER NOT NULL,
      texto TEXT NOT NULL DEFAULT '', lingua TEXT NOT NULL DEFAULT 'pt', origem TEXT NOT NULL DEFAULT 'site');
      CREATE INDEX IF NOT EXISTS avaliacoes_criado ON avaliacoes(criado);
      CREATE INDEX IF NOT EXISTS avaliacoes_pessoa ON avaliacoes(pessoa, criado);
      CREATE TABLE IF NOT EXISTS avaliacao_eventos (
        evento TEXT NOT NULL, pessoa TEXT NOT NULL, dia TEXT NOT NULL, PRIMARY KEY (evento, pessoa, dia)) WITHOUT ROWID;`);
    // coluna de 23/12/2026: as bases antigas não a têm
    if (!(b.prepare('PRAGMA table_info(avaliacoes)').all() as Array<{ name: string }>).some((c) => c.name === 'motivos')) b.exec("ALTER TABLE avaliacoes ADD COLUMN motivos TEXT NOT NULL DEFAULT ''");
    if (!(b.prepare('PRAGMA table_info(avaliacoes)').all() as Array<{ name: string }>).some((c) => c.name === 'contexto')) b.exec("ALTER TABLE avaliacoes ADD COLUMN contexto TEXT NOT NULL DEFAULT ''");
    pronta = b;
  }
  return b;
}

export function guardarAvaliacao(a: { pessoa: string; estrelas: number; texto?: string; motivos?: unknown; contexto?: unknown; lingua?: string; origem?: string }, agora = Date.now()): string {
  const b = bd();
  const texto = String(a.texto || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX_TEXTO);
  // Sem lista de motivos fica a que já lá estava; quem sobe para 4 ou 5 estrelas deixa de ter motivos
  const motivos = a.estrelas > 3 ? '' : Array.isArray(a.motivos) ? MOTIVOS.filter((m) => (a.motivos as unknown[]).includes(m)).join(',') : null;
  // undefined = não veio (fica o que lá está); null = a pessoa pediu para tirar; com 4 ou 5 estrelas não se guarda
  const contexto = a.estrelas > 3 || a.contexto === null ? '' : a.contexto === undefined ? null : limparContexto(a.contexto);
  b.prepare("UPDATE avaliacoes SET contexto = '' WHERE contexto <> '' AND criado < ?").run(agora - DIAS_RASTO * 24 * 3600_000);
  const lingua = LINGUAS.test(String(a.lingua)) ? String(a.lingua) : 'pt';
  const origem = ORIGENS.has(String(a.origem)) ? String(a.origem) : 'site';
  const ant = b.prepare('SELECT id FROM avaliacoes WHERE pessoa = ? AND criado > ? ORDER BY criado DESC LIMIT 1').get(a.pessoa, agora - JANELA_MS) as { id: string } | undefined;
  if (ant) {
    // O 1.º pedido leva só as estrelas; o 2.º junta o texto. Um pedido sem texto não apaga o que já lá está.
    b.prepare("UPDATE avaliacoes SET estrelas = ?, texto = CASE WHEN ? = '' THEN texto ELSE ? END, motivos = COALESCE(?, motivos), contexto = COALESCE(?, contexto) WHERE id = ?").run(a.estrelas, texto, texto, motivos, contexto, ant.id);
    return ant.id;
  }
  const id = crypto.randomUUID();
  b.prepare('INSERT INTO avaliacoes (id, pessoa, criado, estrelas, texto, lingua, origem, motivos, contexto) VALUES (?,?,?,?,?,?,?,?,?)').run(id, a.pessoa, agora, a.estrelas, texto, lingua, origem, motivos || '', contexto || '');
  return id;
}

/**
 * Quantas pessoas viram e fecharam o pedido, e quantas viram e tocaram em «Apoiar». Só a versão cifrada do número de visita e o
 * dia: uma pessoa conta uma vez, por mais vezes que abra.
 */
export const EVENTOS = ['pedido_visto', 'pedido_fechado', 'apoio_visto_avaliacao', 'apoio_visto_menu', 'apoio_toque_avaliacao', 'apoio_toque_menu', 'apoio_toque_rodape'] as const;
export type EventoAvaliacao = typeof EVENTOS[number];
export function guardarEvento(evento: EventoAvaliacao, pessoa: string, dia: string): void {
  bd().prepare('INSERT OR IGNORE INTO avaliacao_eventos (evento, pessoa, dia) VALUES (?,?,?)').run(evento, pessoa, dia);
}
function funil() {
  const b = bd();
  const pessoas = (...e: EventoAvaliacao[]) => Number((b.prepare(`SELECT COUNT(DISTINCT pessoa) AS n FROM avaliacao_eventos WHERE evento IN (${e.map(() => '?').join(',')})`).get(...e) as { n: number }).n);
  return {
    viram: pessoas('pedido_visto'), // (quem fechou uma vez e respondeu noutra conta como resposta: assim viram = responderam + fecharam + saíram)
    fecharam: Number((b.prepare("SELECT COUNT(DISTINCT pessoa) AS n FROM avaliacao_eventos WHERE evento = 'pedido_visto' AND pessoa IN (SELECT pessoa FROM avaliacao_eventos WHERE evento = 'pedido_fechado') AND pessoa NOT IN (SELECT pessoa FROM avaliacoes)").get() as { n: number }).n),
    // Quem viu e respondeu; os que não aparecem em nenhum dos dois saíram da app sem tocar no cartão
    responderam: Number((b.prepare("SELECT COUNT(DISTINCT e.pessoa) AS n FROM avaliacao_eventos e JOIN avaliacoes a ON a.pessoa = e.pessoa WHERE e.evento = 'pedido_visto'").get() as { n: number }).n),
    semTocar: Number((b.prepare("SELECT COUNT(DISTINCT pessoa) AS n FROM avaliacao_eventos WHERE evento = 'pedido_visto' AND pessoa NOT IN (SELECT pessoa FROM avaliacao_eventos WHERE evento = 'pedido_fechado') AND pessoa NOT IN (SELECT pessoa FROM avaliacoes)").get() as { n: number }).n),
    apoioViram: pessoas('apoio_visto_avaliacao', 'apoio_visto_menu'),
    apoioTocaram: pessoas('apoio_toque_avaliacao', 'apoio_toque_menu', 'apoio_toque_rodape'),
  };
}

export function resumoAvaliacoes(agora = Date.now()) {
  const b = bd();
  const conta = (desde: number) => {
    const r = b.prepare('SELECT COUNT(*) AS n, AVG(estrelas) AS m FROM avaliacoes WHERE criado >= ?').get(desde) as { n: number; m: number | null };
    return { total: Number(r.n), media: r.m == null ? null : Math.round(Number(r.m) * 100) / 100 };
  };
  const porEstrela: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of b.prepare('SELECT estrelas AS e, COUNT(*) AS n FROM avaliacoes GROUP BY estrelas').all() as Array<{ e: number; n: number }>) porEstrela[r.e] = Number(r.n);
  const porMotivo: Record<string, number> = {};
  for (const r of b.prepare("SELECT motivos FROM avaliacoes WHERE motivos <> ''").all() as Array<{ motivos: string }>) for (const m of r.motivos.split(',')) porMotivo[m] = (porMotivo[m] || 0) + 1;
  return {
    ...conta(0), porMotivo, funil: funil(), ultimos30Dias: conta(agora - 30 * 24 * 3600_000), porEstrela,
    comTexto: Number((b.prepare("SELECT COUNT(*) AS n FROM avaliacoes WHERE texto <> ''").get() as { n: number }).n),
    opinioes: b.prepare("SELECT id, criado, estrelas, texto, motivos, contexto, lingua, origem FROM avaliacoes WHERE texto <> '' OR motivos <> '' OR estrelas <= 3 ORDER BY criado DESC LIMIT 100").all(),
  };
}

function lerCookieVisita(req: Request): string {
  const m = /(?:^|;\s*)parou_visita=([a-f0-9-]{36})(?:;|$)/.exec(String(req.headers.cookie || ''));
  return m ? m[1] : '';
}

/** Quem desligou a contagem na página de Privacidade também não manda o que a app fez */
const semContagem = (req: Request): boolean => new RegExp(`(?:^|;\\s*)${COOKIE_SAIR}=1(?:;|$)`).test(String(req.headers.cookie || ''));

const resumirPessoa = (req: Request, ip: string): string => {
  // Sem cookie, a pessoa é o endereço e o browser nesse dia, cifrados (não se guarda nenhum dos dois)
  const quem = lerCookieVisita(req) || `${ip}|${req.headers['user-agent'] || ''}|${new Date().toISOString().slice(0, 10)}`;
  return crypto.createHash('sha256').update('avaliacao\0').update(quem).digest('hex').slice(0, 32);
};

export function registarRotasAvaliacoes(app: Express, opcoes: { eAdmin: (req: Request) => boolean }) {
  // Os últimos dias em que este aparelho abriu a app (até 3), pelo cookie de visita dele. Sem cookie, lista vazia.
  app.get('/api/avaliacao/dias', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!dentroDoLimite(`avaliacao-dias:${ipDe(req)}`, 120, 3600_000)) return res.status(429).json({ dias: [] });
    try { return res.json({ dias: diasDeUso(lerCookieVisita(req), 3) }); } catch (e: any) { console.error('[Avaliações]', e?.message || e); return res.status(500).json({ dias: [] }); }
  });
  app.post('/api/avaliacao/evento', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const sitio = String(req.headers['sec-fetch-site'] || '');
    const ip = ipDe(req);
    if ((!sitio || sitio === 'same-origin') && EVENTOS.includes(req.body?.evento) && dentroDoLimite(`avaliacao-evento:${ip}`, 60, 3600_000)) {
      try { guardarEvento(req.body.evento, resumirPessoa(req, ip), new Date().toISOString().slice(0, 10)); } catch (e: any) { console.error('[Avaliações]', e?.message || e); }
    }
    return res.status(204).end();
  });
  app.post('/api/avaliacao', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const sitio = String(req.headers['sec-fetch-site'] || '');
    if (sitio && sitio !== 'same-origin') return res.status(403).json({ erro: 'Pedido de outro site.' });
    const estrelas = Number(req.body?.estrelas);
    if (!Number.isInteger(estrelas) || estrelas < 1 || estrelas > 5) return res.status(400).json({ erro: 'Escolhe de 1 a 5 estrelas.' });
    const ip = ipDe(req);
    // Uma casa ou uma escola partilham o endereço: 30 por hora chega (cada resposta leva até 3 ou 4 pedidos), e trava quem quiser encher a tabela
    if (!dentroDoLimite(`avaliacao:${ip}`, 30, 3600_000) || !dentroDoLimite('avaliacao:todas', 2000, 3600_000)) return res.status(429).json({ erro: 'Demasiados pedidos.' });
    try {
      guardarAvaliacao({ pessoa: resumirPessoa(req, ip), estrelas, texto: typeof req.body?.texto === 'string' ? req.body.texto : '', motivos: req.body?.motivos, contexto: semContagem(req) ? null : req.body?.contexto, lingua: req.body?.lingua, origem: req.body?.origem });
      return res.json({ ok: true });
    } catch (e: any) {
      console.error('[Avaliações]', e?.message || e);
      return res.status(500).json({ erro: 'Não deu para guardar.' });
    }
  });
  app.get('/api/avaliacao/resumo', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!opcoes.eAdmin(req)) return res.status(403).json({ erro: 'Só para administração.' });
    try { return res.json(resumoAvaliacoes()); } catch (e: any) { console.error('[Avaliações]', e?.message || e); return res.status(500).json({ erro: 'Erro.' }); }
  });
}
