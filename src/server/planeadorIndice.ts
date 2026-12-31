// =====================================================================================
// PAROU.PT — Índice em memória dos horários para o planeador (RAPTOR)
//
// Carrega todas as viagens da base (GTFS) para vetores compactos, agrupadas em "padrões"
// (mesma linha, mesma sequência de paragens). Com isso o planeador encontra, em dezenas de
// milissegundos, o percurso mais cedo a chegar ao destino com 0, 1, 2 ou 3 transbordos
// (algoritmo RAPTOR: uma ronda por viagem de transporte, com transbordos a pé entre paragens
// próximas). A base muda quando os dados diários são trocados: o índice é reconstruído em
// segundo plano, aos poucos, sem bloquear o servidor.
// =====================================================================================
import path from 'node:path';
import { getDatabase, getAppState, DB_FILE } from './db/gtfsDatabase';
import { chaveDoIndice, guardarIndice, lerIndice } from './planeadorIndiceDisco';
import { viagensGemeas } from './viagensGemeas';
import { NAO, type CamadaTempoReal, type RtPadrao } from './tempoRealPlaneador';

const FICHEIRO_INDICE = path.join(path.dirname(DB_FILE), 'planeador.indice');
const MARGEM = 120; // segundos entre sair de uma viagem e entrar noutra
/**
 * Margem quando as duas viagens do transbordo têm previsões em direto do operador (a que se deixa e a que se apanha): as horas já
 * contam com os atrasos, por isso chega 1 min (mais o caminho a pé). Na comparação com o Transitous, metade das viagens em que a
 * PAROU chegava depois eram transbordos de 2 min que os 2 min de margem + o caminho não deixavam fazer.
 */
export const MARGEM_DIRETO = 60;
const RAIO_VIZ = 400; // metros a pé entre paragens num transbordo
// Nas estações (metro, comboio, barco) as paragens ficam mais longe umas das outras: Entre Campos (metro) e Entrecampos (CP) estão a
// mais de 400 m, e com 300 m o planeador apanhava um autocarro de 2 minutos para fazer esse caminho. Até 500 m quando uma delas é estação.
const RAIO_VIZ_ESTACAO = 500;
const M_POR_MIN = 75;
const DESVIO_RUAS = 1.3;
const INF = 0x3fffffff;
// UNIR sem horários na base: no modo "sint" tratam-se as linhas como se passassem a cada ESPERA_SINT s, com PASSO_SINT s por paragem
export const ESPERA_SINT = 3 * 60; // otimista de propósito: serve para PROPOR combinações com hipótese de resultar; a AMP confirma as horas reais
export const PASSO_SINT = 90;
const FIM_SINT = 23 * 3600 + 30 * 60; // última hora a que se conta apanhar uma UNIR estimada

/** Tipo de transporte de um padrão (para pesquisar só metro, só comboio…) */
export const MODO_RODOVIARIO = 0, MODO_METRO = 1, MODO_COMBOIO = 2, MODO_BARCO = 3;
export const BIT_METRO = 1 << MODO_METRO, BIT_COMBOIO = 1 << MODO_COMBOIO, BIT_BARCO = 1 << MODO_BARCO;

/**
 * Classe de transporte de uma linha: pelo `route_type` do GTFS (0/5/7 elétrico e funicular, 1 metro, 2 comboio, 4 barco; os tipos
 * alargados 100–199 comboio, 400–499 e 900–999 metro/elétrico, 1000–1099 barco) e, quando o tipo é o genérico (autocarro), pelo
 * modo que o feed declara ("Metro", "Comboio", "Barco").
 */
export function classeDeTransporte(routeType: number | null | undefined, modoDoFeed: string | null | undefined): number {
  const t = routeType == null || (routeType as unknown) === '' ? NaN : Number(routeType);
  if (t === 0 || t === 1 || t === 5 || t === 7 || (t >= 400 && t < 500) || (t >= 900 && t < 1000)) return MODO_METRO;
  if (t === 2 || (t >= 100 && t < 200)) return MODO_COMBOIO;
  if (t === 4 || (t >= 1000 && t < 1100)) return MODO_BARCO;
  const mf = String(modoDoFeed || '').toLowerCase();
  // "Autocarro / Barco" (feeds mistos) fica rodoviário: só conta quando o feed é só desse modo
  if (/autocarro|trólecar/.test(mf)) return MODO_RODOVIARIO;
  if (mf.includes('metro')) return MODO_METRO;
  if (mf.includes('comboio')) return MODO_COMBOIO;
  if (mf.includes('barco')) return MODO_BARCO;
  return MODO_RODOVIARIO;
}

export interface Padrao {
  feed: string; // feed original (para os serviços ativos)
  feedSaida: string; // a "cmh" passa a Carris Metropolitana
  route: string;
  routeIdx: number;
  /** MODO_RODOVIARIO, MODO_METRO, MODO_COMBOIO ou MODO_BARCO */
  modo: number;
  stops: Int32Array;
  nT: number;
  dep: Int32Array;
  arr: Int32Array;
  seq: Int32Array;
  pick: Uint8Array; // 1 = não se pode entrar aqui
  drop?: Uint8Array; // 1 = não se pode sair aqui (drop_off_type = 1)
  tripId: string[];
  service: string[];
  headsign: string[];
  /** Linha sem horários (UNIR): só entra na pesquisa "sint", com viagens estimadas */
  freq?: boolean;
  /** Sentido da linha (só nas freq) */
  dir?: number;
  /** stop_sequence de cada posição (só nas freq) */
  fseq?: Int32Array;
}

export interface Indice {
  db: unknown;
  construidoEm: number;
  stopId: string[];
  stopIdx: Map<string, number>;
  lat: Float64Array;
  lon: Float64Array;
  padroes: Padrao[];
  psStart: Int32Array;
  psPat: Int32Array;
  psPos: Int32Array;
  grelha: Map<number, number[]>;
  /** Como a grelha, mas também com as paragens que só têm linhas estimadas (UNIR) */
  grelhaS: Map<number, number[]>;
  viz: Map<number, { ids: Int32Array; min: Uint8Array }>;
  vizS: Map<number, { ids: Int32Array; min: Uint8Array }>;
  /** As vizinhas de todas as paragens, seguidas (as da paragem s: de ini[s] a ini[s+1]); enche-se depois do arranque, até `ate` */
  vizTodas?: { ini: Int32Array; ids: Int32Array; min: Uint8Array; ate: number };
  nRotas: number;
  /** 1 = a paragem tem pelo menos uma linha de metro, comboio ou barco */
  estacao: Uint8Array;
  /** A UNIR tem horários na base (feed "unirh"): entra na pesquisa normal e as pesquisas estimadas ("sint") deixam de ser precisas */
  unirComHorarios?: boolean;
}

export interface Corrida { pat: number; t: number; b: number; a: number; /** 86400 = viagem de ontem (24:xx); -86400 = amanhã */ desvio?: number }
export interface Jornada { k: number; rides: Corrida[]; destStop: number; chegada: number; /** Previsões em direto usadas na pesquisa (para as horas do percurso) */ rt?: CamadaTempoReal }

