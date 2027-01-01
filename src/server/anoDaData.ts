import type { DateTime } from 'luxon';

/**
 * Ano de um dia escrito sem ano («31 de dezembro»), a partir da data do texto: o mais perto, com `atras` meses para trás e o resto do
 * ano para a frente. Até 1/1/2027 só se olhava para a frente: a notícia desse dia sobre a greve de «quinta-feira, 31 de dezembro»
 * criou um aviso de greve do Metro do Porto para 31/12/2027. Os fins de prazo («até 31 de dezembro») são sempre para a frente:
 * não passam por aqui.
 */
export function anoMaisPerto(d: DateTime, base: DateTime, atras = 6): DateTime {
  if (!d.isValid) return d;
  if (d < base.minus({ months: atras })) return d.plus({ years: 1 });
  if (d > base.plus({ months: 12 - atras })) return d.minus({ years: 1 });
  return d;
}
