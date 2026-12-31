import { semVersaoCM } from './codigosCM';
import { escolherPercurso } from './percursoHabitual';
import { partidasEmVoltaDaMeiaNoite, segundosDeHoje } from './horaDeServico';
import { carregarFinsDeCarreiraCM, chegadaSemEntradaCM } from './cmChegadas';
import { getDatabase, getAllFeeds, getFeedCalendarBounds, registerCacheClearCallback } from './db/gtfsDatabase';
import { getStcpLiveVehicles } from './portoOpenDataService';
import { DateTime } from 'luxon';
import { horarioPreenchido } from './avisoHorario';
import { corrigirChegadasCm } from './tempoRealPlaneador';
import { getActiveServices, isServiceActive, filtroServicosHoje, getFeedTimezone, zonaDoPonto } from './dadosProntos';
import { RealtimeEngine } from './realtimeEngine';
import { podarMapa } from './cacheLimitada';
import { mesmoDestino } from './stcpViagens';
import { minutosAte } from '../utils/minutos';
import { origemDaPartida } from './grevesPartidas';
import { corDaLinha } from '../data/coresOperadores';
import { eChegadaAoPosteSeguinteDoMesmoSitio } from './chegadaTerminal';
import { ordenarPorPesquisa, type LinhaPesquisavel } from './pesquisaLinhas';

// Um dia de serviço GTFS vai até ~30h (viagens depois da meia-noite contam no dia anterior)
const JANELA_DIA_SERVICO_SECS = 30 * 3600;

/**
 * Lê partidas por páginas (pela ordem da hora) até juntar `quantas` que passem o filtro (dia de serviço que corre).
 * Antes cada consulta lia um número fixo de horas (LIMIT 60) de TODOS os dias de serviço e só depois tirava as que não
 * são de hoje: numa paragem com horários de inverno, verão, férias, sábados e feriados, as 60 eram quase todas de outros
 * dias e faltavam partidas de hoje (às vezes aparecia já o horário de amanhã). Visto a 8/12/2026 na conferência das horas
 * do país todo (STCP, Metro do Porto e de Lisboa, Carris, Funchal…). A consulta tem de acabar em «LIMIT ? OFFSET ?».
 */
export function lerAtivas<T>(consulta: { all: (...a: any[]) => unknown[] }, args: unknown[], ativa: (r: T) => boolean, quantas: number, pagina = 200, maxLinhas = 8000): T[] {
  const out: T[] = [];
  for (let desvio = 0; desvio < maxLinhas; desvio += pagina) {
    const rows = consulta.all(...args, pagina, desvio) as T[];
    for (const r of rows) if (ativa(r)) out.push(r);
    if (out.length >= quantas || rows.length < pagina) break;
  }
  return out;
}

// Cache em memória de 30 segundos (Regra 4)
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}
/** Todas as linhas em memória para a pesquisa por texto (~5 mil); refeita quando a base muda */
let pesquisaveis: LinhaPesquisavel[] | null = null;
const nearLinesCache = new Map<string, CacheEntry<LineSummary[]>>();
const stopDeparturesCache = new Map<string, CacheEntry<any>>();

export function clearLinesEngineCache(): void {
  nearLinesCache.clear();
  pesquisaveis = null;
  stopDeparturesCache.clear();
}
// Base nova: as respostas guardadas vêm da base antiga
registerCacheClearCallback(clearLinesEngineCache);

// Uma entrada por zona de ~100 m pedida, com a resposta inteira (dezenas de KB). Sem limite, cada pessoa que andava pela
// cidade deixava dezenas de zonas guardadas para sempre: ~1 GB por dia, até a app ficar sem memória (5 quebras em 8 dias,
// de 2 a 8/11/2026). Só serve 30 s, por isso 300 zonas chegam de sobra.
const MAX_ZONAS_PERTO = 300;
/** Raio pedido em /api/lines?near=…&r=…: sem máximo, r=1000000 fazia percorrer o país inteiro num só pedido */
export function raioLinhasPerto(r: unknown): number {
  const n = Number(r);
  return Number.isFinite(n) ? Math.min(2000, Math.max(100, Math.round(n))) : 500;
}
export function tamanhoCacheLinhasPerto(): number {
  return nearLinesCache.size;
}

export const VALID_DAY_COLUMNS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type ValidDayCol = typeof VALID_DAY_COLUMNS[number];

export function getLisbonDateContext(refDate?: Date, timezone = 'Europe/Lisbon') {
  const dt = refDate 
    ? DateTime.fromJSDate(refDate).setZone(timezone)
    : DateTime.now().setZone(timezone);

  const todayStr = dt.toFormat('yyyyMMdd');
  const todaySeconds = dt.hour * 3600 + dt.minute * 60 + dt.second;

  const yesterdayDt = dt.minus({ days: 1 });
  const yesterdayStr = yesterdayDt.toFormat('yyyyMMdd');

  const tomorrowDt = dt.plus({ days: 1 });
  const tomorrowStr = tomorrowDt.toFormat('yyyyMMdd');

  const DAY_COL_MAP: Record<number, ValidDayCol> = {
    1: 'monday',
    2: 'tuesday',
    3: 'wednesday',
    4: 'thursday',
    5: 'friday',
    6: 'saturday',
    7: 'sunday',
  };

  return {
    todayStr,
    todayDayCol: DAY_COL_MAP[dt.weekday],
    todaySeconds,
    yesterdayStr,
    yesterdayDayCol: DAY_COL_MAP[yesterdayDt.weekday],
    tomorrowStr,
    tomorrowDayCol: DAY_COL_MAP[tomorrowDt.weekday],
    currentSeconds: todaySeconds,
  };
}

export function getServiceFilterSql(dateStr: string, dayCol: ValidDayCol): string {
  if (!VALID_DAY_COLUMNS.includes(dayCol)) {
    throw new Error(`Invalid weekday column: ${dayCol}`);
  }
  return `(t.feed_id, t.service_id) IN (
    SELECT feed_id, service_id FROM calendar
     WHERE start_date <= '${dateStr}' AND end_date >= '${dateStr}' AND ${dayCol} = 1
    UNION
    SELECT feed_id, service_id FROM calendar_dates
     WHERE date = '${dateStr}' AND exception_type = 1
    EXCEPT
    SELECT feed_id, service_id FROM calendar_dates
     WHERE date = '${dateStr}' AND exception_type = 2
  )`;
}

/** Hora local do sítio: Lisboa, ou menos uma hora nos Açores (os horários vêm na hora da terra) */
export function getLisbonTime(timezone = 'Europe/Lisbon') {
  const ctx = getLisbonDateContext(undefined, timezone);
  return {
    currentSeconds: ctx.todaySeconds,
    dateStr: ctx.todayStr,
  };
}

/** UNIR: das paragens perto por onde a linha passa (da mais perto para a mais longe), a mais perto de cada sentido */
function paragensUnirDaLinha(db: ReturnType<typeof getDatabase>, routeId: string, candidatas: string[]): string[] {
  const ids = candidatas.slice(0, 12);
  if (!ids.length) return [];
  try {
    const rows = db.prepare(`SELECT stop_id, direction_id FROM stop_routes WHERE route_id = ? AND stop_id IN (${ids.map(() => '?').join(',')})`)
      .all(routeId, ...ids) as Array<{ stop_id: string; direction_id: number }>;
    const porSentido = new Map<number, string>();
    for (const id of ids) {
      for (const r of rows) if (r.stop_id === id && !porSentido.has(r.direction_id ?? 0)) porSentido.set(r.direction_id ?? 0, id);
    }
    const lista = Array.from(new Set(porSentido.values()));
    return lista.length ? lista.slice(0, 2) : ids.slice(0, 1);
  } catch {
    return ids.slice(0, 1);
  }
}

/** Paragem "cm:<id>" da Carris Metropolitana -> a que as viagens usam ("cmh:<id>") */
function paragemDasViagens(stopId: string): string {
  return stopId.startsWith('cm:') ? `cmh:${stopId.slice(3)}` : stopId;
}
const paragemDaApp = (stopId: string): string => (stopId.startsWith('cmh:') ? `cm:${stopId.slice(4)}` : stopId);
/** Junção das viagens à sua linha (as da Carris Metropolitana "cmh:<id>" usam a linha "cm:<id>") */
const JUNTAR_LINHA = `JOIN routes r ON r.route_id = CASE WHEN t.route_id LIKE 'cmh:%' THEN 'cm:' || substr(t.route_id, 5) ELSE t.route_id END`;

const normalizarTexto = (t: string): string => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Alguns operadores (ex.: SMTUC, em Coimbra) têm vários percursos com o mesmo número de linha:
 * "50T via Souselas", "50T via Marmeleira"… Para quem está na rua é a mesma linha para o mesmo
 * destino, por isso fica um só cartão, com as partidas de todos os percursos.
 * Sentidos diferentes (destinos diferentes) ficam em cartões separados.
 */
function juntarVariantes(lista: LineSummary[]): LineSummary[] {
  const seguinte = (l: LineSummary) => (l.departures || []).slice().sort((a, b) => a.countdown_minutes - b.countdown_minutes)[0];
  const chaveDe = (l: LineSummary): string | null => {
    const prox = seguinte(l);
    if (l.feed_id === 'cp' || l.horario_externo || !prox || prox.state === 'Sem dados') return null;
    return `${l.feed_id}|${normalizarTexto(l.code)}|${normalizarTexto(prox.destination)}`;
  };
  const grupos = new Map<string, LineSummary[]>();
  for (const l of lista) {
    const k = chaveDe(l);
    if (k) grupos.set(k, [...(grupos.get(k) || []), l]);
  }
  const resultado: LineSummary[] = [];
  const emitidos = new Set<string>();
  for (const l of lista) {
    const k = chaveDe(l);
    if (!k) { resultado.push(l); continue; }
    const g = grupos.get(k)!;
    if (g.length < 2) { resultado.push(l); continue; }
    if (emitidos.has(k)) continue;
    emitidos.add(k);
    // Fica o cartão com a paragem mais perto; as partidas de todos juntam-se por ordem
    const ordenado = g.slice().sort((a, b) => (a.nearest_stop?.distance_meters ?? 99999) - (b.nearest_stop?.distance_meters ?? 99999));
    const base = { ...ordenado[0] };
    const vistas = new Set<string>();
    base.departures = ordenado.flatMap((x) => x.departures || [])
      .sort((a, b) => a.countdown_minutes - b.countdown_minutes)
      .filter((d) => { const kd = `${d.time}|${d.stop_name || ''}|${normalizarTexto(d.destination)}`; if (vistas.has(kd)) return false; vistas.add(kd); return true; })
      .slice(0, 4);
    base.destinations = Array.from(new Set(ordenado.flatMap((x) => x.destinations || [])));
    resultado.push(base);
  }
  return resultado;
}

export interface LineSummary {
  id: string;
  code: string;
  name: string;
  color: string;
  mode: string;
  operator: string;
  operator_id: string;
  feed_id: string;
  aviso_horario?: string;
  /** Os horários desta linha não estão na base (ex.: UNIR): o telemóvel vai buscá-los ao operador */
  horario_externo?: boolean;
  /** UNIR: paragens (ids "unir:...") mais perto, uma por sentido, onde o telemóvel vê as passagens */
  paragens_unir?: string[];
  nearest_stop?: {
    id: string;
    name: string;
    distance_meters: number;
    lat: number;
    lon: number;
  };
  destinations?: string[];
  first_departure?: string;
  last_departure?: string;
  departures?: Array<{
    direction_id: number;
    destination: string;
    time: string;
    state: 'Tempo Real' | 'Programado' | 'Suprimido' | 'Sem dados';
    countdown_minutes: number;
    displayText: string;
    aviso_horario?: string;
    /** Paragem de onde parte (pode não ser a mais próxima, ex.: outro sentido) */
    stop_name?: string;
  }>;
}

