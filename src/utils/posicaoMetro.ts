// Onde vai cada metro agora, pelo horário (o Metro do Porto não publica a posição dos veículos). Matemática pura, para se testar.
//
// Entre duas estações o metro arranca devagar, anda e trava; em cada estação fica parado uns segundos. As horas são as do horário,
// nunca adiantadas: sai da estação no minuto marcado e chega à seguinte na hora dela.

/** Segundos parado em cada estação (o horário dá só o minuto: chega e sai no mesmo minuto) */
export const PARADO_S = 20;
/** Quanto tempo antes da hora aparece na primeira estação, e quanto fica na última */
export const ANTES_S = 60;
export const DEPOIS_S = 25;
/** Nunca menos do que isto (s) entre duas estações, mesmo que o horário lhes dê o mesmo minuto */
const MINIMO_TROCO_S = 15;

export interface TemposMetro {
  /** hora de chegada e de saída (s) em cada estação */
  chega: number[];
  sai: number[];
}

export function temposDoMetro(horas: number[]): TemposMetro {
  const chega: number[] = [], sai: number[] = [];
  for (let i = 0; i < horas.length; i++) {
    const c = i === 0 ? horas[0] - ANTES_S : Math.max(horas[i], sai[i - 1] + MINIMO_TROCO_S);
    chega.push(c);
    sai.push(i === 0 ? horas[0] : i === horas.length - 1 ? c + DEPOIS_S : c + PARADO_S);
  }
  return { chega, sai };
}

/** Arranca e trava com suavidade: 0 → 1 */
const suave = (k: number) => k * k * (3 - 2 * k);

export interface OndeVai {
  /** metros desde o princípio da linha */
  s: number;
  /** está parado nesta estação, ou ainda não saiu dela */
  parado: boolean;
  /** índice da próxima estação (ou daquela em que está parado) */
  proxima: number;
}

/** null = ainda não apareceu ou já acabou. `metros` = distância de cada estação ao princípio da linha */
export function ondeVai(t: TemposMetro, metros: number[], agora: number): OndeVai | null {
  const n = t.chega.length;
  if (!n || metros.length !== n || agora < t.chega[0] || agora >= t.sai[n - 1]) return null;
  let lo = 0, hi = n - 1; // última estação a que já chegou
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t.chega[m] <= agora) lo = m; else hi = m - 1; }
  if (agora < t.sai[lo] || lo === n - 1) return { s: metros[lo], parado: true, proxima: lo };
  const k = (agora - t.sai[lo]) / (t.chega[lo + 1] - t.sai[lo]);
  return { s: metros[lo] + (metros[lo + 1] - metros[lo]) * suave(Math.max(0, Math.min(1, k))), parado: false, proxima: lo + 1 };
}
