// Arruma o texto de um aviso antes de o mostrar: os sites dos operadores trazem «&ndash;», «PERCURSO . A partir», «percurso:. 601 . IDA».
import { semGritar } from './semGritar';

const ENT: Record<string, string> = {
  nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', ordm: 'º', ordf: 'ª', deg: '°', euro: '€', laquo: '«', raquo: '»', ndash: '–', mdash: '—',
  hellip: '…', bull: '•', middot: '·', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„', shy: '', zwnj: '', zwj: '', ensp: ' ', emsp: ' ', thinsp: ' ',
};
const LETRAS: Record<string, string> = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308', cedil: '\u0327' };

/** «&ndash;», «&ccedil;», «&#8211;» e «&amp;ndash;» (escapado duas vezes) nas letras certas */
export function semEntidades(s: string): string {
  let t = String(s ?? '');
  for (let i = 0; i < 2 && /&(#?\w+);/.test(t); i++) {
    t = t
      .replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return m; } })
      .replace(/&#(\d{1,7});/g, (m, d) => { try { return String.fromCodePoint(Number(d)); } catch { return m; } })
      .replace(/&([A-Za-z])(acute|grave|circ|tilde|uml|cedil);/g, (_, l, a) => (l + LETRAS[a]).normalize('NFC'))
      .replace(/&([a-zA-Z]+);/g, (m, n) => ENT[n] ?? m);
  }
  return t;
}

/** Resumo de um aviso: entidades trocadas e pontuação sem espaços soltos */
export function textoDeAviso(s: string): string {
  return semEntidades(s)
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])(?=\s|$)/g, '$1')
    .replace(/([:;,!?])(?:\s*\.)+(?=\s|$)/g, '$1')
    .replace(/(?<!\.)\.(?:\s*\.)(?!\.)/g, '.')
    .trim();
}

/** Título de um aviso: igual, e em letra normal quando o operador o escreveu TODO EM MAIÚSCULAS */
export const tituloDeAviso = (s: string) => semGritar(semDataDaAtualizacao(textoDeAviso(s)));

/** «Greve - Atualização - 23-12-2026» → «Greve»: a data em que o operador mexeu na página parecia a data da greve */
export function semDataDaAtualizacao(t: string): string {
  const curto = t.replace(/\s*[-–—|·(]?\s*(?:\(?(?:atuali[sz]a[çc][ãa]o|atualizado(?: a| em)?))\s*[-–—:|]?\s*(?:\d{1,2}[-/.]\d{1,2}(?:[-/.]\d{2,4})?)?\s*\)?\s*$/i, '').trim();
  return curto.length >= 4 ? curto : t;
}