function distM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000, p = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * p) / 2) ** 2 + Math.cos(aLat * p) * Math.cos(bLat * p) * Math.sin(((bLon - aLon) * p) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const minAPe = (m: number) => Math.max(1, Math.round((m * DESVIO_RUAS) / M_POR_MIN));
const celulaY = (lat: number) => Math.floor(lat / 0.003);
const celulaX = (lon: number) => Math.floor(lon / 0.004);
const chaveCelula = (cy: number, cx: number) => (cy + 50000) * 200000 + (cx + 50000);

// ------------------------------------------------------------------------------------
// Construção
// ------------------------------------------------------------------------------------
let atual: Indice | null = null;
let aConstruir = false;
let ultimaFalha = 0;
export let estadoIndice = 'por construir';

export function indicePronto(): Indice | null {
  let db: unknown;
  try { db = getDatabase(); } catch { return atual; }
  if (atual && atual.db === db) return atual;
  if (!aConstruir && Date.now() - ultimaFalha > 60 * 1000) {
    aConstruir = true;
    lerOuConstruir(db)
      .then((ix) => { atual = ix; prepararVizinhos(ix).catch((e) => console.warn('[Planeador] vizinhas:', e?.message || e)); estadoIndice = `pronto (${ix.padroes.length} padrões, ${ix.stopId.length} paragens, ${ix.construidoEm} ms)`; console.log(`[Planeador] índice ${estadoIndice}`); })
      .catch((e) => { ultimaFalha = Date.now(); estadoIndice = `falhou: ${e?.message || e}`; console.warn('[Planeador] índice:', e?.message || e); })
      .finally(() => { aConstruir = false; });
  }
  return atual; // enquanto a nova versão se constrói, usa-se a anterior
}

const tick = () => new Promise<void>((r) => setImmediate(r));

/**
 * Logo a seguir a um arranque (versão ou dados novos) o índice demora ~16 s a ficar pronto; sem ele o planeador usa o motor
 * SQL, mais lento e com piores percursos (Parque Nascente → Parque Maia: sem o metro F + C). Espera-se um pouco por ele.
 */
export async function esperarIndice(maxMs = 20_000): Promise<Indice | null> {
  const fim = Date.now() + maxMs;
  let ix = indicePronto();
  while (!ix && aConstruir && Date.now() < fim) {
    await new Promise((r) => setTimeout(r, 250));
    ix = indicePronto();
  }
  return ix;
}

/** O índice guardado em disco para esta base e este código; se não houver, constrói-se e guarda-se para o próximo arranque */
async function lerOuConstruir(db: unknown): Promise<Indice> {
  const t0 = Date.now();
  estadoIndice = 'a construir…';
  const chave = chaveDoIndice(db, getAppState<string>('dataset_built_at'));
  if (chave) {
    try {
      const guardado = await lerIndice(FICHEIRO_INDICE, chave, db);
      if (guardado) { guardado.construidoEm = Date.now() - t0; console.log('[Planeador] índice lido do disco'); return guardado; }
    } catch (e: any) { console.warn('[Planeador] índice guardado:', e?.message || e); }
  }
  const ix = await construir(db);
  if (chave) guardarIndice(FICHEIRO_INDICE, chave, ix).catch((e) => console.warn('[Planeador] guardar o índice:', e?.message || e));
  return ix;
}

/** Está a ser preparado (arranque ou base nova sem índice anterior)? */
export const indiceAPreparar = () => !atual && aConstruir;

async function construir(dbAny: any): Promise<Indice> {
  const t0 = Date.now();
  estadoIndice = 'a construir…';
  let ultimoTick = Date.now();
  const cede = async () => { if (Date.now() - ultimoTick > 25) { await tick(); ultimoTick = Date.now(); } };

  // --- paragens
  const stopIdx = new Map<string, number>();
  const stopId: string[] = [];
  const latA: number[] = [];
  const lonA: number[] = [];
  const addStop = (id: string, lat: number, lon: number) => {
    const i = stopId.length;
    stopIdx.set(id, i); stopId.push(id); latA.push(lat); lonA.push(lon);
    return i;
  };
  for (const r of dbAny.prepare('SELECT stop_id, stop_lat, stop_lon FROM stops WHERE COALESCE(location_type, 0) = 0').all() as any[]) {
    const lat = Number(r.stop_lat), lon = Number(r.stop_lon);
    addStop(String(r.stop_id), Number.isFinite(lat) ? lat : NaN, Number.isFinite(lon) ? lon : NaN);
  }
  await tick();

  // --- viagens
  // um metro publicado como duas viagens conta uma vez (Metro do Porto, A e F): fica a que faz o caminho todo
  const gemeas = viagensGemeas();
  const trips = (dbAny.prepare('SELECT trip_id, feed_id, route_id, service_id, trip_headsign FROM trips').all() as any[]).filter((t) => !gemeas.inteiras.has(t.trip_id));
  for (const t of trips) if (gemeas.destino.has(t.trip_id)) t.trip_headsign = gemeas.destino.get(t.trip_id);
  const nTrips = trips.length;
  const tripMap = new Map<string, number>();
  const tFeed: string[] = new Array(nTrips), tRoute: string[] = new Array(nTrips), tSvc: string[] = new Array(nTrips), tHs: string[] = new Array(nTrips), tId: string[] = new Array(nTrips);
  for (let i = 0; i < nTrips; i++) {
    const r = trips[i];
    tId[i] = String(r.trip_id); tFeed[i] = String(r.feed_id); tRoute[i] = String(r.route_id);
    tSvc[i] = r.service_id == null ? '' : String(r.service_id); tHs[i] = r.trip_headsign == null ? '' : String(r.trip_headsign);
    tripMap.set(tId[i], i);
  }
  trips.length = 0;
  await tick();

  // --- horários (por blocos, para não bloquear o servidor)
  const total = Number((dbAny.prepare('SELECT COUNT(*) AS n FROM stop_times').get() as any).n) || 0;
  let temDrop = false;
  try { temDrop = (dbAny.prepare('PRAGMA table_info(stop_times)').all() as Array<{ name: string }>).some((c) => c.name === 'drop_off_type'); } catch { temDrop = false; }
  const fTripL: number[] = [], fStopL: number[] = [], fArrL: number[] = [], fDepL: number[] = [], fSeqL: number[] = [];
  const fPickL: number[] = [], fDropL: number[] = [];
  const q = dbAny.prepare(
    temDrop
      ? 'SELECT id, trip_id, stop_id, arrival_secs AS a, departure_secs AS d, stop_sequence AS s, pickup_type AS p, drop_off_type AS o FROM stop_times WHERE id > ? ORDER BY id LIMIT 80000'
      : 'SELECT id, trip_id, stop_id, arrival_secs AS a, departure_secs AS d, stop_sequence AS s, pickup_type AS p FROM stop_times WHERE id > ? ORDER BY id LIMIT 80000',
  );
  let ultimoId = 0;
  for (;;) {
    const rows = q.all(ultimoId) as any[];
    if (!rows.length) break;
    for (const r of rows) {
      ultimoId = r.id;
      const ti = tripMap.get(r.trip_id);
      if (ti === undefined) continue;
      let sid: string = r.stop_id;
      if (tFeed[ti] === 'cmh' && sid.startsWith('cmh:')) sid = `cm:${sid.slice(4)}`;
      else if (tFeed[ti] === 'unirh' && sid.startsWith('unirh:')) sid = `unir:${sid.slice(6)}`; // horários da UNIR (TMP): paragens da AMP
      let si = stopIdx.get(sid);
      if (si === undefined) si = addStop(sid, NaN, NaN);
      let a = r.a == null ? -1 : Number(r.a), d = r.d == null ? -1 : Number(r.d);
      if (a < 0) a = d;
      if (d < 0) d = a;
      fTripL.push(ti); fStopL.push(si); fArrL.push(a); fDepL.push(d); fSeqL.push(Number(r.s) || 0);
      fPickL.push(Number(r.p) === 1 || d < 0 ? 1 : 0);
      fDropL.push(temDrop && Number(r.o) === 1 ? 1 : 0);
    }
    await cede();
  }

  // frequencies.txt: cada janela vira viagens sintéticas (a viagem-modelo dá os intervalos entre paragens)
  try {
    const freqs = dbAny.prepare('SELECT trip_id, start_time_secs AS s, end_time_secs AS e, headway_secs AS h, exact_times AS x FROM frequencies').all() as Array<{ trip_id: string; s: number; e: number; h: number; x: number }>;
    if (freqs.length) {
      const porViagem = new Map<number, number[]>();
      for (let i = 0; i < fTripL.length; i++) {
        let l = porViagem.get(fTripL[i]);
        if (!l) { l = []; porViagem.set(fTripL[i], l); }
        l.push(i);
      }
      for (const f of freqs) {
        const ti = tripMap.get(String(f.trip_id));
        if (ti === undefined || !(f.h > 0) || f.e <= f.s) continue;
        const idxs = porViagem.get(ti);
        if (!idxs || idxs.length < 2) continue;
        const t0 = fDepL[idxs[0]] >= 0 ? fDepL[idxs[0]] : fArrL[idxs[0]];
        if (t0 < 0) continue;
        for (let start = f.s; start < f.e; start += f.h) {
          if (start === t0) continue; // a viagem-modelo já está no índice
          const novo = tId.length;
          tId.push(`${tId[ti]}#${start}`); tFeed.push(tFeed[ti]); tRoute.push(tRoute[ti]); tSvc.push(tSvc[ti]); tHs.push(tHs[ti]);
          tripMap.set(tId[novo], novo);
          const delta = start - t0;
          for (const i of idxs) {
            fTripL.push(novo); fStopL.push(fStopL[i]);
            fArrL.push(fArrL[i] < 0 ? -1 : fArrL[i] + delta);
            fDepL.push(fDepL[i] < 0 ? -1 : fDepL[i] + delta);
            fSeqL.push(fSeqL[i]); fPickL.push(fPickL[i]); fDropL.push(fDropL[i]);
          }
        }
      }
    }
  } catch { /* sem frequencies */ }

  const nTrips2 = tId.length;
  const n = fTripL.length;
  const fTrip = Int32Array.from(fTripL), fStop = Int32Array.from(fStopL), fArr = Int32Array.from(fArrL), fDep = Int32Array.from(fDepL), fSeq = Int32Array.from(fSeqL);
  const fPick = Uint8Array.from(fPickL), fDrop = Uint8Array.from(fDropL);
  void total;

  // --- ordenar por viagem (ordenação por contagem) e agrupar em padrões
  const off = new Int32Array(nTrips2 + 1);
  for (let i = 0; i < n; i++) off[fTrip[i] + 1]++;
  for (let i = 0; i < nTrips2; i++) off[i + 1] += off[i];
  const cursor = off.slice(0, nTrips2);
  const ord = new Int32Array(n);
  for (let i = 0; i < n; i++) ord[cursor[fTrip[i]]++] = i;
  await cede();

  // classe de transporte de cada linha (metro, comboio, barco, rodoviário), para poder pesquisar só um tipo
  const classeRota = new Map<string, number>();
  try {
    const modoFeed = new Map<string, string>();
    for (const f of dbAny.prepare('SELECT id, mode FROM feeds').all() as any[]) modoFeed.set(String(f.id), String(f.mode || ''));
    for (const r of dbAny.prepare('SELECT route_id, feed_id, route_type FROM routes').all() as any[]) {
      const feed = String(r.feed_id), route = String(r.route_id);
      const classe = classeDeTransporte(r.route_type, modoFeed.get(feed) || modoFeed.get(feed === 'carris_metropolitana' ? 'cmh' : feed === 'unir' ? 'unirh' : feed));
      classeRota.set(`${feed}|${route}`, classe);
      // As viagens da CM/UNIR vêm como cmh/unirh; as linhas estão em carris_metropolitana/unir
      if (feed === 'carris_metropolitana' || feed === 'cmh') {
        classeRota.set(`cmh|${route}`, classe);
        classeRota.set(`carris_metropolitana|${route}`, classe);
        if (route.startsWith('cm:')) classeRota.set(`cmh|cmh:${route.slice(3)}`, classe);
        if (route.startsWith('cmh:')) classeRota.set(`carris_metropolitana|cm:${route.slice(4)}`, classe);
      }
      if (feed === 'unir' || feed === 'unirh') {
        classeRota.set(`unirh|${route}`, classe);
        classeRota.set(`unir|${route}`, classe);
        if (route.startsWith('unir:')) classeRota.set(`unirh|unirh:${route.slice(5)}`, classe);
        if (route.startsWith('unirh:')) classeRota.set(`unir|unir:${route.slice(6)}`, classe);
      }
    }
  } catch (e: any) {
    console.warn('[Planeador] tipos de transporte das linhas:', e?.message || e);
  }

  const routeIdxMap = new Map<string, number>();
  const grupos = new Map<string, { feed: string; route: string; stops: Int32Array; trips: number[] }>();
  for (let t = 0; t < nTrips2; t++) {
    const ini = off[t], fim = off[t + 1];
    const len = fim - ini;
    if (len < 2) continue;
    let ordenado = true;
    for (let j = ini + 1; j < fim; j++) if (fSeq[ord[j]] < fSeq[ord[j - 1]]) { ordenado = false; break; }
    if (!ordenado) {
      const fatia = Array.from(ord.subarray(ini, fim)).sort((x, y) => fSeq[x] - fSeq[y]);
      for (let j = 0; j < len; j++) ord[ini + j] = fatia[j];
    }
    let h1 = 2166136261, h2 = 5381;
    for (let j = ini; j < fim; j++) {
      const s = fStop[ord[j]];
      h1 = Math.imul(h1 ^ s, 16777619) >>> 0;
      h2 = (Math.imul(h2, 33) + s) >>> 0;
    }
    const chave = `${tFeed[t]}|${tRoute[t]}|${len}|${h1}|${h2}`;
    let g = grupos.get(chave);
    if (!g) {
      const stops = new Int32Array(len);
      for (let j = 0; j < len; j++) stops[j] = fStop[ord[ini + j]];
      g = { feed: tFeed[t], route: tRoute[t], stops, trips: [] };
      grupos.set(chave, g);
    }
    g.trips.push(t);
    if ((t & 4095) === 0) await cede();
  }

  const padroes: Padrao[] = [];
  for (const g of grupos.values()) {
    const nS = g.stops.length;
    // viagens por hora de partida na primeira paragem
    const primeira = (t: number) => fDep[ord[off[t]]];
    g.trips.sort((x, y) => primeira(x) - primeira(y));
    // Horas de cada viagem (as paragens sem hora herdam a anterior; os inícios sem hora, a primeira conhecida)
    const horas = g.trips.map((t) => {
      const ini = off[t];
      const d0 = new Int32Array(nS), a0 = new Int32Array(nS), s0 = new Int32Array(nS), p0 = new Uint8Array(nS), o0 = new Uint8Array(nS);
      let ultimo = -1;
      for (let j = 0; j < nS; j++) {
        const f = ord[ini + j];
        let d = fDep[f], a = fArr[f];
        let pk = fPick[f];
        if (d < 0) { d = ultimo; a = ultimo; pk = 1; }
        if (d >= 0) ultimo = d;
        d0[j] = d; a0[j] = a < 0 ? d : a; s0[j] = fSeq[f]; p0[j] = pk; o0[j] = fDrop[f];
      }
      let j = 0;
      while (j < nS && d0[j] < 0) j++;
      if (j > 0 && j < nS) for (let x = 0; x < j; x++) { d0[x] = d0[j]; a0[x] = d0[j]; p0[x] = 1; }
      return { d0, a0, s0, p0, o0 };
    });
    // O motor (RAPTOR) só funciona se nenhuma viagem ultrapassar a anterior no mesmo padrão: procura a viagem por pesquisa
    // binária na hora de cada paragem. Viagens que ultrapassam (percursos expresso, horários de ponta mais rápidos) vão para
    // um padrão à parte. Sem isto o motor apanhava autocarros que já tinham passado (Baixa → Colombo: 731, 726 e 767 com
    // horas a andar para trás, marcado «Mais rápido»).
    const subgrupos: number[][] = [];
    for (let k = 0; k < g.trips.length; k++) {
      const h = horas[k];
      let destino: number[] | undefined;
      for (const sg of subgrupos) {
        const u = horas[sg[sg.length - 1]];
        let ok = true;
        for (let j = 0; j < nS; j++) if (h.d0[j] < u.d0[j] || h.a0[j] < u.a0[j]) { ok = false; break; }
        if (ok) { destino = sg; break; }
      }
      if (destino) destino.push(k); else subgrupos.push([k]);
    }
    let ri = routeIdxMap.get(`${g.feed}|${g.route}`);
    if (ri === undefined) { ri = routeIdxMap.size; routeIdxMap.set(`${g.feed}|${g.route}`, ri); }
    for (const sg of subgrupos) {
      const nT = sg.length;
      const dep = new Int32Array(nT * nS), arr = new Int32Array(nT * nS), seq = new Int32Array(nT * nS), pick = new Uint8Array(nT * nS), drop = new Uint8Array(nT * nS);
      sg.forEach((k, i) => {
        const h = horas[k];
        dep.set(h.d0, i * nS); arr.set(h.a0, i * nS); seq.set(h.s0, i * nS); pick.set(h.p0, i * nS); drop.set(h.o0, i * nS);
      });
      const trips = sg.map((k) => g.trips[k]);
      padroes.push({
        feed: g.feed, feedSaida: g.feed === 'cmh' ? 'carris_metropolitana' : g.feed === 'unirh' ? 'unir' : g.feed, route: g.route, routeIdx: ri,
        modo: classeRota.get(`${g.feed}|${g.route}`)
          ?? classeRota.get(`${g.feed === 'cmh' ? 'carris_metropolitana' : g.feed === 'unirh' ? 'unir' : g.feed}|${g.route.startsWith('cmh:') ? `cm:${g.route.slice(4)}` : g.route.startsWith('unirh:') ? `unir:${g.route.slice(6)}` : g.route}`)
          ?? MODO_RODOVIARIO,
        stops: g.stops, nT, dep, arr, seq, pick, drop,
        tripId: trips.map((t) => tId[t]), service: trips.map((t) => tSvc[t]), headsign: trips.map((t) => tHs[t]),
      });
    }
    if ((padroes.length & 255) === 0) await cede();
  }
  grupos.clear();

  // --- linhas da UNIR sem horários: um padrão "freq" por linha e sentido (a hora vem de uma espera média, não de viagens).
  // Com os horários da UNIR na base (feed "unirh", GTFS da TMP) não fazem falta: a UNIR entra como as outras linhas.
  const unirComHorarios = tFeed.some((f) => f === 'unirh');
  if (!unirComHorarios) try {
    const linhasU = dbAny.prepare(
      `SELECT sr.route_id AS r, sr.direction_id AS d, sr.stop_id AS s, sr.stop_sequence AS q FROM stop_routes sr
       JOIN stops st ON st.stop_id = sr.stop_id WHERE st.feed_id = 'unir' ORDER BY sr.route_id, sr.direction_id, sr.stop_sequence`,
    ).all() as Array<{ r: string; d: number; s: string; q: number }>;
    const porLinha = new Map<string, Array<{ r: string; d: number; s: number; q: number }>>();
    for (const x of linhasU) {
      const si = stopIdx.get(x.s);
      if (si === undefined) continue;
      const k = `${x.r}|${x.d}`;
      let l = porLinha.get(k);
      if (!l) { l = []; porLinha.set(k, l); }
      l.push({ r: x.r, d: x.d, s: si, q: x.q });
    }
    for (const l of porLinha.values()) {
      if (l.length < 2) continue;
      let ri = routeIdxMap.get(`unir|${l[0].r}`);
      if (ri === undefined) { ri = routeIdxMap.size; routeIdxMap.set(`unir|${l[0].r}`, ri); }
      padroes.push({
        feed: 'unir', feedSaida: 'unir', route: l[0].r, routeIdx: ri, modo: MODO_RODOVIARIO,
        stops: Int32Array.from(l.map((x) => x.s)), nT: 0,
        dep: new Int32Array(0), arr: new Int32Array(0), seq: new Int32Array(0), pick: new Uint8Array(0),
        tripId: [], service: [], headsign: [],
        freq: true, dir: l[0].d, fseq: Int32Array.from(l.map((x) => x.q)),
      });
    }
  } catch (e: any) {
    console.warn('[Planeador] linhas estimadas da UNIR:', e?.message || e);
  }
  await tick();

  // --- paragem -> (padrão, posição)
  const nStops = stopId.length;
  const psStart = new Int32Array(nStops + 1);
  let somaPos = 0;
  for (const p of padroes) { for (let j = 0; j < p.stops.length; j++) psStart[p.stops[j] + 1]++; somaPos += p.stops.length; }
  for (let i = 0; i < nStops; i++) psStart[i + 1] += psStart[i];
  const cur = psStart.slice(0, nStops);
  const psPat = new Int32Array(somaPos), psPos = new Int32Array(somaPos);
  padroes.forEach((p, pi) => { for (let j = 0; j < p.stops.length; j++) { const s = p.stops[j]; const x = cur[s]++; psPat[x] = pi; psPos[x] = j; } });
  await cede();

  const lat = Float64Array.from(latA), lon = Float64Array.from(lonA);
  const grelha = new Map<number, number[]>();
  const grelhaS = new Map<number, number[]>();
  const temReal = new Uint8Array(nStops);
  const estacao = new Uint8Array(nStops);
  for (const p of padroes) {
    if (!p.freq) for (let j = 0; j < p.stops.length; j++) temReal[p.stops[j]] = 1;
    if (p.modo !== MODO_RODOVIARIO) for (let j = 0; j < p.stops.length; j++) estacao[p.stops[j]] = 1;
  }
  for (let s = 0; s < nStops; s++) {
    if (psStart[s + 1] === psStart[s] || !Number.isFinite(lat[s]) || !Number.isFinite(lon[s])) continue;
    const k = chaveCelula(celulaY(lat[s]), celulaX(lon[s]));
    const ls = grelhaS.get(k);
    if (ls) ls.push(s); else grelhaS.set(k, [s]);
    if (!temReal[s]) continue; // só com linhas estimadas: fora da pesquisa normal
    const l = grelha.get(k);
    if (l) l.push(s); else grelha.set(k, [s]);
  }

  return { db: dbAny, construidoEm: Date.now() - t0, stopId, stopIdx, lat, lon, padroes, psStart, psPat, psPos, grelha, grelhaS, viz: new Map(), vizS: new Map(), nRotas: routeIdxMap.size, estacao, unirComHorarios };
}

/** Constrói o índice a partir de uma base (testes e arranque). */
export async function construirIndice(dbAny: any): Promise<Indice> {
  return construir(dbAny);
}

/**
 * Minutos a pé pelas ruas entre duas paragens, já medidos num percurso mostrado (planeador.ts). A pesquisa conta os transbordos em
 * linha reta × 1,3; quando as ruas dão mais, o percurso «ganhava», escondia os outros e no fim era deitado fora por não caber entre
 * os dois transportes. Aprende-se o tempo a sério e a pesquisa seguinte já o usa.
 */
const minutosPelasRuas = new Map<string, number>();
const MAX_MEDIDOS = 100_000;
/** Guarda o tempo medido entre duas paragens (nos dois sentidos). Devolve true se mudou o que a pesquisa usava. */
export function aprenderTransbordo(ix: Indice, de: string, para: string, minutos: number): boolean {
  const a = ix.stopIdx.get(de), b = ix.stopIdx.get(para);
  if (a === undefined || b === undefined || a === b || !Number.isFinite(minutos)) return false;
  const min = Math.max(1, Math.min(255, Math.round(minutos)));
  if (minutosPelasRuas.size > MAX_MEDIDOS) minutosPelasRuas.clear();
  let mudou = false;
  for (const [x, y] of [[a, b], [b, a]]) {
    minutosPelasRuas.set(`${ix.stopId[x]}|${ix.stopId[y]}`, min);
    for (const cache of [ix.viz, ix.vizS]) {
      const v = cache.get(x);
      const i = v ? v.ids.indexOf(y) : -1;
      if (v && i >= 0 && v.min[i] !== min) { v.min[i] = min; mudou = true; }
    }
    const T = ix.vizTodas;
    if (T && x < T.ate) for (let i = T.ini[x]; i < T.ini[x + 1]; i++) if (T.ids[i] === y && T.min[i] !== min) { T.min[i] = min; mudou = true; }
  }
  return mudou;
}

/** As paragens a que se vai a pé a partir de `s` e os minutos até cada uma (junta-as às listas `ids` e `mins`) */
function juntarVizinhas(ix: Indice, grade: Map<number, number[]>, s: number, ids: number[], mins: number[]): void {
  if (!Number.isFinite(ix.lat[s]) || !Number.isFinite(ix.lon[s])) return;
  const cy = celulaY(ix.lat[s]), cx = celulaX(ix.lon[s]);
  // Células de ~330 m: duas para cada lado chegam aos 500 m das estações
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const celula = grade.get(chaveCelula(cy + dy, cx + dx));
    if (!celula) continue;
    for (const o of celula) {
      if (o === s) continue;
      const m = distM(ix.lat[s], ix.lon[s], ix.lat[o], ix.lon[o]);
      const raio = ix.estacao && (ix.estacao[s] || ix.estacao[o]) ? RAIO_VIZ_ESTACAO : RAIO_VIZ;
      if (m <= raio) { ids.push(o); mins.push(minutosPelasRuas.get(`${ix.stopId[s]}|${ix.stopId[o]}`) ?? Math.min(255, minAPe(m))); }
    }
  }
}

