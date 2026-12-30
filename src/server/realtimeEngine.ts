import { comPrazoCerto } from './prazoCerto';
import { semVersaoCM } from './codigosCM';
import { carregarFinsDeCarreiraCM, chegadaSemEntradaCM } from './cmChegadas';
import { UnifiedStop } from './stopsEngine';
import { DateTime } from 'luxon';
import { getStcpLiveVehicles } from './portoOpenDataService';
import { chegadasStcpOficial, type ChegadaStcpOficial } from './stcpApi';
import { chegadasNaRede, comPosicao, mesmoDestino, redeStcp, viagemDoHorario } from './stcpViagens';
import { minutosAte } from '../utils/minutos';
import { getDatabase, getStopById, registerCacheClearCallback } from './db/gtfsDatabase';
import { estimativaTub, posicoesTub, viagensTub } from './tubTempoReal';
import { estimativaCarris, veiculosCarris, viagensCarris } from './carrisTempoReal';
import { anotarAnteriores, manterRecentes } from './historicoPosicoes';
import { podarMapa } from './cacheLimitada';
import { aindaNaOrigem, horaEstimada, soHorario } from './stcpFantasmas';
import { anotarLinhas, estadoNaParagem, linhaDaSinal, semSinal } from './direto';
import { corrigirChegadasCm, viagensTml } from './tempoRealPlaneador';
import { chaveDaViagemTml, FEEDS_OUTROS_TML } from './previsaoTml';
import { paragensStcpDoGrupo, pedeTempoReal } from './paragensGrupo';
import { eChegadaAoPosteSeguinteDoMesmoSitio } from './chegadaTerminal';
import { corDaLinha, COR_MARCA_OPERADOR } from '../data/coresOperadores';
import { veiculosTmlMapa, limparCacheTmlMapa } from './tmlPosicoesMapa';
import { veiculosSmtuc, limparCacheSmtuc } from './smtucTempoReal';
import { veiculosAzoresBus, veiculosMobicab, limparCacheEleven } from './elevenTempoReal';
import { juntarVeiculos } from './juntarVeiculos';
import { atrasoCpMinutos, quadroEstacaoCp, limparCacheCp } from './cpAtrasos';
import { marcarFonteOk } from './estadoFonteLive';
import { IDADE_MAXIMA_POSICAO_S } from './posicaoValida';
import { etaParaPartida, etasHorariosFunchal } from './tmlEtaFunchal';

registerCacheClearCallback(() => RealtimeEngine.clearCaches());

/** PASSOU: o operador diz que o autocarro já passou aqui, antes da hora. Nunca chega à lista (departureEngine.ts) */
export type DepartureState = 'TEMPO REAL' | 'PROGRAMADO' | 'SUPRIMIDO' | 'PASSOU';

export interface LiveDeparture {
  trip_id: string;
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  route_type: number;
  route_color: string;
  headsign: string;
  operator_name: string;
  feed_id: string;
  stop_id: string;
  stop_sequence: number;
  scheduled_time: string; // "10:42"
  scheduled_time_iso: string;
  scheduled_seconds: number;
  dep_epoch_secs: number;
  realtime_time?: string; // "10:47"
  realtime_epoch_secs?: number;
  state: DepartureState;
  state_reason: string;
  delay_seconds?: number;
  is_realtime: boolean;
  is_delayed?: boolean;
  frequency_label?: string;
  day_label?: string;
  display_text: string;
  vehicle_id?: string;
  aviso_horario?: string;
  /** Atraso grande na 1.ª paragem: a viagem ainda não saiu, mas mostra-se com o atraso */
  ainda_na_origem?: boolean;
  /** Devia estar na estrada e o operador não o tem em direto, numa linha em que os outros aparecem: pode não vir (direto.ts) */
  sem_sinal?: boolean;
  /**
   * Metro com horário (sem tempo real) que, no horário oficial, tem a mesma hora que outra linha no mesmo sentido e na mesma
   * estação: na linha só cabe um metro de cada vez. Traz a letra da outra linha (Metro do Porto: A e F, ver marcarMesmaHora).
   */
  mesma_hora_que?: string;
}

export interface LiveVehicle {
  id: string;
  line_id: string;
  operator: string;
  lat: number;
  lon: number;
  bearing?: number;
  speed?: number;
  timestamp: number;
  /** Viagem e linha que o operador diz que o veículo está a fazer (nem sempre existem no horário da base) */
  trip_id?: string;
  route_id?: string;
  /** Posição medida antes da atual (para o mapa mostrar o autocarro já em movimento); ver historicoPosicoes.ts */
  prev?: { lat: number; lon: number; timestamp: number };
}

// In-memory Server Cache with TTL
interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const vehiclesCache: { data: LiveVehicle[]; timestamp: number } = { data: [], timestamp: 0 };
let vehiclesInFlight: Promise<LiveVehicle[]> | null = null;
let vehiclesInFlightDesde = 0;
/** Um operador pendurado não pode deixar o mapa sem autocarros: cada fonte e o pedido conjunto têm prazo. */
const VEICULOS_PRAZO_TOTAL_MS = 8_000;
/**
 * O mapa espera por cada fonte no máximo isto. Quem demora mais fica a acabar em fundo e entra no pedido seguinte.
 * A 29/12/2026 a fonte de Coimbra (AGIT) não respondia e o mapa do país inteiro demorava 12 s a mostrar o primeiro autocarro.
 */
export const ESPERA_POR_FONTE_MS = 2_500;
/** Resposta que chegou tarde: ainda serve no pedido seguinte se tiver menos disto (a idade de cada posição vê-se à parte) */
const GUARDA_FONTE_MS = 60_000;
/** Uma fonte que nunca acaba (sem prazo próprio) não pode ficar «em curso» para sempre */
const LIMITE_FONTE_MS = 15_000;

/** Se a promise não assentar a tempo, devolve a alternativa em vez de prender o mapa. */
function comPrazoVeiculos<T>(pedido: Promise<T>, ms: number, alternativa: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let feito = false;
    const timer = setTimeout(() => {
      if (!feito) {
        feito = true;
        resolve(alternativa);
      }
    }, ms);
    pedido.then(
      (valor) => {
        if (!feito) {
          feito = true;
          clearTimeout(timer);
          resolve(valor);
        }
      },
      () => {
        if (!feito) {
          feito = true;
          clearTimeout(timer);
          resolve(alternativa);
        }
      },
    );
  });
}

const fontesEmCurso = new Map<string, Promise<unknown>>();
const fontesGuardadas = new Map<string, { dados: unknown; quando: number }>();

/** Lê uma fonte sem prender as outras: responde dentro de `espera` com os dados novos, os últimos guardados ou o valor vazio. */
export function fonteSemPrender<T>(chave: string, ler: () => Promise<T>, vazio: T, espera = ESPERA_POR_FONTE_MS): Promise<T> {
  let pedido = fontesEmCurso.get(chave) as Promise<T> | undefined;
  if (!pedido) {
    const novo: Promise<T> = new Promise<T>((resolve, reject) => {
      const limite = setTimeout(() => reject(new Error('fonte sem resposta')), LIMITE_FONTE_MS);
      limite.unref?.();
      Promise.resolve().then(ler).then(
        (dados) => { clearTimeout(limite); fontesGuardadas.set(chave, { dados, quando: Date.now() }); resolve(dados); },
        (e) => { clearTimeout(limite); reject(e); },
      );
    }).finally(() => { if (fontesEmCurso.get(chave) === novo) fontesEmCurso.delete(chave); });
    novo.catch(() => { /* quem espera trata do erro; em fundo não há ninguém a ouvir */ });
    fontesEmCurso.set(chave, novo);
    pedido = novo;
  }
  const g = fontesGuardadas.get(chave);
  const reserva = g && Date.now() - g.quando < GUARDA_FONTE_MS ? (g.dados as T) : vazio;
  return comPrazoVeiculos(pedido, espera, reserva);
}
const arrivalsCache = new Map<string, CacheEntry<any[]> & { ok: boolean }>();
const metroStatusCache: { data: any; timestamp: number; lido: number } = { data: null, timestamp: 0, lido: 0 };
let metroStatusEmCurso: Promise<Record<string, string>> | null = null;

