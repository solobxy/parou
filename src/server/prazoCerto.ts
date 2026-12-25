/**
 * Prazo a sério: larga o pedido mesmo que o `fetch` nunca responda nem falhe. A 25/12/2026, logo a seguir a um reinício, um pedido
 * ficou pendurado para lá do `AbortSignal.timeout` e, como as leituras seguintes esperam pela que está a correr, as notícias de
 * greves ficaram paradas até ao reinício seguinte.
 */
export function comPrazoCerto<T>(p: Promise<T>, ms: number): Promise<T> {
  let r: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, nao) => { r = setTimeout(() => nao(new Error(`sem resposta em ${Math.round(ms / 1000)} s`)), ms); })]).finally(() => clearTimeout(r));
}
