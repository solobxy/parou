// =====================================================================================
// PAROU.PT — Avisos de greve nos sites dos próprios operadores (país todo e ilhas)
//
// Muitos operadores só anunciam as greves e os serviços mínimos no seu site (SMTUC: «02/12: GREVE FESINAP»; MTS: «pré-aviso
// de greve do SMAQ … será assegurada a circulação na Linha 3 entre as 07h00 e as 09h00»). Aqui lê-se a página de avisos ou
// de notícias de cada um, de 10 em 10 minutos (cada página de aviso volta a ler-se ao fim de 10 min): as ligações que falam de greve abrem-se e o texto passa pelas mesmas regras
// das notícias (dias, véspera, o que funciona e a que horas). O leitor é genérico (título, data e texto de qualquer página),
// para continuar a funcionar quando um site muda de aspeto; se uma página deixar de responder, os avisos com data de fim
// mantêm-se até essa data e as notícias dos jornais continuam a cobrir o operador.
// =====================================================================================
import { DateTime } from 'luxon';
import { anoMaisPerto } from './anoDaData';
import { avisoGreveOficial } from './grevesNoticias';
import type { CentralAlert } from '../types/alerts';

export interface SiteOperador {
  operador: string;
  regiao: string;
  municipios: string[];
  /** Páginas com a lista de avisos ou notícias (a primeira que responder chega) */
  paginas: string[];
  /** Site com avisos de vários operadores (Transdev, SIGA da Madeira): de quem é este aviso, pelas etiquetas antes do título e pelo
   *  título. null = o aviso já vem de outro site */
  quem?: (etiquetas: string, titulo: string) => Pick<SiteOperador, 'operador' | 'regiao' | 'municipios'> | null;
}

/** A Transdev marca cada aviso com a região («Cávado.», «Alto Minho. Cávado.»). Com mais do que uma, o aviso fica da Transdev */
const REGIOES_TRANSDEV: Array<[RegExp, string, string, string[]]> = [
  [/\bbarcelos\b/, 'TUBA Barcelos', 'Cávado', ['Barcelos']],
  [/\bcavado\b/, 'Transdev Cávado', 'Cávado', ['Braga', 'Barcelos', 'Esposende', 'Vila Verde', 'Amares', 'Terras de Bouro']],
  [/\balto minho\b/, 'Transdev Alto Minho', 'Alto Minho', ['Viana do Castelo', 'Ponte de Lima', 'Arcos de Valdevez', 'Ponte da Barca']],
  [/\bave\b/, 'Ave Mobilidade', 'Ave', ['Vila Nova de Famalicão', 'Guimarães']],
  [/\bdouro\b/, 'Transdev Douro', 'Douro', ['Lamego', 'São João da Pesqueira', 'Moimenta da Beira', 'Penedono']],
  [/\bbeira baixa\b/, 'Transdev Beira Baixa', 'Beira Baixa', ['Castelo Branco', 'Fundão']],
  [/\bbeiras e serra da estrela\b/, 'Transdev Beiras e Serra da Estrela', 'Beiras e Serra da Estrela', ['Guarda', 'Covilhã', 'Seia', 'Gouveia']],
  [/\bcovilha\b/, 'Covilhã Mobilidade', 'Beiras e Serra da Estrela', ['Covilhã']],
  [/\bregiao de aveiro\b/, 'AveiroBus', 'Região de Aveiro', ['Aveiro']],
  [/\bregiao porto\b/, 'UNIR', 'Área Metropolitana do Porto', ['Póvoa de Varzim', 'Vila do Conde']],
  [/\btamega e sousa\b/, 'Transdev Tâmega e Sousa', 'Tâmega e Sousa', ['Penafiel', 'Paços de Ferreira', 'Amarante', 'Felgueiras']],
  [/\bviseu e dao lafoes\b/, 'MobiViseuDãoLafões', 'Viseu Dão Lafões', ['Viseu']],
];
export function quemNaTransdev(etiquetas: string): Pick<SiteOperador, 'operador' | 'regiao' | 'municipios'> {
  const t = etiquetas.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const r = REGIOES_TRANSDEV.filter(([re]) => re.test(t));
  if (r.length === 1) return { operador: r[0][1], regiao: r[0][2], municipios: r[0][3] };
  if (r.length > 4 || !r.length) return { operador: 'Transdev', regiao: 'Norte e Centro', municipios: [] };
  return { operador: 'Transdev', regiao: r.map((x) => x[2]).join(', '), municipios: [...new Set(r.flatMap((x) => x[3]))] };
}
/** O SIGA (Governo Regional da Madeira) junta os avisos da CAM, da Rodoeste e dos Horários do Funchal (estes já vêm do site próprio) */
export function quemNaMadeira(_etiquetas: string, titulo: string): Pick<SiteOperador, 'operador' | 'regiao' | 'municipios'> | null {
  const t = titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\bcam\b/.test(t)) return { operador: 'CAM', regiao: 'Madeira', municipios: ['Funchal', 'Santa Cruz', 'Machico', 'Santana', 'Porto Moniz', 'São Vicente'] };
  if (/\brodoeste\b/.test(t)) return { operador: 'Rodoeste', regiao: 'Madeira', municipios: ['Câmara de Lobos', 'Ribeira Brava', 'Ponta do Sol', 'Calheta'] };
  if (/\bhorarios do funchal\b|^\s*hf\b/.test(t)) return null;
  if (/em vigor para 20|calendario de servico/.test(t)) return null; // a página fixa dos horários do ano letivo
  return { operador: 'SIGA Madeira', regiao: 'Madeira', municipios: ['Funchal'] };
}

