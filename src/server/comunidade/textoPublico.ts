// O que não pode aparecer nos textos e nos nomes que as pessoas escrevem na comunidade (sem acesso à base de dados).

const SPAM = [/casino/i, /cripto/i, /crypto/i, /bitcoin/i, /telegram\s*@/i, /whatsapp\s*\+?[0-9]{8,}/i, /bit\.ly/i, /t\.me\//i, /viagra/i, /bet365/i, /(.)\1{7,}/];
export const pareceSpam = (...textos: string[]) => SPAM.some((re) => textos.some((t) => re.test(t)));

const LIGACAO = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\.(com|pt|net|org|eu|io|me|ly|gl|app|info|xyz|ru|cn)\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
const TELEFONE = /(?:\+?\d{2,3}[\s.-]?)?\b[29]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b/;
/** Letras invisíveis e de direção: servem para esconder palavras proibidas ou para mostrar um texto ao contrário */
const INVISIVEIS = /[\p{Cf}\p{Zl}\p{Zp}]/gu;

export type Problema = 'dados_pessoais' | 'ligacao' | 'spam';
export function problemaNoTexto(...textos: string[]): Problema | null {
  const limpos = textos.map((t) => t.replace(INVISIVEIS, ''));
  for (const t of limpos) {
    if (EMAIL.test(t) || TELEFONE.test(t)) return 'dados_pessoais';
    if (LIGACAO.test(t)) return 'ligacao';
  }
  return pareceSpam(...limpos) ? 'spam' : null;
}

// Letras de outros alfabetos (e algarismos) que se confundem com as nossas: «РАROU» com P e A russos, «PAR0U» com zero
const PARECIDAS: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', к: 'k', м: 'm', т: 't', в: 'b', н: 'h', ѕ: 's', ԁ: 'd', ո: 'n', α: 'a', ο: 'o', ρ: 'p', υ: 'u', ι: 'i', τ: 't', κ: 'k', μ: 'm', ν: 'v', ε: 'e',
  0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's', '!': 'i', '|': 'i',
};
/** O nome como uma pessoa o lê: sem acentos, sem letras invisíveis, sem sinais e com as letras parecidas trocadas */
function comoSeLe(nome: string): string {
  return Array.from(nome.normalize('NFKD').replace(/\p{M}/gu, '').replace(INVISIVEIS, '').toLowerCase()).map((c) => PARECIDAS[c] ?? c).join('');
}
const DA_CASA = /parou|administra|moderador|moderacao|suporte|contaoficial|criadordap/;
const PALAVRAS_DA_CASA = /\b(admin|staff|oficial|official|support)\b/;
const OPERADORES = new Set(['stcp', 'unir', 'carris', 'carrismetropolitana', 'cp', 'cpcomboiosdeportugal', 'comboiosdeportugal', 'fertagus', 'metrodoporto', 'metrodelisboa', 'metropolitanodelisboa', 'tub', 'smtuc', 'transtejo', 'soflusa', 'ttsl', 'guimabus', 'mobiave', 'metromondego', 'vamus', 'rodoviariadelisboa', 'flixbus', 'redeexpressos', 'transdev', 'barraqueiro', 'horariosdofunchal', 'protecaocivil', 'psp', 'gnr', 'inem', 'andante', 'navegante']);

/** Nomes que faziam alguém passar pela PAROU, pela moderação ou por um operador. «Utilizador PAROU» é o nome de quem não tem nome. */
export function nomeReservado(nome: string): boolean {
  const l = comoSeLe(nome);
  const junto = l.replace(/[^a-z]/g, '');
  if (junto === 'utilizadorparou') return false;
  return DA_CASA.test(junto) || PALAVRAS_DA_CASA.test(l.replace(/[^a-z]+/g, ' ')) || OPERADORES.has(junto);
}