/**
 * Calcula de uma vez as vizinhas de todas as paragens, aos bocados para não prender o servidor. Antes cada pesquisa calculava as que
 * lhe faltavam e a memória só guardava 50 mil: com 98 mil paragens (30/12/2026) uma pesquisa pelo país todo enchia-a e esvaziava-a
 * várias vezes, e Aveiro → Oliveirinha demorava 9 s. Em listas seguidas ocupa poucos MB, fora da memória do JavaScript.
 */
export async function prepararVizinhos(ix: Indice): Promise<void> {
  if (ix.vizTodas) return;
  const S = ix.stopId.length;
  const T = ix.vizTodas = { ini: new Int32Array(S + 1), ids: new Int32Array(S * 16 + 1024), min: new Uint8Array(S * 16 + 1024), ate: 0 };
  let n = 0, fatia = Date.now();
  const ids: number[] = [], mins: number[] = [];
  for (let s = 0; s < S; s++) {
    ids.length = 0; mins.length = 0;
    juntarVizinhas(ix, ix.grelha, s, ids, mins);
    if (n + ids.length > T.ids.length) {
      const maior = Math.max(T.ids.length * 2, n + ids.length);
      const i2 = new Int32Array(maior), m2 = new Uint8Array(maior);
      i2.set(T.ids); m2.set(T.min); T.ids = i2; T.min = m2;
    }
    T.ids.set(ids, n); T.min.set(mins, n);
    n += ids.length; T.ini[s + 1] = n; T.ate = s + 1;
    if ((s & 63) === 0 && Date.now() - fatia > 8) { await tick(); fatia = Date.now(); }
  }
  T.ids = T.ids.slice(0, n); T.min = T.min.slice(0, n);
  ix.viz.clear();
}

