// Pesquisa de linhas por texto livre (separador Horários). Antes procurava-se a frase inteira, com acentos, dentro do número, do nome ou do
// operador: «eletrico 28», «autocarro 205», «linha 22» e «sao joao» não davam nada. Agora cada palavra é procurada à parte, sem acentos, e
// o meio de transporte, «linha» e a cidade contam como o que são.

export interface LinhaPesquisavel { id: string; feed: string; codigo: string; nome: string; modo: string; operador: string }

const norm = (t: string): string => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const MODOS: Record<string, string> = {
  eletrico: 'Elétrico', eletricos: 'Elétrico', electrico: 'Elétrico', electricos: 'Elétrico', tram: 'Elétrico', trams: 'Elétrico', tranvia: 'Elétrico', tramway: 'Elétrico',
  autocarro: 'Autocarro', autocarros: 'Autocarro', camioneta: 'Autocarro', camionetas: 'Autocarro', bus: 'Autocarro', onibus: 'Autocarro', autobus: 'Autocarro',
  comboio: 'Comboio', comboios: 'Comboio', train: 'Comboio', tren: 'Comboio',
  barco: 'Barco', barcos: 'Barco', ferry: 'Barco', cacilheiro: 'Barco', boat: 'Barco',
  metro: 'Metro', metros: 'Metro',
};
const LINHA = new Set(['linha', 'linhas', 'line', 'linea', 'ligne', 'carreira', 'numero', 'n']);
const LIGACAO = new Set(['de', 'da', 'do', 'das', 'dos', 'o', 'a', 'os', 'as', 'e', 'em', 'no', 'na', 'para', 'the', 'to']);

/** Cidade dos operadores que não a têm no nome («22 porto», «28 lisboa») */
const CIDADE: Record<string, string> = {
  stcp: 'porto', unir: 'porto', carris: 'lisboa', cm: 'lisboa setubal almada sintra loures', mts: 'almada seixal', mobicascais: 'cascais', tcb: 'barreiro',
};

interface Preparada extends LinhaPesquisavel { c: string; tudo: string }
const preparar = (l: LinhaPesquisavel): Preparada => ({ ...l, c: norm(l.codigo), tudo: ` ${norm(l.codigo)} ${norm(l.nome)} ${norm(l.operador)} ${norm(l.feed)} ${CIDADE[l.feed] || ''} ` });

/** Palavra inteira se for curta («sé»), pedaço se for comprida */
const tem = (l: Preparada, w: string): boolean => (w.length <= 2 || /^\d/.test(w) ? l.tudo.includes(` ${w} `) : l.tudo.includes(w));

/** Quanto mais baixo, mais à frente; null = não corresponde */
function pontos(l: Preparada, frase: string, codigo: string | null, modo: string | null, palavras: string[]): number | null {
  const doModo = !modo || l.modo === modo || (modo === 'Metro' && l.tudo.includes(' metro '));
  if (l.c && l.c === frase) return 0;
  // com mais palavras («22 porto») as outras também têm de bater certo
  const outras = palavras.every((w) => w === codigo || tem(l, w));
  if (codigo && doModo && outras && l.c === codigo) return 0;
  // o elétrico 28 é a linha «28E»
  if (codigo && doModo && outras && modo && /^\d+$/.test(codigo) && new RegExp(`^${codigo} ?[a-z]$`).test(l.c)) return 0.5;
  const op = norm(l.operador), nome = norm(l.nome), feed = norm(l.feed);
  // «linha verde» é o metro de Lisboa antes das linhas Verdes de Caldas, Aveiro e São João da Madeira
  if (l.modo === 'Metro' && frase.startsWith('linha ') && (nome === frase.slice(6) || nome === frase)) return 0;
  if (feed === frase || op === frase) return 1;
  if (op.startsWith(`${frase} `) || l.c.startsWith(frase) || nome.startsWith(frase)) return 2;
  if (l.c.includes(frase) || nome.includes(frase) || op.includes(frase) || feed.includes(frase)) return 3;
  if (!doModo) return null;
  let p = 4;
  for (const w of palavras) {
    if (/^\d/.test(w)) {
      // um número é a linha (28 ou 28E), não um pedaço de outra (728); dentro do nome só como palavra inteira
      if (l.c === w || new RegExp(`^${w} ?[a-z]$`).test(l.c)) continue;
      if (codigo !== w && l.tudo.includes(` ${w} `)) { p = 5; continue; }
      return null;
    }
    if (!tem(l, w)) return null;
  }
  return palavras.length || modo ? p : null;
}

/** Ids das linhas que correspondem ao texto, as mais prováveis primeiro (dentro da mesma pontuação fica a ordem em que vieram) */
export function ordenarPorPesquisa(linhas: LinhaPesquisavel[], texto: string): string[] {
  const frase = norm(texto);
  if (!frase) {
    const cru = String(texto || '').trim().toLowerCase();
    return cru ? linhas.filter((l) => l.codigo.toLowerCase().includes(cru) || l.nome.toLowerCase().includes(cru)).map((l) => l.id) : linhas.map((l) => l.id);
  }
  const todas = frase.split(' ');
  let modo: string | null = null;
  let codigo: string | null = null;
  const resto: string[] = [];
  for (let i = 0; i < todas.length; i++) {
    const w = todas[i];
    if (MODOS[w]) { modo = MODOS[w]; continue; }
    if (LINHA.has(w)) { if (todas[i + 1] && todas[i + 1].length <= 4 && !MODOS[todas[i + 1]]) codigo = todas[i + 1]; continue; }
    resto.push(w);
  }
  const uteis = resto.filter((w) => !LIGACAO.has(w) || w === codigo);
  const palavras = uteis.length ? uteis : resto;
  if (!codigo) codigo = palavras.length === 1 ? palavras[0] : palavras.find((w) => /^\d+[a-z]?$/.test(w)) || null;
  const pares: Array<[number, number, string]> = [];
  linhas.forEach((l, i) => {
    const p = pontos(preparar(l), frase, codigo, modo, palavras);
    if (p !== null) pares.push([p, i, l.id]);
  });
  pares.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return pares.map((x) => x[2]);
}
