// =====================================================================================
// Famílias de linhas da CP: uma página por linha, com os dois sentidos e os percursos mais curtos.
//
// O GTFS da CP traz uma rota por percurso e sentido: a Linha de Cascais tinha 7 páginas (Cais do Sodré – Cascais,
// Cascais – Cais do Sodré, Cais do Sodré – Caxias, …) e o percurso principal nem estava no sitemap. O Google via-as
// como duplicadas e a PAROU aparecia por volta da 40.ª posição em «linha de cascais horários» (Search Console,
// set.–dez. 2026). Agora cada família tem uma página principal (a rota com mais viagens) que mostra todos os
// percursos e sentidos; os outros endereços dão 301 para ela.
//  - Linhas com nome («Linha de Cascais», «Linha de Sintra»): uma família por nome.
//  - Os outros serviços (Regional, Intercidades, Alfa Pendular…): uma família por par de pontas, nos dois sentidos.
// Este ficheiro é puro (sem base de dados) para poder ser testado sozinho.
// =====================================================================================

export interface LinhaFamilia { feedId: string; codigo: string; nome: string; routeId: string; slug: string }

/** Feeds cujas rotas se juntam em famílias */
export const FEEDS_COM_FAMILIAS = new Set(['cp']);

/** Chave da família, ou null quando a linha fica sozinha */
export function chaveFamilia(l: LinhaFamilia): string | null {
  if (!FEEDS_COM_FAMILIAS.has(l.feedId)) return null;
  const codigo = String(l.codigo || '').trim().toLowerCase();
  if (/^linha\b/.test(codigo)) return `${l.feedId}#${codigo}`;
  // Pontas sem ordem: o sentido contrário dá a mesma chave
  const partes = Array.from(new Set(String(l.nome || '').split(/\s+[-–—>]\s+/).map((x) => x.trim().toLowerCase()).filter(Boolean))).sort();
  if (!partes.length) return null;
  return `${l.feedId}#${codigo}#${partes.join('|')}`;
}

/**
 * Agrupa as linhas em famílias. Devolve, para cada linha que pertence a uma família com mais de um membro,
 * a lista de membros com a principal primeiro (mais viagens; em empate, o endereço mais curto e depois o alfabético).
 * Linhas de eventos (`excluir`) ficam de fora: continuam sozinhas, com noindex.
 */
export function familias<T extends LinhaFamilia>(linhas: T[], viagens: Map<string, number>, excluir: (l: T) => boolean = () => false): Map<T, T[]> {
  const porChave = new Map<string, T[]>();
  for (const l of linhas) {
    if (excluir(l)) continue;
    const k = chaveFamilia(l);
    if (!k) continue;
    const lista = porChave.get(k) || [];
    lista.push(l);
    porChave.set(k, lista);
  }
  const out = new Map<T, T[]>();
  for (const lista of porChave.values()) {
    if (lista.length < 2) continue;
    const ordenada = lista.slice().sort((a, b) => (viagens.get(b.routeId) || 0) - (viagens.get(a.routeId) || 0)
      || a.slug.length - b.slug.length || a.slug.localeCompare(b.slug));
    for (const l of ordenada) out.set(l, ordenada);
  }
  return out;
}

/** A linha principal da família (a própria linha se não tiver família) */
export function principal<T extends LinhaFamilia>(l: T, fam: Map<T, T[]>): T {
  return fam.get(l)?.[0] || l;
}