/** Sites oficiais com página de avisos ou notícias (verificados a 26/11/2026). Metro do Porto e CP têm leitores próprios. */
export const SITES_OPERADORES: SiteOperador[] = [
  { operador: 'STCP', regiao: 'Área Metropolitana do Porto', municipios: ['Porto', 'Matosinhos', 'Maia', 'Gondomar', 'Vila Nova de Gaia'], paginas: ['https://stcp.pt/pt/alteracoes-de-servico', 'https://stcp.pt/pt/noticias', 'https://stcp.pt/'] },
  { operador: 'Metro do Porto', regiao: 'Área Metropolitana do Porto', municipios: ['Porto', 'Matosinhos', 'Vila Nova de Gaia', 'Maia', 'Gondomar', 'Vila do Conde', 'Póvoa de Varzim'], paginas: ['https://www.metrodoporto.pt/', 'https://www.metrodoporto.pt/pages/630'] },
  { operador: 'Carris', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa'], paginas: ['https://www.carris.pt/viaje/alteracoes-de-servico/', 'https://www.carris.pt/'] },
  { operador: 'Metro de Lisboa', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Amadora', 'Odivelas'], paginas: ['https://www.metrolisboa.pt/institucional/comunicar/noticias-2/', 'https://www.metrolisboa.pt/'] },
  { operador: 'Fertagus', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Almada', 'Seixal', 'Setúbal'], paginas: ['https://www.fertagus.pt/Fertagus-pt/Viajar/Comunicados-e-Campanhas', 'https://www.fertagus.pt/'] },
  { operador: 'Transtejo Soflusa', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Almada', 'Seixal', 'Montijo', 'Barreiro'], paginas: ['https://ttsl.pt/avisos/', 'https://ttsl.pt/noticias/'] },
  { operador: 'Metro Sul do Tejo', regiao: 'Área Metropolitana de Lisboa', municipios: ['Almada', 'Seixal'], paginas: ['https://www.mts.pt/category/noticias/', 'https://www.mts.pt/'] },
  { operador: 'TCB Barreiro', regiao: 'Área Metropolitana de Lisboa', municipios: ['Barreiro'], paginas: ['https://tcbarreiro.pt/noticias-tcb/'] },
  { operador: 'SMTUC', regiao: 'Coimbra', municipios: ['Coimbra'], paginas: ['https://www.smtuc.pt/category/avisos/', 'https://smtuc.pt/'] },
  { operador: 'Guimabus', regiao: 'Guimarães', municipios: ['Guimarães'], paginas: ['https://guimabus.pt/category/avisos/', 'https://guimabus.pt/category/noticias/'] },
  { operador: 'Vamus Algarve', regiao: 'Algarve', municipios: ['Faro', 'Loulé', 'Albufeira', 'Portimão'], paginas: ['https://vamus.pt/noticias/', 'https://www.vamus.pt/noticias/'] },
  { operador: 'Horários do Funchal', regiao: 'Madeira', municipios: ['Funchal'], paginas: ['https://www.horariosdofunchal.pt/index.php/institucional/noticias', 'https://www.horariosdofunchal.pt/'] },
  { operador: 'Atlânticoline', regiao: 'Açores', municipios: ['Ponta Delgada', 'Horta', 'Angra do Heroísmo'], paginas: ['https://www.atlanticoline.pt/comunicados/'] },
  { operador: 'Transdev', regiao: 'Norte e Centro', municipios: [], paginas: ['https://www.transdev.pt/avisos'], quem: quemNaTransdev },
  { operador: 'MobiCascais', regiao: 'Área Metropolitana de Lisboa', municipios: ['Cascais'], paginas: ['https://mobi.cascais.pt/', 'https://mobi.cascais.pt/avisos'] },
  { operador: 'SIGA Madeira', regiao: 'Madeira', municipios: ['Funchal'], paginas: ['https://siga.madeira.gov.pt/noticias'], quem: quemNaMadeira },
  { operador: 'MEIO', regiao: 'Médio Tejo', municipios: ['Tomar', 'Torres Novas', 'Abrantes', 'Ourém', 'Entroncamento'], paginas: ['https://www.meiomt.pt/'] },
  { operador: 'Mobicab', regiao: 'Beira Baixa', municipios: ['Castelo Branco'], paginas: ['https://mobicab.pt/'] },
  { operador: 'Urbanos de Vila Real', regiao: 'Douro', municipios: ['Vila Real'], paginas: ['https://www.urbanosvilareal.pt/'] },
];

export const FONTE_AVISOS_OPERADORES = 'Operadores — avisos oficiais';

const semAcentosP = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const RE_PLENARIO = /\bplenario/;
const MESES_P = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * Plenário de trabalhadores anunciado no site do operador (TTSL «Plenário TTSL | 7 mai.», MTS «Plenário de operadores de
 * condução – 24 de Setembro»). Não é greve: «preveem-se constrangimentos» nas horas indicadas, e as partidas nessas horas
 * ficam «pode não se realizar». Dia pelo título (ou pelo texto); ano pela publicação. Desconvocado → Cancelado.
 */
export function avisoPlenarioOficial(o: { operador: string; regiao: string; municipios: string[]; titulo: string; texto: string; publicada: string | null; url: string; fonte: string }, agora: Date = new Date()): CentralAlert | null {
  const pub = o.publicada ? DateTime.fromISO(o.publicada, { zone: 'Europe/Lisbon' }) : null;
  if (!pub?.isValid) return null; // sem data de publicação não se sabe o ano
  const titulo = o.titulo.replace(/\s+/g, ' ').trim();
  const texto = o.texto.replace(/\s+/g, ' ').trim();
  const meses = MESES_P.join('|');
  const achar = (s: string) => new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${meses})[a-z]*\\.?(?:\\s+de\\s+(20\\d{2}))?`).exec(semAcentosP(s));
  const m = achar(titulo) || achar(texto);
  if (!m) return null;
  let dia = DateTime.fromObject({ year: m[3] ? Number(m[3]) : pub.year, month: MESES_P.indexOf(m[2]) + 1, day: Number(m[1]) }, { zone: 'Europe/Lisbon' });
  if (!dia.isValid) return null;
  if (!m[3] && dia < pub.startOf('day').minus({ days: 7 })) dia = dia.plus({ years: 1 });
  if (!m[3] && dia > pub.plus({ months: 6 })) dia = dia.minus({ years: 1 }); // em janeiro, «31 de dezembro» é o que passou
  // horas: «entre as 13h15 e as 18h15», «das 14h00 às 17h30»
  const t = semAcentosP(texto);
  const h = /\b(?:entre\s+as|das)\s+(\d{1,2})(?:[h:](\d{2})?)?\s*(?:h(?:oras)?)?\s+(?:e\s+as|as)\s+(\d{1,2})(?:[h:](\d{2})?)?/.exec(t);
  let inicio = dia.startOf('day'), fim = dia.endOf('day');
  if (h) {
    const a = dia.set({ hour: Number(h[1]), minute: Number(h[2] || 0) }), b = dia.set({ hour: Number(h[3]), minute: Number(h[4] || 0) });
    if (a.isValid && b.isValid && b > a) { inicio = a; fim = b; }
  }
  if (fim.toMillis() < agora.getTime()) return null;
  const cancelado = /desconvoca|foi cancelad|sem efeito|realizado na devida normalidade/.test(t);
  const id = `oficial-plenario-${semAcentosP(o.operador).replace(/[^a-z0-9]+/g, '-')}-${dia.toISODate()}`;
  const start = inicio.toUTC().toISO()!, end = fim.toUTC().toISO()!;
  return {
    id, external_id: id, tipo: 'atraso significativo', plenario: true, título: titulo, descrição: texto.slice(0, 1500),
    operador: o.operador, linhas: [], paragens: [], região: o.regiao, municípios: o.municipios,
    start_datetime: start, end_datetime: end, published_datetime: pub.toUTC().toISO() || start,
    source: o.fonte, source_url: o.url, last_update: agora.toISOString(),
    status: cancelado ? 'Cancelado' : Date.parse(start) > agora.getTime() ? 'Futuro' : 'Ativo',
    severity: 'Moderada',
  };
}

const ENT: Record<string, string> = {
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', eacute: 'é', ecirc: 'ê', iacute: 'í', oacute: 'ó', ocirc: 'ô', otilde: 'õ', uacute: 'ú', ccedil: 'ç',
  Aacute: 'Á', Agrave: 'À', Acirc: 'Â', Atilde: 'Ã', Eacute: 'É', Ecirc: 'Ê', Iacute: 'Í', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Uacute: 'Ú', Ccedil: 'Ç',
  nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', ordm: 'º', ordf: 'ª', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
};
export function textoLimpo(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form)\b[\s\S]*?<\/\1>/gi, ' ')
    // «previs<b>to de</b> duas semanas»: a etiqueta parte a palavra, não a separa
    .replace(/([a-zà-ÿ])(?:<\/?(?:span|strong|b|em|i|u|font)\b[^>]*>)+(?=[a-zà-ÿ])/g, '$1')
    .replace(/<\/(p|h\d|li|div|br|tr)>/gi, '. ')
    .replace(/<br\s*\/?>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => ENT[n] ?? m)
    .replace(/\s+/g, ' ')
    .replace(/(\s*\.\s*){2,}/g, '. ')
    .trim();
}

/** Palavras de um aviso de greve (no texto da ligação ou no endereço) */
const RE_LIGACAO_GREVE = /greve|paralisa|pre-?aviso|servicos?[ -]minimos|plenario/;
/** Palavras de um aviso do serviço: desvios, percursos, horários, paragens, interrupções, obras, supressões, reforços */
const RE_LIGACAO_SERVICO = /desvio|alterac|percurso|horario|interrup|condicionad|constrangiment|obras|supress|paragem|paragens|encerra|interdi|suspens|reforco|cancelad|cancelament|carreira|\blinhas?\b|comunicado|aviso|passagem[- ]de[- ]ano|ano[- ]novo|funcionamento|operacao[- ]especial|concertos?|desativacao|termino/;
const semAc = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Páginas que não são um aviso (carreiras, contactos, listas). */
function ePaginaDeLista(url: URL): boolean {
  if (/\/(category|categoria|tag|page)\//.test(url.pathname)) return true;
  const folha = semAc(url.pathname.replace(/\/+$/, '').split('/').pop() || '');
  if (/^(noticias?|alteracoes-de-servico|comunicados?|avisos?|novidades|imprensa|news|arquivo|blog|carreiras?|viajar|descubra)$/.test(folha)) return true;
  if (/\/viaje\/carreiras(\/|$)/.test(url.pathname)) return true;
  return false;
}

/** Ligações de uma página de avisos que falam de greve (do mesmo site; sem repetidos; no máximo 6) */
export function ligacoesDeGreve(html: string, base: string, re: RegExp = RE_LIGACAO_GREVE, maximo = 6): string[] {
  const out: string[] = [];
  const host = new URL(base).hostname.replace(/^www\./, '');
  // (os desenhos saem primeiro: na Carris cada ligação traz milhares de letras de <svg> antes do título)
  for (const m of html.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ').matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,1500}?)<\/a>/gi)) {
    const texto = semAc(textoLimpo(m[2]));
    let url: URL;
    try { url = new URL(m[1].replace(/&amp;/g, '&'), base); } catch { continue; }
    if (url.hostname.replace(/^www\./, '') !== host || !/^https?:$/.test(url.protocol)) continue;
    let caminho = url.pathname;
    try { caminho = decodeURIComponent(url.pathname); } catch { /* endereço mal codificado */ }
    if (!re.test(texto) && !re.test(semAc(caminho))) continue;
    // páginas de listas («categoria», «avisos/», a secção «noticias/comunicados/») não são um aviso
    if (ePaginaDeLista(url)) continue;
    const s = url.toString();
    if (!out.includes(s) && s !== base) out.push(s);
    if (out.length >= maximo) break;
  }
  return out;
}

/** Ligações de avisos do serviço (desvios, horários, paragens…) numa página de avisos ou notícias (no máximo 40) */
export const ligacoesDeServico = (html: string, base: string) => ligacoesDeGreve(html, base, RE_LIGACAO_SERVICO, 40);

/** Artigos de notícias do operador (`/noticias/slug`), mesmo quando o título não traz a palavra «alteração». */
export function ligacoesDeNoticias(html: string, base: string, maximo = 8): string[] {
  const out: string[] = [];
  const host = new URL(base).hostname.replace(/^www\./, '');
  for (const m of html.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ').matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>/gi)) {
    let url: URL;
    try { url = new URL(m[1].replace(/&amp;/g, '&'), base); } catch { continue; }
    if (url.hostname.replace(/^www\./, '') !== host || !/^https?:$/.test(url.protocol)) continue;
    if (ePaginaDeLista(url)) continue;
    if (!/\/noticias\/[^/]+/.test(url.pathname) && !/\/news\/[^/]+/.test(url.pathname) && !/news_id=\d+/.test(url.search)) continue;
    const s = url.toString();
    if (!out.includes(s) && s !== base) out.push(s);
    if (out.length >= maximo) break;
  }
  return out;
}

/** Junta as ligações de várias páginas do mesmo operador, sem repetidos. */
export function ligacoesDasPaginas(paginas: Array<{ html: string; base: string }>): string[] {
  const out: string[] = [];
  for (const p of paginas) {
    for (const u of [...ligacoesDeGreve(p.html, p.base), ...ligacoesDeServico(p.html, p.base), ...ligacoesDeNoticias(p.html, p.base)]) {
      if (!out.includes(u)) out.push(u);
    }
  }
  return out;
}

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/**
 * Lista de categorias do blogue logo a seguir ao título (WordPress da SMTUC e afins):
 * «. em Avisos , Dicas , Novidades . Os Serviços…» -> «Os Serviços…». Também tira pontuação solta no início.
 */
export function semCategoriasNoInicio(texto: string): string {
  let t = String(texto || '');
  for (let k = 0; k < 3; k++) {
    const antes = t;
    t = t.replace(/^[\s.,;:·|•–—-]+/, '');
    // cada categoria começa por maiúscula, tem até 4 palavras e vem separada por « , » (espaço antes da vírgula,
    // como o WordPress escreve); uma só, se for das habituais
    t = t.replace(/^(?:publicad[oa]\s+)?(?:em|in|categorias?:?)\s+((?:[A-ZÀ-Ú][^.,;:\s]*(?:\s+[^.,;:\s]+){0,3}\s+,\s*)*[A-ZÀ-Ú][^.,;:\s]*(?:\s+[^.,;:\s]+){0,3})\s*\.\s+/, (m, lista: string) =>
      (lista.includes(',') || /^(avisos?|not[ií]cias?|novidades|comunicados?|geral|destaques?|informa[cç][oõ]es)$/i.test(lista.trim()) ? '' : m));
    if (t === antes) break;
  }
  return t.trim();
}

/** Título, data de publicação (ISO, ou null se a página não a diz) e texto de um aviso, em qualquer site */
export function artigoGenerico(html: string): { titulo: string; publicada: string | null; texto: string } | null {
  const meta = (re: RegExp) => re.exec(html)?.[1];
  // título: og:title, o título dentro do artigo, o <title> da página (sem o nome do site) e só depois o primeiro <h1>
  // (na SMTUC o primeiro <h1> é «Blog», o cabeçalho da secção)
  const doArtigo = /<article\b[\s\S]*?<\/article>/i.exec(html)?.[0] || '';
  // (o fim não é o nome do site quando traz um dia: «… | Noite de 31 de dezembro de 2026»)
  const limparTitulo = (t: string) => (t === h1NoTitle ? t : textoLimpo(t).replace(/\s+[-|–]\s+[^-|–]{2,60}$/, (f) => (new RegExp(`\\b\\d{1,2} de (?:${MESES.join('|')})\\b`).test(semAc(f)) ? f : '')).replace(/\.$/, '').trim());
  // um <h1> que está dentro do <title> é o título inteiro («Transtejo Soflusa | Plenário TTSL | 7 mai.»: cortar o fim do
  // <title> como se fosse o nome do site levava o dia)
  const h1 = textoLimpo(meta(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || '').replace(/\.$/, '').trim();
  const doTitle = textoLimpo(meta(/<title>([\s\S]*?)<\/title>/i) || '');
  const doOg = textoLimpo(meta(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || '');
  const h1NoTitle = h1.length >= 8 && (doTitle.includes(h1) || doOg.includes(h1)) ? h1 : undefined;
  const candidatos = [
    meta(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i),
    /<h[12][^>]*>([\s\S]*?)<\/h[12]>/i.exec(doArtigo)?.[1],
    h1NoTitle,
    meta(/<title>([\s\S]*?)<\/title>/i),
    meta(/<h1[^>]*>([\s\S]*?)<\/h1>/i),
    meta(/<h3[^>]*>([\s\S]*?)<\/h3>/i), // SIGA da Madeira: o título da notícia é um <h3>
  ].map((t) => limparTitulo(t || '')).filter((t) => t.length >= 8 && !/^(blog|not[ií]cias?|avisos?|comunicados?|home|in[ií]cio)$/i.test(t));
  // o <h1> inteiro quando o og:title lhe cortava o fim («… EM ÉPOCA FESTIVA BRAGA – VIANA DO CASTELO»)
  const titulo = h1NoTitle && candidatos[0] && h1NoTitle.length > candidatos[0].length && h1NoTitle.startsWith(candidatos[0]) ? h1NoTitle : candidatos[0] || '';
  // data: metadados (artigo, JSON-LD), depois «13 de Novembro de 2026» / «25 de Novembro, 2026» / 25/11/2026 no topo
  let publicada: string | null = meta(/<meta[^>]+(?:property|name)=["'](?:article:published_time|published_at|og:published_time|date|dc\.date)["'][^>]+content=["']([^"']+)["']/i)
    || meta(/"datePublished"\s*:\s*"([^"]+)"/i) || meta(/<time[^>]+datetime=["']([^"']+)["']/i) || null;
  // corpo: <article>, <main> ou o bloco do texto (WordPress e afins); senão a página toda
  const bloco = /<article\b[\s\S]*?<\/article>/i.exec(html)?.[0] || /<main\b[\s\S]*?<\/main>/i.exec(html)?.[0]
    || /class=["'][^"']*(?:entry-content|post-content|article-body|news_detail|conteudo|the_content)[^"']*["'][\s\S]{0,30000}/i.exec(html)?.[0] || html;
  const texto = textoLimpo(bloco).slice(0, 6000);
  if (!publicada) {
    // perto do título (o topo da página pode ser só o menu)
    const iT = titulo ? texto.indexOf(titulo) : -1;
    const topo = semAc(texto.slice(Math.max(0, iT), Math.max(0, iT) + 1500));
    const inicioTexto = semAc(texto.slice(0, 1500));
    // «Nos dias 24 e 31 de dezembro de 2026, não há…», «a partir de 1 de janeiro de 2027» são dias do aviso, não a data em que saiu
    // (na Transdev, que não a diz, o dia 31 era tomado pela publicação, tirado do texto, e o aviso ficava três semanas a mais)
    const doAviso = (t: string, k: number) => /(?:\bdias?|\bate|\bao|\ba partir de|\bde|\bdesde|\bentre|\be|\ba|,)\s+$/.test(t.slice(Math.max(0, k - 14), k))
      && !/(?:publicad|atualizad|data)[a-z]*(?:\s+(?:a|em|de|no dia))?:?\s+$/.test(t.slice(Math.max(0, k - 24), k));
    const escrita = (t: string) => [...t.matchAll(new RegExp(`\\b(\\d{1,2}) (?:de )?(${MESES.join('|')}),? (?:de )?(20\\d{2})\\b`, 'g'))].find((m) => !doAviso(t, m.index || 0)) || null;
    const d = escrita(topo) || escrita(inicioTexto);
    const p = /\bdata de (?:publicacao|atualizacao):? *(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/.exec(semAc(texto)); // dita na página: manda (Carris, no fim)
    const n = p || /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/.exec(topo);
    const iso = (a: number, m: number, dd: number) => (m >= 1 && m <= 12 && dd >= 1 && dd <= 31 ? `${a}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}T12:00:00Z` : null);
    // «Dez 16, 2026» (WordPress da MEIO)
    const mc = !d && !p ? new RegExp(`\\b(${MESES.map((m) => m.slice(0, 3)).join('|')})[a-z]* (\\d{1,2}), (20\\d{2})\\b`).exec(topo) : null;
    if (mc) publicada = iso(Number(mc[3]), MESES.findIndex((m) => m.startsWith(mc[1])) + 1, Number(mc[2]));
    else publicada = d && !p ? iso(Number(d[3]), MESES.indexOf(d[2]) + 1, Number(d[1])) : n ? iso(Number(n[3]), Number(n[2]), Number(n[1])) : null;
  }
  if (!titulo || texto.length < 40) return null;
  return { titulo, publicada, texto };
}

/** Aviso de greve a partir de uma página de um operador (puro, para testar) */
export function avisoDoSite(site: SiteOperador, url: string, html: string, agora: Date = new Date()): CentralAlert | { anulada: string[] } | null {
  const a = artigoGenerico(html);
  if (!a) return null;
  // sem título próprio (só o nome do site, como numa página de lista) não é um aviso: o texto juntava notícias do ano
  // todo e uma delas com «greve» dava uma greve da Transtejo Soflusa de junho a maio (8/12/2026)
  if (semAc(a.titulo).replace(/[^a-z0-9]+/g, ' ').trim() === semAc(site.operador).replace(/[^a-z0-9]+/g, ' ').trim()) return null;
  // o texto do aviso começa no título (os menus e rodapés já saíram); o título conta para os dias
  const i = a.texto.indexOf(a.titulo);
  if (site.quem) {
    const q = site.quem(a.texto.slice(0, Math.max(0, i)).slice(-200), a.titulo);
    if (!q) return null;
    site = { ...site, ...q };
  }
  let texto = semCategoriasNoInicio((i >= 0 ? a.texto.slice(i + a.titulo.length) : a.texto).trim());
  // carimbos de data das páginas («25 de Novembro, 2026 em Avisos», a data de alteração no fim do artigo, «Dia 13 de Novembro
  // de 2026 às 12:13») não são dias de greve: saem do texto (um aviso escreve «dia 2 de dezembro», sem vírgula nem hora)
  texto = texto.normalize('NFC')
    .replace(/(?:\bdia\s+)?\b\d{1,2}\s+de\s+[A-Za-zçÇ]+,\s*20\d{2}\b/g, ' ')
    .replace(/(?:\bdia\s+)?\b\d{1,2}\s+de\s+[A-Za-zçÇ]+\s+de\s+20\d{2}\s+(?:às|as)\s+\d{1,2}[:h]\d{2}/gi, ' ');
  // a data de publicação também sai, sempre que aparece com o ano
  if (a.publicada) {
    const p = DateTime.fromISO(a.publicada, { zone: 'Europe/Lisbon' });
    if (p.isValid) {
      const mes = MESES[p.month - 1];
      const reData = new RegExp(`(?:\\bdia\\s+)?\\b0?${p.day}\\s+de\\s+${mes.replace('c', '[cç]')},?\\s+(?:de\\s+)?${p.year}(?:\\s+(?:às|as)\\s+\\d{1,2}[:h]\\d{2})?`, 'gi');
      texto = texto.normalize('NFC').replace(reData, ' ');
      texto = texto.replace(new RegExp(`\\b0?${p.day}[/.-]0?${p.month}[/.-]${p.year}\\b`, 'g'), ' ');
    }
  }
  // plenário de trabalhadores (não é greve): «preveem-se constrangimentos … entre as 13h15 e as 18h15»
  if (RE_PLENARIO.test(semAcentosP(a.titulo)) && !/\bgreve/i.test(a.titulo)) {
    return avisoPlenarioOficial({ operador: site.operador, regiao: site.regiao, municipios: site.municipios, titulo: a.titulo, texto, publicada: a.publicada, url, fonte: FONTE_AVISOS_OPERADORES }, agora);
  }
  // «Horários», «Tarifário»: páginas fixas do site que repetem um excerto do aviso da greve ao lado. Não são o aviso (a 1/1/2027 a
  // página «Horários» do Metro Sul do Tejo punha a greve outra vez a decorrer depois de ela acabar)
  const t0 = semAc(a.titulo);
  if (/^(?:horarios?|tarif[a-z]+|precos?|bilhetes?|titulos?|contact[a-z]+|linhas?|mapas?|rede|percursos?|faqs?|perguntas frequentes|quem somos|sobre nos|servicos|informac(?:ao|oes)|apoio ao cliente|viajar)\b.{0,20}$/.test(t0.trim()) && !/greve|paralisa|minimos/.test(t0)
    && /\bgreve|paralisac/.test(semAc(texto))) return null;
  const greve = avisoGreveOficial({ operador: site.operador, regiao: site.regiao, municipios: site.municipios, titulo: a.titulo, texto, publicada: a.publicada || agora.toISOString(),
    semData: !a.publicada, url, fonte: FONTE_AVISOS_OPERADORES }, agora);
  if (greve || /\bgreve|paralisa|pre-?aviso/.test(semAc(a.titulo))) return greve;
  return avisoServicoOficial(site, url, a.titulo, texto, a.publicada, agora);
}

// ---------------------------------------------------------------------------------
// Avisos do serviço (não greves): desvios, alterações de percurso e de horário, paragens desativadas, interrupções, obras.
// Só com data de publicação (as páginas fixas de horários e serviços não têm) e publicados nos últimos 45 dias, salvo se
// o texto ainda cita um dia futuro. Início: «a partir de [dia] D de mês» ou a publicação; fim: «até D de mês», «de D a D
// de mês», «entre D e D de mês», ou o último dia citado; sem fim escrito, 90 dias se for «a partir de», senão 21.
// ---------------------------------------------------------------------------------
const RE_TITULO_SERVICO = /desvio|alterac|percurso|horario|interrup|condiciona|constrangiment|obras|supress|paragem|paragens|encerra|interdi|suspens|reforco|cancelad|cancelament|nova linha|\blinhas?\b|carreiras?\b|viage(m|ns)|ligac(ao|oes)|circulacao|servico (especial|reduzido)|transito|corte|passagem de ano|ano novo|funcionamento|operacao especial|concertos?|desativacao|terminos?/;
const RE_FORA_SERVICO = /retorno|reposicao|^normaliza|reposto|retoma|volta ao (percurso )?normal|concurso|campanha|passatempo|sorteio|premio|recrutamento|emprego|candidatura|relatorio|contas|resultados|comissao europeia|financiamento|investimento|aniversario|parceria|protocolo|inaugura(?!cao das luzes)|exposicao|cultura|natal solidario|publicidade|fretamento|auditorio|fotografias|espacos comerciais|horario dos parques|acessibilidades|bilheteiras?\b|\blojas?\b|\bbalc(?:ao|oes)\b|horarios? de atendimento|micromobilidade|bicicletas|trotinetes|terminal rodoviario|parques? de estacionamento|^procura n|cresce(?:m|u|ram)? (?:ate )?\d|^(?:rede e horarios|horarios e rede|linha do botanico|linhas e horarios|horarios e percursos)$/;
const MESES_RE = MESES.join('|');

/** «Av. 24 de Julho» e «Campo 24 de Agosto» são nomes de rua, não dias do aviso. */
function eNomeDeRua(texto: string, indice: number): boolean {
  const antes = texto.slice(Math.max(0, indice - 28), indice);
  if (/\b(?:av|avenida|rua|r|campo|largo|praca|alameda|travessa|praceta|calcada|cc|cais|escola|ponte|estadio|bairro|urbanizacao|rotunda|hospital|paragem)\.?\s*$/i.test(antes)) return true;
  // «Rua Dr. Barbosa e 25 de Abril», «(25 de Abril)»: datas da História que são nomes de sítios, salvo se o aviso as trata como dia
  const data = texto.slice(indice, indice + 16);
  return /^(?:25 de abril|5 de outubro|1 de maio|24 de julho|24 de agosto|31 de janeiro|28 de maio|9 de abril)\b(?!\s+de\s+20\d{2})/.test(data)
    && !/(?:\bdias?|\bate|\bate ao|\ba|\bno|\bem|\ba partir de|\bde|\bentre|-feira,?|\bsabado,?|\bdomingo,?|\bferiado(?:s)?(?: de)?)\s+$/.test(antes);
}

/** Intervalos escritos no aviso: «de 3 a 7 de dezembro», «entre os dias 4 e 8 de janeiro», «entre os dias 09 de novembro e 31 de
 *  dezembro», «de 24 de dezembro a 3 de janeiro». Vários → do primeiro dia ao último */
export function intervaloDoTexto(t: string, ref: DateTime): { de: DateTime; ate: DateTime } | null {
  const ano = '(?:\\s+de\\s+(20\\d{2}))?';
  const re = new RegExp(`\\b(?:de|entre|desde)\\s+(?:os?\\s+)?(?:dias?\\s+)?(\\d{1,2})(?:\\s+de\\s+(${MESES_RE})${ano})?\\s+(?:a|e|ate|ate ao)\\s+(?:o\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES_RE})${ano}`, 'g');
  let de: DateTime | null = null, ate: DateTime | null = null;
  for (const m of t.matchAll(re)) {
    let b = diaDe(m[4], m[5], m[6], ref, true);
    let a = diaDe(m[1], m[2] || m[5], m[3] || (m[2] ? undefined : m[6]), ref, true);
    if (!a || !b) continue;
    if (a > b && m[2] && !m[3]) a = a.minus({ years: 1 });
    // em janeiro, «de 22 a 31 de dezembro» são os dias que passaram, não os de daqui a um ano
    if (!m[3] && !m[6] && a > ref.plus({ months: 9 })) { a = a.minus({ years: 1 }); b = b.minus({ years: 1 }); }
    // «no dia 25 de dezembro e 1 de janeiro» são dois dias, não um intervalo («de»/«entre» no início já o exclui, mas não «de 25 … e 1»)
    if (b < a || b.diff(a, 'days').days > 200 || (/^de\b/.test(m[0]) && /\s+e\s+(?:o\s+)?(?:dia\s+)?\d{1,2}\s+de\s+[a-z]+/.test(m[0]))) continue;
    if (!de || a < de) de = a;
    if (!ate || b > ate) ate = b;
  }
  return de && ate ? { de, ate } : null;
}

/** Dias escritos no aviso («13 de dezembro», «3 de janeiro»), pela ordem em que aparecem. */
export function diasCitadosNoTexto(texto: string, ref: DateTime): DateTime[] {
  const t = semAc(texto);
  const out: DateTime[] = [];
  const vistos = new Set<string>();
  const juntar = (d: DateTime | null) => {
    const iso = d?.toISODate();
    if (!d || !iso || vistos.has(iso)) return;
    vistos.add(iso);
    out.push(d);
  };
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})\\s+(?:de\\s+)?(${MESES_RE})\\b(?:\\s+de\\s+(20\\d{2}))?`, 'g'))) {
    if (eNomeDeRua(t, m.index || 0)) continue;
    juntar(diaDe(m[1], m[2], m[3], ref, /\bate(?: ao?)?(?: dia)?\s*$/.test(t.slice(Math.max(0, (m.index || 0) - 20), m.index || 0))));
  }
  // «nos dias 1, 5, 6, 8, 12, 13 de dezembro e 3 de janeiro»
  for (const m of t.matchAll(new RegExp(`\\bdias?\\s+((?:\\d{1,2}\\s*(?:,|e)\\s*)+\\d{1,2})\\s+de\\s+(${MESES_RE})(?:\\s+de\\s+(20\\d{2}))?`, 'g'))) {
    for (const n of m[1].match(/\d{1,2}/g) || []) juntar(diaDe(n, m[2], m[3], ref));
  }
  return out.sort((a, b) => a.toMillis() - b.toMillis());
}

