// Posições em direto da plataforma GO da TML (organização Y4FLB) para o mapa.
// A Carris Metropolitana, a Carris e a UNIR já entram pelos feeds diretos: aqui só entram os outros operadores
// com posições frescas (Metro de Lisboa, MobiCascais, Fertagus, Transtejo/Soflusa, Horários do Funchal, CAM, SIGA, e
// qualquer outro que a TML passe a publicar). Um pedido partilhado, com prazo; se falhar, o mapa fica com os outros.

import type { LiveVehicle } from './realtimeEngine';
import { ORGANIZACAO_TML, UNIR_AGENCIES_INFO } from './tmlGoHubService';
import { corDaLinha } from '../data/coresOperadores';
import { emPortugal, epochDeTml, IDADE_MAXIMA_POSICAO_S, posicaoFresca, semPrefixoTml } from './posicaoValida';
import { pedirJsonLive } from './pedidoLive';
import { marcarFonteErro, marcarFonteOk } from './estadoFonteLive';

const URL_POSICOES = `https://go.tmlmobilidade.pt/hub/api/v1/${ORGANIZACAO_TML}/vehicles/positions`;
const TIMEOUT_MS = 5_000;
const TTL_MS = 6_000;
const ESPERA_APOS_FALHA_MS = 20_000;

/** Operadores que o mapa já lê noutro sítio: não se duplicam. */
const JA_NO_MAPA = new Set([
  'LA77N', 'BNA17', 'YA15B', 'A2L1N', // Carris Metropolitana
  'IA9T6', // Carris
  ...Object.keys(UNIR_AGENCIES_INFO),
]);

export interface OperadorTmlMapa {
  agencyId: string;
  operator: string;
  op: string;
  feedId: string;
}

export const OPERADORES_TML_MAPA: Record<string, OperadorTmlMapa> = {
  IA2N9: { agencyId: 'IA2N9', operator: 'Metro de Lisboa', op: 'ml', feedId: 'metro_lisboa' },
  HF16N: { agencyId: 'HF16N', operator: 'MobiCascais', op: 'mobi', feedId: 'mdb-1272' },
  LTP61: { agencyId: 'LTP61', operator: 'Transtejo Soflusa', op: 'ttsl', feedId: 'transtejo_soflusa' },
  '7NTB1': { agencyId: '7NTB1', operator: 'Fertagus', op: 'fertagus', feedId: 'fertagus' },
  '4R614': { agencyId: '4R614', operator: 'SIGA Rodoeste', op: 'siga', feedId: 'siga_rodoeste' },
  GFQYB: { agencyId: 'GFQYB', operator: 'CAM', op: 'cam', feedId: 'cam_madeira' },
  REUCE: { agencyId: 'REUCE', operator: 'Horários do Funchal', op: 'hf', feedId: 'horarios_funchal' },
  A3H3M: { agencyId: 'A3H3M', operator: 'TCB', op: 'tcb', feedId: 'tcb_barreiro' },
  KB1F6: { agencyId: 'KB1F6', operator: 'Metro Sul do Tejo', op: 'mts', feedId: 'mts' },
  ZVBA1: { agencyId: 'ZVBA1', operator: 'Scotturb', op: 'scotturb', feedId: 'scotturb' },
  N18KL: { agencyId: 'N18KL', operator: 'CP', op: 'cp', feedId: 'cp' },
};

export function operadorTml(agencyId: string): OperadorTmlMapa | null {
  if (!agencyId || JA_NO_MAPA.has(agencyId)) return null;
  return OPERADORES_TML_MAPA[agencyId] || null;
}

export function linhaTml(v: { route_short_name?: unknown; route_id?: unknown }, op: string): string {
  const curto = semPrefixoTml(v.route_short_name);
  if (curto) return curto.slice(0, 12);
  const rota = semPrefixoTml(v.route_id).replace(/_.*$/, '');
  if (op === 'fertagus') return 'Fertagus';
  return (rota || '').slice(0, 12);
}

