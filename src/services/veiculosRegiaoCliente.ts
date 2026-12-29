// AzoresBus, MobiCaB e SMTUC: o servidor de produção não consegue ler estas fontes
// (Eleven responde 403 ao IP do centro de dados; a AGIT corta o TLS). O browser do
// utilizador pede os mesmos endereços públicos que as apps oficiais, só quando o mapa
// está nessa região. Se o pedido falhar, ficam os veículos que o servidor já enviou.

import type { VeiculoLeve } from '../types/aBordo';
import type { Caixa } from '../utils/caixaVeiculos';
import { corDaLinha } from '../data/coresOperadores';
import { emPortugal, posicaoFresca, tintaSobre } from '../server/posicaoValida';
import { veiculosDeSmtuc } from '../server/smtucTempoReal';
import type { OperadorVeiculos } from '../utils/chaveLinha';

const PRAZO_MS = 7_000;
const PARADO_MAX_S = 300;

interface FonteElevenCliente {
  id: 'azb' | 'mcb';
  op: OperadorVeiculos;
  feed: string;
  base: string;
  caixa: Caixa;
}

const FONTES: FonteElevenCliente[] = [
  { id: 'azb', op: 'azb', feed: 'azoresbus', base: 'https://azb.elevensystems.pt/api', caixa: { sul: 37.6, norte: 37.95, oeste: -25.9, leste: -25.0 } },
  { id: 'mcb', op: 'mcb', feed: 'mobicab', base: 'https://mcb.elevensystems.pt/api', caixa: { sul: 39.65, norte: 40.05, oeste: -7.75, leste: -7.25 } },
];

const CAIXA_SMTUC: Caixa = { sul: 40.05, norte: 40.35, oeste: -8.65, leste: -8.20 };

const visto = new Map<string, { lat: number; lon: number; visto: number; desde: number }>();
const linhaPorVeiculo = new Map<string, string>();
// O mapa pede de poucos em poucos segundos: a lista traz as posições, e o detalhe (que só dá a linha) lê-se de 3 em 3 minutos.
// Antes eram até 41 pedidos de cada telemóvel em cada atualização, a um operador pequeno.
const detalheLido = new Map<string, number>();
const DETALHE_MS = 3 * 60_000;
/** Última leitura de cada região: o mapa nunca espera por ela, entra na atualização seguinte */
const REGIAO_MS = 15_000;
const ESPERA_NO_MAPA_MS = 1_500;
const guardadas = new Map<string, { quando: number; dados: VeiculoLeve[]; curso: Promise<VeiculoLeve[]> | null; ate: number }>();

function regiao(id: string, ler: () => Promise<VeiculoLeve[]>): Promise<VeiculoLeve[]> {
  let g = guardadas.get(id);
  if (!g) { g = { quando: 0, dados: [], curso: null, ate: 0 }; guardadas.set(id, g); }
  const r = g;
  const agora = Date.now();
  const frescos = () => r.dados.filter((v) => posicaoFresca(v.t, Date.now() / 1000));
  if (agora - r.quando < REGIAO_MS || agora < r.ate) return Promise.resolve(frescos());
  r.curso ??= ler()
    .then((dados) => { r.dados = dados; r.quando = Date.now(); return dados; })
    // sem resposta: descansa um minuto (o mapa fica com o que o servidor enviou)
    .catch(() => { r.ate = Date.now() + 60_000; return frescos(); })
    .finally(() => { r.curso = null; });
  return Promise.race([r.curso, new Promise<VeiculoLeve[]>((ok) => { setTimeout(() => ok(frescos()), ESPERA_NO_MAPA_MS); })]);
}

export function caixasCruzam(a: Caixa, b: Caixa): boolean {
  return a.sul <= b.norte && a.norte >= b.sul && a.oeste <= b.leste && a.leste >= b.oeste;
}

export function regioesNoEcra(caixa: Caixa | undefined): { eleven: FonteElevenCliente[]; smtuc: boolean } {
  if (!caixa) return { eleven: [], smtuc: false };
  return {
    eleven: FONTES.filter((f) => caixasCruzam(caixa, f.caixa)),
    smtuc: caixasCruzam(caixa, CAIXA_SMTUC),
  };
}

function leve(op: OperadorVeiculos, feed: string, id: string, linha: string, lat: number, lon: number, t: number, extra: Partial<VeiculoLeve> = {}): VeiculoLeve {
  const cor = corDaLinha({ feedId: feed, lineCode: linha });
  return { id, op, linha, lat, lon, t, cor, tinta: tintaSobre(cor), ...extra };
}