/** Quando o aviso só fala desse dia para dizer a madrugada dele («para 1 de janeiro», «até às 8h00 de 1 de janeiro»): a hora a que
 *  acaba (6h, ou a que lá estiver escrita se for mais tarde). null se o aviso também vale nesse dia */
function fimNaMadrugada(t: string, d: DateTime): DateTime | null {
  const vezes = [...t.matchAll(new RegExp(`\\b0?${d.day}\\s+(?:de\\s+)?${MESES[d.month - 1]}\\b`, 'g'))];
  let fim = d.set({ hour: 6, minute: 0 });
  for (const v of vezes) {
    const m = /(?:madrugada\s+(?:de|do|d[eo] dia)|\bpara\s+(?:o\s+dia|o)?|\b0?([0-8])\s*(?:h|:|horas)\s*(\d{2})?\s*(?:da manha\s+)?(?:do\s+dia|de|do))\s*$/.exec(t.slice(Math.max(0, (v.index || 0) - 40), v.index));
    if (!m) return null;
    const h = m[1] ? d.set({ hour: Number(m[1]), minute: Number(m[2] || 0) }) : fim;
    if (h > fim) fim = h;
  }
  return vezes.length ? fim : null;
}

/** `prazo`: fim de um período («até 31 de dezembro»), sempre para a frente; os outros dias são os mais perto (em janeiro, «31 de dezembro» já passou) */
function diaDe(dia: string, mes: string, ano: string | undefined, ref: DateTime, prazo = false): DateTime | null {
  const m = MESES.indexOf(mes.replace('ç', 'c')) + 1;
  if (m < 1) return null;
  let d = DateTime.fromObject({ year: ano ? Number(ano) : ref.year, month: m, day: Number(dia) }, { zone: 'Europe/Lisbon' });
  if (!d.isValid) return null;
  if (ano) return d;
  return prazo ? (d < ref.minus({ months: 3 }) ? d.plus({ years: 1 }) : d) : anoMaisPerto(d, ref, 3);
}

