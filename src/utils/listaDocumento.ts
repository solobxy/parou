import type { ItemLista } from '../services/documentosPrivados';

const simples = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Procura no nome e no texto de apoio (sem acentos) e ordena: números do maior para o menor, nomes de A a Z */
export function filtrarOrdenar(itens: ItemLista[], pesquisa: string, ordem: string): ItemLista[] {
  const q = simples(pesquisa);
  return itens
    .filter((i) => !q || simples(`${i.nome} ${i.sub || ''}`).includes(q))
    .sort((a, b) => {
      const x = a.ordem[ordem], y = b.ordem[ordem];
      if (typeof x === 'number' && typeof y === 'number' && x !== y) return y - x;
      if (typeof x === 'string' && typeof y === 'string') return x.localeCompare(y, 'pt');
      return a.nome.localeCompare(b.nome, 'pt');
    });
}