function marcarParado(id: string, lat: number, lon: number, agoraS: number): boolean {
  const ant = visto.get(id);
  if (!ant || ant.lat !== lat || ant.lon !== lon) {
    visto.set(id, { lat, lon, visto: agoraS, desde: agoraS });
    return true;
  }
  ant.visto = agoraS;
  return agoraS - ant.desde <= PARADO_MAX_S;
}

export function veiculoElevenCliente(fonte: FonteElevenCliente, bruto: any, detalhe: any, agoraS: number): VeiculoLeve | null {
  const lat = Number(bruto?.position?.lat ?? detalhe?.position?.lat);
  const lon = Number(bruto?.position?.lon ?? detalhe?.position?.lon);
  if (!emPortugal(lat, lon)) return null;
  if (lat < fonte.caixa.sul || lat > fonte.caixa.norte || lon < fonte.caixa.oeste || lon > fonte.caixa.leste) return null;
  const id = String(bruto?.id || '').trim();
  if (!id) return null;
  const chave = `${fonte.id}:${id}`;
  const linha = String(detalhe?.route?.nameShort || bruto?.route?.nameShort || linhaPorVeiculo.get(chave) || '').trim().slice(0, 12);
  if (!linha) return null;
  linhaPorVeiculo.set(chave, linha);
  if (!marcarParado(chave, lat, lon, agoraS)) return null;
  const speed = Number(bruto?.speed);
  return leve(fonte.op, fonte.feed, chave, linha, lat, lon, Math.round(agoraS), Number.isFinite(speed) && speed >= 0 && speed <= 140 ? { vel: Math.round(speed) } : {});
}

async function json(url: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function lerEleven(fonte: FonteElevenCliente, signal: AbortSignal): Promise<VeiculoLeve[]> {
  const agoraS = Date.now() / 1000;
  const lista = await json(`${fonte.base}/locations?passengerInfo=true`, signal);
  if (!Array.isArray(lista) || lista.length === 0) return [];
  const detalhes = await Promise.all(lista.slice(0, 40).map(async (v: any) => {
    const chave = `${fonte.id}:${String(v?.id || '')}`;
    if (linhaPorVeiculo.has(chave) && Date.now() - (detalheLido.get(chave) || 0) < DETALHE_MS) return null;
    detalheLido.set(chave, Date.now());
    try { return await json(`${fonte.base}/locations/${encodeURIComponent(String(v.id))}`, signal); }
    catch { return null; }
  }));
  const saida: VeiculoLeve[] = [];
  for (let i = 0; i < Math.min(lista.length, 40); i++) {
    const veic = veiculoElevenCliente(fonte, lista[i], detalhes[i], agoraS);
    if (veic) saida.push(veic);
  }
  return saida;
}

async function lerSmtuc(signal: AbortSignal): Promise<VeiculoLeve[]> {
  const corpo = await json('https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles', signal);
  const agoraS = Date.now() / 1000;
  return veiculosDeSmtuc(corpo, agoraS)
    .filter((v) => posicaoFresca(v.timestamp, agoraS))
    .map((v) => leve('smtuc', 'smtuc', v.id, v.line_id, v.lat, v.lon, v.timestamp, {
      ...(typeof v.bearing === 'number' ? { rumo: Math.round(v.bearing) } : {}),
      ...(typeof v.speed === 'number' ? { vel: Math.round(v.speed) } : {}),
    }));
}

export async function veiculosDaRegiaoNoCliente(caixa: Caixa | undefined): Promise<VeiculoLeve[]> {
  const regioes = regioesNoEcra(caixa);
  if (!regioes.eleven.length && !regioes.smtuc) return [];
  // cada leitura tem o seu prazo e não morre quando o mapa mexe: o resultado serve na atualização seguinte
  const pedidos: Promise<VeiculoLeve[]>[] = regioes.eleven.map((f) => regiao(f.id, () => lerEleven(f, AbortSignal.timeout(PRAZO_MS))));
  if (regioes.smtuc) pedidos.push(regiao('smtuc', () => lerSmtuc(AbortSignal.timeout(PRAZO_MS))));
  return (await Promise.all(pedidos)).flat();
}

export function juntarVeiculosDoCliente(servidor: VeiculoLeve[], cliente: VeiculoLeve[], caixa?: Caixa): VeiculoLeve[] {
  if (!cliente.length) return servidor;
  const ids = new Set(servidor.map((v) => v.id));
  const extra = cliente.filter((v) => {
    if (ids.has(v.id)) return false;
    if (!caixa) return true;
    return v.lat >= caixa.sul && v.lat <= caixa.norte && v.lon >= caixa.oeste && v.lon <= caixa.leste;
  });
  return extra.length ? servidor.concat(extra) : servidor;
}
