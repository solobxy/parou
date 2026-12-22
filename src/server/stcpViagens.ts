// STCP em direto para toda a rede, num só ficheiro (GTFS-Realtime "trip updates" da API oficial, atualizado de 10 em 10 s).
//
// Porquê (reclamação de 15/12/2026, «os tempos reais da STCP aqui do site estão mais desatualizados do que no da STCP»):
// a PAROU pedia as chegadas paragem a paragem. O Perto abre 8 paragens de cada vez, os motores de pesquisa também leem as
// páginas das paragens, e o limite diário desses pedidos acabava às 14 h. Um ficheiro traz as ~11 000 previsões da rede:
// serve toda a gente com um pedido de 14 em 14 s e diz exatamente que viagem é cada uma.
import { getDatabase, registerCacheClearCallback } from './db/gtfsDatabase';
import { lerHoraDoFicheiro, lerViagensTub, type ViagemTub } from './tubTempoReal';
import { infoDasLinhas, pedirViagensStcp, type ChegadaStcpOficial } from './stcpApi';

const TTL_MS = 14_000;
/** Sem ficheiro novo, o último ainda serve durante este tempo; depois usa-se a fonte por paragem */
export const IDADE_MAXIMA_S = 90;
const ESPERA_MS = 3_500;

export interface RedeStcp {
  /** Hora do ficheiro (segundos desde 1970) */
  hora: number;
  quando: number;
  viagens: Map<string, ViagemTub>;
  /** código da paragem -> [viagem, posição na lista de paragens da viagem] */
  porParagem: Map<string, Array<[ViagemTub, number]>>;
  suprimidas: Set<string>;
}

/** O autocarro já anda (tem posição): a viagem deixou paragens para trás ou traz atraso. Sem isso, as horas são só o horário. */
export function comPosicao(v: ViagemTub): boolean {
  let primeira = Infinity;
  for (const p of v.paragens) {
    if (p.sequencia < primeira) primeira = p.sequencia;
    if (p.atraso) return true;
  }
  return Number.isFinite(primeira) && primeira > 1;
}

/** Exportado para testes */
export function lerRede(buf: Uint8Array, quando = Date.now()): RedeStcp {
  const hora = lerHoraDoFicheiro(buf);
  const rede: RedeStcp = { hora, quando, viagens: new Map(), porParagem: new Map(), suprimidas: new Set() };
  for (const v of lerViagensTub(buf, hora)) {
    if (v.cancelada) { rede.suprimidas.add(v.tripId); continue; }
    v.paragens.sort((a, b) => a.sequencia - b.sequencia);
    rede.viagens.set(v.tripId, v);
    v.paragens.forEach((p, i) => {
      let l = rede.porParagem.get(p.paragem);
      if (!l) { l = []; rede.porParagem.set(p.paragem, l); }
      l.push([v, i]);
    });
  }
  return rede;
}

const idadeS = (r: RedeStcp) => Math.max((Date.now() - r.quando) / 1000, r.hora ? Date.now() / 1000 - r.hora : 0);

let rede: RedeStcp | null = null;
let emCurso: Promise<void> | null = null;
let ultimoPedido = 0;

async function atualizar(): Promise<void> {
  ultimoPedido = Date.now();
  const corpo = await pedirViagensStcp();
  if (!corpo) return;
  try {
    const nova = lerRede(corpo);
    if (nova.viagens.size > 0) rede = nova;
  } catch { /* ficheiro estragado: fica o anterior até ser velho */ }
}

/** Previsões da rede toda, ou null se a STCP não as der (usa-se então a fonte por paragem). */
export async function redeStcp(esperaMs = ESPERA_MS): Promise<RedeStcp | null> {
  const agora = Date.now();
  const fresca = rede !== null && agora - rede.quando < TTL_MS;
  if (!fresca) {
    if (!emCurso && agora - ultimoPedido >= 10_000) emCurso = atualizar().finally(() => { emCurso = null; });
    if (emCurso && esperaMs > 0) {
      let t: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([emCurso, new Promise<void>((r) => { t = setTimeout(r, esperaMs); })]);
      if (t) clearTimeout(t);
    }
  }
  return rede && idadeS(rede) <= IDADE_MAXIMA_S ? rede : null;
}

/** Chegadas a uma paragem («CMP1»), por ordem. A última paragem de cada viagem não entra: ali o autocarro acaba, não parte. */
export function chegadasNaRede(r: RedeStcp, codigo: string): ChegadaStcpOficial[] {
  const linhas = infoDasLinhas();
  const saida: ChegadaStcpOficial[] = [];
  for (const [v, i] of r.porParagem.get(codigo) || []) {
    if (i === v.paragens.length - 1) continue;
    const p = v.paragens[i];
    const epoch = p.partida ?? p.chegada;
    if (!epoch) continue;
    const info = linhas.get(v.routeId.toUpperCase());
    saida.push({
      linha: info?.curta || v.routeId,
      routeId: v.routeId,
      destino: viagemDoHorario(v.tripId)?.destino || '',
      longa: info?.longa || '',
      cor: info?.cor || '',
      tripId: v.tripId,
      epoch,
      atrasoS: p.atraso ?? 0,
      cancelada: p.saltada,
      comGps: comPosicao(v),
    });
  }
  return saida.sort((a, b) => a.epoch - b.epoch);
}

// ---------------------------------------------------------------------------
// A viagem no horário oficial
// ---------------------------------------------------------------------------
export interface ViagemHorario { destino: string; ultimaParagem: string; ultimaSeq: number }
const viagensHorario = new Map<string, ViagemHorario | null>();
registerCacheClearCallback(() => viagensHorario.clear());

/** Destino e última paragem de uma viagem da STCP (com ou sem «stcp:»); null se o horário não a tem */
export function viagemDoHorario(tripId: string): ViagemHorario | null {
  const id = tripId.startsWith('stcp:') ? tripId : `stcp:${tripId}`;
  const ja = viagensHorario.get(id);
  if (ja !== undefined) return ja;
  let v: ViagemHorario | null = null;
  try {
    const l = getDatabase().prepare(`
      SELECT t.trip_headsign AS destino, st.stop_id AS paragem, st.stop_sequence AS seq
      FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id
      WHERE t.trip_id = ? ORDER BY st.stop_sequence DESC LIMIT 1`).get(id) as { destino: string | null; paragem: string; seq: number } | undefined;
    if (l) v = { destino: String(l.destino || ''), ultimaParagem: l.paragem, ultimaSeq: l.seq };
  } catch { return null; /* base a arrancar: não se guarda */ }
  if (viagensHorario.size > 20_000) viagensHorario.clear();
  viagensHorario.set(id, v);
  return v;
}

const simples = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Os dois destinos podem ser o mesmo («Foz (Mercado)» e «MERCADO DA FOZ» sim; «Campanhã» e «Foz» não). Sem destino, aceita-se. */
export function mesmoDestino(a: unknown, b: unknown): boolean {
  const x = simples(String(a || '')), y = simples(String(b || ''));
  if (!x || !y || x === y || x.includes(y) || y.includes(x)) return true;
  const palavras = new Set(x.split(' ').filter((p) => p.length > 3));
  return y.split(' ').some((p) => p.length > 3 && palavras.has(p));
}