/** As vizinhas de `s`: posições `de` a `fim` das listas `ids` e `min` */
function vizinhos(ix: Indice, s: number, sint = false): { ids: Int32Array; min: Uint8Array; de: number; fim: number } {
  const T = ix.vizTodas;
  if (!sint && T && s < T.ate) return { ids: T.ids, min: T.min, de: T.ini[s], fim: T.ini[s + 1] };
  const cache = sint ? ix.vizS : ix.viz;
  let v = cache.get(s);
  if (!v) {
    const ids: number[] = [], mins: number[] = [];
    juntarVizinhas(ix, sint ? ix.grelhaS : ix.grelha, s, ids, mins);
    v = { ids: Int32Array.from(ids), min: Uint8Array.from(mins) };
    if (cache.size > 50000) cache.clear();
    cache.set(s, v);
  }
  return { ids: v.ids, min: v.min, de: 0, fim: v.ids.length };
}

/** Mais depressa do que qualquer transporte do país (o Alfa Pendular chega aos 220 km/h), para o corte não tirar percursos bons */
const M_POR_SEG_MAX = 70;
/**
 * O que vale a pena visitar entre a partida e o destino (escreve em `fora` e `falta`, que vêm a zeros). `fora`: paragens a que nenhum percurso sensato vai (ida e volta até lá mais
 * comprida do que duas vezes a viagem e 150 km). `falta`: os segundos que, no mínimo, faltam de cada paragem ao destino. Sem isto,
 * quando ao pé do destino passavam poucos autocarros, a pesquisa corria o país inteiro para ir de um lado ao outro da mesma cidade.
 */
function zonaDaViagem(ix: Indice, origem: number, destino: number, fora: Uint8Array, falta: Int32Array): void {
  const la1 = ix.lat[origem], lo1 = ix.lon[origem], la2 = ix.lat[destino], lo2 = ix.lon[destino];
  if (![la1, lo1, la2, lo2].every(Number.isFinite)) return;
  const S = ix.stopId.length, ky = 111_000, kx = 111_000 * Math.cos((((la1 + la2) / 2) * Math.PI) / 180);
  const plano = (la: number, lo: number, lb: number, lc: number) => Math.hypot((la - lb) * ky, (lo - lc) * kx);
  const limite = 2 * plano(la1, lo1, la2, lo2) + 150_000;
  for (let s = 0; s < S; s++) {
    const la = ix.lat[s], lo = ix.lon[s];
    if (!(la === la) || !(lo === lo)) continue;
    const dy = (la - la2) * ky, dx = (lo - lo2) * kx, ey = (la - la1) * ky, ex = (lo - lo1) * kx;
    const ate = Math.sqrt(dy * dy + dx * dx);
    if (ate + Math.sqrt(ey * ey + ex * ex) > limite) fora[s] = 1;
    if (ate > 5000) falta[s] = Math.floor((ate - 5000) / M_POR_SEG_MAX); // 5 km de folga: as várias paragens à volta do destino
  }
}

