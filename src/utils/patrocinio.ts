// Quem vê a linha patrocinada no fim das partidas, e durante quanto tempo fica escondida.
// Regras puras (testadas em auditoria/patrocinio.test.ts): o ecrã está em components/LinhaPatrocinio.tsx.
//
// Tudo fica neste aparelho (localStorage e, para a sessão, sessionStorage). Sem cookies e sem
// identificador da pessoa. O servidor só recebe o dia, o id do patrocinador e o tipo de evento.
import { metros } from './geoPercurso';
import type { Patrocinador } from '../data/patrocinios';

export const CHAVE_MEMORIA = 'parou_patrocinio';
export const CHAVE_SESSAO = 'parou_patrocinio_sessao';

export const MAX_IMPRESSOES_DIA = 2;
export const DIAS_OCULTAR_UM = 30;
export const DIAS_OCULTAR_TODOS = 90;
export const RAIO_OMISSAO_M = 300;
export const NOME_MAX = 28;
export const SUBLINHA_MAX = 45;

const DIA_MS = 24 * 3600_000;
const OCULTAR_UM_MS = DIAS_OCULTAR_UM * DIA_MS;
const OCULTAR_TODOS_MS = DIAS_OCULTAR_TODOS * DIA_MS;
const ID_OK = /^[a-z0-9](?:[a-z0-9-]{0,39})$/;
const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;

export interface MemoriaPatrocinio {
  /** Impressões no dia (AAAA-MM-DD de Lisboa). Só se guarda o dia de hoje. */
  dias: Record<string, number>;
  /** id → instante em que a pessoa ocultou esse patrocinador (ms). */
  ocultos: Record<string, number>;
  /** Ocultações desde o último silêncio de 90 dias. */
  dispensas: number;
  /** Enquanto agora < silencioAte, não aparece nenhum patrocinador. */
  silencioAte: number | null;
}

export interface ContextoPatrocinio {
  /** Percurso de uma linha aberto por cima das partidas. */
  linhaAberta: boolean;
  /** A pessoa vai dentro do veículo. */
  aBordo: boolean;
  /** A planear uma viagem (destino ou rota no ecrã). */
  emRota: boolean;
  /** Partidas de outro dia ou de outra hora, não as de agora. */
  outraHora: boolean;
  /** As partidas desta paragem ainda não chegaram. */
  aCarregar: boolean;
  /** Convite para instalar a app, ou para ligar avisos de uma linha. */
  conviteVisivel: boolean;
  /** A paragem tem um aviso de greve (ou uma partida marcada pela greve). */
  temGreve: boolean;
  /** Ecrã de alertas ou de greve, não o painel de partidas. */
  ecraDeAlerta: boolean;
}

export function memoriaVazia(): MemoriaPatrocinio {
  return { dias: {}, ocultos: {}, dispensas: 0, silencioAte: null };
}