export function veiculoDeTml(v: any, agoraS: number): LiveVehicle | null {
  const agencyId = String(v?.agency_id || '');
  const meta = operadorTml(agencyId);
  if (!meta) return null;
  // CP na TML: a 28/12/2026 a lista vinha vazia; mesmo que venha, não se inventa posição a partir de ETA.
  if (meta.op === 'cp') return null;
  const lat = Number(v?.latitude), lon = Number(v?.longitude);
  if (!emPortugal(lat, lon)) return null;
  const t = epochDeTml(v, agoraS);
  if (!posicaoFresca(t, agoraS, IDADE_MAXIMA_POSICAO_S)) return null;
  const linha = linhaTml(v, meta.op);
  if (!linha) return null;
  const veiculo = semPrefixoTml(v.vehicle_id || v._id);
  if (!veiculo) return null;
  const speed = Number(v.speed);
  const bearing = Number(v.bearing);
  const trip = semPrefixoTml(v.trip_id);
  const route = semPrefixoTml(v.route_id);
  return {
    id: `${meta.op}:${veiculo}`,
    line_id: linha,
    operator: meta.operator,
    lat,
    lon,
    ...(Number.isFinite(bearing) ? { bearing } : {}),
    ...(Number.isFinite(speed) && speed >= 0 && speed <= 140 ? { speed } : {}),
    timestamp: Math.round(t),
    ...(trip ? { trip_id: trip } : {}),
    ...(route ? { route_id: route } : {}),
  };
}

let cache: { quando: number; dados: LiveVehicle[] } = { quando: 0, dados: [] };
let emCurso: Promise<LiveVehicle[]> | null = null;
let ultimaFalha = 0;

async function pedir(): Promise<LiveVehicle[]> {
  const agoraS = Date.now() / 1000;
  const corpo = await pedirJsonLive(URL_POSICOES, { timeoutMs: TIMEOUT_MS, tentativas: 2 }) as { data?: any[] } | any[];
  const lista = Array.isArray(corpo) ? corpo : Array.isArray(corpo?.data) ? corpo.data : [];
  const saida: LiveVehicle[] = [];
  for (const v of lista) {
    const veic = veiculoDeTml(v, agoraS);
    if (veic) saida.push(veic);
  }
  return saida;
}

export async function veiculosTmlMapa(): Promise<LiveVehicle[]> {
  const agora = Date.now();
  if (agora - cache.quando < TTL_MS) return cache.dados;
  if (agora - ultimaFalha < ESPERA_APOS_FALHA_MS && cache.dados.length) return cache.dados;
  emCurso ??= pedir().then((dados) => {
    cache = { quando: Date.now(), dados };
    ultimaFalha = 0;
    marcarFonteOk('tml', dados.length);
    return dados;
  }).catch((e) => {
    ultimaFalha = Date.now();
    marcarFonteErro('tml', e);
    if (Date.now() - (cache.quando || 0) > 10 * 60_000) console.warn('[TML mapa] Posições indisponíveis:', e?.message || e);
    return cache.dados.filter((v) => posicaoFresca(v.timestamp, Date.now() / 1000));
  }).finally(() => { emCurso = null; });
  return emCurso;
}

export function limparCacheTmlMapa(): void {
  cache = { quando: 0, dados: [] };
  emCurso = null;
  ultimaFalha = 0;
}

export function corDoVeiculoMapa(v: LiveVehicle): string {
  return corDaLinha({ operatorName: v.operator, lineCode: v.line_id, feedId: feedDoOperador(v.operator) });
}

export function feedDoOperador(operator: string): string | undefined {
  const n = operator.toLowerCase();
  if (n.includes('metro de lisboa')) return 'metro_lisboa';
  if (n.includes('mobicascais')) return 'mdb-1272';
  if (n.includes('fertagus')) return 'fertagus';
  if (n.includes('transtejo') || n.includes('soflusa')) return 'transtejo_soflusa';
  if (n.includes('horários do funchal') || n.includes('horarios do funchal')) return 'horarios_funchal';
  if (n === 'cam' || n.includes('companhia de autocarros da madeira')) return 'cam_madeira';
  if (n.includes('siga')) return 'siga_rodoeste';
  if (n.includes('smtuc')) return 'smtuc';
  if (n.includes('azores')) return 'azoresbus';
  if (n.includes('mobicab') || n.includes('castelo branco')) return 'mobicab';
  if (n === 'cp' || n.includes('comboios de portugal')) return 'cp';
  if (n.includes('carris metropolitana')) return 'carris_metropolitana';
  if (n === 'carris') return 'carris';
  if (n.includes('stcp')) return 'stcp';
  if (n.includes('unir')) return 'unir';
  if (n === 'tub') return 'tub_braga';
  return undefined;
}
