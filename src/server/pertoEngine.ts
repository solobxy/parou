import { 
  calculateDistanceMeters, 
  formatDistance, 
  estimateWalkingMinutes 
} from '../data/portugalTransitStopsGeo';
import { getTmlVehiclesAudited } from './tmlGoHubService';
import { getCentralAlerts } from './centralAlertsEngine';
import { StopsEngine } from './stopsEngine';
import { DepartureEngine } from './departureEngine';
import { corDaLinha } from '../data/coresOperadores';
import { RealtimeEngine } from './realtimeEngine';
import { minutosAte } from '../utils/minutos';
import { 
  NearbyStopItem, 
  NearbyVehicleItem, 
  NextDeparture, 
  TransitRouteOption, 
  RouteLeg, 
  DestinationSuggestion 
} from '../types/perto';
import { CentralAlert } from '../types/alerts';
import { getDatabase, getAllFeeds } from './db/gtfsDatabase';
import { procurarParagens, normalizarParaPesquisa } from './pesquisaParagens';
import { procurarLocais, palavrasDaPesquisa, correspondencia, pontuar, CATEGORIA_DA_PALAVRA } from './pesquisaLocais';
import { procurarMoradas, chaveRua, haMoradas } from './moradas';
import { analisarMoradaPT, geocodificarMoradaPT, procurarCodigoPostalPT } from './moradasPortugal';
import { formatTransitName } from '../utils/transitFormatter';

// ========================================================
// 1. NEARBY TRANSIT DATA (ALL REAL GTFS STOPS & LIVE VEHICLES)
// ========================================================

