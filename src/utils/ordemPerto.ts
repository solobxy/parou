/**
 * A ordem dos «Transportes perto»: primeiro onde a pessoa está, depois o que está mais perto.
 * Antes era só pela hora da próxima partida, e quem estava em cima do metro via primeiro um autocarro mais longe (22/12/2026).
 * Dentro da mesma distância (a pé é igual) vem primeiro o que passa mais cedo. O que só passa daqui a mais de 2 h (de noite, o
 * primeiro autocarro de amanhã) vem depois do que ainda passa agora; sem partidas fica no fim.
 */
const LONGE_MIN = 120;
const DISTANCIAS_M = [50, 250, 500, 1000];

export function escalaoDistancia(metros: number): number {
  const i = DISTANCIAS_M.findIndex((d) => metros <= d);
  return i < 0 ? DISTANCIAS_M.length : i;
}

export function ordenarPerto<T>(itens: T[], metros: (x: T) => number, minutos: (x: T) => number): T[] {
  return itens
    .map((x, i) => { const m = minutos(x); return { x, i, m, sem: !Number.isFinite(m) ? 2 : m > LONGE_MIN ? 1 : 0, e: escalaoDistancia(metros(x)) }; })
    .sort((a, b) => a.sem - b.sem || a.e - b.e || (a.m === b.m ? 0 : a.m - b.m) || a.i - b.i)
    .map((o) => o.x);
}
