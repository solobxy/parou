// Tempo real da Carris (autocarros e elétricos da cidade de Lisboa). Dados abertos da própria Carris, sem chave (GTFS-Realtime):
//   https://gateway.carris.pt/gateway/gtfs/api/v2.11/GTFS/realtime/vehiclepositions
// Os códigos das viagens são os do horário (na base têm o prefixo "carris:"). A Carris não envia previsões por paragem: envia a
// posição, a paragem para onde o veículo vai e se está parado nela. Com isso e com o horário da mesma viagem calcula-se quanto leva
// de atraso, e a hora nas paragens seguintes é a do horário mais esse atraso.
//
// Regras: nada se inventa. Só conta uma posição com menos de 2 minutos, de uma viagem que existe no horário de hoje; um atraso que
// não faz sentido (mais de 6 min adiantado ou mais de 75 min atrasado) é de um veículo posto na viagem errada e ignora-se.
import { lerCampos, texto, type CampoProto } from './protobufMinimo';
import { getDatabase, registerCacheClearCallback } from './db/gtfsDatabase';
import type { LiveVehicle } from './realtimeEngine';

export const URL_POSICOES_CARRIS = 'https://gateway.carris.pt/gateway/gtfs/api/v2.11/GTFS/realtime/vehiclepositions';
export const IDADE_MAXIMA_CARRIS_S = 120;
export const ADIANTO_MAXIMO_S = 6 * 60;
export const ATRASO_MAXIMO_S = 75 * 60;
const TTL_MS = 12_000;
const ESPERA_APOS_FALHA_MS = 30_000;
const TIMEOUT_MS = 5_000;
const MAX_BYTES = 3 * 1024 * 1024;

export interface PosicaoCarris {
  veiculo: string; tripId: string; routeId: string; lat: number; lon: number; epoch: number;
  /** Ordem, na viagem, da paragem para onde vai (ou onde está) */
  sequencia: number;
  /** Está parado nessa paragem */
  parado: boolean;
}
export interface PassagemCarris { seq: number; stop: string; seg: number; lat: number; lon: number }

const num = (c?: CampoProto): number | undefined => (c && c.t !== 2 && Number.isFinite(c.num) ? c.num : undefined);