/** Tipo de um aviso do serviço pelo título e texto */
export function tipoDoAvisoDeServico(t: string): CentralAlert['tipo'] {
  // «Devido a interrupção na Avenida do Mar… efetuam o itinerário normal até…»: a rua é que está cortada, os autocarros andam por outro lado
  if (/interrup[a-z]*(?: (?:de|da|do) (?:circulacao|transito|via))?,? (?:n[ao]s?|em|entre) (?:a |o )?(?:rua|r\b|avenida|av\b|estrada|caminho|c[oº]\b|tunel|travessa|ponte|largo|praca|rotunda|via|e\.?n)/.test(t)
    && !/(?:suspens|sem circulacao|nao ha (?:circulacao|servico))/.test(t)) return 'alteração de percurso';
  if (/interrup|suspens|sem circulacao|nao ha (circulacao|servico)/.test(t)) return 'interrupção';
  if (/paragem (desativad|suprimid|encerrad)|desativacao (provisoria )?de paragem|paragens? (desativad|suprimid|encerrad)/.test(t)) return 'paragem encerrada';
  if (/supress|cancelad|cancelament/.test(t)) return 'cancelamento';
  if (/desvio/.test(t)) return 'desvio';
  if (/percurso|interdi|condiciona|constrangiment/.test(t)) return 'alteração de percurso';
  if (/reforco|prolongamento/.test(t)) return 'reforço de serviço';
  if (/novos? horarios?|nova linha/.test(t)) return 'novo horário';
  if (/horario/.test(t)) return 'alteração de horário';
  if (/obras/.test(t)) return 'obras';
  return 'outros alertas oficiais';
}