/** Dia civil em Lisboa (AAAA-MM-DD), o mesmo critério das estatísticas. */
export function diaDeLisboa(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function cortarTexto(s: string, max: number): string {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return t.slice(0, max).trimEnd();
}

/** Logótipo servido pelo próprio site. Endereços externos não se pedem. */
export function logoLocal(logo: string | undefined | null): string | null {
  if (!logo || typeof logo !== 'string') return null;
  if (!/^\/(?!\/)[A-Za-z0-9._/-]+$/.test(logo)) return null;
  if (logo.includes('..')) return null;
  return logo;
}

function coordsOk(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

function raioDe(p: Patrocinador): number {
  const r = p.radius_m;
  if (r == null || !Number.isFinite(r) || r < 0) return RAIO_OMISSAO_M;
  return r;
}

function idOk(id: string): boolean {
  return ID_OK.test(id);
}

function urlOk(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Patrocinador ligado e dentro das datas (dias inclusive, calendário de Lisboa). */
export function patrocinioAtivo(p: Patrocinador, agora: number): boolean {
  if (!p || p.active !== true || !idOk(p.id) || !urlOk(p.url)) return false;
  if (!String(p.name || '').trim() || !String(p.subline || '').trim()) return false;
  if (!coordsOk(p.lat, p.lon)) return false;
  const dia = diaDeLisboa(agora);
  if (p.start != null && (!DATA_OK.test(p.start) || dia < p.start)) return false;
  if (p.end != null && (!DATA_OK.test(p.end) || dia > p.end)) return false;
  return true;
}

/** A paragem fica dentro do raio do estabelecimento (omissão: 300 m). */
export function dentroDoRaio(p: Patrocinador, lat: number, lon: number): boolean {
  if (!coordsOk(lat, lon) || !coordsOk(p.lat, p.lon)) return false;
  return metros({ lat, lon }, { lat: p.lat, lon: p.lon }) <= raioDe(p);
}

export function normalizarMemoria(m: MemoriaPatrocinio | null | undefined, agora: number): MemoriaPatrocinio {
  const base = m && typeof m === 'object' ? m : memoriaVazia();
  const dia = diaDeLisboa(agora);
  const brutoDia = Number(base.dias?.[dia]);
  const dias: Record<string, number> = {};
  if (Number.isFinite(brutoDia) && brutoDia > 0) dias[dia] = Math.min(100, Math.floor(brutoDia));
  const ocultos: Record<string, number> = {};
  for (const [id, em] of Object.entries(base.ocultos || {})) {
    if (!idOk(id) || typeof em !== 'number' || !Number.isFinite(em)) continue;
    if (agora - em < OCULTAR_UM_MS) ocultos[id] = em;
  }
  let dispensas = Number.isFinite(base.dispensas) ? Math.max(0, Math.floor(Number(base.dispensas))) : 0;
  let silencioAte = typeof base.silencioAte === 'number' && Number.isFinite(base.silencioAte) ? base.silencioAte : null;
  if (silencioAte !== null && agora >= silencioAte) {
    silencioAte = null;
    dispensas = 0;
  }
  return { dias, ocultos, dispensas, silencioAte };
}

export function lerMemoriaPatrocinio(texto: string | null | undefined, agora: number): MemoriaPatrocinio {
  try {
    const o = JSON.parse(texto || 'null');
    if (!o || typeof o !== 'object') return normalizarMemoria(memoriaVazia(), agora);
    return normalizarMemoria({
      dias: o.dias && typeof o.dias === 'object' ? o.dias : {},
      ocultos: o.ocultos && typeof o.ocultos === 'object' ? o.ocultos : {},
      dispensas: Number(o.dispensas) || 0,
      silencioAte: Number.isFinite(o.silencioAte) ? Number(o.silencioAte) : null,
    }, agora);
  } catch {
    return normalizarMemoria(memoriaVazia(), agora);
  }
}

export function silencioAtivo(m: MemoriaPatrocinio, agora: number): boolean {
  const mem = normalizarMemoria(m, agora);
  return mem.silencioAte !== null && agora < mem.silencioAte;
}

/** Este id foi ocultado há menos de 30 dias. */
export function patrocinadorOculto(m: MemoriaPatrocinio, id: string, agora: number): boolean {
  const em = normalizarMemoria(m, agora).ocultos[id];
  return typeof em === 'number' && agora - em < OCULTAR_UM_MS;
}

/** Sessão, limite do dia ou silêncio de 90 dias: não se começa uma impressão nova. */
export function bloqueadoPorFrequencia(m: MemoriaPatrocinio, vistoNestaSessao: boolean, agora: number): boolean {
  if (vistoNestaSessao) return true;
  const mem = normalizarMemoria(m, agora);
  if (mem.silencioAte !== null && agora < mem.silencioAte) return true;
  return (mem.dias[diaDeLisboa(agora)] || 0) >= MAX_IMPRESSOES_DIA;
}

export function memoriaAposImpressao(m: MemoriaPatrocinio, agora: number): MemoriaPatrocinio {
  const mem = normalizarMemoria(m, agora);
  const dia = diaDeLisboa(agora);
  return { ...mem, dias: { [dia]: (mem.dias[dia] || 0) + 1 } };
}

export function memoriaAposDispensa(m: MemoriaPatrocinio, id: string, agora: number): MemoriaPatrocinio {
  const mem = normalizarMemoria(m, agora);
  const dispensas = mem.dispensas + 1;
  return {
    ...mem,
    ocultos: { ...mem.ocultos, [id]: agora },
    dispensas,
    silencioAte: dispensas >= 2 ? agora + OCULTAR_TODOS_MS : mem.silencioAte,
  };
}

/** O patrocinador a mostrar nesta paragem, ou null. Entre vários, fica o mais perto. */
export function escolherPatrocinio(opcoes: {
  lista: readonly Patrocinador[];
  lat: number;
  lon: number;
  memoria: MemoriaPatrocinio;
  vistoNestaSessao: boolean;
  agora: number;
}): Patrocinador | null {
  const { lista, lat, lon, memoria, vistoNestaSessao, agora } = opcoes;
  if (!lista?.length || !coordsOk(lat, lon)) return null;
  if (bloqueadoPorFrequencia(memoria, vistoNestaSessao, agora)) return null;
  let melhor: { p: Patrocinador; dist: number } | null = null;
  for (const p of lista) {
    if (!patrocinioAtivo(p, agora) || !dentroDoRaio(p, lat, lon) || patrocinadorOculto(memoria, p.id, agora)) continue;
    const dist = metros({ lat, lon }, { lat: p.lat, lon: p.lon });
    if (!melhor || dist < melhor.dist || (dist === melhor.dist && p.id < melhor.p.id)) melhor = { p, dist };
  }
  return melhor?.p ?? null;
}

/** O painel de partidas pode mostrar a linha. Qualquer um destes ecrãs a esconde. */
export function painelPermitePatrocinio(c: ContextoPatrocinio): boolean {
  return !(c.linhaAberta || c.aBordo || c.emRota || c.outraHora || c.aCarregar || c.conviteVisivel || c.temGreve || c.ecraDeAlerta);
}
