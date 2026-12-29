// SMTUC (Coimbra): posições GTFS-RT em JSON pela AGIT, sem chave.
//   https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles
// As viagens ainda não batem com o horário (`trip-reference-unresolved`): mostra-se a posição e a linha, sem inventar correspondência.

import type { LiveVehicle } from './realtimeEngine';
import { emPortugal, IDADE_MAXIMA_POSICAO_S, posicaoFresca } from './posicaoValida';

export const URL_POSICOES_SMTUC = 'https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles';
const TIMEOUT_MS = 5_000;
const TTL_MS = 8_000;
const ESPERA_APOS_FALHA_MS = 25_000;

export function linhaSmtuc(routeId: unknown): string {
  return String(routeId ?? '').replace(/\[[^\]]*\]/g, '').trim().slice(0, 12);
}

export function veiculosDeSmtuc(corpo: any, agoraS: number): LiveVehicle[] {
  const lista = Array.isArray(corpo?.data) ? corpo.data : Array.isArray(corpo) ? corpo : [];
  const saida: LiveVehicle[] = [];
  for (const v of lista) {
    const loc = Array.isArray(v?.locations) ? v.locations[0] : v;
    const lat = Number(loc?.lat ?? v?.latitude), lon = Number(loc?.lon ?? v?.longitude);
    if (!emPortugal(lat, lon)) continue;
    // Coimbra e arredores: uma coordenada fora disto não é um autocarro da SMTUC
    if (lat < 40.05 || lat > 40.35 || lon < -8.65 || lon > -8.20) continue;
    const observado = Date.parse(String(v?.observedAt || corpo?.source?.observedAt || ''));
    const t = Number.isFinite(observado) ? observado / 1000 : agoraS;
    if (!posicaoFresca(t, agoraS, IDADE_MAXIMA_POSICAO_S)) continue;
    const linha = linhaSmtuc(v?.routeId || v?.route_id);
    if (!linha) continue;
    const id = String(v?.vehicleId || v?.details?.label || v?.id || '').trim();
    if (!id) continue;
    const bearing = Number(v?.details?.bearing ?? v?.bearing);
    const ms = Number(v?.details?.speedMetresPerSecond);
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
      ...(v?.routeId ? { route_id: String(v.routeId) } : {}),
    });
  }
  return saida;
}

let cache: { quando: number; dados: LiveVehicle[] } = { quando: 0, dados: [] };
let emCurso: Promise<LiveVehicle[]> | null = null;
let ultimaFalha = 0;

async function pedir(): Promise<LiveVehicle[]> {
  const res = await fetch(URL_POSICOES_SMTUC, {
    headers: { 'User-Agent': 'PAROU.PT/2.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return veiculosDeSmtuc(await res.json(), Date.now() / 1000);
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
    return dados;
  }).catch((e) => {
    ultimaFalha = Date.now();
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
