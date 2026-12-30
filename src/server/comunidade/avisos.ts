// Publica sozinho, na Comunidade e em nome do Criador, os avisos que as pessoas realmente precisam de ver:
// incêndios gravíssimos e avisos laranja/vermelhos do IPMA (com dicas de segurança), greves e feriados nacionais.
// Cada post leva uma imagem da PAROU (public/avisos). A decisão está em avisosDecisao.ts; aqui só se lê o estado e se escreve.
import crypto from 'crypto';
import { base, emTransacao } from './baseDados';
import { contaDoCriador, horaEmLisboa } from './novidades';
import { candidatosPush, feriadosNacionaisProximos, mudancasDeServico } from '../alertasEngine';
import { aprenderLinhas, type LinhaDaBase, type LinhasNovas } from './linhasNovas';
import { getDatabase } from '../db/gtfsDatabase';
import { obterIncidentes } from '../fogosEngine';
import { decidirAvisos, EstadoAvisos, Proposta, avisoTempoDeCandidato, snapshotDosAvisos, estadoTempoAposDecisao, postsDeGreveSemGreve } from './avisosDecisao';
import { avisosEmMemoria, ultimaSincronizacao } from '../centralAlertsEngine';
import { festasDoDia } from '../../utils/festas';
import { garantirTabelaTempo, gravarEstadoTempo, lerEstadoTempo, reconstruirTempoDePublicados, type EstadoTempoEvento } from './avisosTempoEstado';

/** Dia de hoje em Lisboa (aaaa-mm-dd) */
export function diaEmLisboa(agoraMs = Date.now()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(agoraMs));
}

// Linhas novas: compara-se uma vez por dia; o que for novo fica à espera da hora certa para sair
let linhasDe = '';
let linhasPorPublicar: LinhasNovas[] = [];
function linhasNovasDeHoje(hoje: string, hora: number): LinhasNovas[] {
  // depois das 9h: a base da noite já entrou
  if (linhasDe === hoje || hora < 9) return linhasPorPublicar;
  try {
    const linhas = getDatabase().prepare(`SELECT r.feed_id AS feed, f.operator_name AS operador, COALESCE(r.route_short_name, '') AS numero, COALESCE(r.route_long_name, '') AS nome
      FROM routes r JOIN feeds f ON f.id = r.feed_id`).all() as unknown as LinhaDaBase[];
    if (linhas.length < 500) return linhasPorPublicar; // base a meio de uma troca
    linhasPorPublicar = [...linhasPorPublicar, ...aprenderLinhas(base(), hoje, linhas)].slice(-10);
    linhasDe = hoje;
  } catch (e: any) { console.warn('[Comunidade] Linhas novas:', e?.message || e); }
  return linhasPorPublicar;
}

let tabelaPronta = false;
function garantirTabela() {
  if (tabelaPronta) return;
  base().exec(`
    CREATE TABLE IF NOT EXISTS avisos_publicados (
      id TEXT PRIMARY KEY,
      grupo TEXT,
      publicacao_id TEXT,
      tipo TEXT,
      urgente INTEGER NOT NULL DEFAULT 0,
      criado INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_avisos_publicados_criado ON avisos_publicados (criado);
  `);
  garantirTabelaTempo(base());
  tabelaPronta = true;
}

function ultimoTempoPublicado(): { ms: number; publicacaoId: string | null } {
  const l = base().prepare("SELECT criado, publicacao_id FROM avisos_publicados WHERE tipo = 'tempo' ORDER BY criado DESC LIMIT 1").get() as
    | { criado: number; publicacao_id: string | null }
    | undefined;
  return { ms: Number(l?.criado || 0), publicacaoId: l?.publicacao_id || null };
}