// TTLs in Milliseconds strictly according to Rule 4
const VEHICLES_CACHE_TTL_MS = 6 * 1000; // 6 s: quanto mais fresca a posição, mais exato o mapa (os operadores só mudam de 15 em 15 s)
const ARRIVALS_CACHE_TTL_MS = 30 * 1000; // 30 s
// STCP: chegadas em tempo real por paragem. Fonte principal: API oficial da STCP (stcpApi.ts, atualiza de
// 10 em 10 s, com limite de 15 000 pedidos por dia); reserva: https://stcp.pt/api/stops/{código}/realtime
const STCP_CACHE_TTL_MS = 30 * 1000; // 30 s por paragem (a API oficial tem limite de 15 000 pedidos por dia)
const STCP_ERRO_TTL_MS = 5 * 1000; // erro: volta a tentar daqui a pouco, sem gravar «sem autocarros» 30 s
const STCP_IDADE_MAXIMA_MS = 90 * 1000; // sem resposta nova, uma previsão com mais de 90 s já engana: fica o horário
const STCP_TIMEOUT_MS = 6000;
const stcpArrivalsCache = new Map<string, { data: any[]; timestamp: number; ok: boolean }>();
/** Último pedido a esta paragem falhou e não havia dados bons guardados */
const stcpFalhouSemReserva = new Set<string>();
// Paragem de origem de cada linha STCP (para reconhecer viagens que ainda não saíram); a base só muda com dados novos
const origemStcpCache = new Map<string, boolean>();
const primeiraParagemCache = new Map<string, { stopId: string; seq: number } | null>();
const stcpPedidosEmCurso = new Map<string, Promise<any[]>>();
const ALERTS_CACHE_TTL_MS = 60 * 1000;   // 60 s
const MAX_STALE_AGE_SECS = 120;          // Data older than 2 min (120 s) ignored

/** Texto que explica de onde vem a hora em tempo real da STCP */
function motivoStcp(atrasoSegundos: number, porGps: boolean): string {
  if (atrasoSegundos > 90) {
    return porGps
      ? `Atraso de ${Math.round(atrasoSegundos / 60)} min transmitido por GPS do autocarro`
      : `Atraso de ${Math.round(atrasoSegundos / 60)} min indicado pela STCP`;
  }
  return porGps ? 'Hora estimada em direto pelo GPS do autocarro (STCP)' : 'Hora estimada pela STCP';
}

/** Texto que explica de onde vem a hora em tempo real da TUB */
function motivoTub(atrasoSegundos: number): string {
  return atrasoSegundos > 90
    ? `Atraso de ${Math.round(atrasoSegundos / 60)} min transmitido por GPS do autocarro (TUB)`
    : 'Hora estimada em direto pelo GPS do autocarro (TUB)';
}

// TUB: o GTFS-Realtime usa o código da linha do GTFS (na base "tub_braga:<código>"); o número que as pessoas conhecem é o nome curto.
let nomesCurtosTub: Map<string, string> | null = null;
registerCacheClearCallback(() => { nomesCurtosTub = null; });
function nomeCurtoTub(routeId: string): string {
  if (!nomesCurtosTub) {
    const mapa = new Map<string, string>();
    try {
      const rows = getDatabase().prepare("SELECT route_id AS id, route_short_name AS curto FROM routes WHERE route_id LIKE 'tub_braga:%'").all() as Array<{ id: string; curto: string | null }>;
      for (const r of rows) if (r.curto) mapa.set(r.id.replace(/^tub_braga:/, ''), String(r.curto).trim());
    } catch { /* a base ainda está a carregar: usa-se o código e tenta-se outra vez à próxima */ }
    if (mapa.size === 0) return routeId;
    nomesCurtosTub = mapa;
  }
  return nomesCurtosTub.get(routeId) || routeId;
}

/** Nome da paragem na base (`cm:060033`). Sem base, fica o nome que quem chamou já conhece. */
function nomeDaParagemCm(rawStopId: string): string {
  const codigo = String(rawStopId || '').replace(/^cm:/, '').replace(/^cmh:/, '');
  if (!codigo) return '';
  try {
    for (const id of [`cm:${codigo}`, rawStopId]) {
      const nome = getStopById(id)?.stop_name;
      if (nome) return nome;
    }
  } catch {
    /* a base pode não estar pronta: o filtro usa só o nome passado por fora */
  }
  return '';
}

function horaDoRelogio(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!m) return hhmm;
  return `${String(Number(m[1]) % 24).padStart(2, '0')}:${m[2]}`;
}

const saidas = new Map<string, number | null>();
registerCacheClearCallback(() => saidas.clear());
/** Hora a que esta viagem sai da 1.ª paragem (segundos desde 1970), ou null se não se souber */
function saidaDaOrigem(dep: LiveDeparture): number | null {
  let s = saidas.get(dep.trip_id);
  if (s === undefined) {
    try {
      const r = getDatabase().prepare('SELECT departure_secs AS s FROM stop_times WHERE trip_id = ? ORDER BY stop_sequence LIMIT 1').get(dep.trip_id) as { s: number } | undefined;
      s = r && Number.isFinite(r.s) ? r.s : null;
    } catch { return null; /* base a arrancar: não se guarda */ }
    if (saidas.size > 20_000) saidas.clear();
    saidas.set(dep.trip_id, s);
  }
  return s === null || !dep.scheduled_seconds ? null : dep.dep_epoch_secs - (dep.scheduled_seconds - s);
}
/** As viagens repetem-se todos os dias com o mesmo código: o que se sabe em direto só vale para as próximas horas */
const viagemRepetida = (dep: LiveDeparture, agora: number) => dep.dep_epoch_secs - agora > 3 * 3600;

export class RealtimeEngine {
  public static clearCaches(): void {
    vehiclesCache.data = [];
    vehiclesCache.timestamp = 0;
    vehiclesInFlight = null;
    vehiclesInFlightDesde = 0;
    fontesEmCurso.clear();
    fontesGuardadas.clear();
    limparCacheTmlMapa();
    limparCacheSmtuc();
    limparCacheEleven();
    limparCacheCp();
    arrivalsCache.clear();
    stcpArrivalsCache.clear();
    stcpFalhouSemReserva.clear();
    origemStcpCache.clear();
    primeiraParagemCache.clear();
    metroStatusCache.data = null;
    metroStatusCache.timestamp = 0;
    metroStatusCache.lido = 0;
  }
  /**
   * 1. Fetch live vehicles (Carris Metropolitana, etc.)
   * Server cache: 15 seconds.
   * Vehicle positions without trip updates are shown on the map only (Rule 3: do NOT invent ETAs).
   */
  /** O que já está em memória, sem pedir nada a ninguém (ecrãs de estado). */
  public static veiculosEmMemoria(): LiveVehicle[] { return vehiclesCache.data; }

  public static async getLiveVehicles(): Promise<LiveVehicle[]> {
    const now = Date.now();
    if (vehiclesCache.timestamp > 0 && now - vehiclesCache.timestamp < VEHICLES_CACHE_TTL_MS) {
      return vehiclesCache.data;
    }
    // Um pedido anterior que nunca acabou não pode prender todos os seguintes (era isto que esvaziava o mapa).
    if (vehiclesInFlight && now - vehiclesInFlightDesde < VEICULOS_PRAZO_TOTAL_MS) {
      return vehiclesInFlight;
    }
    vehiclesInFlightDesde = now;
    const pedido = comPrazoVeiculos(
      RealtimeEngine.carregarVeiculosEmDireto(),
      VEICULOS_PRAZO_TOTAL_MS,
      vehiclesCache.data,
    ).finally(() => {
      if (vehiclesInFlight === pedido) {
        vehiclesInFlight = null;
        vehiclesInFlightDesde = 0;
      }
    });
    vehiclesInFlight = pedido;
    return pedido;
  }