/** Linhas citadas («linhas 200, 201 e 300», «Linha 204», «linhas 072, 073», «carreira 3», «Linhas 200 – 201 – 208», «701 | 702 | 5M . IDA») */
export function linhasCitadas(texto: string): string[] {
  const out = new Set<string>();
  const x = String(texto || '');
  const COD = '[A-Z]?\\d{1,4}[A-Z]{0,2}';
  const juntar = (n: string, depois = '') => {
    // «linhas 200 e 201, 4 de janeiro», «18H», «linhas 2027»: não são linhas
    if (/^\d{1,2}H$/i.test(n) || /^20[23]\d$/.test(n) || new RegExp(`^\\s*(?:de\\s+)?(?:${MESES_RE})\\b`).test(semAc(depois))) return;
    out.add(/^\d+$/.test(n) ? String(Number(n)) : n.toUpperCase());
  };
  const daLista = (lista: string, depois: string) => {
    const semParenteses = lista.replace(/\([^)]*\)/g, (p) => ' '.repeat(p.length));
    for (const n of semParenteses.matchAll(new RegExp(`\\b${COD}\\b`, 'gi'))) juntar(n[0], `${semParenteses.slice((n.index || 0) + n[0].length)}${depois}`);
  };
  for (const m of x.matchAll(new RegExp(`\\b(?:linhas?|carreiras?|carreira\\(s\\))\\s*(?:n\\.?\\s*[ºo°]s?\\s*:?\\s*)?((?:${COD}\\b(?:\\s*\\([^)]{1,6}\\))?\\s*(?:,|\\be\\b|\\/|\\||[-–—](?=\\s*[A-Z]?\\d))?\\s*)+)`, 'gi'))) daLista(m[1], x.slice((m.index || 0) + m[0].length, (m.index || 0) + m[0].length + 20));
  // STCP: «402 IDA … VOLTA», «701 | 702 | 703 | 5M . IDA», «904 - 905 . IDA», «201 | 208 | 501 . Fazem término» (o percurso de cada grupo de linhas)
  const grupo = `(?:${COD}\\s*(?:\\||\\/|,|[-–—])\\s*)*${COD}`;
  for (const m of x.matchAll(new RegExp(`\\b(${grupo})\\s*\\.?\\s+(?:IDA|VOLTA|CIRCULAR)\\b`, 'g'))) daLista(m[1], '');
  // e a tabela da Carris: «Carreira. 708 . Percurso alterado … 709 . Funciona apenas entre …»
  if (/\bIDA\b[\s\S]*\bVOLTA\b|\bCarreiras?\s*\.\s*\d{2,3}[A-Z]?\s*\./.test(x)) for (const m of x.matchAll(new RegExp(`(?<=[.:;]\\s{0,2})(${grupo})\\s*\\.\\s+(?=[A-ZÀ-Ú])`, 'g'))) daLista(m[1], '');
  return [...out].slice(0, 60);
}