export async function getNearbyTransitData(
  userLat: number,
  userLon: number,
  radiusMeters: number = 500
): Promise<{
  stops: NearbyStopItem[];
  vehicles: NearbyVehicleItem[];
  alerts: CentralAlert[];
  radiusMeters: number;
  timestamp: string;
}> {
  // Always query real database stops with the exact GPS coordinates without caching
  const nearbyUnified = await StopsEngine.getNearbyUnifiedStops(userLat, userLon, radiusMeters, 1000);
  const now = new Date();

  // Enrich top stops with next departures
  const enrichedStops = await Promise.all(
    nearbyUnified.map(async (stop, idx) => {
      if (idx < 25) {
        const depResult = await DepartureEngine.nextDepartures(stop, now, 5);
        return {
          ...stop,
          departures: depResult.departures,
          status_notice: depResult.status_notice,
          has_realtime: depResult.has_realtime,
          tempo_real_indisponivel: depResult.tempo_real_indisponivel,
          ja_passaram: depResult.ja_passaram,
        };
      }
      return {
        ...stop,
        departures: [],
        status_notice: undefined,
        has_realtime: false,
      };
    })
  );

  const [liveVehicles, allAlerts] = await Promise.all([
    RealtimeEngine.getLiveVehicles().catch(() => []),
    getCentralAlerts().catch(() => []),
  ]);

  const mappedStops: NearbyStopItem[] = enrichedStops.map((stop) => {
    const distM = Math.round(calculateDistanceMeters(userLat, userLon, stop.lat, stop.lon));
    const formattedDist = distM >= 1000 ? `${(distM / 1000).toFixed(1)} km` : `${distM} m`;
    const walkMins = Math.max(1, Math.round(distM / 80));

    const rawMode = (stop.modes[0] || '').toLowerCase();
    let primaryMode = 'Autocarro';
    if (rawMode.includes('metro') || rawMode.includes('subway') || rawMode.includes('tram') || rawMode.includes('mst')) {
      primaryMode = 'Metro';
    } else if (rawMode.includes('comboio') || rawMode.includes('train') || rawMode.includes('rail') || rawMode.includes('fertagus') || rawMode.includes('cp')) {
      primaryMode = 'Comboio';
    } else if (rawMode.includes('barco') || rawMode.includes('ferry') || rawMode.includes('fluvial')) {
      primaryMode = 'Barco';
    }

    const opName = stop.operators[0] || 'Transportes';

    const nextDeps: NextDeparture[] = (stop.departures || []).map((d) => ({
      lineCode: d.route_short_name || d.route_id,
      lineName: d.route_long_name || d.route_short_name || '',
      lineColor: corDaLinha({ feedId: d.feed_id, operatorName: d.operator_name, routeColor: d.route_color, lineCode: d.route_short_name || d.route_id, lineName: d.route_long_name }),
      destination: d.headsign || 'Terminal',
      operatorName: d.operator_name || opName,
      operatorId: d.feed_id,
      // Para abrir o percurso da linha (paragens por ordem) ao tocar na partida
      tripId: d.trip_id,
      routeId: d.route_id,
      stopId: d.stop_id,
      transportMode: primaryMode as any,
      departureTime: d.display_text,
      displayText: d.display_text,
      scheduledTime: d.scheduled_time,
      etaMinutes: minutosAte((d.is_realtime && d.realtime_epoch_secs ? d.realtime_epoch_secs : d.dep_epoch_secs) - Date.now() / 1000, Boolean(d.is_realtime && d.realtime_epoch_secs)),
      departureMinutes: minutosAte((d.is_realtime && d.realtime_epoch_secs ? d.realtime_epoch_secs : d.dep_epoch_secs) - Date.now() / 1000, Boolean(d.is_realtime && d.realtime_epoch_secs)),
      isRealtime: d.state === 'TEMPO REAL',
      state: d.state,
      statusDescription: d.state_reason || d.state,
      isDelayed: d.is_delayed,
      aviso_horario: d.aviso_horario,
      ...(d.mesma_hora_que ? { mesmaHoraQue: d.mesma_hora_que } : {}),
      dep_epoch_secs: d.dep_epoch_secs,
      realtime_epoch_secs: d.realtime_epoch_secs,
      ...(d.is_realtime && typeof d.delay_seconds === 'number' ? { delaySeconds: d.delay_seconds } : {}),
      ...(d.ainda_na_origem ? { aindaNaOrigem: true } : {}),
      ...(d.sem_sinal ? { semSinal: true } : {}),
    }));

    const lines = (stop.lines && stop.lines.length > 0)
      ? stop.lines.map((l) => ({
          code: l.route_short_name || l.route_id,
          name: l.route_long_name || l.route_short_name,
          color: corDaLinha({ feedId: l.feed_id, operatorName: l.operator_name, routeColor: l.route_color, lineCode: l.route_short_name || l.route_id, lineName: l.route_long_name }),
          destination: '',
        }))
      : nextDeps.map((d) => ({
          code: d.lineCode,
          name: d.lineName,
          color: d.lineColor,
          destination: d.destination,
        }));

    return {
      id: stop.id,
      name: stop.name,
      operatorId: stop.feed_ids[0] || 'transportes',
      operatorName: opName,
      transportMode: primaryMode as any,
      latitude: stop.lat,
      longitude: stop.lon,
      locality: stop.parent_station ? 'Interface Multimodal' : 'Portugal',
      district: 'Portugal',
      distanceMeters: distM,
      formattedDistance: formattedDist,
      walkingMinutes: walkMins,
      lines: lines,
      nextDepartures: nextDeps,
      activeAlerts: [],
      departures: stop.departures || [],
      status_notice: stop.status_notice,
      has_realtime: stop.has_realtime,
      tempo_real_indisponivel: (stop as any).tempo_real_indisponivel,
      ...((stop as any).ja_passaram ? { jaPassaram: (stop as any).ja_passaram } : {}),
    };
  });

  // Filter vehicles within proximity
  const vehicleRadius = Math.max(radiusMeters, 4000);
  const nearbyVehiclesList: NearbyVehicleItem[] = [];

  for (const v of liveVehicles) {
    if (!v.lat || !v.lon) continue;
    const vDist = Math.round(calculateDistanceMeters(userLat, userLon, v.lat, v.lon));
    if (vDist <= vehicleRadius) {
      nearbyVehiclesList.push({
        id: v.id,
        vehicleId: v.id,
        agencyId: v.operator.toLowerCase().replace(/\s+/g, '_'),
        agencyName: v.operator,
        lineCode: v.line_id || 'BUS',
        lineName: `Carreira ${v.line_id}`,
        lineColor: corDaLinha({ operatorName: v.operator, lineCode: v.line_id }),
        latitude: v.lat,
        longitude: v.lon,
        distanceMeters: vDist,
        formattedDistance: vDist >= 1000 ? `${(vDist / 1000).toFixed(1)} km` : `${vDist} m`,
        bearing: v.bearing,
        speed: v.speed,
        currentStatus: v.speed && v.speed > 5 ? 'Em circulação' : 'Parado',
        statusLabel: v.speed && v.speed > 5 ? 'Em circulação' : 'Parado',
        lastUpdated: String(v.timestamp || ''),
        isRealtime: true,
        etaDescription: 'Em direto',
        hasLiveEta: false,
      });
    }
  }

  mappedStops.sort((a, b) => a.distanceMeters - b.distanceMeters);
  nearbyVehiclesList.sort((a, b) => a.distanceMeters - b.distanceMeters);

  return {
    stops: mappedStops,
    vehicles: nearbyVehiclesList,
    alerts: allAlerts.slice(0, 10),
    radiusMeters,
    timestamp: new Date().toISOString(),
  };
}