// ------------------------------------------------------------------------------------
// Pesquisa (RAPTOR)
// ------------------------------------------------------------------------------------
export interface PedidoPesquisa {
  origens: Array<{ stop: number; t: number }>; // paragem e hora (s) a que lá se chega a pé
  destinos: Map<number, number>; // paragem -> segundos a pé até ao destino
  ativo: (feed: string) => Set<string>;
  /**
   * Vários dias de serviço no mesmo eixo temporal (hoje, ontem com desvio 86400, amanhã com -86400).
   * Sem isto a pesquisa usa só `ativo` (testes e chamadas antigas).
   */
  dias?: Array<{ desvio: number; ativo: (feed: string) => Set<string> }>;
  maxK: number; // máximo de viagens (transbordos + 1)
  limiteSaida: number; // não entra em viagens que partam depois disto
  orcamentoMs: number;
  /**
   * Se existir, a pesquisa não pára no melhor destino: guarda, para CADA paragem de `destinos`, os percursos
   * (um por número de viagens que melhora a hora de chegada). A hora de `chegada` conta o tempo a pé do destino.
   */
  todosAlvos?: Map<number, Jornada[]>;
  /**
   * Inclui as linhas sem horários (UNIR) como se passassem de ESPERA_SINT em ESPERA_SINT segundos, a PASSO_SINT s por
   * paragem. Serve para descobrir combinações; as horas reais vêm depois da AMP (pelo telemóvel).
   */
  sint?: boolean;
  /** Só a pesquisa com estes meios de transporte (máscara BIT_METRO | BIT_COMBOIO | BIT_BARCO), sem a normal nem as alternativas */
  soModos?: number;
  /** Tempo real (tempoRealPlaneador.ts): atrasos, paragens já passadas ou saltadas e viagens suprimidas, por padrão */
  rt?: CamadaTempoReal;
  /**
   * Segundos: no 1.º autocarro, uma viagem sem previsão em direto pode ser apanhada até este tempo depois da hora do horário
   * (os autocarros vêm muitas vezes atrasados). Só para a pesquisa "pode ainda não ter passado" (planeador.ts). Um número vale
   * para todos; uma função dá a folga de cada feed (medida nos atrasos reais: atrasosMedidos.ts). No máximo 5 min.
   */
  folgaSemDireto?: number | ((feed: string) => number);
}

/** Paragens com serviço (de feeds com horários) a menos de `raio` metros (máx. ~330 m com esta grelha) */
export function paragensProximas(ix: Indice, lat: number, lon: number, raio: number): Array<{ idx: number; dist: number }> {
  const out: Array<{ idx: number; dist: number }> = [];
  const cy = celulaY(lat), cx = celulaX(lon);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    for (const o of ix.grelha.get(chaveCelula(cy + dy, cx + dx)) || []) {
      const m = distM(lat, lon, ix.lat[o], ix.lon[o]);
      if (m <= raio) out.push({ idx: o, dist: m });
    }
  }
  return out.sort((a, b) => a.dist - b.dist);
}

/**
 * As tabelas de trabalho de uma pesquisa (~20 MB com 106 mil paragens). Reaproveitam-se: criá-las de novo em cada pesquisa (dezenas por
 * percurso) obrigava o motor a limpar a memória toda a cada percurso, e com a app ligada há horas um percurso de 0,5 s passava a
 * demorar 3 s (31/12/2026).
 */
interface Mesa {
  S: number; P: number; K: number;
  tau: Int32Array[]; kind: Uint8Array[]; pPat: Int32Array[]; pT: Int32Array[]; pB: Int32Array[]; pA: Int32Array[]; pFrom: Int32Array[]; rk: Int32Array[]; pDesvio: Int32Array[];
  best: Int32Array; bestTransit: Int32Array; qPos: Int32Array; marca: Int32Array; transito: Uint8Array; fora: Uint8Array; falta: Int32Array;
}
/** As tabelas livres. Cada pesquisa a decorrer tem as suas; guardam-se no máximo estas quando acabam */
const mesasLivres: Mesa[] = [];
const MAX_MESAS = 2;

function pegarMesa(S: number, P: number, K: number): Mesa {
  for (let i = mesasLivres.length - 1; i >= 0; i--) {
    const m = mesasLivres[i];
    if (m.S !== S || m.P !== P) { mesasLivres.splice(i, 1); continue; } // de uma base anterior
    if (m.K < K) continue;
    mesasLivres.splice(i, 1);
    m.qPos.fill(-1); m.marca.fill(0); m.fora.fill(0); m.falta.fill(0);
    return m;
  }
  const i32 = () => Array.from({ length: K + 1 }, () => new Int32Array(S));
  return {
    S, P, K, tau: i32(), kind: Array.from({ length: K + 1 }, () => new Uint8Array(S)), pPat: i32(), pT: i32(), pB: i32(), pA: i32(), pFrom: i32(), rk: i32(), pDesvio: i32(),
    best: new Int32Array(S), bestTransit: new Int32Array(S), qPos: new Int32Array(P).fill(-1), marca: new Int32Array(S),
    transito: new Uint8Array(S), fora: new Uint8Array(S), falta: new Int32Array(S),
  };
}

function largarMesa(m: Mesa): void {
  // Entre duas do mesmo tamanho fica a que serve mais pesquisas (K maior)
  if (mesasLivres.length < MAX_MESAS) mesasLivres.push(m);
  else {
    const i = mesasLivres.findIndex((x) => x.K < m.K || x.S !== m.S || x.P !== m.P);
    if (i >= 0) mesasLivres[i] = m;
  }
}
export const mesasGuardadas = (): number => mesasLivres.length;

/**
 * A pesquisa em passos: cede o controlo (yield) entre rondas e de vez em quando dentro de cada ronda, para o servidor poder
 * responder a outros pedidos (e ao /health) durante uma pesquisa longa. Todo o estado é desta chamada (tem uma `Mesa` só para ela).
 */
export function* procurarPassos(ix: Indice, pedido: PedidoPesquisa): Generator<void, Jornada[], void> {
  const mesa = pegarMesa(ix.stopId.length, ix.padroes.length, pedido.maxK);
  try {
    return yield* procurarNaMesa(ix, pedido, mesa);
  } finally {
    largarMesa(mesa);
  }
}

