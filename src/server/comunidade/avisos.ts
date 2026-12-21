// Publica sozinho, na Comunidade e em nome do Criador, os avisos que as pessoas realmente precisam de ver:
// incêndios gravíssimos e avisos laranja/vermelhos do IPMA (com dicas de segurança), greves e feriados nacionais.
// Cada post leva uma imagem da PAROU (public/avisos). A decisão está em avisosDecisao.ts; aqui só se lê o estado e se escreve.
import crypto from 'crypto';
import { base, emTransacao } from './baseDados';
import { contaDoCriador, horaEmLisboa } from './novidades';
import { candidatosPush, feriadosNacionaisProximos } from '../alertasEngine';
import { obterIncidentes } from '../fogosEngine';
import { decidirAvisos, EstadoAvisos, Proposta, avisoTempoDeCandidato, snapshotDosAvisos, estadoTempoAposDecisao } from './avisosDecisao';
import { festasDoDia } from '../../utils/festas';
import { garantirTabelaTempo, gravarEstadoTempo, lerEstadoTempo, reconstruirTempoDePublicados, type EstadoTempoEvento } from './avisosTempoEstado';

/** Dia de hoje em Lisboa (aaaa-mm-dd) */
export function diaEmLisboa(agoraMs = Date.now()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(agoraMs));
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
    const estado = lerEstado(agoraMs);
    const propostas = decidirAvisos(
      { candidatos, incidentes: obterIncidentes().incidentes, feriados: feriadosNacionaisProximos(2), festas: festasDoDia(diaEmLisboa(agoraMs)) },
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
