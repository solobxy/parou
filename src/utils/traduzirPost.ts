// Publicações automáticas da Comunidade (texto e imagem) na língua de quem vê. Os textos escrevem-se em português no servidor e
// ficam assim na base de dados; aqui parte-se cada texto em frases e reconhecem-se as nossas (MODELOS e o dicionário
// src/i18n/comunidade), que têm tradução feita à mão. O que sobra (títulos dos operadores, publicações das pessoas) vem traduzido
// pelo servidor, frase a frase (traducoesAvisos.ts). Puro: corre no telemóvel, no servidor e nos testes.
import type { TextosCartaz } from './cartazAviso';

export type Tr = (pt: string, vars?: Record<string, string | number>) => string;
export interface Idioma2 { t: Tr; tem: (chave: string) => boolean; locale: string; feitas?: Record<string, string> }

/** Frases com partes que mudam. O nome de cada parte diz como se traduz (ver traduzirParte). */
export const MODELOS: string[] = [
  'Feliz {ano}!', 'Feliz {ano}',
  'Greve · {op}', 'Amanhã há greve · {op}', 'Serviço com problemas · {op}', 'Linha nova · {op}', 'Linhas novas · {op}', 'Operador novo na PAROU · {op}',
  'Incêndio grave · {op}', 'Incêndios graves · {lista}', 'Incêndio em {op}',
  'Incêndio com muitos meios no terreno em {op}: {meios} (Proteção Civil / Fogos.pt).', 'Incêndios com muitos meios no terreno (Proteção Civil / Fogos.pt):',
  'Atualização · Avisos do IPMA · {lista}', 'Atualização · Aviso vermelho do IPMA · {lista}', 'Atualização · Aviso laranja do IPMA · {lista}',
  'Avisos do IPMA · {lista}', 'Aviso vermelho do IPMA · {lista}', 'Aviso laranja do IPMA · {lista}',
  'O IPMA tem aviso vermelho, o nível mais grave, para {lista} ({tempo}), e aviso laranja para {lista2}.',
  'O IPMA tem aviso vermelho, o nível mais grave, para {lista}, e aviso laranja para {lista2}.',
  'O IPMA emitiu aviso vermelho, o nível mais grave, para {lista}: {tempo}.', 'O IPMA emitiu aviso vermelho, o nível mais grave, para {lista}.',
  'O IPMA emitiu aviso laranja para {lista}: {tempo}.', 'O IPMA emitiu aviso laranja para {lista}.',
  'Amanhã é feriado · {feriado}', 'Amanhã, {dia}, é feriado nacional ({feriado}).', '{feriado}. Horário de domingos e feriados.',
  'e mais {n}',
];
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const PARTES: Record<string, string> = {
  ano: '\\d{4}', n: '\\d+', dia: '(?:domingo|sábado|(?:segunda|terça|quarta|quinta|sexta)(?:-feira)?)', meios: '\\d+ operacionais[^(]*',
  // nunca passam de uma frase para a seguinte («…: agitação marítima. Até domingo…» são duas)
  tempo: '[^.]+?', lista: '[^.]+?', lista2: '[^.]+?',
};
const COMPILADOS = MODELOS.map((m) => {
  const nomes: string[] = [];
  const re = m.replace(/[.*+?^$()|[\]\\/]/g, '\\$&').replace(/\{(\w+)\}/g, (_, n) => { nomes.push(n); return `(${PARTES[n] || '.+?'})`; });
  return { m, nomes, re: new RegExp(`^${re}$`) };
});