function* procurarNaMesa(ix: Indice, pedido: PedidoPesquisa, mesa: Mesa): Generator<void, Jornada[], void> {
  const { origens, destinos, ativo, maxK, limiteSaida } = pedido;
  const sint = !!pedido.sint;
  const prazo = Date.now() + pedido.orcamentoMs;
  const S = ix.stopId.length, P = ix.padroes.length, K = maxK;
  const diasPedido = pedido.dias && pedido.dias.length ? pedido.dias : [{ desvio: 0, ativo }];
  const baseSaida = origens.length ? Math.min(...origens.map((o) => o.t)) : 0;
  const limiteDaRonda = (k: number) => (k <= 1 ? limiteSaida : Math.max(limiteSaida, baseSaida + 12 * 3600));
  const { tau, kind, pPat, pT, pB, pA, pFrom, rk, pDesvio, best, bestTransit, qPos } = mesa;
  const marca = mesa.marca; // carimbo para não repetir paragens numa ronda
  let carimbo = 0;
  const masks: Array<Array<Uint8Array | undefined>> = diasPedido.map(() => new Array(P));
  const mascara = (p: number, di: number): Uint8Array => {
    let m = masks[di][p];
    if (!m) {
      const pd = ix.padroes[p];
      const ac = diasPedido[di].ativo(pd.feed);
      m = new Uint8Array(pd.nT);
      for (let i = 0; i < pd.nT; i++) if (ac.has(pd.service[i])) m[i] = 1;
      masks[di][p] = m;
    }
    return m;
  };
  // Só nas pesquisas com um destino (no modo «todos os alvos» os destinos estão espalhados)
  const { fora, falta } = mesa;
  if (!pedido.todosAlvos && origens.length && destinos.size) zonaDaViagem(ix, origens[0].stop, destinos.keys().next().value as number, fora, falta);
  const podeSair = (pd: Padrao, t: number, pos: number) => !pd.drop || !pd.drop[t * pd.stops.length + pos];

  type ViagemAchada = { t: number; desvio: number; dep: number };
  /** primeira viagem ativa (hoje / ontem 24:xx / amanhã), com entrada permitida, que parte desta paragem depois de "min" */
  const acharViagem = (p: number, pos: number, min: number, k: number): ViagemAchada | null => {
    const pd = ix.padroes[p];
    const nS = pd.stops.length;
    const limite = limiteDaRonda(k);
    let melhor: ViagemAchada | null = null;
    for (let di = 0; di < diasPedido.length; di++) {
      const desvio = diasPedido[di].desvio;
      const m = mascara(p, di);
      const minBruto = min + desvio;
      let lo = 0, hi = pd.nT;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (pd.dep[mid * nS + pos] < minBruto) lo = mid + 1; else hi = mid;
      }
      for (let i = lo; i < pd.nT; i++) {
        const dBruto = pd.dep[i * nS + pos];
        if (desvio > 0 && dBruto < 86400) continue; // ontem: só o que passa da meia-noite
        const d = dBruto - desvio;
        if (d > limite) break;
        if (d < min) continue; // nunca uma viagem que já partiu
        if (m[i] && !pd.pick[i * nS + pos]) {
          if (!melhor || d < melhor.dep) melhor = { t: i, desvio, dep: d };
          break;
        }
      }
    }
    return melhor;
  };

  const rt = pedido.rt;
  const folgaPedida = pedido.folgaSemDireto;
  const folgaPorFeed = new Map<string, number>();
  const limitarFolga = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(300, x)) : 0);
  /** Folga do 1.º autocarro sem previsão (0 = nenhuma; metro, comboio e barco nunca têm) */
  const folgaDe = (pd: Padrao): number => {
    if (!folgaPedida || pd.modo !== MODO_RODOVIARIO) return 0;
    if (typeof folgaPedida === 'number') return limitarFolga(folgaPedida);
    let f = folgaPorFeed.get(pd.feed);
    if (f === undefined) { f = limitarFolga(folgaPedida(pd.feed)); folgaPorFeed.set(pd.feed, f); }
    return f;
  };
  /** Hora prevista de uma viagem com previsões (-1 = não se pode usar esta paragem) */
  const horaRt = (pd: Padrao, rp: RtPadrao, t: number, pos: number, chegada: boolean): number => {
    const nS = pd.stops.length;
    const base = chegada ? pd.arr[t * nS + pos] : pd.dep[t * nS + pos];
    if (base < 0) return -1;
    const a = rp.viagens.get(t);
    if (!a) return base;
    const d = a[pos];
    return d === NAO ? -1 : base + d;
  };
  /**
   * Como acharViagem, com as horas previstas: uma viagem atrasada pode partir depois de outras que no horário saíam mais tarde,
   * por isso procura-se desde `min - maior atraso` e fica a que parte primeiro (a partir de `min`) segundo as previsões.
   */
  const acharViagemRt = (p: number, pos: number, min: number, rp: RtPadrao, k: number, minDireto = min): number => {
    const pd = ix.padroes[p];
    const nS = pd.stops.length, m = mascara(p, 0);
    const limite = limiteDaRonda(k);
    const desde = Math.min(min, minDireto) - rp.maxAtraso;
    let lo = 0, hi = pd.nT;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pd.dep[mid * nS + pos] < desde) lo = mid + 1; else hi = mid;
    }
    let melhor = -1, melhorH = INF;
    for (let i = lo; i < pd.nT; i++) {
      const d = pd.dep[i * nS + pos];
      if (d - rp.maxAdianto > melhorH || d - rp.maxAdianto > limite) break;
      if (!m[i] || pd.pick[i * nS + pos]) continue;
      const h = horaRt(pd, rp, i, pos, false);
      // com previsão nesta viagem (e na que se deixa: minDireto), a margem curta
      if (h < 0 || h < (rp.viagens.has(i) ? minDireto : min) || h > limite) continue; // já passou, vai saltar, foi suprimida ou parte antes de se chegar
      if (h < melhorH) { melhorH = h; melhor = i; }
    }
    return melhor;
  };
  /** A chegada a `s` na ronda k veio de uma viagem com previsões em direto (diretamente ou a pé a partir da paragem onde se saiu) */
  const chegouEmDireto = (k: number, s: number): boolean => {
    if (!rt) return false;
    let x = s;
    if (kind[k][x] === 2) x = pFrom[k][x];
    else if (kind[k][x] !== 1) return false;
    return !!rt.get(pPat[k][x])?.viagens.has(pT[k][x]);
  };

  const reconstruir = (k: number, destino: number): Jornada | null => {
    const rides: Corrida[] = [];
    let kk = k, cur = destino, guarda = 0;
    while (kk > 0) {
      if (guarda++ > 40) return null;
      while (kk > 0 && kind[kk][cur] === 0) kk--;
      if (kk === 0) break;
      // a pé vem-se sempre de uma paragem onde se saiu de um transporte nesta mesma ronda (mesmo que lá se chegasse antes a pé)
      if (kind[kk][cur] === 2) cur = pFrom[kk][cur];
      else if (kind[kk][cur] !== 1) return null;
      const pat = pPat[kk][cur], t = pT[kk][cur], b = pB[kk][cur], a = pA[kk][cur], desvio = pDesvio[kk][cur];
      rides.push({ pat, t, b, a, ...(desvio ? { desvio } : {}) });
      cur = ix.padroes[pat].stops[b];
      kk--;
    }
    if (kind[0][cur] !== 3 || !rides.length) return null;
    rides.reverse();
    return { k, rides, destStop: destino, chegada: 0, ...(rt ? { rt } : {}) };
  };

  /** `modos`: máscara de tipos de transporte permitidos (0 = todos); serve para garantir uma opção de metro, comboio ou barco */
  const correr = function* (banidas: Set<number>, modos = 0): Generator<void, Jornada[], void> {
    best.fill(INF);
    bestTransit.fill(INF);
    for (let k = 0; k <= K; k++) { tau[k].fill(INF); kind[k].fill(0); rk[k].fill(-1); pDesvio[k].fill(0); }
    let alvo = INF; // melhor hora de chegada ao destino (para podar)
    let referencia = INF; // última chegada já apresentada
    const saida: Jornada[] = [];
    let marcados: number[] = [];
    for (const o of origens) {
      if (o.t < tau[0][o.stop]) {
        if (tau[0][o.stop] === INF) marcados.push(o.stop);
        tau[0][o.stop] = o.t; best[o.stop] = o.t; kind[0][o.stop] = 3;
      }
    }
    for (let k = 1; k <= K; k++) {
      if (Date.now() > prazo) break;
      yield;
      tau[k].set(tau[k - 1]); rk[k].set(rk[k - 1]);
      const tocados: number[] = [];
      const transitoNesta = mesa.transito.fill(0);
      for (const s of marcados) {
        for (let j = ix.psStart[s]; j < ix.psStart[s + 1]; j++) {
          const p = ix.psPat[j], pos = ix.psPos[j];
          if (banidas.size && banidas.has(ix.padroes[p].routeIdx)) continue;
          if (modos && !(modos & (1 << ix.padroes[p].modo))) continue;
          if (ix.padroes[p].freq && !sint) continue;
          if (qPos[p] < 0) { tocados.push(p); qPos[p] = pos; } else if (pos < qPos[p]) qPos[p] = pos;
        }
      }
      const novos: number[] = [];
      carimbo++;
      const anterior = tau[k - 1], margem = k > 1 ? MARGEM : 0;
      let nTocados = 0;
      for (const p of tocados) {
        if ((++nTocados & 511) === 0) yield;
        const pd = ix.padroes[p], nS = pd.stops.length;
        if (pd.freq) {
          // Linha estimada: a viagem "virtual" passa na posição x à hora t0 + x * PASSO_SINT
          let t0 = 0, emb0 = 0, aBordo = false;
          for (let pos = qPos[p]; pos < nS; pos++) {
            const s = pd.stops[pos];
            if (fora[s]) continue; // passa-se lá sentado, mas não se sai nem se entra
            if (aBordo) {
              const a = t0 + pos * PASSO_SINT;
              if (a < bestTransit[s] && a + falta[s] < alvo) {
                bestTransit[s] = a; transitoNesta[s] = 1;
                pPat[k][s] = p; pT[k][s] = t0; pB[k][s] = emb0; pA[k][s] = pos; pDesvio[k][s] = 0;
                if (a < best[s]) { tau[k][s] = a; best[s] = a; kind[k][s] = 1; rk[k][s] = pd.routeIdx; }
                if (marca[s] !== carimbo) { marca[s] = carimbo; novos.push(s); }
              }
            }
            const prev = anterior[s];
            if (prev < INF && rk[k - 1][s] !== pd.routeIdx) {
              const min = prev + margem + ESPERA_SINT;
              if (min <= FIM_SINT && min <= limiteDaRonda(k) && (!aBordo || min < t0 + pos * PASSO_SINT)) { t0 = min - pos * PASSO_SINT; emb0 = pos; aBordo = true; }
            }
          }
          continue;
        }
        const rp = rt?.get(p);
        if (rp) {
          // Padrão com previsões em direto: as mesmas regras, com as horas previstas
          let t = -1, emb = 0;
          for (let pos = qPos[p]; pos < nS; pos++) {
            const s = pd.stops[pos];
            if (fora[s]) continue; // passa-se lá sentado, mas não se sai nem se entra
            if (t >= 0 && podeSair(pd, t, pos)) {
              const a = horaRt(pd, rp, t, pos, true);
              if (a >= 0 && a < bestTransit[s] && a + falta[s] < alvo) {
                bestTransit[s] = a; transitoNesta[s] = 1;
                pPat[k][s] = p; pT[k][s] = t; pB[k][s] = emb; pA[k][s] = pos; pDesvio[k][s] = 0;
                if (a < best[s]) { tau[k][s] = a; best[s] = a; kind[k][s] = 1; rk[k][s] = pd.routeIdx; }
                if (marca[s] !== carimbo) { marca[s] = carimbo; novos.push(s); }
              }
            }
            const prev = anterior[s];
            if (prev < INF && rk[k - 1][s] !== pd.routeIdx) {
              const min0 = prev + margem;
              // transbordo entre duas viagens com previsões em direto: margem curta
              const minDireto = k > 1 && chegouEmDireto(k - 1, s) ? prev + MARGEM_DIRETO : min0;
              // sem previsão, o 1.º autocarro pode vir atrasado (só na pesquisa "pode ainda não ter passado")
              const min = min0 - (k === 1 ? folgaDe(pd) : 0);
              const ht = t >= 0 ? horaRt(pd, rp, t, pos, false) : -1;
              if (t < 0 || (ht >= 0 && Math.min(min, minDireto) <= ht)) {
                const t2 = acharViagemRt(p, pos, min, rp, k, minDireto);
                if (t2 >= 0) {
                  const h2 = horaRt(pd, rp, t2, pos, false);
                  if (t < 0 || (t2 !== t && h2 < ht)) { t = t2; emb = pos; }
                  else if (k === 1 && t2 === t && prev < anterior[pd.stops[emb]]) emb = pos;
                }
              }
            }
          }
          continue;
        }
        let t = -1, emb = 0, desvio = 0;
        for (let pos = qPos[p]; pos < nS; pos++) {
          const s = pd.stops[pos];
          if (fora[s]) continue; // passa-se lá sentado, mas não se sai nem se entra
          if (t >= 0 && podeSair(pd, t, pos)) {
            const a = pd.arr[t * nS + pos] - desvio;
            if (a >= 0 && a < bestTransit[s] && a + falta[s] < alvo) {
              bestTransit[s] = a; transitoNesta[s] = 1;
              pPat[k][s] = p; pT[k][s] = t; pB[k][s] = emb; pA[k][s] = pos; pDesvio[k][s] = desvio;
              if (a < best[s]) { tau[k][s] = a; best[s] = a; kind[k][s] = 1; rk[k][s] = pd.routeIdx; }
              if (marca[s] !== carimbo) { marca[s] = carimbo; novos.push(s); }
            }
          }
          const prev = anterior[s];
          if (prev < INF && rk[k - 1][s] !== pd.routeIdx) {
            const min = prev + margem - (k === 1 ? folgaDe(pd) : 0);
            const depAtual = t >= 0 ? pd.dep[t * nS + pos] - desvio : INF;
            if (t < 0 || min <= depAtual) {
              const t2 = acharViagem(p, pos, min, k);
              if (t2 && (t < 0 || t2.dep < depAtual)) { t = t2.t; desvio = t2.desvio; emb = pos; }
              // A mesma viagem apanhada numa paragem mais à frente, mais perto de casa: entra-se nesta (menos a pé, chega igual).
              // Ex.: Parque Nascente → metro F: 5 min a pé até à Levada em vez de 11 até ao Rio Tinto, para o mesmo metro.
              else if (k === 1 && t2 && t2.t === t && t2.desvio === desvio && prev < anterior[pd.stops[emb]]) emb = pos;
            }
          }
        }
      }
      for (const p of tocados) qPos[p] = -1;

      // transbordos a pé entre paragens próximas
      const aPe: number[] = [];
      for (const s of novos) {
        // Anda-se a pé a partir da hora a que o transporte CHEGA a `s` nesta ronda. A melhor hora em `s` (tau) pode ser de quem lá
        // foi a pé: usá-la juntava dois troços a pé seguidos, dava horas impossíveis às paragens à volta (que tapavam os percursos
        // bons) e no fim o percurso não se conseguia reconstruir e era deitado fora. A 23/12/2026 no Porto perdiam-se 35 min.
        if (!transitoNesta[s]) continue;
        const v = vizinhos(ix, s, sint);
        const saidaAPe = bestTransit[s], rota = ix.padroes[pPat[k][s]].routeIdx;
        for (let j = v.de; j < v.fim; j++) {
          const o = v.ids[j];
          const c = saidaAPe + v.min[j] * 60;
          if (c < best[o] && c + falta[o] < alvo && !fora[o]) {
            tau[k][o] = c; best[o] = c; kind[k][o] = 2; pFrom[k][o] = s; rk[k][o] = rota;
            aPe.push(o);
          }
        }
      }

      if (pedido.todosAlvos) {
        // modo "todos os alvos": guarda o percurso a cada paragem que melhorou nesta ronda
        for (const [d, egress] of destinos) {
          if (kind[k][d] !== 1 && kind[k][d] !== 2) continue;
          const j = reconstruir(k, d);
          if (!j) continue;
          j.chegada = tau[k][d] + egress;
          const lista = pedido.todosAlvos.get(d);
          if (lista) lista.push(j); else pedido.todosAlvos.set(d, [j]);
        }
        const prox0 = new Set<number>(novos);
        for (const o of aPe) prox0.add(o);
        marcados = Array.from(prox0);
        if (!marcados.length) break;
        continue;
      }
      // chegada ao destino nesta ronda
      let melhorD = -1, melhorC = INF;
      for (const [d, egress] of destinos) {
        // Só conta quem SAI do transporte numa paragem do destino. Sair noutra e ir a pé a uma do destino (transbordo a pé) e daí ao
        // destino partia o caminho a pé em dois, contava-o mais barato do que é (o castigo do a pé longo só pesava num dos bocados) e o
        // ecrã mostrava depois outra coisa (19 min a pé desde a paragem onde se sai); o percurso bom, com mais um autocarro, ficava de fora.
        // bestTransit ignora a chegada a pé: um transbordo a pé até d não tapa a viagem direta que chega a d na ronda seguinte.
        if (!transitoNesta[d] || bestTransit[d] >= INF) continue;
        const c = bestTransit[d] + egress;
        if (c < melhorC) { melhorC = c; melhorD = d; }
      }
      if (melhorD >= 0) {
        if (melhorC < alvo) alvo = melhorC;
        const exigido = k === 1 ? 0 : k === 2 ? 3 * 60 : 5 * 60; // cada transbordo tem de poupar tempo
        if (referencia === INF || melhorC <= referencia - exigido) {
          const kAntes = kind[k][melhorD], tauAntes = tau[k][melhorD];
          kind[k][melhorD] = 1; tau[k][melhorD] = bestTransit[melhorD];
          const j = reconstruir(k, melhorD);
          kind[k][melhorD] = kAntes; tau[k][melhorD] = tauAntes;
          if (j) { j.chegada = melhorC; saida.push(j); referencia = melhorC; }
        }
      }
      const prox = new Set<number>(novos);
      for (const o of aPe) prox.add(o);
      marcados = Array.from(prox);
      if (!marcados.length) break;
    }
    return saida;
  };

  const resultado: Jornada[] = [];
  const vistas = new Set<string>();
  const juntar = (js: Jornada[]) => {
    for (const j of js) {
      const sig = j.rides.map((r) => `${ix.padroes[r.pat].routeIdx}:${ix.padroes[r.pat].freq ? `f${r.t}` : ix.padroes[r.pat].tripId[r.t]}`).join('>');
      if (vistas.has(sig)) continue;
      // nunca duas viagens seguidas da mesma linha
      let repete = false;
      for (let i = 1; i < j.rides.length; i++) if (ix.padroes[j.rides[i].pat].routeIdx === ix.padroes[j.rides[i - 1].pat].routeIdx) repete = true;
      if (repete) continue;
      vistas.add(sig); resultado.push(j);
    }
  };

  if (pedido.todosAlvos) { yield* correr(new Set()); return []; }
  if (pedido.soModos) { juntar(yield* correr(new Set(), pedido.soModos)); return resultado; }
  const primeiras = yield* correr(new Set());
  juntar(primeiras);
  // Alternativas: volta a pesquisar sem cada uma das linhas do melhor percurso
  const melhor = primeiras.length ? primeiras[primeiras.length - 1] : null;
  if (melhor) {
    const linhas = Array.from(new Set(melhor.rides.map((r) => ix.padroes[r.pat].routeIdx)));
    const ja = new Set<number>();
    for (const ri of linhas.slice(0, 3)) {
      if (Date.now() > prazo) break;
      ja.add(ri);
      const alt = yield* correr(new Set([ri]));
      juntar(alt);
      // e a seguir sem o conjunto das linhas já excluídas e das do melhor alternativo
      if (alt.length && Date.now() < prazo) {
        const al = alt[alt.length - 1];
        const lin2 = Array.from(new Set(al.rides.map((r) => ix.padroes[r.pat].routeIdx))).filter((x) => x !== ri);
        if (lin2.length) juntar(yield* correr(new Set([ri, lin2[0]])));
      }
    }
  }
  // Cada tipo de transporte que serve a viagem tem de poder aparecer. A pesquisa normal só guarda o que chega mais cedo (um transbordo
  // tem de poupar 3 a 5 min), por isso o metro, o comboio ou o barco, que quase sempre pedem transbordo, sumiam sempre que o autocarro
  // direto chegava um pouco antes. Pesquisa-se também só com cada um deles; a escolha final decide se vale a pena mostrar.
  for (const modos of [BIT_METRO, BIT_COMBOIO, BIT_BARCO]) {
    if (Date.now() > prazo) break;
    juntar(yield* correr(new Set(), modos));
  }
  return resultado;
}

