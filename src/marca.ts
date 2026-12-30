/**
 * A palavra PAROU: o nosso P (o símbolo) é a primeira letra e «arou» é desenhado com o mesmo traço (10 em 60 de altura).
 * Antes era o símbolo seguido de «PAROU» escrito e lia-se «P PAROU» (reparo do Dinis, 30/12/2026).
 * Num só sítio para a app, as páginas públicas, o arranque (index.html tem uma cópia) e as imagens.
 */
export const MARCA_VISTA = '29 20 221 60';
export const MARCA_PROPORCAO = 221 / 60;
export const MARCA_P = 'M34 80V25H56L66 35V57H52';
export const MARCA_AROU =
  'M82 59a16 16 0 1 0 32 0a16 16 0 1 0-32 0ZM114 38V80M133 80V59a16 16 0 0 1 19-16M133 38V66M163 59a16 16 0 1 0 32 0a16 16 0 1 0-32 0ZM213 38V59a16 16 0 0 0 32 0V38M245 59V80';

/** SVG em texto, para HTML feito no servidor. «id» tem de ser único na página (máscara do corte à volta do ponto). */
export function marcaSvg(altura: number, { cor = 'currentColor', ponto = '#FF6B1A', id = 'mp' }: { cor?: string; ponto?: string; id?: string } = {}): string {
  return `<svg viewBox="${MARCA_VISTA}" width="${Math.round(altura * MARCA_PROPORCAO)}" height="${altura}" aria-hidden="true"><mask id="${id}" maskUnits="userSpaceOnUse" x="20" y="10" width="240" height="80"><rect x="20" y="10" width="240" height="80" fill="#fff"/><circle cx="49" cy="57" r="8" fill="#000"/></mask><g fill="none" stroke="${cor}" stroke-width="10"><path d="${MARCA_P}" mask="url(#${id})"/><path d="${MARCA_AROU}"/></g><circle cx="49" cy="57" r="6.5" fill="${ponto}"/></svg>`;
}