// ========================================================
// 2. DESTINATION SEARCH / "PARA ONDE?" (FROM REAL DATABASE)
// ========================================================

export async function searchDestinationSuggestions(
  query: string,
  userLat?: number,
  userLon?: number
): Promise<DestinationSuggestion[]> {
  const cleanQ = (query || '').trim().toLowerCase();
  if (cleanQ.length < 2) return [];

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

  if (apiKey) {
    try {
      const placesUrl = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(query)}&components=country:pt&language=pt&key=${apiKey}${userLat && userLon ? `&location=${userLat},${userLon}&radius=30000` : ''}`;
      const res = await fetch(placesUrl, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = await res.json();
        if (data.predictions && Array.isArray(data.predictions)) {
          const suggestions: DestinationSuggestion[] = [];
          for (const pred of data.predictions.slice(0, 5)) {
            const geoUrl = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${pred.place_id}&fields=geometry&key=${apiKey}`;
            const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(8000) });
            if (geoRes.ok) {
              const geoData = await geoRes.json();
              if (geoData.result?.geometry?.location) {
                const lat = geoData.result.geometry.location.lat;
                const lon = geoData.result.geometry.location.lng;
                const dist = userLat && userLon ? calculateDistanceMeters(userLat, userLon, lat, lon) : undefined;
                suggestions.push({
                  id: `gplace-${pred.place_id}`,
                  title: pred.structured_formatting?.main_text || pred.description,
                  subtitle: pred.structured_formatting?.secondary_text || 'Portugal',
                  latitude: lat,
                  longitude: lon,
                  type: 'PLACE',
                  distanceFromUserMeters: dist,
                });
              }
            }
          }
          if (suggestions.length > 0) {
            return suggestions;
          }
        }
      }
    } catch (err) {
      console.warn('[PAROU Destination Search] Google Places fallback:', err);
    }
  }

  return sugestoesLocais(query, userLat, userLon);
}

/** Nome de cada tipo de local (a app traduz pelo código; este texto é para as versões antigas da app) */
export const NOME_CATEGORIA: Record<string, string> = {
  aeroporto: 'Aeroporto', centro_comercial: 'Centro comercial', grande_armazem: 'Grande armazém', supermercado: 'Supermercado',
  hospital: 'Hospital', clinica: 'Clínica', centro_saude: 'Centro de saúde', universidade: 'Universidade', faculdade: 'Faculdade',
  escola: 'Escola', estadio: 'Estádio', pavilhao: 'Pavilhão', parque: 'Parque', jardim: 'Jardim', parque_aquatico: 'Parque aquático',
  marina: 'Marina', golfe: 'Golfe', reserva: 'Reserva natural', praia: 'Praia', pico: 'Pico', cabo: 'Cabo', zoo: 'Jardim zoológico',
  parque_tematico: 'Parque temático', aquario: 'Aquário', museu: 'Museu', cultura: 'Cultura', atracao: 'Atração', miradouro: 'Miradouro',
  hotel: 'Hotel', alojamento: 'Alojamento', campismo: 'Parque de campismo', castelo: 'Castelo', palacio: 'Palácio', monumento: 'Monumento',
  teatro: 'Teatro', cinema: 'Cinema', biblioteca: 'Biblioteca', mercado: 'Mercado', camara: 'Câmara municipal', tribunal: 'Tribunal',
  policia: 'Polícia', bombeiros: 'Bombeiros', correios: 'Correios', terminal_autocarros: 'Terminal de autocarros',
  terminal_fluvial: 'Terminal fluvial', embaixada: 'Embaixada', servico_publico: 'Serviço público', igreja: 'Igreja',
  cidade: 'Cidade', vila: 'Vila', aldeia: 'Aldeia', bairro: 'Bairro', localidade: 'Localidade', ilha: 'Ilha', praca: 'Praça', rua: 'Rua',
  loja: 'Loja', estacao: 'Estação', paragem: 'Paragem', morada: 'Morada',
};
const LOCALIDADE = new Set(['cidade', 'vila', 'aldeia', 'bairro', 'localidade', 'ilha']);

