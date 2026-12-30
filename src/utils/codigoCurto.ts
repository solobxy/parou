// Código da linha para o quadradinho do planeador, que leva poucas letras. Antes cortava-se à 7.ª letra: «Rápida Verde» e
// «Rápida Azul» ficavam as duas «Rápida», e «Scalabus 1» e «Scalabus 3» as duas «Scalabu» (Santarém, 30/12/2026).
export function codigoCurto(nome: string): string {
  const s = String(nome || '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim();
  if (s.length <= 8) return s;
  if (!s.includes(' ')) return s.length <= 10 ? s : s.slice(0, 7);
  const cor = s.match(/^(?:Rápida|Linha)\s+(\S{3,10})$/i); // o que distingue é a cor: «Verde», «Laranja»
  if (cor) return cor[1];
  const numero = s.match(/^(\p{L}{4})\p{L}*\s+(\d+)\b\s*(\p{L})?/u); // «Scalabus 1 Noite» → «Scal 1N»
  if (numero) return `${numero[1]} ${numero[2]}${(numero[3] || '').toUpperCase()}`;
  const duas = s.match(/^(\p{L})\p{L}*\s+(\S{2,8})$/u); // «Azul Norte» → «A. Norte»
  return duas ? `${duas[1]}. ${duas[2]}` : s.slice(0, 7).trim();
}