function lerEstado(agoraMs: number): EstadoAvisos {
  const b = base();
  const dia = agoraMs - 24 * 3600_000;
  const q = (sql: string, ...args: unknown[]) => b.prepare(sql).get(...(args as any[])) as Record<string, number | null>;
  const ultimoPorGrupo = new Map<string, number>();
  for (const l of b.prepare('SELECT grupo, MAX(criado) AS m FROM avisos_publicados WHERE grupo IS NOT NULL GROUP BY grupo').all() as Array<{ grupo: string; m: number }>) ultimoPorGrupo.set(l.grupo, l.m);
  const jaPublicados = new Set((b.prepare('SELECT id FROM avisos_publicados').all() as Array<{ id: string }>).map((l) => l.id));
  const ultimoTempo = ultimoTempoPublicado();
  const tempo = lerEstadoTempo(b) || reconstruirTempoDePublicados(jaPublicados, ultimoTempo.ms, ultimoTempo.publicacaoId, agoraMs);
  return {
    agoraMs,
    amanha: diaEmLisboa(Date.parse(`${diaEmLisboa(agoraMs)}T12:00:00Z`) + 24 * 3600_000),
    hora: horaEmLisboa(new Date(agoraMs)),
    jaPublicados,
    ultimoPorGrupo,
    naoUrgentes24h: Number(q('SELECT COUNT(DISTINCT publicacao_id) AS n FROM avisos_publicados WHERE urgente = 0 AND criado > ?', dia).n || 0),
    ultimoNaoUrgenteMs: Number(q('SELECT MAX(criado) AS m FROM avisos_publicados WHERE urgente = 0').m || 0),
    fogos24h: Number(q("SELECT COUNT(DISTINCT publicacao_id) AS n FROM avisos_publicados WHERE tipo = 'fogo' AND criado > ?", dia).n || 0),
    ultimoFogoMs: Number(q("SELECT MAX(criado) AS m FROM avisos_publicados WHERE tipo = 'fogo'").m || 0),
    tempo,
    ultimoTempoMs: tempo?.ultimoMs || ultimoTempo.ms,
    publicacaoTempoId: tempo?.publicacaoId || ultimoTempo.publicacaoId,
  };
}

function imagensDoPost(p: Proposta): string {
  return JSON.stringify([p.post.imagem, ...(p.post.cartaz ? [`cartaz:${JSON.stringify(p.post.cartaz)}`] : [])]);
}

function publicacaoVisivel(id: string): boolean {
  const l = base().prepare('SELECT estado FROM publicacoes WHERE id = ?').get(id) as { estado: string } | undefined;
  return Boolean(l && l.estado !== 'apagada');
}

