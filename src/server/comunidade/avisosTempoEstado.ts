// Estado persistente do episódio de avisos IPMA publicado na Comunidade.
// Sobrevive a reinícios: fica na mesma SQLite da comunidade (avisos_tempo + avisos_publicados).
import type { DatabaseSync } from 'node:sqlite';

export type NivelTempo = 'orange' | 'red';

export interface EstadoTempoEvento {
  publicacaoId: string | null;
  ultimoMs: number;
  nivelMax: NivelTempo | null;
  /** Chaves estáveis já anunciadas, sem o timestamp do IPMA (ex.: ipma:LSB:red) */
  chaves: string[];
  distritos: string[];
  tipos: string[];
  ativo: boolean;
}

export const TEMPO_VAZIO: EstadoTempoEvento = {
  publicacaoId: null, ultimoMs: 0, nivelMax: null, chaves: [], distritos: [], tipos: [], ativo: false,
};

const RE_ID_IPMA = /^ipma:([^:]+):(orange|red)(?::|$)/i;

export function chaveIpmaEstavel(idOuGrupo: string): string | null {
  const m = RE_ID_IPMA.exec(String(idOuGrupo || ''));
  return m ? `ipma:${m[1].toUpperCase()}:${m[2].toLowerCase()}` : null;
}

export function garantirTabelaTempo(b: DatabaseSync) {
  b.exec(`
    CREATE TABLE IF NOT EXISTS avisos_tempo (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      publicacao_id TEXT,
      ultimo_ms INTEGER NOT NULL DEFAULT 0,
      nivel_max TEXT,
      snapshot TEXT NOT NULL DEFAULT '{}',
      ativo INTEGER NOT NULL DEFAULT 0
    );
  `);
}

function lista(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [];
}

export function parseEstadoTempo(bruto: unknown): EstadoTempoEvento | null {
  if (!bruto || typeof bruto !== 'object') return null;
  const o = bruto as Record<string, unknown>;
  const nivel = o.nivelMax === 'red' || o.nivelMax === 'orange' ? o.nivelMax : null;
  return {
    publicacaoId: typeof o.publicacaoId === 'string' && o.publicacaoId ? o.publicacaoId : null,
    ultimoMs: Number(o.ultimoMs) || 0,
    nivelMax: nivel,
    chaves: lista(o.chaves),
    distritos: lista(o.distritos),
    tipos: lista(o.tipos),
    ativo: Boolean(o.ativo),
  };
}

export function serializarEstadoTempo(e: EstadoTempoEvento): string {
  return JSON.stringify({
    publicacaoId: e.publicacaoId,
    ultimoMs: e.ultimoMs,
    nivelMax: e.nivelMax,
    chaves: e.chaves,
    distritos: e.distritos,
    tipos: e.tipos,
    ativo: e.ativo,
  });
}

export function lerEstadoTempo(b: DatabaseSync): EstadoTempoEvento | null {
  garantirTabelaTempo(b);
  const l = b.prepare('SELECT publicacao_id, ultimo_ms, nivel_max, snapshot, ativo FROM avisos_tempo WHERE id = 1').get() as
    | { publicacao_id: string | null; ultimo_ms: number; nivel_max: string | null; snapshot: string; ativo: number }
    | undefined;
  if (!l) return null;
  let snap: unknown = {};
  try { snap = JSON.parse(l.snapshot || '{}'); } catch { snap = {}; }
  const parsed = parseEstadoTempo({ ...(typeof snap === 'object' && snap ? snap : {}), publicacaoId: l.publicacao_id, ultimoMs: l.ultimo_ms, nivelMax: l.nivel_max, ativo: Boolean(l.ativo) });
  return parsed;
}

export function gravarEstadoTempo(b: DatabaseSync, e: EstadoTempoEvento) {
  garantirTabelaTempo(b);
  b.prepare(`
    INSERT INTO avisos_tempo (id, publicacao_id, ultimo_ms, nivel_max, snapshot, ativo)
    VALUES (1, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      publicacao_id = excluded.publicacao_id,
      ultimo_ms = excluded.ultimo_ms,
      nivel_max = excluded.nivel_max,
      snapshot = excluded.snapshot,
      ativo = excluded.ativo
  `).run(e.publicacaoId, e.ultimoMs, e.nivelMax, serializarEstadoTempo(e), e.ativo ? 1 : 0);
}

/** Recupera o episódio a partir dos ids antigos (com timestamp) e dos novos (estáveis). */
export function reconstruirTempoDePublicados(
  jaPublicados: Iterable<string>,
  ultimoTempoMs: number,
  publicacaoId: string | null,
  agoraMs: number,
  janelaAtivaMs = 24 * 3600_000,
): EstadoTempoEvento | null {
  const chaves = new Set<string>();
  for (const id of jaPublicados) {
    const c = chaveIpmaEstavel(id);
    if (c) chaves.add(c);
  }
  if (!chaves.size && !ultimoTempoMs) return null;
  const nivelMax: NivelTempo | null = [...chaves].some((c) => c.endsWith(':red')) ? 'red' : chaves.size ? 'orange' : null;
  return {
    publicacaoId,
    ultimoMs: ultimoTempoMs,
    nivelMax,
    chaves: [...chaves],
    distritos: [],
    tipos: [],
    ativo: ultimoTempoMs > 0 && agoraMs - ultimoTempoMs < janelaAtivaMs,
  };
}