/** «Carreira nº: 045» não diz o que muda: «Alteração de percurso na carreira 45» */
export function tituloQueDiz(titulo: string, tipo: CentralAlert['tipo']): string {
  const t = titulo.replace(/\s+/g, ' ').trim();
  const m = /^(carreira|linha)s?\s*n\.?\s*[ºo°]s?\s*:?\s*((?:\d{1,3}\s*(?:,|e|\([^)]*\))?\s*)+)$/i.exec(t);
  if (!m) return t;
  const nums = [...new Set((m[2].replace(/\([^)]*\)/g, ' ').match(/\d{1,3}/g) || []).map((n) => String(Number(n))))];
  const oQue = ({ 'alteração de percurso': 'Alteração de percurso', 'alteração de horário': 'Alteração de horário', 'desvio': 'Desvio', 'interrupção': 'Interrupção', 'paragem encerrada': 'Paragem encerrada', 'cancelamento': 'Viagens canceladas', 'obras': 'Obras' } as Record<string, string>)[tipo] || 'Alterações';
  const lista = nums.length > 1 ? `${nums.slice(0, -1).join(', ')} e ${nums[nums.length - 1]}` : nums[0];
  return `${oQue} n${nums.length > 1 ? 'as' : 'a'} ${m[1].toLowerCase()}${nums.length > 1 ? 's' : ''} ${lista}`;
}
/** O início do texto sem as datas previstas (já estão no aviso) nem a fila de números de carreiras, e sem o «Voltar à Lista» do fim */
export function descricaoLimpa(texto: string): string {
  return texto.replace(/\s+/g, ' ').replace(/^[\s.]+/, '')
    .replace(/^data prevista de in[ií]cio:[^A-Za-zÀ-ú]*data prevista de conclus[aã]o:\s*[\d/: ]+(?:\.\s*)?(?:(?:\d{3}\s+)*\d{3}\s*\.\s*)?/i, '')
    .replace(/\s*←\s*Voltar à Lista\.?\s*$/i, '').trim().slice(0, 1500);
}

/** «a partir de 4 de janeiro» (uma mudança que fica), não «a partir das 20h00» nem «a partir da R. Belém, circulam via» (30/12/2026: cortes da
 *  Carris de um só dia, 2, 5, 9 e 12 de dezembro, ficaram três meses na app por causa da rua) */
