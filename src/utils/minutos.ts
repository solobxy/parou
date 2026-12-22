/**
 * Minutos que faltam. Em direto arredonda-se para baixo, como a STCP e os painéis das paragens: a 4 min e 50 s diz-se
 * «4 min». Para cima, a PAROU mostrava sempre mais um minuto do que o operador, e quem confiasse perdia o autocarro.
 */
export function minutosAte(segundos: number, emDireto: boolean): number {
  const m = segundos / 60;
  if (!Number.isFinite(m)) return 0;
  return Math.max(0, emDireto ? Math.floor(m + 1e-6) : Math.round(m));
}
