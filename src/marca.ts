/**
 * O logótipo da PAROU é só o símbolo: o P no quadrado preto de canto cortado (o mesmo do ícone da app), nunca ao lado do nome
 * escrito — lia-se «P PAROU» — nem com letras desenhadas a imitar o P (decisões do Dinis, 30/12/2026).
 * Num só sítio para a app e para as páginas do servidor; o index.html e public/icon.svg têm cópias.
 */
export const MARCA_VISTA = '0 0 100 100';
export const MARCA_QUADRADO = 'M12 0H80L100 20V88Q100 100 88 100H12Q0 100 0 88V12Q0 0 12 0Z';
export const MARCA_P = 'M34 80V25H56L66 35V57H52';

/** SVG em texto, para HTML feito no servidor */
export function marcaSvg(lado: number): string {
  return `<svg viewBox="${MARCA_VISTA}" width="${lado}" height="${lado}" aria-hidden="true"><path d="${MARCA_QUADRADO}" fill="#111"/><path d="${MARCA_P}" fill="none" stroke="#fff" stroke-width="10"/><circle cx="49" cy="57" r="6.5" fill="#FF6B1A" stroke="#111" stroke-width="3"/></svg>`;
}