export interface LineDetail extends LineSummary {
  directions: Array<{
    direction_id: number;
    headsign: string;
    stops: Array<{
      id: string;
      name: string;
      lat: number;
      lon: number;
      sequence: number;
      next_arrival?: string;
    }>;
  }>;
  vehicles: Array<{
    id: string;
    lat: number;
    lon: number;
    bearing?: number;
    speed?: number;
    timestamp?: string;
    trip_id?: string;
  }>;
}

export interface StopDepartureItem {
  line_id: string;
  line_code: string;
  line_name: string;
  color: string;
  mode: string;
  operator: string;
  destination: string;
  scheduled_time: string;
  actual_time?: string;
  state: 'Tempo Real' | 'Programado' | 'Suprimido' | 'Sem dados';
  countdown_minutes: number;
  delay_minutes?: number;
  displayText: string;
  aviso_horario?: string;
}

function getFeedsAvisoHorario(db: ReturnType<typeof getDatabase>): Set<string> {
  const outdatedFeeds = new Set<string>();
  try {
    const todayDigits = DateTime.now().setZone('Europe/Lisbon').toFormat('yyyyMMdd');
    const rows = db.prepare('SELECT id, last_error, valid_until FROM feeds').all() as Array<{ id: string; last_error?: string | null; valid_until?: string | null }>;
    for (const r of rows) {
      if (horarioPreenchido(r.last_error, todayDigits)) {
        outdatedFeeds.add(r.id);
        continue;
      }
      if (r.valid_until) {
        const clean = r.valid_until.replace(/\D/g, '').slice(0, 8);
        if (clean && clean < todayDigits) {
          outdatedFeeds.add(r.id);
        }
      }
    }

    // Verifica limites reais em calendar e calendar_dates para qualquer feed
    const bounds = getFeedCalendarBounds();
    for (const [feedId, bound] of bounds.entries()) {
      if (bound.lastDay) {
        const clean = bound.lastDay.replace(/\D/g, '').slice(0, 8);
        if (clean && clean < todayDigits) {
          outdatedFeeds.add(feedId);
        }
      }
    }
  } catch {}
  return outdatedFeeds;
}

function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function modeFromRouteType(routeType: number, feedMode?: string, shortName?: string, feedId?: string): string {
  if (routeType === 0) return 'Elétrico';
  if (feedId === 'carris' && shortName && shortName.endsWith('E')) return 'Elétrico';
  if (routeType === 1) return 'Metro';
  if (routeType === 2) return 'Comboio';
  if (routeType === 3) return 'Autocarro';
  if (routeType === 4) return 'Barco';
  return feedMode || 'Autocarro';
}

function linhasPesquisaveis(db: ReturnType<typeof getDatabase>): LinhaPesquisavel[] {
  if (pesquisaveis) return pesquisaveis;
  const linhas = db.prepare(`
    SELECT r.route_id, r.feed_id, r.route_short_name, r.route_long_name, r.route_type, f.operator_name, f.mode
    FROM routes r JOIN feeds f ON r.feed_id = f.id
    ORDER BY CASE WHEN r.route_short_name GLOB '[0-9]*' THEN CAST(r.route_short_name AS INTEGER) ELSE 999999 END, r.route_short_name
  `).all() as Array<{ route_id: string; feed_id: string; route_short_name: string; route_long_name: string; route_type: number; operator_name: string; mode: string }>;
  const lista = linhas.map((r) => ({
    id: r.route_id, feed: r.feed_id, codigo: r.route_short_name || '', nome: r.route_long_name || '',
    modo: modeFromRouteType(r.route_type, r.mode, r.route_short_name, r.feed_id), operador: r.operator_name || '',
  }));
  // Base ainda a carregar: não guardar uma lista vazia
  if (lista.length > 0) pesquisaveis = lista;
  return lista;
}

function formatCountdown(minutes: number): string {
  if (minutes <= 0) return 'a chegar';
  if (minutes === 1) return 'daqui a 1 min';
  return `daqui a ${minutes} min`;
}

function timeStringToSeconds(tStr: string): number {
  if (!tStr) return 0;
  const parts = tStr.split(':');
  if (parts.length < 2) return 0;
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  const s = parseInt(parts[2] || '0', 10) || 0;
  return h * 3600 + m * 60 + s;
}

// Live vehicle cache for Carris Metropolitana (10-second TTL)
let cmVehiclesCache: { data: any[]; timestamp: number } = { data: [], timestamp: 0 };

async function getCmVehicles(): Promise<any[]> {
  const now = Date.now();
  if (cmVehiclesCache.data.length > 0 && now - cmVehiclesCache.timestamp < 10000) {
    return cmVehiclesCache.data;
  }
  try {
    const res = await fetch('https://api.carrismetropolitana.pt/v2/vehicles', {
      headers: { 'User-Agent': 'PAROU.PT/2.0' },
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        cmVehiclesCache = { data, timestamp: now };
        return data;
      }
    }
  } catch (err) {
    // Return stale cache if available
  }
  return cmVehiclesCache.data;
}

/** Ids antigos dos comboios em «Perto de ti» e nos favoritos («cp:Aveiro_Aveiro» = linha e destino) → a linha da base com mais viagens para esse destino */
export function idDaLinhaCp(id: string): string {
  const m = /^cp:([^:]+?)_(.+)$/.exec(id);
  if (!m) return id;
  try {
    const db = getDatabase();
    if (db.prepare('SELECT 1 FROM routes WHERE route_id = ?').get(id)) return id;
    const linhas = db.prepare(`SELECT r.route_id, r.route_short_name, r.route_long_name, t.trip_headsign, COUNT(*) AS n
      FROM routes r JOIN trips t ON t.route_id = r.route_id WHERE r.feed_id = 'cp' GROUP BY r.route_id, t.trip_headsign ORDER BY n DESC`).all() as Array<{ route_id: string; route_short_name: string; route_long_name: string; trip_headsign: string }>;
    const destino = m[2].replace(/_/g, ' ');
    const certa = linhas.find((l) => (l.trip_headsign || '').replace(/\s+/g, ' ') === destino && normalizeCpRoute({ ...l, feed_id: 'cp' }).code === m[1]);
    return certa?.route_id || linhas.find((l) => (l.trip_headsign || '').replace(/\s+/g, ' ') === destino)?.route_id || id;
  } catch { return id; }
}

function normalizeCpRoute(row: {
  route_id: string;
  feed_id: string;
  route_short_name: string;
  route_long_name: string;
}): { code: string; name: string } {
  if (row.feed_id !== 'cp') {
    return {
      code: row.route_short_name || row.route_id,
      name: row.route_long_name || '',
    };
  }

  let code = (row.route_short_name || '').trim();
  let name = (row.route_long_name || '').trim();

  if (code === 'AP' || name.toLowerCase().includes('alfa pendular')) {
    code = 'AP';
    name = name || 'Alfa Pendular';
  } else if (code === 'IC' || name.toLowerCase().includes('intercidades')) {
    code = 'IC';
    name = name || 'Intercidades';
  } else if (code === 'IR' || name.toLowerCase().includes('interregional')) {
    code = 'IR';
    name = name || 'InterRegional';
  } else if (code === 'R' || name.toLowerCase().includes('regional')) {
    code = 'R';
    name = name || 'Regional';
  } else if (code.startsWith('Linha de ') || code.startsWith('Linha do ') || code.startsWith('Linha da ')) {
    name = code;
    code = name.replace('Linha de ', '').replace('Linha do ', '').replace('Linha da ', '');
  }

  // If name is still empty, derive canonical name from OD
  if (!name || name === '') {
    if (row.route_id.includes('94_2006') || row.route_id.includes('94_1008')) {
      name = 'Linha do Norte / Minho / Douro (Porto)';
    } else {
      name = code ? `${code} (Comboios de Portugal)` : 'Serviço Ferroviário Nacional';
    }
  }

  return { code: code || 'CP', name };
}

// ---------------------------------------------------------------------------
// STCP em tempo real (API pública stcp.pt): cada chegada prevista pelo GPS substitui a
// partida programada da mesma linha mais próxima (até 6 min de diferença).
// ---------------------------------------------------------------------------
function horaLisboaDaquiA(minutos: number): string {
  return DateTime.now().setZone('Europe/Lisbon').plus({ minutes: minutos }).toFormat('HH:mm');
}

function chegadasStcp(stopId: string): Promise<any[]> {
  return Promise.race([
    RealtimeEngine.getStcpArrivals(stopId),
    new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 7000)),
  ]).catch(() => []);
}

function linhaIgual(a: unknown, b: unknown): boolean {
  return String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();
}

function escolherChegada(chegadas: any[], usadas: Set<any>, minutosProgramados: number): any | null {
  let melhor: any = null;
  let melhorDif = 6.5;
  for (const a of chegadas) {
    if (usadas.has(a)) continue;
    const mins = Number(a?.arrival_minutes);
    if (!Number.isFinite(mins) || mins < -2 || mins > 180) continue;
    const atraso = Number(a?.delay_minutes);
    const programado = Number.isFinite(atraso) ? mins - atraso : mins;
    const dif = Math.abs(programado - minutosProgramados);
    if (dif < melhorDif) { melhor = a; melhorDif = dif; }
  }
  return melhor;
}

async function aplicarTempoRealStcpNasLinhas(linhas: LineSummary[], paragemDaPartida: Map<object, string>): Promise<void> {
  const alvo: Array<{ linha: LineSummary; partida: NonNullable<LineSummary['departures']>[number]; paragem: string }> = [];
  for (const linha of linhas) {
    if (linha.feed_id !== 'stcp' || !linha.departures) continue;
    for (const partida of linha.departures) {
      const paragem = paragemDaPartida.get(partida);
      if (paragem && partida.state === 'Programado' && partida.countdown_minutes <= 180) alvo.push({ linha, partida, paragem });
    }
  }
  if (alvo.length === 0) return;
  const paragens = Array.from(new Set(alvo.map((x) => x.paragem))).slice(0, 10);
  const porParagem = new Map<string, any[]>();
  await Promise.all(paragens.map(async (id) => { porParagem.set(id, await chegadasStcp(id)); }));
  const usadas = new Set<any>();
  for (const { linha, partida, paragem } of alvo) {
    const chegadas = (porParagem.get(paragem) || []).filter((a) => linhaIgual(a?.route_short_name, linha.code) && mesmoDestino(a?.trip_headsign, partida.destination));
    if (chegadas.length === 0) continue;
    const a = escolherChegada(chegadas, usadas, partida.countdown_minutes);
    if (!a) continue;
    usadas.add(a);
    if (/CANCEL/i.test(String(a.status || ''))) {
      partida.state = 'Suprimido';
      partida.displayText = 'suprimido';
      continue;
    }
    const mins = minutosAte(Number(a.arrival_minutes) * 60, true);
    partida.state = 'Tempo Real';
    delete partida.aviso_horario;
    delete linha.aviso_horario; // há autocarros a circular: o aviso de horário antigo não ajuda
    partida.time = horaLisboaDaquiA(Number(a.arrival_minutes));
    partida.countdown_minutes = mins;
    partida.displayText = formatCountdown(mins);
  }
}