function publicar(autorId: string, p: Proposta, agoraMs: number): string {
  const b = base();
  const id = `pub-${agoraMs.toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
  emTransacao(() => {
    b.prepare(`INSERT INTO publicacoes (id, autor_id, titulo, texto, tipo, imagens, criado) VALUES (?, ?, ?, ?, 'aviso', ?, ?)`)
      .run(id, autorId, p.post.titulo, p.post.texto, imagensDoPost(p), agoraMs);
    const ins = b.prepare('INSERT OR IGNORE INTO avisos_publicados (id, grupo, publicacao_id, tipo, urgente, criado) VALUES (?, ?, ?, ?, ?, ?)');
    for (const x of p.ids) ins.run(x.id, x.grupo, id, p.tipo, p.urgente ? 1 : 0, agoraMs);
  });
  return id;
}

function actualizar(p: Proposta, publicacaoId: string, agoraMs: number): string {
  const b = base();
  emTransacao(() => {
    b.prepare('UPDATE publicacoes SET titulo = ?, texto = ?, imagens = ? WHERE id = ? AND estado != ?')
      .run(p.post.titulo, p.post.texto, imagensDoPost(p), publicacaoId, 'apagada');
    const ins = b.prepare('INSERT OR IGNORE INTO avisos_publicados (id, grupo, publicacao_id, tipo, urgente, criado) VALUES (?, ?, ?, ?, ?, ?)');
    for (const x of p.ids) ins.run(x.id, x.grupo, publicacaoId, p.tipo, p.urgente ? 1 : 0, agoraMs);
  });
  return publicacaoId;
}

function persistirTempo(estado: EstadoTempoEvento) {
  gravarEstadoTempo(base(), estado);
}

/** Post de greve sem greve: só sai se continuar assim em duas passagens seguidas e com os avisos acabados de ler */
const semGreveDesde = new Map<string, number>();
const CONFIRMAR_MS = 9 * 60_000;
export function retirarGrevesQueNaoExistem(agoraMs: number): number {
  const lidos = Number(ultimaSincronizacao());
  const avisos = avisosEmMemoria();
  if (!lidos || agoraMs - lidos > 20 * 60_000 || !avisos.length) { semGreveDesde.clear(); return 0; }
  const linhas = base().prepare(`SELECT a.id AS id, a.publicacao_id AS pub FROM avisos_publicados a JOIN publicacoes p ON p.id = a.publicacao_id
    WHERE a.tipo IN ('greve', 'lembrete') AND p.estado = 'visivel' AND a.criado > ?`).all(agoraMs - 45 * 86_400_000) as Array<{ id: string; pub: string }>;
  const posts = new Map<string, string[]>();
  for (const l of linhas) posts.set(l.pub, [...(posts.get(l.pub) || []), l.id]);
  const greves = avisos.filter((a) => a.tipo === 'greve').map((a) => ({ id: a.id, operador: a.operador, inicio: a.start_datetime, fim: a.end_datetime, status: a.status }));
  const sobram = new Set(postsDeGreveSemGreve([...posts].map(([publicacaoId, ids]) => ({ publicacaoId, ids })), greves, diaEmLisboa(agoraMs)));
  for (const id of [...semGreveDesde.keys()]) if (!sobram.has(id)) semGreveDesde.delete(id);
  let n = 0;
  for (const id of sobram) {
    const desde = semGreveDesde.get(id);
    if (desde === undefined) { semGreveDesde.set(id, agoraMs); continue; }
    if (agoraMs - desde < CONFIRMAR_MS) continue;
    // escondida como na moderação (o Criador continua a vê-la e pode repô-la)
    base().prepare("UPDATE publicacoes SET estado = 'oculta', revisto = 1 WHERE id = ? AND estado = 'visivel'").run(id);
    semGreveDesde.delete(id);
    n++;
    console.log(`[Comunidade] Post de greve retirado (a greve já não está nos avisos): ${id}`);
  }
  return n;
}

let aCorrer = false;

/** Devolve quantas publicações criou. Não faz nada se ainda não existir a conta do Criador. */
export async function publicarAvisosDaComunidade(agoraMs = Date.now()): Promise<number> {
  if (aCorrer) return 0;
  aCorrer = true;
  try {
    garantirTabela();
    const criador = contaDoCriador();
    if (!criador) return 0;
    const candidatos = await candidatosPush({ canal: true }).catch(() => []);
    const mudancas = await mudancasDeServico().catch(() => []);
    try { retirarGrevesQueNaoExistem(agoraMs); } catch (e: any) { console.warn('[Comunidade] Greves que não existem:', e?.message || e); }
    const estado = lerEstado(agoraMs);
    const hoje = diaEmLisboa(agoraMs);
    const propostas = decidirAvisos(
      { candidatos, incidentes: obterIncidentes().incidentes, feriados: feriadosNacionaisProximos(2), festas: festasDoDia(hoje), mudancas, linhasNovas: linhasNovasDeHoje(hoje, estado.hora) },
      estado,
    );
    let criadas = 0;
    let publicacaoTempo = estado.publicacaoTempoId || estado.tempo?.publicacaoId || null;
    for (const p of propostas) {
      if (p.tipo === 'tempo' && p.atualizarPublicacaoId && publicacaoVisivel(p.atualizarPublicacaoId)) {
        actualizar(p, p.atualizarPublicacaoId, agoraMs);
        publicacaoTempo = p.atualizarPublicacaoId;
        console.log(`[Comunidade] Aviso de tempo actualizado: ${p.post.titulo} → ${publicacaoTempo}`);
      } else {
        const id = publicar(criador.id, p, agoraMs);
        if (p.tipo === 'tempo') publicacaoTempo = id;
        criadas++;
        console.log(`[Comunidade] Aviso publicado (${p.tipo}): ${p.post.titulo} → ${id}`);
      }
    }
    const avisosTempo = candidatos.map(avisoTempoDeCandidato).filter((a): a is NonNullable<typeof a> => Boolean(a));
    const snap = snapshotDosAvisos(avisosTempo);
    let tempo = estadoTempoAposDecisao(estado.tempo, propostas, agoraMs, publicacaoTempo, Boolean(snap));
    if (snap && !propostas.some((p) => p.tipo === 'tempo')) {
      tempo = {
        ...(estado.tempo || tempo),
        publicacaoId: publicacaoTempo,
        nivelMax: snap.nivelMax,
        chaves: snap.chaves,
        distritos: snap.distritos,
        tipos: snap.tipos,
        ativo: true,
        ultimoMs: estado.tempo?.ultimoMs || estado.ultimoTempoMs || tempo.ultimoMs,
      };
    }
    persistirTempo(tempo);
    return criadas;
  } finally {
    aCorrer = false;
  }
}

/** Primeira passagem pouco depois de arrancar e depois de 5 em 5 minutos. */
export function iniciarAvisosAutomaticos() {
  const passo = () => { publicarAvisosDaComunidade().catch((err) => console.error('[Comunidade] Avisos automáticos:', err?.message || err)); };
  setTimeout(passo, 90_000).unref?.();
  setInterval(passo, 5 * 60_000).unref?.();
}
