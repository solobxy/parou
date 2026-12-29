// AzoresBus (São Miguel) e MobiCaB (Castelo Branco): API pública da Eleven Systems, sem chave.
//   https://azb.elevensystems.pt/api/locations
//   https://mcb.elevensystems.pt/api/locations
// O detalhe de cada veículo traz a linha. O campo `route.isActive` no detalhe vinha `false` em linhas
// que a lista `/routes?active=true` marca ativas e cujos autocarros se mexiam (28/12/2026): não se descarta por isso.
// A lista não traz hora da medida: a frescura é o próprio pedido, e uma posição parada mais de 5 min sai.

import type { LiveVehicle } from './realtimeEngine';
import { emPortugal } from './posicaoValida';
import { pedirJsonLive } from './pedidoLive';
import { marcarFonteErro, marcarFonteOk } from './estadoFonteLive';
import { EsperaFonte } from './esperaFonte';

const TIMEOUT_MS = 7_000;
const linhaPorVeiculo = new Map<string, string>();
/** Quando se leu a linha de cada veículo: só se volta a pedir o detalhe ao fim deste tempo (a lista traz as posições todas) */
const detalheLido = new Map<string, number>();
const DETALHE_MS = 3 * 60_000;
const TTL_MS = 8_000;
const PARADO_MAX_S = 300;

export interface FonteEleven {
  id: 'azb' | 'mcb';
  operator: string;
  base: string;
  caixa: { sul: number; norte: number; oeste: number; leste: number };
}

export const FONTES_ELEVEN: FonteEleven[] = [
  { id: 'azb', operator: 'AzoresBus', base: 'https://azb.elevensystems.pt/api', caixa: { sul: 37.6, norte: 37.95, oeste: -25.9, leste: -25.0 } },
  { id: 'mcb', operator: 'MobiCaB', base: 'https://mcb.elevensystems.pt/api', caixa: { sul: 39.65, norte: 40.05, oeste: -7.75, leste: -7.25 } },
];

interface Marca { lat: number; lon: number; visto: number; desde: number }
const visto = new Map<string, Marca>();

export function naCaixa(lat: number, lon: number, caixa: FonteEleven['caixa']): boolean {
  return lat >= caixa.sul && lat <= caixa.norte && lon >= caixa.oeste && lon <= caixa.leste;
}

export function linhaEleven(detalhe: any, lista?: any): string {
  const curto = String(detalhe?.route?.nameShort || lista?.route?.nameShort || '').trim();
  return curto.slice(0, 12);
}

function marcar(id: string, lat: number, lon: number, agoraS: number): number {
  const ant = visto.get(id);
  if (!ant || ant.lat !== lat || ant.lon !== lon) {
    visto.set(id, { lat, lon, visto: agoraS, desde: agoraS });
    return agoraS;
  }
  ant.visto = agoraS;
  return ant.desde;
}

export function veiculoEleven(fonte: FonteEleven, bruto: any, detalhe: any, agoraS: number): LiveVehicle | null {
  const lat = Number(bruto?.position?.lat ?? detalhe?.position?.lat);
  const lon = Number(bruto?.position?.lon ?? detalhe?.position?.lon);
  if (!emPortugal(lat, lon) || !naCaixa(lat, lon, fonte.caixa)) return null;
  const id = String(bruto?.id || '').trim();
  if (!id) return null;
  const chaveLinha = `${fonte.id}:${id}`;
  const linha = linhaEleven(detalhe, bruto) || linhaPorVeiculo.get(chaveLinha) || '';
  if (!linha) return null;
  linhaPorVeiculo.set(chaveLinha, linha);
  const desde = marcar(`${fonte.id}:${id}`, lat, lon, agoraS);
  if (agoraS - desde > PARADO_MAX_S) return null;
  const speed = Number(bruto?.speed);
  return {
    id: `${fonte.id}:${id}`,
    line_id: linha,
    operator: fonte.operator,
    lat,
    lon,
    ...(Number.isFinite(speed) && speed >= 0 && speed <= 140 ? { speed } : {}),
    timestamp: Math.round(agoraS),
  };
}

async function json(url: string): Promise<any> {
  return pedirJsonLive(url, { timeoutMs: TIMEOUT_MS, tentativas: 2 });
}

async function lerFonte(fonte: FonteEleven): Promise<LiveVehicle[]> {
  const agoraS = Date.now() / 1000;
  const lista = await json(`${fonte.base}/locations?passengerInfo=true`);
  if (!Array.isArray(lista) || lista.length === 0) return [];
  const detalhes = await Promise.all(lista.slice(0, 40).map(async (v: any) => {
    const chave = `${fonte.id}:${String(v?.id || '')}`;
    if (linhaPorVeiculo.has(chave) && Date.now() - (detalheLido.get(chave) || 0) < DETALHE_MS) return null;
    detalheLido.set(chave, Date.now());
    try { return await pedirJsonLive(`${fonte.base}/locations/${encodeURIComponent(String(v.id))}`, { timeoutMs: 4_000, tentativas: 2 }); }
    catch { return null; }
  }));
  const saida: LiveVehicle[] = [];
  for (let i = 0; i < Math.min(lista.length, 40); i++) {
    const veic = veiculoEleven(fonte, lista[i], detalhes[i], agoraS);
    if (veic) saida.push(veic);
  }
  for (const [id, m] of visto) if (agoraS - m.visto > 15 * 60) { visto.delete(id); linhaPorVeiculo.delete(id); detalheLido.delete(id); }
  return saida;
}

const caches = new Map<string, { quando: number; dados: LiveVehicle[]; espera: EsperaFonte; curso: Promise<LiveVehicle[]> | null }>();

function estado(id: string) {
  let c = caches.get(id);
  if (!c) { c = { quando: 0, dados: [], espera: new EsperaFonte(), curso: null }; caches.set(id, c); }
  return c;
}

export async function veiculosEleven(fonte: FonteEleven): Promise<LiveVehicle[]> {
  const c = estado(fonte.id);
  const agora = Date.now();
  if (agora - c.quando < TTL_MS) return c.dados;
  if (c.espera.descansa(agora)) return c.dados;
  c.curso ??= lerFonte(fonte).then((dados) => {
    c!.quando = Date.now();
    c!.dados = dados;
    c!.espera.correu();
    marcarFonteOk(fonte.id, dados.length);
    return dados;
  }).catch((e) => {
    marcarFonteErro(fonte.id, e);
    if (c!.espera.falhou(e)) console.warn(`[${fonte.operator}] Posições indisponíveis:`, e?.message || e);
    return c!.dados;
  }).finally(() => { c!.curso = null; });
  return c.curso;
}

export async function veiculosAzoresBus(): Promise<LiveVehicle[]> {
  return veiculosEleven(FONTES_ELEVEN[0]);
}
export async function veiculosMobicab(): Promise<LiveVehicle[]> {
  return veiculosEleven(FONTES_ELEVEN[1]);
}

export function limparCacheEleven(): void {
  caches.clear();
  visto.clear();
  linhaPorVeiculo.clear();
  detalheLido.clear();
}
