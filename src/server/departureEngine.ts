import { DateTime } from 'luxon';
import { horarioPreenchido } from './avisoHorario';
import { 
  queryDeparturesForStop, 
  queryNextByLineForStop,
  queryLastByLineForStop,
  getActiveServiceIds, 
  getMaxStopSequence,
  aindaHaEntradaDepois,
  getFrequenciesForTrip,
  RawDepartureRow,
  getAllFeeds,
  getDatabase,
  getFeedCalendarBounds,
  registerCacheClearCallback
} from './db/gtfsDatabase';
import { StopsEngine, UnifiedStop } from './stopsEngine';
import { RealtimeEngine, LiveDeparture } from './realtimeEngine';
import { getUnirStopDepartures } from './unirQiHorasService';
import { idsUnirParaPartidas, pedeTempoReal } from './paragensGrupo';
import { getFeedTimezone } from './dadosProntos';
import { podarMapa } from './cacheLimitada';
import { minutosAte } from '../utils/minutos';
import { corDaLinha, COR_MARCA_OPERADOR } from '../data/coresOperadores';
import { eChegadaAoPosteSeguinteDoMesmoSitio, mesmoSitio } from './chegadaTerminal';
import { letreiroEEstaParagem } from './cmChegadas';
import { horarioDaParagem, idLinhaDaApp, idParagemDaApp } from './horarioFeed';
import { viagensTml } from './tempoRealPlaneador';
import { chaveDaViagemTml, FEEDS_OUTROS_TML } from './previsaoTml';

