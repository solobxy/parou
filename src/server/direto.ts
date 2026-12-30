/**
 * Uma partida do horário contra o que o operador diz em direto (UNIR, STCP, MobiCascais, SIGA, CAM, Horários do Funchal e
 * Flaviamobil), para as listas de partidas.
 *
 * Porquê (avaliação de 1 estrela de 30/12/2026, motivo «Horários», depois de abrir 20 paragens da UNIR e 16 da STCP):
 *  - a UNIR tinha previsões em direto no cálculo de percursos e no mapa, mas não nas paragens: 0 de 76 partidas. Na estrada, 56% dos
 *    autocarros passavam a mais de 3 min da hora marcada, e um atrasado saía da lista à hora do horário, ainda a caminho;
 *  - 1 em cada 6 viagens da STCP e da UNIR nunca aparece em direto. Apareciam como as outras, com «3 min», e podiam não vir.
 */
import type { ViagemTub } from './tubTempoReal';

/** Um autocarro não anda 10 min adiantado nem 3 h atrasado: é o veículo posto na viagem errada */
const ADIANTO_MAXIMO_S = 10 * 60;
const ATRASO_MAXIMO_S = 3 * 3600;
const OUTRO_HORARIO_S = 10 * 60;
/**
 * Depois da hora de saída da origem, espera-se isto antes de dizer que o autocarro não dá sinal. Medido na STCP a 30/12/2026:
 * das marcadas ao fim de 6 min, 85% nunca apareceram (73% com 4 min, 59% com 2 min).
 */
export const FOLGA_SEM_SINAL_S = 6 * 60;
/** Linha «com GPS»: teve pelo menos um autocarro em direto nas últimas 26 h */
const MEMORIA_LINHA_MS = 26 * 3600_000;

export type EstadoDireto =
  | { tipo: 'hora'; epoch: number; atrasoS: number; veiculo?: string }
  | { tipo: 'passou' }
  | { tipo: 'suprimida' }
  | { tipo: 'horario' }; // está no ficheiro mas ainda sem posição: vale a hora do horário

/** A hora prevista de uma viagem na paragem de ordem `seq` (hora marcada `marcada`, em segundos desde 1970). null = não se sabe. */
export function estadoNaParagem(v: ViagemTub, seq: number, marcada: number): EstadoDireto | null {
  if (v.cancelada) return { tipo: 'suprimida' };
  if (!v.paragens.length) return null;
  let primeira = Infinity, naParagem: ViagemTub['paragens'][number] | null = null, anterior = 0;
  const hora = (p: ViagemTub['paragens'][number]) => p.partida ?? p.chegada;
  for (const p of v.paragens) {
    if (p.sequencia < primeira) primeira = p.sequencia;
    if (p.sequencia === seq) naParagem = p;
    // as horas nunca andam para trás ao longo da viagem
    if (p.sequencia < seq) anterior = Math.max(anterior, hora(p) || 0);
  }
  if (seq < primeira) {
    // Só há certeza de que já passou se o autocarro vier perto da hora: senão é a viagem de outro dia
    const h = Math.min(...v.paragens.map((p) => hora(p) || Infinity));
    return Number.isFinite(h) && h - marcada > -ADIANTO_MAXIMO_S && h - marcada < ATRASO_MAXIMO_S ? { tipo: 'passou' } : null;
  }
  if (!naParagem) return null;
  if (naParagem.saltada) return { tipo: 'suprimida' };
  const prevista = hora(naParagem);
  if (!prevista) return null;
  // A hora marcada que o operador tem para esta paragem não é a nossa: a viagem ou a ordem das paragens não é a mesma
  const doOperador = naParagem.atrasoChegada ?? naParagem.atrasoPartida ?? naParagem.atraso;
  if (doOperador !== undefined && Math.abs(prevista - doOperador - marcada) > OUTRO_HORARIO_S) return null;
  const epoch = Math.max(prevista, anterior);
  const atrasoS = epoch - marcada;
  if (atrasoS < -ADIANTO_MAXIMO_S || atrasoS > ATRASO_MAXIMO_S) return null;
  // Ainda não saiu da origem: não sai antes da hora (a previsão dava-o «5 min adiantado» por não contar com a espera), e à tabela
  // é o horário, não uma medição
  if (primeira <= 1 && atrasoS <= 30) return { tipo: 'horario' };
  return { tipo: 'hora', epoch: Math.round(epoch), atrasoS: Math.round(epoch - marcada), ...(v.veiculo ? { veiculo: v.veiculo } : {}) };
}

// ---------------------------------------------------------------------------- linhas que costumam dar sinal
const linhasVistas = new Map<string, number>();
const vistoDe = new Map<string, unknown>();

/** Anota as linhas com autocarros em direto neste ficheiro (uma vez por ficheiro) */
export function anotarLinhas(feed: string, ficheiro: unknown, linhas: Iterable<string>, agora = Date.now()): void {
  if (vistoDe.get(feed) === ficheiro) return;
  vistoDe.set(feed, ficheiro);
  for (const l of linhas) if (l) linhasVistas.set(`${feed}|${l}`, agora);
  if (linhasVistas.size > 5000) for (const [k, t] of linhasVistas) if (agora - t > MEMORIA_LINHA_MS) linhasVistas.delete(k);
}
/** Parte das viagens de cada linha que aparece em direto (coberturaGps.ts) */
const cobertura = new Map<string, Map<string, number>>();
export function definirCobertura(feed: string, porLinha: Map<string, number>): void { cobertura.set(feed, porLinha); }
export const COBERTURA_MINIMA = 0.2;

export function linhaDaSinal(feed: string, linha: string, agora = Date.now()): boolean {
  const c = cobertura.get(feed)?.get(linha);
  if (c !== undefined) return c >= COBERTURA_MINIMA;
  // Sem medição (servidor acabado de arrancar ou linha nova): vale o que se viu hoje
  const t = linhasVistas.get(`${feed}|${linha}`);
  return t !== undefined && agora - t < MEMORIA_LINHA_MS;
}

/**
 * O autocarro devia estar na estrada e o operador não o tem em direto, numa linha em que os outros aparecem: pode não vir.
 * Nas linhas quase sem GPS (603 e 605 da STCP) não se diz nada: ali falta sempre o sinal. Só se usa na STCP: na UNIR muitos autocarros
 * só começam a dar sinal a meio da viagem.
 */
export function semSinal(o: { noFicheiro: boolean; linhaComSinal: boolean; saidaDaOrigem: number | null; agora: number }): boolean {
  return !o.noFicheiro && o.linhaComSinal && o.saidaDaOrigem !== null && o.agora >= o.saidaDaOrigem + FOLGA_SEM_SINAL_S;
}

/** Só para os testes */
export function limparLinhasVistas(): void { linhasVistas.clear(); vistoDe.clear(); cobertura.clear(); }
