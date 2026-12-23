// Idioma da app (português por omissão; as outras línguas, em linguas.ts, são para turistas e estrangeiros).
// Os textos escrevem-se em português no código e passam por t(); os dicionários (en.ts, es.ts, …) dão as outras
// versões. Só se descarrega o dicionário do idioma em uso (o português não precisa de nenhum). Se faltar uma
// tradução, aparece o inglês e, por fim, o português (nunca fica um buraco no ecrã).
// Mudar de idioma guarda a escolha e recarrega a página (simples e sem estados a meio).

import { eIdioma, IDIOMAS, LANG_HTML, LOCALES, type Idioma } from './linguas';
export { eIdioma, IDIOMAS, type Idioma };
const CHAVE = 'parou_idioma';

// Robôs que correm JavaScript (o Google, o Bing…): ficam no português, que é a versão principal da página
const ROBO = /bot|crawl|spider|slurp|google|bing|duckduck|baidu|yandex|lighthouse|headless/i;

/**
 * Idioma do telemóvel/computador, para quem abre a PAROU pela primeira vez. Percorre as línguas preferidas da pessoa
 * pela ordem dela (quem tem espanhol e depois português fica em português). Sem nenhuma das nossas, o inglês serve
 * mais gente do que o português (antes toda a gente via a app em português: 4 em cada 10 visitas vêm de aparelhos
 * noutra língua e saíam mais depressa).
 */
export function idiomaDoAparelho(linguas: readonly string[], agente = ''): Idioma {
  if (ROBO.test(agente)) return 'pt';
  const lista = linguas.map((l) => String(l || '').toLowerCase().trim()).filter(Boolean);
  for (const l of lista) {
    const base = l.split(/[-_]/)[0];
    if (eIdioma(base)) return base;
  }
  return lista.length ? 'en' : 'pt';
}

function lerIdioma(): Idioma {
  try {
    const url = new URLSearchParams(window.location.search).get('lang');
    if (eIdioma(url)) { localStorage.setItem(CHAVE, url); return url; }
    const guardado = localStorage.getItem(CHAVE);
    if (eIdioma(guardado)) return guardado;
    // Páginas do servidor noutra língua (/en/…, /de/…, /fr/…) guardam a escolha num cookie
    // (o "pt" do cookie não conta: a app escrevia-o sozinha a toda a gente)
    const cookie = /(?:^|;\s*)parou_idioma=([a-z]{2})(?:;|$)/.exec(document.cookie || '')?.[1];
    if (eIdioma(cookie) && cookie !== 'pt') return cookie;
    // Quem já usava a PAROU (sempre em português) continua igual até escolher outra língua
    if (localStorage.getItem('parou_bemvindo')) return 'pt';
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    return idiomaDoAparelho(nav?.languages?.length ? nav.languages : [nav?.language || ''], nav?.userAgent || '');
  } catch {}
  return 'pt';
}

export const idioma: Idioma = typeof window === 'undefined' ? 'pt' : lerIdioma();

// O servidor também fala outros idiomas nas páginas que desenha (cidades, linhas, greves…): diz-lhe o idioma por cookie.
function guardarCookie(i: Idioma) {
  try { document.cookie = `${CHAVE}=${i};path=/;max-age=31536000;samesite=lax`; } catch {}
}
if (typeof document !== 'undefined') guardarCookie(idioma);
if (typeof document !== 'undefined') document.documentElement.lang = LANG_HTML[idioma];

type Dicionario = Record<string, string>;
let DIC: Dicionario = {};
let ALTERNATIVA: Dicionario = {};

// Carrega só o que o idioma precisa; os módulos que usam t() só arrancam depois disto (await no topo do módulo).
if (typeof window !== 'undefined') {
  const carregar: Partial<Record<Idioma, () => Promise<Dicionario>>> = {
    es: () => import('./es').then((m) => m.ES), fr: () => import('./fr').then((m) => m.FR), de: () => import('./de').then((m) => m.DE),
    it: () => import('./it').then((m) => m.IT), nl: () => import('./nl').then((m) => m.NL), pl: () => import('./pl').then((m) => m.PL),
  };
  if (idioma === 'en') DIC = (await import('./en')).EN;
  else if (carregar[idioma]) [DIC, ALTERNATIVA] = await Promise.all([carregar[idioma]!(), import('./en').then((m) => m.EN)]);
}

/** Traduz um texto (escrito em português). Variáveis: t('{n} paragens', { n: 3 }) */
export function t(pt: string, vars?: Record<string, string | number>): string {
  let s = idioma === 'pt' ? pt : (DIC[pt] ?? ALTERNATIVA[pt] ?? pt);
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Frases da Comunidade e das festas: um dicionário à parte, que só se descarrega onde é preciso (o português não precisa) */
let comunidade: Promise<void> | null = null;
export function carregarComunidade(): Promise<void> {
  if (idioma === 'pt') return Promise.resolve();
  const ficheiros: Record<Exclude<Idioma, 'pt'>, () => Promise<{ COMUNIDADE: Dicionario }>> = {
    en: () => import('./comunidade/en'), es: () => import('./comunidade/es'), fr: () => import('./comunidade/fr'), de: () => import('./comunidade/de'),
    it: () => import('./comunidade/it'), nl: () => import('./comunidade/nl'), pl: () => import('./comunidade/pl'),
  };
  comunidade ||= ficheiros[idioma]().then((m) => { DIC = { ...m.COMUNIDADE, ...DIC }; }).catch(() => { comunidade = null; });
  return comunidade;
}
/** Há tradução feita à mão para este texto? */
export const temTraducao = (pt: string): boolean => idioma === 'pt' || pt in DIC;

/** Texto que vem de fora em português (títulos dos avisos, notícias) na língua da app, se o servidor já o traduziu */
export function naLingua(pt: string, traducoes?: Partial<Record<string, string>> | null): string {
  return (idioma !== 'pt' && traducoes?.[idioma]) || pt;
}

/** Plural simples: tn(n, '{n} paragem', '{n} paragens'). O francês trata 0 como singular ("0 arrêt"). */
export function tn(n: number, um: string, varios: string, vars?: Record<string, string | number>): string {
  const singular = idioma === 'fr' ? n >= 0 && n < 2 : n === 1;
  return t(singular ? um : varios, { n, ...(vars || {}) });
}

export function mudarIdioma(novo: Idioma): void {
  try { localStorage.setItem(CHAVE, novo); } catch {}
  guardarCookie(novo);
  const url = new URL(window.location.href);
  url.searchParams.delete('lang');
  window.location.replace(url.toString());
}

/** Locale para datas e horas */
export const LOCALE = LOCALES[idioma];