const RE_A_PARTIR_DE = new RegExp(`\\ba partir d(?:e|o|a|os|as|est[ae]s?)?\\s+(?:de\\s+)?(?:(?:a\\s+|o\\s+)?(?:manha|tarde|noite|madrugada|inicio|principio|meados|final|fim)\\s+d[eoa]\\s+)?(?:proxim[oa]s?\\b|hoje\\b|amanha\\b|agora\\b|dias?\\b|(?:segunda|terca|quarta|quinta|sexta)\\b|[2-6]\\s*[aª.º]*\\s*-?\\s*feira|sabado\\b|domingo\\b|\\d{1,2}\\s+(?:de\\s+)?(?:${MESES_RE})\\b|\\d{1,2}[/.-]\\d{1,2}\\b|(?:${MESES_RE})\\b)`);
const NUMEROS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12 };
/** «até meados de dezembro», «até julho de 2027», «até ao final de janeiro»: o último dia provável */
function fimPorMes(t: string, ref: DateTime): DateTime | null {
  const m = new RegExp(`\\bate\\s+(?:(?:ao?|aos)\\s+)?(?:(inicios?|principios?|meados|fim|fins|final|finais)\\s+d[eo]\\s+(?:mes\\s+de\\s+)?)?(${MESES_RE})\\b(?:\\s+de\\s+(20\\d{2}))?`).exec(t);
  if (!m) return null;
  const dia = /^(?:inicio|principio)/.test(m[1] || '') ? 10 : m[1] === 'meados' ? 20 : 0;
  let d = diaDe('1', m[2], m[3], ref, true);
  if (!d) return null;
  if (!m[3] && d.endOf('month') < ref) d = d.plus({ years: 1 });
  return (dia ? d.set({ day: dia }) : d.endOf('month')).endOf('day');
}
export function avisoServicoOficial(site: SiteOperador, url: string, titulo: string, texto: string, publicada: string | null, agora: Date = new Date()): CentralAlert | null {
  const hoje = DateTime.fromJSDate(agora, { zone: 'Europe/Lisbon' });
  const tTit = semAc(titulo);
  if (!RE_TITULO_SERVICO.test(tTit) || RE_FORA_SERVICO.test(tTit.trim()) || tTit.trim().split(/\s+/).length < 3) return null;
  const t = semAc(`${titulo}. ${texto}`).replace(/\s+/g, ' ');
  // data: a da publicação; senão a do endereço (/2026/07/29/); senão o 1.º dia escrito no aviso («No dia 27 de novembro»)
  let pub: DateTime | null = publicada ? DateTime.fromISO(publicada, { zone: 'Europe/Lisbon' }) : null;
  const nUrl = /\/(20\d{2})\/(\d{2})\/(\d{2})\//.exec(url);
  if (!pub?.isValid && nUrl) pub = DateTime.fromObject({ year: +nUrl[1], month: +nUrl[2], day: +nUrl[3] }, { zone: 'Europe/Lisbon' });
  let doTexto = false;
  if (!pub?.isValid) {
    const d1 = new RegExp(`\\b(?:no\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES_RE})(?:\\s+de\\s+(20\\d{2}))?`).exec(t.slice(0, 1200));
    let d = d1 ? diaDe(d1[1], d1[2], d1[3], hoje.minus({ months: 2 })) : null;
    // «No dia 28, a partir das 15h30» (sem mês): este mês, ou o seguinte se esse dia já passou há mais de 20 dias
    const sóDia = !d ? /\bno(?:\s+proximo)?\s+dia\s+(\d{1,2})\b(?!\s*(?:de|\/))/.exec(t.slice(0, 1200)) : null;
    if (sóDia) {
      let x = hoje.set({ day: Math.min(Number(sóDia[1]), hoje.daysInMonth || 28) }).startOf('day');
      if (hoje.diff(x, 'days').days > 20) x = x.plus({ months: 1 });
      d = x;
    }
    if (!d) return null;
    pub = d; doTexto = true;
  }
  const datasCitadas = diasCitadosNoTexto(t, pub);
  const ultimaCitada = datasCitadas.length ? datasCitadas[datasCitadas.length - 1] : null;
  const aindaDecorre = Boolean(ultimaCitada && ultimaCitada.endOf('day') >= hoje.startOf('day'));
  if (!pub.isValid || pub > hoje.plus({ days: 60 }) || (hoje.diff(pub, 'days').days > (RE_A_PARTIR_DE.test(t.slice(0, 1500)) ? 90 : 45) && !aindaDecorre)) return null; // o prazo de uma mudança que fica são 90 dias
  // a data de alguns sites (Horários do Funchal) é a da mudança, à frente: é o início
  let inicio: DateTime = pub.startOf('day');
  let fim: DateTime | null = null;
  // Horários do Funchal: «Data prevista de início: 20:00. Data prevista de conclusão: 01/01/2027 02:00» (sem dia: o da data do aviso).
  // Sem isto os cortes da noite de passagem de ano ficavam na app até 21 de janeiro
  const previsto = /data prevista de inicio:\s*(?:(\d{1,2})\/(\d{1,2})\/(20\d{2})\s+)?(\d{1,2}):(\d{2})[\s.]*data prevista de conclusao:\s*(?:(\d{1,2})\/(\d{1,2})\/(20\d{2})\s+)?(\d{1,2}):(\d{2})/.exec(t);
  if (previsto) {
    const p = previsto;
    const quando = (d: string, m: string, a: string, h: string, mi: string, base: DateTime) => (d ? DateTime.fromObject({ year: +a, month: +m, day: +d }, { zone: 'Europe/Lisbon' }) : base).set({ hour: +h, minute: +mi, second: 0, millisecond: 0 });
    const a = quando(p[1], p[2], p[3], p[4], p[5], pub.startOf('day'));
    let b = quando(p[6], p[7], p[8], p[9], p[10], a.startOf('day'));
    if (b.isValid && b <= a && !p[6]) b = b.plus({ days: 1 });
    if (a.isValid && b.isValid && b > a) { inicio = a; fim = b; }
  }
  const comHoras = Boolean(previsto && fim);
  const intervalo = comHoras ? null : intervaloDoTexto(t, pub);
  if (intervalo) { inicio = intervalo.de.startOf('day'); fim = intervalo.ate.endOf('day'); }
  if (!fim) {
    const ap = new RegExp(`a partir d[eoa]s?\\s+(?:proxim[oa]\\s+)?(?:[a-z-]+(?:-feira)?,?\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES_RE})(?:\\s+de\\s+(20\\d{2}))?`).exec(t);
    if (ap) { const d = diaDe(ap[1], ap[2], ap[3], pub); if (d) inicio = d.startOf('day'); }
    const ate = new RegExp(`\\bate\\s+(?:ao\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES_RE})(?:\\s+de\\s+(20\\d{2}))?`).exec(t);
    if (ate) { const d = diaDe(ate[1], ate[2], ate[3], pub, true); if (d && d >= inicio) fim = d.endOf('day'); }
    // um só dia («… – 7 de dezembro» no título, «No dia 27 de novembro, entre as 22h00 e as 6h00 do dia seguinte»): esse
    // dia, até às 6h do seguinte (obras e eventos de noite)
    if (!fim && !ap && doTexto && !intervalo) { inicio = pub.startOf('day'); fim = pub.plus({ days: 1 }).set({ hour: 6, minute: 0 }); }
    if (!fim && !ap) {
      const um = new RegExp(`\\b(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES_RE})(?:\\s+de\\s+(20\\d{2}))?`).exec(tTit)
        || new RegExp(`\\bno(?:\\s+proximo)?\\s+dia\\s+(\\d{1,2})\\s+de\\s+(${MESES_RE})(?:\\s+de\\s+(20\\d{2}))?`).exec(t.slice(0, 1200));
      if (um) { const d = diaDe(um[1], um[2], um[3], pub); if (d) { inicio = d.startOf('day'); fim = d.plus({ days: 1 }).set({ hour: 6, minute: 0 }); } }
    }
    // «a partir de …» sem fim: mudança que fica (percurso alternativo, horário novo) enquanto o aviso estiver no site: 90 dias; o resto 21
    if (!fim) fim = inicio.plus({ days: ap || RE_A_PARTIR_DE.test(t.slice(0, 1500)) ? 90 : 21 }).endOf('day');
  }
  if (!fim) fim = inicio.plus({ days: 21 }).endOf('day');
  // «a partir do dia 9 de novembro e com uma duração estimada de 2 semanas»
  const duraTexto = /(?:duracao|periodo|prazo) (?:estimad[oa]|previst[oa]|aproximad[oa]|maxim[oa])?\s*(?:de|:)?\s*(?:cerca de |aproximadamente )?(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|doze)\s*(semanas?|dias|meses|mes)\b/.exec(t);
  const dura = duraTexto ? [duraTexto[0], String(NUMEROS[duraTexto[1]] ?? Number(duraTexto[1])), duraTexto[2]] : null;
  // «a partir do próximo dia 28» (sem mês): o dia 28 mais perto da publicação
  const semMes = !doTexto ? /a partir d[eo]\s+(?:proximo\s+)?dia\s+(\d{1,2})\b(?!\s*(?:de\s|\/|h))/.exec(t.slice(0, 1500)) : null;
  let desdeDia: DateTime | null = null;
  if (semMes && Number(semMes[1]) >= 1 && Number(semMes[1]) <= 31) {
    let d = pub.startOf('day').set({ day: Math.min(Number(semMes[1]), pub.daysInMonth || 28) });
    if (pub.diff(d, 'days').days > 10) d = d.plus({ months: 1 });
    desdeDia = d;
  }
  // vários dias soltos («nos dias 1, 5, 6, 8, 12, 13 de dezembro e 3 de janeiro»): o aviso vale até ao último.
  // A data de publicação não conta como dia do evento.
  // A não ser que o aviso o diga («nos dias 24 e 31 de dezembro», publicado a 31): aí conta.
  const dizODiaPub = new RegExp(`\\bdias?\\s+(?:\\d{1,2}\\s*(?:,|e|a)\\s*)*0?${pub.day}\\b(?:\\s*(?:,|e|a)\\s*\\d{1,2})*\\s+de\\s+${MESES[pub.month - 1]}\\b`).test(t);
  const diasEvento = datasCitadas.filter((d) => doTexto || dizODiaPub || !d.hasSame(pub, 'day'));
  if (comHoras) {
    // já tem o início e o fim escritos
  } else if ((dura || desdeDia) && !intervalo) {
    if (desdeDia) inicio = desdeDia;
    else if (diasEvento.length) inicio = diasEvento[0].startOf('day');
    fim = !dura ? inicio.plus({ days: 90 }).endOf('day') : inicio.plus(dura[2].startsWith('sem') ? { weeks: +dura[1] } : dura[2].startsWith('dia') ? { days: +dura[1] } : { months: +dura[1] }).endOf('day');
  } else if (intervalo) {
    // o intervalo manda; um dia solto depois dele («e no dia 12 de dezembro») ainda conta
    if (ultimaCitada && ultimaCitada > intervalo.ate) fim = ultimaCitada.plus({ days: 1 }).set({ hour: 6, minute: 0 });
  } else if (diasEvento.length) {
    inicio = diasEvento[0].startOf('day');
    // «a partir de 4 de janeiro» é uma mudança que fica; um ou dois dias de festa acabam na madrugada seguinte
    if (RE_A_PARTIR_DE.test(t.slice(0, 1500)) && diasEvento.length === 1) fim = inicio.plus({ days: 90 }).endOf('day');
    else {
      const ultimo = diasEvento[diasEvento.length - 1];
      // «na noite de 31 de dezembro para 1 de janeiro», «às 01h00 do dia 1 de janeiro»: acaba nessa madrugada, não no fim do dia 1
      fim = (diasEvento.length > 1 ? fimNaMadrugada(t, ultimo) : null) || ultimo.plus({ days: 1 }).set({ hour: 6, minute: 0 });
    }
  } else if (ultimaCitada && ultimaCitada.endOf('day') > fim) {
    fim = ultimaCitada.endOf('day');
  }
  const ateMes = !comHoras && !intervalo && !dura ? fimPorMes(t.slice(0, 1500), pub) : null;
  if (ateMes && ateMes > inicio) fim = ateMes;
  // o título diz o dia («Condicionamento de circulação | 31 de dezembro»): acaba na madrugada seguinte, mesmo que o texto fale do dia 1
  const diasTitulo = comHoras || intervalo || /\b(?:a partir|ate|desde)\b/.test(tTit) ? [] : diasCitadosNoTexto(titulo, pub);
  if (diasTitulo.length === 1 && diasTitulo[0] >= inicio.startOf('day')) {
    const madrugada = diasTitulo[0].plus({ days: 1 }).set({ hour: 6, minute: 0 });
    if (fim > madrugada) fim = madrugada;
  }
  // horas num só dia: «entre as 22h00 e as 6h00 do dia seguinte», «das 9h às 17h», «a partir das 15h30»
  const hh = (h: string, m?: string) => ({ hour: Math.min(23, Number(h)), minute: Math.min(59, Number(m || 0)) });
  const corpo = t.slice(0, 1500);
  const janela = /\b(?:entre\s+as|das)\s+(\d{1,2})[h:](\d{2})?\s*(?:horas)?\s+(?:e\s+as|as)\s+(\d{1,2})(?:[h:](\d{2})?)?/.exec(corpo);
  if (comHoras) {
    // idem
  } else if (fim.diff(inicio, 'hours').hours <= 31 && janela) {
    const a = inicio.set(hh(janela[1], janela[2]));
    let b = inicio.set(hh(janela[3], janela[4]));
    if (b <= a) b = b.plus({ days: 1 });
    inicio = a; fim = b;
  } else {
    const desde = /a partir das\s+(\d{1,2})[h:](\d{2})?/.exec(corpo);
    if (desde && inicio.hour === 0 && inicio.minute === 0) inicio = inicio.set(hh(desde[1], desde[2]));
  }
  if (fim.toMillis() < agora.getTime()) return null;
  // um início a meses de distância é uma data do passado lida no ano errado (SMTUC, notícia de setembro sobre a procura)
  if (inicio > hoje.plus({ days: 120 })) return null;
  const tipo = tipoDoAvisoDeServico(t.slice(0, 400));
  const opId = semAc(site.operador).replace(/[^a-z0-9]+/g, '-');
  let h = 0; for (const c of url) h = (h * 31 + c.charCodeAt(0)) | 0;
  const id = `oficial-servico-${opId}-${(h >>> 0).toString(36)}`;
  const start = inicio.toUTC().toISO()!, end = fim.toUTC().toISO()!;
  return {
    id, external_id: id, tipo, título: tituloQueDiz(titulo, tipo), descrição: descricaoLimpa(texto),
    operador: site.operador, linhas: linhasCitadas(`${titulo}. ${texto.slice(0, 5000)}`), paragens: [],
    região: site.regiao, municípios: site.municipios,
    start_datetime: start, end_datetime: end, published_datetime: pub.toUTC().toISO() || start,
    source: FONTE_AVISOS_OPERADORES, source_url: url, last_update: agora.toISOString(),
    status: Date.parse(start) > agora.getTime() ? 'Futuro' : 'Ativo',
    severity: tipo === 'interrupção' ? 'Grave' : 'Moderada',
  };
}