const nomeDia = (i: number, locale: string, forma: 'long' | 'short') => new Intl.DateTimeFormat(locale, { weekday: forma, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + i, 12)));
/** «a partir de sábado, 19 de dezembro às 21:00 até…», «sex 04/12», «em curso» na outra língua */
export function traduzirQuando(x: string, i: Idioma2): string {
  let s = x.replace(new RegExp(`\\b(${DIAS.join('|')})(?:-feira)?, (\\d{1,2}) de (${MESES.join('|')})`, 'gi'), (_, d, n, m) => {
    const dia = DIAS.indexOf(d.toLowerCase()), mes = MESES.indexOf(m.toLowerCase());
    for (let ano = 2024; ano < 2036; ano++) {
      const q = new Date(Date.UTC(ano, mes, Number(n), 12));
      if (q.getUTCDay() === dia && q.getUTCMonth() === mes) return new Intl.DateTimeFormat(i.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(q);
    }
    return _;
  });
  s = s.replace(new RegExp(`(^|[\\s(])(${CURTOS.join('|')})\\.?(?=[\\s,)]|$)`, 'gi'), (_, a, d) => `${a}${nomeDia(CURTOS.indexOf(d.toLowerCase()), i.locale, 'short').replace(/\.$/, '')}`);
  s = s.replace(new RegExp(`\\b(${DIAS.join('|')})(?:-feira)?\\b`, 'gi'), (_, d) => nomeDia(DIAS.indexOf(d.toLowerCase()), i.locale, 'long'));
  s = s.replace(/às (\d{1,2}[:h]\d{2})/gi, (_, h) => i.t('às {h}', { h })).replace(/^A partir de/, i.t('A partir de')).replace(/\ba partir de\b/g, i.t('a partir de')).replace(/^Até/, i.t('Até')).replace(/(^|\s)até(?=\s)/g, (_, a) => `${a}${i.t('até')}`);
  return s.replace(/^em curso$/, i.t('em curso'));
}
function traduzirParte(nome: string, valor: string, i: Idioma2): string {
  if (nome.startsWith('lista')) return valor.replace(/ e mais (\d+)(?: distritos)?$/, (_, n) => ` ${i.t('e mais {n}', { n })}`).replace(/ e (?=[^,]+$)/, ` ${i.t('e')} `);
  if (nome === 'tempo') return valor.split(/, /).map((x) => { const k = x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(); const r = i.tem(k) ? i.t(k) : x; return i.locale.startsWith('de') ? r : r.toLowerCase(); }).join(', ');
  if (nome === 'feriado') return i.tem(valor) ? i.t(valor) : valor;
  if (nome === 'dia') return traduzirQuando(valor, i);
  if (nome === 'meios') return traduzirMeios(valor, i);
  return valor;
}
const traduzirMeios = (x: string, i: Idioma2) => x.replace(/(\d+) operacionais/, (_, n) => i.t('{n} operacionais', { n })).replace(/(\d+) veículos/, (_, n) => i.t('{n} veículos', { n })).replace(/(\d+) meios aéreos/, (_, n) => i.t('{n} meios aéreos', { n })).replace(/ e (?=\d)/, ` ${i.t('e')} `);

/** Uma frase das nossas traduzida, ou null se não a conhecemos */
function frase(x: string, i: Idioma2): string | null {
  if (!x) return x;
  if (i.tem(x)) return i.t(x);
  for (const { m, nomes, re } of COMPILADOS) {
    const g = re.exec(x);
    if (!g || !i.tem(m)) continue;
    return i.t(m, Object.fromEntries(nomes.map((n, k) => [n, traduzirParte(n, g[k + 1], i)])));
  }
  if (/^(A partir de|Até) .+\.$/.test(x)) return traduzirQuando(x, i);
  const meios = /^• (.+?): (\d+ operacionais.*)$/.exec(x);
  if (meios) return `• ${meios[1]}: ${traduzirMeios(meios[2], i)}`;
  return null;
}
/** «Título do operador (sábado, 19 de dezembro às 00:00).»: o título e o dia traduzem-se à parte */
const COM_DIA = new RegExp(`^(.+) \\(((?:${DIAS.join('|')})(?:-feira)?, \\d{1,2} de (?:${MESES.join('|')})[^()]*)\\)\\.$`, 'i');
/** Parte um texto em frases e pontuação entre elas; `falta` recebe as que não são nossas nem têm tradução feita */
export function traduzirTexto(texto: string, i: Idioma2, falta?: (seg: string) => void): string {
  const um = (seg: string): string => {
    const nossa = frase(seg, i);
    if (nossa !== null) return nossa;
    const dia = COM_DIA.exec(seg);
    if (dia) return `${um(dia[1])} (${traduzirQuando(dia[2], i)}).`;
    const feita = i.feitas?.[seg];
    if (feita) return feita;
    // «Título.» no texto e «Título» na imagem são a mesma tradução: pede-se uma vez, sem o ponto
    if (/[^.]\.$/.test(seg)) {
      const semPonto = um(seg.slice(0, -1));
      return `${semPonto.replace(/\.$/, '')}.`;
    }
    if (/[A-Za-zÀ-ÿ]{3}/.test(seg)) falta?.(seg);
    return seg;
  };
  return texto.split('\n').map((linha) => {
    const l = linha.trim();
    if (!l) return linha;
    if (frase(l, i) !== null) return um(l);
    // «• STCP: Alteração de percurso…»: o operador fica, o resto traduz-se
    const item = /^• ([^:]{2,60}): (.+)$/.exec(l);
    if (item) return `• ${item[1]}: ${um(item[2])}`;
    return l.split(/(?<=[.!?…])\s+(?=[A-ZÀ-Ý«"0-9])/).map(um).join(' ');
  }).join('\n');
}
/** Os textos de uma imagem (assunto, dia, operador, linha e destaque) */
export function traduzirCartaz(x: TextosCartaz, i: Idioma2, falta?: (seg: string) => void, nomes = false): TextosCartaz {
  return {
    grande: traduzirTexto(x.grande, i, falta),
    quando: traduzirQuando(x.quando, i),
    dono: x.dono,
    linha: !x.linha || nomes ? x.linha : traduzirLinhaTempo(x.linha, i) ?? traduzirTexto(x.linha, i, falta),
    destaque: x.destaque ? {
      etiqueta: i.tem(x.destaque.etiqueta) ? i.t(x.destaque.etiqueta) : x.destaque.etiqueta,
      texto: i.tem(x.destaque.texto) ? i.t(x.destaque.texto) : traduzirMeios(x.destaque.texto, i).replace(/ e mais (\d+)$/, (_, n) => ` ${i.t('e mais {n}', { n })}`),
    } : null,
  };
}
/** «Precipitação · Vento. Porto, Aveiro…» */
function traduzirLinhaTempo(x: string, i: Idioma2): string | null {
  const g = /^([^.·]+(?: · [^.·]+)?)\. (.+)$/.exec(x);
  if (!g) return null;
  const tipos = g[1].split(' · ');
  return tipos.every((k) => i.tem(k)) && !/feriado/i.test(x) ? `${tipos.map((k) => i.t(k)).join(' · ')}. ${g[2]}` : null;
}
