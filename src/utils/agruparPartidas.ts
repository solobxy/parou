// A mesma linha para o mesmo destino aparece uma vez, com as seguintes ao lado («depois às 19:48, 20:16»). Antes a mesma linha
// ocupava três cartões iguais e empurrava as outras linhas e paragens para fora do ecrã.
import { parseDepartureTime } from './transitFormatter';

export interface GrupoPartidas<T> { primeira: T; seguintes: string[] }

/** `chave` diz o que é igual (linha + destino). As partidas têm de vir por ordem de hora. */
export function agruparPartidas<T>(partidas: T[], chave: (p: T) => string, maxSeguintes = 2): Array<GrupoPartidas<T>> {
  const grupos = new Map<string, GrupoPartidas<T>>();
  for (const p of partidas) {
    const k = chave(p);
    const g = grupos.get(k);
    if (!g) { grupos.set(k, { primeira: p, seguintes: [] }); continue; }
    const { exactTime: hora, minutesDiff } = parseDepartureTime(p);
    // «depois às 09:32» de outro dia lia-se como sendo de hoje: a mais de 12 h da primeira, não se junta
    if (minutesDiff - parseDepartureTime(g.primeira).minutesDiff > 720) continue;
    if (hora && g.seguintes.length < maxSeguintes && !g.seguintes.includes(hora)) g.seguintes.push(hora);
  }
  return [...grupos.values()];
}

/** Uma de cada paragem primeiro, depois a segunda de cada…, até `max`: uma paragem com muitas linhas não esconde as outras */
export function intercalar<T>(listas: T[][], max: number): T[] {
  const out: T[] = [];
  for (let i = 0; out.length < max && listas.some((l) => i < l.length); i++) {
    for (const l of listas) if (i < l.length && out.length < max) out.push(l[i]);
  }
  return out;
}