/** A página é o aviso de uma greve que já passou: lida à data em que saiu, dava o aviso */
export function eGreveQueAcabou(site: SiteOperador, url: string, html: string, agora: Date): boolean {
  const publicada = artigoGenerico(html)?.publicada;
  const quando = publicada ? Date.parse(publicada) : NaN;
  if (!Number.isFinite(quando) || quando > agora.getTime()) return false;
  const a = avisoDoSite(site, url, html, new Date(quando + 60_000));
  return Boolean(a && 'tipo' in a && a.tipo === 'greve');
}

const UA = { 'User-Agent': 'PAROU.PT/AlertCenter/2.0 (+https://parou.pt)' };
const cache = new Map<string, { quando: number; html: string | null }>();
async function pagina(url: string, validadeMs: number): Promise<string | null> {
  const c = cache.get(url);
  if (c && Date.now() - c.quando < validadeMs) return c.html;
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(18_000), redirect: 'follow' });
    const html = r.ok ? await r.text() : null;
    cache.set(url, { quando: Date.now(), html: html ?? c?.html ?? null });
    if (cache.size > 300) for (const k of [...cache.keys()].slice(0, 100)) cache.delete(k);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return html;
  } catch (e) {
    cache.set(url, { quando: Date.now() - validadeMs / 2, html: c?.html ?? null });
    throw e;
  }
}

let ultimaLeitura = 0;
/**
 * Lê os sites dos operadores (no máximo de 10 em 10 min). Devolve os avisos de greve, as greves anuladas e os operadores cujo
 * site não respondeu (para os erros das fontes).
 */
/** Operador cuja página de avisos respondeu: as ligações que lá estavam, as páginas de aviso que se leram bem e, dessas, as de
 *  greves que já acabaram (o aviso continua no site, mas já não vale) */
export interface LeituraOperador { operador: string; host?: string; ligacoes: string[]; lidas: string[]; acabadas?: string[] }
export async function lerAvisosDosOperadores(agora: Date = new Date(), forcar = false): Promise<{ avisos: CentralAlert[]; anuladas: Array<{ operador: string; dias: string[]; url?: string }>; falhas: string[]; lidos: LeituraOperador[] } | null> {
  if (!forcar && Date.now() - ultimaLeitura < 10 * 60_000) return null;
  ultimaLeitura = Date.now();
  const avisos: CentralAlert[] = [];
  const anuladas: Array<{ operador: string; dias: string[]; url?: string }> = [];
  const falhas: string[] = [];
  const lidos: LeituraOperador[] = [];
  await Promise.all(SITES_OPERADORES.map(async (site) => {
    let lista: string | null = null;
    let base = '';
    for (const p of site.paginas) {
      try { lista = await pagina(p, 9 * 60_000); base = p; if (lista) break; } catch { /* a seguinte */ }
    }
    if (!lista) { falhas.push(site.operador); return; }
    // todas as páginas do operador (a Carris põe a passagem de ano na homepage e não na lista; a STCP põe a operação
    // da noite de Ano Novo nas notícias). Antes lia-se só a primeira que respondia.
    const lidasPaginas: Array<{ html: string; base: string }> = [{ html: lista, base }];
    for (const p of site.paginas) {
      if (p === base) continue;
      try {
        const html = await pagina(p, 9 * 60_000);
        if (html) lidasPaginas.push({ html, base: p });
      } catch { /* a outra página chega */ }
    }
    const ligacoes = ligacoesDasPaginas(lidasPaginas);
    const lidas: string[] = [];
    const acabadas: string[] = [];
    lidos.push({ operador: site.operador, host: new URL(site.paginas[0]).hostname, ligacoes, lidas, acabadas });
    const fila = [...ligacoes];
    const trabalhadores = Array.from({ length: Math.min(4, fila.length) }, async () => {
      while (fila.length) {
        const url = fila.shift();
        if (!url) return;
        try {
          const html = await pagina(url, 10 * 60_000);
          if (!html) continue;
          lidas.push(url);
          const a = avisoDoSite(site, url, html, agora);
          if (!a) { if (eGreveQueAcabou(site, url, html, agora)) acabadas.push(url); continue; }
          if ('anulada' in a) anuladas.push({ operador: site.operador, dias: a.anulada, url });
          else if (!avisos.some((x) => x.id === a.id || (x.operador === a.operador && x.título === a.título && x.start_datetime === a.start_datetime && x.descrição === a.descrição))) avisos.push(a);
        } catch { /* um aviso que falha não estraga os outros */ }
      }
    });
    await Promise.all(trabalhadores);
  }));
  return { avisos, anuladas, falhas, lidos };
}