/** A pesquisa de uma vez (síncrona) */
export function procurar(ix: Indice, pedido: PedidoPesquisa): Jornada[] {
  const g = procurarPassos(ix, pedido);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

/** A mesma pesquisa sem prender o servidor: de ~15 em ~15 ms deixa correr outros pedidos */
export async function procurarSemPrender(ix: Indice, pedido: PedidoPesquisa): Promise<Jornada[]> {
  const g = procurarPassos(ix, pedido);
  let fatia = Date.now();
  let r = g.next();
  while (!r.done) {
    if (Date.now() - fatia > 15) { await new Promise<void>((ok) => setImmediate(ok)); fatia = Date.now(); }
    r = g.next();
  }
  return r.value;
}

// ------------------------------------------------------------------------------------
// Pesquisa que EXIGE pelo menos uma viagem da UNIR (RAPTOR com duas camadas)
// ------------------------------------------------------------------------------------
// Camada 0: ainda não se usou a UNIR; camada 1: já se usou. Uma linha da UNIR leva da camada 0 à 1. Assim aparecem as
// combinações com a UNIR mesmo quando chegam mais tarde do que um percurso sem ela (por exemplo, para andar menos a pé),
// coisa que a pesquisa normal descarta (só guarda o que melhora a hora de chegada).
interface Camadas { S: number; K: number; tau: Int32Array[]; kind: Uint8Array[]; pPat: Int32Array[]; pT: Int32Array[]; pB: Int32Array[]; pA: Int32Array[]; pFrom: Int32Array[]; pL: Uint8Array[]; rk: Int32Array[]; best: Int32Array; marca: Int32Array }
let camadasCache: Camadas | null = null;
function camadas(S: number, K: number): Camadas {
  if (camadasCache && camadasCache.S === S && camadasCache.K >= K) return camadasCache;
  const S2 = S * 2;
  const c: Camadas = { S, K, tau: [], kind: [], pPat: [], pT: [], pB: [], pA: [], pFrom: [], pL: [], rk: [], best: new Int32Array(S2), marca: new Int32Array(S2) };
  for (let k = 0; k <= K; k++) {
    c.tau.push(new Int32Array(S2)); c.kind.push(new Uint8Array(S2)); c.pPat.push(new Int32Array(S2)); c.pT.push(new Int32Array(S2));
    c.pB.push(new Int32Array(S2)); c.pA.push(new Int32Array(S2)); c.pFrom.push(new Int32Array(S2)); c.pL.push(new Uint8Array(S2)); c.rk.push(new Int32Array(S2));
  }
  camadasCache = c;
  return c;
}

export function procurarComUnir(ix: Indice, pedido: Omit<PedidoPesquisa, 'sint' | 'todosAlvos'>): Jornada[] {
  const { origens, destinos, ativo, maxK, limiteSaida } = pedido;
  const prazo = Date.now() + pedido.orcamentoMs;
  const S = ix.stopId.length, P = ix.padroes.length, K = maxK;
  const C = camadas(S, K);
  const { tau, kind, pPat, pT, pB, pA, pFrom, pL, rk, best, marca } = C;
  const qPos = new Int32Array(P * 2).fill(-1);
  let carimbo = 0;
  const masks: Array<Uint8Array | undefined> = new Array(P);
  const mascara = (p: number): Uint8Array => {
    let m = masks[p];
    if (!m) {
      const pd = ix.padroes[p];
      const ac = ativo(pd.feed);
      m = new Uint8Array(pd.nT);
      for (let i = 0; i < pd.nT; i++) if (ac.has(pd.service[i])) m[i] = 1;
      masks[p] = m;
    }
    return m;
  };
  const acharViagem = (p: number, pos: number, min: number, k: number): number => {
    const pd = ix.padroes[p];
    const nS = pd.stops.length, m = mascara(p);
    const limite = k <= 1 ? limiteSaida : Math.max(limiteSaida, (origens[0]?.t ?? 0) + 12 * 3600);
    let lo = 0, hi = pd.nT;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pd.dep[mid * nS + pos] < min) lo = mid + 1; else hi = mid;
    }
    for (let i = lo; i < pd.nT; i++) {
      const d = pd.dep[i * nS + pos];
      if (d > limite) return -1;
      if (d < min) continue; // nunca uma viagem que já partiu
      if (m[i] && !pd.pick[i * nS + pos]) return i;
    }
    return -1;
  };
  const reconstruir = (k: number, destino: number): Jornada | null => {
    const rides: Corrida[] = [];
    let kk = k, cur = destino, guarda = 0;
    while (kk > 0) {
      if (guarda++ > 40) return null;
      while (kk > 0 && kind[kk][cur] === 0) kk--;
      if (kk === 0) break;
      let ki = kind[kk][cur];
      let passos = 0;
      while (ki === 2) { cur = pFrom[kk][cur]; ki = kind[kk][cur]; if (++passos > 5) return null; }
      if (ki !== 1) return null;
      const pat = pPat[kk][cur], t = pT[kk][cur], b = pB[kk][cur], a = pA[kk][cur], lay = pL[kk][cur];
      rides.push({ pat, t, b, a });
      cur = ix.padroes[pat].stops[b] + lay * S;
      kk--;
    }
    if (kind[0][cur] !== 3 || !rides.length) return null;
    rides.reverse();
    return { k, rides, destStop: destino - S, chegada: 0 };
  };

  best.fill(INF); marca.fill(0);
  for (let k = 0; k <= K; k++) { tau[k].fill(INF); kind[k].fill(0); rk[k].fill(-1); }
  let alvo = INF;
  const saida: Jornada[] = [];
  let marcados: number[] = [];
  for (const o of origens) {
    if (o.t < tau[0][o.stop]) {
      if (tau[0][o.stop] === INF) marcados.push(o.stop);
      tau[0][o.stop] = o.t; best[o.stop] = o.t; kind[0][o.stop] = 3;
    }
  }
  for (let k = 1; k <= K; k++) {
    if (Date.now() > prazo) break;
    tau[k].set(tau[k - 1]); rk[k].set(rk[k - 1]);
    const tocados: number[] = [];
    for (const m of marcados) {
      const lay = m >= S ? 1 : 0, s = m - lay * S;
      for (let j = ix.psStart[s]; j < ix.psStart[s + 1]; j++) {
        const q = ix.psPat[j] + lay * P, pos = ix.psPos[j];
        if (qPos[q] < 0) { tocados.push(q); qPos[q] = pos; } else if (pos < qPos[q]) qPos[q] = pos;
      }
    }
    const novos: number[] = [];
    carimbo++;
    const anterior = tau[k - 1], margem = k > 1 ? MARGEM : 0;
    const marcar = (m: number) => { if (marca[m] !== carimbo) { marca[m] = carimbo; novos.push(m); } };
    for (const q of tocados) {
      const lay = q >= P ? 1 : 0, p = q - lay * P, off = lay * S;
      const pd = ix.padroes[p], nS = pd.stops.length;
      if (pd.freq) {
        let t0 = 0, emb0 = 0, aBordo = false;
        for (let pos = qPos[q]; pos < nS; pos++) {
          const s = pd.stops[pos];
          const mD = s + S; // depois de uma viagem da UNIR está-se sempre na camada 1
          if (aBordo) {
            const a = t0 + pos * PASSO_SINT;
            if (a < best[mD] && a < alvo) {
              tau[k][mD] = a; best[mD] = a; kind[k][mD] = 1;
              pPat[k][mD] = p; pT[k][mD] = t0; pB[k][mD] = emb0; pA[k][mD] = pos; pL[k][mD] = lay; rk[k][mD] = pd.routeIdx;
              marcar(mD);
            }
          }
          const prev = anterior[s + off];
          if (prev < INF && rk[k - 1][s + off] !== pd.routeIdx) {
            const min = prev + margem + ESPERA_SINT;
            if (min <= FIM_SINT && min <= (k <= 1 ? limiteSaida : Math.max(limiteSaida, (origens[0]?.t ?? 0) + 12 * 3600)) && (!aBordo || min < t0 + pos * PASSO_SINT)) { t0 = min - pos * PASSO_SINT; emb0 = pos; aBordo = true; }
          }
        }
      } else {
        let t = -1, emb = 0;
        for (let pos = qPos[q]; pos < nS; pos++) {
          const s = pd.stops[pos], m = s + off;
          if (t >= 0 && (!pd.drop || !pd.drop[t * nS + pos])) {
            const a = pd.arr[t * nS + pos];
            if (a >= 0 && a < best[m] && a < alvo) {
              tau[k][m] = a; best[m] = a; kind[k][m] = 1;
              pPat[k][m] = p; pT[k][m] = t; pB[k][m] = emb; pA[k][m] = pos; pL[k][m] = lay; rk[k][m] = pd.routeIdx;
              marcar(m);
            }
          }
          const prev = anterior[m];
          if (prev < INF && rk[k - 1][m] !== pd.routeIdx) {
            const min = prev + margem;
            if (t < 0 || min <= pd.dep[t * nS + pos]) {
              const t2 = acharViagem(p, pos, min, k);
              if (t2 >= 0 && (t < 0 || t2 < t)) { t = t2; emb = pos; }
              else if (k === 1 && t2 === t && prev < anterior[pd.stops[emb] + off]) emb = pos; // a mesma viagem, mais perto de casa
            }
          }
        }
      }
    }
    for (const q of tocados) qPos[q] = -1;

    // transbordos a pé (dentro da mesma camada)
    const aPe: number[] = [];
    for (const m of novos) {
      if (kind[k][m] !== 1) continue;
      const lay = m >= S ? 1 : 0, s = m - lay * S;
      const v = vizinhos(ix, s, true);
      for (let j = v.de; j < v.fim; j++) {
        const mo = v.ids[j] + lay * S;
        const c = tau[k][m] + v.min[j] * 60;
        if (c < best[mo] && c < alvo) {
          tau[k][mo] = c; best[mo] = c; kind[k][mo] = 2; pFrom[k][mo] = m; rk[k][mo] = rk[k][m];
          aPe.push(mo);
        }
      }
    }

    // percursos que chegam a cada paragem de destino (já com a UNIR) nesta ronda
    for (const [d, egress] of destinos) {
      const m = d + S;
      if (kind[k][m] !== 1 && kind[k][m] !== 2) continue;
      const j = reconstruir(k, m);
      if (!j) continue;
      j.chegada = tau[k][m] + egress;
      if (j.chegada < alvo) alvo = j.chegada;
      saida.push(j);
    }
    const prox = new Set<number>(novos);
    for (const o of aPe) prox.add(o);
    marcados = Array.from(prox);
    if (!marcados.length) break;
  }
  // nunca duas viagens seguidas da mesma linha
  return saida.filter((j) => {
    for (let i = 1; i < j.rides.length; i++) if (ix.padroes[j.rides[i].pat].routeIdx === ix.padroes[j.rides[i - 1].pat].routeIdx) return false;
    return true;
  });
}