  private static async carregarVeiculosEmDireto(): Promise<LiveVehicle[]> {
    const now = Date.now();
    const validVehicles: LiveVehicle[] = [];

    // Parallel execution of all operators with complete fault tolerance (Requirement 3 & 4)
    const [cmResult, stcpResult, tubResult, unirResult, carrisResult, tmlResult, smtucResult, azbResult, mcbResult] = await Promise.allSettled([
      // 1. Carris Metropolitana
      fonteSemPrender('cm', async () => {
        const res = await fetch('https://api.carrismetropolitana.pt/v2/vehicles', {
          headers: { 'User-Agent': 'PAROU.PT/2.0' },
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return [];
        const rawVehicles = (await res.json()) as any[];
        const list: LiveVehicle[] = [];
        if (Array.isArray(rawVehicles)) {
          for (const v of rawVehicles) {
            if (!v.lat || !v.lon) continue;
            const vTime = v.timestamp ? (v.timestamp > 1e11 ? v.timestamp / 1000 : v.timestamp) : now / 1000;
            if (now / 1000 - vTime > MAX_STALE_AGE_SECS) continue;
            list.push({
              id: v.id || `cm:${v.line_id}:${v.trip_id || v.route_id}`,
              line_id: v.line_id || v.route_id || '',
              operator: 'Carris Metropolitana',
              lat: Number(v.lat),
              lon: Number(v.lon),
              bearing: v.bearing ? Number(v.bearing) : undefined,
              speed: v.speed ? Number(v.speed) : undefined,
              timestamp: Math.round(vTime),
              ...(v.trip_id ? { trip_id: String(v.trip_id) } : {}),
              ...(v.route_id ? { route_id: String(v.route_id) } : {}),
            });
          }
        }
        return list;
      }, [] as LiveVehicle[]),

      // 2. STCP (Porto Open Data: urban-platform-bus-location)
      fonteSemPrender('stcp', getStcpLiveVehicles, [] as Awaited<ReturnType<typeof getStcpLiveVehicles>>),

      // 3. TUB (Braga): GTFS-Realtime cedido pela TUB, pedido partilhado e com cache (tubTempoReal.ts)
      fonteSemPrender('tub', () => posicoesTub(4000), null),

      // 4. UNIR (Grande Porto): posições da plataforma GO da TML (organização 53JAZ, a mesma das previsões).
      // Antes a UNIR não aparecia no mapa: só se lia o ficheiro das previsões (15/12/2026).
      fonteSemPrender('unir', async () => {
        const res = await fetch('https://go.tmlmobilidade.pt/hub/api/v1/53JAZ/vehicles/positions', {
          headers: { 'User-Agent': 'PAROU.PT/2.0', Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return [];
        const corpo = (await res.json()) as { data?: any[] } | any[];
        const lista = Array.isArray(corpo) ? corpo : Array.isArray(corpo?.data) ? corpo.data : [];
        const saida: LiveVehicle[] = [];
        for (const v of lista) {
          const lat = Number(v?.latitude), lon = Number(v?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || !lat || !lon) continue;
          const ms = Number(v.created_at || v.received_at || 0);
          const t = ms > 1e11 ? ms / 1000 : ms || now / 1000;
          if (now / 1000 - t > MAX_STALE_AGE_SECS) continue;
          const linha = String(v.route_short_name || '').trim();
          if (!linha) continue;
          saida.push({
            id: `unir:${String(v.vehicle_id || v._id).replace(/\[[^\]]*\]/g, '')}`,
            line_id: linha,
            operator: 'UNIR',
            lat,
            lon,
            ...(Number.isFinite(Number(v.bearing)) ? { bearing: Number(v.bearing) } : {}),
            ...(Number.isFinite(Number(v.speed)) ? { speed: Number(v.speed) } : {}),
            timestamp: Math.round(t),
            ...(v.trip_id ? { trip_id: String(v.trip_id) } : {}),
            ...(v.route_id ? { route_id: String(v.route_id) } : {}),
          });
        }
        return saida;
      }, [] as LiveVehicle[]),

      // 5. Carris (cidade de Lisboa): autocarros e elétricos, dados abertos da Carris (carrisTempoReal.ts)
      fonteSemPrender('carris', veiculosCarris, [] as LiveVehicle[]),

      // 6. TML GO: Metro de Lisboa, MobiCascais, Fertagus, Transtejo, Funchal, CAM, SIGA e outros, sem duplicar CM/Carris/UNIR
      fonteSemPrender('tml', veiculosTmlMapa, [] as LiveVehicle[]),

      // 7. SMTUC (Coimbra): posições AGIT; a viagem ainda não casa com o horário
      fonteSemPrender('smtuc', veiculosSmtuc, [] as LiveVehicle[]),

      // 8. AzoresBus e MobiCaB (Eleven Systems)
      fonteSemPrender('azb', veiculosAzoresBus, [] as LiveVehicle[]),
      fonteSemPrender('mcb', veiculosMobicab, [] as LiveVehicle[]),
    ]);

    if (cmResult.status === 'fulfilled' && Array.isArray(cmResult.value)) {
      validVehicles.push(...cmResult.value);
    }

    if (stcpResult.status === 'fulfilled' && Array.isArray(stcpResult.value)) {
      for (const b of stcpResult.value) {
        validVehicles.push({
          id: b.id,
          line_id: b.line,
          operator: 'STCP',
          lat: b.lat,
          lon: b.lon,
          bearing: b.bearing,
          speed: b.speed,
          timestamp: b.timestamp,
          ...(b.trip_id ? { trip_id: b.trip_id } : {}),
          ...(b.route_id ? { route_id: b.route_id } : {}),
        });
      }
    }

    if (tubResult.status === 'fulfilled' && tubResult.value) {
      for (const p of tubResult.value.dados) {
        if (now / 1000 - p.epoch > MAX_STALE_AGE_SECS) continue;
        validVehicles.push({
          id: `tub:${p.veiculo}`,
          line_id: nomeCurtoTub(p.routeId),
          operator: 'TUB',
          lat: p.lat,
          lon: p.lon,
          bearing: p.rumo,
          speed: p.velocidade,
          timestamp: p.epoch,
          ...(p.tripId ? { trip_id: p.tripId } : {}),
          route_id: p.routeId,
        });
      }
    }

    if (unirResult.status === 'fulfilled' && Array.isArray(unirResult.value)) {
      validVehicles.push(...unirResult.value);
    }
    if (carrisResult.status === 'fulfilled' && Array.isArray(carrisResult.value)) {
      validVehicles.push(...carrisResult.value);
    }
    if (tmlResult.status === 'fulfilled' && Array.isArray(tmlResult.value)) {
      validVehicles.push(...tmlResult.value);
    }
    if (smtucResult.status === 'fulfilled' && Array.isArray(smtucResult.value)) {
      validVehicles.push(...smtucResult.value);
    }
    if (azbResult.status === 'fulfilled' && Array.isArray(azbResult.value)) {
      validVehicles.push(...azbResult.value);
    }
    if (mcbResult.status === 'fulfilled' && Array.isArray(mcbResult.value)) {
      validVehicles.push(...mcbResult.value);
    }

    // uma fonte que ficou a meio pode ter devolvido a leitura anterior: nenhuma posição velha chega ao mapa
    const juntos = juntarVeiculos([validVehicles]).filter((v) => Date.now() / 1000 - v.timestamp <= IDADE_MAXIMA_POSICAO_S);
    validVehicles.length = 0;
    validVehicles.push(...juntos);
    // «ok» só quando a fonte respondeu mesmo agora (senão uma fonte morta aparecia sempre com hora de sucesso)
    const conta = (nome: string) => juntos.filter((v) => v.operator === nome).length;
    for (const [id, chave, nome] of [['carris_metropolitana', 'cm', 'Carris Metropolitana'], ['stcp', 'stcp', 'STCP'], ['tub', 'tub', 'TUB'], ['unir', 'unir', 'UNIR'], ['carris', 'carris', 'Carris']] as const) {
      const lida = fontesGuardadas.get(chave);
      if (lida && lida.quando >= now && conta(nome) > 0) marcarFonteOk(id, conta(nome));
    }

    if (validVehicles.length > 0) anotarAnteriores(validVehicles, now);
    const comRecentes = manterRecentes(validVehicles, vehiclesCache.data, Date.now(), MAX_STALE_AGE_SECS);
    vehiclesCache.data = comRecentes;
    vehiclesCache.timestamp = now;
    return comRecentes;
  }

  /**
   * 2. Fetch Carris Metropolitana arrivals for a stop
   * Server cache: 30 seconds.
   */
  public static async getCarrisMetropolitanaArrivals(rawStopId: string): Promise<any[]> {
    const stopId = rawStopId.replace(/^cm:/, '');
    const now = Date.now();

    const cached = arrivalsCache.get(stopId);
    const ttl = cached?.ok === false ? 5_000 : ARRIVALS_CACHE_TTL_MS;
    if (cached && now - cached.timestamp < ttl) {
      return cached.data;
    }

    try {
      const res = await fetch(`https://api.carrismetropolitana.pt/v2/arrivals/by_stop/${stopId}`, {
        headers: { 'User-Agent': 'PAROU.PT/2.0' },
        signal: AbortSignal.timeout(5000),
      });

      // O corpo conta: a TML responde 404 com [] quando a paragem não tem passagens
      // (não é uma falha de tempo real). Um 500 ou um corpo que não é lista continua a ser falha.
      let parsed: unknown = null;
      try {
        if (typeof res.text === 'function') {
          const texto = await res.text();
          parsed = texto ? JSON.parse(texto) : null;
        } else if (typeof (res as { json?: () => Promise<unknown> }).json === 'function') {
          parsed = await (res as { json: () => Promise<unknown> }).json();
        }
      } catch {
        parsed = null;
      }
      if (Array.isArray(parsed) && (res.ok || res.status === 404)) {
        await corrigirChegadasCm(parsed);
        arrivalsCache.set(stopId, { data: parsed, timestamp: now, ok: true });
        podarMapa(arrivalsCache, 3000);
        return parsed;
      }

      if (!res.ok) {
        const fallback = cached?.ok ? cached.data : (cached?.data || []);
        arrivalsCache.set(stopId, { data: fallback, timestamp: now, ok: Boolean(cached?.ok && fallback.length) });
        podarMapa(arrivalsCache, 3000);
        return fallback;
      }

      const arrivalsList: any[] = [];
      arrivalsCache.set(stopId, { data: arrivalsList, timestamp: now, ok: true });
      podarMapa(arrivalsCache, 3000);
      return arrivalsList;
    } catch {
      const fallback = cached?.data || [];
      arrivalsCache.set(stopId, { data: fallback, timestamp: now, ok: Boolean(cached?.ok && fallback.length) });
      podarMapa(arrivalsCache, 3000);
      return fallback;
    }
  }

  /**
   * Directly transform Carris Metropolitana arrivals API to LiveDepartures
   * Evaluates TEMPO REAL where a bus is live and PROGRAMADO elsewhere.
   */
  public static async getCarrisMetropolitanaDirectDepartures(
    rawStopId: string,
    nowEpochSecs: number,
    nomeParagem?: string
  ): Promise<LiveDeparture[]> {
    const arrivals = await this.getCarrisMetropolitanaArrivals(rawStopId);
    const nome = nomeDaParagemCm(rawStopId) || nomeParagem || '';
    const fins = await carregarFinsDeCarreiraCM(arrivals);
    const departures: LiveDeparture[] = [];

    for (const arr of arrivals) {
      // Ignore observed arrivals (already passed)
      if (arr.observed_arrival || arr.observed_arrival_unix) continue;
      // Fim de carreira: o autocarro acaba aqui. Não é uma partida.
      if (chegadaSemEntradaCM(arr, nome, fins.get(String(arr.pattern_id || '')), rawStopId)) continue;

      // A CM pôs à frente dos códigos a versão do horário («[YA15B]3703»): o número da linha é o que vem depois
      const lineId = semVersaoCM(arr.line_id || arr.route_id) || 'CM';
      const headsign = arr.headsign || arr.trip_headsign || 'Destino Terminal';

      let depEpoch: number | null = null;
      if (arr.scheduled_arrival_unix) {
        depEpoch = arr.scheduled_arrival_unix;
      } else if (arr.scheduled_arrival) {
        const parsed = DateTime.fromISO(arr.scheduled_arrival, { zone: 'Europe/Lisbon' });
        if (parsed.isValid) depEpoch = Math.floor(parsed.toSeconds());
      }

      let estEpoch: number | null = null;
      if (arr.estimated_arrival_unix) {
        estEpoch = arr.estimated_arrival_unix;
      } else if (arr.estimated_arrival) {
        const parsed = DateTime.fromISO(arr.estimated_arrival, { zone: 'Europe/Lisbon' });
        if (parsed.isValid) estEpoch = Math.floor(parsed.toSeconds());
      }

      // Se a API não devolve horário programado nem hora estimada, ignora esta partida
      if (depEpoch === null && estEpoch === null) {
        continue;
      }

      // a CM escreve as horas depois da meia-noite como 24:42, 25:23 (estilo GTFS): mostra-se 00:42, 01:23
      const scheduledStr = arr.scheduled_arrival
        ? horaDoRelogio(arr.scheduled_arrival.slice(0, 5))
        : depEpoch !== null
        ? DateTime.fromSeconds(depEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm')
        : DateTime.fromSeconds(estEpoch!, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');

      if (depEpoch === null) {
        depEpoch = estEpoch!;
      }

      let state: DepartureState = 'PROGRAMADO';
      let stateReason = 'Horário oficial programado pela Carris Metropolitana';
      let isRealtime = false;
      let rtTime: string | undefined = undefined;
      let delaySecs: number | undefined = undefined;
      let isDelayed = false;
      let aindaNaOrigemAtrasado = false;

      // Check if CANCELED
      if (arr.schedule_relationship === 'CANCELED' || arr.schedule_relationship === 'SKIPPED') {
        state = 'SUPRIMIDO';
        stateReason = 'Viagem suprimida pelo operador em tempo real';
        isRealtime = true;
      } else if (estEpoch !== null) {
        // Live estimated bus
        const feedTime = arr.timestamp ? arr.timestamp : nowEpochSecs;
        const isStale = Math.abs(nowEpochSecs - feedTime) > MAX_STALE_AGE_SECS;

        const seqCm = Number(arr.stop_sequence);
        aindaNaOrigemAtrasado = !isStale && Number.isFinite(seqCm) && aindaNaOrigem({ estEpoch, atrasoS: estEpoch - depEpoch, agora: nowEpochSecs, naOrigem: seqCm <= 1 });
        if (!isStale && (estEpoch >= nowEpochSecs || aindaNaOrigemAtrasado)) {
          state = 'TEMPO REAL';
          isRealtime = true;
          delaySecs = estEpoch - depEpoch;
          isDelayed = delaySecs > 90 || aindaNaOrigemAtrasado;
          if (aindaNaOrigemAtrasado) {
            // A hora «agora» da origem atrasada não é uma chegada: fica o horário e o atraso
            rtTime = scheduledStr;
            stateReason = `Atraso de ${Math.round(delaySecs / 60)} min · ainda não saiu da origem`;
          } else {
            rtTime = DateTime.fromSeconds(estEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
            stateReason = isDelayed
              ? `Atraso de ${Math.round(delaySecs / 60)} min transmitido por GPS do autocarro`
              : 'Horário estimado em direto transmitido por GPS do autocarro';
            depEpoch = estEpoch;
          }
        } else {
          state = 'PROGRAMADO';
          stateReason = 'Sinal GPS expirado (> 2 min). A usar horário oficial programado';
        }
      }

      const diffSecs = depEpoch - nowEpochSecs;
      let displayText = `${scheduledStr} · Programado · daqui a ~${Math.max(0, Math.round(diffSecs / 60))} min`;
      if (state === 'TEMPO REAL') {
        const mins = minutosAte(diffSecs, true);
        displayText = aindaNaOrigemAtrasado
          ? `Atrasado ${Math.max(1, Math.round((delaySecs || 0) / 60))} min · ainda não saiu`
          : (mins === 0 ? 'a chegar' : `chega em ${mins} min`);
      } else if (state === 'SUPRIMIDO') {
        displayText = `${scheduledStr} · Suprimido`;
      }

      departures.push({
        trip_id: arr.trip_id || `cm_trip_${arr.pattern_id || lineId}_${scheduledStr}`,
        route_id: `cm:${lineId}`,
        route_short_name: lineId,
        route_long_name: arr.line_long_name || '',
        route_type: 3,
        route_color: COR_MARCA_OPERADOR.carris_metropolitana,
        headsign,
        operator_name: 'Carris Metropolitana',
        feed_id: 'carris_metropolitana',
        stop_id: rawStopId,
        stop_sequence: arr.stop_sequence || 1,
        scheduled_time: scheduledStr,
        scheduled_time_iso: DateTime.fromSeconds(depEpoch, { zone: 'Europe/Lisbon' }).toISO() || '',
        scheduled_seconds: (depEpoch % 86400),
        dep_epoch_secs: depEpoch,
        realtime_time: rtTime,
        realtime_epoch_secs: isRealtime ? (aindaNaOrigemAtrasado ? Math.max(estEpoch || nowEpochSecs, nowEpochSecs) : depEpoch) : undefined,
        state,
        state_reason: stateReason,
        delay_seconds: delaySecs,
        is_realtime: isRealtime,
        is_delayed: isDelayed,
        ainda_na_origem: aindaNaOrigemAtrasado || undefined,
        day_label: 'hoje',
        display_text: displayText,
        vehicle_id: arr.vehicle_id,
      });
    }

    return departures;
  }

  /**
   * 3. Fetch Metro de Lisboa Line Status
   */
  /**
   * Estado das linhas do Metro de Lisboa. O site do Metro às vezes demora 10 s a responder (30/12/2026) e todas as paragens do país
   * ficavam à espera dele: agora devolve-se logo o último estado conhecido e a leitura nova faz-se por trás.
   */
  public static async getMetroLisboaStatus(): Promise<Record<string, string>> {
    const now = Date.now();
    if (metroStatusCache.data && now - metroStatusCache.timestamp < ALERTS_CACHE_TTL_MS) return metroStatusCache.data;
    if (!metroStatusEmCurso) {
      metroStatusEmCurso = (async () => {
        try {
          const res = await fetch('https://app.metrolisboa.pt/status/getLinhas.php', { headers: { 'User-Agent': 'PAROU.PT/2.0' }, signal: AbortSignal.timeout(12_000) });
          if (res.ok) {
            metroStatusCache.data = (await res.json())?.resposta || {};
            metroStatusCache.lido = Date.now();
          }
        } catch { /* fica o último estado conhecido */ }
        metroStatusCache.data = metroStatusCache.data || {};
        // um estado com mais de 15 min já não se afirma
        if (Date.now() - metroStatusCache.lido > 15 * 60_000) metroStatusCache.data = {};
        metroStatusCache.timestamp = Date.now();
        return metroStatusCache.data as Record<string, string>;
      })().finally(() => { metroStatusEmCurso = null; });
    }
    if (metroStatusCache.data) return metroStatusCache.data;
    return comPrazoVeiculos(metroStatusEmCurso, 1500, {});
  }

  /**
   * 4. Merge Real-time into Departures
   * Evaluates Carris Metropolitana live arrivals, GTFS-RT delays and trip suppression,
   * Metro de Lisboa, and CP feature flag.
   */
  /**
   * Chegadas em tempo real de uma paragem STCP, com cache de 30 s por paragem.
   * Usa a API oficial da STCP e, se ela não responder, a fonte anterior (stcp.pt).
   * Em falha devolve os últimos dados bons; nunca grava um erro como «sem autocarros».
   */
  public static async getStcpArrivals(stopId: string): Promise<any[]> {
    // Só estimativas verdadeiras: sai o que é só horário (sem GPS, atraso 0). As viagens atrasadas
    // ainda na origem mantêm-se, marcadas, para se ver o atraso. Vale para todos os ecrãs que usam
    // o tempo real da STCP (Perto, paragem, linhas, favoritos).
    const brutas = await this.getStcpArrivalsBrutas(stopId);
    const agora = Math.floor(Date.now() / 1000);
    const sid = stopId.startsWith('stcp:') ? stopId : `stcp:${stopId}`;
    const saida: any[] = [];
    for (const a of brutas) {
      // A viagem acaba aqui: é uma chegada, não uma partida. Antes emprestava a hora à partida seguinte da mesma linha
      // (Campanhã, 22/12/2026: o 207 das 7:30 para a Foz aparecia às 7:34 por causa do 207 que lá acabava)
      if (a?.trip_id && viagemDoHorario(String(a.trip_id))?.ultimaParagem === sid) continue;
      if (/CANCEL/i.test(String(a?.status || ''))) { saida.push(a); continue; }
      if (soHorario(a)) continue;
      const est = horaEstimada(a, agora);
      const atraso = Number(a?.delay_minutes);
      const origem = Number.isFinite(atraso) && aindaNaOrigem({
        estEpoch: est, atrasoS: atraso * 60, agora,
        naOrigem: this.paragemDeOrigemStcp(sid, String(a?.route_short_name || '').trim(), String(a?.trip_headsign || '')),
      });
      // Os minutos contam-se agora, a partir da hora prevista: os que vinham na resposta guardada já tinham envelhecido
      const mins = (est - agora) / 60;
      saida.push(origem ? { ...a, ainda_na_origem: true, arrival_minutes: mins } : { ...a, arrival_minutes: mins });
    }
    return saida;
  }

  /** true se o último pedido a esta paragem falhou e não havia dados bons para mostrar */
  public static stcpSemTempoReal(stopId: string): boolean {
    return stcpFalhouSemReserva.has(stopId.replace(/^stcp:/, '').trim());
  }

  private static guardarStcpOk(code: string, data: any[]): any[] {
    stcpArrivalsCache.set(code, { data, timestamp: Date.now(), ok: true });
    stcpFalhouSemReserva.delete(code);
    podarMapa(stcpArrivalsCache, 2000);
    return data;
  }

  private static guardarStcpFalha(code: string, cached: { data: any[]; timestamp: number; ok: boolean } | undefined): any[] {
    if (cached?.ok && cached.data && Date.now() - cached.timestamp <= STCP_IDADE_MAXIMA_MS) {
      // Últimos dados bons: mantêm-se, sem renovar os 30 s, para se voltar a tentar já
      stcpFalhouSemReserva.delete(code);
      return cached.data;
    }
    stcpArrivalsCache.set(code, { data: [], timestamp: Date.now(), ok: false });
    stcpFalhouSemReserva.add(code);
    podarMapa(stcpArrivalsCache, 2000);
    return [];
  }

  /** Formato comum das chegadas da STCP, com a hora exata (epoch) */
  private static comoChegadaStcp(c: ChegadaStcpOficial): any {
    return {
      epoch: c.epoch,
      arrival_minutes: (c.epoch - Date.now() / 1000) / 60,
      route_short_name: c.linha,
      route_id: c.routeId,
      route_long_name: c.longa,
      route_color: corDaLinha({ feedId: 'stcp', operatorName: 'STCP', routeColor: c.cor, lineCode: c.linha }),
      trip_headsign: c.destino,
      trip_id: c.tripId ? `stcp:${c.tripId}` : '',
      delay_minutes: c.atrasoS / 60,
      status: c.cancelada ? 'CANCELLED' : '',
      com_gps: c.comGps,
    };
  }

  private static async getStcpArrivalsBrutas(stopId: string): Promise<any[]> {
    const code = stopId.replace(/^stcp:/, '').trim();
    if (!code) return [];
    // Fonte principal: as previsões da rede toda, num só ficheiro (stcpViagens.ts)
    const rede = await redeStcp();
    if (rede) {
      stcpFalhouSemReserva.delete(code);
      return chegadasNaRede(rede, code).map((c) => this.comoChegadaStcp(c));
    }
    const now = Date.now();
    const cached = stcpArrivalsCache.get(code);
    const ttl = cached?.ok === false ? STCP_ERRO_TTL_MS : STCP_CACHE_TTL_MS;
    if (cached && now - cached.timestamp < ttl) return cached.data;
    // Vários pedidos à mesma paragem ao mesmo tempo partilham uma só ida à STCP
    const emCurso = stcpPedidosEmCurso.get(code);
    if (emCurso) return emCurso;
    const pedido = comPrazoCerto((async (): Promise<any[]> => {
      try {
        const oficial = await chegadasStcpOficial(code);
        if (oficial) {
          // Mesmo formato da fonte anterior, com a hora exata (epoch) em vez de minutos
          const data = oficial.map((c) => this.comoChegadaStcp(c));
          return this.guardarStcpOk(code, data);
        }
        const res = await fetch(`https://stcp.pt/api/stops/${encodeURIComponent(code)}/realtime`, {
          headers: { 'User-Agent': 'PAROU.PT/2.0 (+https://parou.pt)', Accept: 'application/json' },
          signal: AbortSignal.timeout(STCP_TIMEOUT_MS),
        });
        if (!res.ok) return this.guardarStcpFalha(code, cached);
        const json: any = await res.json();
        // Sem fonte de tempo real: não é «não há autocarros»; tenta-se a última resposta boa
        if (json?.data_source !== 'realtime' || !Array.isArray(json?.arrivals)) return this.guardarStcpFalha(code, cached);
        return this.guardarStcpOk(code, json.arrivals.map((a: any) => (a?.trip_id && !String(a.trip_id).startsWith('stcp:') ? { ...a, trip_id: `stcp:${a.trip_id}` } : a)));
      } catch {
        return this.guardarStcpFalha(code, cached);
      }
    })(), 20_000).catch(() => this.guardarStcpFalha(code, cached)).finally(() => { stcpPedidosEmCurso.delete(code); });
    stcpPedidosEmCurso.set(code, pedido);
    return pedido;
  }

  /** Esta paragem é a primeira da viagem? (pela ordem das paragens na base; guardado por viagem) */
  private static primeiraParagemDaViagem(tripId: string, stopId: string, seq: number | undefined): boolean {
    if (!tripId) return false;
    let info = primeiraParagemCache.get(tripId);
    if (info === undefined) {
      try {
        const r = getDatabase().prepare(
          'SELECT stop_id AS s, stop_sequence AS q FROM stop_times WHERE trip_id = ? ORDER BY stop_sequence LIMIT 1'
        ).get(tripId) as { s: string; q: number } | undefined;
        info = r ? { stopId: r.s, seq: r.q } : null;
      } catch {
        info = null;
      }
      primeiraParagemCache.set(tripId, info);
      podarMapa(primeiraParagemCache, 5000);
    }
    if (!info) return false;
    // pela ordem quando a há (numa linha circular a 1.ª paragem também é a última)
    return seq !== undefined && seq !== null ? seq === info.seq : info.stopId === stopId;
  }

  /** A paragem é o início da linha (no sentido com este destino)? Guardado por paragem, linha e destino. */
  private static paragemDeOrigemStcp(stopId: string, linha: string, destino: string): boolean {
    const chave = `${stopId}|${linha}|${destino}`;
    const guardado = origemStcpCache.get(chave);
    if (guardado !== undefined) return guardado;
    let origem = false;
    try {
      const db = getDatabase();
      const viagens = db.prepare(`
        SELECT st.trip_id AS trip_id, st.stop_sequence AS seq, t.trip_headsign AS destino
        FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id JOIN routes r ON r.route_id = t.route_id
        WHERE st.stop_id = ? AND r.route_short_name = ? LIMIT 12`).all(stopId, linha) as { trip_id: string; seq: number; destino: string }[];
      const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const doSentido = destino ? viagens.filter((v) => norm(v.destino || '') === norm(destino)) : [];
      const amostra = (doSentido.length ? doSentido : viagens).slice(0, 3);
      const primeira = db.prepare('SELECT MIN(stop_sequence) AS m FROM stop_times WHERE trip_id = ?');
      const naOrigem = amostra.filter((v) => (primeira.get(v.trip_id) as { m: number } | undefined)?.m === v.seq).length;
      origem = amostra.length > 0 && naOrigem * 2 > amostra.length;
    } catch {
      origem = false;
    }
    origemStcpCache.set(chave, origem);
    podarMapa(origemStcpCache, 3000);
    return origem;
  }

  public static async mergeRealtimeData(
    departures: LiveDeparture[],
    stop: UnifiedStop,
    nowEpochSecs: number
  ): Promise<LiveDeparture[]> {
    const result: LiveDeparture[] = [];

    // Metro de Lisboa real-time state check
    const metroStatus: Record<string, string> = departures.some((d) => d.feed_id === 'metro_lisboa') ? await this.getMetroLisboaStatus() : {};

    // STCP em tempo real: cada chegada com GPS substitui a partida programada da mesma linha
    // mais próxima (até 6 min); as que não têm correspondência entram como partidas novas.
    const stcpTempoReal = new Map<LiveDeparture, { estEpoch: number; vehicleId?: string; cancelada: boolean; porGps: boolean; aindaNaOrigem: boolean }>();
    const stcpNovas: LiveDeparture[] = [];
    const paragensStcp = paragensStcpDoGrupo(stop.member_stop_ids);
    const rede = paragensStcp.length ? await redeStcp() : null;
    const stcpSuprimidas = rede?.suprimidas;
    if (rede) anotarLinhas('stcp', rede, (function* () { for (const v of rede.viagens.values()) if (comPosicao(v)) yield v.routeId; })());
    // UNIR e os outros operadores da plataforma da TML: as mesmas previsões do cálculo de percursos
    const previsoes = new Map<string, Awaited<ReturnType<typeof viagensTml>>>();
    for (const feed of new Set(departures.map((d) => d.feed_id))) if (feed === 'unir' || FEEDS_OUTROS_TML.has(feed)) previsoes.set(feed, await viagensTml(feed, 1500));
    const listasStcp = await Promise.all(paragensStcp.map(async (sid) => ({ sid, chegadas: await this.getStcpArrivals(sid) })));
    for (const { sid, chegadas } of listasStcp) {
      for (const a of chegadas) {
        // API oficial: hora exata (epoch); fonte anterior: hora estimada ou minutos até à chegada
        const estEpoch = horaEstimada(a, nowEpochSecs);
        const mins = (estEpoch - nowEpochSecs) / 60;
        const linha = String(a.route_short_name || '').trim();
        if (!linha) continue;
        const cancelada = /CANCEL/i.test(String(a.status || ''));
        const atrasoMin = Number(a.delay_minutes);
        const progEpoch = Number.isFinite(atrasoMin) ? estEpoch - Math.round(atrasoMin * 60) : estEpoch;
        const naOrigemAtrasado = !cancelada && (Boolean(a.ainda_na_origem) || aindaNaOrigem({
          estEpoch, atrasoS: estEpoch - progEpoch, agora: nowEpochSecs,
          naOrigem: this.paragemDeOrigemStcp(sid, linha, String(a.trip_headsign || '')),
        }));
        if (!Number.isFinite(mins) || mins > 180) continue;
        if (mins < -0.5 && !naOrigemAtrasado) continue;
        // Só o horário (sem GPS, atraso 0): fica a partida programada, não é tempo real
        if (!cancelada && soHorario(a)) continue;
        // Daqui a mais de 45 min e sem atraso nenhum: é a hora do horário, não uma previsão do GPS (não se chama «em direto»)
        if (!cancelada && mins > 45 && Math.abs(Number(a.delay_minutes) || 0) < 1) continue;
        const porGps = a.com_gps !== false;
        // Mesma viagem (identificador igual). Só quando o horário não conhece a viagem é que se procura a partida da mesma
        // linha, para o mesmo destino, com a hora mais próxima (até 6 min): uma viagem conhecida nunca toma o lugar de outra
        let melhor: LiveDeparture | null = a.trip_id
          ? departures.find((d) => d.feed_id === 'stcp' && d.trip_id === a.trip_id && d.stop_id === sid && !stcpTempoReal.has(d)) || null
          : null;
        let melhorDif = 6 * 60 + 1;
        if (!melhor && !(a.trip_id && viagemDoHorario(String(a.trip_id)))) {
          for (const d of departures) {
            if (d.feed_id !== 'stcp' || stcpTempoReal.has(d)) continue;
            if (!mesmoDestino(d.headsign, a.trip_headsign)) continue;
            if (String(d.route_short_name || '').trim().toUpperCase() !== linha.toUpperCase()) continue;
            const dif = Math.abs(d.dep_epoch_secs - progEpoch);
            if (dif < melhorDif) { melhor = d; melhorDif = dif; }
          }
        }
        if (melhor) {
          stcpTempoReal.set(melhor, { estEpoch, vehicleId: a.vehicle_id || undefined, cancelada, porGps, aindaNaOrigem: naOrigemAtrasado });
        } else if (!cancelada) {
          if (a.trip_id && eChegadaAoPosteSeguinteDoMesmoSitio(String(a.trip_id), sid)) continue;
          const atraso = estEpoch - progEpoch;
          // Sem partida do horário para juntar e com um atraso enorme (200+ min apareciam em São Bento): é uma previsão
          // estragada da API, não um autocarro. Mais de 60 min de atraso ou de adianto não se mostra.
          if (Math.abs(atraso) > 60 * 60) continue;
          const vistoEpoch = naOrigemAtrasado ? Math.max(estEpoch, nowEpochSecs) : estEpoch;
          stcpNovas.push({
            trip_id: String(a.trip_id || `stcp-rt:${linha}:${estEpoch}`),
            route_id: `stcp:${a.route_id || linha}`,
            route_short_name: linha,
            route_long_name: a.route_long_name || '',
            route_type: 3,
            route_color: corDaLinha({ feedId: 'stcp', operatorName: 'STCP', routeColor: a.route_color, lineCode: linha }),
            headsign: a.trip_headsign || '',
            operator_name: 'STCP (Porto)',
            feed_id: 'stcp',
            stop_id: sid,
            stop_sequence: 0,
            scheduled_time: DateTime.fromSeconds(progEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm'),
            scheduled_time_iso: DateTime.fromSeconds(progEpoch, { zone: 'Europe/Lisbon' }).toISO() || '',
            scheduled_seconds: 0,
            dep_epoch_secs: progEpoch,
            realtime_time: DateTime.fromSeconds(naOrigemAtrasado ? progEpoch : estEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm'),
            realtime_epoch_secs: vistoEpoch,
            state: 'TEMPO REAL',
            state_reason: naOrigemAtrasado
              ? `Atraso de ${Math.round(atraso / 60)} min · ainda não saiu da origem`
              : motivoStcp(atraso, porGps),
            delay_seconds: atraso,
            is_realtime: true,
            is_delayed: atraso > 90 || naOrigemAtrasado,
            ainda_na_origem: naOrigemAtrasado || undefined,
            display_text: '',
            vehicle_id: a.vehicle_id || undefined,
          } as LiveDeparture);
        }
      }
    }

    // TUB (Braga): previsões por viagem e paragem (só se esta paragem tem partidas da TUB)
    const tubViagens = departures.some((d) => d.feed_id === 'tub_braga') ? await viagensTub(1000) : null;
    // Carris (Lisboa): atraso de cada viagem em curso, pela posição do veículo
    const carrisViagens = departures.some((d) => d.feed_id === 'carris') ? await comPrazoVeiculos(viagensCarris(), 2500, null) : null;

    // CP: atrasos do quadro público da estação, só quando o número do comboio casa com a viagem do horário.
    const quadroCp = departures.some((d) => d.feed_id === 'cp')
      ? await comPrazoVeiculos(quadroEstacaoCp(stop.member_stop_ids.find((id) => id.startsWith('cp:')) || stop.id), 4500, [])
      : [];
    // Só se o ficheiro das previsões falhou: estas horas são as do operador sem a correção (previsaoTml.ts)
    const etasHf = departures.some((d) => d.feed_id === 'horarios_funchal') && !previsoes.get('horarios_funchal')
      ? await comPrazoVeiculos(etasHorariosFunchal(), 6000, [])
      : [];

    // Group departures by feed
    for (const dep of departures) {
      let mergedDep = { ...dep };

      // Case A: Carris Metropolitana
      if (dep.feed_id === 'carris_metropolitana' || dep.stop_id.startsWith('cm:')) {
        const arrivals = await this.getCarrisMetropolitanaArrivals(dep.stop_id);

        // Find matching live arrival by pattern/line/trip/headsign
        const liveMatch = arrivals.find((arr) => {
          // Observed arrival means already passed -> ignore (Rule 3)
          if (arr.observed_arrival || arr.observed_arrival_unix) return false;

          // Match by line or pattern
          const linhaArr = semVersaoCM(arr.line_id || arr.route_id);
          const lineMatch = Boolean(linhaArr) && (dep.route_short_name === linhaArr || dep.route_id === `cm:${linhaArr}` || dep.route_id.endsWith(`:${linhaArr}`));
          const horaArr = String(arr.scheduled_arrival || '').replace(/^24:/, '00:').slice(0, 5);
          const timeMatch = Boolean(horaArr) && horaArr === dep.scheduled_time.slice(0, 5);
          return lineMatch && (timeMatch || !dep.scheduled_time);
        });

        if (liveMatch) {
          // Check if CANCELED or SKIPPED
          if (liveMatch.schedule_relationship === 'CANCELED' || liveMatch.schedule_relationship === 'SKIPPED') {
            mergedDep.state = 'SUPRIMIDO';
            mergedDep.state_reason = 'Viagem suprimida pelo operador em tempo real';
            mergedDep.is_realtime = true;
          } else if (liveMatch.estimated_arrival_unix || liveMatch.estimated_arrival) {
            // Check data age: if older than 2 minutes (120 s), fallback to PROGRAMADO (Rule 3)
            const estEpoch = liveMatch.estimated_arrival_unix 
              ? liveMatch.estimated_arrival_unix 
              : Math.floor(DateTime.fromISO(liveMatch.estimated_arrival, { zone: 'Europe/Lisbon' }).toSeconds());

            const feedTime = liveMatch.timestamp ? liveMatch.timestamp : nowEpochSecs;
            const isStale = Math.abs(nowEpochSecs - feedTime) > MAX_STALE_AGE_SECS;

            if (!isStale && estEpoch >= nowEpochSecs) {
              mergedDep.state = 'TEMPO REAL';
              mergedDep.is_realtime = true;
              mergedDep.realtime_epoch_secs = estEpoch;

              const estTimeStr = DateTime.fromSeconds(estEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
              mergedDep.realtime_time = estTimeStr;

              const delay = estEpoch - dep.dep_epoch_secs;
              mergedDep.delay_seconds = delay;
              mergedDep.is_delayed = delay > 90; // more than 1.5 min late
              mergedDep.state_reason = mergedDep.is_delayed
                ? `Atraso de ${Math.round(delay / 60)} min transmitido por GPS do autocarro`
                : 'Horário estimado em direto transmitido por GPS';
            } else {
              mergedDep.state = 'PROGRAMADO';
              mergedDep.state_reason = 'Sinal GPS expirado (> 2 min). A usar horário oficial programado';
            }
          }
        }
      }

      // Case A1b: viagem que a STCP diz ter suprimido
      else if (dep.feed_id === 'stcp' && stcpSuprimidas?.has(dep.trip_id.replace(/^stcp:/, ''))) {
        mergedDep.state = 'SUPRIMIDO';
        mergedDep.state_reason = 'Viagem suprimida pela STCP';
        mergedDep.is_realtime = true;
      }

      // Case A2: STCP com chegada em tempo real
      else if (dep.feed_id === 'stcp' && stcpTempoReal.has(dep)) {
        const rt = stcpTempoReal.get(dep)!;
        if (rt.cancelada) {
          mergedDep.state = 'SUPRIMIDO';
          mergedDep.state_reason = 'Viagem suprimida pela STCP';
          mergedDep.is_realtime = true;
        } else {
          const atraso = rt.estEpoch - dep.dep_epoch_secs;
          mergedDep.state = 'TEMPO REAL';
          mergedDep.is_realtime = true;
          mergedDep.realtime_epoch_secs = rt.aindaNaOrigem ? Math.max(rt.estEpoch, nowEpochSecs) : rt.estEpoch;
          mergedDep.realtime_time = DateTime.fromSeconds(rt.aindaNaOrigem ? dep.dep_epoch_secs : rt.estEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
          mergedDep.delay_seconds = atraso;
          mergedDep.is_delayed = atraso > 90 || rt.aindaNaOrigem;
          mergedDep.ainda_na_origem = rt.aindaNaOrigem || undefined;
          mergedDep.vehicle_id = rt.vehicleId;
          mergedDep.state_reason = rt.aindaNaOrigem
            ? `Atraso de ${Math.round(atraso / 60)} min · ainda não saiu da origem`
            : motivoStcp(atraso, rt.porGps);
        }
      }

      // Case A2b: STCP sem chegada em direto para esta partida: ou o autocarro já passou, ou não dá sinal
      else if (dep.feed_id === 'stcp' && rede && !viagemRepetida(dep, nowEpochSecs)) {
        const v = rede.viagens.get(dep.trip_id.replace(/^stcp:/, ''));
        if (v && estadoNaParagem(v, dep.stop_sequence, dep.dep_epoch_secs)?.tipo === 'passou') mergedDep.state = 'PASSOU';
        else if (semSinal({ noFicheiro: !!v, linhaComSinal: linhaDaSinal('stcp', dep.route_id.replace(/^stcp:/, '')), saidaDaOrigem: saidaDaOrigem(dep), agora: nowEpochSecs })) {
          mergedDep.sem_sinal = true;
          mergedDep.state_reason = 'A STCP não tem este autocarro em direto: pode não passar';
        }
      }

      // Case A2c: UNIR, MobiCascais, SIGA, CAM, Horários do Funchal e Flaviamobil, pela previsão para esta viagem e esta paragem
      else if (previsoes.get(dep.feed_id) && !viagemRepetida(dep, nowEpochSecs)) {
        const nomeOp = dep.feed_id === 'unir' ? 'pela UNIR' : 'pelo operador';
        const v = previsoes.get(dep.feed_id)!.viagens.get(dep.feed_id === 'unir' ? dep.trip_id.replace(/^unirh?:/, '') : chaveDaViagemTml(dep.feed_id, dep.trip_id));
        const e = v ? estadoNaParagem(v, dep.stop_sequence, dep.dep_epoch_secs) : null;
        if (e?.tipo === 'passou') mergedDep.state = 'PASSOU';
        else if (e?.tipo === 'suprimida') {
          mergedDep.state = 'SUPRIMIDO';
          mergedDep.is_realtime = true;
          mergedDep.state_reason = `Viagem suprimida ${nomeOp}`;
        } else if (e?.tipo === 'hora') {
          mergedDep.state = 'TEMPO REAL';
          mergedDep.is_realtime = true;
          mergedDep.realtime_epoch_secs = e.epoch;
          mergedDep.realtime_time = DateTime.fromSeconds(e.epoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
          mergedDep.delay_seconds = e.atrasoS;
          mergedDep.is_delayed = e.atrasoS > 90;
          if (e.veiculo) mergedDep.vehicle_id = e.veiculo;
          mergedDep.state_reason = e.atrasoS > 90 ? `Atraso de ${Math.round(e.atrasoS / 60)} min, previsto ${nomeOp}` : `Hora prevista em direto ${nomeOp}`;
        }
        // Sem previsão fica só o horário. Não se diz «pode não passar»: 1 em cada 4 autocarros da UNIR só começa a dar sinal mais de
        // 10 min depois de sair, e das marcadas só 6 em cada 10 não apareciam mesmo (medido a 30/12/2026; na STCP são 85%)
      }

      // Case A3: TUB com previsão em direto para esta viagem e paragem (sem previsão fica o horário, como estava)
      else if (dep.feed_id === 'tub_braga') {
        const e = tubViagens ? estimativaTub(dep, tubViagens.dados) : null;
        if (e?.tipo === 'suprimida') {
          mergedDep.state = 'SUPRIMIDO';
          mergedDep.is_realtime = true;
          mergedDep.state_reason = e.motivo === 'viagem' ? 'Viagem suprimida pela TUB' : 'A TUB indica que o autocarro não pára nesta paragem';
        } else if (e?.tipo === 'hora') {
          const atraso = e.epoch - dep.dep_epoch_secs;
          mergedDep.state = 'TEMPO REAL';
          mergedDep.is_realtime = true;
          mergedDep.realtime_epoch_secs = e.epoch;
          mergedDep.realtime_time = DateTime.fromSeconds(e.epoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
          mergedDep.delay_seconds = atraso;
          mergedDep.is_delayed = atraso > 90;
          if (e.veiculo) mergedDep.vehicle_id = e.veiculo;
          mergedDep.state_reason = motivoTub(atraso);
        }
      }

      // Case A4: Carris (Lisboa): a hora do horário mais o atraso do veículo que está a fazer esta viagem
      else if (dep.feed_id === 'carris') {
        const e = carrisViagens ? estimativaCarris(dep, carrisViagens, nowEpochSecs) : null;
        if (e) {
          const atraso = e.epoch - dep.dep_epoch_secs;
          mergedDep.state = 'TEMPO REAL';
          mergedDep.is_realtime = true;
          mergedDep.realtime_epoch_secs = e.epoch;
          mergedDep.realtime_time = DateTime.fromSeconds(e.epoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
          mergedDep.delay_seconds = atraso;
          mergedDep.is_delayed = atraso > 90;
          mergedDep.vehicle_id = e.veiculo;
          mergedDep.state_reason = atraso > 90 ? `Atraso de ${Math.round(atraso / 60)} min, pela posição GPS do veículo` : 'Hora estimada pela posição GPS do veículo';
        }
      }

      // Case B: Metro de Lisboa
      else if (dep.feed_id === 'metro_lisboa') {
        const lineKey = dep.route_short_name.toLowerCase().includes('azul')
          ? 'azul'
          : dep.route_short_name.toLowerCase().includes('amarela')
          ? 'amarela'
          : dep.route_short_name.toLowerCase().includes('verde')
          ? 'verde'
          : dep.route_short_name.toLowerCase().includes('vermelha')
          ? 'vermelha'
          : '';

        if (lineKey && metroStatus[lineKey]) {
          const statusVal = metroStatus[lineKey].trim().toLowerCase();
          if (statusVal === 'ok') {
            mergedDep.state_reason = 'Metro de Lisboa: Circulação normal';
          } else {
            mergedDep.state_reason = `Metro de Lisboa: ${metroStatus[lineKey]}`;
          }
        }
      }

      // Case C: CP (Comboios de Portugal) — atraso do quadro da estação; sem posição inventada
      else if (dep.feed_id === 'cp') {
        const atrasoMin = quadroCp.length ? atrasoCpMinutos(quadroCp, dep.trip_id, dep.scheduled_time) : null;
        if (atrasoMin !== null) {
          const atraso = atrasoMin * 60;
          const estEpoch = dep.dep_epoch_secs + atraso;
          mergedDep.state = 'TEMPO REAL';
          mergedDep.is_realtime = true;
          mergedDep.delay_seconds = atraso;
          mergedDep.is_delayed = atraso > 90;
          mergedDep.realtime_epoch_secs = estEpoch;
          mergedDep.realtime_time = DateTime.fromSeconds(estEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
          mergedDep.state_reason = atraso > 90
            ? `Atraso de ${atrasoMin} min indicado pela CP`
            : 'Hora em direto indicada pela CP';
        } else {
          mergedDep.state = 'PROGRAMADO';
          mergedDep.is_realtime = false;
          mergedDep.state_reason = 'Horário oficial programado da CP';
        }
      }

      else if (dep.feed_id === 'horarios_funchal' && etasHf.length) {
        const eta = etaParaPartida(etasHf, dep, stop.name, stop.member_stop_ids || []);
        if (eta && eta.etaEpoch >= nowEpochSecs - 30) {
          const atraso = eta.etaEpoch - dep.dep_epoch_secs;
          mergedDep.state = 'TEMPO REAL';
          mergedDep.is_realtime = true;
          mergedDep.realtime_epoch_secs = eta.etaEpoch;
          mergedDep.realtime_time = DateTime.fromSeconds(eta.etaEpoch, { zone: 'Europe/Lisbon' }).toFormat('HH:mm');
          mergedDep.delay_seconds = atraso;
          mergedDep.is_delayed = atraso > 90;
          mergedDep.state_reason = atraso > 90
            ? `Atraso de ${Math.round(atraso / 60)} min, pela previsão da TML`
            : 'Hora prevista em direto pela TML';
        }
      }

      // Atraso grande na 1.ª paragem: mostra-se na mesma, com o atraso; a hora «agora» não é uma chegada
      if (mergedDep.state === 'TEMPO REAL' && mergedDep.realtime_epoch_secs !== undefined
        && aindaNaOrigem({ estEpoch: mergedDep.realtime_epoch_secs, atrasoS: mergedDep.delay_seconds ?? 0, agora: nowEpochSecs,
          naOrigem: this.primeiraParagemDaViagem(dep.trip_id, dep.stop_id, dep.stop_sequence) })) {
        mergedDep.is_delayed = true;
        mergedDep.ainda_na_origem = true;
        mergedDep.realtime_epoch_secs = Math.max(mergedDep.realtime_epoch_secs, nowEpochSecs);
        mergedDep.realtime_time = dep.scheduled_time;
        mergedDep.state_reason = `Atraso de ${Math.round((mergedDep.delay_seconds || 0) / 60)} min · ainda não saiu da origem`;
      }

      result.push(mergedDep);
    }

    if (stcpNovas.length > 0) {
      result.push(...stcpNovas);
      const quando = (d: LiveDeparture) => (d.is_realtime && d.realtime_epoch_secs !== undefined ? d.realtime_epoch_secs : d.dep_epoch_secs);
      result.sort((a, b) => quando(a) - quando(b));
    }

    return result;
  }

  /** A paragem tem operador com tempos em direto (STCP, CM, TUB). */
  public static pedeTempoReal(stop: UnifiedStop): boolean {
    return pedeTempoReal(stop);
  }

  /** A paragem pedia tempo real e as fontes falharam, sem dados bons guardados. */
  public static tempoRealIndisponivel(stop: UnifiedStop): boolean {
    if (!pedeTempoReal(stop)) return false;
    const stcp = paragensStcpDoGrupo(stop.member_stop_ids);
    if (stcp.length > 0 && stcp.every((sid) => this.stcpSemTempoReal(sid))) return true;
    const cm = (stop.member_stop_ids || []).filter((id) => id.startsWith('cm:') || id.startsWith('cmh:'));
    if (cm.length > 0 && cm.every((id) => {
      const c = arrivalsCache.get(id.replace(/^cm:/, ''));
      return Boolean(c && c.ok === false && c.data.length === 0);
    })) return true;
    return false;
  }
}
