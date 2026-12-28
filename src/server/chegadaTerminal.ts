import { getDatabase, registerCacheClearCallback } from './db/gtfsDatabase';
import { podarMapa } from './cacheLimitada';

/**
 * No fim da carreira o GTFS da STCP e da Carris põe muitas vezes dois postes do mesmo sítio:
 * um de chegada e o seguinte, a menos de 200 m, onde a viagem acaba e a volta começa.
 * A penúltima passagem não é uma partida: o autocarro só segue até ao poste terminal.
 * A origem nunca entra aqui. Um último salto para uma paragem com outro nome (Foz, Campolide
 * a 800 m, etc.) continua a ser partida.
 */
const MAX_METROS = 200;
const cache = new Map<string, boolean>();
registerCacheClearCallback(() => cache.clear());

function normalizarNome(nome: string): string {
  return String(nome || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function mesmoSitio(a: string, b: string): boolean {
  const na = normalizarNome(a), nb = normalizarNome(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const curto = na.length <= nb.length ? na : nb;
  const longo = na.length <= nb.length ? nb : na;
  return curto.length >= 5 && longo.includes(curto);
}

function metros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371000;
  const p1 = lat1 * Math.PI / 180, p2 = lat2 * Math.PI / 180;
  const dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lon2 - lon1) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

function sequenciaNaParagem(tripId: string, stopId: string, departureSecs?: number): number | null {
  const db = getDatabase();
  if (departureSecs != null && Number.isFinite(departureSecs)) {
    const exact = db.prepare(
      'SELECT stop_sequence AS seq FROM stop_times WHERE trip_id = ? AND stop_id = ? AND departure_secs = ? LIMIT 1'
    ).get(tripId, stopId, departureSecs) as { seq?: number } | undefined;
    if (exact?.seq != null) return Number(exact.seq);
  }
  const rows = db.prepare(
    'SELECT stop_sequence AS seq FROM stop_times WHERE trip_id = ? AND stop_id = ? ORDER BY stop_sequence'
  ).all(tripId, stopId) as Array<{ seq: number }>;
  if (rows.length === 1) return Number(rows[0].seq);
  return null;
}

export function eChegadaAoPosteSeguinteDoMesmoSitio(
  tripId: string,
  stopId: string,
  stopSequence?: number | null,
  departureSecs?: number | null,
): boolean {
  if (!tripId || !stopId) return false;
  const chave = `${tripId}|${stopId}|${stopSequence ?? ''}|${departureSecs ?? ''}`;
  const visto = cache.get(chave);
  if (visto !== undefined) return visto;
  let resultado = false;
  try {
    const db = getDatabase();
    const seq = stopSequence != null && Number.isFinite(Number(stopSequence)) && Number(stopSequence) > 0
      ? Number(stopSequence)
      : sequenciaNaParagem(tripId, stopId, departureSecs ?? undefined);
    if (seq == null) {
      cache.set(chave, false);
      podarMapa(cache, 8000);
      return false;
    }
    const limites = db.prepare(
      'SELECT MIN(stop_sequence) AS mn, MAX(stop_sequence) AS mx FROM stop_times WHERE trip_id = ?'
    ).get(tripId) as { mn?: number; mx?: number } | undefined;
    const mn = Number(limites?.mn), mx = Number(limites?.mx);
    // Origem, meio da carreira, ou já na última paragem: não é este caso
    if (!Number.isFinite(mn) || !Number.isFinite(mx) || seq <= mn || mx - seq !== 1) {
      cache.set(chave, false);
      podarMapa(cache, 8000);
      return false;
    }
    const aqui = db.prepare(
      `SELECT s.stop_name AS nome, s.stop_lat AS lat, s.stop_lon AS lon
       FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
       WHERE st.trip_id = ? AND st.stop_sequence = ?`
    ).get(tripId, seq) as { nome?: string; lat?: number; lon?: number } | undefined;
    const seguinte = db.prepare(
      `SELECT s.stop_name AS nome, s.stop_lat AS lat, s.stop_lon AS lon
       FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
       WHERE st.trip_id = ? AND st.stop_sequence = ?`
    ).get(tripId, seq + 1) as { nome?: string; lat?: number; lon?: number } | undefined;
    if (aqui && seguinte && mesmoSitio(String(aqui.nome || ''), String(seguinte.nome || ''))) {
      const d = metros(Number(aqui.lat), Number(aqui.lon), Number(seguinte.lat), Number(seguinte.lon));
      resultado = Number.isFinite(d) && d <= MAX_METROS;
    }
  } catch {
    resultado = false;
  }
  cache.set(chave, resultado);
  podarMapa(cache, 8000);
  return resultado;
}
