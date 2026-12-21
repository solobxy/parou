/** Decisões da folha que os testes conseguem verificar sem o browser. */

export function folhaDesmontaJa(reduzirMovimento: boolean): boolean {
  return reduzirMovimento;
}

/** Fecha só com um puxão claro: mais de 96 px, ou mais de 24 px a mais de 0,5 px/ms. */
export function folhaDeveFechar(deltaY: number, velocidadePxPorMs: number): boolean {
  if (deltaY > 96) return true;
  return deltaY > 24 && velocidadePxPorMs > 0.5;
}

export function velocidadeDoArrasto(deltaY: number, duracaoMs: number): number {
  if (duracaoMs <= 0) return 0;
  return deltaY / duracaoMs;
}
