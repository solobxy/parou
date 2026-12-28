/**
 * Chegadas da Carris Metropolitana que não se podem apanhar.
 *
 * A API v2 (`/arrivals/by_stop`) não traz `pickup_type`, e `allow_pickup` no padrão
 * vem sempre verdadeiro, inclusive no fim. O que marca o fim é a sequência: se for a
 * última do padrão, o autocarro acaba aqui. O letreiro nem sempre é o nome da paragem
 * («Lisboa (M. Pombal)» em «Marquês de Pombal (Metro) P6», sequência 29 de 29).
 * Sem o padrão, fica o letreiro quando coincide com o nome desta paragem.
 * A sequência 1 (onde se entra, também nas circulares) nunca sai por este critério.
 * Uma paragem a meio tem sequência alta mas não é a última do padrão — essa fica.
 */

import { semVersaoCM } from './codigosCM';
import { podarMapa } from './cacheLimitada';

const LIGACOES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'na', 'no', 'ao', 'para', 'por', 'via']);
/** Palavras que o letreiro acrescenta ao nome da paragem sem mudar o sítio («(Metro)», «Estação»). */
const GENERICOS = new Set(['metro', 'estacao', 'comboio', 'terminal', 'interface', 'cp']);

export function tokensParagemCM(texto: string): string[] {
  const base = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return base
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((p) => p.length > 1 && !LIGACOES.has(p) && !/^[a-z]\d{1,2}$/.test(p));
}

/** O letreiro anuncia esta paragem (é aqui que a viagem acaba), não uma paragem com um nome parecido. */
export function letreiroEEstaParagem(letreiro: string, nomeParagem: string): boolean {
  const h = tokensParagemCM(letreiro);
  const p = tokensParagemCM(nomeParagem);
  if (!h.length || !p.length) return false;
  if (h.join(' ') === p.join(' ')) return true;
  if (h.length < 2 || p.length < 2) return false;
  const H = new Set(h);
  const P = new Set(p);
  const comuns = [...H].filter((t) => P.has(t));
  if (comuns.length < 2) return false;
  const soLetreiro = [...H].filter((t) => !P.has(t));
  const soParagem = [...P].filter((t) => !H.has(t));
  return soLetreiro.every((t) => GENERICOS.has(t)) && soParagem.every((t) => GENERICOS.has(t));
}

export interface ChegadaCM {
  stop_sequence?: unknown;
  headsign?: unknown;
  trip_headsign?: unknown;
  pickup_type?: unknown;
  pattern_id?: unknown;
}

/** Última paragem de um padrão da CM. */
export interface FimDeCarreiraCM {
  lastSeq: number;
  lastStop: string;
}

/**
 * true = o autocarro só deixa passageiros (não se entra).
 * `pickup_type === 1` é explícito. Com o padrão, a última sequência desta paragem é o fim.
 * Sem o padrão, só se retira a passagem quando a sequência é depois da origem e o letreiro
 * é o nome desta paragem. Sequência 1 nunca sai por este critério.
 */
export function chegadaSemEntradaCM(
  arr: ChegadaCM,
  nomeParagem?: string | null,
  fim?: FimDeCarreiraCM | null,
  stopId?: string | null,
): boolean {
  const temPickup = arr.pickup_type !== undefined && arr.pickup_type !== null && arr.pickup_type !== '';
  if (temPickup) {
    const pickup = Number(arr.pickup_type);
    if (pickup === 1) return true;
    if (pickup === 0) return false;
  }
  const seq = Number(arr.stop_sequence);
  if (!Number.isFinite(seq) || seq <= 1) return false;
  if (fim && Number.isFinite(fim.lastSeq) && fim.lastSeq > 1) {
    const codigo = String(stopId || '').replace(/^cmh:/, '').replace(/^cm:/, '');
    const mesmaParagem = !fim.lastStop || !codigo || fim.lastStop === codigo;
    return seq >= fim.lastSeq && mesmaParagem;
  }
  const letreiro = String(arr.headsign || arr.trip_headsign || '').trim();
  const nome = String(nomeParagem || '').trim();
  if (!letreiro || !nome) return false;
  return letreiroEEstaParagem(letreiro, nome);
}