async function aplicarTempoRealStcpNaParagem(stopId: string, departures: StopDepartureItem[], limit: number): Promise<StopDepartureItem[]> {
  if (!stopId.startsWith('stcp:')) return departures;
  const chegadas = await chegadasStcp(stopId);
  if (chegadas.length === 0) return departures;
  const usadas = new Set<any>();
  for (const d of departures) {
    if (d.state !== 'Programado') continue;
    const a = escolherChegada(chegadas.filter((c) => linhaIgual(c?.route_short_name, d.line_code) && mesmoDestino(c?.trip_headsign, d.destination)), usadas, d.countdown_minutes);
    if (!a) continue;
    usadas.add(a);
    if (/CANCEL/i.test(String(a.status || ''))) {
      d.state = 'Suprimido';
      d.displayText = 'suprimido';
      continue;
    }
    const mins = minutosAte(Number(a.arrival_minutes) * 60, true);
    const atraso = Number(a.delay_minutes);
    d.state = 'Tempo Real';
    delete d.aviso_horario;
    d.actual_time = horaLisboaDaquiA(Number(a.arrival_minutes));
    d.countdown_minutes = mins;
    d.delay_minutes = Number.isFinite(atraso) ? Math.round(atraso) : 0;
    d.displayText = formatCountdown(mins);
  }
  // Autocarros com GPS sem partida programada visível (ex.: atrasados cuja hora já passou)
  const modelo = (linha: string) => departures.find((d) => linhaIgual(d.line_code, linha));
  for (const a of chegadas) {
    if (usadas.has(a) || /CANCEL/i.test(String(a?.status || ''))) continue;
    const mins = Number(a?.arrival_minutes);
    const linha = String(a?.route_short_name || '').trim();
    if (!linha || !Number.isFinite(mins) || mins < 0 || mins > 120) continue;
    if (a.trip_id && eChegadaAoPosteSeguinteDoMesmoSitio(String(a.trip_id).startsWith('stcp:') ? String(a.trip_id) : `stcp:${a.trip_id}`, stopId.startsWith('stcp:') ? stopId : `stcp:${stopId}`)) continue;
    const m = modelo(linha);
    const atraso = Number(a.delay_minutes);
    const minsR = minutosAte(mins * 60, true);
    const cor = corDaLinha({ feedId: 'stcp', operatorName: 'STCP', routeColor: a.route_color || m?.color, lineCode: linha, lineName: m?.line_name });
    departures.push({
      line_id: m?.line_id || `stcp:${linha}`,
      line_code: linha,
      line_name: m?.line_name || '',
      color: cor,
      mode: 'Autocarro',
      operator: m?.operator || 'STCP',
      destination: String(a.trip_headsign || m?.destination || 'Destino'),
      scheduled_time: horaLisboaDaquiA(Number.isFinite(atraso) ? mins - atraso : mins),
      actual_time: horaLisboaDaquiA(mins),
      state: 'Tempo Real',
      countdown_minutes: minsR,
      delay_minutes: Number.isFinite(atraso) ? Math.round(atraso) : 0,
      displayText: formatCountdown(minsR),
    });
  }
  departures.sort((x, y) => x.countdown_minutes - y.countdown_minutes);
  return departures.slice(0, limit);
}

// Viagem com o nome da própria paragem no destino: costuma ser uma chegada, mas nas linhas circulares é mesmo uma partida (em
// Lamego, as linhas 1, 2, 3, 5 e 106 saem da Central de Camionagem para a Central de Camionagem e não apareciam, 22/12/2026).
// Conta como partida se ainda faltarem pelo menos 3 paragens.
const CIRCULAR = '(SELECT COUNT(*) FROM stop_times st3 WHERE st3.trip_id = st.trip_id AND st3.stop_sequence > st.stop_sequence) >= 3';

export class LinesEngine {
  /**
   * GET /api/lines?near=lat,lon
   * Rules:
   * - lines serving stops within 500 m of GPS (1 km if fewer than 10 lines)
   * - sorted by distance to that line's nearest stop
   * - next 2 departures per direction at nearest stop with state and "daqui a X min"
   */
  static async getLinesNear(userLat: number, userLon: number, raioPedido: unknown = 500): Promise<LineSummary[]> {
    const requestedRadius = raioLinhasPerto(raioPedido);
    // Cache de 30 segundos: chave arredondada a cerca de 100 m (0.001 grau)
    const latRounded = Math.round(userLat * 1000) / 1000;
    const lonRounded = Math.round(userLon * 1000) / 1000;
    const cacheKey = `${latRounded}_${lonRounded}_${requestedRadius}`;
    const cached = nearLinesCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    if (cached) nearLinesCache.delete(cacheKey);

    const db = getDatabase();
    const feedsAviso = getFeedsAvisoHorario(db);
    const zona = zonaDoPonto(userLat, userLon);
    const lisbon = getLisbonTime(zona);
    const currentSecs = lisbon.currentSeconds;

    // Search radius: start with requested (default 500), will broaden to 1000 if needed
    let searchRadius = Math.max(500, requestedRadius);

    const runCandidateSearch = (radiusMeters: number) => {
      const radLat = (userLat * Math.PI) / 180;
      const cosLat = Math.max(0.1, Math.cos(radLat));
      const dLat = (radiusMeters * 1.25) / 111000;
      const dLon = (radiusMeters * 1.25) / (111000 * cosLat);

      const minLat = userLat - dLat;
      const maxLat = userLat + dLat;
      const minLon = userLon - dLon;
      const maxLon = userLon + dLon;

      const rawStops = db.prepare(`
        SELECT s.stop_id, s.feed_id, s.stop_name, s.stop_lat, s.stop_lon
        FROM stops s
        JOIN feeds f ON s.feed_id = f.id
        WHERE s.stop_lat BETWEEN ? AND ? AND s.stop_lon BETWEEN ? AND ?
      `).all(minLat, maxLat, minLon, maxLon) as Array<{
        stop_id: string;
        feed_id: string;
        stop_name: string;
        stop_lat: number;
        stop_lon: number;
      }>;

      // Filter by exact haversine
      const stopsInRadius = rawStops
        .map((s) => ({
          ...s,
          dist: haversineDistanceMeters(userLat, userLon, s.stop_lat, s.stop_lon),
        }))
        .filter((s) => s.dist <= radiusMeters)
        .sort((a, b) => a.dist - b.dist);

      return stopsInRadius;
    };

    let nearbyStops = runCandidateSearch(searchRadius);

    // Get lines serving these stops
    const getLinesForStops = (stopsList: Array<{ stop_id: string; feed_id: string; stop_name: string; stop_lat: number; stop_lon: number; dist: number }>): Map<string, Array<{ stop_id: string; dist: number }>> => {
      const routeStopMap = new Map<string, Array<{ stop_id: string; dist: number }>>();
      if (stopsList.length === 0) return routeStopMap;
      const stopIds = stopsList.map((s) => s.stop_id);
      const stopMap = new Map<string, { stop_id: string; feed_id: string; stop_name: string; stop_lat: number; stop_lon: number; dist: number }>();
      stopsList.forEach((s) => stopMap.set(s.stop_id, s));

      // Query routes serving these stops
      // Use chunks if stops are many
      const chunkSize = 150;

      for (let i = 0; i < stopIds.length; i += chunkSize) {
        const slice = stopIds.slice(i, i + chunkSize);
        const placeholders = slice.map(() => '?').join(',');
        const rows = db.prepare(`
          SELECT DISTINCT st.stop_id, r.route_id
          FROM stop_times st
          JOIN trips t ON st.trip_id = t.trip_id
          JOIN routes r ON t.route_id = r.route_id
          JOIN feeds f ON r.feed_id = f.id
          WHERE st.stop_id IN (${placeholders})
        `).all(...slice) as Array<{ stop_id: string; route_id: string }>;

        rows.forEach((r) => {
          const stop = stopMap.get(r.stop_id);
          if (stop) {
            const arr = routeStopMap.get(r.route_id) || [];
            arr.push({ stop_id: r.stop_id, dist: stop.dist });
            routeStopMap.set(r.route_id, arr);
          }
        });

        // Carris Metropolitana: as viagens estão no feed "cmh" com paragens e linhas "cmh:<id>",
        // iguais às "cm:<id>" que o resto da app usa
        const cm = slice.filter((id) => id.startsWith('cm:'));
        if (cm.length) {
          const rowsCm = db.prepare(`
            SELECT DISTINCT st.stop_id, t.route_id
            FROM stop_times st JOIN trips t ON st.trip_id = t.trip_id
            WHERE st.stop_id IN (${cm.map(() => '?').join(',')})
          `).all(...cm.map((id) => paragemDasViagens(id))) as Array<{ stop_id: string; route_id: string }>;
          rowsCm.forEach((r) => {
            const stop = stopMap.get(paragemDaApp(r.stop_id));
            if (!stop) return;
            const rota = r.route_id.startsWith('cmh:') ? `cm:${r.route_id.slice(4)}` : r.route_id;
            const arr = routeStopMap.get(rota) || [];
            arr.push({ stop_id: stop.stop_id, dist: stop.dist });
            routeStopMap.set(rota, arr);
          });
        }

        // UNIR: sem viagens na base; as linhas de cada paragem vêm da tabela stop_routes
        const unir = slice.filter((id) => id.startsWith('unir:'));
        if (unir.length) {
          try {
            const rowsUnir = db.prepare(`
              SELECT DISTINCT stop_id, route_id FROM stop_routes WHERE stop_id IN (${unir.map(() => '?').join(',')})
            `).all(...unir) as Array<{ stop_id: string; route_id: string }>;
            rowsUnir.forEach((r) => {
              const stop = stopMap.get(r.stop_id);
              if (!stop) return;
              const arr = routeStopMap.get(r.route_id) || [];
              arr.push({ stop_id: r.stop_id, dist: stop.dist });
              routeStopMap.set(r.route_id, arr);
            });
          } catch (err: any) { console.warn('[Linhas perto] UNIR falhou:', err?.message || err); }
        }
      }

      return routeStopMap;
    };

    let routeStopMap = getLinesForStops(nearbyStops);

    // If fewer than 10 lines, widen to 1000m
    if (routeStopMap.size < 10 && searchRadius < 1000) {
      searchRadius = 1000;
      nearbyStops = runCandidateSearch(searchRadius);
      routeStopMap = getLinesForStops(nearbyStops);
    }

    // Zonas com poucas paragens (ex.: periferia do Porto): alarga até 3 km, como no Perto
    for (const raio of [2000, 3000]) {
      if (routeStopMap.size > 0 || searchRadius >= raio) continue;
      searchRadius = raio;
      nearbyStops = runCandidateSearch(searchRadius).slice(0, 25);
      routeStopMap = getLinesForStops(nearbyStops);
    }

    // Collect all candidate stops
    const stopMap = new Map<string, typeof nearbyStops[0]>();
    nearbyStops.forEach((s) => stopMap.set(s.stop_id, s));

    // Map to accumulate grouped line cards
    // For CP: grouped by canonical line name + destination at this stop
    // For other operators: grouped by route_id
    const cardMap = new Map<string, {
      id: string;
      code: string;
      name: string;
      color: string;
      mode: string;
      operator: string;
      operator_id: string;
      feed_id: string;
      nearest_stop: LineSummary['nearest_stop'];
      destinations: string[];
      trips: Array<{
        trip_id: string;
        direction_id: number;
        trip_headsign: string;
        departure_secs: number;
        frequency_label?: string;
        stop_id?: string;
        /** Partida do dia de serviço de amanhã */
        amanha?: boolean;
      }>;
      tripIds: Set<string>;
      /** Paragens perto por onde a linha passa (só nas linhas sem partidas na janela) */
      candidatas?: string[];
      /** Horários fora da base (UNIR): o telemóvel pede-os ao operador */
      externo?: boolean;
      paragensUnir?: string[];
    }>();

    // Conjunto de serviços ativos em memória (Regras 1, 2 e 3)
    const activeToday = getActiveServices(new Date(), zona);
    const activeYesterday = getActiveServices(new Date(Date.now() - 24 * 3600 * 1000), zona);
    const minSecs = Math.max(0, currentSecs - 120);
    // Resto do dia de serviço (até 30h, viagens depois da meia-noite). Antes só via 3 h à
    // frente: de madrugada as linhas de dia apareciam como "Horário indisponível".
    const maxSecs = JANELA_DIA_SERVICO_SECS;

    // Query non-terminating departures for each nearby stop com janela de tempo e EXISTS
    for (const stop of nearbyStops) {
      const idViagens = paragemDasViagens(stop.stop_id);
      const departuresRaw = lerAtivas(db.prepare(`
        SELECT st.departure_secs, st.stop_sequence, t.trip_id, t.trip_headsign, t.direction_id, t.service_id, t.feed_id AS trip_feed,
               r.route_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
               f.operator_name, f.mode as feed_mode, f.id as feed_id
        FROM stop_times st
        JOIN trips t ON st.trip_id = t.trip_id
        ${JUNTAR_LINHA}
        JOIN feeds f ON r.feed_id = f.id
        WHERE st.stop_id = ?
          AND st.departure_secs BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM stop_times st2 WHERE st2.trip_id = st.trip_id AND st2.stop_sequence > st.stop_sequence)
          AND (t.trip_headsign IS NULL OR t.trip_headsign != ? OR ${CIRCULAR})
        ORDER BY st.departure_secs ASC
        LIMIT ? OFFSET ?
      `), [idViagens, minSecs, maxSecs, stop.stop_name], (dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeToday), 60) as Array<{
        departure_secs: number;
        stop_sequence: number;
        trip_id: string;
        trip_headsign: string;
        direction_id: number;
        service_id: string;
        trip_feed: string;
        route_id: string;
        route_short_name: string;
        route_long_name: string;
        route_type: number;
        route_color: string;
        operator_name: string;
        feed_mode: string;
        feed_id: string;
      }>;

      // Filtrar em JS com o conjunto de serviços ativos de hoje (Regra 1)
      const todayDeps = departuresRaw.filter(dep => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeToday) && !eChegadaAoPosteSeguinteDoMesmoSitio(dep.trip_id, idViagens, dep.stop_sequence, dep.departure_secs));

      // Viagens de madrugada do dia de serviço anterior (> 24:00:00)
      const yesterdayLateQuery = lerAtivas(db.prepare(`
        SELECT st.departure_secs, st.stop_sequence, t.trip_id, t.trip_headsign, t.direction_id, t.service_id, t.feed_id AS trip_feed,
               r.route_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
               f.operator_name, f.mode as feed_mode, f.id as feed_id
        FROM stop_times st
        JOIN trips t ON st.trip_id = t.trip_id
        ${JUNTAR_LINHA}
        JOIN feeds f ON r.feed_id = f.id
        WHERE st.stop_id = ?
          AND st.departure_secs BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM stop_times st2 WHERE st2.trip_id = st.trip_id AND st2.stop_sequence > st.stop_sequence)
          AND (t.trip_headsign IS NULL OR t.trip_headsign != ? OR ${CIRCULAR})
        ORDER BY st.departure_secs ASC
        LIMIT ? OFFSET ?
      `), [idViagens, (currentSecs + 86400) - 120, 172800, stop.stop_name], (dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeYesterday), 30) as typeof departuresRaw;

      const yesterdayDeps = yesterdayLateQuery
        .filter(dep => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeYesterday) && !eChegadaAoPosteSeguinteDoMesmoSitio(dep.trip_id, idViagens, dep.stop_sequence, dep.departure_secs))
        .map(dep => ({ ...dep, departure_secs: dep.departure_secs - 86400 }));