export function lerPosicoesCarris(buf: Uint8Array): PosicaoCarris[] {
  const saida: PosicaoCarris[] = [];
  for (const entidade of lerCampos(buf).filter((c) => c.n === 2 && c.bytes)) {
    try {
      const veic = lerCampos(entidade.bytes as Uint8Array).find((c) => c.n === 4 && c.bytes);
      if (!veic) continue;
      const v = lerCampos(veic.bytes as Uint8Array);
      const campo = (n: number) => v.find((c) => c.n === n && c.bytes)?.bytes;
      const pos = lerCampos(campo(2) || new Uint8Array());
      const lat = pos.find((c) => c.n === 1 && c.t === 5)?.num, lon = pos.find((c) => c.n === 2 && c.t === 5)?.num;
      if (lat === undefined || lon === undefined || !(lat > 38.5 && lat < 39 && lon > -9.5 && lon < -8.9)) continue; // Lisboa e arredores
      const viagem = lerCampos(campo(1) || new Uint8Array()), desc = lerCampos(campo(8) || new Uint8Array());
      const tripId = texto(viagem.find((c) => c.n === 1)).trim(), routeId = texto(viagem.find((c) => c.n === 5)).trim();
      const veiculo = texto(desc.find((c) => c.n === 1)).trim(), epoch = num(v.find((c) => c.n === 5 && c.t === 0));
      if (!veiculo || !tripId || !epoch || epoch < 1e9) continue;
      saida.push({ veiculo, tripId, routeId, lat, lon, epoch, sequencia: num(v.find((c) => c.n === 3 && c.t === 0)) ?? 0, parado: num(v.find((c) => c.n === 4 && c.t === 0)) === 1 });
    } catch { /* entidade estragada: passa à seguinte */ }
  }
  return saida;
}

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
function segundosDoDia(epoch: number): number {
  const [h, m, s] = fmt.format(new Date(epoch * 1000)).split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

/** Atraso (s; negativo = adiantado) do veículo face ao horário da sua viagem, ou null se não se pode saber. */
export function atrasoCarris(p: PosicaoCarris, passagens: PassagemCarris[]): number | null {
  if (passagens.length < 2 || !p.sequencia) return null;
  const i = passagens.findIndex((x) => x.seq === p.sequencia);
  if (i < 0) return null;
  let esperado: number;
  if (i === 0) esperado = passagens[0].seg; // ainda na origem
  else if (p.parado) esperado = passagens[i].seg;
  else {
    // Entre a paragem anterior e esta: a parte do caminho já feita, pela distância às duas
    const a = passagens[i - 1], b = passagens[i], cos = Math.cos((p.lat * Math.PI) / 180);
    const d = (q: { lat: number; lon: number }) => Math.hypot(q.lat - p.lat, (q.lon - p.lon) * cos);
    const da = d(a), db = d(b), f = da + db > 0 ? da / (da + db) : 1;
    esperado = a.seg + (b.seg - a.seg) * f;
  }
  let dif = (segundosDoDia(p.epoch) - esperado) % 86400;
  if (dif > 43200) dif -= 86400;
  if (dif < -43200) dif += 86400;
  // Na origem antes da hora: não está adiantado, está à espera
  if (i === 0) dif = Math.max(0, dif);
  return dif < -ADIANTO_MAXIMO_S || dif > ATRASO_MAXIMO_S ? null : Math.round(dif);
}

// ---------------------------------------------------------------- horário das viagens (base) ----------------------------------------------------------------
interface InfoViagem { linha: string; rota: string; passagens: PassagemCarris[] }
const viagens = new Map<string, InfoViagem | null>();
registerCacheClearCallback(() => { viagens.clear(); });

function infoViagem(tripId: string): InfoViagem | null {
  const guardado = viagens.get(tripId);
  if (guardado !== undefined) return guardado;
  let info: InfoViagem | null = null;
  try {
    const db = getDatabase();
    const l = db.prepare('SELECT r.route_short_name AS linha, t.route_id AS rota FROM trips t JOIN routes r ON r.route_id = t.route_id WHERE t.trip_id = ?').get(`carris:${tripId}`) as { linha: string; rota: string } | undefined;
    if (l?.linha) {
      const ps = db.prepare('SELECT st.stop_sequence AS seq, st.stop_id AS stop, st.arrival_secs AS seg, s.stop_lat AS lat, s.stop_lon AS lon FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id WHERE st.trip_id = ? ORDER BY st.stop_sequence').all(`carris:${tripId}`) as unknown as PassagemCarris[];
      info = { linha: String(l.linha), rota: String(l.rota), passagens: ps.filter((x) => Number.isFinite(Number(x.seg)) && x.seg !== null) };
    }
  } catch { return null; /* base a mudar: tenta outra vez no próximo pedido */ }
  if (viagens.size > 4000) viagens.clear();
  viagens.set(tripId, info);
  return info;
}

// ---------------------------------------------------------------- pedido partilhado ----------------------------------------------------------------
let cache: { quando: number; dados: PosicaoCarris[] } = { quando: 0, dados: [] };
let emCurso: Promise<void> | null = null;
let ultimaFalha = 0;

async function pedir(): Promise<void> {
  try {
    const r = await fetch(URL_POSICOES_CARRIS, { headers: { 'User-Agent': 'PAROU.PT/2.0 (+https://parou.pt)' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.byteLength > MAX_BYTES) throw new Error('ficheiro grande demais');
    cache = { quando: Date.now(), dados: lerPosicoesCarris(b) };
  } catch (e: any) {
    if (Date.now() - ultimaFalha > 10 * 60_000) console.warn('[Carris] Posições em direto indisponíveis:', e?.message || e);
    ultimaFalha = Date.now();
  }
}

async function posicoes(): Promise<PosicaoCarris[]> {
  const agora = Date.now();
  if (agora - cache.quando > TTL_MS && agora - ultimaFalha > ESPERA_APOS_FALHA_MS) {
    emCurso ??= pedir().finally(() => { emCurso = null; });
    await emCurso;
  }
  const limite = Date.now() / 1000 - IDADE_MAXIMA_CARRIS_S;
  return cache.dados.filter((p) => p.epoch >= limite);
}

/** Veículos da Carris em circulação, para o mapa */
export async function veiculosCarris(): Promise<LiveVehicle[]> {
  const saida: LiveVehicle[] = [];
  for (const p of await posicoes()) {
    const v = infoViagem(p.tripId);
    if (!v) continue;
    saida.push({ id: `carris:${p.veiculo}`, line_id: v.linha, operator: 'Carris', lat: p.lat, lon: p.lon, timestamp: p.epoch, trip_id: p.tripId, route_id: v.rota });
  }
  return saida;
}

export interface EmCurso { atraso: number; sequencia: number; parado: boolean; veiculo: string; passagens: PassagemCarris[] }

/** Viagens a decorrer agora, com o atraso de cada uma ("carris:<viagem>" → atraso) */
export async function viagensCarris(): Promise<Map<string, EmCurso>> {
  const saida = new Map<string, EmCurso>();
  for (const p of await posicoes()) {
    const v = infoViagem(p.tripId);
    const atraso = v ? atrasoCarris(p, v.passagens) : null;
    if (v && atraso !== null) saida.set(`carris:${p.tripId}`, { atraso, sequencia: p.sequencia, parado: p.parado, veiculo: p.veiculo, passagens: v.passagens });
  }
  return saida;
}

/** Viagem encurtada num dia especial («…~festc12d20261231», festivos.py): o veículo continua a dizer a viagem inteira. null se não for uma. */
export function viagemInteira(tripId: string): string | null {
  const m = /^([^~]+)~festc\d+d\d{8}$/.exec(tripId);
  return m ? m[1] : null; // (as partidas a mais, «~fest…h0117», são cópias a outra hora: essas não têm veículo)
}
const inicioDoPedaco = new Map<string, number>();
registerCacheClearCallback(() => { inicioDoPedaco.clear(); });
function primeiraParagem(tripId: string): number {
  let n = inicioDoPedaco.get(tripId);
  if (n === undefined) {
    try { n = Number((getDatabase().prepare('SELECT MIN(stop_sequence) AS n FROM stop_times WHERE trip_id = ?').get(tripId) as { n: number | null } | undefined)?.n ?? Infinity); } catch { return Infinity; }
    if (inicioDoPedaco.size > 4000) inicioDoPedaco.clear();
    inicioDoPedaco.set(tripId, n);
  }
  return n;
}

/** Hora prevista de uma partida: a do horário mais o atraso do veículo; null se ainda não há veículo nesta viagem ou já passou por aqui. */
export function estimativaCarris(dep: { trip_id: string; stop_id: string; dep_epoch_secs: number }, emDireto: Map<string, EmCurso>, agora: number, primeira = primeiraParagem): { epoch: number; veiculo: string } | null {
  const inteira = viagemInteira(dep.trip_id);
  const v = emDireto.get(inteira || dep.trip_id);
  // num pedaço só conta um veículo que já lá esteja: o que ainda anda do outro lado da zona cortada não chega aqui
  if (v && inteira && v.sequencia < primeira(dep.trip_id)) return null;
  if (!v || Math.abs(dep.dep_epoch_secs - agora) > 3 * 3600) return null;
  const seqs = v.passagens.filter((x) => x.stop === dep.stop_id).map((x) => x.seq);
  if (!seqs.length || Math.max(...seqs) < v.sequencia) return null;
  return { epoch: Math.max(agora, dep.dep_epoch_secs + v.atraso), veiculo: v.veiculo };
}