/** Importância de uma paragem na pesquisa: estações de metro, comboio e barco valem mais do que uma paragem de autocarro */
function importanciaParagem(classe: string, estacao: boolean): number {
  if (classe === 'metro' || classe === 'comboio') return estacao ? 0.62 : 0.58;
  if (classe === 'barco') return 0.52;
  return estacao ? 0.3 : 0.14;
}
function classeDoFeed(modo: string, id = ''): string {
  if (id === 'metro_mondego') return 'metro'; // autocarros, mas em canal próprio e com estações
  const m = String(modo || '').toLowerCase();
  if (/autocarro|trólecar/.test(m)) return 'autocarro';
  if (m.includes('metro')) return 'metro';
  if (m.includes('comboio')) return 'comboio';
  if (m.includes('barco')) return 'barco';
  return 'autocarro';
}
let feedsCache: { t: number; m: Map<string, { nome: string; classe: string }> } | null = null;
function feedsDaPesquisa() {
  if (feedsCache && Date.now() - feedsCache.t < 10 * 60_000) return feedsCache.m;
  const m = new Map<string, { nome: string; classe: string }>();
  try {
    for (const f of getAllFeeds() as any[]) m.set(String(f.id), { nome: String(f.operator_name || f.id), classe: classeDoFeed(f.mode, String(f.id)) });
  } catch { /* base a carregar */ }
  if (m.size) feedsCache = { t: Date.now(), m };
  return m;
}
/**
 * Aeroportos: no mapa (OpenStreetMap) o ponto do aeroporto fica no meio das pistas, a 1–3 km da aerogare (Lisboa, Porto).
 * Para ir lá de transportes interessa a entrada: usa-se a paragem com "Aeroporto" no nome mais perto, a estação de metro ou
 * comboio primeiro (Lisboa e Porto: metro Aeroporto, à porta do terminal), senão a paragem de autocarro.
 */
const pontoDoAeroporto = new Map<string, { lat: number; lon: number } | null>();
function entradaDoAeroporto(chave: string, lat: number, lon: number): { lat: number; lon: number } | null {
  if (pontoDoAeroporto.has(chave)) return pontoDoAeroporto.get(chave)!;
  let melhor: { lat: number; lon: number; ordem: number } | null = null;
  try {
    const dLat = 0.036, dLon = 0.036 / Math.cos((lat * Math.PI) / 180);
    const rows = getDatabase().prepare(
      `SELECT stop_lat AS lat, stop_lon AS lon, stop_name AS nome, feed_id AS feed FROM stops
       WHERE stop_lat BETWEEN ? AND ? AND stop_lon BETWEEN ? AND ?`,
    ).all(lat - dLat, lat + dLat, lon - dLon, lon + dLon) as Array<{ lat: number; lon: number; nome: string; feed: string }>;
    const feeds = feedsDaPesquisa();
    for (const r of rows) {
      if (!/aeroporto|airport|aerogare/i.test(String(r.nome || ''))) continue;
      const d = Math.hypot((r.lat - lat) * 111_000, (r.lon - lon) * 111_000 * Math.cos((lat * Math.PI) / 180));
      if (d > 4000) continue;
      const classe = feeds.get(String(r.feed))?.classe || 'autocarro';
      // metro e comboio à frente (+10 km), depois o mais perto do ponto do aeroporto
      const ordem = d + (classe === 'metro' || classe === 'comboio' ? 0 : 10_000);
      if (!melhor || ordem < melhor.ordem) melhor = { lat: r.lat, lon: r.lon, ordem };
    }
  } catch { /* base a carregar: fica o ponto do mapa */ }
  const res = melhor ? { lat: melhor.lat, lon: melhor.lon } : null;
  if (melhor || pontoDoAeroporto.size < 200) pontoDoAeroporto.set(chave, res);
  return res;
}

/** Duas ou mais palavras, 12+ letras, todas maiúsculas (siglas curtas como IKEA ou CUF ficam como estão) */
const tudoMaiusculas = (nome: string): boolean => {
  const letras = nome.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
  return letras.length >= 12 && /\s/.test(nome.trim()) && letras === letras.toUpperCase();
};

/** A CP escreve a cidade antes do nome («Porto Campanhã», «Lisboa Oriente»); o metro da mesma estação não */
const semCidade = (norm: string) => norm.replace(/^(?:porto|lisboa) (?=\S)/, '');
const metrosEntre = (a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) =>
  Math.hypot((a.latitude - b.latitude) * 111_195, (a.longitude - b.longitude) * 111_195 * Math.cos((a.latitude * Math.PI) / 180));

const nomeOperadorCurto = (nome: string) => nome.replace(/\s*\(.*?\)\s*/g, ' ').replace(/^(?:CP\s*[–-]\s*)?Comboios de Portugal$/i, 'CP').trim();

/** Cache-Control das sugestões: o browser só guarda respostas com resultados. */
export function cacheControlDestinos(total: number): string {
  return total > 0 ? 'private, max-age=300' : 'no-store';
}

function tituloTemNumero(titulo: string, numero: string): boolean {
  if (!numero) return false;
  const n = numero.replace(/[^0-9a-z]/gi, '');
  return new RegExp(`(?:^|\\s)${n}(?:\\s|$)`, 'i').test(titulo);
}