      const departures = [...yesterdayDeps, ...todayDeps].sort((a, b) => a.departure_secs - b.departure_secs);

      for (const dep of departures) {
        const isCp = dep.feed_id === 'cp';
        const norm = normalizeCpRoute(dep);
        const dest = dep.trip_headsign || 'Destino';
        const cardKey = isCp ? `cp:${norm.name}::${dest}` : dep.route_id;

        if (!cardMap.has(cardKey)) {
          const idsUsados = new Set([...cardMap.values()].map((c) => c.id));
          const color = corDaLinha({ feedId: dep.feed_id, operatorName: dep.operator_name, routeColor: dep.route_color, lineCode: dep.route_short_name, lineName: dep.route_long_name });
          const mode = modeFromRouteType(dep.route_type, dep.feed_mode, dep.route_short_name, dep.feed_id);

          cardMap.set(cardKey, {
            // O id tem de ser o de uma linha da base: com um inventado («cp:Aveiro_Aveiro») tocar num comboio em «Perto de ti» dava erro
            id: isCp && idsUsados.has(dep.route_id) ? `cp:${norm.code}_${dest.replace(/\s+/g, '_')}` : dep.route_id,
            code: isCp ? norm.code : (norm.code || dep.route_short_name || dep.route_id),
            name: isCp ? `${norm.name} → ${dest}` : (norm.name || dep.route_long_name || ''),
            color,
            mode,
            operator: dep.operator_name,
            operator_id: dep.feed_id,
            feed_id: dep.feed_id,
            nearest_stop: {
              id: stop.stop_id,
              name: stop.stop_name,
              distance_meters: Math.round(stop.dist),
              lat: stop.stop_lat,
              lon: stop.stop_lon,
            },
            destinations: [dest],
            trips: [],
            tripIds: new Set<string>(),
          });
        }

        // A mesma viagem passa por várias paragens do raio: fica só a da paragem mais próxima
        // (as paragens vêm ordenadas pela distância).
        const cardAtual = cardMap.get(cardKey)!;
        if (cardAtual.tripIds.has(dep.trip_id)) continue;
        cardAtual.tripIds.add(dep.trip_id);

        // Check frequencies.txt for this trip
        const freqs = db.prepare('SELECT start_time_secs, end_time_secs, headway_secs, exact_times FROM frequencies WHERE trip_id = ?').all(dep.trip_id) as Array<{
          start_time_secs: number;
          end_time_secs: number;
          headway_secs: number;
          exact_times: number;
        }>;

        if (freqs.length > 0) {
          const firstStopRow = db.prepare('SELECT MIN(departure_secs) as min_dep FROM stop_times WHERE trip_id = ?').get(dep.trip_id) as { min_dep: number } | undefined;
          const firstStopDepSecs = firstStopRow?.min_dep ?? dep.departure_secs;
          const travelTimeToStop = Math.max(0, dep.departure_secs - firstStopDepSecs);

          for (const f of freqs) {
            const freqLabel = f.exact_times === 0 ? `a cada ${Math.round(f.headway_secs / 60)} min` : undefined;
            for (let tSecs = f.start_time_secs; tSecs < f.end_time_secs; tSecs += f.headway_secs) {
              cardMap.get(cardKey)!.trips.push({
                trip_id: dep.trip_id,
                direction_id: dep.direction_id || 0,
                trip_headsign: dest,
                departure_secs: tSecs + travelTimeToStop,
                frequency_label: freqLabel,
              });
            }
          }
        } else {
          cardMap.get(cardKey)!.trips.push({
            trip_id: dep.trip_id,
            direction_id: dep.direction_id || 0,
            trip_headsign: dest,
            departure_secs: dep.departure_secs,
            stop_id: stop.stop_id,
          });
        }
      }
    }

    // Also include any nearby route that didn't have immediate stop_times (e.g. STCP 9M night network)
    const routeIds = Array.from(routeStopMap.keys());
    for (const rId of routeIds) {
      if (rId.startsWith('cp:')) continue; // CP routes are already represented by canonical grouped lines
      if (!Array.from(cardMap.values()).some((c) => c.id === rId)) {
        const rMeta = db.prepare(`
          SELECT r.route_id, r.feed_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
                 f.operator_name, f.mode as feed_mode
          FROM routes r
          JOIN feeds f ON r.feed_id = f.id
          WHERE r.route_id = ?
        `).get(rId) as any;
        if (rMeta) {
          const candStops = routeStopMap.get(rId) || [];
          candStops.sort((a, b) => a.dist - b.dist);
          const bestS = candStops[0] ? stopMap.get(candStops[0].stop_id) : undefined;
          const norm = normalizeCpRoute(rMeta);
          const color = corDaLinha({ feedId: rMeta.feed_id, operatorName: rMeta.operator_name, routeColor: rMeta.route_color, lineCode: rMeta.route_short_name, lineName: rMeta.route_long_name });
          const mode = modeFromRouteType(rMeta.route_type, rMeta.feed_mode, rMeta.route_short_name, rMeta.feed_id);

          cardMap.set(rId, {
            id: rId,
            code: norm.code || rMeta.route_short_name || rId,
            name: norm.name || rMeta.route_long_name || '',
            color,
            mode,
            operator: rMeta.operator_name,
            operator_id: rMeta.feed_id,
            feed_id: rMeta.feed_id,
            nearest_stop: bestS ? {
              id: bestS.stop_id,
              name: bestS.stop_name,
              distance_meters: Math.round(bestS.dist),
              lat: bestS.stop_lat,
              lon: bestS.stop_lon,
            } : undefined,
            destinations: [],
            trips: [],
            tripIds: new Set<string>(),
            candidatas: candStops.map((c) => c.stop_id),
            ...(rMeta.feed_id === 'unir' ? { externo: true, paragensUnir: paragensUnirDaLinha(db, rId, candStops.map((c) => c.stop_id)) } : {}),
          });
        }
      }
    }

    // Linhas sem partidas na consulta geral (à noite depois do último autocarro, ou linhas
    // noturnas que ficam fora das 60 primeiras partidas da paragem): procura a próxima partida
    // dessa linha nas paragens perto — ainda hoje ou, senão, amanhã — em vez de "Horário indisponível"
    // (A UNIR não tem viagens na base: os horários vêm da AMP pelo telemóvel)
    const semPartidas = Array.from(cardMap.values())
      .filter((c) => c.trips.length === 0 && !c.externo && (c.candidatas || []).length > 0)
      .sort((a, b) => (a.nearest_stop?.distance_meters ?? 99999) - (b.nearest_stop?.distance_meters ?? 99999));
    if (semPartidas.length > 0) {
      const activeTomorrow = getActiveServices(new Date(Date.now() + 24 * 3600 * 1000), zona);
      const consultaLinha = (paragens: string[], routeId: string, de: number, ativos: any) => lerAtivas(db.prepare(`
        SELECT st.stop_id, st.departure_secs, st.stop_sequence, t.trip_id, t.trip_headsign, t.direction_id, t.service_id, t.feed_id
        FROM stop_times st INDEXED BY idx_stop_times_stop
        CROSS JOIN trips t ON st.trip_id = t.trip_id
        WHERE st.stop_id IN (${paragens.map(() => '?').join(',')}) AND t.route_id = ? AND st.departure_secs BETWEEN ? AND 172800
          AND EXISTS (SELECT 1 FROM stop_times st2 WHERE st2.trip_id = st.trip_id AND st2.stop_sequence > st.stop_sequence)
        ORDER BY st.departure_secs ASC
        LIMIT ? OFFSET ?
      `), [...paragens.map(paragemDasViagens), routeId.startsWith('cm:') ? `cmh:${routeId.slice(3)}` : routeId, de], (l: any) => isServiceActive(l.feed_id, l.service_id, ativos) && !eChegadaAoPosteSeguinteDoMesmoSitio(l.trip_id, l.stop_id, l.stop_sequence, l.departure_secs), 40).map((l: any) => ({ ...l, stop_id: paragemDaApp(String(l.stop_id)) })) as Array<{
        stop_id: string; departure_secs: number; trip_id: string; trip_headsign: string; direction_id: number; service_id: string; feed_id: string;
      }>;
      // Serviços (dias de circulação) de cada linha: se nenhum corre hoje nem amanhã, nem se procura
      const servicosDaLinha = db.prepare('SELECT DISTINCT feed_id, service_id FROM trips WHERE route_id = ?');
      const circulaHojeOuAmanha = (routeId: string): boolean => {
        const rows = servicosDaLinha.all(routeId.startsWith('cm:') ? `cmh:${routeId.slice(3)}` : routeId) as Array<{ feed_id: string; service_id: string }>;
        return rows.some((r) => isServiceActive(r.feed_id, r.service_id, activeToday) || isServiceActive(r.feed_id, r.service_id, activeTomorrow));
      };
      const inicioProcura = Date.now();
      for (const card of semPartidas.slice(0, 200)) {
        // Orçamento de tempo: as linhas mais perto são tratadas primeiro
        if (Date.now() - inicioProcura > 3500) { console.warn('[Linhas perto] orçamento de tempo esgotado na procura de partidas'); break; }
        try {
          if (!circulaHojeOuAmanha(card.id)) continue;
          const paragens = (card.candidatas || []).slice(0, 6);
          const ordemParagem = new Map(paragens.map((id, i) => [id, i]));
          const escolher = (linhas: ReturnType<typeof consultaLinha>, ativos: any, amanha: boolean) => {
            // Por sentido: a partida mais cedo, na paragem mais próxima que a tenha
            const porSentido = new Map<number, (typeof linhas)[0]>();
            for (const l of linhas) {
              if (!isServiceActive(l.feed_id, l.service_id, ativos)) continue;
              if (!amanha && l.departure_secs < currentSecs) continue;
              const dir = l.direction_id || 0;
              const atual = porSentido.get(dir);
              if (!atual || l.departure_secs < atual.departure_secs ||
                  (l.departure_secs === atual.departure_secs && (ordemParagem.get(l.stop_id) ?? 99) < (ordemParagem.get(atual.stop_id) ?? 99))) {
                porSentido.set(dir, l);
              }
            }
            return Array.from(porSentido.values());
          };
          let escolhidas = escolher(consultaLinha(paragens, card.id, Math.max(0, currentSecs - 120), activeToday), activeToday, false);
          let amanha = false;
          if (escolhidas.length === 0) {
            escolhidas = escolher(consultaLinha(paragens, card.id, 0, activeTomorrow), activeTomorrow, true);
            amanha = true;
          }
          for (const l of escolhidas) {
            card.trips.push({
              trip_id: l.trip_id,
              direction_id: l.direction_id || 0,
              trip_headsign: l.trip_headsign || card.destinations[0] || 'Destino',
              departure_secs: l.departure_secs,
              stop_id: l.stop_id,
              ...(amanha ? { amanha: true } : {}),
            });
            if (l.trip_headsign && !card.destinations.includes(l.trip_headsign)) card.destinations.push(l.trip_headsign);
          }
          // A paragem mostrada passa a ser a mais próxima de onde a linha parte mesmo
          const melhor = escolhidas.map((l) => l.stop_id).sort((a, b) => (ordemParagem.get(a) ?? 99) - (ordemParagem.get(b) ?? 99))[0];
          const info = melhor ? stopMap.get(melhor) : undefined;
          if (info) {
            card.nearest_stop = { id: info.stop_id, name: info.stop_name, distance_meters: Math.round(info.dist), lat: info.stop_lat, lon: info.stop_lon };
          }
        } catch (err: any) { console.warn('[Linhas perto] próxima partida da linha falhou:', err?.message || err); }
      }
    }

    // Format departures for each card:
    let lineSummaries: LineSummary[] = [];
    // Paragem de cada partida (para cruzar com o tempo real da STCP)
    const paragemDaPartida = new Map<object, string>();

    for (const card of cardMap.values()) {
      const departures: LineSummary['departures'] = [];
      let firstDepStr: string | undefined;
      let lastDepStr: string | undefined;

      if (card.trips.length > 0) {
        // Group trips by direction_id (Separar as partidas por sentido)
        const tripsByDirection = new Map<number, typeof card.trips>();
        for (const trip of card.trips) {
          const dir = trip.direction_id ?? 0;
          if (!tripsByDirection.has(dir)) tripsByDirection.set(dir, []);
          tripsByDirection.get(dir)!.push(trip);
        }

        const sortedDirs = Array.from(tripsByDirection.keys()).sort((a, b) => a - b);

        for (const dirId of sortedDirs) {
          const dirTrips = tripsByDirection.get(dirId)!;
          dirTrips.sort((a, b) => a.departure_secs - b.departure_secs);

          if (!firstDepStr && dirTrips.length > 0) {
            const firstSecs = dirTrips[0].departure_secs;
            firstDepStr = `${String(Math.floor(firstSecs / 3600) % 24).padStart(2, '0')}:${String(Math.floor((firstSecs % 3600) / 60)).padStart(2, '0')}`;
          }
          if (dirTrips.length > 0) {
            const lastSecs = dirTrips[dirTrips.length - 1].departure_secs;
            lastDepStr = `${String(Math.floor(lastSecs / 3600) % 24).padStart(2, '0')}:${String(Math.floor((lastSecs % 3600) / 60)).padStart(2, '0')}`;
          }

          // Upcoming trips today for this direction (from currentSecs), ou as de amanhã
          const upcomingTrips = dirTrips.filter((t) => t.amanha || t.departure_secs >= currentSecs);

          if (upcomingTrips.length > 0) {
            // Take up to 2 departures per direction
            for (const nextT of upcomingTrips.slice(0, 2)) {
              const diffSecs = nextT.amanha ? (86400 - currentSecs) + nextT.departure_secs : nextT.departure_secs - currentSecs;
              let diffMinutes = Math.max(0, Math.round(diffSecs / 60));
              let displayText = `daqui a ${diffMinutes} min`;
              if (nextT.amanha) {
                const hh = String(Math.floor(nextT.departure_secs / 3600) % 24).padStart(2, '0');
                const mm = String(Math.floor((nextT.departure_secs % 3600) / 60)).padStart(2, '0');
                displayText = `amanhã às ${hh}:${mm}`;
              } else if (nextT.frequency_label) {
                displayText = nextT.frequency_label;
              } else if (diffSecs <= 0 && diffSecs >= -120) {
                diffMinutes = 0;
                displayText = 'a partir';
              } else if (diffSecs <= 60) {
                diffMinutes = 0;
                displayText = 'a chegar';
              }

              const depHour = Math.floor(nextT.departure_secs / 3600) % 24;
              const depMin = Math.floor((nextT.departure_secs % 3600) / 60);
              const timeStr = `${String(depHour).padStart(2, '0')}:${String(depMin).padStart(2, '0')}`;

              const avisoHorario = feedsAviso.has(card.feed_id) ? 'horário possivelmente desatualizado' : undefined;

              const partida = {
                direction_id: dirId,
                destination: nextT.trip_headsign || card.destinations[0] || 'Destino',
                ...(nextT.stop_id && stopMap.get(nextT.stop_id) ? { stop_name: stopMap.get(nextT.stop_id)!.stop_name } : {}),
                time: timeStr,
                state: 'Programado' as const,
                countdown_minutes: diffMinutes,
                displayText,
                ...(avisoHorario ? { aviso_horario: avisoHorario } : {}),
              };
              if (nextT.stop_id && !nextT.frequency_label) paragemDaPartida.set(partida, nextT.stop_id);
              // para a marcar com a greve na resposta (a lista fica em cache; a marca é posta a cada pedido)
              if ((nextT as any).trip_id && !nextT.frequency_label) {
                origemDaPartida.set(partida, {
                  feed: card.feed_id, trip: (nextT as any).trip_id, paragemId: nextT.stop_id, linha: card.code,
                  partidaMs: Date.now() - currentSecs * 1000 + (nextT.departure_secs + (nextT.amanha ? 86400 : 0)) * 1000,
                });
              }
              departures.push(partida);
            }
          } else {
            // Next departure is tomorrow morning
            const tomorrowT = dirTrips[0];
            const depHour = Math.floor(tomorrowT.departure_secs / 3600) % 24;
            const depMin = Math.floor((tomorrowT.departure_secs % 3600) / 60);
            const timeStr = `${String(depHour).padStart(2, '0')}:${String(depMin).padStart(2, '0')}`;
            const diffMins = Math.round(((24 * 3600 - currentSecs) + tomorrowT.departure_secs) / 60);
            const avisoHorario = feedsAviso.has(card.feed_id) ? 'horário possivelmente desatualizado' : undefined;

            const partidaAmanha: any = {
              direction_id: dirId,
              destination: tomorrowT.trip_headsign || card.destinations[0] || 'Destino',
              time: timeStr,
              state: 'Programado',
              countdown_minutes: diffMins,
              displayText: tomorrowT.frequency_label || `amanhã às ${timeStr}`,
              ...(avisoHorario ? { aviso_horario: avisoHorario } : {}),
            };
            if ((tomorrowT as any).trip_id && !tomorrowT.frequency_label) {
              origemDaPartida.set(partidaAmanha, {
                feed: card.feed_id, trip: (tomorrowT as any).trip_id, paragemId: (tomorrowT as any).stop_id, linha: card.code,
                partidaMs: Date.now() - currentSecs * 1000 + (tomorrowT.departure_secs + 86400) * 1000,
              });
            }
            departures.push(partidaAmanha);
          }
        }
      } else {
        // Linha que não circula hoje nem amanhã: não aparece em "Perto de ti" (só a UNIR, cujos horários
        // vêm do operador, e os operadores com horários possivelmente desatualizados ficam)
        if (!card.externo && !feedsAviso.has(card.feed_id)) continue;
        // No schedule found for this line
        const avisoHorario = feedsAviso.has(card.feed_id) ? 'horário possivelmente desatualizado' : undefined;
        departures.push({
          direction_id: 0,
          destination: card.destinations[0] || card.name || 'Destino',
          time: '—',
          state: 'Sem dados',
          countdown_minutes: 99999,
          displayText: 'Horário indisponível',
          ...(avisoHorario ? { aviso_horario: avisoHorario } : {}),
        });
      }

      const cardAviso = feedsAviso.has(card.feed_id) ? 'horário possivelmente desatualizado' : undefined;
      lineSummaries.push({
        id: card.id,
        code: card.code,
        name: card.name,
        color: card.color,
        mode: card.mode,
        operator: card.operator,
        operator_id: card.operator_id,
        feed_id: card.feed_id,
        nearest_stop: card.nearest_stop,
        destinations: card.destinations,
        first_departure: firstDepStr,
        last_departure: lastDepStr,
        departures,
        ...(cardAviso ? { aviso_horario: cardAviso } : {}),
        ...(card.externo ? { horario_externo: true, paragens_unir: card.paragensUnir } : {}),
      });
    }

    // STCP: troca a hora programada pela hora prevista pelo GPS dos autocarros
    await aplicarTempoRealStcpNasLinhas(lineSummaries, paragemDaPartida);

    // Variantes da mesma linha para o mesmo destino ficam num só cartão
    lineSummaries = juntarVariantes(lineSummaries);

    // Sort lines by nearest stop distance ascending
    lineSummaries.sort((a, b) => {
      const distA = a.nearest_stop?.distance_meters ?? 999999;
      const distB = b.nearest_stop?.distance_meters ?? 999999;
      return distA - distB;
    });

    nearLinesCache.set(cacheKey, {
      data: lineSummaries,
      expiresAt: Date.now() + 30000,
    });
    podarMapa(nearLinesCache, MAX_ZONAS_PERTO);

    return lineSummaries;
  }

  /**
   * GET /api/lines?ids=id1,id2
   */
  static async getLinesByIds(ids: string[]): Promise<LineSummary[]> {
    if (!ids || ids.length === 0) return [];
    // Favoritos guardados com um id antigo da CP: procura-se a linha certa e devolve-se com o id que a app conhece
    const pedido = new Map(ids.map((id) => [idDaLinhaCp(id), id]));
    ids = [...pedido.keys()];
    const db = getDatabase();
    const feedsAviso = getFeedsAvisoHorario(db);
    const placeholders = ids.map(() => '?').join(',');

    const rows = db.prepare(`
      SELECT r.route_id, r.feed_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
             f.operator_name, f.mode as feed_mode
      FROM routes r
      JOIN feeds f ON r.feed_id = f.id
      WHERE r.route_id IN (${placeholders})
    `).all(...ids) as Array<{
      route_id: string;
      feed_id: string;
      route_short_name: string;
      route_long_name: string;
      route_type: number;
      route_color: string;
      operator_name: string;
      feed_mode: string;
    }>;

    return rows.map((r) => {
      const norm = normalizeCpRoute(r);
      const aviso = feedsAviso.has(r.feed_id) ? 'horário possivelmente desatualizado' : undefined;
      return {
        id: pedido.get(r.route_id) || r.route_id,
        code: norm.code || r.route_short_name || r.route_id,
        name: norm.name || r.route_long_name || '',
        color: corDaLinha({ feedId: r.feed_id, operatorName: r.operator_name, routeColor: r.route_color, lineCode: r.route_short_name, lineName: r.route_long_name }),
        mode: modeFromRouteType(r.route_type, r.feed_mode, r.route_short_name, r.feed_id),
        operator: r.operator_name,
        operator_id: r.feed_id,
        feed_id: r.feed_id,
        ...(aviso ? { aviso_horario: aviso } : {}),
      };
    });
  }

  /**
   * GET /api/lines?q=&mode=&page=
   * Fast indexed search & pagination (50 items per page)
   */
  static async searchLines(
    q?: string,
    mode?: string,
    page = 1,
    pageSize = 50,
    /** Só as linhas com estes códigos (as das cidades escolhidas); vazio = nenhuma */
    soEstasLinhas?: Set<string>
  ): Promise<{ lines: LineSummary[]; total: number; page: number; total_pages: number }> {
    const db = getDatabase();
    const feedsAviso = getFeedsAvisoHorario(db);
    const offset = Math.max(0, (page - 1) * pageSize);

    // Só linhas com viagens (as da Carris Metropolitana estão em "cmh:<id>") ou com percurso (UNIR):
    // as outras abriam uma página vazia (variantes de eventos, linhas de época fora de época)
    let whereClause = `WHERE (EXISTS (SELECT 1 FROM trips t WHERE t.route_id = CASE WHEN r.route_id LIKE 'cm:%' THEN 'cmh:' || substr(r.route_id, 4) ELSE r.route_id END)
      OR EXISTS (SELECT 1 FROM stop_routes s WHERE s.route_id = r.route_id))`;
    const params: any[] = [];

    if (soEstasLinhas) {
      if (soEstasLinhas.size === 0) return { lines: [], total: 0, page, total_pages: 0 };
      // O SQLite aceita até 32 766 valores por consulta; as cidades escolhidas ficam muito abaixo disso
      if (soEstasLinhas.size <= 30000) {
        whereClause += ` AND r.route_id IN (${Array.from(soEstasLinhas, () => '?').join(',')})`;
        params.push(...soEstasLinhas);
      }
    }

    // Texto livre, palavra a palavra e sem acentos (pesquisaLinhas.ts). «CP» é um operador e vem antes das linhas que têm «cp» lá no meio
    let porTexto: Map<string, number> | null = null;
    if (q && q.trim()) {
      const ids = ordenarPorPesquisa(linhasPesquisaveis(db), q.trim().slice(0, 80));
      if (ids.length === 0) return { lines: [], total: 0, page, total_pages: 0 };
      porTexto = new Map(ids.map((id, i) => [id, i]));
      whereClause += ` AND r.route_id IN (SELECT value FROM json_each(?))`;
      params.push(JSON.stringify(ids));
    }

    if (mode && mode !== 'Todos' && mode !== 'todos') {
      whereClause += ` AND (f.mode LIKE ? OR CASE r.route_type WHEN 0 THEN 'Elétrico' WHEN 1 THEN 'Metro' WHEN 2 THEN 'Comboio' WHEN 3 THEN 'Autocarro' WHEN 4 THEN 'Barco' ELSE 'Autocarro' END = ?)`;
      params.push(`%${mode}%`, mode);
    }

    // Total count query
    const countSql = `
      SELECT COUNT(*) as total
      FROM routes r
      JOIN feeds f ON r.feed_id = f.id
      ${whereClause}
    `;
    const totalRow = db.prepare(countSql).get(...params) as { total: number };
    const total = totalRow?.total || 0;

    // Paginated rows
    const dataSql = `
      SELECT r.route_id, r.feed_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
             f.operator_name, f.mode as feed_mode
      FROM routes r
      JOIN feeds f ON r.feed_id = f.id
      ${whereClause}
      ORDER BY
        CASE WHEN r.route_short_name GLOB '[0-9]*' THEN CAST(r.route_short_name AS INTEGER) ELSE 999999 END ASC,
        r.route_short_name ASC
      ${porTexto ? '' : 'LIMIT ? OFFSET ?'}
    `;
    let rows = db.prepare(dataSql).all(...params, ...(porTexto ? [] : [pageSize, offset])) as Array<{
      route_id: string;
      feed_id: string;
      route_short_name: string;
      route_long_name: string;
      route_type: number;
      route_color: string;
      operator_name: string;
      feed_mode: string;
    }>;

    if (porTexto) rows = rows.sort((x, y) => porTexto!.get(x.route_id)! - porTexto!.get(y.route_id)!).slice(offset, offset + pageSize);

    const lines: LineSummary[] = [];
    const seenCpNames = new Set<string>();

    for (const r of rows) {
      const norm = normalizeCpRoute(r);
      if (r.feed_id === 'cp') {
        const canonical = norm.name || norm.code;
        if (seenCpNames.has(canonical)) continue;
        seenCpNames.add(canonical);
      }

      const aviso = feedsAviso.has(r.feed_id) ? 'horário possivelmente desatualizado' : undefined;
      lines.push({
        id: r.route_id,
        code: norm.code || r.route_short_name || r.route_id,
        name: norm.name || r.route_long_name || '',
        color: corDaLinha({ feedId: r.feed_id, operatorName: r.operator_name, routeColor: r.route_color, lineCode: r.route_short_name, lineName: r.route_long_name }),
        mode: modeFromRouteType(r.route_type, r.feed_mode, r.route_short_name, r.feed_id),
        operator: r.operator_name,
        operator_id: r.feed_id,
        feed_id: r.feed_id,
        ...(aviso ? { aviso_horario: aviso } : {}),
      });
    }

    return {
      lines,
      total,
      page,
      total_pages: Math.ceil(total / pageSize),
    };
  }

  /**
   * GET /api/lines/:id
   * Detailed line view with ordered stops by direction and real-time live vehicles
   */
  static async getLineDetail(idPedido: string): Promise<LineDetail | null> {
    const db = getDatabase();
    const lineId = idDaLinhaCp(idPedido);
    const feedsAviso = getFeedsAvisoHorario(db);
    const route = db.prepare(`
      SELECT r.route_id, r.feed_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
             f.operator_name, f.mode as feed_mode
      FROM routes r
      JOIN feeds f ON r.feed_id = f.id
      WHERE r.route_id = ?
    `).get(lineId) as {
      route_id: string;
      feed_id: string;
      route_short_name: string;
      route_long_name: string;
      route_type: number;
      route_color: string;
      operator_name: string;
      feed_mode: string;
    } | undefined;

    if (!route) return null;

    const zona = getFeedTimezone(route.feed_id);
    const lisbon = getLisbonTime(zona);
    const currentSecs = lisbon.currentSeconds;

    // As viagens da Carris Metropolitana estão em "cmh:<id>" (a linha da app é "cm:<id>")
    const rotaDasViagens = lineId.startsWith('cm:') ? `cmh:${lineId.slice(3)}` : lineId;

    // Distinct directions and sample trips
    const directionRows = db.prepare(`
      SELECT DISTINCT direction_id, trip_headsign
      FROM trips
      WHERE route_id = ?
      GROUP BY direction_id
    `).all(rotaDasViagens) as Array<{ direction_id: number; trip_headsign: string }>;

    const directions: LineDetail['directions'] = [];

    for (const dir of directionRows) {
      // A viagem que serve de modelo é a do percurso habitual, não a mais comprida (ver percursoHabitual.ts)
      const padroes = db.prepare(`
        SELECT percurso, COUNT(*) AS viagens, MIN(trip_id) AS exemplo
        FROM (
          SELECT t.trip_id, group_concat(st.stop_id, '|' ORDER BY st.stop_sequence) AS percurso
          FROM trips t
          JOIN stop_times st ON t.trip_id = st.trip_id
          WHERE t.route_id = ? AND t.direction_id = ?
          GROUP BY t.trip_id
        )
        GROUP BY percurso
      `).all(rotaDasViagens, dir.direction_id) as Array<{ percurso: string; viagens: number; exemplo: string }>;
      const habitual = escolherPercurso(padroes.map((p) => ({ paragens: String(p.percurso || '').split('|').filter(Boolean), viagens: Number(p.viagens), exemplo: p.exemplo })));
      const repTrip = habitual
        ? (db.prepare('SELECT trip_id, trip_headsign FROM trips WHERE trip_id = ?').get(habitual.exemplo) as { trip_id: string; trip_headsign: string | null } | undefined)
        : undefined;

      const stops: LineDetail['directions'][0]['stops'] = [];

      if (repTrip) {
        const stopRows = db.prepare(`
          SELECT st.stop_id, st.stop_sequence, st.departure_secs,
                 s.stop_name, s.stop_lat, s.stop_lon
          FROM stop_times st
          JOIN stops s ON s.stop_id = CASE WHEN st.stop_id LIKE 'cmh:%' THEN 'cm:' || substr(st.stop_id, 5) ELSE st.stop_id END
          WHERE st.trip_id = ?
          ORDER BY st.stop_sequence ASC
        `).all(repTrip.trip_id) as Array<{
          stop_id: string;
          stop_sequence: number;
          departure_secs: number;
          stop_name: string;
          stop_lat: number;
          stop_lon: number;
        }>;

        const activeToday = getActiveServices(new Date(), zona);
        const minArrSecs = Math.max(0, currentSecs - 120);
        const maxArrSecs = currentSecs + 10800; // 3h

        for (const sr of stopRows) {
          // Look up next scheduled arrival at this stop for this route (janela de tempo + filtro em JS)
          const nextArrCandidates = lerAtivas(db.prepare(`
            SELECT st.departure_secs, t.service_id, t.feed_id
            FROM stop_times st
            JOIN trips t ON st.trip_id = t.trip_id
            WHERE st.stop_id = ? AND t.route_id = ? AND st.departure_secs BETWEEN ? AND ?
            ORDER BY st.departure_secs ASC
            LIMIT ? OFFSET ?
          `), [sr.stop_id, rotaDasViagens, minArrSecs, maxArrSecs], (a: any) => isServiceActive(a.feed_id, a.service_id, activeToday), 1, 100) as Array<{ departure_secs: number; service_id: string; feed_id: string }>;

          let nextArr = nextArrCandidates.find(a => isServiceActive(a.feed_id, a.service_id, activeToday));

          if (!nextArr) {
            const laterCandidates = lerAtivas(db.prepare(`
              SELECT st.departure_secs, t.service_id, t.feed_id
              FROM stop_times st
              JOIN trips t ON st.trip_id = t.trip_id
              WHERE st.stop_id = ? AND t.route_id = ? AND st.departure_secs >= ?
              ORDER BY st.departure_secs ASC
              LIMIT ? OFFSET ?
            `), [sr.stop_id, rotaDasViagens, maxArrSecs], (a: any) => isServiceActive(a.feed_id, a.service_id, activeToday), 1, 100) as Array<{ departure_secs: number; service_id: string; feed_id: string }>;
            nextArr = laterCandidates.find(a => isServiceActive(a.feed_id, a.service_id, activeToday));
          }

          let nextArrivalStr = 'sem horário';
          if (nextArr) {
            const h = Math.floor(nextArr.departure_secs / 3600) % 24;
            const m = Math.floor((nextArr.departure_secs % 3600) / 60);
            nextArrivalStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
          }

          stops.push({
            id: paragemDaApp(sr.stop_id),
            name: sr.stop_name,
            lat: sr.stop_lat,
            lon: sr.stop_lon,
            sequence: sr.stop_sequence,
            next_arrival: nextArrivalStr,
          });
        }
      }

      directions.push({
        direction_id: dir.direction_id,
        headsign: repTrip?.trip_headsign || dir.trip_headsign || route.route_long_name || `Sentido ${dir.direction_id}`,
        stops,
      });
    }

    // UNIR: sem viagens na base; o percurso vem da tabela stop_routes (ordem da AMP)
    if (directions.length === 0 && route.feed_id === 'unir') {
      try {
        const rows = db.prepare(`
          SELECT sr.direction_id, sr.stop_id, sr.stop_sequence, s.stop_name, s.stop_lat, s.stop_lon
          FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
          WHERE sr.route_id = ? ORDER BY sr.direction_id, COALESCE(sr.stop_sequence, 9999)
        `).all(lineId) as Array<{ direction_id: number; stop_id: string; stop_sequence: number | null; stop_name: string; stop_lat: number; stop_lon: number }>;
        const porSentido = new Map<number, typeof rows>();
        for (const r of rows) porSentido.set(r.direction_id, [...(porSentido.get(r.direction_id) || []), r]);
        for (const [dirId, lista] of porSentido) {
          directions.push({
            direction_id: dirId,
            headsign: lista[lista.length - 1]?.stop_name || route.route_long_name || `Sentido ${dirId}`,
            stops: lista.map((r, i) => ({ id: r.stop_id, name: r.stop_name, lat: r.stop_lat, lon: r.stop_lon, sequence: r.stop_sequence ?? i + 1, next_arrival: 'horário na paragem' })),
          });
        }
      } catch {}
    }

    // Live vehicles on this line
    const vehicles: LineDetail['vehicles'] = [];
    try {
      if (route.feed_id === 'carris_metropolitana' || route.feed_id === 'cm') {
        const cleanId = route.route_id.replace(/^cm:/, '');
        const cmRes = await fetch(`https://api.carrismetropolitana.pt/lines/${cleanId}/vehicles`, { signal: AbortSignal.timeout(1500) });
        if (cmRes.ok) {
          const vData = await cmRes.json();
          if (Array.isArray(vData)) {
            vData.forEach((v: any) => {
              if (v.lat && v.lon) {
                vehicles.push({
                  id: v.id || v.vehicle_id,
                  lat: v.lat,
                  lon: v.lon,
                  bearing: v.bearing,
                  speed: v.speed,
                  timestamp: v.timestamp ? new Date(v.timestamp).toISOString() : new Date().toISOString(),
                  trip_id: v.trip_id,
                });
              }
            });
          }
        }
      } else if (route.feed_id === 'stcp') {
        const lineCode = (route.route_short_name || route.route_id.replace(/^stcp:/, '')).toLowerCase();
        const stcpBuses = await getStcpLiveVehicles();
        for (const b of stcpBuses) {
          if (b.line.toLowerCase() === lineCode) {
            vehicles.push({
              id: b.id,
              lat: b.lat,
              lon: b.lon,
              bearing: b.bearing,
              speed: b.speed,
              timestamp: new Date(b.timestamp * 1000).toISOString(),
            });
          }
        }
      }
    } catch {}

    const color = corDaLinha({ feedId: route.feed_id, operatorName: route.operator_name, routeColor: route.route_color, lineCode: route.route_short_name, lineName: route.route_long_name });
    const avisoHorario = feedsAviso.has(route.feed_id) ? 'horário possivelmente desatualizado' : undefined;

    return {
      id: route.route_id,
      code: route.route_short_name || route.route_id,
      name: route.route_long_name || '',
      color,
      mode: modeFromRouteType(route.route_type, route.feed_mode, route.route_short_name, route.feed_id),
      operator: route.operator_name,
      operator_id: route.feed_id,
      feed_id: route.feed_id,
      destinations: directions.map((d) => d.headsign),
      directions,
      vehicles,
      ...(avisoHorario ? { aviso_horario: avisoHorario } : {}),
    };
  }

  /**
   * GET /api/stops/:id/departures?n=5
   * Real scheduled & real-time departures at stop
   */
  static async getStopDepartures(stopId: string, limit = 5): Promise<{
    stop_id: string;
    stop_name: string;
    departures: StopDepartureItem[];
  }> {
    const cacheKey = `${stopId}_${limit}`;
    const cached = stopDeparturesCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const db = getDatabase();
    const feedsAviso = getFeedsAvisoHorario(db);
    const stop = db.prepare('SELECT stop_id, stop_name, feed_id FROM stops WHERE stop_id = ?').get(stopId) as {
      stop_id: string;
      stop_name: string;
      feed_id: string;
    } | undefined;

    const stopName = stop?.stop_name || 'Paragem';
    const zona = getFeedTimezone(stop?.feed_id);
    const lisbon = getLisbonTime(zona);
    const currentSecs = lisbon.currentSeconds;

    // Conjunto de serviços ativos em memória (Regras 1, 2 e 3)
    const activeToday = getActiveServices(new Date(), zona);
    const activeYesterday = getActiveServices(new Date(Date.now() - 24 * 3600 * 1000), zona);
    const activeTomorrow = getActiveServices(new Date(Date.now() + 24 * 3600 * 1000), zona);
    const minSecs = Math.max(0, currentSecs - 120);
    const maxSecs = JANELA_DIA_SERVICO_SECS; // resto do dia de serviço (antes: só 3 h)

    // 1. Real-time source (Requirement 5): For Carris Metropolitana stops, query /v2/arrivals/by_stop/:id
    const departures: StopDepartureItem[] = [];
    const cleanStopId = stopId.replace(/^(cm|mdb-2027|carris_metropolitana):/, '');

    if (stopId.startsWith('unir:')) {
      try {
        const { getUnirStopDepartures } = await import('./unirQiHorasService');
        const unirDeps = await getUnirStopDepartures(stopId);
        if (unirDeps && unirDeps.length > 0) {
          return {
            stop_id: stopId,
            stop_name: stopName,
            departures: unirDeps.slice(0, limit).map((d: any) => ({
              line_id: d.route_id,
              line_code: d.route_short_name,
              line_name: d.route_long_name,
              color: corDaLinha({ feedId: 'unir', operatorName: 'UNIR', lineCode: d.route_short_name }),
              mode: 'Autocarro',
              operator: 'UNIR (Área Metropolitana do Porto)',
              destination: d.trip_headsign,
              scheduled_time: d.departure_time,
              state: 'Programado' as const,
              countdown_minutes: d.countdown_minutes,
              displayText: d.display_text,
            })),
          };
        }
      } catch (err) {
        console.warn('[LinesEngine] Erro ao obter partidas UNIR:', err);
      }
      // Sem resposta da AMP: o horário oficial da UNIR que está na base (GTFS da TMP, o mesmo do planeador).
      // Antes a paragem ficava vazia (8/12/2026: o servidor não chega à AMP e todas as paragens da UNIR estavam vazias).
      try {
        const { horarioUnirDoDia } = await import('./horarioUnir');
        const nomeLinha = db.prepare('SELECT route_long_name FROM routes WHERE route_id = ?');
        const diaUnir = (n: number) => horarioUnirDoDia(stopId, DateTime.now().setZone('Europe/Lisbon').plus({ days: n }).toISODate()!)
          .horarios.map((h) => ({ x: h, segundos: h.hora * 3600 + h.minuto * 60 }));
        const deps = partidasEmVoltaDaMeiaNoite(diaUnir, currentSecs, limit)
          .map((d) => ({ h: d.x, secs: d.segundos }))
          .slice(0, limit)
          .map(({ h, secs }) => {
            const diff = Math.max(0, Math.round((secs - currentSecs) / 60));
            const hhmm = `${String(h.hora % 24).padStart(2, '0')}:${String(h.minuto).padStart(2, '0')}`;
            return {
              line_id: `unir:${h.linha}`,
              line_code: h.linha,
              line_name: (nomeLinha.get(`unir:${h.linha}`) as { route_long_name?: string } | undefined)?.route_long_name || '',
              color: corDaLinha({ feedId: 'unir', operatorName: 'UNIR', lineCode: h.linha }),
              mode: 'Autocarro',
              operator: 'UNIR (Área Metropolitana do Porto)',
              destination: h.destino,
              scheduled_time: hhmm,
              actual_time: hhmm,
              state: 'Programado' as const,
              countdown_minutes: diff,
              delay_minutes: 0,
              displayText: secs - currentSecs <= 60 ? 'a chegar' : `daqui a ${diff} min`,
            };
          });
        if (deps.length) return { stop_id: stopId, stop_name: stopName, departures: deps as any };
      } catch (err) {
        console.warn('[LinesEngine] Horário da UNIR na base falhou:', err);
      }
    }

    if (/^\d{6}$/.test(cleanStopId) || stopId.startsWith('cm:') || stopId.startsWith('mdb-2027:')) {
      try {
        const arrRes = await fetch(`https://api.carrismetropolitana.pt/v2/arrivals/by_stop/${cleanStopId}`, {
          signal: AbortSignal.timeout(3000),
          headers: { 'User-Agent': 'PAROU.PT/2.0' },
        });
        if (arrRes.ok) {
          const arrData = await arrRes.json();
          if (Array.isArray(arrData)) await corrigirChegadasCm(arrData);
          if (Array.isArray(arrData)) {
            // Sort arrivals by estimated or scheduled arrival
            // Todas as passagens: com autocarro localizado (hora estimada, «Tempo Real») e só com a hora do horário
            // («Programado»). Antes ficavam só as com estimativa e a paragem mostrava 1 ou 2 partidas (8/12/2026).
            const hora = (a: any): string => String(a.estimated_arrival || a.scheduled_arrival || '');
            const hhmm = (t: string) => { const [h, m] = t.split(':').map(Number); return `${String((h || 0) % 24).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`; };
            const fins = await carregarFinsDeCarreiraCM(arrData);
            const passagens = arrData
              .filter((a: any) => /^\d{1,2}:\d{2}/.test(hora(a)) && !chegadaSemEntradaCM(a, stopName, fins.get(String(a.pattern_id || '')), cleanStopId))
              .map((a: any) => ({ a, secs: segundosDeHoje(timeStringToSeconds(hora(a)), a.estimated_arrival ? a.estimated_arrival_unix : a.scheduled_arrival_unix, currentSecs) }))
              .filter((x: any) => x.secs - currentSecs >= 0)
              .sort((x: any, y: any) => x.secs - y.secs);
            const cmAviso = (feedsAviso.has('carris_metropolitana') || feedsAviso.has('cm')) ? 'horário possivelmente desatualizado' : undefined;
            for (const { a, secs: estSecs } of passagens) {
              if (departures.length >= limit) break;
              const comGps = Boolean(a.estimated_arrival);
              const diffSecs = estSecs - currentSecs;
              let diffMins = minutosAte(diffSecs, comGps);
              let displayText = `daqui a ${diffMins} min`;
              if (diffSecs <= 60) {
                diffMins = 0;
                displayText = 'a chegar';
              }
              const schedSecs = a.scheduled_arrival ? segundosDeHoje(timeStringToSeconds(a.scheduled_arrival), a.scheduled_arrival_unix, currentSecs) : estSecs;
              const delayMins = comGps ? Math.round((estSecs - schedSecs) / 60) : 0;
              departures.push({
                line_id: `cm:${semVersaoCM(a.line_id)}`,
                line_code: semVersaoCM(a.line_id),
                line_name: `Carreira ${semVersaoCM(a.line_id)}`,
                color: '#FFCC00',
                mode: 'Autocarro',
                operator: 'Carris Metropolitana',
                destination: a.headsign || 'Destino',
                scheduled_time: hhmm(a.scheduled_arrival || hora(a)),
                actual_time: hhmm(hora(a)),
                state: comGps ? 'Tempo Real' : 'Programado',
                countdown_minutes: Math.max(0, diffMins),
                delay_minutes: delayMins,
                displayText,
                ...(cmAviso ? { aviso_horario: cmAviso } : {}),
              });
            }
          }
        }
      } catch (err) {
        // Fallback to scheduled
      }
    }

    // 2. Fetch scheduled departures from SQLite if more needed
    if (departures.length < limit) {
      const remainingLimit = limit - departures.length;

      const rawStopId = stopId.includes(':') ? stopId.split(':')[1] : stopId;
      // Carris Metropolitana sem tempo real (API em baixo): as viagens do horário oficial estão em «cmh:<código>»
      // (com tempo real também: a API só traz as próximas horas; o resto do horário vem daqui, sem repetir as da API)
      const idViagens = stopId.startsWith('cm:') ? paragemDasViagens(stopId) : stopId;
      const daApi = departures.map((d: any) => ({ linha: String(d.line_code), s: timeStringToSeconds(`${d.scheduled_time}:00`) }));
      const jaDaApi = (linha: string, secs: number) => daApi.some((d) => d.linha === linha && Math.abs(d.s - (secs % 86400)) <= 120);

      // A paragem e as suas filhas vão numa só lista (IN). Com "stop_id = ? OR stop_id IN (...)" o SQLite 3.51
      // (o do servidor) percorria o índice de todas as paragens: ~200 ms por consulta em vez de ~1 ms, e as páginas
      // das paragens demoravam segundos e bloqueavam o servidor quando o Google as visitava.
      // 4. Viagens de madrugada do dia de serviço anterior (> 24:00:00)
      const yesterdayLateQuery = lerAtivas(db.prepare(`
        SELECT st.departure_secs - 86400 as departure_secs, st.stop_sequence, t.trip_id, t.trip_headsign, t.service_id, t.feed_id AS trip_feed,
               r.route_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
               f.operator_name, f.mode as feed_mode, f.id as feed_id,
               0 as is_tomorrow
        FROM stop_times st
        JOIN trips t ON st.trip_id = t.trip_id
        ${JUNTAR_LINHA}
        JOIN feeds f ON r.feed_id = f.id
        WHERE f.status NOT IN ('IMPORTING', 'DOWNLOADING', 'importing', 'downloading', 'parsing')
          AND NOT (f.last_ok IS NULL AND (f.lines_count IS NULL OR f.lines_count = 0) AND (f.trips_count IS NULL OR f.trips_count = 0) AND f.status IN ('ERROR', 'UNAVAILABLE', 'NEEDS_KEY', 'NEEDS_AUTH', 'falhou'))
          AND st.stop_id IN (SELECT ? UNION SELECT s2.stop_id FROM stops s2 WHERE s2.parent_station IN (?, ?))
          AND st.departure_secs BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM stop_times st2 WHERE st2.trip_id = st.trip_id AND st2.stop_sequence > st.stop_sequence)
          AND (t.trip_headsign IS NULL OR t.trip_headsign != ? OR ${CIRCULAR})
        ORDER BY st.departure_secs ASC
        LIMIT ? OFFSET ?
      `), [idViagens, stopId, rawStopId, (currentSecs + 86400) - 120, 172800, stopName], (dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeYesterday), remainingLimit + 30) as Array<{
        departure_secs: number;
        stop_sequence: number;
        trip_id: string;
        trip_headsign: string;
        service_id: string;
        route_id: string;
        route_short_name: string;
        route_long_name: string;
        route_type: number;
        route_color: string;
        operator_name: string;
        feed_mode: string;
        feed_id: string;
        is_tomorrow: number;
      }>;

      const yesterdayLateRows = yesterdayLateQuery.filter((dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeYesterday) && !eChegadaAoPosteSeguinteDoMesmoSitio(dep.trip_id, idViagens, dep.stop_sequence, dep.departure_secs));

      // Viagens de hoje na janela de 3 horas (Regra 2)
      const todayQuery = lerAtivas(db.prepare(`
        SELECT st.departure_secs, st.stop_sequence, t.trip_id, t.trip_headsign, t.service_id, t.feed_id AS trip_feed,
               r.route_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
               f.operator_name, f.mode as feed_mode, f.id as feed_id,
               0 as is_tomorrow
        FROM stop_times st
        JOIN trips t ON st.trip_id = t.trip_id
        ${JUNTAR_LINHA}
        JOIN feeds f ON r.feed_id = f.id
        WHERE f.status NOT IN ('IMPORTING', 'DOWNLOADING', 'importing', 'downloading', 'parsing')
          AND NOT (f.last_ok IS NULL AND (f.lines_count IS NULL OR f.lines_count = 0) AND (f.trips_count IS NULL OR f.trips_count = 0) AND f.status IN ('ERROR', 'UNAVAILABLE', 'NEEDS_KEY', 'NEEDS_AUTH', 'falhou'))
          AND st.stop_id IN (SELECT ? UNION SELECT s2.stop_id FROM stops s2 WHERE s2.parent_station IN (?, ?))
          AND st.departure_secs BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM stop_times st2 WHERE st2.trip_id = st.trip_id AND st2.stop_sequence > st.stop_sequence)
          AND (t.trip_headsign IS NULL OR t.trip_headsign != ? OR ${CIRCULAR})
        ORDER BY st.departure_secs ASC
        LIMIT ? OFFSET ?
      `), [idViagens, stopId, rawStopId, minSecs, maxSecs, stopName], (dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeToday), remainingLimit + 30) as typeof yesterdayLateQuery;

      const rows = todayQuery.filter((dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeToday) && !eChegadaAoPosteSeguinteDoMesmoSitio(dep.trip_id, idViagens, dep.stop_sequence, dep.departure_secs));

      let combinedRows = [...yesterdayLateRows, ...rows].sort((a, b) => a.departure_secs - b.departure_secs);
      // Perto da meia-noite as primeiras viagens de amanhã (00:00, 00:15…) também contam, mesmo com muitas de hoje
      // (antes só se liam quando hoje não chegava; às 23:30 faltavam as das 00:0x)
      if (combinedRows.length < remainingLimit || currentSecs > 21 * 3600) {
        const morningQuery = lerAtivas(db.prepare(`
          SELECT st.departure_secs, st.stop_sequence, t.trip_id, t.trip_headsign, t.service_id, t.feed_id AS trip_feed,
                 r.route_id, r.route_short_name, r.route_long_name, r.route_type, r.route_color,
                 f.operator_name, f.mode as feed_mode, f.id as feed_id,
                 1 as is_tomorrow
          FROM stop_times st
          JOIN trips t ON st.trip_id = t.trip_id
          ${JUNTAR_LINHA}
          JOIN feeds f ON r.feed_id = f.id
          WHERE f.status NOT IN ('IMPORTING', 'DOWNLOADING', 'importing', 'downloading', 'parsing')
            AND NOT (f.last_ok IS NULL AND (f.lines_count IS NULL OR f.lines_count = 0) AND (f.trips_count IS NULL OR f.trips_count = 0) AND f.status IN ('ERROR', 'UNAVAILABLE', 'NEEDS_KEY', 'NEEDS_AUTH', 'falhou'))
            AND st.stop_id IN (SELECT ? UNION SELECT s2.stop_id FROM stops s2 WHERE s2.parent_station IN (?, ?))
            AND st.departure_secs BETWEEN 0 AND ${JANELA_DIA_SERVICO_SECS}
            AND EXISTS (SELECT 1 FROM stop_times st2 WHERE st2.trip_id = st.trip_id AND st2.stop_sequence > st.stop_sequence)
            AND (t.trip_headsign IS NULL OR t.trip_headsign != ? OR ${CIRCULAR})
          ORDER BY st.departure_secs ASC
          LIMIT ? OFFSET ?
        `), [idViagens, stopId, rawStopId, stopName], (dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeTomorrow), remainingLimit + 30) as typeof yesterdayLateQuery;

        const morningRows = morningQuery.filter((dep: any) => isServiceActive(dep.trip_feed || dep.feed_id, dep.service_id, activeTomorrow) && !eChegadaAoPosteSeguinteDoMesmoSitio(dep.trip_id, idViagens, dep.stop_sequence, dep.departure_secs));
        // tudo na mesma linha do tempo (as de amanhã contam a partir da meia-noite)
        combinedRows = combinedRows.concat(morningRows)
          .sort((a, b) => (a.departure_secs + (a.is_tomorrow === 1 ? 86400 : 0)) - (b.departure_secs + (b.is_tomorrow === 1 ? 86400 : 0)));
      }

      // Deduplicate:
      // 1. By trip_id
      // 2. If two trips of the same line have identical departure time and destination at this stop, show one.
      // Uma viagem pode passar duas vezes na mesma paragem (linhas circulares e em laço: Faro 3, Leiria 7, Tavira
      // Circular). Antes ficava só a 1.ª passagem e a da volta desaparecia (conferência das horas, 15/12/2026).
      // Passagens da mesma viagem a menos de 5 min uma da outra (autocarro parado na paragem) contam como uma.
      const passagensDaViagem = new Map<string, number[]>();
      const seenTimeAndDest = new Set<string>();

      for (const r of combinedRows) {
        if (departures.length >= limit) break;
        const absSecs = r.departure_secs + (r.is_tomorrow === 1 ? 86400 : 0);
        const vistas = passagensDaViagem.get(r.trip_id);
        if (vistas?.some((s) => Math.abs(s - absSecs) < 300)) continue;
        if (daApi.length && jaDaApi(String(r.route_short_name || ''), r.departure_secs)) continue;

        const norm = normalizeCpRoute(r);
        const dest = r.trip_headsign || norm.name || r.route_long_name || 'Destino';
        const timeDestKey = `${r.departure_secs}:${dest.toLowerCase().trim()}:${String(r.route_short_name || '').trim()}`; // com a linha: duas linhas à mesma hora para o mesmo sítio são duas partidas
        if (seenTimeAndDest.has(timeDestKey)) continue;
        seenTimeAndDest.add(timeDestKey);

        const diffSecs = r.is_tomorrow === 1
          ? (24 * 3600 - currentSecs) + r.departure_secs
          : r.departure_secs - currentSecs;

        // Partidas só com horário: esconder quando a hora passa (diffSecs < 0)
        if (diffSecs < 0) continue;

        let diffMinutes = Math.round(diffSecs / 60);
        let displayText = `daqui a ${diffMinutes} min`;

        if (diffSecs <= 60) {
          diffMinutes = 0;
          displayText = 'a chegar';
        } else if (r.is_tomorrow === 1) {
          const depHour = Math.floor(r.departure_secs / 3600) % 24;
          const depMin = Math.floor((r.departure_secs % 3600) / 60);
          const tStr = `${String(depHour).padStart(2, '0')}:${String(depMin).padStart(2, '0')}`;
          displayText = `amanhã às ${tStr}`;
        }

        const depHour = Math.floor(r.departure_secs / 3600) % 24;
        const depMin = Math.floor((r.departure_secs % 3600) / 60);
        const timeStr = `${String(depHour).padStart(2, '0')}:${String(depMin).padStart(2, '0')}`;
        const color = corDaLinha({ feedId: r.feed_id, operatorName: r.operator_name, routeColor: r.route_color, lineCode: r.route_short_name, lineName: r.route_long_name });
        const avisoHorario = feedsAviso.has(r.feed_id) ? 'horário possivelmente desatualizado' : undefined;

        const partida: any = {
          line_id: r.route_id,
          line_code: norm.code || r.route_short_name || r.route_id,
          line_name: norm.name || r.route_long_name || '',
          color,
          mode: modeFromRouteType(r.route_type, r.feed_mode, r.route_short_name, r.feed_id),
          operator: r.operator_name,
          destination: dest,
          scheduled_time: timeStr,
          actual_time: timeStr,
          state: 'Programado',
          countdown_minutes: Math.max(0, diffMinutes),
          delay_minutes: 0,
          displayText,
          ...(avisoHorario ? { aviso_horario: avisoHorario } : {}),
        };
        origemDaPartida.set(partida, {
          feed: r.feed_id, trip: r.trip_id, paragemId: stopId, linha: r.route_short_name || undefined,
          partidaMs: Date.now() - currentSecs * 1000 + (r.departure_secs + (r.is_tomorrow === 1 ? 86400 : 0)) * 1000,
        });
        departures.push(partida);
        // só conta a passagem mostrada (uma que já passou não esconde a seguinte da mesma viagem)
        if (vistas) vistas.push(absSecs); else passagensDaViagem.set(r.trip_id, [absSecs]);
      }
    }

    // Carris Metropolitana: as da API e as do horário juntas, pela ordem da hora
    if (stopId.startsWith('cm:')) departures.sort((a: any, b: any) => (a.countdown_minutes ?? 0) - (b.countdown_minutes ?? 0));

    const finalResult = {
      stop_id: stopId,
      stop_name: stopName,
      departures: await aplicarTempoRealStcpNaParagem(stopId, departures, limit),
    };

    stopDeparturesCache.set(cacheKey, {
      data: finalResult as any,
      expiresAt: Date.now() + 30000,
    });
    podarMapa(stopDeparturesCache, 2000);

    return finalResult;
  }
}
