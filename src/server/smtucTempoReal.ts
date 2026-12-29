// SMTUC (Coimbra): posições GTFS-RT em JSON pela AGIT, sem chave.
//   https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles
// As viagens ainda não batem com o horário (`trip-reference-unresolved`): mostra-se a posição e a linha, sem inventar correspondência.

import type { LiveVehicle } from './realtimeEngine';
import { emPortugal, IDADE_MAXIMA_POSICAO_S, posicaoFresca } from './posicaoValida';
import { pedirJsonLive } from './pedidoLive';
import { marcarFonteErro, marcarFonteOk } from './estadoFonteLive';

export const URL_POSICOES_SMTUC = 'https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles';
export const URL_POSICOES_SMTUC_FEED = 'https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles/feed/json';
const TIMEOUT_MS = 8_000;
const TTL_MS = 8_000;
const ESPERA_APOS_FALHA_MS = 25_000;

export function linhaSmtuc(routeId: unknown): string {
  return String(routeId ?? '').replace(/\[[^\]]*\]/g, '').trim().slice(0, 12);
}

export function veiculosDeSmtuc(corpo: any, agoraS: number): LiveVehicle[] {
  const bruto = Array.isArray(corpo?.data) ? corpo.data
    : Array.isArray(corpo?.entity) ? corpo.entity.map((e: any) => e?.vehicle || e)
    : Array.isArray(corpo) ? corpo : [];
  const saida: LiveVehicle[] = [];
  for (const v of bruto) {
    const pos = v?.position || {};
    const loc = Array.isArray(v?.locations) ? v.locations[0] : v;
    const lat = Number(loc?.lat ?? pos.latitude ?? v?.latitude), lon = Number(loc?.lon ?? pos.longitude ?? v?.longitude);
    if (!emPortugal(lat, lon)) continue;
    // Coimbra e arredores: uma coordenada fora disto não é um autocarro da SMTUC
    if (lat < 40.05 || lat > 40.35 || lon < -8.65 || lon > -8.20) continue;
    const ts = Number(v?.timestamp);
    const observado = Date.parse(String(v?.observedAt || corpo?.source?.observedAt || ''));
    const t = Number.isFinite(observado) ? observado / 1000 : (Number.isFinite(ts) && ts > 1e9 ? ts : agoraS);
    if (!posicaoFresca(t, agoraS, IDADE_MAXIMA_POSICAO_S)) continue;
    const linha = linhaSmtuc(v?.routeId || v?.trip?.routeId || v?.route_id);
    if (!linha) continue;
    const id = String(v?.vehicleId || v?.vehicle?.id || v?.details?.label || v?.id || '').trim();
    if (!id) continue;
    const bearing = Number(v?.details?.bearing ?? pos.bearing ?? v?.bearing);
    const ms = Number(v?.details?.speedMetresPerSecond ?? pos.speed);
    saida.push({
      id: `smtuc:${id}`,
      line_id: linha,
      operator: 'SMTUC',
      lat,
      lon,
      ...(Number.isFinite(bearing) ? { bearing } : {}),
      ...(Number.isFinite(ms) && ms >= 0 && ms < 40 ? { speed: Math.round(ms * 3.6) } : {}),
      timestamp: Math.round(t),
      // Sem trip_id: a AGIT marca a viagem como não resolvida; não se cola a uma partida do horário.
      ...((v?.routeId || v?.trip?.routeId) ? { route_id: String(v.routeId || v.trip.routeId) } : {}),
    });
  }
  return saida;
}

let cache: { quando: number; dados: LiveVehicle[] } = { quando: 0, dados: [] };
let emCurso: Promise<LiveVehicle[]> | null = null;
let ultimaFalha = 0;

async function pedir(): Promise<LiveVehicle[]> {
  const agoraS = Date.now() / 1000;
  try {
    return veiculosDeSmtuc(await pedirJsonLive(URL_POSICOES_SMTUC, { timeoutMs: TIMEOUT_MS, tentativas: 2 }), agoraS);
  } catch (primeiro) {
    try {
      return veiculosDeSmtuc(await pedirJsonLive(URL_POSICOES_SMTUC_FEED, { timeoutMs: TIMEOUT_MS, tentativas: 2 }), agoraS);
    } catch (segundo) {
      const a = primeiro instanceof Error ? primeiro.message : String(primeiro);
      const b = segundo instanceof Error ? segundo.message : String(segundo);
      throw new Error(`SMTUC AGIT: ${a}; reserva: ${b}`);
    }
  }
}

export async function veiculosSmtuc(): Promise<LiveVehicle[]> {
  const agora = Date.now();
  if (agora - cache.quando < TTL_MS) return cache.dados;
  if (agora - ultimaFalha < ESPERA_APOS_FALHA_MS && cache.dados.length) {
    return cache.dados.filter((v) => posicaoFresca(v.timestamp, agora / 1000));
  }
  emCurso ??= pedir().then((dados) => {
    cache = { quando: Date.now(), dados };
    ultimaFalha = 0;
    marcarFonteOk('smtuc', dados.length);
    return dados;
  }).catch((e) => {
    ultimaFalha = Date.now();
    marcarFonteErro('smtuc', e);
    if (Date.now() - (cache.quando || 0) > 10 * 60_000) console.warn('[SMTUC] Posições indisponíveis:', e?.message || e);
    return cache.dados.filter((v) => posicaoFresca(v.timestamp, Date.now() / 1000));
  }).finally(() => { emCurso = null; });
  return emCurso;
}

export function limparCacheSmtuc(): void {
  cache = { quando: 0, dados: [] };
  emCurso = null;
  ultimaFalha = 0;
}