const TERRA_PEQUENA = new Set(['bairro', 'aldeia', 'localidade']);
/**
 * Numa app de transportes, quem escreve «Campanhã» quer a estação e não o meio do bairro. Quando uma estação (comboio, metro ou
 * barco) tem o mesmo nome de uma terra, de um bairro ou de uma praça, fica logo acima; quando tem o nome de um local (Casa da Música), logo abaixo,
 * porque aí a pessoa pode querer a porta do local. A exceção é uma terra com o mesmo nome noutro sítio do país, quando fica ao lado da pessoa e a estação não
 * (quem está em Gaia e escreve «Canelas» quer a vila; mas «Sintra» é a de Sintra, não um bairro Sintra do Porto).
 */
function estacaoPrimeiro(cands: Array<DestinationSuggestion & { _pontos: number; _texto: number; _norm: string; _estacao?: boolean }>, comLocal: boolean) {
  for (const e of cands) {
    if (!e._estacao) continue;
    const nome = semCidade(e._norm);
    const serveTerraGrande = cands.some((c) => (c.category === 'cidade' || c.category === 'vila') && c._norm === nome && metrosEntre(e, c) < 10_000);
    for (const c of cands) {
      if (c._estacao || c.category === 'paragem') continue;
      const igual = c._norm === e._norm || c._norm === nome;
      const terra = LOCALIDADE.has(String(c.category));
      // «Régua» é a estação do Peso da Régua e «Alverca» a de Alverca do Ribatejo: escrito o nome certo da estação, é ela
      const terraDela = !igual && terra && e._texto === 1 && ` ${c._norm} `.includes(` ${nome} `);
      if (!igual && !terraDela) continue;
      const d = metrosEntre(e, c);
      if (terraDela && d >= 10_000) continue;
      if (terra || ((c.category === 'praca' || c.category === 'rua') && d < 1500)) {
        const pequena = TERRA_PEQUENA.has(String(c.category));
        const terraAoLado = comLocal && !(pequena && serveTerraGrande) && (c.distanceFromUserMeters ?? Infinity) < (pequena ? 5_000 : 20_000) && (e.distanceFromUserMeters ?? Infinity) > (c.distanceFromUserMeters ?? 0);
        if (d < 10_000 || !terraAoLado) e._pontos = Math.max(e._pontos, c._pontos + 0.001);
      } else if (d < 1500) e._pontos = Math.max(e._pontos, c._pontos - 0.001);
    }
  }
}

/**
 * Sugestões de destino: moradas, locais e paragens, tudo das nossas bases e sem esperar por ninguém. Só se não houver nada (ou
 * se a base de moradas ainda não estiver no servidor) se pergunta à GeoAPI.pt, ao Photon e ao Nominatim.
 */
