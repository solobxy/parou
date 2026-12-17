// Endereço antigo de uma linha: o endereço de cada linha vem do nome do percurso, e quando a base de horários muda
// esse nome pode mudar (ex.: /linhas/carris/729-belem-r-bica-marques deixa de existir). Quem chega por esse endereço
// vai para a variante atual da mesma linha (mesmo número), a que tiver mais palavras em comum com o endereço antigo.

/** Palavras com mais de duas letras (as preposições e abreviaturas como «r» ou «av» não contam) */
function palavras(texto: string): string[] {
  return texto.split('-').filter((p) => p.length > 2);
}

/**
 * Escolhe a linha atual para um endereço que já não existe.
 * Devolve o endereço (slug) da linha atual, ou null se a linha com aquele número já não existe ou não tem número.
 */
// palavras que não distinguem uma linha de outra (CP: «urbano-…» passou a «linha-de-…»)
const GENERICAS = new Set(['linha', 'urbano', 'urbana', 'urbanos', 'regional', 'comboio', 'comboios', 'via', 'por']);

/**
 * Linha sem número (CP urbanos, ex.: /linhas/cp/urbano-cais-do-sodre-cascais → linha-de-cascais-cascais-cais-do-sodre):
 * a linha atual com mais lugares em comum, se tiver pelo menos 2 e 60 % dos lugares do endereço antigo; senão, null.
 */
function porLugares(linhas: Array<{ slug: string }>, pedido: string): string | null {
  const pedidas = [...new Set(palavras(pedido.toLowerCase()).filter((p) => !GENERICAS.has(p)))];
  if (pedidas.length < 2) return null;
  let melhor: { slug: string } | null = null;
  let melhorPontos = 0;
  for (const l of linhas) {
    const tem = new Set(palavras(l.slug).filter((p) => !GENERICAS.has(p)));
    const pontos = pedidas.filter((p) => tem.has(p)).length;
    if (pontos > melhorPontos || (pontos === melhorPontos && melhor && l.slug.length < melhor.slug.length)) { melhor = l; melhorPontos = pontos; }
  }
  return melhor && melhorPontos >= 2 && melhorPontos >= 0.6 * pedidas.length ? melhor.slug : null;
}

export function escolherLinhaAtual(linhas: Array<{ slug: string }>, pedido: string): string | null {
  const [codigo, ...resto] = pedido.toLowerCase().split('-');
  if (!codigo) return null;
  if (!/\d/.test(codigo)) return porLugares(linhas, pedido);
  const candidatas = linhas.filter((l) => l.slug === codigo || l.slug.startsWith(`${codigo}-`));
  if (candidatas.length === 0) return null;
  const pedidas = new Set(palavras(resto.join('-')));
  let melhor = candidatas[0];
  let melhorPontos = -1;
  for (const l of candidatas) {
    const pontos = palavras(l.slug.slice(codigo.length)).filter((p) => pedidas.has(p)).length;
    if (pontos > melhorPontos) { melhor = l; melhorPontos = pontos; }
  }
  return melhor.slug;
}