/** Sem destino no horário do operador (Próximo em Faro, Carris 51E): o nome da última paragem da viagem, em vez de «Destino terminal» */
const destinoPorViagem = new Map<string, string>();
const SIGLAS = new Set(['um', 'en', 'ic', 'ip', 'ipo', 'isep', 'feup', 'uls', 'ese', 'isel', 'ist', 'ua', 'uc', 'utad', 'iscte', 'cuf', 'ctt', 'psp', 'gnr', 'eb', 'es', 'etar', 'ikea', 'ue', 'aip', 'ute', 'zi']);
const ABREVIATURAS = new Set(['dr', 'drs', 'brr', 'br', 'lg', 'lgo', 'tv', 'trv', 'pq', 'pc', 'pç', 'qt', 'qta', 'st', 'sr', 'sra', 'srª', 'mt', 'pt', 'cc', 'ns']);
const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'na', 'no', 'via', 'por']);
/** Destino como as pessoas o escrevem: sem o «*» das notas do operador (SMTUC) e sem estar tudo em maiúsculas (STCP) */
export function limparDestino(txt: string): string {
  let d = String(txt || '').replace(/\s*\*+\s*$/, '').replace(/\s+/g, ' ').trim();
  const letras = d.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letras.length > 3 && letras === letras.toUpperCase()) {
    d = d.toLowerCase().split(' ').map((p, i) => {
      if (i > 0 && MINUSCULAS.has(p)) return p;
      if (/^(s|sto|sta|av|r|pr|st)\.$/.test(p)) return p.charAt(0).toUpperCase() + p.slice(1);
      if (/^[ivx]+$/.test(p) && p.length <= 4) return p.toUpperCase();
      // siglas ficam em maiúsculas: sem vogais (CP, CF), com algarismos (EB23) ou conhecidas (UM, IPO…)
      const nu = p.replace(/[^a-zà-ÿ0-9]/g, '');
      if (nu && !/[ºª]/.test(p) && !ABREVIATURAS.has(nu) && (!/[aeiouà-ÿ]/.test(nu) || /\d/.test(nu) || SIGLAS.has(nu))) return p.toUpperCase();
      return p.replace(/(^|[-(/'])([a-zà-ÿ])/g, (_m, a, b) => a + b.toUpperCase())
        .replace(/-(A|O|As|Os|E|De|Da|Do|Das|Dos)-/g, (m) => m.toLowerCase());
    }).join(' ');
  }
  return d;
}
function destinoDaViagem(tripId: string, headsign?: string | null, nomeParagem?: string | null, stopSequence?: number | null): string {
  const bruto = headsign && String(headsign).trim() ? (limparDestino(String(headsign)) || String(headsign)) : '';
  const naOrigem = stopSequence == null || Number(stopSequence) <= 2;
  const circularNaPartida = (dest: string) => Boolean(dest && nomeParagem && naOrigem && (mesmoSitio(dest, nomeParagem) || letreiroEEstaParagem(dest, nomeParagem)));
  const destinoCircular = () => {
    const meio = paragemDoMeio(tripId);
    if (meio && nomeParagem && !mesmoSitio(meio, nomeParagem)) return limparDestino(meio) || meio;
    return 'Circular';
  };
  if (circularNaPartida(bruto)) return destinoCircular();
  if (bruto) return bruto;
  const c = destinoPorViagem.get(tripId);
  let nome = c;
  if (nome === undefined) {
    try {
      nome = String((getDatabase().prepare(`SELECT s.stop_name AS n FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
        WHERE st.trip_id = ? ORDER BY st.stop_sequence DESC LIMIT 1`).get(tripId) as { n?: string } | undefined)?.n || '').trim();
    } catch { nome = ''; }
    destinoPorViagem.set(tripId, nome);
    podarMapa(destinoPorViagem, 5000);
  }
  const dest = limparDestino(nome || '') || nome || 'Destino terminal';
  if (circularNaPartida(dest)) return destinoCircular();
  return dest;
}

const meioPorViagem = new Map<string, string>();
registerCacheClearCallback(() => meioPorViagem.clear());

/** Paragem a meio da viagem (circulares: o letreiro é o próprio terminal). */
function paragemDoMeio(tripId: string): string {
  const visto = meioPorViagem.get(tripId);
  if (visto !== undefined) return visto;
  let nome = '';
  try {
    const rows = getDatabase().prepare(`SELECT s.stop_name AS n FROM stop_times st JOIN stops s ON s.stop_id = CASE WHEN st.stop_id LIKE 'cmh:%' THEN 'cm:' || substr(st.stop_id, 5) ELSE st.stop_id END
      WHERE st.trip_id = ? ORDER BY st.stop_sequence`).all(tripId) as Array<{ n?: string }>;
    if (rows.length >= 3) nome = String(rows[Math.floor(rows.length / 2)]?.n || '').trim();
  } catch { nome = ''; }
  meioPorViagem.set(tripId, nome);
  podarMapa(meioPorViagem, 5000);
  return nome;
}

/**
 * Na paragem aberta queremos ver TODAS as linhas que lá passam: a primeira partida de cada linha
 * (e destino) mais as partidas seguintes, por ordem de hora, até `seguintes`.
 */
function comProximaDeCadaLinha<T>(ordenadas: T[], seguintes: number, chave: (t: T) => string, tetoLinhas = 60): T[] {
  const vistas = new Set<string>();
  const escolhidas = new Set<T>();
  for (const t of ordenadas) {
    const k = chave(t);
    if (!vistas.has(k) && vistas.size < tetoLinhas) { vistas.add(k); escolhidas.add(t); }
  }
  let extra = 0;
  for (const t of ordenadas) {
    if (escolhidas.has(t)) continue;
    if (extra >= seguintes) break;
    escolhidas.add(t);
    extra += 1;
  }
  return ordenadas.filter((t) => escolhidas.has(t));
}

export interface DepartureResult {
  stop: {
    id: string;
    name: string;
    lat: number;
    lon: number;
    operators: string[];
    modes: string[];
    member_stop_ids: string[];
  };
  now_lisbon: string;
  departures: LiveDeparture[];
  status_notice?: string;
  has_realtime: boolean;
  /** As fontes em direto falharam e não havia dados bons guardados */
  tempo_real_indisponivel?: boolean;
  /** Autocarros que já passaram antes da hora («linha|HH:MM|paragem»): a app não os volta a juntar pelo horário da AMP */
  ja_passaram?: string[];
  first_departure_today?: string;
  last_departure_today?: string;
}

const LISBON_ZONE = 'Europe/Lisbon';
/** Operadores com direto por viagem: até quanto tempo depois da hora marcada se procura um transporte que ainda vem atrasado */
const ATRASADOS_ATE_S: Record<string, number> = { unirh: 45 * 60, tub_braga: 45 * 60, carris: 45 * 60, horarios_funchal: 45 * 60, cp: 90 * 60, 'mdb-1272': 45 * 60, siga_rodoeste: 45 * 60, cam_madeira: 45 * 60, flaviamobil: 45 * 60 };

export function isFeedExcluded(feed?: any): boolean {
  if (!feed) return false;
  const status = (feed.status || '').toLowerCase();
  if (['importing', 'downloading', 'parsing'].includes(status)) {
    return true;
  }
  const hasImportedData = (feed.lines_count > 0 || feed.trips_count > 0 || Boolean(feed.last_ok));
  if (!hasImportedData && ['error', 'unavailable', 'needs_key', 'needs_auth', 'falhou'].includes(status)) {
    return true;
  }
  return false;
}

export function isFeedOutdated(feed?: any, todayDateStr?: string): boolean {
  if (!feed) return false;
  const todayClean = (todayDateStr || DateTime.now().setZone('Europe/Lisbon').toFormat('yyyyMMdd')).replace(/\D/g, '').slice(0, 8);
  if (feed.valid_until) {
    const validClean = feed.valid_until.replace(/\D/g, '').slice(0, 8);
    if (validClean && validClean < todayClean) return true;
  }
  if (horarioPreenchido(feed.last_error, todayClean)) return true;
  if (feed.id) {
    const bounds = getFeedCalendarBounds();
    const bound = bounds.get(feed.id);
    if (bound?.lastDay) {
      const boundClean = bound.lastDay.replace(/\D/g, '').slice(0, 8);
      if (boundClean && boundClean < todayClean) return true;
    }
  }
  return false;
}

function formatDisplayMinutes(diffSecs: number): string {
  const mins = minutosAte(diffSecs, true);
  if (mins === 0) return 'a chegar';
  if (mins === 1) return 'chega em 1 min';
  return `chega em ${mins} min`;
}

function formatProgrammedText(timeStr: string, diffSecs: number, dayLabel?: string): string {
  const mins = Math.max(0, Math.round(diffSecs / 60));
  const dayPrefix = dayLabel && dayLabel !== 'hoje' ? `${dayLabel} ` : '';
  if (mins < 60) {
    return `${timeStr} · Programado · daqui a ~${mins} min`;
  }
  return `${dayPrefix}${timeStr} · Programado`;
}

function secondsToTimeString(totalSecs: number): string {
  const normalized = totalSecs % 86400;
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

export function comPrazo<T>(p: Promise<T>, ms: number, alternativa: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let resolvido = false;
    const timer = setTimeout(() => {
      if (!resolvido) {
        resolvido = true;
        resolve(alternativa);
      }
    }, ms);

    p.then(
      (res) => {
        if (!resolvido) {
          resolvido = true;
          clearTimeout(timer);
          resolve(res);
        }
      },
      () => {
        if (!resolvido) {
          resolvido = true;
          clearTimeout(timer);
          resolve(alternativa);
        }
      }
    );
  });
}

interface NextDeparturesCacheEntry {
  data: DepartureResult;
  expiresAt: number;
}
const nextDeparturesCache = new Map<string, NextDeparturesCacheEntry>();

export function clearNextDeparturesCache(): void {
  nextDeparturesCache.clear();
}
// Base nova: as partidas guardadas vêm da base antiga
registerCacheClearCallback(clearNextDeparturesCache);

/**
 * Duas linhas de metro com a mesma hora, na mesma paragem e no mesmo sentido: na via só cabe um de cada vez, o outro passa minutos
 * depois, a uma hora que o horário não diz. Marca-se a partida para a app avisar. (No Metro do Porto as A e F à mesma hora são o
 * mesmo metro e já vêm como uma só: viagensGemeas.ts.) Só metro e elétrico (route_type 0 e 1) sem tempo real, linhas diferentes do
 * mesmo operador e a mesma via: o mesmo sentido (direction_id) e a mesma paragem a seguir. Sem a paragem seguinte, a D em Trindade
 * (outro cais, por baixo) avisava que só passava ela ou a A.
 */
export function marcarMesmaHora(deps: LiveDeparture[], sentidoDe?: (tripIds: string[]) => Map<string, number | string>): void {
  const grupos = new Map<string, LiveDeparture[]>();
  for (const d of deps) {
    if (d.is_realtime || (d.route_type !== 0 && d.route_type !== 1)) continue;
    const k = `${d.feed_id}|${d.stop_id}|${Math.floor(d.dep_epoch_secs / 60)}`;
    const l = grupos.get(k);
    if (l) l.push(d); else grupos.set(k, [d]);
  }
  const suspeitos = [...grupos.values()].filter((l) => new Set(l.map((d) => d.route_id)).size > 1);
  if (!suspeitos.length) return;
  let sentido: Map<string, number | string>;
  try {
    const ids = [...new Set(suspeitos.flat().map((d) => d.trip_id))];
    sentido = sentidoDe ? sentidoDe(ids) : viaDasViagens(suspeitos.flat());
  } catch {
    return;
  }
  for (const l of suspeitos) {
    for (const d of l) {
      const sd = sentido.get(d.trip_id);
      if (sd === undefined) continue;
      const outra = l.find((x) => x !== d && x.route_id !== d.route_id && sentido.get(x.trip_id) === sd);
      if (outra) d.mesma_hora_que = outra.route_short_name || outra.route_id;
    }
  }
}

/** Por onde segue cada viagem a partir desta paragem: sentido e paragem seguinte */
function viaDasViagens(deps: LiveDeparture[]): Map<string, string> {
  const m = new Map<string, string>();
  const q = getDatabase().prepare(`SELECT COALESCE(t.direction_id, 0) AS d, (SELECT y.stop_id FROM stop_times y WHERE y.trip_id = x.trip_id AND y.stop_sequence > x.stop_sequence
    ORDER BY y.stop_sequence LIMIT 1) AS seguinte FROM stop_times x JOIN trips t ON t.trip_id = x.trip_id WHERE x.trip_id = ? AND x.stop_id = ? LIMIT 1`);
  for (const d of deps) {
    const r = q.get(d.trip_id, d.stop_id) as { d: number; seguinte: string | null } | undefined;
    if (r?.seguinte) m.set(d.trip_id, `${r.d}|${r.seguinte}`);
  }
  return m;
}

export class DepartureEngine {
  /**
   * Main nextDepartures engine:
   * Evaluates Europe/Lisbon, yesterday/today/+7 days, GTFS calendar + calendar_dates,
   * trips past 24:00, frequencies.txt, skip last stop / pickup_type=1,
   * and merges with RealtimeEngine.
   */
  /**
   * A última partida de cada linha e destino numa paragem, no dia de serviço pedido (hoje por omissão). Só horário
   * oficial. As viagens com frequência («a cada X min») contam pela última passagem.
   */
  public static async ultimasPorLinha(stopId: string, dia?: DateTime): Promise<{
    stop_id: string; stop_name: string; data: string;
    partidas: Array<{ trip_id: string; route_id: string; route_short_name: string; route_long_name: string; route_color: string; headsign: string;
      operator_name: string; feed_id: string; stop_id: string; scheduled_time: string; scheduled_seconds: number; dep_epoch_secs: number; depois_da_meia_noite: boolean }>;
  }> {
    const stop = await StopsEngine.getUnifiedStopById(stopId);
    const diaLx = (dia || DateTime.now().setZone(LISBON_ZONE)).setZone(LISBON_ZONE).startOf('day');
    if (!stop) return { stop_id: stopId, stop_name: '', data: diaLx.toISODate() || '', partidas: [] };
    const feedsMap = new Map<string, any>(getAllFeeds().map((f: any) => [f.id, f]));
    const porLinha = new Map<string, any>();
    for (const memberStopId of stop.member_stop_ids) {
      const horario = horarioDaParagem(memberStopId);
      const feedId = horario.feedId;
      const feed = feedsMap.get(horario.feedApp) || feedsMap.get(feedId);
      if (isFeedExcluded(feed)) continue;
      const zona = getFeedTimezone(feedId);
      const diaFeed = DateTime.fromObject({ year: diaLx.year, month: diaLx.month, day: diaLx.day, hour: 12 }, { zone: zona });
      const inicioDia = Math.floor(diaFeed.minus({ hours: 12 }).toSeconds());
      const ativos = getActiveServiceIds(feedId, diaFeed.toFormat('yyyyLLdd'), diaFeed.toFormat('cccc').toLowerCase());
      if (ativos.size === 0) continue;
      for (const row of queryLastByLineForStop(feedId, horario.stopId, Array.from(ativos))) {
        if (eChegadaAoPosteSeguinteDoMesmoSitio(row.trip_id, row.stop_id, row.stop_sequence, row.departure_secs)) continue;
        let secs = row.departure_secs;
        const freqs = getFrequenciesForTrip(feedId, row.trip_id);
        if (freqs.length > 0) {
          const db = getDatabase();
          const primeira = (db.prepare('SELECT MIN(departure_secs) as min_dep FROM stop_times WHERE trip_id = ?').get(row.trip_id) as { min_dep: number } | undefined)?.min_dep ?? row.departure_secs;
          const viagem = Math.max(0, row.departure_secs - primeira);
          for (const f of freqs) {
            if (f.end_time_secs <= f.start_time_secs || f.headway_secs <= 0) continue;
            const ultimaSaida = f.start_time_secs + Math.floor((f.end_time_secs - 1 - f.start_time_secs) / f.headway_secs) * f.headway_secs;
            secs = Math.max(secs, ultimaSaida + viagem);
          }
        }
        // pelo nome da linha e destino: a CP tem uma linha por cada par de estações (178 para 14 nomes) e o sentido sempre 0
        const chave = `${row.feed_id}|${row.route_short_name || row.route_id}|${String(row.trip_headsign || '').toLowerCase()}`;
        const atual = porLinha.get(chave);
        if (atual && atual.scheduled_seconds >= secs) continue;
        porLinha.set(chave, {
          trip_id: row.trip_id,
          route_id: row.route_id,
          route_short_name: row.route_short_name || row.route_id,
          route_long_name: row.route_long_name || '',
          route_color: corDaLinha({ feedId: row.feed_id, routeColor: row.route_color, lineCode: row.route_short_name, lineName: row.route_long_name }),
          headsign: destinoDaViagem(row.trip_id, row.trip_headsign, stop.name, row.stop_sequence),
          operator_name: feed?.operator_name || feedId.toUpperCase(),
          feed_id: row.feed_id,
          stop_id: row.stop_id,
          scheduled_time: secondsToTimeString(secs % 86400),
          scheduled_seconds: secs,
          dep_epoch_secs: inicioDia + secs,
          depois_da_meia_noite: secs >= 86400,
        });
      }
    }
    // as que ainda vão partir primeiro (por hora); as que já partiram hoje no fim
    const agoraS = Date.now() / 1000;
    const partidas = [...porLinha.values()].sort((a, b) => Number(a.dep_epoch_secs < agoraS) - Number(b.dep_epoch_secs < agoraS) || a.dep_epoch_secs - b.dep_epoch_secs);
    return { stop_id: stop.id, stop_name: stop.name, data: diaLx.toISODate() || '', partidas };
  }

  public static async nextDepartures(
    stopParam: UnifiedStop | string,
    nowInput: Date | string = new Date(),
    maxResults = 15,
    /** `prazoDireto`: quanto se espera pelos dados em direto; passado isso vai o horário e o direto entra na atualização seguinte */
    opcoes: { umaPorLinha?: boolean; prazoDireto?: number } = {}
  ): Promise<DepartureResult> {
    const umaPorLinha = Boolean(opcoes.umaPorLinha);
    const prazoDireto = opcoes.prazoDireto ?? 8000;
    const stopIdKey = typeof stopParam === 'string' ? stopParam : stopParam?.id;
    // Hora escolhida (não «agora»): a memória leva a hora (antes «às 22:00» e «agora» partilhavam a mesma entrada) e, longe
    // de agora, não se juntam dados em direto (o tempo real é das viagens de hoje, à hora de agora)
    const pedidaMs = (typeof nowInput === 'string' ? DateTime.fromISO(nowInput) : DateTime.fromJSDate(nowInput)).toMillis();
    const horaEscolhida = Number.isFinite(pedidaMs) && Math.abs(pedidaMs - Date.now()) > 120_000;
    const longeDeAgora = horaEscolhida && Math.abs(pedidaMs - Date.now()) > 30 * 60_000;
    const cacheKey = `${stopIdKey}_${maxResults}${umaPorLinha ? '_linhas' : ''}${horaEscolhida ? `_${Math.floor(pedidaMs / 60_000)}` : ''}`;
    if (stopIdKey) {
      const cached = nextDeparturesCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
      }
    }
    // 2. Resolve unified stop
    let stop: UnifiedStop | null = null;
    if (typeof stopParam === 'string') {
      stop = await StopsEngine.getUnifiedStopById(stopParam);
    } else {
      stop = stopParam;
    }

    // Hora local da paragem: Açores = Atlantic/Azores; o resto, Lisboa (Madeira incluída)
    const zonaParagem = stop && stop.lon < -20 && stop.lat > 36.5 && stop.lat < 40 ? 'Atlantic/Azores' : LISBON_ZONE;
    const lisbonNow = (typeof nowInput === 'string' ? DateTime.fromISO(nowInput) : DateTime.fromJSDate(nowInput))
      .setZone(zonaParagem);

    const nowEpochSecs = Math.floor(lisbonNow.toSeconds());

    if (!stop) {
      return {
        stop: {
          id: typeof stopParam === 'string' ? stopParam : 'unknown',
          name: 'Paragem não encontrada',
          lat: 0,
          lon: 0,
          operators: [],
          modes: [],
          member_stop_ids: [],
        },
        now_lisbon: lisbonNow.toISO() || '',
        departures: [],
        status_notice: 'Sem partidas · Paragem não encontrada no catálogo nacional.',
        has_realtime: false,
        tempo_real_indisponivel: false,
      };
    }

    const feeds = getAllFeeds();
    const feedsMap = new Map<string, any>();
    feeds.forEach((f) => feedsMap.set(f.id, f));

    // 3. Test service dates: YESTERDAY (-1), TODAY (0), and up to 7 days ahead (1..7)
    const testDayOffsets = [-1, 0, 1, 2, 3, 4, 5, 6, 7];

    const collectedCandidates: {
      raw: RawDepartureRow;
      serviceDay: DateTime;
      serviceDayStartSecs: number;
      depEpochSecs: number;
      scheduledSecs: number;
      frequencyLabel?: string;
      dayLabel: string;
      avisoHorario?: string;
    }[] = [];

    const atrasadas: typeof collectedCandidates = [];

    // Map to keep track of first/last departures of the day
    let firstDepToday: string | undefined;
    let lastDepToday: string | undefined;

    // Evaluate member stops and day offsets in each feed's agency_timezone
    for (const memberStopId of stop.member_stop_ids) {
      const horario = horarioDaParagem(memberStopId);
      const feedId = horario.feedId;
      const stopHorario = horario.stopId;
      const feed = feedsMap.get(horario.feedApp) || feedsMap.get(feedId);

      // 1. Exclui apenas feeds que nunca importaram com sucesso ou estão a meio de importação
      if (isFeedExcluded(feed)) continue;

      // 2. agency_timezone do feed, nunca UTC
      const feedZone = getFeedTimezone(feedId);
      const feedNow = (typeof nowInput === 'string' ? DateTime.fromISO(nowInput) : DateTime.fromJSDate(nowInput)).setZone(feedZone);
      const feedNowEpochSecs = Math.floor(feedNow.toSeconds());

      // 3. valid_until no passado gera aviso sem excluir
      const isOutdated = isFeedOutdated(feed, feedNow.toFormat('yyyyMMdd'));
      const avisoHorario = isOutdated ? 'horário possivelmente desatualizado' : undefined;

      for (const d of testDayOffsets) {
        const serviceDay = feedNow.plus({ days: d });
        const dateStr = serviceDay.toFormat('yyyyLLdd');
        const dayOfWeekName = serviceDay.toFormat('cccc').toLowerCase();

        const noon = DateTime.fromObject(
          { year: serviceDay.year, month: serviceDay.month, day: serviceDay.day, hour: 12, minute: 0, second: 0 },
          { zone: feedZone }
        );
        const serviceDayStart = noon.minus({ hours: 12 });
        const serviceDayStartSecs = Math.floor(serviceDayStart.toSeconds());

        let dayLabel = 'hoje';
        if (d === -1) dayLabel = 'hoje'; // Viagens após 24:00 do dia anterior partem hoje de madrugada
        else if (d === 1) dayLabel = 'amanhã';
        else if (d > 1) dayLabel = serviceDay.setLocale('pt-PT').toFormat('cccc');

        // Janela de tempo no SQL. Antes só via 3 h à frente hoje e 00:00–04:00 nos dias
        // seguintes: de madrugada (ou à noite, depois do último autocarro) as paragens só com
        // carreiras de dia ficavam "Sem partidas" apesar de haver às 6h. Agora vê o dia
        // inteiro de serviço (até 48h, para viagens depois da meia-noite); o LIMIT da consulta
        // e a paragem antecipada abaixo mantêm isto rápido.
        const currentSecsOfDay = feedNow.hour * 3600 + feedNow.minute * 60 + feedNow.second;
        const minSecs = d === -1 ? Math.max(86400, (currentSecsOfDay + 86400) - 120) : (d === 0 ? Math.max(0, currentSecsOfDay - 120) : 0);
        const maxSecs = 172800;

        // Já há partidas suficientes antes do início deste dia: os dias seguintes não mudam nada
        if (!umaPorLinha && d >= 1 && collectedCandidates.length >= maxResults) {
          const epocas = collectedCandidates.map((c) => c.depEpochSecs).sort((a, b) => a - b);
          if (epocas[maxResults - 1] <= serviceDayStartSecs) break;
        }

        const activeServiceIds = getActiveServiceIds(feedId, dateStr, dayOfWeekName);
        if (activeServiceIds.size === 0) continue;

        const idsServico = Array.from(activeServiceIds);
        const rawRows = queryDeparturesForStop(feedId, stopHorario, idsServico, minSecs, maxSecs);
        // Para a paragem aberta: junta a primeira partida de cada linha (as menos frequentes não
        // cabem nas 60 primeiras partidas das paragens movimentadas)
        if (umaPorLinha) rawRows.push(...queryNextByLineForStop(feedId, stopHorario, idsServico, minSecs, maxSecs));

        // Já deviam ter passado pelo horário, mas podem vir atrasados: entram à parte e só ficam se o operador os der a caminho
        const jaPassaram = !longeDeAgora && ATRASADOS_ATE_S[feedId] && d <= 0
          ? queryDeparturesForStop(feedId, stopHorario, idsServico, Math.max(0, minSecs + 120 - ATRASADOS_ATE_S[feedId]), minSecs + 119) : [];
        const naTml = feedId === 'unirh' || FEEDS_OUTROS_TML.has(feedId);
        const doFicheiro = naTml && jaPassaram.length ? (await viagensTml(feedId, 1500))?.viagens : undefined;
        for (const row of jaPassaram) {
          if (naTml && !doFicheiro?.has(chaveDaViagemTml(feedId, row.trip_id))) continue;
          if (row.pickup_type === 1 || row.stop_sequence >= getMaxStopSequence(feedId, row.trip_id)) continue;
          if (getFrequenciesForTrip(feedId, row.trip_id).length || eChegadaAoPosteSeguinteDoMesmoSitio(row.trip_id, row.stop_id, row.stop_sequence, row.departure_secs)) continue;
          const depEpochSecs = serviceDayStartSecs + row.departure_secs;
          if (depEpochSecs < nowEpochSecs) atrasadas.push({ raw: row, serviceDay, serviceDayStartSecs, depEpochSecs, scheduledSecs: row.departure_secs, dayLabel, avisoHorario });
        }

        for (const row of rawRows) {
          // pickup_type 1 = não se entra. Na CM só se mantém a meio, quando ainda há embarque mais à frente
          // (Cais do Sodré Metro 060451 é o fim: sequência 53, pickup 1, e a 54 já não deixa entrar).
          if (row.pickup_type === 1 && (row.feed_id !== 'cmh' || !aindaHaEntradaDepois(row.trip_id, row.stop_sequence))) continue;

          const maxSeq = getMaxStopSequence(feedId, row.trip_id);
          if (row.stop_sequence >= maxSeq && maxSeq > 1) {
            continue;
          }
          if (row.stop_sequence > 1 && !aindaHaEntradaDepois(row.trip_id, row.stop_sequence) && row.pickup_type === 1) {
            continue;
          }
          if (eChegadaAoPosteSeguinteDoMesmoSitio(row.trip_id, row.stop_id, row.stop_sequence, row.departure_secs)) {
            continue;
          }

          const freqs = getFrequenciesForTrip(feedId, row.trip_id);
          if (freqs.length > 0) {
            const db = getDatabase();
            const firstStopRow = db.prepare('SELECT MIN(departure_secs) as min_dep FROM stop_times WHERE trip_id = ?').get(row.trip_id) as { min_dep: number } | undefined;
            const firstStopDepSecs = firstStopRow?.min_dep ?? row.departure_secs;
            const travelTimeToStop = Math.max(0, row.departure_secs - firstStopDepSecs);

            for (const f of freqs) {
              const exactTimes = f.exact_times === 1;
              const freqLabel = !exactTimes ? `a cada ${Math.round(f.headway_secs / 60)} min` : undefined;

              for (let tSecs = f.start_time_secs; tSecs < f.end_time_secs; tSecs += f.headway_secs) {
                const depSecs = tSecs + travelTimeToStop;
                const depEpoch = serviceDayStartSecs + depSecs;

                if (d === 0 || (d === -1 && depSecs >= 86400)) {
                  const timeFormatted = secondsToTimeString(depSecs);
                  if (!firstDepToday) firstDepToday = timeFormatted;
                  lastDepToday = timeFormatted;
                }

                // CM: um autocarro atrasado continua na paragem depois da hora marcada, até o tempo real o dar como passado
                const gracaAtraso = (feedId === 'cmh' || feedId === 'carris_metropolitana' || feedId === 'cm') ? 25 * 60 : 0;
                if (depEpoch >= feedNowEpochSecs - gracaAtraso) {
                  collectedCandidates.push({
                    raw: row,
                    serviceDay,
                    serviceDayStartSecs,
                    depEpochSecs: depEpoch,
                    scheduledSecs: depSecs,
                    frequencyLabel: freqLabel,
                    dayLabel,
                    avisoHorario,
                  });
                }
              }
            }
          } else {
            const depEpoch = serviceDayStartSecs + row.departure_secs;

            if (d === 0 || (d === -1 && row.departure_secs >= 86400)) {
              const timeFormatted = secondsToTimeString(row.departure_secs);
              if (!firstDepToday) firstDepToday = timeFormatted;
              lastDepToday = timeFormatted;
            }

            const gracaAtraso = (feedId === 'cmh' || feedId === 'carris_metropolitana' || feedId === 'cm') ? 25 * 60 : 0;
            if (depEpoch >= feedNowEpochSecs - gracaAtraso) {
              collectedCandidates.push({
                raw: row,
                serviceDay,
                serviceDayStartSecs,
                depEpochSecs: depEpoch,
                scheduledSecs: row.departure_secs,
                dayLabel,
                avisoHorario,
              });
            }
          }
        }
      }
    }

    // Direct Carris Metropolitana integration if stop is CM or has CM member stops
    const cmMemberStops = stop.member_stop_ids.filter((id) => id.startsWith('cm:') || stop!.feed_ids.includes('carris_metropolitana'));
    let cmDirectDepartures: LiveDeparture[] = [];
    if (cmMemberStops.length > 0 && !longeDeAgora) {
      const nomeParagem = stop.name;
      const listas = await Promise.all(cmMemberStops.map((cmId) =>
        comPrazo(RealtimeEngine.getCarrisMetropolitanaDirectDepartures(cmId, nowEpochSecs, nomeParagem), prazoDireto, [])));
      for (const directList of listas) cmDirectDepartures.push(...directList);
    }

    // Direct UNIR integration: only `unir:*` member ids, never an STCP primary id on a merged pole
    const uniqueUnirCodes = idsUnirParaPartidas(stop);
    let unirDirectDepartures: LiveDeparture[] = [];
    if (uniqueUnirCodes.length > 0 && !longeDeAgora) {
      const listasUnir = await Promise.all(uniqueUnirCodes.map(async (unirCode) => ({
        unirCode,
        directList: await comPrazo(getUnirStopDepartures(unirCode), Math.min(5000, prazoDireto), []),
      })));
      for (const { unirCode, directList } of listasUnir) {
        unirDirectDepartures.push(
          ...directList.map((d: any) => {
            const depEpochSecs = nowEpochSecs + (d.countdown_minutes * 60);
            return {
              trip_id: d.trip_id,
              route_id: d.route_id,
              route_short_name: d.route_short_name || 'UNIR',
              route_long_name: d.route_long_name || '',
              route_type: 3,
              route_color: COR_MARCA_OPERADOR.unir,
              headsign: d.trip_headsign ? limparDestino(d.trip_headsign) || d.trip_headsign : 'Destino',
              operator_name: 'UNIR (Área Metropolitana do Porto)',
              feed_id: 'unir',
              stop_id: `unir:${unirCode}`,
              stop_sequence: 1,
              scheduled_time: d.departure_time,
              scheduled_time_iso: DateTime.fromSeconds(depEpochSecs, { zone: LISBON_ZONE }).toISO() || '',
              scheduled_seconds: d.departure_secs || 0,
              dep_epoch_secs: depEpochSecs,
              state: 'PROGRAMADO' as const,
              state_reason: 'Horário Oficial AMP QiHoras',
              is_realtime: false,
              display_text: d.display_text,
            };
          })
        );
      }
    }

    // Deduplicate by trip_id and serviceDay so the same trip isn't added multiple times from cais and parent station
    const uniqueCandidates: typeof collectedCandidates = [];
    const seenTripDays = new Set<string>();
    for (const c of collectedCandidates) {
      const tripKey = `${c.raw.trip_id}::${c.serviceDay}::${c.scheduledSecs}`;
      if (!seenTripDays.has(tripKey)) {
        seenTripDays.add(tripKey);
        uniqueCandidates.push(c);
      }
    }

    // Sort all collected departures chronologically by depEpochSecs
    uniqueCandidates.sort((a, b) => a.depEpochSecs - b.depEpochSecs);

    // Take top candidates (na paragem aberta: a próxima de cada linha + as seguintes)
    const topCandidates = umaPorLinha
      ? comProximaDeCadaLinha(uniqueCandidates, maxResults, (c) => `${c.raw.feed_id}|${c.raw.route_id}|${c.raw.trip_headsign || ''}`)
      : uniqueCandidates.slice(0, maxResults);

    // Initial LiveDeparture items (PROGRAMADO state initially)
    // Com partidas em direto da CM ou da UNIR, o horário GTFS desses operadores não se mistura
    // (os trip_id são outros e a mesma carreira aparecia a dobrar). Sem direto, fica o GTFS.
    const cmDireto = cmDirectDepartures.filter((d) => ((d.is_realtime && d.realtime_epoch_secs !== undefined) ? d.realtime_epoch_secs : d.dep_epoch_secs) >= nowEpochSecs);
    const unirDireto = unirDirectDepartures.filter((d) => ((d.is_realtime && d.realtime_epoch_secs !== undefined) ? d.realtime_epoch_secs : d.dep_epoch_secs) >= nowEpochSecs);
    const candidatosHorario = topCandidates.filter((c) => {
      if (cmDireto.length && (c.raw.feed_id === 'cmh' || c.raw.feed_id === 'carris_metropolitana' || c.raw.feed_id === 'cm')) return false;
      if (unirDireto.length && (c.raw.feed_id === 'unirh' || c.raw.feed_id === 'unir')) return false;
      return true;
    });

    const paraPartida = (c: (typeof collectedCandidates)[number]): LiveDeparture => {
        const scheduledTimeStr = secondsToTimeString(c.scheduledSecs);
        const diffSecs = c.depEpochSecs - nowEpochSecs;
        const feedApp = c.raw.feed_id === 'cmh' ? 'carris_metropolitana' : c.raw.feed_id === 'unirh' ? 'unir' : c.raw.feed_id;
        const f = feedsMap.get(feedApp) || feedsMap.get(c.raw.feed_id);
        const opName = f?.operator_name || (feedApp === 'unir' ? 'UNIR' : feedApp === 'carris_metropolitana' ? 'Carris Metropolitana' : c.raw.feed_id.toUpperCase());

        return {
          trip_id: c.raw.trip_id,
          route_id: idLinhaDaApp(c.raw.route_id),
          route_short_name: c.raw.route_short_name || idLinhaDaApp(c.raw.route_id),
          route_long_name: c.raw.route_long_name || '',
          route_type: c.raw.route_type,
          route_color: corDaLinha({ feedId: feedApp, operatorName: opName, routeColor: c.raw.route_color, lineCode: c.raw.route_short_name, lineName: c.raw.route_long_name }),
          headsign: destinoDaViagem(c.raw.trip_id, c.raw.trip_headsign, stop.name, c.raw.stop_sequence),
          operator_name: opName,
          feed_id: feedApp,
          stop_id: idParagemDaApp(c.raw.stop_id),
          stop_sequence: c.raw.stop_sequence,
          scheduled_time: scheduledTimeStr,
          scheduled_time_iso: DateTime.fromSeconds(c.depEpochSecs, { zone: LISBON_ZONE }).toISO() || '',
          scheduled_seconds: c.scheduledSecs,
          dep_epoch_secs: c.depEpochSecs,
          state: 'PROGRAMADO' as const,
          state_reason: 'Horário oficial programado',
          is_realtime: false,
          frequency_label: c.frequencyLabel,
          day_label: c.dayLabel,
          realtime_epoch_secs: undefined,
          display_text: formatProgrammedText(scheduledTimeStr, diffSecs, c.dayLabel),
          aviso_horario: (c as any).avisoHorario,
        } as LiveDeparture;
    };
    const initialDeparturesTodas: LiveDeparture[] = [...cmDireto, ...unirDireto, ...candidatosHorario.map(paraPartida)]
      .sort((a, b) => ((a.is_realtime && a.realtime_epoch_secs !== undefined) ? a.realtime_epoch_secs : a.dep_epoch_secs) - ((b.is_realtime && b.realtime_epoch_secs !== undefined) ? b.realtime_epoch_secs : b.dep_epoch_secs));
    const initialDepartures = umaPorLinha
      ? comProximaDeCadaLinha(initialDeparturesTodas, maxResults, (d) => `${d.feed_id}|${d.route_id}|${d.headsign || ''}`)
      : initialDeparturesTodas.slice(0, maxResults);

    // 4. Enrich with Real-time merge (Carris Metropolitana, GTFS-RT, Metro de Lisboa, CP flag)
    const vindasDeTras = unirDireto.length ? [] : atrasadas.sort((a, b) => b.depEpochSecs - a.depEpochSecs).slice(0, 25).map(paraPartida);
    let tempoRealFalhou = false;
    let enrichedDepartures = initialDepartures;
    if (!longeDeAgora) {
      const merged = await comPrazo<{ ok: boolean; partidas: typeof initialDepartures }>(
        RealtimeEngine.mergeRealtimeData([...vindasDeTras, ...initialDepartures], stop, nowEpochSecs).then((partidas) => ({ ok: true, partidas })),
        prazoDireto,
        { ok: false, partidas: initialDepartures }
      );
      enrichedDepartures = merged.partidas;
      // Só avisa se a junção falhou ou as fontes em direto desta paragem falharam de verdade
      tempoRealFalhou = (!merged.ok || RealtimeEngine.tempoRealIndisponivel(stop)) && pedeTempoReal(stop);
    }

    // Filter out any departures whose time has already passed:
    // Partidas com tempo real: filtrar pela hora prevista (horário + atraso).
    // Partidas só com horário: esconder quando a hora passa.
    // Atrasadas ainda na origem: ficam, mesmo que a hora marcada já tenha passado.
    const jaPassaramAqui = enrichedDepartures.filter((d) => d.state === 'PASSOU' && d.dep_epoch_secs >= nowEpochSecs)
      .map((d) => `${d.route_short_name}|${d.scheduled_time}|${d.stop_id.replace(/^unirh?:/, '')}`);
    const activeDepartures = enrichedDepartures.filter((d) => {
      if (d.state === 'PASSOU') return false;
      if (d.ainda_na_origem) return true;
      const targetEpoch = (d.is_realtime && d.realtime_epoch_secs !== undefined)
        ? d.realtime_epoch_secs
        : d.dep_epoch_secs;
      return targetEpoch >= nowEpochSecs;
    });
    // Com os atrasados e as horas em direto, a ordem é a de quem chega primeiro
    const chega = (d: LiveDeparture) => ((d.is_realtime && d.realtime_epoch_secs !== undefined) ? d.realtime_epoch_secs : d.dep_epoch_secs);
    if (vindasDeTras.length) activeDepartures.sort((a, b) => chega(a) - chega(b));
    // Se o horário GTFS deixou cair um autocarro da CM cuja hora marcada já passou, mas a API ainda o dá a chegar, volta a entrar
    if (cmMemberStops.length > 0 && !longeDeAgora) {
      const vistos = new Set(activeDepartures.map((d) => `${d.route_short_name}|${d.scheduled_time}|${d.headsign || ''}`));
      for (const d of cmDirectDepartures) {
        const quando = (d.is_realtime && d.realtime_epoch_secs !== undefined) ? d.realtime_epoch_secs : d.dep_epoch_secs;
        if (!(d.ainda_na_origem || quando >= nowEpochSecs)) continue;
        const chave = `${d.route_short_name}|${d.scheduled_time}|${d.headsign || ''}`;
        if (vistos.has(chave)) continue;
        activeDepartures.push(d);
        vistos.add(chave);
      }
      activeDepartures.sort((a, b) => ((a.is_realtime && a.realtime_epoch_secs !== undefined) ? a.realtime_epoch_secs : a.dep_epoch_secs) - ((b.is_realtime && b.realtime_epoch_secs !== undefined) ? b.realtime_epoch_secs : b.dep_epoch_secs));
    }

    // Re-format display text strictly conforming to rules
    for (const d of activeDepartures) {
      const diffSecs = (d.realtime_epoch_secs || d.dep_epoch_secs) - nowEpochSecs;

      if (d.ainda_na_origem) {
        const atrasoMin = Math.max(1, Math.round((d.delay_seconds || 0) / 60));
        d.display_text = `Atrasado ${atrasoMin} min · ainda não saiu`;
      } else if (d.state === 'TEMPO REAL') {
        d.display_text = formatDisplayMinutes(diffSecs);
      } else if (d.state === 'SUPRIMIDO') {
        d.display_text = `${d.scheduled_time || 'sem horário'} · Suprimido`;
      } else if (d.frequency_label) {
        // Se exact_times for 0, mostra "a cada X min"
        d.display_text = d.frequency_label;
      } else if (d.scheduled_time) {
        d.display_text = formatProgrammedText(d.scheduled_time, diffSecs, d.day_label);
      } else {
        d.display_text = 'sem horário';
      }
    }

    marcarMesmaHora(activeDepartures);
    // A mesma linha, o mesmo destino e a mesma hora na mesma paragem são uma só partida, mesmo com trip_id diferentes
    // (TSM Santa Maria, 29/12/2026: a linha 1 para Além às 12:40 vinha duas vezes, tsm_1_9 e tsm_1_12).
    {
      const vistas = new Set<string>();
      for (let i = 0; i < activeDepartures.length; i++) {
        const d = activeDepartures[i];
        // o mesmo número com o mesmo destino é a mesma linha, mesmo que o operador a tenha em dois registos (8967 de Estremoz para Monforte)
        const linha = d.headsign && d.route_short_name ? d.route_short_name : d.route_id;
        const chave = `${d.feed_id}|${linha}|${String(d.headsign || '').trim().toLowerCase()}|${d.scheduled_time || ''}|${d.day_label || ''}|${d.stop_id}`;
        if (vistas.has(chave)) { activeDepartures.splice(i, 1); i--; continue; }
        vistas.add(chave);
      }
    }

    // 5. Handling "Nothing left today" and "Fora de serviço"
    let statusNotice: string | undefined;

    if (activeDepartures.length === 0) {
      // 0 partidas na janela imediata não quer dizer 7 dias sem serviço: uma paragem só de
      // madrugada (Cais do Sodré, 3708) às 08:30 ainda tem as carreiras desta noite.
      const proxima = uniqueCandidates.find((c) => c.depEpochSecs >= nowEpochSecs);
      if (proxima) {
        const hora = secondsToTimeString(proxima.scheduledSecs);
        statusNotice = proxima.dayLabel && proxima.dayLabel !== 'hoje'
          ? `Fora de serviço · 1.ª partida às ${hora} (${proxima.dayLabel})`
          : `Fora de serviço · 1.ª partida às ${hora}`;
      } else {
        statusNotice = 'Sem partidas · Sem serviço programado nos próximos 7 dias para esta paragem.';
      }
    } else {
      const nextDep = activeDepartures[0];
      const isToday = nextDep.day_label === 'hoje' || !nextDep.day_label;

      if (!isToday) {
        // Nothing left today, first departure on following day:
        // Rule: "Fora de serviço · 1.ª partida às 06:30"
        statusNotice = `Fora de serviço · 1.ª partida às ${nextDep.scheduled_time} (${nextDep.day_label})`;
      } else if (lisbonNow.hour >= 1 && lisbonNow.hour < 6) {
        // Night period before morning start
        statusNotice = `Fora de serviço · 1.ª partida às ${firstDepToday || nextDep.scheduled_time}`;
      }
    }

    const hasRealtime = activeDepartures.some((d) => d.state === 'TEMPO REAL');

    const result: DepartureResult = {
      stop: {
        id: stop.id,
        name: stop.name,
        lat: stop.lat,
        lon: stop.lon,
        operators: stop.operators,
        modes: stop.modes,
        member_stop_ids: stop.member_stop_ids,
      },
      now_lisbon: lisbonNow.toISO() || '',
      departures: activeDepartures,
      status_notice: statusNotice,
      has_realtime: hasRealtime,
      tempo_real_indisponivel: tempoRealFalhou && !hasRealtime,
      ...(jaPassaramAqui.length ? { ja_passaram: jaPassaramAqui } : {}),
      first_departure_today: firstDepToday,
      last_departure_today: lastDepToday,
    };

    if (stopIdKey) {
      nextDeparturesCache.set(cacheKey, {
        data: result,
        // Com dados em direto guarda-se pouco tempo: as esperas somam-se (operador + aqui + telemóvel)
        expiresAt: Date.now() + (tempoRealFalhou ? 2_000 : pedeTempoReal(stop) ? 8_000 : 30_000),
      });
      podarMapa(nextDeparturesCache, 3000);
    }

    return result;
  }

  /**
   * Partidas da Carris Metropolitana só pela API, com prazo curto.
   * O Perto pede o horário completo às 8 paragens mais perto; as da CM que ficam
   * logo a seguir (no Marquês de Pombal, atrás do metro e da Carris) usam isto,
   * para não irem vazias e para o pedido não ficar à espera da base nem de um operador lento.
   */
  public static async partidasCmDirectas(
    stop: { id: string; name?: string; member_stop_ids?: string[]; feed_ids?: string[] },
    nowInput: Date,
    maxResults = 5,
  ): Promise<{ departures: LiveDeparture[]; has_realtime: boolean; tempo_real_indisponivel: boolean; status_notice?: string }> {
    const ids = [...new Set(
      [...(stop.member_stop_ids || []), stop.id]
        .filter((id) => typeof id === 'string' && (id.startsWith('cm:') || id.startsWith('cmh:')))
        .map((id) => (id.startsWith('cmh:') ? `cm:${id.slice(4)}` : id)),
    )].slice(0, 4);
    const nowEpochSecs = Math.floor(DateTime.fromJSDate(nowInput).setZone(LISBON_ZONE).toSeconds());
    const listas = await Promise.all(ids.map((id) =>
      comPrazo(RealtimeEngine.getCarrisMetropolitanaDirectDepartures(id, nowEpochSecs, stop.name), 2800, [] as LiveDeparture[]),
    ));
    const quando = (d: LiveDeparture) => (d.is_realtime && d.realtime_epoch_secs !== undefined ? d.realtime_epoch_secs : d.dep_epoch_secs);
    const departures = listas.flat()
      .filter((d) => d.ainda_na_origem || quando(d) >= nowEpochSecs)
      .sort((a, b) => quando(a) - quando(b))
      .slice(0, maxResults);
    const hasRealtime = departures.some((d) => d.state === 'TEMPO REAL');
    const tempoRealFalhou = !hasRealtime && ids.length > 0 && RealtimeEngine.tempoRealIndisponivel({
      id: stop.id,
      name: stop.name || '',
      lat: 0,
      lon: 0,
      operators: [],
      modes: [],
      lines: [],
      member_stop_ids: ids,
      feed_ids: stop.feed_ids?.length ? stop.feed_ids : ['carris_metropolitana'],
    });
    return { departures, has_realtime: hasRealtime, tempo_real_indisponivel: tempoRealFalhou };
  }
}