export async function sugestoesLocais(query: string, userLat?: number, userLon?: number, max = 8): Promise<DestinationSuggestion[]> {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const comLocal = Number.isFinite(userLat) && Number.isFinite(userLon) && !(userLat === 0 && userLon === 0);
  const morada = analisarMoradaPT(q);
  const consultaParagens = morada.pareceMorada && morada.rua
    ? [morada.rua, morada.localidade].filter(Boolean).join(' ')
    : q;
  const qNorm = normalizarParaPesquisa(morada.pareceMorada && morada.rua ? morada.rua : q);
  const palavras = palavrasDaPesquisa(morada.pareceMorada && morada.rua ? morada.rua : q);
  const codigoPostal = morada.codigoPostal;

  type Cand = DestinationSuggestion & { _pontos: number; _texto: number; _norm: string; _porta?: boolean; _local?: boolean; _estacao?: boolean };
  const cands: Cand[] = [];

  const juntarLocal = (l: ReturnType<typeof procurarLocais>[number]) => {
    const nomeCat = NOME_CATEGORIA[l.cat] || '';
    if (tudoMaiusculas(l.nome)) l.nome = formatTransitName(l.nome);
    const entrada = l.cat === 'aeroporto' ? entradaDoAeroporto(`${l.nome}|${l.lat}|${l.lon}`, l.lat, l.lon) : null;
    const comPorta = Boolean(morada.numero) && (l.cat === 'rua' || l.cat === 'praca' || Boolean(l.numeroPedido));
    const title = comPorta ? `${l.nome} ${morada.numero}` : l.nome;
    cands.push({
      id: `local-${l.id}`,
      title,
      subtitle: [nomeCat, l.sitio].filter(Boolean).join(' · ') || 'Portugal',
      latitude: entrada?.lat ?? l.lat, longitude: entrada?.lon ?? l.lon,
      type: LOCALIDADE.has(l.cat) ? 'CITY' : 'PLACE',
      category: comPorta ? 'morada' : l.cat, place: l.sitio || undefined,
      distanceFromUserMeters: l.distancia !== undefined ? Math.round(l.distancia) : undefined,
      _pontos: l.pontos + (codigoPostal && l.nome === codigoPostal ? 5 : 0) + (comPorta ? 0.35 : 0),
      _texto: l.texto, _norm: normalizarParaPesquisa(title), _local: true,
    });
  };

  // 1. Moradas: ruas, números de porta e códigos postais de todo o país, na nossa base
  const moradas = procurarMoradas(q, userLat, userLon, max);
  const lida = moradas.lida;
  const temPorta = Boolean(lida?.leituras.some((l) => l.porta > 0));
  const temVia = Boolean(lida && moradas.intencao && lida.tipo);
  // «terminal 2», «escola 2,3», «linha 205»: o número não é uma porta
  const primeiraPalavra = normalizarParaPesquisa(q).split(' ')[0];
  const soTipoDeLocal = !temVia && (Boolean(CATEGORIA_DA_PALAVRA[primeiraPalavra]) || /^(terminal|linha|metro|loja|cais|porta|gare|estacao|comboio|autocarro|bus)$/.test(primeiraPalavra));
  const deMoradas: Array<{ c: Cand; rua: string }> = [];
  for (const m of moradas.itens) {
    // Quem escreve «rua… 12» ou um código postal quer essa morada; com uma palavra solta, os locais conhecidos vêm antes
    const quer = lida?.cp7 || lida?.soCodigo || (temVia && temPorta) ? 3
      : temVia ? (m.mesmoTipo && m.texto >= 0.75 ? 0.55 : -0.3)
      : temPorta && !soTipoDeLocal && m.portaCerta && m.texto >= 0.9 ? 0.7
      : m.texto < 0.9 || soTipoDeLocal ? -0.9 // só parecido com o que se escreveu
      : -0.3;
    const c: Cand = {
      id: m.id, title: m.titulo, subtitle: [NOME_CATEGORIA[m.tipo === 'codigo' ? 'morada' : m.tipo], m.sitio].filter(Boolean).join(' · '),
      latitude: m.lat, longitude: m.lon, type: m.tipo === 'localidade' ? 'CITY' : 'PLACE',
      category: m.tipo === 'codigo' ? 'morada' : m.tipo, place: m.sitio || undefined,
      ...(m.aproximada && m.tipo === 'morada' ? { approx: true } : {}),
      distanceFromUserMeters: m.distancia !== undefined ? Math.round(m.distancia) : undefined,
      _pontos: m.pontos + quer, _texto: m.texto, _norm: normalizarParaPesquisa(m.titulo), _porta: m.tipo === 'morada', _local: true,
    };
    cands.push(c);
    if (m.rua) deMoradas.push({ c, rua: chaveRua(m.rua) });
  }

  // 2. Locais e paragens na base de horários
  // Com a rua e a porta certas à frente, os locais e as paragens não acrescentam nada (e são o que demora mais)
  const moradaCerta = temVia && (temPorta || Boolean(lida?.cp7)) && (moradas.itens[0]?.texto ?? 0) >= 0.85;
  for (const l of moradaCerta || lida?.soCodigo ? [] : procurarLocais(q, userLat, userLon, 14)) {
    if (deMoradas.length && (l.cat === 'rua' || l.cat === 'praca')) {
      // A mesma rua nas duas listas: fica a das moradas (com a zona e a porta certas) e herda a importância
      const k = chaveRua(l.nome);
      const igual = deMoradas.find((x) => x.rua === k && Math.abs(x.c.latitude - l.lat) < 0.012 && Math.abs(x.c.longitude - l.lon) < 0.016);
      if (igual) { igual.c._pontos = Math.max(igual.c._pontos, l.pontos + (temPorta ? 0.35 : 0)); continue; }
      // Com número pedido, uma rua sem essa informação só atrapalha
      if (temPorta && temVia) continue;
    }
    juntarLocal(l);
  }

  const feeds = feedsDaPesquisa();
  const ferroviaria = (classe: string) => classe === 'metro' || classe === 'comboio' || classe === 'barco';
  const redesDeEstacoes = new Set([...feeds].filter(([, f]) => ferroviaria(f.classe)).map(([id]) => id));
  const grupos: Array<{ c: Cand; lat: number; lon: number; ops: string[]; classe: string }> = [];
  // As estações vão à frente: num nome comum («Aveiro») as 400 paragens mais perto não chegavam lá, e o grupo ficava com o nome de uma paragem
  const estacoes = moradaCerta ? [] : procurarParagens(consultaParagens, userLat, userLon, 80, redesDeEstacoes);
  const vistas = new Set(estacoes.map((s) => s.stop_id));
  for (const s of moradaCerta ? [] : [...estacoes, ...procurarParagens(consultaParagens, userLat, userLon, 400).filter((x) => !vistas.has(x.stop_id))]) {
    const norm = normalizarParaPesquisa(s.stop_name);
    const f = feeds.get(String(s.feed_id));
    const classe = f?.classe || 'autocarro';
    const estacao = s.location_type === 1;
    let texto = correspondencia(qNorm, palavras, norm);
    if (texto <= 0) texto = 0.4;
    const imp = importanciaParagem(classe, estacao);
    const pontos = pontuar(texto, imp, s.distancia) + (norm === qNorm ? 0.25 : 0);
    const op = nomeOperadorCurto(f?.nome || String(s.feed_id).replace(/_/g, ' ').toUpperCase());
    const g = grupos.find((x) => (x.c._norm === norm || (ferroviaria(x.classe) && ferroviaria(classe) && semCidade(x.c._norm) === semCidade(norm)))
      && Math.abs(x.lat - s.stop_lat) < 0.004 && Math.abs(x.lon - s.stop_lon) < 0.005);
    if (g) {
      if (!g.ops.includes(op)) g.ops.push(op);
      if (pontos > g.c._pontos) {
        g.c._pontos = pontos; g.classe = classe;
        // «Porto Campanhã» e «Campanhã» são a mesma estação: fica o nome mais parecido com o que se escreveu
        if (g.c._norm !== norm) Object.assign(g.c, { id: `stop-${s.stop_id}`, title: s.stop_name, latitude: s.stop_lat, longitude: s.stop_lon, _norm: norm, _texto: texto });
      }
      continue;
    }
    if (grupos.length >= 120) continue;
    grupos.push({
      lat: s.stop_lat, lon: s.stop_lon, ops: [op], classe,
      c: {
        id: `stop-${s.stop_id}`,
        title: s.stop_name,
        subtitle: '',
        latitude: s.stop_lat, longitude: s.stop_lon,
        type: estacao || ferroviaria(classe) ? 'STATION' : 'PLACE',
        category: estacao || ferroviaria(classe) ? 'estacao' : 'paragem',
        distanceFromUserMeters: comLocal && s.distancia !== undefined ? Math.round(s.distancia) : undefined,
        _pontos: pontos, _texto: texto, _norm: norm, _local: true, _estacao: ferroviaria(classe),
      },
    });
  }
  for (const g of grupos) {
    if (g.ops.length >= 2 && ferroviaria(g.classe)) g.c._pontos += 0.12;
    g.c.place = g.ops.slice(0, 3).join(' · ');
    g.c.subtitle = `${NOME_CATEGORIA[g.c.category as string]} · ${g.c.place}`;
    cands.push(g.c);
  }
  estacaoPrimeiro(cands, comLocal);

  // 3. Sem a nossa base de moradas (ou sem nada nela), pergunta-se aos serviços públicos, que demoram 1 a 3 segundos
  const perguntarFora = !haMoradas() || (cands.length === 0 && /\p{L}{3}/u.test(q));
  if (morada.codigoPostal && perguntarFora) {
    try {
      const cp = await procurarCodigoPostalPT(morada.codigoPostal, userLat, userLon, 2000);
      if (cp) {
        const title = morada.numero && cp.title && !tituloTemNumero(cp.title, morada.numero)
          ? `${cp.title} ${morada.numero}`
          : cp.title;
        cands.push({
          ...cp, title, category: 'morada',
          _pontos: pontuar(1, 0.7, cp.distanceFromUserMeters) + 5,
          _texto: 1, _norm: normalizarParaPesquisa(title), _porta: Boolean(morada.numero),
        });
      }
    } catch { /* a GeoAPI em baixo não apaga os resultados locais */ }
  }

  // Geocodificação externa quando há número de porta ou a rua local é fraca
  const ruasExactas = cands.filter((c) => c._local && c._texto >= 0.76 && (c.category === 'morada' || c.category === 'rua' || c.category === 'praca')).length;
  const locaisFracos = ruasExactas === 0;
  if (perguntarFora && (morada.comNumero || (morada.pareceMorada && locaisFracos) || (!morada.pareceMorada && cands.filter((c) => c._texto >= 0.68).length < 3))) {
    try {
      const externos = await geocodificarMoradaPT(morada, userLat, userLon, morada.comNumero ? 2800 : 1500);
      for (const [ordem, m] of externos.entries()) {
        const portaExacta = Boolean(morada.numero) && tituloTemNumero(m.title, morada.numero);
        if (portaExacta) {
          // Sobe a morada com o número pedido acima do centroide da rua local
          for (const c of cands) {
            if (c._local && (c.category === 'morada' || c.category === 'rua' || c.category === 'praca')) c._pontos -= 0.15;
          }
        }
        const mesmoSitio = cands.find((c) =>
          Math.abs(c.latitude - m.latitude) < 0.004 && Math.abs(c.longitude - m.longitude) < 0.005
          && (c._norm === normalizarParaPesquisa(m.title) || (morada.rua && normalizarParaPesquisa(c.title).includes(normalizarParaPesquisa(morada.ruaSemTipo || morada.rua)))),
        );
        if (mesmoSitio && portaExacta) {
          mesmoSitio.title = m.title;
          mesmoSitio.subtitle = m.subtitle || mesmoSitio.subtitle;
          mesmoSitio.latitude = m.latitude;
          mesmoSitio.longitude = m.longitude;
          mesmoSitio.category = 'morada';
          mesmoSitio._porta = true;
          mesmoSitio._pontos = Math.max(mesmoSitio._pontos, pontuar(0.95, 0.7, m.distanceFromUserMeters) + 1.2);
          mesmoSitio._norm = normalizarParaPesquisa(m.title);
          continue;
        }
        if (mesmoSitio && !portaExacta) continue;
        const norm = normalizarParaPesquisa(m.title);
        let texto = correspondencia(qNorm, palavras, norm);
        if (texto <= 0) texto = morada.comNumero ? 0.7 : 0.35;
        const linha = `${m.title} ${m.subtitle}`;
        const outroCodigo = Boolean(codigoPostal) && !linha.includes(codigoPostal) && !linha.includes(`${codigoPostal.slice(0, 4)}-`);
        const imp = outroCodigo ? 0.05 : portaExacta ? 0.7 : 0.2;
        cands.push({
          ...m, category: 'morada', place: m.place || m.subtitle,
          _texto: texto, _norm: norm, _porta: portaExacta,
          _pontos: pontuar(texto, imp, m.distanceFromUserMeters) + (portaExacta ? 1.4 : 0) + (codigoPostal && linha.includes(codigoPostal) ? 0.4 : 0) - ordem * 0.001,
        });
      }
    } catch { /* Photon/Nominatim em baixo: ficam os resultados locais e o CP7 */ }
  }

  // 4. Sem nada: a localidade sozinha ainda pode dar o sítio
  if (cands.length === 0 && morada.localidade) {
    for (const l of procurarLocais(morada.localidade, userLat, userLon, 5)) juntarLocal(l);
  }

  cands.sort((a, b) => b._pontos - a._pontos);
  const finais: Cand[] = [];
  // Com uma palavra solta («oriente») as ruas não enchem a lista: 3 no máximo, e as outras só se sobrar lugar
  const soltas = new Set(moradas.intencao ? [] : deMoradas.map((x) => x.c));
  const guardadas: Cand[] = [];
  let ruasSoltas = 0;
  for (const c of cands) {
    if (soltas.has(c) && ++ruasSoltas > 3) { guardadas.push(c); continue; }
    // A estação e o sítio com o mesmo nome (a Casa da Música, a cidade de Espinho) são dois destinos; o bairro colado à estação não
    if (finais.some((f) => f._norm === c._norm && Math.abs(f.latitude - c.latitude) < 0.004 && Math.abs(f.longitude - c.longitude) < 0.005
      && (Boolean(f._estacao) === Boolean(c._estacao) || TERRA_PEQUENA.has(String(c.category)) || /^(?:paragem|terminal_)/.test(String(c.category))))) continue;
    // No ecrã seriam duas linhas iguais: a pessoa não teria como escolher
    if (c.place && (c.category === 'rua' || c.category === 'praca' || c.category === 'morada') && finais.some((f) => f._norm === c._norm && f.place === c.place)) continue;
    // A mesma rua com e sem número: fica a que tem o número pedido
    if (morada.numero && finais.some((f) => f._porta && normalizarParaPesquisa(f.title).includes(normalizarParaPesquisa(morada.ruaSemTipo || morada.rua)))) {
      if (!c._porta && (c.category === 'morada' || c.category === 'rua' || c.category === 'praca')) continue;
    }
    finais.push(c);
    if (finais.length >= max) break;
  }
  if (finais.length < max && guardadas.length) finais.push(...guardadas.slice(0, max - finais.length));
  return finais.map(({ _pontos, _texto, _norm, _porta, _local, _estacao, ...resto }) => resto);
}

// (O planeador de viagens está em ./planeador.ts: percursos reais com os horários da base.)