const FIM_TTL_MS = 6 * 60 * 60 * 1000;
const finsCache = new Map<string, FimDeCarreiraCM & { t: number }>();
const finsEmCurso = new Map<string, Promise<FimDeCarreiraCM | null>>();

export function limparFinsDeCarreiraCM(): void {
  finsCache.clear();
  finsEmCurso.clear();
}

async function fimDoPadrao(patternId: string): Promise<FimDeCarreiraCM | null> {
  const id = semVersaoCM(patternId);
  if (!id) return null;
  const guardado = finsCache.get(id);
  if (guardado && Date.now() - guardado.t < FIM_TTL_MS) return guardado;
  const emCurso = finsEmCurso.get(id);
  if (emCurso) return emCurso;
  const pedido = (async () => {
    try {
      const res = await fetch(`https://api.carrismetropolitana.pt/v2/patterns/${encodeURIComponent(id)}`, {
        headers: { 'User-Agent': 'PAROU.PT/2.0' },
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) return guardado || null;
      const corpo = await res.json();
      const item = Array.isArray(corpo) ? corpo[0] : corpo;
      const path = item?.path;
      if (!Array.isArray(path) || path.length < 2) return null;
      const ultima = path[path.length - 1];
      const fim: FimDeCarreiraCM & { t: number } = {
        t: Date.now(),
        lastSeq: Number(ultima?.stop_sequence) || path.length,
        lastStop: String(ultima?.stop_id || ''),
      };
      if (!Number.isFinite(fim.lastSeq) || fim.lastSeq <= 1) return null;
      finsCache.set(id, fim);
      podarMapa(finsCache, 2000);
      return fim;
    } catch {
      return guardado || null;
    } finally {
      finsEmCurso.delete(id);
    }
  })();
  finsEmCurso.set(id, pedido);
  return pedido;
}

/**
 * Fins de carreira dos padrões que, nesta paragem, já passaram a origem.
 * Só esses podem ser o fim. Falha ou prazo esgotado: o mapa fica sem essa chave
 * e o filtro volta ao letreiro, sem deitar fora uma paragem a meio.
 */
export async function carregarFinsDeCarreiraCM(arrivals: readonly ChegadaCM[]): Promise<Map<string, FimDeCarreiraCM>> {
  const ids = new Set<string>();
  for (const arr of arrivals) {
    const seq = Number(arr.stop_sequence);
    const id = String(arr.pattern_id || '');
    if (id && Number.isFinite(seq) && seq > 1) ids.add(id);
  }
  const saida = new Map<string, FimDeCarreiraCM>();
  await Promise.all([...ids].map(async (id) => {
    const fim = await fimDoPadrao(id);
    if (fim) saida.set(id, fim);
  }));
  return saida;
}

export interface ParagemCmRef {
  id: string;
  feed_ids?: readonly string[];
  member_stop_ids?: readonly string[];
}

export function eParagemCarrisMetropolitana(stop: ParagemCmRef): boolean {
  if (String(stop.id || '').startsWith('cm:') || String(stop.id || '').startsWith('cmh:')) return true;
  if ((stop.feed_ids || []).some((f) => f === 'carris_metropolitana' || f === 'cm' || f === 'cmh')) return true;
  return (stop.member_stop_ids || []).some((id) => id.startsWith('cm:') || id.startsWith('cmh:'));
}

/**
 * Paragens da Carris Metropolitana que ficam de fora das primeiras `ja` (as que o Perto
 * já pede por completo). Há um tecto: o pedido não cresce com o raio.
 */
export function paragensCmParaEnriquecer<T extends ParagemCmRef>(paragens: readonly T[], ja = 8, maximo = 12): T[] {
  const fora: T[] = [];
  const limite = Math.max(0, maximo);
  for (let i = Math.max(0, ja); i < paragens.length; i++) {
    if (!eParagemCarrisMetropolitana(paragens[i])) continue;
    fora.push(paragens[i]);
    if (fora.length >= limite) break;
  }
  return fora;
}
