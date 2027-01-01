// =====================================================================================
// PAROU.PT — Páginas públicas para os motores de pesquisa (SEO)
//
// HTML feito no servidor (rápido, sem JavaScript) para cada operador, linha e paragem, mais
// /greves, /pesquisa e os sitemaps. Cada página tem conteúdo próprio e útil (horários reais,
// próximas partidas, paragens perto), dados estruturados (schema.org) e liga às outras e à app.
// =====================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { paragemComVisitas } from './paragensVisitadas';
import type { Express, Request, Response, NextFunction } from 'express';
import { dentroDoLimite, ipDe } from '../limites';
import { CIDADES, N_CIDADES_PRINCIPAIS, naCidade } from '../../data/cidades';
import { linhasDasCidades } from '../linhasDasCidades';
import { tituloDeAviso } from '../../utils/textoAviso';
import { zonaDoId } from '../../utils/fuso';
import { DateTime } from 'luxon';
import { AsyncLocalStorage } from 'node:async_hooks';
import { obterIndice, paragensPerto, modoDoTipo, NOME_REGIAO, type Linha, type GrupoParagem, type Operador } from './indice';
import { horarioDaLinha, linhasDaParagem, NOME_TIPO_DIA, partidasNoDia, proximoDia, type HorarioLinha, type TipoDia, temViagensUnir, todasAsPartidas } from './horarios';
import { segundosDeHoje } from '../horaDeServico';
import { linhasCM, paragensCM, padraoCM, partidasPadrao, passagensHojeCMComEstado } from './carrisMetropolitana';
import { getDatabase } from '../db/gtfsDatabase';
import { html, hora, cortar, slug, nomeBonito, descricaoInteira } from './texto';
import { LinesEngine } from '../linesEngine';
import { isDadosProntosPronto, getManifestData, getVersaoBaseAtiva } from '../dadosProntos';
import { obterGreves, type GreveResumo } from '../alertasEngine';
import { obterIncidentes, type IncidenteProtecaoCivil } from '../fogosEngine';
import { scriptVisita } from './scriptVisita';
import { chipLegivel } from '../../utils/contraste';
import { escolherLinhaAtual } from '../../utils/linhaAntiga';
import { tituloLinha, descricaoLinha, type DadosTituloLinha } from './titulos';
import { maisProcuradas } from '../estatisticas';
import { CacheLimitada } from '../cacheLimitada';
import { atribuicaoNaLingua } from '../../utils/atribuicoes';
import { AEROPORTOS, resumoAeroporto, ordenarLinhasAeroporto, type Aeroporto, type LinhaAeroporto } from '../../seo/aeroportos';
import { HOSPITAIS, UNIVERSIDADES, paragemConfirmaLugar, type Lugar, type TipoLugar } from '../../seo/lugares';
import { FEEDS_COM_FAMILIAS, familias, principal } from '../../seo/familiasLinhas';
import { proximasDoDia } from '../../seo/proximas';
import { respostaGreves } from '../../seo/respostaGreves';
import { IDIOMAS, eIdioma, LOCALES, LANG_HTML, NOME_IDIOMA, type Idioma } from '../../i18n/linguas';
import { fraseNova, GREVES_NOVAS } from './frasesNovas';
import { GUIAS, TEXTOS, PASTA_GUIAS, caminhoGuia, caminhoGuias, guiaPorSlug, dadosDoGuia, numerosDe, pelaOrdemDoDia, textoDuracao, type Guia } from './guias';
import { urlHttpSeguro } from '../../utils/urlHttpSeguro';
import { marcaSvg } from '../../marca';
const PASTAS_GUIAS = new Set(Object.values(PASTA_GUIAS));

const SITE = 'https://parou.pt';
const ZONA = 'Europe/Lisbon';

// ------------------------------------------------------------------------------------
// Idioma. As páginas são escritas em português e têm versões em inglês, alemão e francês com endereço próprio
// (/en/…, /de/…, /fr/…), para o Google as mostrar a quem pesquisa nessas línguas (ligadas entre si por hreflang).
// Sem prefixo é sempre o português; quem escolheu outra língua (cookie parou_idioma) é levado à versão dela.
// O idioma do pedido segue o código através de um AsyncLocalStorage (várias páginas são montadas em funções assíncronas).
// ------------------------------------------------------------------------------------
type Lang = Idioma;
export const LINGUAS_PREFIXO = ['en', 'de', 'fr'] as const;
/** Línguas com página inicial, guias e greves próprias; o resto do site abre em inglês (não se fazem milhares de páginas iguais) */
export const LINGUAS_GUIAS = ['es', 'it', 'nl', 'pl'] as const;
const eLinguaGuia = (l: Lang): l is (typeof LINGUAS_GUIAS)[number] => (LINGUAS_GUIAS as readonly string[]).includes(l);
const COMPLETAS: Lang[] = ['pt', 'en', 'de', 'fr'];
const idiomaPedido = new AsyncLocalStorage<Lang>();
const lang = (): Lang => idiomaPedido.getStore() || 'pt';
const PREFIXO: Record<Lang, string> = { pt: '', en: '/en', de: '/de', fr: '/fr', es: '/es', it: '/it', nl: '/nl', pl: '/pl' };
/** /greves em cada língua: nas línguas novas o endereço leva a palavra que as pessoas procuram */
const CAMINHO_GREVES: Record<Lang, string> = { pt: '/greves', en: '/en/greves', de: '/de/greves', fr: '/fr/greves', es: '/es/huelgas', it: '/it/scioperi', nl: '/nl/stakingen', pl: '/pl/strajki' };
/** Endereço de uma página do servidor numa língua ("/" em inglês é "/en") */
export function urlNoIdioma(caminho: string, l: Lang): string {
  if (l === 'pt') return caminho;
  return caminho === '/' ? PREFIXO[l] : `${PREFIXO[l]}${caminho}`;
}
/** Caminhos das páginas feitas aqui (têm versão em cada língua) */
const ROTA_SEO = /^\/(linhas|linha|paragens|paragem|cidades|cidade|aeroportos|aeroporto|hospitais|hospital|universidades|universidade|greves|incendios|pesquisa)(?=[/?#]|$)/;
/** Páginas da app (React): noutra língua abrem a app nessa língua (?lang=) */
const ROTA_APP = /^\/(mapa|alertas|sobre|privacidade|termos|apagar-conta|contactar|comunidade|transportes|ocorrencias|favoritos|reclamacoes|cobertura|catalogo|ecra)(?=[?#]|$)/;
/**
 * Numa página noutra língua, as ligações para outras páginas do servidor ficam na mesma língua (/en/linhas/…) e as da app
 * abrem a app nessa língua. Os ficheiros (/fontes, /_e.js, imagens) não mudam.
 */
function localizarLigacoes(doc: string, l: Lang): string {
  if (l === 'pt') return doc;
  const pre = eLinguaGuia(l) ? PREFIXO.en : PREFIXO[l];
  if (eLinguaGuia(l)) doc = doc.replace(/href="\/greves"/g, `href="${CAMINHO_GREVES[l]}"`);
  const comLang = (url: string) => `${url}${url.includes('?') ? '&' : '?'}lang=${l}`;
  return doc
    .replace(/(href|action)="(\/[^"]*)"/g, (m, attr: string, url: string) => {
      if (url.startsWith('//')) return m;
      if (ROTA_SEO.test(url)) return `${attr}="${pre}${url}"`;
      if (url === '/' || url.startsWith('/?') || url.startsWith('/#')) return `${attr}="${comLang(url)}"`;
      if (ROTA_APP.test(url)) return `${attr}="${comLang(url)}"`;
      return m;
    })
    .replace(/(["'])https:\/\/parou\.pt(\/(?:linhas|paragens|cidades?|greves|incendios|pesquisa)(?=[/?#"']|$)[^"']*)\1/g, (_m, q: string, resto: string) => `${q}https://parou.pt${pre}${resto}${q}`);
}
/** "Não é português": a base das outras versões é o inglês; o alemão e o francês traduzem por cima, e onde faltar fica o inglês */
const emIngles = (): boolean => lang() !== 'pt';
/** Texto no idioma do pedido: L('português', 'english', 'deutsch', 'français'). Sem alemão/francês, aparece o inglês. */
const L = (pt: string, ingles: string, de?: string, fr?: string): string => {
  const l = lang();
  return l === 'pt' ? pt : l === 'de' ? (de ?? ingles) : l === 'fr' ? (fr ?? ingles) : eLinguaGuia(l) ? fraseNova(ingles, LINGUAS_GUIAS.indexOf(l)) : ingles;
};
/** Um texto nos quatro idiomas (dados como as alternativas de greve) */
interface Textos { pt: string; en: string; de: string; fr: string }
const LT = (t: Textos): string => L(t.pt, t.en, t.de, t.fr);
const OG_LOCALES: Record<Lang, string> = { pt: 'pt_PT', en: 'en_GB', de: 'de_DE', fr: 'fr_FR', es: 'es_ES', it: 'it_IT', nl: 'nl_NL', pl: 'pl_PL' };
const LOCALE = (): string => LOCALES[lang()];
const num = (n: number): string => n.toLocaleString(LOCALE());
/** Língua pedida no endereço (/en/…): posta pelo primeiro passo do servidor (ver registarPrefixosIdioma) */
const idiomaDoEndereco = (req: Request): Lang | undefined => (req as any).parouIdiomaUrl as Lang | undefined;
const eLang = eIdioma;
/** Primeiro passo de cada rota: fixa o idioma do pedido para tudo o que vem a seguir */
const comIdioma = (req: Request, res: Response, next: NextFunction) => {
  const doEndereco = idiomaDoEndereco(req);
  if (doEndereco) return idiomaPedido.run(doEndereco, () => next());
  // Sem prefixo: ?lang=en leva à versão inglesa; quem escolheu outra língua (cookie) também lá vai parar
  const q = String(req.query.lang || '');
  const c = /(?:^|;\s*)parou_idioma=(en|de|fr|es|it|nl|pl)(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  const quer0: Lang | undefined = eLang(q) ? q : (c as Lang | undefined);
  const greves = req.path === '/greves';
  // Espanhol, italiano, neerlandês e polaco só têm página própria das greves; as outras abrem em inglês
  const quer: Lang | undefined = quer0 && eLinguaGuia(quer0) && !greves ? 'en' : quer0;
  if (req.method === 'GET' && quer && quer !== 'pt') {
    const url = new URL(req.originalUrl, SITE);
    url.searchParams.delete('lang');
    res.setHeader('Vary', 'Cookie');
    return void res.redirect(eLang(q) ? 301 : 302, `${greves ? CAMINHO_GREVES[quer] : `${PREFIXO[quer]}${url.pathname}`}${url.search}`);
  }
  idiomaPedido.run('pt', () => next());
};

/**
 * Primeiro passo do servidor (antes de todas as rotas): /en/…, /de/… e /fr/… passam a ser o mesmo pedido sem o prefixo,
 * com a língua guardada no pedido. Páginas da app (/en/mapa) abrem a app nessa língua.
 */
export function registarPrefixosIdioma(app: Express) {
  app.use((req, res, next) => {
    const m = /^\/(en|de|fr|es|it|nl|pl)(\/.*)?$/.exec(req.path);
    if (!m) return next();
    const l = m[1] as Lang;
    const resto = m[2] || '/';
    // Guias (/en/guides/…, /es/guias/…) e greves nas línguas novas (/es/huelgas): endereços com a palavra de cada língua
    const g = resto.endsWith('/') ? null : /^\/([a-z]+)(\/[a-z0-9-]+)?$/.exec(resto);
    if (g && PASTAS_GUIAS.has(g[1])) {
      if (g[1] !== PASTA_GUIAS[l]) return void res.redirect(301, `${caminhoGuias(l)}${g[2] || ''}`);
      (req as any).parouIdiomaUrl = l;
      req.url = `/guias${g[2] || ''}${req.url.slice(req.path.length)}`;
      return next();
    }
    if (eLinguaGuia(l)) {
      if (`/${l}${resto}` === CAMINHO_GREVES[l]) { (req as any).parouIdiomaUrl = l; req.url = `/greves${req.url.slice(req.path.length)}`; return next(); }
      if (resto === '/greves') return void res.redirect(301, CAMINHO_GREVES[l]);
      if (resto !== '/' && ROTA_SEO.test(resto)) return void res.redirect(302, `/en${req.originalUrl.slice(3)}`);
    }
    if (resto !== '/' && resto.endsWith('/')) return void res.redirect(301, `/${l}${resto.replace(/\/+$/, '')}${req.url.slice(req.path.length)}`);
    if (resto !== '/' && !ROTA_SEO.test(resto)) {
      // Não é uma página do servidor: abre a app nessa língua
      const url = new URL(req.originalUrl.slice(l.length + 1) || '/', SITE);
      url.searchParams.set('lang', l);
      return void res.redirect(302, `${url.pathname}${url.search}`);
    }
    (req as any).parouIdiomaUrl = l;
    req.url = `${resto}${req.url.slice(req.path.length)}`;
    next();
  });
}

// ------------------------------------------------------------------------------------
// Moldura comum
// ------------------------------------------------------------------------------------
interface Migalha { nome: string; url: string }
interface OpcoesPagina {
  titulo: string;
  descricao: string;
  caminho: string; // canónico, ex.: /linhas/stcp (em português; nas outras línguas leva o prefixo)
  /** false = esta página só existe em português para os motores de pesquisa (as versões noutras línguas não são indexadas) */
  outrasLinguas?: boolean;
  /** endereço próprio em cada língua (guias, greves); sem isto é o mesmo caminho com o prefixo da língua */
  caminhos?: Partial<Record<Lang, string>>;
  corpo: string;
  migalhas?: Migalha[];
  jsonld?: object[];
  indexar?: boolean;
  imagem?: string;
  /** JavaScript extra no fim da página (ex.: horários da UNIR pedidos à AMP pelo browser) */
  script?: string;
}

const LOGO_SVG = marcaSvg(34);

// Letras da marca servidas pelo próprio site (sem pedidos ao Google; o ficheiro vem em paralelo com a página)
const FONTES_CSS = [400, 500, 600, 700, 800].map((p) => `@font-face{font-family:"Plus Jakarta Sans";font-style:normal;font-weight:${p};font-display:swap;src:url(/fontes/plusjakarta-${p}.woff2) format("woff2")}`).join('');

const CSS = `
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:#fff;color:#0B1528;font:16px/1.55 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:inherit}:focus-visible{outline:3px solid #0B1528;outline-offset:2px;box-shadow:0 0 0 2px #fff;border-radius:4px}html[data-tema=escuro] :focus-visible{outline-color:#F2F2F0;box-shadow:0 0 0 2px #161618}main{max-width:880px;margin:0 auto;padding:16px 16px 48px}
header.topo{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid #E4E8EE}
.topo-in{max-width:880px;margin:0 auto;height:56px;padding:0 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.marca{display:flex;align-items:center;gap:9px;text-decoration:none;font:800 22px/1 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.04em}
.btn{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 18px;border-radius:999px;background:#0B1528;color:#fff;text-decoration:none;font-weight:600;font-size:15px;line-height:1.25}
.btn.laranja{background:#FF6B1A;color:#0B1528}.btn.claro{background:#F4F6F8;color:#0B1528}
nav.migalhas{font-size:14px;color:#56657B;margin:4px 0 10px;display:flex;flex-wrap:wrap;gap:4px}nav.migalhas a,nav.migalhas span{color:#56657B;text-decoration:none;display:inline-flex;align-items:center;min-height:24px}nav.migalhas a:hover{text-decoration:underline}
h1{font-size:30px;font-weight:800;line-height:1.15;margin:6px 0 10px;letter-spacing:-.03em;text-wrap:balance}h2{font-size:20px;font-weight:700;letter-spacing:-.02em;margin:28px 0 10px;line-height:1.25;text-wrap:balance}main p>.btn{margin:0 8px 8px 0}h3{font-size:17px;margin:18px 0 8px}main p{max-width:66ch}
.sub{color:#475569;margin:0 0 14px}.resposta{font-size:16px;line-height:1.55;color:#334155;max-width:62ch}.nota{font-size:14px;color:#56657B;max-width:70ch}
.chip{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:28px;padding:2px 8px;border-radius:9px;font:700 14px/1 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:-.01em;font-variant-numeric:tabular-nums;color:#fff;background:#0B1528;flex-shrink:0}
.cartao{border:1px solid #E4E8EE;border-radius:20px;padding:14px 16px;margin:12px 0;background:#fff}
.resumo{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}
.resumo div{background:#F4F6F8;border-radius:12px;padding:10px 12px}.resumo b{display:block;font:700 20px/1.2 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:-.02em}.resumo span{font-size:14px;color:#475569}
ul.lista{list-style:none;margin:0;padding:0;border:1px solid #E4E8EE;border-radius:20px;overflow:hidden}
ul.lista li{border-top:1px solid #E4E8EE}ul.lista li:first-child{border-top:0}
ul.lista a,ul.lista .linha{display:flex;align-items:center;gap:12px;padding:11px 14px;text-decoration:none;min-height:52px}
ul.lista a:hover{background:#F7F9FB}.lista .t{flex:1;min-width:0}.lista .t small{display:block;color:#56657B;font-size:14px}
.lista .dir{color:#56657B;font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums}
ol.percurso{list-style:none;margin:0;padding:0 0 0 6px}ol.percurso li{position:relative;padding:6px 0 6px 22px;border-left:3px solid #E4E8EE}
ol.percurso li:before{content:"";position:absolute;left:-7px;top:13px;width:11px;height:11px;border-radius:50%;background:#fff;border:3px solid #0B1528}
ol.percurso a{text-decoration:none;display:block;margin:-6px 0;padding:6px 0}ol.percurso a:hover{text-decoration:underline}ol.percurso small{color:#56657B;margin-left:6px;font-variant-numeric:tabular-nums;font-size:14px}
table.horas{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}table.horas td{padding:5px 8px;border-top:1px solid #E4E8EE;vertical-align:top}
table.horas td:first-child{font:700 15px/1.55 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;width:44px;color:#0B1528}table.horas td:last-child{color:#334155;word-spacing:6px}
details{border:1px solid #E4E8EE;border-radius:14px;margin:10px 0;overflow:hidden}details>summary{cursor:pointer;padding:12px 14px;font-weight:600;list-style:none;display:flex;justify-content:space-between;gap:8px}
details>summary::-webkit-details-marker{display:none}details>summary:after{content:"+";color:#56657B;font-weight:700}details[open]>summary:after{content:"–"}details .dentro{padding:0 14px 12px}
.partidas .hora{font:700 19px/1.15 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:-.02em;font-variant-numeric:tabular-nums;text-align:right}.partidas .hora small{display:block;font:500 13px/1.4 "Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:0;color:#475569}
.grelha{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.grelha a{display:block;border:1px solid #E4E8EE;border-radius:16px;padding:12px 14px;text-decoration:none}.grelha a:hover{border-color:#0B1528}.grelha small{color:#56657B;display:block;font-size:14px}
form.pesquisa{display:flex;gap:8px;margin:14px 0}form.pesquisa input{flex:1;min-width:0;height:48px;border:1px solid #E4E8EE;border-radius:999px;padding:0 18px;font:inherit;background:#F4F6F8}
.paginas{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0}.paginas a,.paginas span{padding:6px 11px;border-radius:9px;background:#F4F6F8;text-decoration:none;font-size:14px}.paginas span{background:#0B1528;color:#fff}
.aviso{background:#FFF4EC;border:1px solid #FFD9C2;border-radius:14px;padding:12px 14px;margin:12px 0}
.grelha.estreita{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))}.grelha.ops{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.grelha a b{overflow-wrap:break-word}
.resumo.duplo{grid-template-columns:repeat(2,1fr)}@media(min-width:640px){.resumo.duplo{grid-template-columns:repeat(4,1fr)}}
ul.lista li.fogo{padding:12px 14px}
.proximas .lista details{margin:0;border:0;border-radius:0;background:none}.proximas .lista summary{display:flex;align-items:center;gap:12px;padding:11px 14px;min-height:48px;font-weight:400}.proximas .lista .dentro{padding:2px 14px 14px}.saidas{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}.saidas button{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid #E4E8EE;background:none;color:inherit;font:700 16px/1 inherit;font-family:inherit;font-variant-numeric:tabular-nums;cursor:pointer}.saidas button[aria-pressed=true]{background:#FF6B1A;border-color:#FF6B1A;color:#111}.saidas button:disabled{cursor:default}.proximas ol.percurso b{font-variant-numeric:tabular-nums;margin-right:6px}.proximas+.resposta{margin-top:16px}main p.localidades{display:flex;flex-wrap:wrap;gap:8px;max-width:none}.localidades a{display:inline-flex;align-items:center;min-height:40px;padding:4px 14px;border:1px solid #E4E8EE;border-radius:999px;text-decoration:none;font-size:15px}.btn.guardar{border:1px solid #C9D0DA;background:none;color:inherit;font-family:inherit;cursor:pointer}.btn.guardar[aria-pressed=true]{border-color:#FF6B1A}.proximas .lista .dir{color:inherit;font-weight:700;white-space:normal;text-align:right}.proximas h2{margin-top:18px}.fogo .l1{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}.fogo .l1 b{font-size:17px;line-height:1.25}
.fogo .onde{margin-top:2px}.fogo .meta{margin-top:2px;font-size:14px;color:#56657B;font-variant-numeric:tabular-nums}
.estado{display:inline-flex;align-items:center;gap:6px;min-height:24px;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:700;letter-spacing:.02em;line-height:1.25}
.estado:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
footer.rodape{border-top:1px solid #E4E8EE;background:#F4F6F8;color:#475569;font-size:14px}footer .in{max-width:880px;margin:0 auto;padding:22px 16px 30px}
footer nav{display:flex;flex-wrap:wrap;gap:4px 16px;margin:10px 0}footer nav a{display:inline-flex;align-items:center;min-height:28px}footer a{text-decoration:none}footer a:hover{text-decoration:underline}
footer .idiomas{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}footer .idioma{white-space:nowrap;font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:999px;padding:5px 14px 5px 10px;min-height:36px;cursor:pointer;display:inline-flex;text-decoration:none;align-items:center;gap:8px}footer .idioma:hover{opacity:1}footer .idioma.ativo{opacity:1;font-weight:700;border-width:2px;cursor:default}footer .idioma svg{width:24px;height:16px;border-radius:2px;box-shadow:0 0 0 1px rgba(128,128,128,.45);flex:none}
@media(max-width:520px){h1{font-size:26px}.btn.esconde{display:none}}
.partidas .vivo{display:flex!important;align-items:center;gap:6px;color:#1A7F43!important;font-weight:600}.partidas .vivo:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
/* a ação principal fica à mão no fundo do ecrã enquanto a lista passa, e assenta no seu lugar a seguir à lista */
.acao-fixa{position:sticky;bottom:12px;z-index:4;margin:14px 0;pointer-events:none}main p.acao-fixa{max-width:none}main p.acao-fixa>.btn{pointer-events:auto;justify-content:center;width:100%;min-height:50px;font-size:16px;margin:0;box-shadow:0 8px 24px rgba(11,21,40,.18)}
@media(min-width:640px){.acao-fixa{position:static}main p.acao-fixa>.btn{width:auto;box-shadow:none}}
`;

// Temas (Escuro, Âmbar e Azul) para as páginas feitas no servidor. O tema vem do localStorage (mesma chave da app) e é aplicado
// antes de desenhar a página, para não piscar. O Claro é o de sempre e não leva nada.
const CSS_TEMAS = `
html[data-tema=escuro]{color-scheme:dark;background:#0F0F10}
html[data-tema=escuro] body{background:#0F0F10;color:#F2F2F0}
html[data-tema=escuro] header.topo{background:#161618;border-color:#2A2A2E}
html[data-tema=escuro] .btn{background:#F2F2F0;color:#111}
html[data-tema=escuro] .btn.laranja{background:#FF6B1A;color:#111}
html[data-tema=escuro] .btn.claro{background:#26262B;color:#F2F2F0}
html[data-tema=escuro] nav.migalhas,html[data-tema=escuro] nav.migalhas a,html[data-tema=escuro] .nota,html[data-tema=escuro] .resumo span,html[data-tema=escuro] .lista .t small,html[data-tema=escuro] .lista .dir,html[data-tema=escuro] ol.percurso small,html[data-tema=escuro] .partidas .hora small,html[data-tema=escuro] .grelha small,html[data-tema=escuro] .fogo .meta,html[data-tema=escuro] details>summary:after,html[data-tema=escuro] h1 span[style]:not(.chip){color:#B5B5BA!important}html[data-tema=escuro] .proximas .lista .dir{color:#F2F2F0!important}
html[data-tema=escuro] .sub,html[data-tema=escuro] .resposta,html[data-tema=escuro] nav.migalhas span{color:#C9C9CD}
html[data-tema=escuro] .partidas .vivo{color:#6FD79A!important}
html[data-tema=escuro] .chip{box-shadow:0 0 0 1px rgba(255,255,255,.22)}
html[data-tema=escuro] .cartao,html[data-tema=escuro] details{background:#1E1E21;border-color:#34343A}
html[data-tema=escuro] .resumo div{background:#26262B}
html[data-tema=escuro] ul.lista,html[data-tema=escuro] .grelha a{border-color:#34343A}
html[data-tema=escuro] ul.lista li{border-color:#2A2A2E}
html[data-tema=escuro] ul.lista a:hover{background:#26262B}
html[data-tema=escuro] .grelha a:hover{border-color:#F2F2F0}
html[data-tema=escuro] .localidades a,html[data-tema=escuro] .saidas button:not([aria-pressed=true]){border-color:#34343A}
html[data-tema=escuro] ol.percurso li{border-color:#44444A}
html[data-tema=escuro] ol.percurso li:before{background:#0F0F10;border-color:#F2F2F0}
html[data-tema=escuro] table.horas td{border-color:#2A2A2E}
html[data-tema=escuro] table.horas td:first-child{color:#F2F2F0}
html[data-tema=escuro] table.horas td:last-child{color:#D2D2D6}
html[data-tema=escuro] form.pesquisa input{background:#26262B;border-color:#34343A;color:#F2F2F0}
html[data-tema=escuro] form.pesquisa input::placeholder{color:#B5B5BA}
html[data-tema=escuro] .paginas a{background:#26262B}
html[data-tema=escuro] .paginas span{background:#F2F2F0;color:#111}
html[data-tema=escuro] .aviso{background:#2B1C12;border-color:#5A3A22}
html[data-tema=escuro] footer.rodape{background:#161618;border-color:#2A2A2E;color:#B5B5BB}
html[data-tema=escuro] svg path[stroke="#111"]{stroke:#F2F2F0}

html[data-tema=ambar]{color-scheme:light;background:#FFE3C8}
html[data-tema=ambar] body{color:#2A170B;background-color:#FFE3C8;background-image:radial-gradient(900px 620px at 100% -8%,rgba(255,150,70,.55),transparent 62%),radial-gradient(760px 560px at -12% 18%,rgba(255,196,140,.75),transparent 60%),linear-gradient(180deg,#FFF3E6 0%,#FFE6CF 55%,#FFD9B8 100%);background-attachment:fixed}
html[data-tema=ambar] header.topo{background:rgba(255,248,240,.72);border-color:rgba(255,255,255,.7);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4)}
html[data-tema=ambar] .btn{background:linear-gradient(180deg,#FF8A3D,#FF6B1A);color:#1F0F05;box-shadow:0 6px 16px rgba(255,107,26,.32)}
html[data-tema=ambar] .btn.claro{background:rgba(255,250,245,.7);color:#2A170B;box-shadow:none;border:1px solid rgba(255,255,255,.8)}
html[data-tema=ambar] nav.migalhas,html[data-tema=ambar] nav.migalhas a,html[data-tema=ambar] .nota,html[data-tema=ambar] .resumo span,html[data-tema=ambar] .lista .t small,html[data-tema=ambar] .lista .dir,html[data-tema=ambar] ol.percurso small,html[data-tema=ambar] .partidas .hora small,html[data-tema=ambar] .grelha small,html[data-tema=ambar] .fogo .meta,html[data-tema=ambar] details>summary:after,html[data-tema=ambar] h1 span[style]:not(.chip){color:#70513C!important}html[data-tema=ambar] .proximas .lista .dir{color:#2A170B!important}
html[data-tema=ambar] .sub{color:#5A3B27}
html[data-tema=ambar] .cartao,html[data-tema=ambar] details,html[data-tema=ambar] ul.lista,html[data-tema=ambar] .grelha a{background:rgba(255,250,245,.62);border-color:rgba(255,255,255,.85);box-shadow:0 8px 24px rgba(160,80,20,.1);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}
html[data-tema=ambar] .resumo div{background:rgba(255,250,245,.66);border:1px solid rgba(255,255,255,.8)}
html[data-tema=ambar] ul.lista li{border-color:rgba(190,110,50,.18)}
html[data-tema=ambar] ul.lista a:hover{background:rgba(255,255,255,.55)}
html[data-tema=ambar] .grelha a:hover{border-color:#FF6B1A}
html[data-tema=ambar] .localidades a,html[data-tema=ambar] .saidas button:not([aria-pressed=true]){border-color:rgba(190,110,50,.35)}
html[data-tema=ambar] ol.percurso li{border-color:rgba(190,110,50,.35)}
html[data-tema=ambar] ol.percurso li:before{background:#FFF4E8;border-color:#FF6B1A}
html[data-tema=ambar] table.horas td{border-color:rgba(190,110,50,.2)}
html[data-tema=ambar] table.horas td:first-child{color:#2A170B}
html[data-tema=ambar] table.horas td:last-child{color:#3A2415}
html[data-tema=ambar] form.pesquisa input{background:rgba(255,250,245,.8);border-color:rgba(255,255,255,.9);color:#2A170B}
html[data-tema=ambar] .paginas a{background:rgba(255,250,245,.7)}
html[data-tema=ambar] .paginas span{background:#FF6B1A;color:#1F0F05}
html[data-tema=ambar] .aviso{background:rgba(255,236,218,.85);border-color:#FFC49A}
html[data-tema=ambar] footer.rodape{background:rgba(255,244,232,.7);border-color:rgba(255,255,255,.8);color:#4A2F1C}

html[data-tema=porto]{color-scheme:light}
html[data-tema=porto] body{color:#0B1A36}
html[data-tema=porto] header.topo{border-color:#DAE3F1;box-shadow:inset 0 3px 0 #0B46B0}
html[data-tema=porto] .btn{background:#0A1F4D;color:#fff}
html[data-tema=porto] .btn.laranja{background:#0B46B0;color:#fff}
html[data-tema=porto] .btn.claro{background:#EDF2FA;color:#0A1F4D}
html[data-tema=porto] nav.migalhas,html[data-tema=porto] nav.migalhas a,html[data-tema=porto] .nota,html[data-tema=porto] .resumo span,html[data-tema=porto] .lista .t small,html[data-tema=porto] .lista .dir,html[data-tema=porto] ol.percurso small,html[data-tema=porto] .partidas .hora small,html[data-tema=porto] .grelha small,html[data-tema=porto] .fogo .meta,html[data-tema=porto] details>summary:after{color:#4F5C76}html[data-tema=porto] .proximas .lista .dir{color:#0B1A36!important}
html[data-tema=porto] .sub{color:#3C4B68}
html[data-tema=porto] .cartao,html[data-tema=porto] details,html[data-tema=porto] ul.lista,html[data-tema=porto] .grelha a{border-color:#DAE3F1}
html[data-tema=porto] ul.lista li{border-color:#DAE3F1}
html[data-tema=porto] .resumo div,html[data-tema=porto] form.pesquisa input,html[data-tema=porto] .paginas a{background:#EDF2FA}
html[data-tema=porto] form.pesquisa input{border-color:#DAE3F1}
html[data-tema=porto] ul.lista a:hover{background:#F7FAFE}
html[data-tema=porto] .grelha a:hover{border-color:#0B46B0}
html[data-tema=porto] .localidades a,html[data-tema=porto] .saidas button:not([aria-pressed=true]){border-color:#C5D2E6}
html[data-tema=porto] ol.percurso li{border-color:#C5D2E6}
html[data-tema=porto] ol.percurso li:before{border-color:#0B46B0}
html[data-tema=porto] .paginas span{background:#0B46B0;color:#fff}
html[data-tema=porto] footer.rodape{background:#EDF2FA;border-color:#DAE3F1;color:#3C4B68}
`;

const SCRIPT_TEMA = `try{var t=localStorage.getItem('parou_tema');if(t==='escuro'||t==='ambar'||t==='porto'){document.documentElement.setAttribute('data-tema',t);var m=document.querySelector('meta[name=theme-color]');if(m)m.setAttribute('content',t==='escuro'?'#161618':t==='ambar'?'#FFE9D2':'#FFFFFF')}}catch(e){}`;

// Bandeiras (as mesmas da app) em SVG simples
const BANDEIRA_SVG: Record<Lang, string> = {
  pt: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><rect width="30" height="20" fill="#F00"/><rect width="12" height="20" fill="#060"/><circle cx="12" cy="10" r="5.2" fill="none" stroke="#FC0" stroke-width="1.1"/><path d="M12 4.8C9.6 4.8 8.4 6.6 8.4 8.6V11.4C8.4 13.2 10 14.8 12 15.6 14 14.8 15.6 13.2 15.6 11.4V8.6C15.6 6.6 14.4 4.8 12 4.8Z" fill="#F00" stroke="#fff" stroke-width=".55"/><path d="M12 7.2C10.9 7.2 10.4 8 10.4 8.9V11C10.4 11.9 11 12.6 12 13 13 12.6 13.6 11.9 13.6 11V8.9C13.6 8 13.1 7.2 12 7.2Z" fill="#fff"/><circle cx="12" cy="10" r=".9" fill="#039"/></svg>',
  en: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><clipPath id="gbs"><path d="M0 0v20h30V0z"/></clipPath><clipPath id="gbt"><path d="M30 15h30v15zv15h-30zh-30v-15zv-15h30z" transform="scale(.5 .6667)"/></clipPath><g clip-path="url(#gbs)"><path d="M0 0v20h30V0z" fill="#012169"/><path d="M0 0L30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0L30 20M30 0L0 20" clip-path="url(#gbt)" stroke="#C8102E" stroke-width="2.6"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6.6"/><path d="M15 0v20M0 10h30" stroke="#C8102E" stroke-width="4"/></g></svg>',
  de: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><rect width="30" height="20" fill="#FFCE00"/><rect width="30" height="13.34" fill="#D00"/><rect width="30" height="6.67"/></svg>',
  fr: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><rect width="30" height="20" fill="#fff"/><rect width="10" height="20" fill="#0055A4"/><rect x="20" width="10" height="20" fill="#EF4135"/></svg>',
  es: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><rect width="30" height="20" fill="#AA151B"/><rect y="5" width="30" height="10" fill="#F1BF00"/><rect x="7.2" y="7.4" width="4" height="5.2" rx="1.2" fill="#AA151B"/></svg>',
  it: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><rect width="30" height="20" fill="#fff"/><rect width="10" height="20" fill="#009246"/><rect x="20" width="10" height="20" fill="#CE2B37"/></svg>',
  nl: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><rect width="30" height="20" fill="#fff"/><rect width="30" height="6.67" fill="#AE1C28"/><rect y="13.33" width="30" height="6.67" fill="#21468B"/></svg>',
  pl: '<svg viewBox="0 0 30 20" aria-hidden="true" focusable="false"><rect width="30" height="20" fill="#fff"/><rect y="10" width="30" height="10" fill="#DC143C"/></svg>',
};

// Troca de idioma nas páginas do servidor: guarda a escolha (cookie para o servidor, localStorage para a app) e recarrega
const SCRIPT_IDIOMA = `function parouIdioma(l){try{localStorage.setItem('parou_idioma',l)}catch(e){}try{document.cookie='parou_idioma='+l+';path=/;max-age=31536000;samesite=lax'}catch(e){}}document.addEventListener('click',function(e){var b=e.target&&e.target.closest&&e.target.closest('[data-idioma]');if(b){parouIdioma(b.getAttribute('data-idioma'));if(!b.getAttribute('href'))location.reload()}});`;

// Troca as datas por "hoje/amanhã/ontem" no browser (no dia em que se vê a página, hora de Lisboa)
const SCRIPT_QUANDO = `(function(){var L=(document.documentElement.lang||'pt').slice(0,2),W={pt:['ontem','hoje','amanhã',' às '],en:['yesterday','today','tomorrow',' at '],de:['gestern','heute','morgen',' um '],fr:['hier','aujourd\\'hui','demain',' à '],es:['ayer','hoy','mañana',' a las '],it:['ieri','oggi','domani',' alle '],nl:['gisteren','vandaag','morgen',' om '],pl:['wczoraj','dziś','jutro',' o ']}[L]||null;if(!W)return;var f=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'});function d(x){var p=f.format(x).split('-');return Date.UTC(+p[0],+p[1]-1,+p[2])/864e5}var h=d(new Date());document.querySelectorAll('time[data-quando]').forEach(function(t){var x=new Date(t.getAttribute('datetime'));if(isNaN(x))return;var n=Math.round(d(x)-h);if(n<-1||n>1)return;var hm=t.getAttribute('data-quando');t.textContent=W[n+1]+(hm?W[3]+hm+(L==='de'?' Uhr':''):'')})})();`;

function migalhasHtml(m: Migalha[]): string {
  if (!m.length) return '';
  return `<nav class="migalhas" aria-label="${L('Estás em', 'You are here', 'Du bist hier', 'Vous êtes ici')}">${m
    .map((x, i) => (i === m.length - 1 ? `<span>${html(x.nome)}</span>` : `<a href="${html(x.url)}">${html(x.nome)}</a> <span aria-hidden="true">›</span>`))
    .join(' ')}</nav>`;
}

function rodape(): string {
  const ix = obterIndice();
  const principais = (ix?.operadores || []).slice(0, 14).map((o) => `<a href="/linhas/${o.slug}">${html(o.nome)}</a>`).join('');
  return `<footer class="rodape"><div class="in">
<div class="marca">${LOGO_SVG}</div>
<nav aria-label="PAROU"><a href="/">${L('Perto de mim', 'Nearby', 'In meiner Nähe', 'À proximité')}</a><a href="/linhas">${L('Linhas e horários', 'Lines and timetables', 'Linien und Fahrpläne', 'Lignes et horaires')}</a><a href="/cidades">${L('Cidades', 'Cities', 'Städte', 'Villes')}</a><a href="/greves">${L('Greves', 'Strikes', 'Streiks', 'Grèves')}</a><a href="/incendios">${L('Incêndios', 'Fires', 'Brände', 'Incendies')}</a><a href="/alertas">${L('Alertas', 'Alerts', 'Warnungen', 'Alertes')}</a><a href="/mapa">${L('Mapa', 'Map', 'Karte', 'Carte')}</a><a href="/sobre">${L('Sobre', 'About', 'Über uns', 'À propos')}</a><a href="/privacidade">${L('Privacidade', 'Privacy', 'Datenschutz', 'Confidentialité')}</a><a href="/termos">${L('Termos', 'Terms', 'Nutzungsbedingungen', 'Conditions')}</a><a href="/apagar-conta">${L('Apagar conta', 'Delete account', 'Konto löschen', 'Supprimer le compte')}</a><a href="/contactar">${L('Contactar', 'Contact', 'Kontakt', 'Contact')}</a></nav>
<nav aria-label="${L('Operadores', 'Operators', 'Verkehrsunternehmen', 'Opérateurs')}">${principais}</nav>
<p class="nota">${L('Gratuita e sem fins lucrativos. Horários oficiais publicados pelos operadores (GTFS) e pelo IMT; podem mudar sem aviso — em caso de dúvida confirma junto do operador.', 'Free and non-profit. Official timetables published by the operators (GTFS) and by IMT; they can change without notice — if in doubt, check with the operator.', 'Kostenlos und gemeinnützig. Offizielle Fahrpläne der Verkehrsunternehmen (GTFS) und des IMT; sie können sich ohne Vorankündigung ändern — im Zweifel frag beim Verkehrsunternehmen nach.', 'Gratuite et à but non lucratif. Horaires officiels publiés par les opérateurs (GTFS) et par l\'IMT ; ils peuvent changer sans préavis — en cas de doute, vérifiez auprès de l\'opérateur.')}</p>
<p class="nota">${L('Feito por', 'Made by', 'Erstellt von', 'Réalisé par')} <a href="https://dinissousa.pt" rel="noopener">dinissousa.pt</a></p>
<!--PAROU_IDIOMAS-->
</div></footer>`;
}

/** Botões das línguas: ligações para a mesma página noutra língua (o Google também as segue) */
function seletorIdiomas(versoes: Partial<Record<Lang, string>>): string {
  // Numa página que não existe numa língua, o botão leva à página inicial dessa língua
  return `<p class="idiomas" role="group" aria-label="${L('Idioma', 'Language', 'Sprache', 'Langue')}">${IDIOMAS.map((l) => l === lang()
    ? `<span class="idioma ativo" lang="${LANG_HTML[l]}" aria-current="true">${BANDEIRA_SVG[l]}${NOME_IDIOMA[l]}</span>`
    : `<a class="idioma" lang="${LANG_HTML[l]}" hreflang="${LANG_HTML[l]}" href="${html(versoes[l] ?? PREFIXO[l])}" data-idioma="${l}">${BANDEIRA_SVG[l]}${NOME_IDIOMA[l]}</a>`).join('')}</p>`;
}

/** As versões da mesma página em cada língua (hreflang), para o Google mostrar a certa a cada pessoa */
function alternativas(versoes: Partial<Record<Lang, string>>): string {
  const linhas = IDIOMAS.filter((l) => versoes[l]).map((l) => `<link rel="alternate" hreflang="${LANG_HTML[l]}" href="${html(SITE + versoes[l])}">`);
  // Quem não tem versão própria: nos guias é o inglês (são para quem visita), no resto a página portuguesa
  linhas.push(`<link rel="alternate" hreflang="x-default" href="${html(SITE + (versoes.pt?.startsWith('/guias') ? versoes.en : versoes.pt))}">`);
  return linhas.join('');
}

/** O primeiro texto que cabe numa descrição (até 155 caracteres); se nenhum couber, o último (pagina() acerta-o) */
const cabe = (...textos: string[]): string => textos.find((x) => x.length <= 155) || textos[textos.length - 1];

/** Atribuição pedida pelo operador (ex.: «Fonte — Transtejo Soflusa (TTSL)»), na língua da página */
function notaFonte(feedId: string): string {
  const t = atribuicaoNaLingua(feedId, lang());
  return t ? `<p class="nota fonte-operador">${html(t)}</p>` : '';
}

/** Página do site com o mesmo aspeto (topo, rodapé, temas, estatísticas), fora dos motores de pesquisa (ex.: comprovativos) */
export function paginaPrivada(o: { titulo: string; descricao: string; caminho: string; corpo: string; script?: string }): string {
  return pagina({ ...o, indexar: false, outrasLinguas: false });
}

function pagina(o: OpcoesPagina): string {
  // Noutras línguas indexa-se, salvo se a página só serve em português aos motores de pesquisa (as paragens: são dezenas de milhares)
  const ingles = emIngles() && o.outrasLinguas === false;
  const indexavel = o.indexar !== false && !ingles;
  // O canónico é sempre o da própria língua (/en/linhas/…). Uma página com noindex a apontar para a portuguesa dava ao
  // Google dois sinais contrários («não indexes» e «sou igual àquela»), com o risco de o noindex passar para a portuguesa
  const canonico = `${SITE}${o.caminhos?.[lang()] ?? urlNoIdioma(o.caminho, lang())}`;
  const versoes: Partial<Record<Lang, string>> = o.caminhos ?? Object.fromEntries((o.caminho === '/' ? IDIOMAS : COMPLETAS).map((l) => [l, urlNoIdioma(o.caminho, l)]));
  const titulo = o.titulo;
  // Descrição inteira (até ~155 caracteres), sem reticências: frases completas, nunca cortada a meio
  const desc = descricaoInteira(o.descricao);
  const migalhas = o.migalhas || [];
  const ld: object[] = [...(o.jsonld || [])];
  if (migalhas.length) {
    ld.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: migalhas.map((m, i) => ({ '@type': 'ListItem', position: i + 1, name: m.nome, item: `${SITE}${m.url === '/' ? urlNoIdioma('/', lang()) : m.url}` })),
    });
  }
  const verifG = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
  const verifB = (process.env.BING_SITE_VERIFICATION || '').trim();
  const doc = `<!doctype html>
<html lang="${LANG_HTML[lang()]}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${html(titulo)}</title>
<meta name="description" content="${html(desc)}">
<meta name="robots" content="${indexavel ? 'index, follow, max-image-preview:large, max-snippet:-1' : 'noindex, follow'}">
<link rel="canonical" href="__PAROU_CANONICO__"><!--PAROU_ALTERNATIVAS-->
<meta property="og:type" content="website"><meta property="og:site_name" content="PAROU"><meta property="og:locale" content="${OG_LOCALES[lang()]}">${(Object.keys(versoes) as Lang[]).filter((l) => l !== lang()).map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALES[l]}">`).join('')}
<meta property="og:url" content="__PAROU_CANONICO__"><meta property="og:title" content="${html(titulo)}"><meta property="og:description" content="${html(desc)}">
<meta property="og:image" content="${SITE}${o.imagem || '/og-image.png'}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${html(titulo)}"><meta name="twitter:description" content="${html(desc)}"><meta name="twitter:image" content="${SITE}${o.imagem || '/og-image.png'}">
${verifG ? `<meta name="google-site-verification" content="${html(verifG)}">` : ''}${verifB ? `<meta name="msvalidate.01" content="${html(verifB)}">` : ''}
<meta name="theme-color" content="#FFFFFF"><script>${SCRIPT_TEMA}${SCRIPT_IDIOMA}</script><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" as="font" type="font/woff2" href="/fontes/plusjakarta-400.woff2" crossorigin><link rel="preload" as="font" type="font/woff2" href="/fontes/plusjakarta-700.woff2" crossorigin>
<style>${FONTES_CSS}${CSS}${CSS_TEMAS}</style>
${ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('\n')}
<script defer src="/_e.js" data-site="parou"></script>
</head><body>
<header class="topo"><div class="topo-in"><a class="marca" href="/" aria-label="${L('PAROU — início', 'PAROU — home', 'PAROU — Startseite', 'PAROU — accueil')}">${LOGO_SVG}</a>
<div style="display:flex;gap:8px"><a class="btn claro esconde" href="/linhas">${L('Linhas', 'Lines', 'Linien', 'Lignes')}</a><a class="btn" href="/">${L('Abrir a app', 'Open the app', 'App öffnen', 'Ouvrir l\'application')}</a></div></div></header>
<main>${migalhasHtml(migalhas)}${o.corpo}</main>
${rodape()}
${o.script ? `<script>${o.script}</script>` : ''}
${o.corpo.includes('data-guardar=') ? `<script>${SCRIPT_GUARDAR}</script>` : ''}
${o.corpo.includes('data-quando=') ? `<script>${SCRIPT_QUANDO}</script>` : ''}
<script>${scriptVisita(lang())}</script>
</body></html>`;
  // Nas outras línguas, as ligações (e o canónico) ficam nessa língua; depois entram os botões das línguas e o hreflang,
  // que já levam os endereços certos de cada língua
  return localizarLigacoes(doc, lang())
    .split('__PAROU_CANONICO__').join(html(canonico))
    .replace('<!--PAROU_IDIOMAS-->', () => seletorIdiomas(versoes))
    .replace('<!--PAROU_ALTERNATIVAS-->', () => (o.indexar !== false && o.outrasLinguas !== false ? alternativas(versoes) : ''));
}

function chip(l: Linha): string {
  const cor = /^#[0-9a-f]{6}$/i.test(l.cor) && l.cor.toLowerCase() !== '#ffffff' ? l.cor : '#111111';
  const txt = l.sigla || l.codigo.slice(0, 5);
  const { fundo, texto } = chipLegivel(cor);
  return `<span class="chip" style="background:${fundo};color:${texto}">${html(txt || '•')}</span>`;
}

function nomeLinha(l: Linha): string {
  if (/^linha /i.test(l.codigo) || !l.codigo) return l.codigo || l.nome;
  return /^\d|^[A-Z0-9]{1,4}$/.test(l.codigo) ? L(`Linha ${l.codigo}`, `Line ${l.codigo}`, `Linie ${l.codigo}`, `Ligne ${l.codigo}`) : l.codigo;
}

const MODO_PLURAL: Record<string, string> = { Autocarro: 'autocarros', Metro: 'metros', Comboio: 'comboios', Barco: 'barcos', 'Elétrico': 'elétricos' };
const NOME_MODO_EN: Record<string, string> = { Autocarro: 'Bus', Metro: 'Metro', Comboio: 'Train', Barco: 'Boat', 'Elétrico': 'Tram' };
const MODO_PLURAL_EN: Record<string, string> = { Autocarro: 'buses', Metro: 'metro trains', Comboio: 'trains', Barco: 'boats', 'Elétrico': 'trams' };
const NOME_REGIAO_EN: Record<string, string> = {
  Lisboa: 'Lisboa e Setúbal (Área Metropolitana de Lisboa)',
  Porto: 'Porto (Área Metropolitana do Porto)',
  Minho: 'Braga, Guimarães, Barcelos, Famalicão, Ave and Cávado',
  Coimbra: 'Coimbra and the Coimbra region',
  Aveiro: 'Aveiro region',
  Viseu: 'Viseu and Dão Lafões',
  'Castelo Branco': 'Castelo Branco',
  Leiria: 'Leiria region and the West',
  Norte: 'Tâmega e Sousa, Alto Tâmega, Trás-os-Montes, Vila Real and the Douro',
  Algarve: 'Algarve',
  Madeira: 'Madeira',
  'Açores': 'Azores',
  'Todo o país': 'Trains nationwide',
  Outros: 'Other operators',
};
const NOME_TIPO_DIA_EN: Record<TipoDia, string> = { uteis: 'Weekdays', sabado: 'Saturdays', domingo: 'Sundays and holidays' };
const NOME_MODO_DE: Record<string, string> = { Autocarro: 'Bus', Metro: 'U-Bahn', Comboio: 'Zug', Barco: 'Fähre', 'Elétrico': 'Straßenbahn' };
const NOME_MODO_FR: Record<string, string> = { Autocarro: 'Bus', Metro: 'Métro', Comboio: 'Train', Barco: 'Bateau', 'Elétrico': 'Tramway' };
const MODO_PLURAL_DE: Record<string, string> = { Autocarro: 'Busse', Metro: 'U-Bahnen', Comboio: 'Züge', Barco: 'Fähren', 'Elétrico': 'Straßenbahnen' };
const MODO_PLURAL_FR: Record<string, string> = { Autocarro: 'bus', Metro: 'métros', Comboio: 'trains', Barco: 'bateaux', 'Elétrico': 'tramways' };
const NOME_REGIAO_DE: Record<string, string> = {
  Lisboa: 'Lisboa und Setúbal (Área Metropolitana de Lisboa)',
  Porto: 'Porto (Área Metropolitana do Porto)',
  Minho: 'Braga, Guimarães, Barcelos, Famalicão, Ave und Cávado',
  Coimbra: 'Coimbra und Region Coimbra',
  Aveiro: 'Region Aveiro',
  Viseu: 'Viseu und Dão Lafões',
  'Castelo Branco': 'Castelo Branco',
  Leiria: 'Region Leiria und Westen',
  Norte: 'Tâmega e Sousa, Alto Tâmega, Trás-os-Montes, Vila Real und Douro',
  Algarve: 'Algarve',
  Madeira: 'Madeira',
  'Açores': 'Azoren',
  'Todo o país': 'Züge im ganzen Land',
  Outros: 'Weitere Verkehrsunternehmen',
};
const NOME_REGIAO_FR: Record<string, string> = {
  Lisboa: 'Lisboa et Setúbal (Área Metropolitana de Lisboa)',
  Porto: 'Porto (Área Metropolitana do Porto)',
  Minho: 'Braga, Guimarães, Barcelos, Famalicão, Ave et Cávado',
  Coimbra: 'Coimbra et sa région',
  Aveiro: 'Région d’Aveiro',
  Viseu: 'Viseu et Dão Lafões',
  'Castelo Branco': 'Castelo Branco',
  Leiria: 'Région de Leiria et Ouest',
  Norte: 'Tâmega e Sousa, Alto Tâmega, Trás-os-Montes, Vila Real et le Douro',
  Algarve: 'Algarve',
  Madeira: 'Madeira',
  'Açores': 'Açores',
  'Todo o país': 'Trains dans tout le pays',
  Outros: 'Autres opérateurs',
};
const NOME_TIPO_DIA_DE: Record<TipoDia, string> = { uteis: 'Werktage', sabado: 'Samstage', domingo: 'Sonn- und Feiertage' };
const NOME_TIPO_DIA_FR: Record<TipoDia, string> = { uteis: 'Jours ouvrables', sabado: 'Samedis', domingo: 'Dimanches et jours fériés' };
/** A tabela do idioma do pedido entre as versões não portuguesas */
const tab = <T,>(en: T, de: T, fr: T): T => (lang() === 'de' ? de : lang() === 'fr' ? fr : en);

/** Nome do modo no idioma do pedido (Autocarro / Bus) */
function nomeModo(modo: string): string { return emIngles() ? (eLinguaGuia(lang()) ? L('', NOME_MODO_EN[modo] || modo) : tab(NOME_MODO_EN, NOME_MODO_DE, NOME_MODO_FR)[modo]) || modo : modo; }
/** "autocarros" / "buses" */
function pluralModo(modo: string): string { return emIngles() ? tab(MODO_PLURAL_EN, MODO_PLURAL_DE, MODO_PLURAL_FR)[modo] || L('', 'transport', 'Verkehrsmittel', 'transports') : MODO_PLURAL[modo] || 'transportes'; }
function nomeRegiao(r: string): string { return emIngles() ? tab(NOME_REGIAO_EN, NOME_REGIAO_DE, NOME_REGIAO_FR)[r] || r : NOME_REGIAO[r] || r; }
function nomeTipoDia(t: TipoDia): string { return emIngles() ? tab(NOME_TIPO_DIA_EN, NOME_TIPO_DIA_DE, NOME_TIPO_DIA_FR)[t] : NOME_TIPO_DIA[t]; }
function nLinhas(n: number): string { return L(`${n} ${n === 1 ? 'linha' : 'linhas'}`, `${n} ${n === 1 ? 'line' : 'lines'}`, `${n} ${n === 1 ? 'Linie' : 'Linien'}`, `${n} ${n === 1 ? 'ligne' : 'lignes'}`); }
/** Título de um sentido: "Sentido Campanhã" / "Towards Campanhã" */
function tituloSentido(destino: string): string {
  if (destino === 'circular') return L('Sentido circular', 'Circular route', 'Ringlinie', 'Ligne circulaire');
  const m = /^#(\d+)$/.exec(destino);
  if (m) return L(`Sentido ${m[1]}`, `Direction ${m[1]}`, `Richtung ${m[1]}`, `Sens ${m[1]}`);
  return L(`Sentido ${destino}`, `Towards ${destino}`, `Richtung ${destino}`, `Direction ${destino}`);
}
function destinoReal(destino: string | undefined): boolean { return !!destino && destino !== 'circular' && !destino.startsWith('#'); }
/** Lista com "e" no fim: "A, B e C" / "A, B and C" */
function juntarComE(nomes: string[]): string {
  const e = L(' e ', ' and ', ' und ', ' et ');
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')}${e}${nomes[nomes.length - 1]}` : nomes[0] || '';
}

function tipoParagem(modo: string) {
  if (modo === 'Metro') return { palavra: L('Estação', 'Station', 'Station', 'Station'), schema: 'SubwayStation', paragem: false };
  if (modo === 'Comboio') return { palavra: L('Estação', 'Station', 'Bahnhof', 'Gare'), schema: 'TrainStation', paragem: false };
  if (modo === 'Barco') return { palavra: L('Terminal', 'Terminal', 'Anleger', 'Embarcadère'), schema: 'BoatTerminal', paragem: false };
  return { palavra: L('Paragem', 'Stop', 'Haltestelle', 'Arrêt'), schema: 'BusStop', paragem: true };
}

function dataBase(): string {
  const b = getManifestData()?.built_at;
  const dt = b ? DateTime.fromISO(String(b), { zone: ZONA }) : DateTime.now().setZone(ZONA);
  return dt.isValid ? dt.setLocale(LOCALE()).toFormat(L("d 'de' LLLL 'de' yyyy", 'd LLLL yyyy', 'd. LLLL yyyy', 'd LLLL yyyy')) : '';
}

// ------------------------------------------------------------------------------------
// Cache das páginas (uma entrada por idioma)
// ------------------------------------------------------------------------------------
// Limite de 64 MB (em UTF-8, fora da memória do JavaScript): chega para as páginas mais visitadas e não deixa a cache crescer sem fim
const cache = new CacheLimitada(64 * 1024 * 1024, 4000);
const chaveIdioma = (k: string): string => (lang() === 'pt' ? k : `${lang()}:${k}`);
function emCache(chave: string, ttlMs: number, fazer: () => string): string {
  const k = chaveIdioma(chave);
  const c = cache.get(k);
  if (c !== undefined) return c;
  const v = fazer();
  cache.set(k, v, ttlMs);
  return v;
}

// ------------------------------------------------------------------------------------
// Páginas
// ------------------------------------------------------------------------------------
/**
 * Página inicial em inglês, alemão e francês (/en, /de, /fr). A de português é a própria app (/); estas apresentam a PAROU
 * a quem pesquisa noutra língua (turistas, estrangeiros a viver em Portugal) e levam à app já nessa língua.
 */
function paginaInicioIdioma(): string {
  const ix = obterIndice();
  const ops = (ix?.operadores || []).slice(0, 12);
  const perguntas: Array<[string, string]> = [
    [L('', 'Is PAROU free?', 'Ist PAROU kostenlos?', 'PAROU est-elle gratuite ?'),
      L('', 'Yes. PAROU is free, has no ads and is non-profit. You can use it in the browser or install it on your phone.', 'Ja. PAROU ist kostenlos, werbefrei und gemeinnützig. Du kannst sie im Browser nutzen oder auf dem Handy installieren.', 'Oui. PAROU est gratuite, sans publicité et à but non lucratif. Vous pouvez l\'utiliser dans le navigateur ou l\'installer sur votre téléphone.')],
    [L('', 'Which cities and operators does it cover?', 'Welche Städte und Verkehrsunternehmen sind dabei?', 'Quelles villes et quels opérateurs ?'),
      L('', `Lisbon, Porto, Braga, Coimbra, the Algarve, Madeira and more: ${ix ? num(ix.operadores.length) : 'dozens of'} operators, including Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP and CP trains.`, `Lissabon, Porto, Braga, Coimbra, die Algarve, Madeira und mehr: ${ix ? num(ix.operadores.length) : 'Dutzende'} Verkehrsunternehmen, darunter Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP und die Züge der CP.`, `Lisbonne, Porto, Braga, Coimbra, l'Algarve, Madère et plus : ${ix ? num(ix.operadores.length) : 'des dizaines d\''} opérateurs, dont Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP et les trains CP.`)],
    [L('', 'Does it show real-time arrivals?', 'Zeigt sie Ankünfte in Echtzeit?', 'Affiche-t-elle les passages en temps réel ?'),
      L('', 'Yes, wherever the operator publishes it (for example Carris, Carris Metropolitana, STCP and Metro de Lisboa). Elsewhere it shows the official timetable.', 'Ja, überall dort, wo das Verkehrsunternehmen sie veröffentlicht (zum Beispiel Carris, Carris Metropolitana, STCP und Metro de Lisboa). Sonst zeigt sie den offiziellen Fahrplan.', 'Oui, partout où l\'opérateur la publie (par exemple Carris, Carris Metropolitana, STCP et Metro de Lisboa). Ailleurs, elle affiche l\'horaire officiel.')],
    [L('', 'Can it plan a trip from A to B?', 'Kann sie eine Route von A nach B planen?', 'Peut-elle calculer un trajet de A à B ?'),
      L('', 'Yes. Type where you want to go (a street, a shopping centre, a monument) and PAROU shows the best bus, metro, train and ferry connections with today\'s timetables, including the walking parts.', 'Ja. Gib ein, wohin du willst (eine Straße, ein Einkaufszentrum, ein Denkmal), und PAROU zeigt die besten Verbindungen mit Bus, U-Bahn, Zug und Fähre nach den heutigen Fahrplänen, mit den Fußwegen.', 'Oui. Indiquez où vous allez (une rue, un centre commercial, un monument) et PAROU affiche les meilleures correspondances en bus, métro, train et bateau avec les horaires du jour, trajets à pied compris.')],
    [L('', 'Does it warn about strikes?', 'Warnt sie vor Streiks?', 'Prévient-elle des grèves ?'),
      L('', 'Yes. Transport strikes, weather warnings and wildfires near you are shown in the app, and you can get notifications on your phone.', 'Ja. Streiks im Nahverkehr, Wetterwarnungen und Waldbrände in deiner Nähe erscheinen in der App, und du kannst Benachrichtigungen aufs Handy bekommen.', 'Oui. Les grèves dans les transports, les alertes météo et les incendies près de vous apparaissent dans l\'application, et vous pouvez recevoir des notifications.')],
  ];
  const corpo = `<h1>${L('', 'PAROU — buses, metro and trains in Portugal, in real time', 'PAROU — Busse, U-Bahn und Züge in Portugal, in Echtzeit', 'PAROU — bus, métro et trains au Portugal, en temps réel')}</h1>
<p class="sub">${L('', 'See what is coming near you right now, plan your trip and check the timetables of buses, metro, trains and ferries all over Portugal. Free, no ads, no sign-up.', 'Sieh, was gerade in deiner Nähe fährt, plane deine Fahrt und finde die Fahrpläne von Bussen, U-Bahn, Zügen und Fähren in ganz Portugal. Kostenlos, ohne Werbung, ohne Anmeldung.', 'Voyez ce qui passe près de vous en ce moment, préparez votre trajet et consultez les horaires des bus, métros, trains et bateaux dans tout le Portugal. Gratuit, sans publicité, sans inscription.')}</p>
<p><a class="btn laranja" href="/">${L('', 'Open PAROU', 'PAROU öffnen', 'Ouvrir PAROU')}</a> <a class="btn claro" href="/linhas">${L('', 'Lines and timetables', 'Linien und Fahrpläne', 'Lignes et horaires')}</a></p>
<h2>${html(TEXTOS[lang()].guias)}</h2>
${grelhaGuias(GUIAS)}
<h2>${L('', 'Timetables by operator', 'Fahrpläne nach Verkehrsunternehmen', 'Horaires par opérateur')}</h2>
<div class="grelha ops">${ops.map((o) => `<a href="/linhas/${o.slug}"><b>${html(o.nome)}</b><small>${html(nomeModo(o.modo))} · ${nLinhas(o.linhas.length)}</small></a>`).join('')}</div>
<h2>${L('', 'By city', 'Nach Stadt', 'Par ville')}</h2><p>${CIDADES.slice(0, 18).map((c) => `<a href="/cidade/${c.slug}">${html(c.nome)}</a>`).join(' · ')} · <a href="/cidades">${L('', 'all cities', 'alle Städte', 'toutes les villes')}</a></p>
<h2>${L('', 'Strikes and wildfires', 'Streiks und Waldbrände', 'Grèves et incendies')}</h2>
<p><a href="/greves">${L('', 'Public transport strikes in Portugal', 'Streiks im öffentlichen Verkehr in Portugal', 'Grèves dans les transports au Portugal')}</a> · <a href="/incendios">${L('', 'Active wildfires today', 'Aktive Waldbrände heute', 'Incendies actifs aujourd\'hui')}</a></p>
<h2>${L('', 'Questions', 'Fragen', 'Questions')}</h2>
${perguntas.map(([q, r]) => `<details><summary>${html(q)}</summary><div class="dentro"><p>${html(r)}</p></div></details>`).join('')}`;
  return pagina({
    titulo: L('', 'PAROU — real-time buses, metro and trains in Portugal (Lisbon, Porto…)', 'PAROU — Busse, U-Bahn und Züge in Portugal in Echtzeit (Lissabon, Porto…)', 'PAROU — bus, métro et trains en temps réel au Portugal (Lisbonne, Porto…)'),
    descricao: L('', 'Free public transport app for Portugal: real-time buses, metro, trains and ferries in Lisbon, Porto and beyond, journey planner and strikes.', 'Kostenlose Nahverkehrs-App für Portugal: Busse, U-Bahn, Züge und Fähren in Echtzeit in Lissabon, Porto und mehr, mit Routenplaner.', 'Application gratuite de transports au Portugal : bus, métro, trains et bateaux en temps réel à Lisbonne, Porto et ailleurs, sans publicité.'),
    caminho: '/',
    corpo,
    jsonld: [
      { '@context': 'https://schema.org', '@type': 'WebApplication', name: 'PAROU', url: `${SITE}${urlNoIdioma('/', lang())}`, applicationCategory: 'TravelApplication', operatingSystem: 'Web, Android, iOS', inLanguage: LANG_HTML[lang()], isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' } },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: perguntas.map(([q, r]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: r } })) },
    ],
  });
}

// ------------------------------------------------------------------------------------
// Guias (guias.ts): «do aeroporto ao centro», «de Lisboa a Sintra»… nas oito línguas
// ------------------------------------------------------------------------------------
const caminhosDoGuia = (g: Guia): Record<Lang, string> => Object.fromEntries(IDIOMAS.map((l) => [l, caminhoGuia(g, l)])) as Record<Lang, string>;
const caminhosGuias = (): Record<Lang, string> => Object.fromEntries(IDIOMAS.map((l) => [l, caminhoGuias(l)])) as Record<Lang, string>;
function grelhaGuias(gs: Guia[]): string {
  const l = lang();
  const x = TEXTOS[l];
  return `<div class="grelha">${gs.map((g) => `<a href="${caminhoGuia(g, l)}"><b>${html(g.nomeDe[l])} → ${html(g.nomePara[l])}</b><small>${html(maiuscula(x.modo[g.modo]))} · ${html(g.nomeOperador)}</small></a>`).join('')}</div>`;
}
const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** «22 de dezembro» na língua da página */
const diaPorExtenso = (d: DateTime): string => d.setLocale(LOCALE()).toLocaleString({ day: 'numeric', month: 'long' });

function paginaListaGuias(): string {
  const l = lang();
  const x = TEXTOS[l];
  const aeroportos = GUIAS.filter((g) => g.id.startsWith('aeroporto'));
  const corpo = `<h1>${html(x.todos)}</h1><p class="sub">${html(x.intro)}</p>
<h2>${html(x.aeroportos)}</h2>${grelhaGuias(aeroportos)}
<h2>${html(maiuscula(x.modo.comboio))}</h2>${grelhaGuias(GUIAS.filter((g) => g.modo === 'comboio'))}
<p><a class="btn laranja" href="/">${L('Abrir a PAROU', 'Open PAROU', 'PAROU öffnen', 'Ouvrir PAROU')}</a> <a class="btn claro" href="/greves">${html(x.verGreves)}</a></p>`;
  return pagina({ titulo: `${x.todos} | PAROU`, descricao: x.intro, caminho: '/guias', caminhos: caminhosGuias(), corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: x.guias, url: caminhoGuias(l) }] });
}

async function paginaGuia(g: Guia): Promise<string | null> {
  const l = lang();
  const x = TEXTOS[l];
  const agora = DateTime.now().setZone(ZONA);
  // De madrugada (antes das 3 h) ainda corre o dia anterior no horário; a página fala do dia que começa
  const { ida, volta } = dadosDoGuia(g, agora);
  const n = numerosDe(ida);
  if (!n) return null;
  const de = g.nomeDe[l], para = g.nomePara[l], modo = x.modo[g.modo];
  const dur = textoDuracao(n.duracaoMin);
  const { greves, completo } = await grevesPartilhadas().catch(() => ({ greves: [] as GreveResumo[], completo: false }));
  const chave = OPERADORES_GREVE.find((o) => o.slug === g.operador)?.chave;
  const greve = chave ? grevesDoOperador(greves, chave, completo) : null;
  const emGreve = greve?.estado === 'ativa';
  const diasGreve = greve ? diasDasGreves([...greve.ativas, ...greve.futuras]) : '';
  const dia = diaPorExtenso(agora);
  const agoraS = agora.hour * 3600 + agora.minute * 60 + agora.second;
  const proximas = ida.filter((v) => v.parte >= agoraS && v.parte < 27 * 3600).slice(0, 6);
  const perguntas: Array<[string, string]> = [
    [x.qDura(de, para), x.rDura(dur)],
    [x.qUltima(de, para), x.rUltima(n.ultima, dia)],
    ...(greve && (emGreve || greve.estado === 'nenhuma' || greve.estado === 'anunciada') ? [[x.qGreve(g.nomeOperador), emGreve ? x.greveSim(g.nomeOperador) : `${x.greveNao(g.nomeOperador)}${diasGreve ? ` ${LT(PILULA_GREVE.anunciada)}: ${diasGreve}.` : ''}`] as [string, string]] : []),
  ];
  const tabela = (vs: ReturnType<typeof pelaOrdemDoDia>): string => {
    const porHora = new Map<string, string[]>();
    for (const v of pelaOrdemDoDia(vs)) { const h = hora(v.parte); porHora.set(h.slice(0, 2), [...(porHora.get(h.slice(0, 2)) || []), h.slice(3)]); }
    return `<table class="horas">${[...porHora].map(([h, ms]) => `<tr><td>${h}</td><td>${ms.join(' &nbsp; ')}</td></tr>`).join('')}</table>`;
  };
  const greves0 = chave ? (l === 'pt' || COMPLETAS.includes(l) ? `/greves/${g.operador}` : '/greves') : '/greves';
  const corpo = `<h1>${html(x.titulo(de, para, modo))}</h1>
<p class="sub resposta">${html(x.resposta({ de, para, modo, dur, n: n.total, p: n.primeira, u: n.ultima, cada: n.cada, op: g.nomeOperador }))}</p>
${emGreve || greve?.estado === 'anunciada' ? `<div class="aviso"><b>${html(emGreve ? x.greveSim(g.nomeOperador) : `${g.nomeOperador} · ${LT(PILULA_GREVE.anunciada)}`)}</b>${diasGreve ? ` (${html(diasGreve)})` : ''} · <a href="${greves0}">${html(x.verGreves)}</a></div>` : ''}
<div class="resumo"><div><b>${dur}</b><span>${html(x.duracao)}</span></div><div><b>${n.primeira}</b><span>${html(x.primeira)}</span></div><div><b>${n.ultima}</b><span>${html(x.ultima)}</span></div>${n.cada ? `<div><b>${html(x.cadaValor(n.cada))}</b><span>${html(x.cada)}</span></div>` : `<div><b>${n.total}</b><span>${html(x.porDia)}</span></div>`}</div>
<p><a class="btn laranja" href="/?local=${g.lat.toFixed(5)},${g.lon.toFixed(5)}&amp;nome=${encodeURIComponent(g.nomeDe[l])}">${html(x.aoVivo)}</a></p>
<h2>${html(x.proximas)}</h2>
${proximas.length ? `<ul class="lista">${proximas.map((v) => `<li><span class="linha"><b>${hora(v.parte)}</b><span class="t">${html(para)}<small>${html(textoDuracao(Math.round((v.chega - v.parte) / 60)))}${v.linha ? ` · ${html(v.linha)}` : ''}</small></span><span class="dir">${hora(v.chega)}</span></span></li>`).join('')}</ul>` : `<p>${html(x.semMais)}</p>`}
<h2>${html(x.dicas)}</h2><ul class="dicas">${g.dicas[l].map((d) => `<li>${html(d)}</li>`).join('')}</ul>
<h2>${html(x.precos)}</h2><p>${html(x.precosTexto)} <a href="${html(g.bilhetes)}" rel="noopener" target="_blank">${html(x.precosLink)}</a></p>
<h2>${html(x.horario)}</h2><p class="nota">${html(x.notaHorario(dia))}</p>
<details${ida.length <= 60 ? ' open' : ''}><summary>${html(x.ida)}: ${html(de)} → ${html(para)}</summary><div class="dentro">${tabela(ida)}</div></details>
${volta.length ? `<details><summary>${html(x.volta)}: ${html(para)} → ${html(de)}</summary><div class="dentro">${tabela(volta)}</div></details>` : ''}
<h2>${html(x.perguntas)}</h2>
${perguntas.map(([q, r]) => `<details><summary>${html(q)}</summary><div class="dentro"><p>${html(r)}</p></div></details>`).join('')}
<h2>${html(x.mais)}</h2>${grelhaGuias(GUIAS.filter((o) => o.id !== g.id).sort((a, b) => Number(b.feed === g.feed) - Number(a.feed === g.feed)).slice(0, 6))}`;
  const curto = `${x.titulo(de, para, modo)}`;
  return pagina({
    titulo: curto.length <= 52 ? `${curto} | PAROU` : cortar(curto, 62),
    descricao: x.descricao({ de, para, modo, dur, p: n.primeira, u: n.ultima }),
    caminho: caminhoGuia(g, 'pt'), caminhos: caminhosDoGuia(g), corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: x.guias, url: caminhoGuias(l) }, { nome: `${de} – ${para}`, url: caminhoGuia(g, l) }],
    jsonld: [
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: perguntas.map(([q, r]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: r } })) },
      { '@context': 'https://schema.org', '@type': 'WebPage', name: curto, inLanguage: LANG_HTML[l], dateModified: agora.toISODate(), url: `${SITE}${caminhoGuia(g, l)}` },
    ],
  });
}

/** Greves em espanhol, italiano, neerlandês e polaco: a resposta, o estado de cada operador e as datas */
async function paginaGrevesNovas(l: (typeof LINGUAS_GUIAS)[number]): Promise<string> {
  const x = GREVES_NOVAS[l];
  const { greves, completo } = await grevesPartilhadas();
  const agora = DateTime.now().setZone(ZONA);
  const estados = OPERADORES_GREVE.map((o) => {
    const r = grevesDoOperador(greves, o.chave, completo);
    return { o, estado: r.estado, dias: diasDasGreves([...r.ativas, ...r.futuras]) };
  });
  const junta = (e: EstadoGreve) => estados.filter((s) => s.estado === e).map((s) => (s.dias ? `${s.o.nome} (${s.dias})` : s.o.nome)).join(', ');
  const ativas = junta('ativa'), futuras = junta('anunciada');
  const resposta = !completo && !ativas && !futuras ? x.semDados : [ativas ? x.sim(ativas) : x.nao, futuras ? x.proximas(futuras) : ativas ? '' : x.nenhuma].filter(Boolean).join(' ');
  const oficiais = greves.filter((g) => g.origem === 'operador' && g.tipo !== 'constrangimento');
  const corpo = `<h1>${html(x.h1)}</h1><p class="sub resposta"><b>${html(resposta)}</b></p>
<p class="sub">${html(x.sub(`${diaPorExtenso(agora)}, ${agora.toFormat('HH:mm')}`))}</p>
<h2>${html(x.porOperador)}</h2><div class="grelha ops">${estados.map((s) => `<a href="/greves/${s.o.slug}"><b>${html(s.o.nome).replace('/', '/<wbr>')}</b><small>${LT(PILULA_GREVE[s.estado])}${s.dias ? ` · ${html(s.dias)}` : ''}</small></a>`).join('')}</div>
${oficiais.length ? `<h2>${html(x.anunciadas)}</h2>${oficiais.map((g) => { const url = urlHttpSeguro(g.url); return `<div class="cartao"><b>${html(g.operador || g.titulo)}</b><p class="nota" style="margin:4px 0 0">${html(diasCurtos(g))}${url ? ` · <a href="${html(url)}" rel="nofollow noopener" target="_blank">${html(x.aviso)}</a>` : ''}</p></div>`; }).join('')}` : ''}
<h2>${html(x.minimos)}</h2><p>${html(x.minimosTexto)}</p>
<p><a class="btn laranja" href="/">${L('', 'Open PAROU')}</a></p>
<h2>${L('', 'Questions')}</h2><details><summary>${html(x.qAlterna)}</summary><div class="dentro"><p>${html(x.rAlterna)}</p></div></details>
<h2>${html(TEXTOS[l].guias)}</h2>${grelhaGuias(GUIAS.slice(0, 6))}`;
  return pagina({
    titulo: x.titulo, descricao: x.descricao, caminho: '/greves', caminhos: CAMINHO_GREVES, corpo,
    migalhas: [{ nome: L('', 'Home'), url: '/' }, { nome: L('', 'Strikes'), url: CAMINHO_GREVES[l] }],
    jsonld: [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [[x.qHoje, resposta], [x.qAlterna, x.rAlterna]].map(([q, r]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: r } })) }],
  });
}

// Fora de Portugal procuram-se metro, comboio, barco e elétrico, e as linhas de zonas de férias e dos aeroportos. As outras linhas
// de autocarro (milhares, quase iguais em cada língua) ficam abertas em inglês, alemão e francês, mas só a página portuguesa se indexa.
const OPERADORES_VISITANTES = new Set(['vamus-algarve', 'proximo-faro', 'giro-albufeira', 'sobe-e-desce-tavira', 'a-onda', 'vai-e-vem', 'horarios-do-funchal', 'siga-rodoeste', 'mobicascais']);
// Esta lista lê ~100 mil horários espalhados pela base. Com a base acabada de trocar (cada publicação e cada dia) demorava 8,5 s
// de uma só vez e o site parava esse tempo todo (medido a 22/12/2026). Agora calcula-se paragem a paragem, a ceder a vez, e até
// acabar vale a lista anterior, guardada em disco.
const FICHEIRO_AEROPORTOS = path.join(process.env.PAROU_DATA_DIR || '/tmp/parou-dados', 'linhas-aeroportos.json');
let linhasAeroportoMemo: { versao: string; ids: Set<string> } | null = null;
let aeroportosACalcular = false;
async function calcularLinhasDosAeroportos(versao: string): Promise<void> {
  if (aeroportosACalcular) return;
  aeroportosACalcular = true;
  try {
    const bd = getDatabase();
    const paragens = bd.prepare("SELECT stop_id AS s FROM stops WHERE stop_name LIKE '%aeroporto%'").all() as Array<{ s: string }>;
    const linhas = bd.prepare('SELECT DISTINCT t.route_id AS r FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id WHERE st.stop_id = ?');
    const ids = new Set<string>();
    for (const { s: paragem } of paragens) {
      for (const x of linhas.all(paragem) as Array<{ r: string }>) ids.add(x.r.replace(/^cmh:/, 'cm:'));
      await new Promise((ok) => setImmediate(ok));
    }
    if (!ids.size) return;
    linhasAeroportoMemo = { versao, ids };
    fs.writeFileSync(`${FICHEIRO_AEROPORTOS}.tmp`, JSON.stringify([...ids]));
    fs.renameSync(`${FICHEIRO_AEROPORTOS}.tmp`, FICHEIRO_AEROPORTOS);
  } catch { /* base a meio da troca: fica a lista anterior e tenta-se no próximo pedido */ } finally { aeroportosACalcular = false; }
}
function linhasDosAeroportos(): Set<string> {
  const versao = String(getVersaoBaseAtiva() || '');
  if (!linhasAeroportoMemo) {
    let ids: string[] = [];
    try { ids = JSON.parse(fs.readFileSync(FICHEIRO_AEROPORTOS, 'utf8')); } catch { /* primeira vez */ }
    linhasAeroportoMemo = { versao: '', ids: new Set(ids) };
  }
  if (linhasAeroportoMemo.versao !== versao) void calcularLinhasDosAeroportos(versao);
  return linhasAeroportoMemo.ids;
}
function linhaParaVisitantes(op: Operador, l: Linha): boolean {
  const modo = op.modo !== 'Autocarro' ? op.modo : modoDoTipo(l.tipo);
  return modo !== 'Autocarro' || OPERADORES_VISITANTES.has(op.slug) || linhasDosAeroportos().has(l.routeId);
}

function paginaHub(): string {
  const ix = obterIndice()!;
  const porRegiao = new Map<string, Operador[]>();
  for (const o of ix.operadores) porRegiao.set(o.regiao, [...(porRegiao.get(o.regiao) || []), o]);
  const totalLinhas = ix.operadores.reduce((n, o) => n + o.linhas.length, 0);
  const totalParagens = ix.operadores.reduce((n, o) => n + o.paragens.length, 0);
  let corpo = `<h1>${L('Linhas e horários de transportes públicos em Portugal', 'Public transport lines and timetables in Portugal', 'Linien und Fahrpläne des öffentlichen Verkehrs in Portugal', 'Lignes et horaires des transports publics au Portugal')}</h1>
<p class="sub">${L(
    `Horários de ${num(totalLinhas)} linhas de autocarro, metro, comboio e barco e ${num(totalParagens)} paragens de ${ix.operadores.length} operadores — Carris Metropolitana, Carris, Metro de Lisboa, CP, STCP, Metro do Porto e muitos mais. Escolhe o operador, a linha ou pesquisa uma paragem.`,
    `Timetables for ${num(totalLinhas)} bus, metro, train and boat lines and ${num(totalParagens)} stops from ${ix.operadores.length} operators — Carris Metropolitana, Carris, Metro de Lisboa, CP, STCP, Metro do Porto and many more. Pick an operator or a line, or search for a stop.`,
    `Fahrpläne von ${num(totalLinhas)} Bus-, U-Bahn-, Zug- und Fährlinien und ${num(totalParagens)} Haltestellen von ${ix.operadores.length} Verkehrsunternehmen — Carris Metropolitana, Carris, Metro de Lisboa, CP, STCP, Metro do Porto und viele mehr. Wähle ein Verkehrsunternehmen, eine Linie oder suche eine Haltestelle.`,
    `Horaires de ${num(totalLinhas)} lignes de bus, métro, train et bateau et de ${num(totalParagens)} arrêts de ${ix.operadores.length} opérateurs — Carris Metropolitana, Carris, Metro de Lisboa, CP, STCP, Metro do Porto et bien d'autres. Choisissez un opérateur, une ligne ou recherchez un arrêt.`)}</p>
<form class="pesquisa" action="/pesquisa" method="get" role="search"><input name="q" type="search" placeholder="${L('Linha ou paragem (ex.: 801, Marquês de Pombal)', 'Line or stop (e.g. 801, Marquês de Pombal)', 'Linie oder Haltestelle (z. B. 801, Marquês de Pombal)', 'Ligne ou arrêt (ex. : 801, Marquês de Pombal)')}" aria-label="${L('Pesquisar linha ou paragem', 'Search for a line or stop', 'Linie oder Haltestelle suchen', 'Rechercher une ligne ou un arrêt')}" required minlength="2"><button class="btn" type="submit">${L('Pesquisar', 'Search', 'Suchen', 'Rechercher')}</button></form>
<div class="aviso">${L('Queres saber quando passa o próximo? <a href="/"><b>Abre a PAROU</b></a> e vê os transportes à tua volta em tempo real.', 'Want to know when the next one comes? <a href="/"><b>Open PAROU</b></a> and see the transport around you in real time.', 'Du willst wissen, wann der nächste kommt? <a href="/"><b>Öffne PAROU</b></a> und sieh die Verkehrsmittel in deiner Umgebung in Echtzeit.', 'Vous voulez savoir quand passe le prochain ? <a href="/"><b>Ouvrez PAROU</b></a> et voyez les transports autour de vous en temps réel.')}</div>
<h2>${L('Por cidade', 'By city', 'Nach Stadt', 'Par ville')}</h2><p>${CIDADES.slice(0, 24).map((c) => `<a href="/cidade/${c.slug}">${html(c.nome)}</a>`).join(' · ')} · <a href="/cidades">${L('todas', 'all', 'alle', 'toutes')}</a></p>`;
  for (const [regiao, ops] of porRegiao) {
    corpo += `<h2>${html(nomeRegiao(regiao))}</h2><div class="grelha">${ops
      .map((o) => `<a href="/linhas/${o.slug}"><b>${html(o.nome)}</b><small>${html(nomeModo(o.modo))} · ${nLinhas(o.linhas.length)} · ${num(o.paragens.length)} ${L('paragens', 'stops', 'Haltestellen', 'arrêts')}</small></a>`)
      .join('')}</div>`;
  }
  const outros = Math.max(0, ix.operadores.length - 6);
  return pagina({
    titulo: L('Linhas e horários de autocarros, metro e comboios em Portugal | PAROU', 'Bus, metro and train lines and timetables in Portugal | PAROU', 'Linien und Fahrpläne für Bus, U-Bahn und Zug in Portugal | PAROU', 'Lignes et horaires de bus, métro et train au Portugal | PAROU'),
    descricao: L(
      `Horários de autocarro, metro, comboio e barco em Portugal: Carris Metropolitana, Metro de Lisboa, CP, STCP, Metro do Porto e mais ${outros} operadores.`,
      `Bus, metro, train and ferry timetables in Portugal: Carris Metropolitana, Metro de Lisboa, CP, STCP, Metro do Porto and ${outros} more operators.`,
      `Fahrpläne für Bus, U-Bahn, Zug und Fähre in Portugal: Carris Metropolitana, Metro de Lisboa, CP, STCP, Metro do Porto und ${outros} weitere.`,
      `Horaires de bus, métro, train et bateau au Portugal : Carris Metropolitana, Metro de Lisboa, CP, STCP, Metro do Porto et ${outros} autres opérateurs.`),
    caminho: '/linhas',
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Linhas e horários', 'Lines and timetables', 'Linien und Fahrpläne', 'Lignes et horaires'), url: '/linhas' }],
  });
}

// Operadores com tempo real na PAROU (Carris Metropolitana, STCP, TUB, Carris e Metro de Lisboa); nos outros só há o horário oficial
const COM_TEMPO_REAL = new Set(['carris-metropolitana', 'carris', 'stcp', 'tub-braga', 'metro-de-lisboa', 'unir']);

// Linhas principais de um operador: primeiro as mais abertas na PAROU (pelo menos 3 pessoas), depois as que
// têm mais viagens no horário (as mais frequentes são, quase sempre, as mais usadas). Uma consulta por versão da base.
let viagensPorLinhaCache: { versao: string; m: Map<string, number> } | null = null;
function viagensPorLinha(): Map<string, number> {
  const v = String(getVersaoBaseAtiva() || '');
  if (viagensPorLinhaCache && viagensPorLinhaCache.versao === v) return viagensPorLinhaCache.m;
  const m = new Map<string, number>();
  try {
    for (const r of getDatabase().prepare('SELECT route_id, COUNT(*) AS n FROM trips GROUP BY route_id').all() as Array<{ route_id: string; n: number }>) {
      const id = String(r.route_id).replace(/^cmh:/, 'cm:');
      m.set(id, (m.get(id) || 0) + Number(r.n));
    }
  } catch { /* sem base: fica vazio */ }
  viagensPorLinhaCache = { versao: v, m };
  return m;
}
// ------------------------------------------------------------------------------------
// Variantes da mesma linha no sitemap. O GTFS traz uma linha por percurso e sentido (a Linha de Sintra tem 6,
// a 14 da MobiCascais 16, com percursos de provas como «Ironman» e «Maratona»): o Google via-as como duplicadas
// («o Google escolheu uma página canónica diferente», 25/10/2026) e gastava nelas as visitas que faz ao site.
// Fica no sitemap uma página por linha e percurso, nos dois sentidos (a variante com mais viagens); as outras continuam no ar
// e ligadas a partir da principal. Percursos de eventos (provas, festas, recolhas) não se indexam.
// ------------------------------------------------------------------------------------
export const PERCURSO_EVENTO = /\b(ironman|maratona|meia[- ]maratona|especial|recolha|desvio|obras|festas?|concerto|futebol)\b/i;
/** O nome mostrado pode já não dizer «Ironman» (vem das paragens das pontas); o endereço ainda diz */
export function ehPercursoEvento(l: { nome?: string; slug?: string }): boolean {
  return PERCURSO_EVENTO.test(`${l.nome || ''} ${String(l.slug || '').replace(/-/g, ' ')}`);
}
export function chaveVariante(l: Pick<Linha, 'codigo' | 'nome'>): string {
  // Todas as partes do nome, sem ordem: o sentido contrário dá a mesma chave mesmo quando um nome de estação
  // leva o mesmo traço («Lisboa Rossio – Mira Sintra – Meleças» e «Mira Sintra – Meleças – Lisboa Rossio»)
  const partes = Array.from(new Set(String(l.nome || '').split(/\s+[-–—>]\s+/).map((x) => x.trim().toLowerCase()).filter(Boolean))).sort();
  return `${String(l.codigo || '').toLowerCase()}#${partes.join('|')}`;
}
export function escolherVariantes<T extends Pick<Linha, 'codigo' | 'nome' | 'routeId'>>(linhas: T[], viagens: Map<string, number>): Set<T> {
  const melhor = new Map<string, T>();
  for (const l of linhas) {
    if (ehPercursoEvento(l)) continue;
    const k = chaveVariante(l);
    const atual = melhor.get(k);
    if (!atual || (viagens.get(l.routeId) || 0) > (viagens.get(atual.routeId) || 0)) melhor.set(k, l);
  }
  return new Set(melhor.values());
}
const variantesCache = new WeakMap<Operador, { versao: string; s: Set<Linha> }>();
function linhasDoSitemapDe(op: Operador): Set<Linha> {
  const v = String(getVersaoBaseAtiva() || '');
  const c = variantesCache.get(op);
  if (c && c.versao === v) return c.s;
  // CP: uma página por família (linha com os dois sentidos e os percursos curtos); os outros: uma por par de pontas
  const s = FEEDS_COM_FAMILIAS.has(op.feedId)
    ? new Set(op.linhas.filter((l) => !ehPercursoEvento(l)).map((l) => linhaPrincipal(op, l)))
    : escolherVariantes(op.linhas, viagensPorLinha());
  variantesCache.set(op, { versao: v, s });
  return s;
}
const familiasCache = new WeakMap<Operador, { versao: string; m: Map<Linha, Linha[]> }>();
const SEM_FAMILIAS = new Map<Linha, Linha[]>();
/** Famílias de linhas do operador (só CP): linha -> membros, a principal primeiro */
function familiasDe(op: Operador): Map<Linha, Linha[]> {
  if (!FEEDS_COM_FAMILIAS.has(op.feedId)) return SEM_FAMILIAS;
  const v = String(getVersaoBaseAtiva() || '');
  const c = familiasCache.get(op);
  if (c && c.versao === v) return c.m;
  const m = familias(op.linhas, viagensPorLinha(), (l) => ehPercursoEvento(l));
  familiasCache.set(op, { versao: v, m });
  return m;
}
/** A página que representa a linha (a principal da família, ou a própria) */
function linhaPrincipal(op: Operador, l: Linha): Linha { return principal(l, familiasDe(op)); }
function urlLinha(op: Operador, l: Linha): string { return `/linhas/${op.slug}/${linhaPrincipal(op, l).slug}`; }
/** Linhas com página própria (sem os percursos que vivem na página da família) */
function linhasVisiveis(op: Operador): Linha[] {
  const f = familiasDe(op);
  return f.size ? op.linhas.filter((l) => principal(l, f) === l) : op.linhas;
}
function linhasPrincipais(op: Operador, max = 12): Linha[] {
  let procuradas: string[] = [];
  try { procuradas = maisProcuradas('linha', { minimo: 3, max: 300 }).map((x) => x.id); } catch { /* sem estatísticas */ }
  const ordemProcura = new Map(procuradas.map((id, i) => [id, i]));
  const viagens = viagensPorLinha();
  return op.linhas.slice().sort((a, b) =>
    (ordemProcura.get(a.routeId) ?? 1e6) - (ordemProcura.get(b.routeId) ?? 1e6)
    || (viagens.get(b.routeId) || 0) - (viagens.get(a.routeId) || 0)
    || a.codigo.localeCompare(b.codigo, 'pt', { numeric: true }),
  ).map((l) => linhaPrincipal(op, l))
    .filter((l, i, arr) => arr.findIndex((x) => x.codigo === l.codigo) === i) // uma variante por linha (ex.: CP)
    .slice(0, max);
}
/** Cidades (com página própria) onde o operador tem paragens */
const cidadesPorOperador = new Map<string, { ix: unknown; c: Array<(typeof CIDADES)[number]> }>();
function cidadesDoOperador(op: Operador): Array<(typeof CIDADES)[number]> {
  const ix = obterIndice();
  const c = cidadesPorOperador.get(op.slug);
  if (c && c.ix === ix) return c.c;
  const lista = CIDADES.filter((cid) => op.paragens.some((p) => Math.abs(p.lat - cid.lat) < 0.1 && Math.abs(p.lon - cid.lon) < 0.12 && naCidade(cid, p.lat, p.lon)));
  cidadesPorOperador.set(op.slug, { ix, c: lista });
  return lista;
}
/** "do Metro de Lisboa" -> "o Metro de Lisboa" */
function comArtigo(de: string): string {
  return de.replace(/^(do|da|dos|das) /i, (m) => ({ 'do ': 'o ', 'da ': 'a ', 'dos ': 'os ', 'das ': 'as ' } as Record<string, string>)[m.toLowerCase()] || m);
}
/** Perguntas que as pessoas fazem no Google sobre um operador, com respostas tiradas dos dados (só em português) */
function perguntasOperador(op: Operador, tr: boolean, cidades: Array<(typeof CIDADES)[number]>): Array<{ q: string; r: string; rHtml: string }> {
  if (lang() !== 'pt') return [];
  const greve = OPERADORES_GREVE.find((g) => g.slug === op.slug);
  const de = greve ? greve.de : `de ${op.nome}`;
  const o = greve ? comArtigo(greve.de) : op.nome;
  const O = o.charAt(0).toUpperCase() + o.slice(1);
  // Têm tempo real, mas só na app deles e no Google Maps: dizer «não publica» estava errado (os SMTUC pediram a correção a 23/12/2026)
  const soNoGoogle = op.slug === 'smtuc';
  const palavra = (MODO_PLURAL[op.modo] || 'transportes').replace(/s$/, '');
  const lista: Array<{ q: string; r: string; rHtml: string }> = [];
  lista.push(tr
    ? { q: `Como ver os horários ${de} em tempo real?`, r: `Na PAROU vês, em cada paragem, quando passa o próximo ${palavra} ${de}, com o tempo real publicado pelo operador e o horário oficial quando não há tempo real. É grátis e não precisas de conta.`, rHtml: `Na <a href="/">PAROU</a> vês, em cada paragem, quando passa o próximo ${html(palavra)} ${html(de)}, com o tempo real publicado pelo operador e o horário oficial quando não há tempo real. É grátis e não precisas de conta.` }
    : soNoGoogle
    ? { q: 'Os SMTUC têm tempo real?', r: 'Sim, na aplicação dos SMTUC e, desde agosto de 2026, no Google Maps. Os SMTUC ainda não abriram esses dados a outras apps, por isso a PAROU mostra a hora do horário oficial em cada paragem e diz sempre que é horário previsto.', rHtml: 'Sim, na aplicação dos SMTUC e, desde agosto de 2026, no Google Maps. Os SMTUC ainda não abriram esses dados a outras apps, por isso a <a href="/">PAROU</a> mostra a hora do horário oficial em cada paragem e diz sempre que é horário previsto.' }
    : { q: `${O} tem tempo real?`, r: `${O} não publica a posição dos veículos em tempo real. A PAROU mostra a hora do horário oficial em cada paragem e diz sempre que é horário previsto.`, rHtml: `${html(O)} não publica a posição dos veículos em tempo real. A <a href="/">PAROU</a> mostra a hora do horário oficial em cada paragem e diz sempre que é horário previsto.` });
  const ondeTxt = cidades.length ? `, em ${juntarComE(cidades.slice(0, 6).map((c) => c.nome))}${cidades.length > 6 ? ' e noutras localidades' : ''}` : '';
  const ondeHtml = cidades.length ? `, em ${juntarComE(cidades.slice(0, 6).map((c) => `<a href="/cidade/${c.slug}">${html(c.nome)}</a>`))}${cidades.length > 6 ? ' e noutras localidades' : ''}` : '';
  lista.push({ q: `Quantas linhas e paragens tem ${o}?`, r: `Na PAROU estão ${op.linhas.length} linhas e ${op.paragens.length} paragens${ondeTxt}, com o horário de dias úteis, sábados e domingos.`, rHtml: `Na PAROU estão ${op.linhas.length} linhas e ${op.paragens.length} paragens${ondeHtml}, com o horário de dias úteis, sábados e domingos.` });
  if (greve) lista.push({ q: `Há greve ${de} hoje?`, r: `As greves anunciadas ${de}, com datas, serviços mínimos e alternativas, estão em parou.pt/greves/${greve.slug}, atualizada ao longo do dia.`, rHtml: `As greves anunciadas ${html(de)}, com datas, serviços mínimos e alternativas, estão em <a href="/greves/${greve.slug}">greves ${html(de)}</a>, atualizada ao longo do dia.` });
  lista.push({ q: `De onde vêm os horários ${de}?`, r: `Dos horários oficiais publicados pelo operador em dados abertos (GTFS), atualizados todos os dias (última atualização a ${dataBase()}). Em feriados, greves ou obras podem mudar.`, rHtml: `Dos horários oficiais publicados pelo operador em dados abertos (GTFS), atualizados todos os dias (última atualização a ${html(dataBase())}). Em feriados, greves ou obras podem mudar.` });
  return lista;
}

/** Nomes dos operadores como os turistas e quem vem viver para cá os pesquisam («lisbon metro», «porto metro»;
 * sugestões do Google em Portugal, 11/11/2026). Só nos títulos das páginas noutras línguas. */
const NOME_OPERADOR_LINGUA: Record<string, { en: string; de: string; fr: string }> = {
  'metro-de-lisboa': { en: 'Lisbon Metro', de: 'Metro Lissabon', fr: 'Métro de Lisbonne' },
  'metro-do-porto': { en: 'Porto Metro', de: 'Metro Porto', fr: 'Métro de Porto' },
  carris: { en: 'Carris (Lisbon buses and trams)', de: 'Carris (Busse und Straßenbahnen Lissabon)', fr: 'Carris (bus et trams de Lisbonne)' },
  stcp: { en: 'STCP (Porto buses)', de: 'STCP (Busse Porto)', fr: 'STCP (bus de Porto)' },
  cp: { en: 'CP trains in Portugal', de: 'CP Züge in Portugal', fr: 'Trains CP au Portugal' },
  fertagus: { en: 'Fertagus trains (Lisbon–Setúbal)', de: 'Fertagus Züge (Lissabon–Setúbal)', fr: 'Trains Fertagus (Lisbonne–Setúbal)' },
  'transtejo-soflusa': { en: 'Lisbon ferries (Transtejo Soflusa)', de: 'Fähren Lissabon (Transtejo Soflusa)', fr: 'Ferries de Lisbonne (Transtejo Soflusa)' },
  'metro-sul-do-tejo': { en: 'Metro Sul do Tejo (Almada light rail)', de: 'Metro Sul do Tejo (Stadtbahn Almada)', fr: 'Metro Sul do Tejo (tram d’Almada)' },
};

function paginaOperador(op: Operador): string {
  // Nome como se pesquisa noutras línguas («Lisbon Metro», «Porto Metro»): no título e no h1 das páginas em inglês, alemão e francês
  const nomeLingua = { en: NOME_OPERADOR_LINGUA[op.slug]?.en || op.nome, de: NOME_OPERADOR_LINGUA[op.slug]?.de || op.nome, fr: NOME_OPERADOR_LINGUA[op.slug]?.fr || op.nome };
  const plural = pluralModo(op.modo);
  const tr = COM_TEMPO_REAL.has(op.slug);
  const principais = linhasPrincipais(op);
  const cidades = cidadesDoOperador(op);
  const perguntas = perguntasOperador(op, tr, cidades);
  const corpo = `<h1>${L(`Horários ${html(op.nome)}${tr ? ' e tempo real' : ''}: linhas e paragens`, `${html(nomeLingua.en)} timetables: lines and stops`, `Fahrpläne ${html(nomeLingua.de)}: Linien und Haltestellen`, `Horaires ${html(nomeLingua.fr)} : lignes et arrêts`)}</h1>
<p class="sub">${L(
    `${html(op.nome)} tem ${nLinhas(op.linhas.length)} e ${num(op.paragens.length)} paragens na PAROU. Escolhe uma linha para ver o horário de dias úteis, sábados e domingos e todas as paragens do percurso${tr ? ' — ou abre a app para ver os próximos ' + plural + ' em tempo real' : ''}.`,
    `${html(op.nome)} has ${nLinhas(op.linhas.length)} and ${num(op.paragens.length)} stops on PAROU. Pick a line to see the weekday, Saturday and Sunday timetable and every stop on the route${tr ? ' — or open the app to see the next ' + plural + ' in real time' : ''}.`,
    `${html(op.nome)} hat ${nLinhas(op.linhas.length)} und ${num(op.paragens.length)} Haltestellen bei PAROU. Wähle eine Linie, um den Fahrplan für Werktage, Samstage und Sonntage sowie alle Haltestellen der Strecke zu sehen${tr ? ' — oder öffne die App, um die nächsten ' + plural + ' in Echtzeit zu sehen' : ''}.`,
    `${html(op.nome)} compte ${nLinhas(op.linhas.length)} et ${num(op.paragens.length)} arrêts sur PAROU. Choisissez une ligne pour voir l'horaire des jours ouvrables, des samedis et des dimanches et tous les arrêts du trajet${tr ? ' — ou ouvrez l\'application pour voir les prochains ' + plural + ' en temps réel' : ''}.`)}</p>
<p><a class="btn laranja" href="/">${L(`Ver ${plural} perto de mim`, `See ${plural} near me`, `${plural} in meiner Nähe anzeigen`, `Voir les ${plural} près de moi`)}</a> <a class="btn claro" href="/paragens/${op.slug}">${L('Todas as paragens', 'All stops', 'Alle Haltestellen', 'Tous les arrêts')}</a></p>
${principais.length >= 4 && op.linhas.length > 8 ? `<h2>${L(`Linhas ${html(op.nome)} mais usadas`, `Most used ${html(op.nome)} lines`, `Meistgenutzte Linien ${html(op.nome)}`, `Lignes ${html(op.nome)} les plus utilisées`)}</h2>
<ul class="lista">${principais.map((l) => `<li><a href="${urlLinha(op, l)}">${chip(l)}<span class="t">${html(nomeLinha(l))}${l.nome ? `<small>${html(l.nome)}</small>` : ''}</span></a></li>`).join('')}</ul>` : ''}
<h2>${L(`Todas as linhas ${html(op.nome)}`, `All ${html(op.nome)} lines`, `Alle Linien ${html(op.nome)}`, `Toutes les lignes ${html(op.nome)}`)}</h2>
<ul class="lista">${linhasVisiveis(op).map((l) => `<li><a href="${urlLinha(op, l)}">${chip(l)}<span class="t">${html(nomeLinha(l))}${l.nome ? `<small>${html(l.nome)}</small>` : ''}</span></a></li>`).join('')}</ul>
<p class="nota">${L(`Horários oficiais publicados pela ${html(op.nome)}. Atualizado a ${html(dataBase())}.`, `Official timetables published by ${html(op.nome)}. Updated ${html(dataBase())}.`, `Offizielle Fahrpläne von ${html(op.nome)}. Stand: ${html(dataBase())}.`, `Horaires officiels publiés par ${html(op.nome)}. Mis à jour le ${html(dataBase())}.`)}${op.slug === 'stcp' ? ` ${L('Tempo real: dados abertos da STCP (licença CC BY 4.0).', 'Real time: STCP open data (CC BY 4.0 licence).', 'Echtzeit: offene Daten der STCP (Lizenz CC BY 4.0).', 'Temps réel : données ouvertes de la STCP (licence CC BY 4.0).')}` : ''}</p>${notaFonte(op.feedId)}`
    + (perguntas.length ? `<h2>Perguntas frequentes</h2>${perguntas.map((x) => `<details><summary>${html(x.q)}</summary><div class="dentro"><p>${x.rHtml}</p></div></details>`).join('')}` : '')
    + (cidades.length ? `<h2>${L(`${html(op.nome)} por cidade`, `${html(op.nome)} by city`, `${html(op.nome)} nach Stadt`, `${html(op.nome)} par ville`)}</h2><ul class="lista">${cidades.map((c) => `<li><a href="/cidade/${c.slug}"><span class="t">${L(`Transportes em ${html(c.nome)}`, `Public transport in ${html(c.nome)}`, `Öffentlicher Verkehr in ${html(c.nome)}`, `Transports à ${html(c.nome)}`)}</span></a></li>`).join('')}</ul>` : '');
  return pagina({
    titulo: L(`Horários ${op.nome}${tr ? ' e tempo real' : ''}: linhas e paragens | PAROU`, `${nomeLingua.en} timetables${tr ? ' and real time' : ''}: lines and stops | PAROU`, `Fahrpläne ${nomeLingua.de}${tr ? ' und Echtzeit' : ''}: Linien und Haltestellen | PAROU`, `Horaires ${nomeLingua.fr}${tr ? ' et temps réel' : ''} : lignes et arrêts | PAROU`),
    descricao: L(
      `Horários das ${op.linhas.length} linhas ${op.nome} (${op.modo.toLowerCase()}): partidas de dias úteis, sábados e domingos, percurso e paragens${tr ? `, com os próximos ${plural} em tempo real` : ' e próximas partidas em cada paragem'}.`,
      `Timetables for the ${op.linhas.length} ${op.nome} lines (${nomeModo(op.modo).toLowerCase()}): weekday, Saturday and Sunday departures, route and stops${tr ? `, with the next ${plural} in real time` : ' and next departures at every stop'}.`,
      `Fahrpläne der ${op.linhas.length} Linien von ${op.nome} (${nomeModo(op.modo)}): Abfahrten an Werktagen, Samstagen und Sonntagen, Strecke und Haltestellen${tr ? `, mit den nächsten ${plural} in Echtzeit` : ' und nächste Abfahrten an jeder Haltestelle'}.`,
      `Horaires des ${op.linhas.length} lignes ${op.nome} (${nomeModo(op.modo).toLowerCase()}) : départs les jours ouvrables, samedis et dimanches, trajet et arrêts${tr ? `, avec les prochains ${plural} en temps réel` : ' et prochains départs à chaque arrêt'}.`),
    caminho: `/linhas/${op.slug}`,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Linhas', 'Lines', 'Linien', 'Lignes'), url: '/linhas' }, { nome: op.nome, url: `/linhas/${op.slug}` }],
    jsonld: [
      { '@context': 'https://schema.org', '@type': 'ItemList', name: L(`Linhas ${op.nome}`, `${op.nome} lines`, `Linien ${op.nome}`, `Lignes ${op.nome}`), numberOfItems: linhasVisiveis(op).length, itemListElement: linhasVisiveis(op).slice(0, 200).map((l, i) => ({ '@type': 'ListItem', position: i + 1, name: `${nomeLinha(l)} ${l.nome}`.trim(), url: `${SITE}/linhas/${op.slug}/${l.slug}` })) },
      ...(perguntas.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: perguntas.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.r } })) }] : []),
    ],
  });
}

function tabelaHoras(partidas: number[]): string {
  if (partidas.length === 0) return `<p class="nota">${L('Sem partidas neste dia.', 'No departures on this day.', 'Keine Abfahrten an diesem Tag.', 'Aucun départ ce jour-là.')}</p>`;
  const porHora = new Map<number, string[]>();
  for (const s of partidas) {
    const h = Math.floor((((s % 86400) + 86400) % 86400) / 3600);
    const chaveHora = s >= 86400 ? h + 24 : h; // depois da meia-noite fica no fim
    porHora.set(chaveHora, [...(porHora.get(chaveHora) || []), hora(s).slice(3)]);
  }
  return `<table class="horas"><tbody>${Array.from(porHora.entries()).sort((a, b) => a[0] - b[0]).map(([h, ms]) => `<tr><td>${String(h % 24).padStart(2, '0')}</td><td>${ms.join(' ')}</td></tr>`).join('')}</tbody></table>`;
}

const CM = 'carris_metropolitana';

function nomesParagens(ids: string[]): Map<string, string> {
  const m = new Map<string, string>();
  if (!ids.length) return m;
  const db = getDatabase();
  for (let i = 0; i < ids.length; i += 400) {
    const parte = ids.slice(i, i + 400);
    const rows = db.prepare(`SELECT stop_id, stop_name FROM stops WHERE stop_id IN (${parte.map(() => '?').join(',')})`).all(...parte) as Array<{ stop_id: string; stop_name: string }>;
    for (const r of rows) m.set(r.stop_id, r.stop_name);
  }
  return m;
}

// UNIR (Área Metropolitana do Porto): a base tem as paragens e o percurso de cada linha; os
// horários vêm da AMP, que só responde a ligações de Portugal. Por isso as páginas mostram o
// percurso e as linhas (para todos, incluindo os motores de pesquisa) e o browser de quem as
// abre pede à AMP o horário de hoje.
const UNIR = 'unir';
function semAcentosSimples(t: string): string { return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }

function sentidosUnir(l: Linha): HorarioLinha['sentidos'] {
  const db = getDatabase();
  let rows: Array<{ stop_id: string; stop_name: string; direction_id: number; stop_sequence: number | null }> = [];
  try {
    rows = db.prepare(`SELECT sr.stop_id, s.stop_name, sr.direction_id, sr.stop_sequence FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
      WHERE sr.route_id = ? ORDER BY sr.direction_id, COALESCE(sr.stop_sequence, 9999), s.stop_name`).all(l.routeId) as any[];
  } catch { return []; }
  const porSentido = new Map<number, typeof rows>();
  for (const r of rows) porSentido.set(r.direction_id, [...(porSentido.get(r.direction_id) || []), r]);
  return Array.from(porSentido.entries()).map(([direcao, lista]) => {
    const comOrdem = lista.some((x) => x.stop_sequence != null);
    return {
      direcao,
      destino: comOrdem ? nomeBonito(lista[lista.length - 1].stop_name) : (direcao === 3 ? 'circular' : `#${direcao}`),
      paragens: lista.map((x) => ({ stopId: x.stop_id, nome: nomeBonito(x.stop_name), minutos: 0 })),
      horarios: [],
    };
  });
}

let destinosUnirCache: { versao: string; m: Map<string, string> } | null = null;
/** Destino (última paragem) de cada linha UNIR em cada sentido: "unir:8009|1" -> "Campanhã Estação" */
function destinosUnir(): Map<string, string> {
  const v = String(getVersaoBaseAtiva() || '');
  if (destinosUnirCache && destinosUnirCache.versao === v) return destinosUnirCache.m;
  const m = new Map<string, string>();
  try {
    const rows = getDatabase().prepare(`SELECT sr.route_id, sr.direction_id, s.stop_name FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
      WHERE sr.feed_id = 'unir' AND sr.stop_sequence = (SELECT MAX(x.stop_sequence) FROM stop_routes x WHERE x.route_id = sr.route_id AND x.direction_id = sr.direction_id)`).all() as Array<{ route_id: string; direction_id: number; stop_name: string }>;
    for (const r of rows) m.set(`${r.route_id}|${r.direction_id}`, nomeBonito(r.stop_name));
  } catch {}
  destinosUnirCache = { versao: v, m };
  return m;
}

/** Script do browser: pede à AMP o horário de hoje e preenche os blocos [data-unir] */
function scriptUnir(linhas: Record<string, string>): string {
  const T = {
    falha: L('Horário de hoje indisponível neste momento: o serviço da AMP só responde a ligações feitas em Portugal. Na <a href="/">app PAROU</a> vês as partidas ao minuto.', 'Today\'s timetable is not available right now: the AMP service only answers connections made from Portugal. In the <a href="/">PAROU app</a> you see departures minute by minute.', 'Der heutige Fahrplan ist im Moment nicht verfügbar: Der AMP-Dienst antwortet nur auf Verbindungen aus Portugal. In der <a href="/">PAROU-App</a> siehst du die Abfahrten minutengenau.', 'L\'horaire du jour n\'est pas disponible pour le moment : le service de l\'AMP ne répond qu\'aux connexions depuis le Portugal. Dans l\'<a href="/">application PAROU</a>, vous voyez les départs à la minute près.'),
    semSentido: L('Sem partidas hoje neste sentido.', 'No departures today in this direction.', 'Heute keine Abfahrten in diese Richtung.', 'Aucun départ aujourd\'hui dans ce sens.'),
    hoje: L('Hoje: {n} partidas, {a}–{b}', 'Today: {n} departures, {a}–{b}', 'Heute: {n} Abfahrten, {a}–{b}', 'Aujourd\'hui : {n} départs, {a}–{b}'),
    prox: L(' · próxima às <b>{h}</b>', ' · next at <b>{h}</b>', ' · nächste um <b>{h}</b>', ' · prochain à <b>{h}</b>'),
    notaLinha: L('Horário da AMP para hoje, na primeira paragem.', 'AMP timetable for today, at the first stop.', 'AMP-Fahrplan für heute, an der ersten Haltestelle.', 'Horaire de l\'AMP pour aujourd\'hui, au premier arrêt.'),
    semMais: L('Sem mais partidas hoje.', 'No more departures today.', 'Heute keine weiteren Abfahrten.', 'Plus de départs aujourd\'hui.'),
    chegar: L('a chegar', 'arriving', 'kommt jetzt', 'arrive'),
    min: L('daqui a {m} min', 'in {m} min', 'in {m} Min.', 'dans {m} min'),
    horas: L('daqui a {h} h {m}', 'in {h} h {m} min', 'in {h} Std. {m} Min.', 'dans {h} h {m} min'),
    notaProx: L('Horário da AMP, às {h}. Para acompanhar ao minuto, abre a <a href="/">app PAROU</a>.', 'AMP timetable, at {h}. To follow it minute by minute, open the <a href="/">PAROU app</a>.', 'AMP-Fahrplan, um {h} Uhr. Um es minutengenau zu verfolgen, öffne die <a href="/">PAROU-App</a>.', 'Horaire de l\'AMP, à {h}. Pour suivre en temps réel à la minute, ouvrez l\'<a href="/">application PAROU</a>.'),
  };
  return `window.__UNIR_LINHAS=${JSON.stringify(linhas).replace(/</g, '\\u003c')};window.__UNIR_T=${JSON.stringify(T).replace(/</g, '\\u003c')};(function(){
var Z='Europe/Lisbon',L=window.__UNIR_LINHAS||{},T=window.__UNIR_T;
function f(s,o){for(var k in o)s=s.split('{'+k+'}').join(o[k]);return s}
function dia(){return new Intl.DateTimeFormat('en-CA',{timeZone:Z,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function agora(){var p=new Intl.DateTimeFormat('en-GB',{timeZone:Z,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).split(':').map(Number);return (p[0]%24)*3600+p[1]*60+p[2]}
function pedir(c){return fetch('https://paragens.amp.pt/acarto2/get_horarios_prg?dia='+dia()+'&id='+encodeURIComponent(c)).then(function(r){return r.json()}).then(function(d){if(typeof d==='string')d=JSON.parse(d);if(!d||!d.horarios)throw 0;return d.horarios})}
function seg(x){var a=String(x.chegada||'').split(':').map(Number);return a[0]*3600+(a[1]||0)*60+(a[2]||0)}
function hm(s){s=((s%86400)+86400)%86400;return String(Math.floor(s/3600)).padStart(2,'0')+':'+String(Math.floor(s%3600/60)).padStart(2,'0')}
function esc(t){return String(t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function limpo(t){return String(t||'').replace(/\\s+/g,' ').trim()}
function chipT(c){return '<span class="chip" style="background:#EAB308;color:#111">'+esc(c)+'</span>'}
function chip(c){var u=L[c];return u?'<a class="chip" style="background:#EAB308;color:#111;text-decoration:none" href="'+esc(u)+'">'+esc(c)+'</a>':'<span class="chip" style="background:#EAB308;color:#111">'+esc(c)+'</span>'}
var falha='<p class="nota">'+T.falha+'</p>';
document.querySelectorAll('[data-unir]').forEach(function(el){
  var cods=(el.getAttribute('data-cods')||'').split(',').filter(Boolean);
  Promise.all(cods.map(pedir)).then(function(ls){
    var t=[].concat.apply([],ls),a=agora();
    if(el.getAttribute('data-unir')==='linha'){
      var li=el.getAttribute('data-linha'),se=el.getAttribute('data-sentido'),vistos={},hs=[];
      t.forEach(function(x){if(limpo(x.linha)===li&&limpo(x.sentido)===se){var s=seg(x);if(!vistos[s]){vistos[s]=1;hs.push(s)}}});
      hs.sort(function(x,y){return x-y});
      if(!hs.length){el.innerHTML='<p class="nota">'+T.semSentido+'</p>';return}
      var ph={};hs.forEach(function(s){var h=Math.floor(s/3600);(ph[h]=ph[h]||[]).push(hm(s).slice(3))});
      var prox=hs.filter(function(s){return s>=a-60})[0];
      el.innerHTML='<p class="sub">'+f(T.hoje,{n:hs.length,a:hm(hs[0]),b:hm(hs[hs.length-1])})+(prox!=null?f(T.prox,{h:hm(prox)}):'')+'.</p><table class="horas"><tbody>'+Object.keys(ph).map(Number).sort(function(x,y){return x-y}).map(function(h){return '<tr><td>'+String(h%24).padStart(2,'0')+'</td><td>'+ph[h].join(' ')+'</td></tr>'}).join('')+'</tbody></table><p class="nota">'+T.notaLinha+'</p>';
    }else{
      var px=t.map(function(x){return {l:limpo(x.linha),d:limpo(x.destino),s:seg(x)}}).filter(function(x){return x.s>=a-60}).sort(function(x,y){return x.s-y.s}).slice(0,12);
      if(!px.length){el.innerHTML='<p class="nota">'+T.semMais+'</p>';return}
      el.innerHTML='<ul class="lista partidas">'+px.map(function(x){var m=Math.max(0,Math.round((x.s-a)/60));var q=m<=0?T.chegar:m<60?f(T.min,{m:m}):f(T.horas,{h:Math.floor(m/60),m:String(m%60).padStart(2,'0')});return '<li><a class="linha" href="'+esc(el.dataset.app||'/')+'">'+chipT(x.l)+'<span class="t">'+esc(x.d)+'</span><span class="hora">'+hm(x.s)+'<small>'+q+'</small></span></a></li>'}).join('')+'</ul><p class="nota">'+f(T.notaProx,{h:hm(a)})+'</p>';
    }
  }).catch(function(){el.innerHTML=falha});
});
})();`;
}

/** Horário de uma linha da Carris Metropolitana (API do operador) no mesmo formato das outras */
async function horarioLinhaCM(l: Linha): Promise<HorarioLinha> {
  const idLinha = l.routeId.replace(/^cm:/, '');
  const info = (await linhasCM()).get(idLinha);
  const hoje = DateTime.now().setZone(ZONA);
  const sentidos: HorarioLinha['sentidos'] = [];
  const lidos = (await Promise.all((info?.padroes || []).slice(0, 8).map((id) => padraoCM(id)))).filter(Boolean) as any[];
  // Em cada sentido, primeiro o percurso com mais partidas: a 2801 (rápida, 4 paragens) abria com a variante de 18 paragens, que faz 3 das 181 viagens
  const partidasDe = (p: any) => { let n = 0; for (const d of p.dias?.values?.() || []) n += d.length; return n; };
  lidos.sort((a, b) => a.direcao - b.direcao || partidasDe(b) - partidasDe(a) || b.paragens.length - a.paragens.length);
  const porSentido = new Map<number, number>();
  const pads = lidos.filter((p) => { const n = (porSentido.get(p.direcao) || 0) + 1; porSentido.set(p.direcao, n); return n <= 2; });
  const nomes = nomesParagens(Array.from(new Set(pads.flatMap((p) => p.paragens.map((x: any) => `cm:${x.stopId}`)))));
  // Horário do GTFS da Carris Metropolitana (feed "cmh": linha "cmh:<id>", paragens "cmh:<id>"), na 1.ª paragem do padrão
  const doHorario = (p: any, dia: DateTime): number[] => {
    const s0 = p.paragens[0]?.stopId;
    if (!s0) return [];
    try { return partidasNoDia(`cmh:${idLinha}`, 'cmh', p.direcao, `cmh:${s0}`, dia); } catch { return []; }
  };
  for (const p of pads) {
    sentidos.push({
      direcao: p.direcao,
      destino: nomeBonito(p.destino),
      paragens: p.paragens.map((x: any) => ({ stopId: `cm:${x.stopId}`, nome: nomeBonito(nomes.get(`cm:${x.stopId}`) || x.stopId), minutos: x.minutos })),
      horarios: (['uteis', 'sabado', 'domingo'] as TipoDia[]).map((tipo) => {
        const dia = proximoDia(tipo, hoje);
        const r = partidasPadrao(p, dia);
        if (r.partidas.length) return { tipo, data: r.data, partidas: r.partidas };
        // A API nem sempre tem a versão em vigor (ex.: 4562 só tinha agosto e 2027): usa o horário do GTFS. Mas o GTFS conta todas as variantes do
        // sentido: se outra variante tem horas nesse dia, esta não anda mesmo (a variante rara da 2801 dizia «21 partidas», que são da rápida)
        const irmas = pads.filter((x) => x.direcao === p.direcao);
        const semHoras = irmas[0] !== p || irmas.some((x) => x !== p && partidasPadrao(x, dia).partidas.length > 0);
        return { tipo, data: dia.toISODate() || '', partidas: semHoras ? [] : doHorario(p, dia) };
      }),
    });
  }
  let resumo: HorarioLinha['hoje'] = { primeira: null, ultima: null, total: 0, intervaloPonta: null };
  if (pads[0]) {
    const daApi = pads[0].dias.get(hoje.toFormat('yyyyMMdd')) || [];
    const lista = daApi.length ? daApi : doHorario(pads[0], hoje.startOf('day'));
    if (lista.length) {
      const ponta = lista.filter((x: number) => x >= 7 * 3600 && x < 10 * 3600);
      let intervalo: number | null = null;
      if (ponta.length >= 3) {
        const gaps = ponta.slice(1).map((x: number, i: number) => x - ponta[i]).sort((a: number, b: number) => a - b);
        intervalo = Math.max(1, Math.round(gaps[Math.floor(gaps.length / 2)] / 60));
      }
      resumo = { primeira: lista[0], ultima: lista[lista.length - 1], total: lista.length, intervaloPonta: intervalo };
    }
  }
  return { sentidos, hoje: resumo };
}

// ------------------------------------------------------------------------------------
// Resposta direta no topo (40 a 60 palavras): é o que o Google e os assistentes de IA citam.
// Só factos tirados dos dados (percurso, paragens, primeira e última partida, intervalo, data do horário).
// ------------------------------------------------------------------------------------
function sujeitoLinha(nome: string, op: Operador): string {
  return /^(linha|line|linie|ligne)\b/i.test(nome)
    ? L(`A ${html(nome)} (${html(op.nome)})`, `${html(nome)} (${html(op.nome)})`, `Die ${html(nome)} (${html(op.nome)})`, `La ${html(nome)} (${html(op.nome)})`)
    : L(`A linha ${html(nome)} (${html(op.nome)})`, `Line ${html(nome)} (${html(op.nome)})`, `Die Linie ${html(nome)} (${html(op.nome)})`, `La ligne ${html(nome)} (${html(op.nome)})`);
}

export function respostaLinha(o: { nome: string; op: Operador; percurso: string; nParagens: number; destino?: string; hoje: HorarioLinha['hoje']; uteis: number[]; data: string }): string {
  const suj = sujeitoLinha(o.nome, o.op);
  let t = o.percurso
    ? L(`${suj} faz o percurso ${html(o.percurso)}`, `${suj} runs ${html(o.percurso)}`, `${suj} fährt die Strecke ${html(o.percurso)}`, `${suj} relie ${html(o.percurso)}`)
    : suj;
  if (o.nParagens) t += L(`, com ${o.nParagens} paragens`, `, with ${o.nParagens} stops`, ` mit ${o.nParagens} Haltestellen`, `, avec ${o.nParagens} arrêts`);
  t += '. ';
  const sentido = o.destino && destinoReal(o.destino) ? o.destino : '';
  const h = o.hoje;
  if (h.primeira != null && h.ultima != null && h.total) {
    const ip = h.intervaloPonta ? L(`, de ${h.intervaloPonta} em ${h.intervaloPonta} minutos às horas de ponta`, `, every ${h.intervaloPonta} minutes at peak times`, `, zur Hauptverkehrszeit alle ${h.intervaloPonta} Minuten`, `, toutes les ${h.intervaloPonta} minutes aux heures de pointe`) : '';
    t += sentido
      ? L(`Hoje, no sentido ${html(sentido)}, a primeira partida é às ${hora(h.primeira)} e a última às ${hora(h.ultima)} (${h.total} partidas${ip}). `,
          `Today, towards ${html(sentido)}, the first departure is at ${hora(h.primeira)} and the last at ${hora(h.ultima)} (${h.total} departures${ip}). `,
          `Heute, Richtung ${html(sentido)}, fährt der erste um ${hora(h.primeira)} und der letzte um ${hora(h.ultima)} Uhr (${h.total} Abfahrten${ip}). `,
          `Aujourd'hui, direction ${html(sentido)}, le premier départ est à ${hora(h.primeira)} et le dernier à ${hora(h.ultima)} (${h.total} départs${ip}). `)
      : L(`Hoje, a primeira partida é às ${hora(h.primeira)} e a última às ${hora(h.ultima)} (${h.total} partidas${ip}). `,
          `Today the first departure is at ${hora(h.primeira)} and the last at ${hora(h.ultima)} (${h.total} departures${ip}). `,
          `Heute fährt der erste um ${hora(h.primeira)} und der letzte um ${hora(h.ultima)} Uhr (${h.total} Abfahrten${ip}). `,
          `Aujourd'hui, le premier départ est à ${hora(h.primeira)} et le dernier à ${hora(h.ultima)} (${h.total} départs${ip}). `);
  } else if (o.uteis.length) {
    const u0 = hora(o.uteis[0]), u1 = hora(o.uteis[o.uteis.length - 1]);
    t += L(`Hoje não há partidas${sentido ? ` no sentido ${html(sentido)}` : ''}. Nos dias úteis, a primeira é às ${u0} e a última às ${u1} (${o.uteis.length} partidas). `,
      `There are no departures today${sentido ? ` towards ${html(sentido)}` : ''}. On weekdays the first is at ${u0} and the last at ${u1} (${o.uteis.length} departures). `,
      `Heute gibt es keine Abfahrten${sentido ? ` Richtung ${html(sentido)}` : ''}. An Werktagen fährt der erste um ${u0} und der letzte um ${u1} Uhr (${o.uteis.length} Abfahrten). `,
      `Pas de départ aujourd'hui${sentido ? ` direction ${html(sentido)}` : ''}. En semaine, le premier est à ${u0} et le dernier à ${u1} (${o.uteis.length} départs). `);
  }
  if (o.data) t += L(`Horário oficial atualizado a ${html(o.data)}.`, `Official timetable updated on ${html(o.data)}.`, `Offizieller Fahrplan, Stand ${html(o.data)}.`, `Horaire officiel mis à jour le ${html(o.data)}.`);
  return `<p class="sub resposta">${t.trim()}</p>`;
}

const NA_TIPO: Record<string, string> = { Paragem: 'Na paragem', 'Estação': 'Na estação', Terminal: 'No terminal' };
export function respostaParagem(o: { nome: string; local: string; op: Operador; palavra: string; linhas: Array<{ codigo: string; primeira: number | null; ultima: number | null }>; destinos: string[] }): string {
  const cods = Array.from(new Set(o.linhas.map((x) => x.codigo)));
  const lista = cods.length > 8 ? `${cods.slice(0, 8).join(', ')} ${L(`e mais ${cods.length - 8}`, `and ${cods.length - 8} more`, `und ${cods.length - 8} weitere`, `et ${cods.length - 8} autres`)}` : juntarComE(cods);
  const onde = `${html(o.nome)}${o.local ? html(o.local) : ''}`;
  const rede = html(o.op.nome);
  // Destinos sem o número da linha à frente nem o «(via …)», sem repetidos, no máximo 3
  const vistos = new Set<string>();
  const destinos = o.destinos.map((d) => d.replace(/^\s*\d+[A-Za-z]?\s+(?=\p{L})/u, '').replace(/\s*\((via|circ)[^)]*\)\s*$/i, '').trim())
    .filter((d) => { const k = d.toLowerCase(); if (!d || vistos.has(k)) return false; vistos.add(k); return true; }).slice(0, 3);
  let t: string;
  if (!cods.length) {
    t = L(`${NA_TIPO[o.palavra] || 'Na paragem'} ${onde} não passa hoje nenhuma linha da rede ${rede} com horário publicado.`, `No ${rede} line with a published timetable serves ${onde} today.`, `Heute hält an ${onde} keine ${rede}-Linie mit veröffentlichtem Fahrplan.`, `Aucune ligne ${rede} avec un horaire publié ne dessert ${onde} aujourd'hui.`);
  } else {
    t = L(`${NA_TIPO[o.palavra] || 'Na paragem'} ${onde} ${cods.length === 1 ? `passa a linha ${html(lista)} da rede ${rede}` : `passam ${cods.length} linhas da rede ${rede}: ${html(lista)}`}`,
      `${onde} is served by ${cods.length === 1 ? `${rede} line ${html(lista)}` : `${cods.length} ${rede} lines: ${html(lista)}`}`,
      `An ${onde} ${cods.length === 1 ? `hält die ${rede}-Linie ${html(lista)}` : `halten ${cods.length} ${rede}-Linien: ${html(lista)}`}`,
      `${onde} est desservi par ${cods.length === 1 ? `la ligne ${rede} ${html(lista)}` : `${cods.length} lignes ${rede} : ${html(lista)}`}`);
    if (destinos.length) t += L(`, com destino a ${html(juntarComE(destinos))}`, `, towards ${html(juntarComE(destinos))}`, `, Richtung ${html(juntarComE(destinos))}`, `, vers ${html(juntarComE(destinos))}`);
    t += '. ';
    // O dia de serviço começa de madrugada: a «primeira» é a primeira a partir das 04:00 (as linhas da noite passam antes)
    const prim = o.linhas.map((x) => x.primeira).filter((x): x is number => x != null);
    const ult = o.linhas.map((x) => x.ultima).filter((x): x is number => x != null);
    const primDia = prim.filter((x) => x % 86400 >= 4 * 3600);
    const p0 = primDia.length ? Math.min(...primDia) : prim.length ? Math.min(...prim) : null;
    if (p0 != null && ult.length) t += L(`Hoje, a primeira passagem é às ${hora(p0)} e a última às ${hora(Math.max(...ult))}.`, `Today the first departure is at ${hora(p0)} and the last at ${hora(Math.max(...ult))}.`, `Heute ist die erste Abfahrt um ${hora(p0)} und die letzte um ${hora(Math.max(...ult))} Uhr.`, `Aujourd'hui, le premier passage est à ${hora(p0)} et le dernier à ${hora(Math.max(...ult))}.`);
  }
  return `<p class="sub resposta">${t.trim()}</p>`;
}

// ------------------------------------------------------------------------------------
// Próximas partidas no topo das páginas das linhas (o que quem chega do ChatGPT ou do Google quer saber primeiro).
// Calculadas com o horário de hoje ao montar a página e outra vez no browser (a página fica em cache até 20 min).
// ------------------------------------------------------------------------------------
// Tocar numa partida abre a viagem: as próximas saídas e a que horas passa em cada paragem (as pessoas já tocavam na linha e nada acontecia)
const SCRIPT_PROXIMAS = `(function(){var el=document.querySelector('[data-proximas]');if(!el)return;var Z=el.getAttribute('data-fuso')||'Europe/Lisbon';
var p=new Intl.DateTimeFormat('en-GB',{timeZone:Z,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).split(':').map(Number);
var a=(p[0]%24)*3600+p[1]*60+p[2];function hm(s){s=((s%86400)+86400)%86400;return String(Math.floor(s/3600)).padStart(2,'0')+':'+String(Math.floor(s%3600/60)).padStart(2,'0')}
if(el.getAttribute('data-dia')!==new Intl.DateTimeFormat('en-CA',{timeZone:Z}).format(new Date()))return;
el.querySelectorAll('[data-partidas]').forEach(function(li){var t=JSON.parse(li.getAttribute('data-partidas')||'[]').filter(function(s){return s>=a-59}).slice(0,3);
var d=li.querySelector('[data-prox]');if(d)d.textContent=t.length?t.map(hm).join(' · '):el.getAttribute('data-sem')});
var h=el.querySelector('[data-agora]');if(h)h.textContent=h.getAttribute('data-txt').replace('{h}',hm(a))
el.querySelectorAll('details[data-viagem]').forEach(function(d){d.addEventListener('toggle',function(){if(!d.open)return;var li=d.closest('[data-partidas]'),cx=d.querySelector('[data-horas]');
var t=JSON.parse(li.getAttribute('data-partidas')||'[]').filter(function(s){return s>=a-59}).slice(0,12),pp=JSON.parse(d.getAttribute('data-viagem')||'[]');cx.textContent='';if(!t.length){cx.textContent=el.getAttribute('data-sem');return}
var fs=document.createElement('div');fs.className='saidas';var ol=document.createElement('ol');ol.className='percurso';
function ver(s,bt){fs.querySelectorAll('button').forEach(function(x){x.setAttribute('aria-pressed',x===bt?'true':'false')});ol.textContent='';pp.forEach(function(p){var i=document.createElement('li'),b=document.createElement('b');b.textContent=hm(s+p[1]*60);i.appendChild(b);i.appendChild(document.createTextNode(' '+p[0]));ol.appendChild(i)})}
t.forEach(function(s,i){var bt=document.createElement('button');bt.type='button';bt.textContent=hm(s);bt.addEventListener('click',function(){ver(s,bt)});fs.appendChild(bt);if(!i)ver(s,bt)});cx.appendChild(fs);if(pp.length){cx.appendChild(ol)}else{fs.querySelectorAll('button').forEach(function(x){x.disabled=true})}})})})();`;
function blocoProximas(h: HorarioLinha, rotulo: (s: HorarioLinha['sentidos'][number]) => string, feedId: string): string {
  const zona = zonaDoId(feedId); // nos Açores é menos uma hora
  const agora = DateTime.now().setZone(zona);
  const hoje = agora.toISODate() || '';
  const segs = agora.hour * 3600 + agora.minute * 60 + agora.second;
  const sentidos = h.sentidos
    .map((s) => ({ s, partidas: s.horarios.find((x) => x.data === hoje)?.partidas || [] }))
    .filter((x) => x.partidas.length)
    .slice(0, 6);
  if (!sentidos.length) return '';
  const sem = L('sem mais partidas hoje', 'no more departures today', 'heute keine Abfahrten mehr', "plus de départs aujourd'hui");
  const notaHoras = L('Toca numa hora para veres essa viagem. As horas nas paragens são as previstas no horário e podem variar uns minutos.', 'Tap a time to see that trip. Times at the stops are the scheduled ones and can vary by a few minutes.', 'Tippe auf eine Uhrzeit, um diese Fahrt zu sehen. Die Zeiten an den Haltestellen sind die geplanten und können um einige Minuten abweichen.', "Touchez une heure pour voir ce trajet. Les heures aux arrêts sont celles prévues à l'horaire et peuvent varier de quelques minutes.");
  const txtAgora = L('horário oficial, calculado às {h}', 'official timetable, worked out at {h}', 'offizieller Fahrplan, berechnet um {h}', 'horaire officiel, calculé à {h}');
  return `<div class="proximas" data-proximas data-fuso="${zona}" data-dia="${hoje}" data-sem="${html(sem)}"><h2>${L('Próximas partidas', 'Next departures', 'Nächste Abfahrten', 'Prochains départs')}</h2>
<p class="nota" data-agora data-txt="${html(txtAgora)}">${html(txtAgora.replace('{h}', agora.toFormat('HH:mm')))}</p>
<ul class="lista">${sentidos.map(({ s, partidas }) => {
    const prox = proximasDoDia(partidas, segs, 3);
    const comMinutos = s.paragens.filter((p) => p.minutos != null).length >= s.paragens.length - 1;
    const viagem = comMinutos ? s.paragens.map((p) => [nomeBonito(p.nome), p.minutos || 0]) : [];
    return `<li data-partidas="${html(JSON.stringify(partidas))}"><details data-viagem="${html(JSON.stringify(viagem))}"><summary><span class="t">${html(rotulo(s))}</span><span class="dir" data-prox>${prox.length ? prox.map(hora).join(' · ') : html(sem)}</span></summary><div class="dentro"><div data-horas></div>${viagem.length ? `<p class="nota">${notaHoras}</p>` : ''}</div></details></li>`;
  }).join('')}</ul></div>`;
}

// ------------------------------------------------------------------------------------
// «Guardar» nas páginas das linhas e das paragens: quem chega do ChatGPT ou do Google vê uma página e vai embora;
// com um toque a linha ou a paragem fica nos Favoritos da app (a mesma lista de favoritesService.ts e pertoApi.ts), sem conta.
// ------------------------------------------------------------------------------------
const SCRIPT_GUARDAR = `(function(){var b=document.querySelector('[data-guardar]');if(!b)return;var f=JSON.parse(b.getAttribute('data-guardar')),K='parou_user_favorites',L=f.lista;
function ler(k){try{var v=JSON.parse(localStorage.getItem(k)||'[]');return Array.isArray(v)?v:[]}catch(e){return []}}
function tem(){return ler(K).some(function(x){return x&&x.id===f.item.id})||ler(L).indexOf(f.ref)>=0}
function mostra(){var t=tem();b.setAttribute('aria-pressed',t?'true':'false');b.textContent=(t?'\u2605 ':'\u2606 ')+b.getAttribute(t?'data-sim':'data-nao');var n=document.querySelector('[data-guardada]');if(n)n.hidden=!t}
b.addEventListener('click',function(){var t=tem(),v=ler(K).filter(function(x){return x&&x.id!==f.item.id}),l=ler(L).filter(function(x){return x!==f.ref});
if(t&&localStorage.getItem('parou_favoritos_sincronia')){location.href='/favoritos';return}
if(!t){var i=Object.assign({},f.item,{addedAt:Date.now(),updatedAt:Date.now()});v.unshift(i);l.push(f.ref)}
try{localStorage.setItem(K,JSON.stringify(v));localStorage.setItem(L,JSON.stringify(l))}catch(e){}mostra();if(!t&&window.estat)estat('guardar',f.item.type)});
try{localStorage.setItem('parou_teste','1');localStorage.removeItem('parou_teste')}catch(e){return}b.hidden=false;mostra()})();`;
function botaoGuardar(item: Record<string, unknown>, ref: string, lista: 'parou_favorite_line_ids' | 'parou_favorite_stops_v1'): string {
  const linha = item.type === 'linha';
  return `<button type="button" class="btn guardar" hidden aria-pressed="false" data-guardar="${html(JSON.stringify({ item, ref, lista }))}" data-nao="${linha ? L('Guardar linha', 'Save line', 'Linie speichern', 'Enregistrer la ligne') : L('Guardar', 'Save', 'Speichern', 'Enregistrer')}" data-sim="${linha ? L('Linha guardada', 'Line saved', 'Linie gespeichert', 'Ligne enregistrée') : L('Guardada', 'Saved', 'Gespeichert', 'Enregistré')}"></button>`;
}
function notaGuardada(): string {
  return `<p class="nota" data-guardada hidden role="status">${L('Está nos teus <a href="/favoritos">Favoritos</a>. Da próxima vez, abre a PAROU e está lá.', "It's in your <a href=\"/favoritos\">Favourites</a>. Next time, open PAROU and it's there.", 'Gespeichert in deinen <a href="/favoritos">Favoriten</a>. Beim nächsten Mal findest du sie direkt in PAROU.', 'Enregistré dans vos <a href="/favoritos">Favoris</a>. La prochaine fois, ouvrez PAROU et vous le retrouverez.')}</p>`;
}
const guardarLinha = (op: Operador, l: Linha, nome: string) => botaoGuardar({ id: `line-${l.routeId}`, type: 'linha', category: 'transportes', title: nome, subtitle: op.nome, lineCode: l.codigo, lineName: l.nome || nome, lineColor: l.cor, operatorId: op.feedId, operatorName: op.nome }, l.routeId, 'parou_favorite_line_ids');

/** Sentidos de várias rotas da mesma linha, sem repetidos (mesma origem e destino) e pela ordem em que chegam */
function juntarSentidos(hs: HorarioLinha[]): HorarioLinha['sentidos'] {
  const vistos = new Set<string>();
  const out: HorarioLinha['sentidos'] = [];
  for (const h of hs) for (const s of h.sentidos) {
    const k = `${semAcentosSimples(s.paragens[0]?.nome || '')}|${semAcentosSimples(s.destino)}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    out.push(s);
  }
  return out;
}
/** «Lisboa Rossio → Sintra» (origem e destino de um sentido) */
function rotuloSentido(s: HorarioLinha['sentidos'][number]): string {
  const o = s.paragens[0]?.nome || '';
  return o && destinoReal(s.destino) ? `${o} → ${s.destino}` : tituloSentido(s.destino);
}

async function paginaLinha(op: Operador, l: Linha): Promise<string> {
  // UNIR: com o GTFS da TMP na base, a página leva o horário completo como as outras. Sem ele, só o de hoje, pedido à AMP pelo telemóvel
  if (l.feedId === UNIR && !temViagensUnir(l.routeId)) return paginaLinhaUnir(op, l);
  const ix = obterIndice()!;
  const h0 = l.feedId === CM ? await horarioLinhaCM(l) : horarioDaLinha(l);
  // Família da CP: a página mostra também o outro sentido e os percursos curtos (as outras rotas da mesma linha)
  const membros = familiasDe(op).get(l) || [l];
  const juntos = membros.length > 1;
  const h: HorarioLinha = juntos ? { ...h0, sentidos: juntarSentidos([h0, ...membros.slice(1).map((m) => horarioDaLinha(m))]) } : h0;
  const nSentidosPrincipal = h0.sentidos.length;
  const nome = nomeLinha(l);
  const modo = op.modo !== 'Autocarro' ? op.modo : modoDoTipo(l.tipo);
  const plural = pluralModo(modo);
  // o número do percurso habitual de cada sentido (o primeiro), não o de uma variante rara
  const nParagens = Math.max(0, ...h.sentidos.filter((s, i) => h.sentidos.findIndex((x) => x.direcao === s.direcao) === i).map((s) => s.paragens.length));
  // Nome da linha vazio ou só com traços (ex.: "-" no Metro do Porto): o percurso vem da primeira e da última paragem
  const percurso = (/[\p{L}\d]/u.test(l.nome || '') ? l.nome : '') || (h.sentidos[0] ? `${h.sentidos[0].paragens[0]?.nome} – ${h.sentidos[0].destino}` : '');
  const daDo = /^linha/i.test(nome) ? 'da' : 'do';
  let corpo = `<h1>${chip(l)} ${html(nome)}${percurso ? ` <span style="font-weight:500">· ${html(percurso)}</span>` : ''}</h1>
${blocoProximas(h, (s) => (juntos || h.sentidos.length > 1 ? rotuloSentido(s) : tituloSentido(s.destino)), l.feedId)}
${/* Quem chega do ChatGPT ou do Google quer as horas: primeiro as partidas, depois o texto */ ''}${respostaLinha({ nome, op, percurso, nParagens, destino: h.sentidos[0]?.destino, hoje: h.hoje, uteis: todasAsPartidas(h.sentidos[0]?.horarios.find((x) => x.tipo === 'uteis')), data: dataBase() })}
<div class="resumo">
<div><b>${h.hoje.primeira != null ? hora(h.hoje.primeira) : '—'}</b><span>${L('Primeira partida hoje', 'First departure today', 'Erste Abfahrt heute', 'Premier départ aujourd\'hui')}</span></div>
<div><b>${h.hoje.ultima != null ? hora(h.hoje.ultima) : '—'}</b><span>${L('Última partida hoje', 'Last departure today', 'Letzte Abfahrt heute', 'Dernier départ aujourd\'hui')}</span></div>
<div><b>${h.hoje.total || '—'}</b><span>${L('Partidas hoje', 'Departures today', 'Abfahrten heute', 'Départs aujourd\'hui')}${h.sentidos[0] ? ` (${L('sentido', 'towards', 'Richtung', 'direction')} ${html(h.sentidos[0].destino)})` : ''}</span></div>
${h.hoje.intervaloPonta ? `<div><b>${h.hoje.intervaloPonta} min</b><span>${L('Intervalo às horas de ponta', 'Interval at peak hours', 'Takt zur Hauptverkehrszeit', 'Intervalle aux heures de pointe')}</span></div>` : ''}
</div>
<p><a class="btn laranja" href="/transportes?linha=${encodeURIComponent(l.routeId)}">${L('Ver em tempo real', 'See in real time', 'In Echtzeit ansehen', 'Voir en temps réel')}</a>${guardarLinha(op, l, nome)}</p>${notaGuardada()}`;
  if (juntos) corpo += `<p class="nota percursos">${L('Percursos desta linha:', 'Routes on this line:', 'Strecken dieser Linie:', 'Trajets de cette ligne :')} ${h.sentidos.map((s, k) => `<a href="#sentido-${k + 1}">${html(rotuloSentido(s))}</a>`).join(' · ')}</p>`;
  h.sentidos.forEach((s, k) => {
    const extra = juntos && k >= nSentidosPrincipal;
    corpo += `<h2 id="sentido-${k + 1}">${html(juntos ? rotuloSentido(s) : tituloSentido(s.destino))}</h2>
<p class="nota">${L('Partidas de', 'Departures from', 'Abfahrten ab', 'Départs depuis')} ${html(s.paragens[0]?.nome || '')}.</p>`;
    s.horarios.forEach((hh, i) => {
      const dia = DateTime.fromISO(hh.data, { zone: ZONA }).setLocale(LOCALE());
      const todas = todasAsPartidas(hh);
      const resumoDia = todas.length
        ? `${todas.length} ${L('partidas', 'departures', 'Abfahrten', 'départs')} · ${hora(todas[0])}–${hora(todas[todas.length - 1])}`
        : L('sem serviço', 'no service', 'kein Betrieb', 'pas de service');
      corpo += `<details${i === 0 && !extra ? ' open' : ''}><summary>${html(nomeTipoDia(hh.tipo))}<span class="nota" style="margin-left:auto">${resumoDia}</span></summary><div class="dentro">${hh.partidas.length || !hh.outras?.length ? tabelaHoras(hh.partidas) : ''}${(hh.outras || []).map((o) => `<p class="nota"><b>${L('Partidas de', 'Departures from', 'Abfahrten ab', 'Départs depuis')} ${html(o.de)}</b></p>${tabelaHoras(o.partidas)}`).join('')}<p class="nota">${L('Horário de', 'Timetable for', 'Fahrplan für', 'Horaire du')} ${html(dia.toFormat(L("cccc, d 'de' LLLL", 'cccc, d LLLL', 'cccc, d. LLLL', 'cccc d LLLL')))}.</p></div></details>`;
    });
    const lista = `<ol class="percurso">${s.paragens.map((p) => {
      const g = ix.grupoPorStop.get(p.stopId);
      const nomeP = html(p.nome);
      const min = p.minutos ? `<small>+${p.minutos} min</small>` : '';
      return `<li>${g ? `<a href="/paragens/${op.slug}/${g.slug}">${nomeP}${min}</a>` : nomeP + min}</li>`;
    }).join('')}</ol>`;
    // Percursos curtos da mesma linha: as paragens repetem as de cima, ficam fechadas
    corpo += extra
      ? `<details><summary>${L('Paragens', 'Stops', 'Haltestellen', 'Arrêts')} (${s.paragens.length})</summary><div class="dentro">${lista}</div></details>`
      : `<h3>${L('Paragens', 'Stops', 'Haltestellen', 'Arrêts')} (${s.paragens.length})</h3>${lista}`;
  });
  // Outras linhas do mesmo operador (ligações internas)
  const visiveis = linhasVisiveis(op);
  const i = visiveis.indexOf(l);
  const vizinhas = [...visiveis.slice(Math.max(0, i - 4), Math.max(0, i)), ...visiveis.slice(i + 1, i + 5)];
  if (vizinhas.length) {
    corpo += `<h2>${L(`Outras linhas ${html(op.nome)}`, `Other ${html(op.nome)} lines`, `Weitere Linien ${html(op.nome)}`, `Autres lignes ${html(op.nome)}`)}</h2><ul class="lista">${vizinhas.map((v) => `<li><a href="/linhas/${op.slug}/${v.slug}">${chip(v)}<span class="t">${html(nomeLinha(v))}${v.nome ? `<small>${html(v.nome)}</small>` : ''}</span></a></li>`).join('')}</ul><p><a href="/linhas/${op.slug}">${L(`Ver todas as linhas ${html(op.nome)} ›`, `See all ${html(op.nome)} lines ›`, `Alle Linien ${html(op.nome)} ansehen ›`, `Voir toutes les lignes ${html(op.nome)} ›`)}</a></p>`;
  }
  corpo += `<p class="nota">${L(
    `Horários oficiais publicados pela ${html(op.nome)} (atualizados a ${html(dataBase())}). Podem mudar em feriados, greves ou obras: para os próximos ${plural} em tempo real usa a <a href="/">app PAROU</a>.`,
    `Official timetables published by ${html(op.nome)} (updated ${html(dataBase())}). They can change on holidays, strikes or roadworks: for the next ${plural} in real time use the <a href="/">PAROU app</a>.`,
    `Offizielle Fahrpläne von ${html(op.nome)} (Stand: ${html(dataBase())}). An Feiertagen, bei Streiks oder Bauarbeiten können sie sich ändern: Für die nächsten ${plural} in Echtzeit nutze die <a href="/">PAROU-App</a>.`,
    `Horaires officiels publiés par ${html(op.nome)} (mis à jour le ${html(dataBase())}). Ils peuvent changer les jours fériés, en cas de grève ou de travaux : pour les prochains ${plural} en temps réel, utilisez l'<a href="/">application PAROU</a>.`)}</p>${notaFonte(op.feedId)}`;
  const tituloBase = `${nome} ${op.nome}`;
  const s0 = h.sentidos[0];
  const partidasDe = (tipo: TipoDia) => todasAsPartidas(s0?.horarios.find((x) => x.tipo === tipo));
  const dadosTitulo: DadosTituloLinha = {
    codigo: l.codigo, percurso, operador: op.nome, modo, nParagens, tempoReal: COM_TEMPO_REAL.has(op.slug),
    uteis: partidasDe('uteis'), sabado: partidasDe('sabado'), domingo: partidasDe('domingo'),
  };
  // Descrição inteira noutras línguas: se não couber com o percurso, sai o percurso (nunca a frase cortada a meio)
  const descLinhaLingua = ((): [string, string, string] => {
    const com = (p: string) => [
      `Timetable for ${nome} ${op.nome}${p}: first and last departure, weekday, Saturday and Sunday timetables and all ${nParagens} stops.`,
      `Fahrplan ${nome} ${op.nome}${p}: erste und letzte Abfahrt, Fahrpläne für Werktage, Samstage und Sonntage und alle ${nParagens} Haltestellen.`,
      `Horaire ${nome} ${op.nome}${p} : premier et dernier départ, horaires des jours ouvrables, samedis et dimanches et les ${nParagens} arrêts.`];
    const curtas = [
      `${nome} ${op.nome}: weekday, Saturday and Sunday timetables and all ${nParagens} stops.`,
      `${nome} ${op.nome}: Fahrpläne für Werktage, Samstage und Sonntage und alle ${nParagens} Haltestellen.`,
      `${nome} ${op.nome} : horaires de semaine, du samedi et du dimanche et les ${nParagens} arrêts.`];
    const fim = ['Real time on PAROU.', 'Echtzeit bei PAROU.', 'Temps réel sur PAROU.'];
    const p = percurso ? ` (${percurso})` : '';
    const v = [0, 1, 2].map((n) => cabe(`${com(p)[n]} ${fim[n]}`, com(p)[n], com('')[n], curtas[n]));
    return [v[0], v[1], v[2]];
  })();
  return pagina({
    titulo: lang() === 'pt' ? tituloLinha(dadosTitulo) : cortar(L(`${tituloBase}: horários e paragens${percurso ? ` (${percurso})` : ''}`, `${tituloBase}: timetable and stops${percurso ? ` (${percurso})` : ''}`, `${tituloBase}: Fahrplan und Haltestellen${percurso ? ` (${percurso})` : ''}`, `${tituloBase} : horaires et arrêts${percurso ? ` (${percurso})` : ''}`), 64) + ' | PAROU',
    descricao: L(descricaoLinha(dadosTitulo), descLinhaLingua[0], descLinhaLingua[1], descLinhaLingua[2]),
    indexar: !ehPercursoEvento(l),
    script: SCRIPT_PROXIMAS,
    caminho: `/linhas/${op.slug}/${l.slug}`,
    outrasLinguas: linhaParaVisitantes(op, l),
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Linhas', 'Lines', 'Linien', 'Lignes'), url: '/linhas' }, { nome: op.nome, url: `/linhas/${op.slug}` }, { nome, url: `/linhas/${op.slug}/${l.slug}` }],
  });
}

function paginaLinhaUnir(op: Operador, l: Linha): string {
  const ix = obterIndice()!;
  const sentidos = sentidosUnir(l);
  const nome = nomeLinha(l);
  const modo = modoDoTipo(l.tipo);
  const nParagens = Math.max(0, ...sentidos.map((s) => s.paragens.length));
  const percurso = (/[\p{L}\d]/u.test(l.nome || '') ? l.nome : '') || (sentidos[0] && destinoReal(sentidos[0].destino) ? `${sentidos[0].paragens[0]?.nome} – ${sentidos[0].destino}` : '');
  let corpo = `<h1>${chip(l)} ${html(nome)}${percurso ? ` <span style="font-weight:500">· ${html(percurso)}</span>` : ''}</h1>
${respostaLinha({ nome, op, percurso, nParagens, hoje: { primeira: null, ultima: null, total: 0, intervaloPonta: null }, uteis: [], data: dataBase() }).replace('</p>', ` ${L('O horário de hoje vem da AMP (Área Metropolitana do Porto) e aparece em cada sentido.', "Today's timetable comes from AMP (Área Metropolitana do Porto) and is shown for each direction.", 'Der heutige Fahrplan kommt von der AMP (Área Metropolitana do Porto) und steht bei jeder Richtung.', "L'horaire du jour vient de l'AMP (Área Metropolitana do Porto) et figure pour chaque sens.")}</p>`)}
<p><a class="btn laranja" href="/transportes?linha=${encodeURIComponent(l.routeId)}">${L('Ver na app', 'See in the app', 'In der App ansehen', 'Voir dans l\'application')}</a>${guardarLinha(op, l, nome)}</p>${notaGuardada()}`;
  for (const s of sentidos) {
    const primeira = s.paragens[0];
    corpo += `<h2>${html(tituloSentido(s.destino))}</h2>`;
    if (primeira) {
      corpo += `<p class="nota">${L('Partidas de', 'Departures from', 'Abfahrten ab', 'Départs depuis')} ${html(primeira.nome)}.</p><div data-unir="linha" data-cods="${html(primeira.stopId.replace(/^unir:/, ''))}" data-linha="${html(l.codigo)}" data-sentido="${s.direcao}"><p class="nota">${L('A carregar o horário de hoje (AMP)…', "Loading today's timetable (AMP)…", 'Fahrplan von heute wird geladen (AMP) …', 'Chargement de l\'horaire du jour (AMP)…')}</p></div>`;
    }
    corpo += `<h3>${L('Paragens', 'Stops', 'Haltestellen', 'Arrêts')} (${s.paragens.length})</h3><ol class="percurso">${s.paragens.map((p) => {
      const g = ix.grupoPorStop.get(p.stopId);
      return `<li>${g ? `<a href="/paragens/${op.slug}/${g.slug}">${html(p.nome)}</a>` : html(p.nome)}</li>`;
    }).join('')}</ol>`;
  }
  const visiveis = linhasVisiveis(op);
  const i = visiveis.indexOf(l);
  const vizinhas = [...visiveis.slice(Math.max(0, i - 4), Math.max(0, i)), ...visiveis.slice(i + 1, i + 5)];
  if (vizinhas.length) {
    corpo += `<h2>${L(`Outras linhas ${html(op.nome)}`, `Other ${html(op.nome)} lines`, `Weitere Linien ${html(op.nome)}`, `Autres lignes ${html(op.nome)}`)}</h2><ul class="lista">${vizinhas.map((v) => `<li><a href="/linhas/${op.slug}/${v.slug}">${chip(v)}<span class="t">${html(nomeLinha(v))}${v.nome ? `<small>${html(v.nome)}</small>` : ''}</span></a></li>`).join('')}</ul><p><a href="/linhas/${op.slug}">${L(`Ver todas as linhas ${html(op.nome)} ›`, `See all ${html(op.nome)} lines ›`, `Alle Linien ${html(op.nome)} ansehen ›`, `Voir toutes les lignes ${html(op.nome)} ›`)}</a></p>`;
  }
  corpo += `<p class="nota">${L(
    `Percurso e paragens publicados pela AMP – Área Metropolitana do Porto (atualizados a ${html(dataBase())}). Os horários podem mudar em feriados, greves ou obras; confirma na <a href="/">app PAROU</a> ou junto da UNIR.`,
    `Route and stops published by AMP – Área Metropolitana do Porto (updated ${html(dataBase())}). Timetables can change on holidays, strikes or roadworks; check the <a href="/">PAROU app</a> or UNIR.`,
    `Strecke und Haltestellen von der AMP – Área Metropolitana do Porto veröffentlicht (Stand: ${html(dataBase())}). Fahrpläne können sich an Feiertagen, bei Streiks oder Bauarbeiten ändern; prüfe die <a href="/">PAROU-App</a> oder UNIR.`,
    `Trajet et arrêts publiés par l'AMP – Área Metropolitana do Porto (mis à jour le ${html(dataBase())}). Les horaires peuvent changer les jours fériés, en cas de grève ou de travaux ; vérifiez dans l'<a href="/">application PAROU</a> ou auprès d'UNIR.`)}</p>`;
  const dadosTitulo: DadosTituloLinha = { codigo: l.codigo, percurso, operador: op.nome, modo, nParagens, tempoReal: false };
  return pagina({
    titulo: lang() === 'pt' ? tituloLinha(dadosTitulo) : cortar(L(`${nome} ${op.nome}: horários e paragens${percurso ? ` (${percurso})` : ''}`, `${nome} ${op.nome}: timetable and stops${percurso ? ` (${percurso})` : ''}`, `${nome} ${op.nome}: Fahrplan und Haltestellen${percurso ? ` (${percurso})` : ''}`, `${nome} ${op.nome} : horaires et arrêts${percurso ? ` (${percurso})` : ''}`), 64) + ' | PAROU',
    descricao: L(
      cabe(`${descricaoLinha(dadosTitulo).replace(/\.$/, '')} e horário de hoje.`, descricaoLinha(dadosTitulo)),
      `${nome} ${op.nome}${percurso ? ` (${percurso})` : ''}: all ${nParagens} stops on the route in each direction and today's timetable. Departures minute by minute on PAROU.`,
      `${nome} ${op.nome}${percurso ? ` (${percurso})` : ''}: alle ${nParagens} Haltestellen der Strecke in jeder Richtung und der Fahrplan von heute. Abfahrten minutengenau bei PAROU.`,
      `${nome} ${op.nome}${percurso ? ` (${percurso})` : ''} : les ${nParagens} arrêts du trajet dans chaque sens et l'horaire du jour. Départs à la minute près sur PAROU.`),
    caminho: `/linhas/${op.slug}/${l.slug}`,
    outrasLinguas: linhaParaVisitantes(op, l),
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Linhas', 'Lines', 'Linien', 'Lignes'), url: '/linhas' }, { nome: op.nome, url: `/linhas/${op.slug}` }, { nome, url: `/linhas/${op.slug}/${l.slug}` }],
    script: scriptUnir({}),
  });
}

interface LinhaParagem { linha: Linha; destinos: string[]; primeira: number | null; ultima: number | null }
interface Proxima { linha?: Linha; codigo: string; destino: string; hora: string; minutos: number; tempoReal: boolean }

async function dadosParagem(g: GrupoParagem): Promise<{ linhas: LinhaParagem[]; proximas: Proxima[]; concelho: string; semResposta?: boolean }> {
  const ix = obterIndice()!;
  const agoraSecs = (() => { const n = DateTime.now().setZone(zonaDoId(g.feedId)); return n.hour * 3600 + n.minute * 60 + n.second; })();
  if (g.feedId === CM) {
    const info = await paragensCM();
    const ids = g.stopIds.slice(0, 4).map((x) => x.replace(/^cm:/, ''));
    const codLinhas = new Set<string>();
    let concelho = '';
    for (const id of ids) { const p = info.get(id); p?.linhas.forEach((x) => codLinhas.add(x)); if (!concelho && p?.concelho) concelho = p.concelho; }
    const estados = await Promise.all(ids.map((id) => passagensHojeCMComEstado(id)));
    const pass = estados.flatMap((e) => e.v);
    const semResposta = estados.length > 0 && estados.every((e) => !e.ok);
    const porLinha = new Map<string, { destinos: Map<string, number>; horas: number[] }>();
    for (const x of pass) {
      codLinhas.add(x.linha);
      const e = porLinha.get(x.linha) || { destinos: new Map<string, number>(), horas: [] as number[] };
      if (x.destino) e.destinos.set(nomeBonito(x.destino), (e.destinos.get(nomeBonito(x.destino)) || 0) + 1);
      e.horas.push(x.programada);
      porLinha.set(x.linha, e);
    }
    const linhas: LinhaParagem[] = [];
    for (const cod of codLinhas) {
      const l = ix.linhaPorRoute.get(`cm:${cod}`);
      if (!l) continue;
      const e = porLinha.get(cod);
      const horas = (e?.horas || []).sort((a, b) => a - b);
      linhas.push({ linha: l, destinos: e ? Array.from(e.destinos.entries()).sort((a, b) => b[1] - a[1]).map(([d]) => d).slice(0, 3) : [], primeira: horas[0] ?? null, ultima: horas.length ? horas[horas.length - 1] : null });
    }
    const proximas: Proxima[] = pass
      .map((x) => ({ x, t: segundosDeHoje(x.prevista ?? x.programada, x.unix, agoraSecs) }))
      .filter(({ t }) => t >= agoraSecs - 30)
      .sort((a, b) => a.t - b.t)
      .slice(0, 10)
      .map(({ x, t }) => ({ linha: ix.linhaPorRoute.get(`cm:${x.linha}`), codigo: x.linha, destino: nomeBonito(x.destino), hora: hora(t), minutos: Math.max(0, Math.round((t - agoraSecs) / 60)), tempoReal: x.prevista != null }));
    return { linhas, proximas, concelho, semResposta };
  }
  if (g.feedId === UNIR) {
    const db = getDatabase();
    const ids = g.stopIds.slice(0, 8);
    let rows: Array<{ route_id: string; direction_id: number }> = [];
    let concelho = '';
    try {
      rows = db.prepare(`SELECT DISTINCT route_id, direction_id FROM stop_routes WHERE stop_id IN (${ids.map(() => '?').join(',')})`).all(...ids) as any[];
      concelho = String((db.prepare(`SELECT zone_id FROM stops WHERE stop_id = ?`).get(ids[0]) as any)?.zone_id || '');
    } catch {}
    const dest = destinosUnir();
    const porLinha = new Map<string, Set<string>>();
    for (const r of rows) {
      const d = dest.get(`${r.route_id}|${r.direction_id}`);
      const set = porLinha.get(r.route_id) || new Set<string>();
      if (d && semAcentosSimples(d) !== semAcentosSimples(g.nome)) set.add(d);
      porLinha.set(r.route_id, set);
    }
    const linhas: LinhaParagem[] = Array.from(porLinha.entries())
      .map(([rid, ds]) => ({ linha: ix.linhaPorRoute.get(rid)!, destinos: Array.from(ds).slice(0, 3), primeira: null, ultima: null }))
      .filter((x) => x.linha);
    return { linhas, proximas: [], concelho };
  }
  const linhas: LinhaParagem[] = linhasDaParagem(g.stopIds)
    .map((x) => ({ linha: ix.linhaPorRoute.get(x.routeId)!, destinos: x.destinos, primeira: x.primeira, ultima: x.ultima }))
    .filter((x) => x.linha);
  const listas = await Promise.all(g.stopIds.slice(0, 6).map((id) => LinesEngine.getStopDepartures(id, 8).catch(() => ({ departures: [] as any[] }))));
  const proximas: Proxima[] = listas.flatMap((x: any) => x.departures || [])
    .filter((d: any) => Number.isFinite(d.countdown_minutes) && d.countdown_minutes >= 0)
    .sort((a: any, b: any) => a.countdown_minutes - b.countdown_minutes)
    .slice(0, 10)
    .map((d: any) => ({ linha: ix.linhaPorRoute.get(d.line_id), codigo: String(d.line_code || ''), destino: String(d.destination || ''), hora: String(d.actual_time || d.scheduled_time || ''), minutos: d.countdown_minutes, tempoReal: d.state === 'Tempo Real' }));
  return { linhas, proximas, concelho: '' };
}

function quandoChega(minutos: number): string {
  if (minutos <= 0) return L('a chegar', 'arriving', 'kommt jetzt', 'arrive');
  if (minutos < 60) return L(`daqui a ${minutos} min`, `in ${minutos} min`, `in ${minutos} Min.`, `dans ${minutos} min`);
  const h = Math.floor(minutos / 60);
  const m = String(minutos % 60).padStart(2, '0');
  return L(`daqui a ${h} h ${m}`, `in ${h} h ${m} min`, `in ${h} Std. ${m} Min.`, `dans ${h} h ${m} min`);
}

// Abre a app centrada na paragem, com as partidas dela (PertoView lê local, nome e paragem)
function urlAppParagem(g: GrupoParagem): string {
  return `/?local=${g.lat.toFixed(5)},${g.lon.toFixed(5)}&nome=${encodeURIComponent(g.nome)}&paragem=${encodeURIComponent(g.id)}`;
}

async function paginaParagem(op: Operador, g: GrupoParagem): Promise<string> {
  const ix = obterIndice()!;
  const dados = await dadosParagem(g);
  // CP: os percursos da mesma linha (sentidos, percursos curtos) aparecem uma vez, com a página da linha
  const porPrincipal = new Map<Linha, LinhaParagem>();
  for (const x of dados.linhas) {
    const pr = linhaPrincipal(op, x.linha);
    const atual = porPrincipal.get(pr);
    if (!atual) { porPrincipal.set(pr, { ...x, linha: pr, destinos: x.destinos.slice() }); continue; }
    for (const d of x.destinos) if (!atual.destinos.includes(d) && atual.destinos.length < 4) atual.destinos.push(d);
    if (x.primeira != null && (atual.primeira == null || x.primeira < atual.primeira)) atual.primeira = x.primeira;
    if (x.ultima != null && (atual.ultima == null || x.ultima > atual.ultima)) atual.ultima = x.ultima;
  }
  const linhas = Array.from(porPrincipal.values()).sort((a, b) => a.linha.codigo.localeCompare(b.linha.codigo, 'pt', { numeric: true }));
  const modo = op.modo !== 'Autocarro' ? op.modo : linhas[0]?.linha ? modoDoTipo(linhas[0].linha.tipo) : op.modo;
  const plural = pluralModo(modo);
  const tp = tipoParagem(modo);
  const proximas = dados.proximas;
  const agora = DateTime.now().setZone(zonaDoId(g.feedId));
  const codigos = Array.from(new Set(linhas.map((x) => x.linha.codigo))).slice(0, 8);
  // concelho do operador (CM, UNIR) ou, sem ele, a cidade onde a paragem fica (títulos «Trindade, Porto: …»)
  const cidadePerto = CIDADES.filter((c) => naCidade(c, g.lat, g.lon))
    .sort((a, b) => ((a.lat - g.lat) ** 2 + (a.lon - g.lon) ** 2) - ((b.lat - g.lat) ** 2 + (b.lon - g.lon) ** 2))[0]?.nome || '';
  const concelho = dados.concelho || (cidadePerto && !g.nome.toLowerCase().includes(cidadePerto.toLowerCase()) ? cidadePerto : '');
  const local = concelho ? `, ${concelho}` : '';
  const destinos = Array.from(new Set(linhas.flatMap((x) => x.destinos))).slice(0, 4);
  const nomeH1 = lang() === 'en' ? `${html(g.nome)} ${html(tp.palavra)}` : `${tp.palavra} ${html(g.nome)}`;
  let corpo = `<h1>${nomeH1}${concelho ? ` <span style="font-weight:500;color:#6B6B6B">· ${html(concelho)}</span>` : ''}</h1>
<h2>${L('Próximas partidas', 'Next departures', 'Nächste Abfahrten', 'Prochains départs')}</h2>`;
  if (g.feedId === UNIR) {
    corpo += `<div data-unir="proximas" data-app="${html(urlAppParagem(g))}" data-cods="${html(g.stopIds.map((x) => x.replace(/^unir:/, '')).join(','))}"><p class="nota">${L('A carregar as próximas partidas (horário da AMP)…', 'Loading the next departures (AMP timetable)…', 'Nächste Abfahrten werden geladen (AMP-Fahrplan) …', 'Chargement des prochains départs (horaire de l\'AMP)…')}</p></div>`;
  } else if (proximas.length) {
    const algumTempoReal = proximas.some((d) => d.tempoReal);
    corpo += `<ul class="lista partidas">${proximas.map((d) => {
      const c = d.linha ? chip(d.linha) : `<span class="chip">${html(d.codigo)}</span>`;
      return `<li><a class="linha" href="${html(urlAppParagem(g))}">${c}<span class="t">${html(nomeBonito(d.destino))}${d.tempoReal ? `<small class="vivo">${L('tempo real', 'real time', 'Echtzeit', 'temps réel')}</small>` : ''}</span><span class="hora">${html(d.hora)}<small>${quandoChega(d.minutos)}</small></span></a></li>`;
    }).join('')}</ul><p class="nota">${L(
      `Calculado às ${agora.toFormat('HH:mm')} com o horário oficial${algumTempoReal ? ' e o tempo real do operador' : ''}. Para acompanhar ao minuto, abre a <a href="/">app PAROU</a>.`,
      `Calculated at ${agora.toFormat('HH:mm')} from the official timetable${algumTempoReal ? " and the operator's real-time data" : ''}. To follow it minute by minute, open the <a href="/">PAROU app</a>.`,
      `Berechnet um ${agora.toFormat('HH:mm')} Uhr aus dem offiziellen Fahrplan${algumTempoReal ? ' und den Echtzeitdaten des Verkehrsunternehmens' : ''}. Um es minutengenau zu verfolgen, öffne die <a href="/">PAROU-App</a>.`,
      `Calculé à ${agora.toFormat('HH:mm')} d'après l'horaire officiel${algumTempoReal ? ' et le temps réel de l\'opérateur' : ''}. Pour suivre en temps réel à la minute, ouvrez l'<a href="/">application PAROU</a>.`)}</p>`;
  } else if (dados.semResposta) {
    corpo += `<p class="nota">${L(
      `A ${html(op.nome)} não respondeu a tempo com as próximas partidas (às ${agora.toFormat('HH:mm')}). Toca em «Ver em tempo real» para as veres ao minuto.`,
      `${html(op.nome)} did not answer in time with the next departures (at ${agora.toFormat('HH:mm')}). Tap “See in real time” to follow them minute by minute.`,
      `${html(op.nome)} hat die nächsten Abfahrten nicht rechtzeitig geliefert (um ${agora.toFormat('HH:mm')} Uhr). Tippe auf „In Echtzeit ansehen“, um sie minutengenau zu sehen.`,
      `${html(op.nome)} n'a pas répondu à temps avec les prochains départs (à ${agora.toFormat('HH:mm')}). Touchez « Voir en temps réel » pour les suivre à la minute.`)}</p>`;
  } else {
    corpo += `<p class="nota">${L(
      `Sem partidas previstas nas próximas horas (às ${agora.toFormat('HH:mm')}). Vê abaixo a primeira partida de cada linha.`,
      `No departures expected in the next few hours (at ${agora.toFormat('HH:mm')}). See the first departure of each line below.`,
      `Keine Abfahrten in den nächsten Stunden erwartet (um ${agora.toFormat('HH:mm')} Uhr). Unten siehst du die erste Abfahrt jeder Linie.`,
      `Aucun départ prévu dans les prochaines heures (à ${agora.toFormat('HH:mm')}). Voyez ci-dessous le premier départ de chaque ligne.`)}</p>`;
  }
  // Quem chega do ChatGPT ou do Google quer saber quando passa o próximo: as partidas vêm primeiro, o texto a seguir
  corpo += `<p class="acao-fixa"><a class="btn laranja" href="${html(urlAppParagem(g))}">${L('Ver em tempo real', 'See in real time', 'In Echtzeit ansehen', 'Voir en temps réel')}</a></p>
<p>${botaoGuardar({ id: `stop-${g.id}`, type: tp.paragem ? 'paragem' : 'estacao', category: 'paragens', title: g.nome, subtitle: `${op.nome} • ${concelho || 'Portugal'}`, operatorId: op.feedId, operatorName: op.nome, transportMode: modo, latitude: g.lat, longitude: g.lon, locality: concelho || 'Portugal' }, g.id, 'parou_favorite_stops_v1')}</p>${notaGuardada()}
${respostaParagem({ nome: g.nome, local, op, palavra: tp.palavra, linhas: linhas.map((x) => ({ codigo: x.linha.codigo, primeira: x.primeira, ultima: x.ultima })), destinos })}`;
  if (linhas.length) {
    corpo += `<h2>${tp.paragem ? L('Linhas que passam nesta paragem', 'Lines serving this stop', 'Linien an dieser Haltestelle', 'Lignes desservant cet arrêt') : L('Linhas que passam aqui', `Lines serving this ${tp.palavra.toLowerCase()}`, 'Linien, die hier halten', 'Lignes qui passent ici')}</h2><ul class="lista">${linhas.map((x) => {
      const l = x.linha;
      return `<li><a href="${urlLinha(op, l)}">${chip(l)}<span class="t">${html(nomeLinha(l))}<small>${x.destinos.length ? `${L('para', 'to', 'nach', 'vers')} ${html(x.destinos.join(' · '))}` : html(l.nome)}</small></span><span class="dir">${x.primeira != null ? `${hora(x.primeira)}–${hora(x.ultima!)}` : (g.feedId === CM || g.feedId === UNIR ? '' : L('hoje sem serviço', 'no service today', 'heute kein Betrieb', 'pas de service aujourd\'hui'))}</span></a></li>`;
    }).join('')}</ul>${g.feedId === UNIR ? '' : `<p class="nota">${L('Horas: primeira e última passagem de hoje.', 'Times: first and last departure today.', 'Uhrzeiten: erste und letzte Abfahrt von heute.', 'Heures : premier et dernier passage d\'aujourd\'hui.')}</p>`}`;
  }
  const perto = paragensPerto(g.lat, g.lon, 450, 14).filter((p) => p.g !== g);
  if (perto.length) {
    corpo += `<h2>${L('Paragens perto', 'Stops nearby', 'Haltestellen in der Nähe', 'Arrêts à proximité')}</h2><ul class="lista">${perto.map(({ g: p, d }) => {
      const o2 = ix.operadores.find((o) => o.feedId === p.feedId);
      if (!o2) return '';
      return `<li><a href="/paragens/${o2.slug}/${p.slug}"><span class="t">${html(p.nome)}<small>${html(o2.nome)}</small></span><span class="dir">${Math.round(d / 10) * 10} ${L('metros', 'metres', 'Meter', 'mètres')}</span></a></li>`;
    }).join('')}</ul>`;
  }
  corpo += g.feedId === UNIR
    ? `<p class="nota">${L(
        `Paragens e linhas publicadas pela AMP – Área Metropolitana do Porto (atualizadas a ${html(dataBase())}); horários pedidos à AMP no momento.`,
        `Stops and lines published by AMP – Área Metropolitana do Porto (updated ${html(dataBase())}); timetables requested from AMP on the spot.`,
        `Haltestellen und Linien von der AMP – Área Metropolitana do Porto veröffentlicht (Stand: ${html(dataBase())}); Fahrpläne werden live bei der AMP abgefragt.`,
        `Arrêts et lignes publiés par l'AMP – Área Metropolitana do Porto (mis à jour le ${html(dataBase())}) ; horaires demandés à l'AMP en direct.`)}</p>`
    : `<p class="nota">${L(`Horários oficiais da ${html(op.nome)} (atualizados a ${html(dataBase())}).`, `Official timetables from ${html(op.nome)} (updated ${html(dataBase())}).`, `Offizielle Fahrpläne von ${html(op.nome)} (Stand: ${html(dataBase())}).`, `Horaires officiels de ${html(op.nome)} (mis à jour le ${html(dataBase())}).`)}</p>${notaFonte(op.feedId)}`;
  // «Trindade, Porto: horários e próximos autocarros · STCP | PAROU»: o que as pessoas procuram (horários), sem cortes
  const baseTitulo = L(`${g.nome}${local}: horários e próximos ${plural}`, `${g.nome}${local}: timetable and next ${plural}`, `${g.nome}${local}: Fahrplan und nächste ${plural}`, `${g.nome}${local} : horaires et prochains ${plural}`);
  const comOperador = `${baseTitulo} · ${op.nome}`;
  // do mais completo ao mais curto, sem cortar a meio: o primeiro que caiba
  const curtos = [
    comOperador, baseTitulo,
    L(`${g.nome}${local}: horários de ${plural}`, `${g.nome}${local}: ${plural} timetable`, `${g.nome}${local}: Fahrplan`, `${g.nome}${local} : horaires`),
    L(`${g.nome}${local}: horários`, `${g.nome}${local}: timetable`, `${g.nome}${local}: Fahrplan`, `${g.nome}${local} : horaires`),
    L(`${g.nome}: horários`, `${g.nome}: timetable`, `${g.nome}: Fahrplan`, `${g.nome} : horaires`),
  ];
  const titulo = (curtos.find((x) => x.length <= 62) || cortar(curtos[curtos.length - 1], 62)) + ' | PAROU';
  return pagina({
    titulo,
    descricao: L(
      `Próximas partidas na ${tp.palavra.toLowerCase()} ${g.nome}${local} da ${op.nome}${codigos.length ? `: linhas ${codigos.join(', ')}` : ''}${destinos.length ? ` para ${destinos.join(', ')}` : ''}. Primeira e última partida de hoje e tempo real na PAROU.`,
      `Next departures at ${g.nome}${local} ${tp.palavra.toLowerCase()} (${op.nome})${codigos.length ? `: lines ${codigos.join(', ')}` : ''}${destinos.length ? ` to ${destinos.join(', ')}` : ''}. First and last departure today and real time on PAROU.`,
      `Nächste Abfahrten – ${tp.palavra} ${g.nome}${local} (${op.nome})${codigos.length ? `: Linien ${codigos.join(', ')}` : ''}${destinos.length ? ` nach ${destinos.join(', ')}` : ''}. Erste und letzte Abfahrt von heute und Echtzeit bei PAROU.`,
      `Prochains départs – ${tp.palavra.toLowerCase()} ${g.nome}${local} (${op.nome})${codigos.length ? ` : lignes ${codigos.join(', ')}` : ''}${destinos.length ? ` vers ${destinos.join(', ')}` : ''}. Premier et dernier départ d'aujourd'hui et temps réel sur PAROU.`),
    caminho: `/paragens/${op.slug}/${g.slug}`,
    // Sem nenhuma linha (paragem desativada ou sem horário publicado): a página fica para quem lá chega, mas não se indexa (o Google tratava-as como «soft 404»)
    // e só as paragens com visitas reais nos últimos 30 dias (paragensVisitadas.ts); as outras ficam abertas, com noindex
    indexar: (linhas.length > 0 || dados.semResposta === true) && paragemIndexavel(op, g),
    outrasLinguas: false, // dezenas de milhares de paragens: noutras línguas existem para quem lá chega, mas não se indexam
    corpo,
    script: g.feedId === UNIR ? scriptUnir(Object.fromEntries(linhas.map((x) => [x.linha.codigo, `/linhas/${op.slug}/${x.linha.slug}`]))) : undefined,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Linhas', 'Lines', 'Linien', 'Lignes'), url: '/linhas' }, { nome: op.nome, url: `/linhas/${op.slug}` }, { nome: g.nome, url: `/paragens/${op.slug}/${g.slug}` }],
    jsonld: [{
      '@context': 'https://schema.org',
      '@type': tp.schema,
      name: g.nome,
      url: `${SITE}/paragens/${op.slug}/${g.slug}`,
      geo: { '@type': 'GeoCoordinates', latitude: Number(g.lat.toFixed(6)), longitude: Number(g.lon.toFixed(6)) },
      address: { '@type': 'PostalAddress', ...(concelho ? { addressLocality: concelho } : {}), addressCountry: 'PT' },
      publicAccess: true,
    }],
  });
}

const POR_PAGINA = 300;
function paginaListaParagens(op: Operador, n: number): string {
  const total = Math.max(1, Math.ceil(op.paragens.length / POR_PAGINA));
  const p = Math.min(Math.max(1, n), total);
  const fatia = op.paragens.slice((p - 1) * POR_PAGINA, p * POR_PAGINA);
  const nav = total > 1 ? `<nav class="paginas" aria-label="${L('Páginas', 'Pages', 'Seiten', 'Pages')}">${Array.from({ length: total }, (_, i) => i + 1).map((i) => (i === p ? `<span>${i}</span>` : `<a href="/paragens/${op.slug}${i === 1 ? '' : `?p=${i}`}">${i}</a>`)).join('')}</nav>` : '';
  const corpo = `<h1>${L(`Paragens ${html(op.nome)}`, `${html(op.nome)} stops`, `Haltestellen ${html(op.nome)}`, `Arrêts ${html(op.nome)}`)}</h1>
<p class="sub">${L(
    `${num(op.paragens.length)} paragens ${html(op.nome)} por ordem alfabética. Em cada uma vês as próximas partidas e as linhas que lá passam.`,
    `${num(op.paragens.length)} ${html(op.nome)} stops in alphabetical order. For each one you see the next departures and the lines that call there.`,
    `${num(op.paragens.length)} Haltestellen von ${html(op.nome)} in alphabetischer Reihenfolge. Bei jeder siehst du die nächsten Abfahrten und die Linien, die dort halten.`,
    `${num(op.paragens.length)} arrêts ${html(op.nome)} par ordre alphabétique. Pour chacun, vous voyez les prochains départs et les lignes qui y passent.`)}</p>
<form class="pesquisa" action="/pesquisa" method="get" role="search"><input name="q" type="search" placeholder="${L('Nome da paragem', 'Stop name', 'Name der Haltestelle', 'Nom de l\'arrêt')}" aria-label="${L('Pesquisar paragem', 'Search for a stop', 'Haltestelle suchen', 'Rechercher un arrêt')}" required minlength="2"><button class="btn" type="submit">${L('Pesquisar', 'Search', 'Suchen', 'Rechercher')}</button></form>
${nav}<ul class="lista">${fatia.map((g) => `<li><a href="/paragens/${op.slug}/${g.slug}"><span class="t">${html(g.nome)}</span></a></li>`).join('')}</ul>${nav}`;
  return pagina({
    titulo: L(`Paragens ${op.nome}${p > 1 ? ` (página ${p})` : ''}: horários e próximas partidas | PAROU`, `${op.nome} stops${p > 1 ? ` (page ${p})` : ''}: timetables and next departures | PAROU`, `Haltestellen ${op.nome}${p > 1 ? ` (Seite ${p})` : ''}: Fahrpläne und nächste Abfahrten | PAROU`, `Arrêts ${op.nome}${p > 1 ? ` (page ${p})` : ''} : horaires et prochains départs | PAROU`),
    descricao: L(
      `Lista de todas as paragens ${op.nome}${p > 1 ? `, página ${p}` : ''}: próximas partidas, linhas e horários de cada paragem na PAROU.`,
      `List of all ${op.nome} stops${p > 1 ? `, page ${p}` : ''}: next departures, lines and timetables for each stop on PAROU.`,
      `Liste aller Haltestellen von ${op.nome}${p > 1 ? `, Seite ${p}` : ''}: nächste Abfahrten, Linien und Fahrpläne jeder Haltestelle bei PAROU.`,
      `Liste de tous les arrêts ${op.nome}${p > 1 ? `, page ${p}` : ''} : prochains départs, lignes et horaires de chaque arrêt sur PAROU.`),
    caminho: `/paragens/${op.slug}${p > 1 ? `?p=${p}` : ''}`,
    outrasLinguas: false,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Linhas', 'Lines', 'Linien', 'Lignes'), url: '/linhas' }, { nome: op.nome, url: `/linhas/${op.slug}` }, { nome: L('Paragens', 'Stops', 'Haltestellen', 'Arrêts'), url: `/paragens/${op.slug}` }],
  });
}

/**
 * Data e hora de um aviso, sempre por extenso ("segunda, 24 de novembro às 07:00"; sem hora quando é o dia inteiro).
 * Nunca "hoje" ou "amanhã" no HTML: as páginas ficam em cache e no Google, e "começa amanhã" deixava de ser verdade.
 * As palavras relativas são calculadas no browser, na hora de mostrar (quandoHtml + SCRIPT_QUANDO).
 */
function quando(iso: string | null): string {
  if (!iso) return '';
  const d = DateTime.fromISO(iso, { zone: ZONA }).setLocale(LOCALE());
  if (!d.isValid) return '';
  const diaInteiro = d.toFormat('HH:mm') === '00:00' || d.toFormat('HH:mm') === '23:59';
  return d.toFormat(diaInteiro
    ? L("cccc, d 'de' LLLL", 'cccc, d LLLL', 'cccc, d. LLLL', 'cccc d LLLL')
    : L("cccc, d 'de' LLLL 'às' HH:mm", "cccc, d LLLL 'at' HH:mm", "cccc, d. LLLL 'um' HH:mm 'Uhr'", "cccc d LLLL 'à' HH:mm"));
}
/** Como quando(), num <time> que o browser troca por "hoje", "amanhã" ou "ontem" quando for o caso */
function quandoHtml(iso: string | null): string {
  const t = quando(iso);
  if (!t || !iso) return '';
  const d = DateTime.fromISO(iso, { zone: ZONA });
  const hm = d.toFormat('HH:mm');
  return `<time datetime="${html(d.toUTC().toISO() || iso)}" data-quando="${hm === '00:00' || hm === '23:59' ? '' : hm}">${html(t)}</time>`;
}
/** Dias curtos de uma greve para a grelha ("23/11 a 27/11", "até 27/11") */
function diasCurtos(g: GreveResumo): string {
  const f = (iso: string | null) => (iso ? DateTime.fromISO(iso, { zone: ZONA }) : null);
  const a = f(g.inicio), b = f(g.fim);
  const dm = (d: DateTime) => d.toFormat('dd/LL');
  if (g.aDecorrer && b?.isValid) return `${L('até', 'until', 'bis', 'jusqu\'au')} ${dm(b)}`;
  if (a?.isValid && b?.isValid && dm(a) !== dm(b)) return `${dm(a)} ${L('a', 'to', 'bis', 'au')} ${dm(b)}`;
  return a?.isValid ? dm(a) : '';
}

/** Os períodos de greve de um operador (até três), p. ex. «22/12 a 23/12 e 31/12 a 01/01» */
function diasDasGreves(gs: GreveResumo[]): string {
  const vistos: string[] = [];
  // duas a decorrer ao mesmo tempo (a greve e o horário reduzido por causa dela): conta a que acaba mais tarde, nunca «até 09/01 e até 08/01»
  const fimDe = (g: GreveResumo) => Date.parse(String(g.fim || '')) || 0;
  const ultima = gs.filter((g) => g.aDecorrer && fimDe(g)).sort((a, b) => fimDe(b) - fimDe(a))[0];
  for (const g of gs) { if (ultima && g !== ultima && g.aDecorrer && fimDe(g)) continue; const d = diasCurtos(g); if (d && !vistos.includes(d)) vistos.push(d); if (vistos.length >= 3) break; }
  return vistos.length <= 1 ? (vistos[0] || '') : `${vistos.slice(0, -1).join(', ')} ${L('e', 'and', 'und', 'et')} ${vistos[vistos.length - 1]}`;
}

/**
 * Título de /greves com o que as pessoas procuram nesse dia («greve cp hoje», «greve metro 31 dezembro»):
 * quem está em greve agora e as próximas datas; sem nada, o título geral
 */
/** O título do operador entre aspas; quando é só «Greve» não acrescenta nada à frase e sai */
function entreAspas(titulo: string, abre: string, fecha: string): string {
  const t = tituloDeAviso(titulo);
  return !t || /^greves?\.?$/i.test(t) ? '' : ` (${abre}${t}${fecha})`;
}
function tituloGreves(estados: Array<{ nome: string; estado: string; dias: string }>): string {
  const geral = L('Greves de transportes hoje: metro, CP, Carris e STCP | PAROU', 'Strikes in Portugal today: metro, CP trains, Carris, STCP | PAROU', 'Streiks im Nahverkehr heute: U-Bahn, CP, Carris und STCP | PAROU', 'Grèves dans les transports aujourd\'hui : métro, CP, Carris et STCP | PAROU');
  const ativas = estados.filter((e) => e.estado === 'ativa');
  const anunciadas = estados.filter((e) => e.estado === 'anunciada' && e.dias);
  if (!ativas.length && !anunciadas.length) return geral;
  const curto = (e: { nome: string; dias: string }) => `${e.nome.replace(/\s*\(.*\)/, '')} ${e.dias.split(/,| e | and | und | et /)[0].trim()}`;
  const partes: string[] = [];
  if (ativas.length) partes.push(L(`Greve hoje: ${ativas.map((e) => e.nome).join(', ')}`, `Strike in Portugal today: ${ativas.map((e) => e.nome).join(', ')}`, `Streik in Portugal heute: ${ativas.map((e) => e.nome).join(', ')}`, `Grève au Portugal aujourd'hui : ${ativas.map((e) => e.nome).join(', ')}`));
  // do mais completo ao mais curto (sem «…» a meio): 2 próximas, 1 próxima, só quem está em greve
  const proximas = (n: number) => anunciadas.length ? [L('Próximas: ', 'Next: ', 'Nächste: ', 'Prochaines : ') + anunciadas.slice(0, n).map(curto).join(', ')] : [];
  const opcoes = [[...partes, ...proximas(2)], [...partes, ...proximas(1)], partes.length ? partes : proximas(1)].map((x) => x.join(' · '));
  const t = opcoes.find((x) => x && x.length <= 62) || cortar(opcoes[opcoes.length - 1] || '', 62);
  return t ? `${t} | PAROU` : geral;
}

async function paginaGreves(): Promise<string> {
  const { greves, completo } = await grevesPartilhadas();
  const agora = DateTime.now().setZone(ZONA).setLocale(LOCALE());
  const oficiais = greves.filter((g) => g.origem === 'operador' && g.tipo !== 'constrangimento');
  const noticias = greves.filter((g) => g.origem === 'noticia' && g.tipo !== 'constrangimento');
  const constrangimentos = greves.filter((g) => g.tipo === 'constrangimento');
  const grelhaOperadores = `<h2>${L('Greve por operador', 'Strikes by operator', 'Streiks nach Verkehrsunternehmen', 'Grèves par opérateur')}</h2><div class="grelha ops">${OPERADORES_GREVE.map((x) => {
    const r = grevesDoOperador(greves, x.chave, completo);
    const dias = diasDasGreves([...r.ativas, ...r.futuras]);
    return `<a href="/greves/${x.slug}"><b>${html(x.nome).replace('/', '/<wbr>')}</b><small>${LT(PILULA_GREVE[r.estado])}${dias ? ` · ${html(dias)}` : ''}</small></a>`;
  }).join('')}</div>`;
  // Resposta numa frase («há greve hoje?»), a partir do estado de cada operador (o mesmo da grelha abaixo)
  const estados = OPERADORES_GREVE.map((x) => {
    const r = grevesDoOperador(greves, x.chave, completo);
    return { nome: x.nome, estado: r.estado, dias: diasDasGreves([...r.ativas, ...r.futuras]) };
  });
  const resposta = respostaGreves(estados, lang() as 'pt' | 'en' | 'de' | 'fr', agora.toFormat('HH:mm'), completo);
  let corpo = `<h1>${L('Greves nos transportes hoje e próximas greves', 'Transport strikes today and upcoming strikes', 'Streiks im Nahverkehr heute und kommende Streiks', 'Grèves dans les transports aujourd\'hui et prochaines grèves')}</h1>
${resposta ? `<p class="sub resposta"><b>${html(resposta)}</b></p>` : ''}
<p class="sub">${L(
    `Greves anunciadas na CP, Metro de Lisboa, Metro do Porto, Carris, Carris Metropolitana, STCP, Fertagus, Transtejo/Soflusa e outros transportes em Portugal. Atualizado ${html(agora.toFormat("d 'de' LLLL 'às' HH:mm"))}.`,
    `Strikes announced at CP, Metro de Lisboa, Metro do Porto, Carris, Carris Metropolitana, STCP, Fertagus, Transtejo/Soflusa and other transport in Portugal. Updated ${html(agora.toFormat("d LLLL 'at' HH:mm"))}.`,
    `Angekündigte Streiks bei CP, Metro de Lisboa, Metro do Porto, Carris, Carris Metropolitana, STCP, Fertagus, Transtejo/Soflusa und anderen Verkehrsmitteln in Portugal. Stand: ${html(agora.toFormat("d. LLLL 'um' HH:mm"))} Uhr.`,
    `Grèves annoncées à la CP, au Metro de Lisboa, au Metro do Porto, à la Carris, à la Carris Metropolitana, à la STCP, chez Fertagus, Transtejo/Soflusa et dans d'autres transports au Portugal. Mis à jour le ${html(agora.toFormat("d LLLL 'à' HH:mm"))}.`)}</p>
<div class="aviso">${L(
    'Recebe as greves no telemóvel, mesmo com a app fechada: abre os <a href="/alertas"><b>Alertas da PAROU</b></a> e liga os avisos.',
    'Get strikes on your phone, even with the app closed: open <a href="/alertas"><b>PAROU Alerts</b></a> and turn notifications on.',
    'Erhalte Streikmeldungen auf dem Handy, auch bei geschlossener App: Öffne die <a href="/alertas"><b>PAROU-Warnungen</b></a> und aktiviere die Benachrichtigungen.',
    'Recevez les grèves sur votre téléphone, même application fermée : ouvrez les <a href="/alertas"><b>alertes PAROU</b></a> et activez les notifications.')}</div>`;
  if (emIngles()) corpo += `<p class="nota">${L('', 'Strike notices are published in Portuguese by the operators and the news outlets, so the details below are in Portuguese.', 'Streikmeldungen werden von den Verkehrsunternehmen und den Nachrichtenseiten auf Portugiesisch veröffentlicht, daher sind die Einzelheiten unten auf Portugiesisch.', 'Les avis de grève sont publiés en portugais par les opérateurs et les médias ; les détails ci-dessous sont donc en portugais.')}</p>`;
  corpo += grelhaOperadores;
  if (oficiais.length === 0 && noticias.length === 0 && !completo) {
    corpo += `<div class="cartao"><b>${L('Não foi possível confirmar as greves agora.', 'Strikes could not be confirmed right now.', 'Streiks konnten gerade nicht bestätigt werden.', 'Impossible de confirmer les grèves pour le moment.')}</b><p class="nota" style="margin:6px 0 0">${L(
      'A fonte dos avisos dos operadores não respondeu. Consulta o site do operador antes de sair; esta página tenta outra vez dentro de instantes.',
      'The source of the operator notices did not respond. Check the operator website before you leave; this page will try again shortly.',
      'Die Quelle der Meldungen der Verkehrsunternehmen hat nicht geantwortet. Prüfe die Website des Verkehrsunternehmens, bevor du losgehst; diese Seite versucht es in Kürze erneut.',
      'La source des avis des opérateurs n\'a pas répondu. Consultez le site de l\'opérateur avant de partir ; cette page réessaiera dans un instant.')}</p></div>`;
  } else if (oficiais.length === 0 && noticias.length === 0) {
    corpo += `<div class="cartao"><b>${L('Sem greves anunciadas neste momento.', 'No strikes announced right now.', 'Derzeit keine Streiks angekündigt.', 'Aucune grève annoncée pour le moment.')}</b><p class="nota" style="margin:6px 0 0">${L(
      'Não há greves nos transportes anunciadas pelos operadores nem nas notícias dos últimos dias. Esta página atualiza-se sozinha.',
      'There are no transport strikes announced by the operators or in the news over the last few days. This page updates itself.',
      'Weder die Verkehrsunternehmen noch die Nachrichten der letzten Tage melden Streiks im Nahverkehr. Diese Seite aktualisiert sich von selbst.',
      'Aucune grève dans les transports n\'est annoncée par les opérateurs ni dans l\'actualité des derniers jours. Cette page se met à jour toute seule.')}</p></div>`;
  }
  if (oficiais.length) {
    corpo += `<h2>${L('Anunciadas pelos operadores', 'Announced by the operators', 'Von den Verkehrsunternehmen angekündigt', 'Annoncées par les opérateurs')}</h2>${oficiais.map(cartaoGreve).join('')}`;
  }
  if (noticias.length) {
    corpo += `<h2>${L('Nas notícias', 'In the news', 'In den Nachrichten', 'Dans l\'actualité')}</h2><ul class="lista">${noticias.map(linhaNoticiaGreve).join('')}</ul>`;
  }
  corpo += seccaoConstrangimentos(constrangimentos);
  corpo += `<h2>${L('Serviços mínimos e alternativas', 'Minimum services and alternatives', 'Mindestbetrieb und Alternativen', 'Services minimaux et alternatives')}</h2><p>${L(
    'Em dia de greve, vê na <a href="/">PAROU</a> o que está realmente a circular perto de ti: onde o operador publica tempo real (como a Carris Metropolitana, a STCP e o Metro de Lisboa) vês os veículos que estão de facto a andar. Consulta também os <a href="/linhas">horários das linhas</a> para planear alternativas.',
    'On a strike day, check <a href="/">PAROU</a> to see what is really running near you: where the operator publishes real-time data (such as Carris Metropolitana, STCP and Metro de Lisboa) you see the vehicles that are actually moving. Also check the <a href="/linhas">timetables</a> to plan alternatives.',
    'Sieh am Streiktag in <a href="/">PAROU</a> nach, was in deiner Nähe wirklich fährt: Wo das Verkehrsunternehmen Echtzeitdaten veröffentlicht (wie Carris Metropolitana, STCP und Metro de Lisboa), siehst du die Fahrzeuge, die tatsächlich unterwegs sind. Schau auch in die <a href="/linhas">Fahrpläne der Linien</a>, um Alternativen zu planen.',
    'Un jour de grève, consultez <a href="/">PAROU</a> pour voir ce qui circule vraiment près de vous : là où l\'opérateur publie le temps réel (comme la Carris Metropolitana, la STCP et le Metro de Lisboa), vous voyez les véhicules réellement en circulation. Consultez aussi les <a href="/linhas">horaires des lignes</a> pour planifier des alternatives.')}</p>`;
  return pagina({
    titulo: tituloGreves(estados),
    descricao: L(
      'Há greve hoje? Greves anunciadas no metro, na CP, Carris, STCP, Fertagus e outros transportes, com datas e serviços mínimos. Sempre atualizado.',
      'Is there a public transport strike in Portugal today? Strikes announced on the Lisbon and Porto metro, CP trains, Carris, STCP and Fertagus, with dates.',
      'Gibt es heute einen Streik? Angekündigte Streiks bei U-Bahn, CP, Carris, STCP, Fertagus und mehr, mit Terminen und Mindestbetrieb.',
      'Y a-t-il une grève aujourd\u2019hui\u00a0? Grèves annoncées au métro, à la CP, Carris, STCP, Fertagus et ailleurs, avec dates et services minimaux.'),
    caminho: '/greves',
    caminhos: CAMINHO_GREVES,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Greves', 'Strikes', 'Streiks', 'Grèves'), url: '/greves' }],
  });
}

// ------------------------------------------------------------------------------------
// Greves por operador: /greves/metro-de-lisboa, /greves/carris, /greves/cp…
// Quem procura "greve metro lisboa" quer uma resposta de uma linha (há ou não há) e o que fazer a seguir.
// A resposta vem das greves anunciadas pelos operadores e das notícias (as mesmas de /greves), nunca é inventada.
// ------------------------------------------------------------------------------------
type AlternativaGreve = Textos & { slug: string }
interface OperadorGreve {
  slug: string; // o mesmo de /linhas/<slug>
  chave: string; // chave do operador nas greves (OPERADORES_PUSH no alertasEngine)
  nome: string;
  de: string; // "do Metro de Lisboa"
  quem: Textos;
  alternativas: AlternativaGreve[];
}
export const OPERADORES_GREVE: OperadorGreve[] = [
  {
    slug: 'metro-de-lisboa', chave: 'metro-lisboa', nome: 'Metro de Lisboa', de: 'do Metro de Lisboa',
    quem: { pt: 'O Metro de Lisboa tem 4 linhas (Azul, Amarela, Verde e Vermelha) e serve Lisboa, Amadora, Odivelas e Loures.', en: 'Lisbon\'s metro has 4 lines (Blue, Yellow, Green and Red) and serves Lisbon, Amadora, Odivelas and Loures.', de: 'Die U-Bahn Lissabon hat 4 Linien (Blau, Gelb, Grün und Rot) und bedient Lisboa, Amadora, Odivelas und Loures.', fr: 'Le métro de Lisbonne compte 4 lignes (bleue, jaune, verte et rouge) et dessert Lisboa, Amadora, Odivelas et Loures.' },
    alternativas: [
      { slug: 'carris', pt: 'Autocarros e elétricos dentro de Lisboa', en: 'Buses and trams inside Lisbon', de: 'Busse und Straßenbahnen innerhalb von Lissabon', fr: 'Bus et tramways dans Lisbonne' },
      { slug: 'carris-metropolitana', pt: 'Autocarros para os concelhos à volta de Lisboa, com tempo real', en: 'Buses to the municipalities around Lisbon, with real time', de: 'Busse in die Gemeinden rund um Lissabon, mit Echtzeit', fr: 'Bus vers les communes autour de Lisbonne, avec temps réel' },
      { slug: 'cp', pt: 'Comboios urbanos para Sintra, Cascais e Azambuja', en: 'Suburban trains to Sintra, Cascais and Azambuja', de: 'S-Bahn-Züge nach Sintra, Cascais und Azambuja', fr: 'Trains urbains vers Sintra, Cascais et Azambuja' },
      { slug: 'fertagus', pt: 'Comboio entre Lisboa e a margem sul', en: 'Train between Lisbon and the south bank', de: 'Zug zwischen Lissabon und dem Südufer', fr: 'Train entre Lisbonne et la rive sud' },
    ],
  },
  {
    slug: 'metro-do-porto', chave: 'metro-porto', nome: 'Metro do Porto', de: 'do Metro do Porto',
    quem: { pt: 'O Metro do Porto tem 6 linhas (A, B, C, D, E e F) e liga o Porto a Matosinhos, Maia, Gondomar, Vila Nova de Gaia, Valongo, Vila do Conde e Póvoa de Varzim.', en: 'Porto\'s metro has 6 lines (A, B, C, D, E and F) and links Porto to Matosinhos, Maia, Gondomar, Vila Nova de Gaia, Valongo, Vila do Conde and Póvoa de Varzim.', de: 'Die U-Bahn Porto hat 6 Linien (A, B, C, D, E und F) und verbindet Porto mit Matosinhos, Maia, Gondomar, Vila Nova de Gaia, Valongo, Vila do Conde und Póvoa de Varzim.', fr: 'Le métro de Porto compte 6 lignes (A, B, C, D, E et F) et relie Porto à Matosinhos, Maia, Gondomar, Vila Nova de Gaia, Valongo, Vila do Conde et Póvoa de Varzim.' },
    alternativas: [
      { slug: 'stcp', pt: 'Autocarros no Porto e arredores, com tempo real', en: 'Buses in Porto and around, with real time', de: 'Busse in Porto und Umgebung, mit Echtzeit', fr: 'Bus à Porto et dans les environs, avec temps réel' },
      { slug: 'unir', pt: 'Autocarros da Área Metropolitana do Porto', en: 'Buses across the Porto metropolitan area', de: 'Busse der Metropolregion Porto', fr: 'Bus de la zone métropolitaine de Porto' },
      { slug: 'cp', pt: 'Comboios urbanos do Porto (Braga, Guimarães, Aveiro)', en: 'Porto suburban trains (Braga, Guimarães, Aveiro)', de: 'S-Bahn-Züge in Porto (Braga, Guimarães, Aveiro)', fr: 'Trains urbains de Porto (Braga, Guimarães, Aveiro)' },
    ],
  },
  {
    slug: 'carris', chave: 'carris', nome: 'Carris', de: 'da Carris',
    quem: { pt: 'A Carris faz os autocarros, os elétricos e os ascensores da cidade de Lisboa.', en: 'Carris runs Lisbon\'s buses, trams and funiculars.', de: 'Carris betreibt die Busse, Straßenbahnen und Standseilbahnen der Stadt Lissabon.', fr: 'La Carris exploite les bus, les tramways et les funiculaires de la ville de Lisbonne.' },
    alternativas: [
      { slug: 'metro-de-lisboa', pt: 'Metro, com tempo real', en: 'Metro, with real time', de: 'U-Bahn, mit Echtzeit', fr: 'Métro, avec temps réel' },
      { slug: 'carris-metropolitana', pt: 'Autocarros metropolitanos que entram em Lisboa, com tempo real', en: 'Metropolitan buses into Lisbon, with real time', de: 'Regionalbusse nach Lissabon, mit Echtzeit', fr: 'Bus métropolitains vers Lisbonne, avec temps réel' },
      { slug: 'cp', pt: 'Comboios urbanos para Sintra, Cascais e Azambuja', en: 'Suburban trains to Sintra, Cascais and Azambuja', de: 'S-Bahn-Züge nach Sintra, Cascais und Azambuja', fr: 'Trains urbains vers Sintra, Cascais et Azambuja' },
    ],
  },
  {
    slug: 'carris-metropolitana', chave: 'carris-metropolitana', nome: 'Carris Metropolitana', de: 'da Carris Metropolitana',
    quem: { pt: 'A Carris Metropolitana faz os autocarros da Área Metropolitana de Lisboa, fora da cidade de Lisboa.', en: 'Carris Metropolitana runs the buses of the Lisbon metropolitan area, outside the city of Lisbon.', de: 'Carris Metropolitana betreibt die Busse der Metropolregion Lissabon außerhalb der Stadt Lissabon.', fr: 'La Carris Metropolitana exploite les bus de la zone métropolitaine de Lisbonne, en dehors de la ville de Lisbonne.' },
    alternativas: [
      { slug: 'metro-de-lisboa', pt: 'Metro, com tempo real', en: 'Metro, with real time', de: 'U-Bahn, mit Echtzeit', fr: 'Métro, avec temps réel' },
      { slug: 'cp', pt: 'Comboios urbanos para Sintra, Cascais e Azambuja', en: 'Suburban trains to Sintra, Cascais and Azambuja', de: 'S-Bahn-Züge nach Sintra, Cascais und Azambuja', fr: 'Trains urbains vers Sintra, Cascais et Azambuja' },
      { slug: 'fertagus', pt: 'Comboio entre Lisboa e a margem sul', en: 'Train between Lisbon and the south bank', de: 'Zug zwischen Lissabon und dem Südufer', fr: 'Train entre Lisbonne et la rive sud' },
      { slug: 'transtejo-soflusa', pt: 'Barcos entre Lisboa e a margem sul', en: 'Boats between Lisbon and the south bank', de: 'Fähren zwischen Lissabon und dem Südufer', fr: 'Bateaux entre Lisbonne et la rive sud' },
    ],
  },
  {
    slug: 'cp', chave: 'cp', nome: 'CP', de: 'da CP (comboios)',
    quem: { pt: 'A CP – Comboios de Portugal faz os comboios urbanos, regionais, intercidades e alfa pendular.', en: 'CP – Comboios de Portugal runs suburban, regional, intercity and Alfa Pendular trains.', de: 'CP – Comboios de Portugal betreibt S-Bahn-, Regional-, Intercity- und Alfa-Pendular-Züge.', fr: 'CP – Comboios de Portugal exploite les trains urbains, régionaux, intercités et Alfa Pendular.' },
    alternativas: [
      { slug: 'metro-de-lisboa', pt: 'Em Lisboa: metro, com tempo real', en: 'In Lisbon: metro, with real time', de: 'In Lissabon: U-Bahn, mit Echtzeit', fr: 'À Lisbonne : métro, avec temps réel' },
      { slug: 'carris-metropolitana', pt: 'Na área de Lisboa: autocarros, com tempo real', en: 'Around Lisbon: buses, with real time', de: 'Im Raum Lissabon: Busse, mit Echtzeit', fr: 'Dans la région de Lisbonne : bus, avec temps réel' },
      { slug: 'fertagus', pt: 'Entre Lisboa e a margem sul: comboio Fertagus', en: 'Between Lisbon and the south bank: Fertagus train', de: 'Zwischen Lissabon und dem Südufer: Fertagus-Zug', fr: 'Entre Lisbonne et la rive sud : train Fertagus' },
      { slug: 'stcp', pt: 'No Porto: autocarros, com tempo real', en: 'In Porto: buses, with real time', de: 'In Porto: Busse, mit Echtzeit', fr: 'À Porto : bus, avec temps réel' },
    ],
  },
  {
    slug: 'stcp', chave: 'stcp', nome: 'STCP', de: 'da STCP',
    quem: { pt: 'A STCP faz os autocarros do Porto e de concelhos vizinhos.', en: 'STCP runs the buses of Porto and neighbouring municipalities.', de: 'STCP betreibt die Busse in Porto und den Nachbargemeinden.', fr: 'La STCP exploite les bus de Porto et des communes voisines.' },
    alternativas: [
      { slug: 'metro-do-porto', pt: 'Metro do Porto', en: 'Porto metro', de: 'U-Bahn Porto', fr: 'Métro de Porto' },
      { slug: 'unir', pt: 'Autocarros da Área Metropolitana do Porto', en: 'Buses across the Porto metropolitan area', de: 'Busse der Metropolregion Porto', fr: 'Bus de la zone métropolitaine de Porto' },
      { slug: 'cp', pt: 'Comboios urbanos do Porto', en: 'Porto suburban trains', de: 'S-Bahn-Züge in Porto', fr: 'Trains urbains de Porto' },
    ],
  },
  {
    slug: 'fertagus', chave: 'fertagus', nome: 'Fertagus', de: 'da Fertagus',
    quem: { pt: 'A Fertagus liga Setúbal e Coina a Lisboa (Roma-Areeiro) pela Ponte 25 de Abril.', en: 'Fertagus links Setúbal and Coina to Lisbon (Roma-Areeiro) over the 25 de Abril Bridge.', de: 'Fertagus verbindet Setúbal und Coina über die Brücke 25 de Abril mit Lissabon (Roma-Areeiro).', fr: 'Fertagus relie Setúbal et Coina à Lisbonne (Roma-Areeiro) par le pont du 25 Avril.' },
    alternativas: [
      { slug: 'carris-metropolitana', pt: 'Autocarros entre a margem sul e Lisboa, com tempo real', en: 'Buses between the south bank and Lisbon, with real time', de: 'Busse zwischen dem Südufer und Lissabon, mit Echtzeit', fr: 'Bus entre la rive sud et Lisbonne, avec temps réel' },
      { slug: 'transtejo-soflusa', pt: 'Barcos entre a margem sul e Lisboa', en: 'Boats between the south bank and Lisbon', de: 'Fähren zwischen dem Südufer und Lissabon', fr: 'Bateaux entre la rive sud et Lisbonne' },
      { slug: 'metro-sul-do-tejo', pt: 'Metro Sul do Tejo (Almada e Seixal)', en: 'Metro Sul do Tejo (Almada and Seixal)', de: 'Metro Sul do Tejo (Almada und Seixal)', fr: 'Metro Sul do Tejo (Almada et Seixal)' },
      { slug: 'metro-de-lisboa', pt: 'Metro de Lisboa, com tempo real', en: 'Lisbon metro, with real time', de: 'U-Bahn Lissabon, mit Echtzeit', fr: 'Métro de Lisbonne, avec temps réel' },
    ],
  },
  {
    slug: 'transtejo-soflusa', chave: 'transtejo', nome: 'Transtejo/Soflusa', de: 'da Transtejo/Soflusa',
    quem: { pt: 'A Transtejo/Soflusa faz os barcos entre Lisboa e a margem sul do Tejo (Cacilhas, Seixal, Montijo e Barreiro).', en: 'Transtejo/Soflusa runs the boats between Lisbon and the south bank of the Tagus (Cacilhas, Seixal, Montijo and Barreiro).', de: 'Transtejo/Soflusa betreibt die Fähren zwischen Lissabon und dem Südufer des Tejo (Cacilhas, Seixal, Montijo und Barreiro).', fr: 'Transtejo/Soflusa exploite les bateaux entre Lisbonne et la rive sud du Tage (Cacilhas, Seixal, Montijo et Barreiro).' },
    alternativas: [
      { slug: 'fertagus', pt: 'Comboio entre Lisboa e a margem sul', en: 'Train between Lisbon and the south bank', de: 'Zug zwischen Lissabon und dem Südufer', fr: 'Train entre Lisbonne et la rive sud' },
      { slug: 'carris-metropolitana', pt: 'Autocarros entre a margem sul e Lisboa, com tempo real', en: 'Buses between the south bank and Lisbon, with real time', de: 'Busse zwischen dem Südufer und Lissabon, mit Echtzeit', fr: 'Bus entre la rive sud et Lisbonne, avec temps réel' },
      { slug: 'metro-sul-do-tejo', pt: 'Metro Sul do Tejo (Almada e Seixal)', en: 'Metro Sul do Tejo (Almada and Seixal)', de: 'Metro Sul do Tejo (Almada und Seixal)', fr: 'Metro Sul do Tejo (Almada et Seixal)' },
    ],
  },
  {
    slug: 'metro-sul-do-tejo', chave: 'mts', nome: 'Metro Sul do Tejo', de: 'do Metro Sul do Tejo',
    quem: { pt: 'O Metro Sul do Tejo é o metro de superfície de Almada e do Seixal.', en: 'Metro Sul do Tejo is the light rail of Almada and Seixal.', de: 'Metro Sul do Tejo ist die Stadtbahn von Almada und Seixal.', fr: 'Le Metro Sul do Tejo est le tramway de Almada et du Seixal.' },
    alternativas: [
      { slug: 'carris-metropolitana', pt: 'Autocarros em Almada e no Seixal, com tempo real', en: 'Buses in Almada and Seixal, with real time', de: 'Busse in Almada und Seixal, mit Echtzeit', fr: 'Bus à Almada et au Seixal, avec temps réel' },
      { slug: 'transtejo-soflusa', pt: 'Barcos para Lisboa', en: 'Boats to Lisbon', de: 'Fähren nach Lissabon', fr: 'Bateaux vers Lisbonne' },
      { slug: 'fertagus', pt: 'Comboio entre a margem sul e Lisboa', en: 'Train between the south bank and Lisbon', de: 'Zug zwischen dem Südufer und Lissabon', fr: 'Train entre la rive sud et Lisbonne' },
    ],
  },
  {
    slug: 'unir', chave: 'unir', nome: 'UNIR', de: 'da UNIR',
    quem: { pt: 'A UNIR faz os autocarros da Área Metropolitana do Porto.', en: 'UNIR runs the buses of the Porto metropolitan area.', de: 'UNIR betreibt die Busse der Metropolregion Porto.', fr: 'UNIR exploite les bus de la zone métropolitaine de Porto.' },
    alternativas: [
      { slug: 'metro-do-porto', pt: 'Metro do Porto', en: 'Porto metro', de: 'U-Bahn Porto', fr: 'Métro de Porto' },
      { slug: 'stcp', pt: 'Autocarros do Porto, com tempo real', en: 'Porto buses, with real time', de: 'Busse in Porto, mit Echtzeit', fr: 'Bus de Porto, avec temps réel' },
      { slug: 'cp', pt: 'Comboios urbanos do Porto', en: 'Porto suburban trains', de: 'S-Bahn-Züge in Porto', fr: 'Trains urbains de Porto' },
    ],
  },
];
export const ENDERECOS_GREVES = OPERADORES_GREVE.map((o) => `/greves/${o.slug}`);
/** Outras formas de escrever o endereço (redirecionam para a página certa) */
const ALIAS_GREVES: Record<string, string> = {
  comboios: 'cp', 'greve-cp': 'cp', 'comboios-de-portugal': 'cp',
  'metro-lisboa': 'metro-de-lisboa', 'metropolitano-de-lisboa': 'metro-de-lisboa',
  'metro-porto': 'metro-do-porto',
  transtejo: 'transtejo-soflusa', soflusa: 'transtejo-soflusa', ttsl: 'transtejo-soflusa',
  mts: 'metro-sul-do-tejo',
};

// As greves vêm de feeds e de avisos de operadores: um pedido de cada vez serve todas as páginas durante 2 minutos
let grevesMemo: { t: number; v: ReturnType<typeof obterGreves> } | null = null;
function grevesPartilhadas() {
  if (!grevesMemo || Date.now() - grevesMemo.t > 120_000) {
    const m = { t: Date.now(), v: obterGreves() };
    m.v.then((r) => { if (!r.completo) m.t = Date.now() - 100_000; }).catch(() => { if (grevesMemo === m) grevesMemo = null; });
    grevesMemo = m;
  }
  return grevesMemo.v;
}

type EstadoGreve = 'ativa' | 'anunciada' | 'noticias' | 'nenhuma' | 'incerta';
function grevesDoOperador(greves: GreveResumo[], chave: string, completo = true) {
  const doOperador = greves.filter((g) => g.geral || g.chaves.includes(chave));
  // Plenários e "possíveis constrangimentos" não levam o selo de greve
  const constrangimentos = doOperador.filter((g) => g.tipo === 'constrangimento');
  const minhas = doOperador.filter((g) => g.tipo !== 'constrangimento');
  const oficiais = minhas.filter((g) => g.origem === 'operador');
  const ativas = oficiais.filter((g) => g.aDecorrer);
  const futuras = oficiais.filter((g) => !g.aDecorrer).sort((a, b) => String(a.inicio || '').localeCompare(String(b.inicio || '')));
  const noticias = minhas.filter((g) => g.origem === 'noticia');
  const estado: EstadoGreve = ativas.length ? 'ativa' : futuras.length ? 'anunciada' : noticias.length ? 'noticias' : completo ? 'nenhuma' : 'incerta';
  return { ativas, futuras, noticias, constrangimentos, estado };
}

const PILULA_GREVE: Record<EstadoGreve, { bg: string; fg: string } & Textos> = {
  ativa: { bg: '#C62828', fg: '#FFFFFF', pt: 'Greve a decorrer', en: 'Strike under way', de: 'Streik läuft', fr: 'Grève en cours' },
  anunciada: { bg: '#FF6B1A', fg: '#111111', pt: 'Greve anunciada', en: 'Strike announced', de: 'Streik angekündigt', fr: 'Grève annoncée' },
  noticias: { bg: '#FFD27A', fg: '#111111', pt: 'Notícias de greve', en: 'Strike in the news', de: 'Streik in den Nachrichten', fr: 'Grève dans l\'actualité' },
  nenhuma: { bg: '#1E7A3C', fg: '#FFFFFF', pt: 'Sem greve anunciada', en: 'No strike announced', de: 'Kein Streik angekündigt', fr: 'Aucune grève annoncée' },
  incerta: { bg: '#6B6B6B', fg: '#FFFFFF', pt: 'Sem confirmação', en: 'Not confirmed', de: 'Nicht bestätigt', fr: 'Non confirmé' },
};
const pilulaGreve = (e: EstadoGreve) => `<span class="estado" style="background:${PILULA_GREVE[e].bg};color:${PILULA_GREVE[e].fg}">${LT(PILULA_GREVE[e])}</span>`;

function cartaoGreve(g: GreveResumo): string {
  const datas = g.aDecorrer
    ? [g.inicio ? `${L('a decorrer desde', 'ongoing since', 'läuft seit', 'en cours depuis')} ${quandoHtml(g.inicio)}` : L('a decorrer', 'ongoing', 'läuft', 'en cours'), g.fim ? `${L('até', 'until', 'bis', 'jusqu\'à')} ${quandoHtml(g.fim)}` : '']
    : [g.inicio ? `${L('de', 'from', 'vom', 'du')} ${quandoHtml(g.inicio)}` : '', g.fim ? `${L('a', 'to', 'bis', 'au')} ${quandoHtml(g.fim)}` : ''];
  const perturbacoes = (g.perturbacoes || []).map((d) => DateTime.fromISO(d, { zone: ZONA }).setLocale(LOCALE())).filter((d) => d.isValid);
  const extra = perturbacoes.length
    ? `<p class="nota" style="margin:6px 0 0">${L('O operador prevê perturbações também a', 'The operator also expects disruption on', 'Das Verkehrsunternehmen rechnet auch mit Störungen am', 'L\'opérateur prévoit aussi des perturbations le')} ${juntarComE(perturbacoes.map((d) => d.toFormat(L("d 'de' LLLL", 'd LLLL', 'd. LLLL', 'd LLLL'))))}.</p>`
    : '';
  const selo = g.tipo === 'constrangimento'
    ? `<span class="estado" style="background:#F4F4F2;color:#111111">${L('Plenário / possíveis constrangimentos', 'Staff meeting / possible disruption', 'Betriebsversammlung / mögliche Einschränkungen', 'Assemblée du personnel / perturbations possibles')}</span> `
    : '';
  const url = urlHttpSeguro(g.url);
  return `<div class="cartao">${selo}<b>${html(tituloDeAviso(g.titulo))}</b><p class="nota" style="margin:4px 0">${[g.operador ? html(g.operador) : '', datas.filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</p>${extra}${g.resumo ? `<p style="margin:6px 0 0">${html(g.resumo)}</p>` : ''}${url ? `<p class="nota" style="margin:6px 0 0"><a href="${html(url)}" rel="nofollow noopener" target="_blank">${g.origem === 'noticia' ? html(g.fonte) : L('Ver no site do operador', "See on the operator's website", 'Auf der Website des Verkehrsunternehmens ansehen', 'Voir sur le site de l\'opérateur')}</a></p>` : ''}</div>`;
}
/** Plenários e "possíveis constrangimentos": à parte das greves, sem o selo de greve */
function seccaoConstrangimentos(lista: GreveResumo[]): string {
  if (!lista.length) return '';
  return `<h2>${L('Plenários e possíveis constrangimentos', 'Staff meetings and possible disruption', 'Betriebsversammlungen und mögliche Einschränkungen', 'Assemblées du personnel et perturbations possibles')}</h2><p class="nota">${L('Não são greves: o serviço continua, mas pode haver atrasos ou viagens suprimidas durante algumas horas.', 'These are not strikes: service continues, but there may be delays or cancelled trips for a few hours.', 'Das sind keine Streiks: Der Betrieb läuft weiter, aber es kann einige Stunden lang Verspätungen oder Ausfälle geben.', 'Ce ne sont pas des grèves : le service continue, mais il peut y avoir des retards ou des voyages supprimés pendant quelques heures.')}</p>${lista.map(cartaoGreve).join('')}`;
}
const linhaNoticiaGreve = (g: GreveResumo) => { const url = urlHttpSeguro(g.url); const corpo = `<span class="t">${html(tituloDeAviso(g.titulo))}<small>${html(g.fonte)}${g.publicada ? ` · ${quandoHtml(g.publicada)}` : ''}</small></span>`; return url ? `<li><a href="${html(url)}" rel="nofollow noopener" target="_blank">${corpo}</a></li>` : `<li>${corpo}</li>`; };

async function paginaGrevesOperador(o: OperadorGreve): Promise<string> {
  const { greves, completo } = await grevesPartilhadas();
  const agora = DateTime.now().setZone(ZONA).setLocale(LOCALE());
  const { ativas, futuras, noticias, constrangimentos, estado } = grevesDoOperador(greves, o.chave, completo);
  const ix = obterIndice();
  // Se o índice ainda não está pronto, mostra na mesma as alternativas (as páginas de linhas respondem sozinhas)
  const existe = (slug: string) => (ix && ix.operadores.length ? ix.porSlugOperador.has(slug) : true);
  const primeira = ativas[0] || futuras[0];

  // Resposta curta e direta (texto simples: serve a página, a descrição e o FAQ)
  const resposta = (() => {
    if (estado === 'ativa') {
      // a de hoje acaba e já há outra a seguir (a greve total e depois a parcial): quem lê só esta frase fica a saber das duas
      const seguinte = futuras[0];
      const depois = seguinte?.inicio ? L(
        ` A seguir, a partir de ${quando(seguinte.inicio)}${entreAspas(seguinte.titulo, '«', '»') || ', há outra'}.`,
        ` Next, from ${quando(seguinte.inicio)}${entreAspas(seguinte.titulo, '"', '"') || ', there is another one'}.`,
        ` Danach, ab ${quando(seguinte.inicio)}${entreAspas(seguinte.titulo, '„', '“') || ', folgt ein weiterer'}.`,
        ` Ensuite, à partir du ${quando(seguinte.inicio)}${entreAspas(seguinte.titulo, '« ', ' »') || ', il y en a une autre'}.`) : '';
      return L(
        `Sim: há uma greve ${o.de} a decorrer${entreAspas(primeira.titulo, '«', '»')}${primeira.fim ? `, prevista até ${quando(primeira.fim)}` : ''}.`,
        `Yes: a strike is under way at ${o.nome}${entreAspas(primeira.titulo, '"', '"')}${primeira.fim ? `, expected until ${quando(primeira.fim)}` : ''}.`,
        `Ja: Bei ${o.nome} läuft ein Streik${entreAspas(primeira.titulo, '„', '“')}${primeira.fim ? `, voraussichtlich bis ${quando(primeira.fim)}` : ''}.`,
        `Oui : une grève est en cours chez ${o.nome}${entreAspas(primeira.titulo, '« ', ' »')}${primeira.fim ? `, prévue jusqu'à ${quando(primeira.fim)}` : ''}.`) + depois;
    }
    if (estado === 'anunciada') {
      const mais = futuras.length > 1 ? L(` Há mais ${futuras.length - 1} anunciada${futuras.length > 2 ? 's' : ''} a seguir.`, ` ${futuras.length - 1} more ${futuras.length > 2 ? 'are' : 'is'} announced after that.`, ` Danach ${futuras.length > 2 ? 'sind' : 'ist'} noch ${futuras.length - 1} ${futuras.length > 2 ? 'weitere Streiks' : 'weiterer Streik'} angekündigt.`, ` ${futuras.length - 1} autre${futuras.length > 2 ? 's sont annoncées' : ' est annoncée'} ensuite.`) : '';
      return L(
        `Há uma greve ${o.de} anunciada para ${quando(primeira.inicio)}${entreAspas(primeira.titulo, '«', '»')}.${mais}`,
        `A strike at ${o.nome} is announced for ${quando(primeira.inicio)}${entreAspas(primeira.titulo, '"', '"')}.${mais}`,
        `Für ${quando(primeira.inicio)} ist ein Streik bei ${o.nome} angekündigt${entreAspas(primeira.titulo, '„', '“')}.${mais}`,
        `Une grève chez ${o.nome} est annoncée pour ${quando(primeira.inicio)}${entreAspas(primeira.titulo, '« ', ' »')}.${mais}`);
    }
    if (estado === 'noticias') {
      return L(
        `Ainda não encontrámos um aviso do operador, mas as notícias das últimas 72 horas falam de greve ${o.de}. Confirma no site do operador antes de sair.`,
        `We have not found a notice from the operator yet, but news from the last 72 hours mentions a strike at ${o.nome}. Check the operator's website before you leave.`,
        `Wir haben noch keine Meldung des Verkehrsunternehmens gefunden, aber die Nachrichten der letzten 72 Stunden sprechen von einem Streik bei ${o.nome}. Prüfe die Website des Verkehrsunternehmens, bevor du losgehst.`,
        `Nous n'avons pas encore trouvé d'avis de l'opérateur, mais l'actualité des dernières 72 heures évoque une grève chez ${o.nome}. Vérifiez sur le site de l'opérateur avant de partir.`);
    }
    if (estado === 'incerta') {
      return L(
        `Não foi possível confirmar agora se há greve ${o.de}: a fonte dos avisos dos operadores não respondeu. Consulta o site do operador antes de sair.`,
        `We could not confirm right now whether there is a strike at ${o.nome}: the source of the operator notices did not respond. Check the operator's website before you leave.`,
        `Wir konnten gerade nicht bestätigen, ob es bei ${o.nome} einen Streik gibt: Die Quelle der Meldungen der Verkehrsunternehmen hat nicht geantwortet. Prüfe die Website des Verkehrsunternehmens, bevor du losgehst.`,
        `Impossible de confirmer pour le moment s'il y a une grève chez ${o.nome} : la source des avis des opérateurs n'a pas répondu. Consultez le site de l'opérateur avant de partir.`);
    }
    return L(
      `Neste momento não há greve ${o.de} anunciada pelo operador nem nas notícias dos últimos dias.`,
      `Right now there is no strike at ${o.nome} announced by the operator or in the news over the last few days.`,
      `Derzeit ist bei ${o.nome} weder vom Verkehrsunternehmen noch in den Nachrichten der letzten Tage ein Streik angekündigt.`,
      `Pour le moment, aucune grève chez ${o.nome} n'est annoncée par l'opérateur ni dans l'actualité des derniers jours.`);
  })();

  const alt = o.alternativas.filter((a) => existe(a.slug));
  const nomeAlt = (slug: string) => OPERADORES_GREVE.find((x) => x.slug === slug)?.nome || ix?.porSlugOperador.get(slug)?.nome || slug;
  const estadoDe = (slug: string): EstadoGreve => {
    const x = OPERADORES_GREVE.find((y) => y.slug === slug);
    return x ? grevesDoOperador(greves, x.chave, completo).estado : 'nenhuma';
  };

  const perguntas = [
    { p: L(`Há greve ${o.de} hoje?`, `Is there a strike at ${o.nome} today?`, `Gibt es heute einen Streik bei ${o.nome}?`, `Y a-t-il une grève chez ${o.nome} aujourd'hui ?`), r: resposta },
    {
      p: L(`Quando é a próxima greve ${o.de}?`, `When is the next strike at ${o.nome}?`, `Wann ist der nächste Streik bei ${o.nome}?`, `Quand a lieu la prochaine grève chez ${o.nome} ?`),
      r: futuras.length
        ? L(`A próxima greve anunciada ${o.de} é ${quando(futuras[0].inicio)}. Esta página atualiza-se sozinha quando há novas datas.`, `The next announced strike at ${o.nome} is ${quando(futuras[0].inicio)}. This page updates itself when new dates are announced.`, `Der nächste angekündigte Streik bei ${o.nome} ist ${quando(futuras[0].inicio)}. Diese Seite aktualisiert sich von selbst, wenn neue Termine angekündigt werden.`, `La prochaine grève annoncée chez ${o.nome} aura lieu ${quando(futuras[0].inicio)}. Cette page se met à jour toute seule quand de nouvelles dates sont annoncées.`)
        : ativas.length
          ? L('Há uma greve a decorrer e ainda não foi anunciada outra. Esta página atualiza-se sozinha quando houver novas datas.', 'A strike is under way and no other has been announced yet. This page updates itself when new dates appear.', 'Ein Streik läuft gerade, und es wurde noch kein weiterer angekündigt. Diese Seite aktualisiert sich von selbst, sobald neue Termine auftauchen.', 'Une grève est en cours et aucune autre n\'a encore été annoncée. Cette page se met à jour toute seule dès que de nouvelles dates apparaissent.')
          : estado === 'incerta'
            ? L('Não foi possível confirmar agora as datas das greves. Consulta o site do operador; esta página tenta outra vez dentro de instantes.', 'The strike dates could not be confirmed right now. Check the operator\'s website; this page will try again shortly.', 'Die Streiktermine konnten gerade nicht bestätigt werden. Prüfe die Website des Verkehrsunternehmens; diese Seite versucht es in Kürze erneut.', 'Impossible de confirmer les dates des grèves pour le moment. Consultez le site de l\'opérateur ; cette page réessaiera dans un instant.')
            : L('Neste momento não há nenhuma data anunciada. A lei exige pré-aviso (nos transportes públicos são, por regra, 10 dias úteis), por isso uma greve costuma ser conhecida com antecedência. Esta página atualiza-se sozinha.', 'No date has been announced right now. The law requires advance notice (for public transport it is, as a rule, 10 working days), so a strike is usually known well ahead. This page updates itself.', 'Derzeit ist kein Termin angekündigt. Das Gesetz verlangt eine Vorankündigung (im öffentlichen Nahverkehr in der Regel 10 Werktage), deshalb ist ein Streik meist lange im Voraus bekannt. Diese Seite aktualisiert sich von selbst.', 'Aucune date n\'est annoncée pour le moment. La loi exige un préavis (dans les transports publics, en règle générale 10 jours ouvrables) : une grève est donc généralement connue à l\'avance. Cette page se met à jour toute seule.'),
    },
    {
      p: L(`Há serviços mínimos na greve ${o.de}?`, `Are there minimum services in a strike at ${o.nome}?`, `Gibt es bei einem Streik bei ${o.nome} einen Mindestbetrieb?`, `Y a-t-il des services minimaux lors d'une grève chez ${o.nome} ?`),
      r: L(
        'Nos transportes públicos de passageiros a lei prevê serviços mínimos, definidos por acordo ou, na falta dele, por um tribunal arbitral. O operador costuma publicar o horário dos serviços mínimos no seu site nos dias antes da greve. Quando o aviso do operador inclui esse resumo, aparece nesta página.',
        'For public passenger transport the law provides for minimum services, set by agreement or, failing that, by an arbitration court. The operator usually publishes the minimum-service timetable on its website in the days before the strike. When the operator notice includes that summary, it appears on this page.',
        'Im öffentlichen Personenverkehr sieht das Gesetz einen Mindestbetrieb vor, der per Vereinbarung oder, falls es keine gibt, durch ein Schiedsgericht festgelegt wird. Das Verkehrsunternehmen veröffentlicht den Fahrplan des Mindestbetriebs meist in den Tagen vor dem Streik auf seiner Website. Enthält die Meldung des Verkehrsunternehmens diese Zusammenfassung, erscheint sie auf dieser Seite.',
        'Dans les transports publics de voyageurs, la loi prévoit des services minimaux, fixés par accord ou, à défaut, par un tribunal arbitral. L\'opérateur publie généralement l\'horaire des services minimaux sur son site dans les jours précédant la grève. Quand l\'avis de l\'opérateur comprend ce résumé, il apparaît sur cette page.'),
    },
    {
      p: L(`O que fazer em dia de greve ${o.de}?`, `What to do on a strike day at ${o.nome}?`, `Was tun am Streiktag bei ${o.nome}?`, `Que faire un jour de grève chez ${o.nome} ?`),
      r: L(
        `Sai com mais tempo e confirma na PAROU o que está mesmo a circular: nos operadores com tempo real (Carris Metropolitana, STCP, TUB e Metro de Lisboa) vês os veículos que estão a andar, nos outros vês o horário oficial.${alt.length ? ` Alternativas: ${alt.map((a) => nomeAlt(a.slug)).join(', ')}. Confirma se também não têm greve.` : ''}`,
        `Leave with extra time and check on PAROU what is really running: for operators with real time (Carris Metropolitana, STCP, TUB and Metro de Lisboa) you see the vehicles that are moving, for the others you see the official timetable.${alt.length ? ` Alternatives: ${alt.map((a) => nomeAlt(a.slug)).join(', ')}. Check they are not on strike too.` : ''}`,
        `Plane mehr Zeit ein und prüfe bei PAROU, was wirklich fährt: Bei Verkehrsunternehmen mit Echtzeitdaten (Carris Metropolitana, STCP, TUB und Metro de Lisboa) siehst du die Fahrzeuge, die unterwegs sind, bei den anderen den offiziellen Fahrplan.${alt.length ? ` Alternativen: ${alt.map((a) => nomeAlt(a.slug)).join(', ')}. Prüfe, ob dort nicht ebenfalls gestreikt wird.` : ''}`,
        `Partez avec de la marge et vérifiez sur PAROU ce qui circule vraiment : chez les opérateurs avec temps réel (Carris Metropolitana, STCP, TUB et Metro de Lisboa), vous voyez les véhicules en circulation, chez les autres l'horaire officiel.${alt.length ? ` Alternatives : ${alt.map((a) => nomeAlt(a.slug)).join(', ')}. Vérifiez qu'ils ne sont pas eux aussi en grève.` : ''}`),
    },
    {
      p: L(`Como recebo os avisos de greve ${o.de}?`, `How do I get strike alerts for ${o.nome}?`, `Wie erhalte ich Streikmeldungen für ${o.nome}?`, `Comment recevoir les alertes de grève de ${o.nome} ?`),
      r: L(
        'Abre os Alertas da PAROU e liga os avisos: recebes as greves no telemóvel, mesmo com a app fechada. É grátis e sem anúncios.',
        'Open PAROU Alerts and turn notifications on: you get strikes on your phone, even with the app closed. It is free and ad-free.',
        'Öffne die PAROU-Warnungen und aktiviere die Benachrichtigungen: Du erhältst Streiks auf dem Handy, auch bei geschlossener App. Kostenlos und werbefrei.',
        'Ouvrez les alertes PAROU et activez les notifications : vous recevez les grèves sur votre téléphone, même application fermée. C\'est gratuit et sans publicité.'),
    },
  ];

  let corpo = `<h1>${L(`Greve ${html(o.de)} hoje`, `${html(o.nome)} strike today`, `Streik bei ${html(o.nome)} heute`, `Grève chez ${html(o.nome)} aujourd'hui`)}</h1>
<p>${pilulaGreve(estado)}${primeira && (estado === 'ativa' || estado === 'anunciada') ? ` <span class="nota">${html(diasCurtos(primeira))}</span>` : ''}</p>
<p class="sub">${html(resposta)} ${L('Atualizado', 'Updated', 'Aktualisiert', 'Mis à jour')} ${html(agora.toFormat(L("d 'de' LLLL 'às' HH:mm", "d LLLL 'at' HH:mm", "d. LLLL 'um' HH:mm 'Uhr'", "d LLLL 'à' HH:mm")))}.</p>
<p><a class="btn laranja" href="/">${L('Ver o que circula perto de mim', "See what's running near me", 'Sieh, was in meiner Nähe fährt', 'Voir ce qui circule près de moi')}</a> <a class="btn claro" href="/linhas/${o.slug}">${L(`Linhas e horários`, 'Lines and timetables', 'Linien und Fahrpläne', 'Lignes et horaires')}</a></p>`;
  if (emIngles()) corpo += `<p class="nota">${L('', 'Strike notices are published in Portuguese by the operators and the news outlets, so the details below are in Portuguese.', 'Streikmeldungen werden von den Verkehrsunternehmen und den Nachrichtenseiten auf Portugiesisch veröffentlicht, daher sind die Einzelheiten unten auf Portugiesisch.', 'Les avis de grève sont publiés en portugais par les opérateurs et les médias ; les détails ci-dessous sont donc en portugais.')}</p>`;

  if (ativas.length || futuras.length) {
    corpo += `<h2>${L('Greves anunciadas pelo operador', 'Strikes announced by the operator', 'Vom Verkehrsunternehmen angekündigte Streiks', 'Grèves annoncées par l\'opérateur')}</h2>${[...ativas, ...futuras].map(cartaoGreve).join('')}`;
  }
  if (noticias.length) {
    corpo += `<h2>${L('Nas notícias', 'In the news', 'In den Nachrichten', 'Dans l\'actualité')}</h2><ul class="lista">${noticias.map(linhaNoticiaGreve).join('')}</ul>`;
  }
  corpo += seccaoConstrangimentos(constrangimentos);
  if (estado === 'nenhuma') {
    corpo += `<div class="cartao"><b>${L('Sem greve anunciada.', 'No strike announced.', 'Kein Streik angekündigt.', 'Aucune grève annoncée.')}</b><p class="nota" style="margin:6px 0 0">${L(
      'Esta página atualiza-se sozinha: se for anunciada uma greve, aparece aqui com as datas.',
      'This page updates itself: if a strike is announced, it appears here with the dates.',
      'Diese Seite aktualisiert sich von selbst: Wird ein Streik angekündigt, erscheint er hier mit den Terminen.',
      'Cette page se met à jour toute seule : si une grève est annoncée, elle apparaît ici avec les dates.')}</p></div>`;
  }
  corpo += `<div class="aviso">${L(
    'Recebe as greves no telemóvel, mesmo com a app fechada: abre os <a href="/alertas"><b>Alertas da PAROU</b></a> e liga os avisos.',
    'Get strikes on your phone, even with the app closed: open <a href="/alertas"><b>PAROU Alerts</b></a> and turn notifications on.',
    'Erhalte Streikmeldungen auf dem Handy, auch bei geschlossener App: Öffne die <a href="/alertas"><b>PAROU-Warnungen</b></a> und aktiviere die Benachrichtigungen.',
    'Recevez les grèves sur votre téléphone, même application fermée : ouvrez les <a href="/alertas"><b>alertes PAROU</b></a> et activez les notifications.')}</div>`;

  if (alt.length) {
    corpo += `<h2>${L(`Alternativas em dia de greve ${html(o.de)}`, `Alternatives on a strike day at ${html(o.nome)}`, `Alternativen am Streiktag bei ${html(o.nome)}`, `Alternatives un jour de grève chez ${html(o.nome)}`)}</h2>
<p>${html(LT(o.quem))} ${L('Em dia de greve, estas são as opções:', 'On a strike day, these are your options:', 'Am Streiktag hast du diese Möglichkeiten:', 'Un jour de grève, voici vos options :')}</p>
<ul class="lista">${alt.map((a) => {
      const e = estadoDe(a.slug);
      const aviso = e === 'ativa' || e === 'anunciada' ? L('também com greve', 'also on strike', 'ebenfalls Streik', 'également en grève') : COM_TEMPO_REAL.has(a.slug) ? L('tempo real', 'real time', 'Echtzeit', 'temps réel') : L('horários', 'timetables', 'Fahrpläne', 'horaires');
      return `<li><a href="/linhas/${a.slug}"><span class="t">${html(nomeAlt(a.slug))}<small>${html(LT(a))}</small></span><span class="dir">${aviso}</span></a></li>`;
    }).join('')}</ul>
<p class="nota">${L('Antes de sair, confirma se a alternativa não tem também greve.', 'Before you leave, check the alternative is not on strike too.', 'Prüfe vor dem Losgehen, ob bei der Alternative nicht ebenfalls gestreikt wird.', 'Avant de partir, vérifiez que l\'alternative n\'est pas elle aussi en grève.')}</p>`;
  }

  if (!alt.length) corpo += `<p>${html(LT(o.quem))}</p>`;
  corpo += `<h2>${L('Perguntas frequentes', 'Frequently asked questions', 'Häufige Fragen', 'Questions fréquentes')}</h2>${perguntas.map((q) => `<h3>${html(q.p)}</h3><p>${html(q.r)}</p>`).join('')}`;

  corpo += `<h2>${L('Greves noutros operadores', 'Strikes at other operators', 'Streiks bei anderen Verkehrsunternehmen', 'Grèves chez d\'autres opérateurs')}</h2><div class="grelha ops">${OPERADORES_GREVE.filter((x) => x.slug !== o.slug).map((x) => {
    const r = grevesDoOperador(greves, x.chave, completo);
    const dias = diasDasGreves([...r.ativas, ...r.futuras]);
    return `<a href="/greves/${x.slug}"><b>${html(x.nome).replace('/', '/<wbr>')}</b><small>${LT(PILULA_GREVE[r.estado])}${dias ? ` · ${html(dias)}` : ''}</small></a>`;
  }).join('')}</div><p><a href="/greves">${L('Ver todas as greves', 'See all strikes', 'Alle Streiks ansehen', 'Voir toutes les grèves')}</a></p>
<p class="nota">${L(
    'Fonte: avisos publicados pelos operadores e notícias dos últimos dias. A PAROU é gratuita, sem anúncios e sem fins lucrativos; confirma sempre no site do operador.',
    'Source: notices published by the operators and news from the last few days. PAROU is free, ad-free and non-profit; always check with the operator.',
    'Quelle: Meldungen der Verkehrsunternehmen und Nachrichten der letzten Tage. PAROU ist kostenlos, werbefrei und gemeinnützig; prüfe immer beim Verkehrsunternehmen nach.',
    'Source : avis publiés par les opérateurs et actualité des derniers jours. PAROU est gratuite, sans publicité et à but non lucratif ; vérifiez toujours auprès de l\'opérateur.')}</p>`;

  const titulo = estado === 'ativa'
    ? L(`Greve ${o.de} hoje: a decorrer | PAROU`, `${o.nome} strike today: under way | PAROU`, `Streik bei ${o.nome} heute: läuft | PAROU`, `Grève chez ${o.nome} aujourd'hui : en cours | PAROU`)
    : estado === 'anunciada'
      ? L(`Greve ${o.de} anunciada: datas e alternativas | PAROU`, `${o.nome} strike announced: dates and alternatives | PAROU`, `Streik bei ${o.nome} angekündigt: Termine und Alternativen | PAROU`, `Grève chez ${o.nome} annoncée : dates et alternatives | PAROU`)
      : L(`Greve ${o.de}: há greve hoje? | PAROU`, `${o.nome} strike: is there a strike today? | PAROU`, `Streik bei ${o.nome}: Gibt es heute einen Streik? | PAROU`, `Grève chez ${o.nome} : y a-t-il une grève aujourd'hui ? | PAROU`);
  const curta = estado === 'ativa'
    ? L(`Sim: há greve ${o.de} a decorrer.`, `Yes: a strike is under way at ${o.nome}.`, `Ja: Bei ${o.nome} läuft ein Streik.`, `Oui : une grève est en cours chez ${o.nome}.`)
    : estado === 'anunciada'
      ? L(`Há greve ${o.de} anunciada para ${quando(primeira.inicio)}.`, `A strike at ${o.nome} is announced for ${quando(primeira.inicio)}.`, `Für ${quando(primeira.inicio)} ist bei ${o.nome} ein Streik angekündigt.`, `Une grève chez ${o.nome} est annoncée pour ${quando(primeira.inicio)}.`)
      : estado === 'noticias'
        ? L(`Há notícias de greve ${o.de}, ainda sem aviso do operador.`, `There is news of a strike at ${o.nome}, with no operator notice yet.`, `Es gibt Nachrichten über einen Streik bei ${o.nome}, aber noch keine Meldung des Verkehrsunternehmens.`, `Des articles évoquent une grève chez ${o.nome}, sans avis de l'opérateur pour l'instant.`)
        : estado === 'incerta'
          ? L(`Não foi possível confirmar agora se há greve ${o.de}.`, `We could not confirm right now whether there is a strike at ${o.nome}.`, `Wir konnten gerade nicht bestätigen, ob es bei ${o.nome} einen Streik gibt.`, `Impossible de confirmer pour le moment s'il y a une grève chez ${o.nome}.`)
          : L(`Neste momento não há greve ${o.de} anunciada.`, `Right now there is no strike announced at ${o.nome}.`, `Derzeit ist bei ${o.nome} kein Streik angekündigt.`, `Aucune grève n'est annoncée chez ${o.nome} pour le moment.`);
  const descricao = L(
    `${curta} Datas, serviços mínimos, notícias e alternativas em dia de greve, sempre atualizado.`,
    `${curta} Dates, minimum services, news and alternatives for a strike day, always up to date.`,
    `${curta} Termine, Mindestbetrieb, Nachrichten und Alternativen für den Streiktag, immer aktuell.`,
    `${curta} Dates, services minimaux, actualité et alternatives un jour de grève, toujours à jour.`);
  return pagina({
    titulo,
    descricao,
    caminho: `/greves/${o.slug}`,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Greves', 'Strikes', 'Streiks', 'Grèves'), url: '/greves' }, { nome: o.nome, url: `/greves/${o.slug}` }],
    jsonld: [{
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: perguntas.map((q) => ({ '@type': 'Question', name: q.p, acceptedAnswer: { '@type': 'Answer', text: q.r } })),
    }],
  });
}

// ------------------------------------------------------------------------------------
// Incêndios ativos hoje: lista nacional e por distrito. Dados da Proteção Civil (ANEPC) através do
// Fogos.pt (VOST Portugal), que exige a fonte visível e uso não comercial. Nunca se diz "sem
// incêndios" quando a fonte não respondeu: nesse caso a página diz que não conseguiu os dados.
// ------------------------------------------------------------------------------------
interface Distrito { slug: string; nome: string; em: string; alias?: string }
const distrito = (nome: string, em?: string, alias?: string): Distrito => ({ slug: slug(nome), nome, em: em || `em ${nome}`, alias });
export const DISTRITOS: Distrito[] = [
  distrito('Aveiro'), distrito('Beja'), distrito('Braga'), distrito('Bragança'), distrito('Castelo Branco'), distrito('Coimbra'),
  distrito('Évora'), distrito('Faro', undefined, 'Algarve'), distrito('Guarda'), distrito('Leiria'), distrito('Lisboa'),
  distrito('Portalegre'), distrito('Porto', 'no Porto'), distrito('Santarém'), distrito('Setúbal'), distrito('Viana do Castelo'),
  distrito('Vila Real'), distrito('Viseu'), distrito('Madeira', 'na Madeira'), distrito('Açores', 'nos Açores'),
];
const rotuloDistrito = (d: Distrito): string => (d.alias ? `${d.nome} (${d.alias})` : d.nome);
/** "em Lisboa" no idioma do pedido (nas versões não portuguesas o texto não pode trazer a preposição portuguesa) */
function ondeDistrito(d: Distrito): string {
  const nome = rotuloDistrito(d);
  if (lang() === 'fr') return d.slug === 'madeira' ? `à ${nome}` : d.slug === 'acores' ? `aux ${nome}` : `dans le district de ${nome}`;
  if (lang() === 'de') return d.slug === 'madeira' ? `auf ${nome}` : d.slug === 'acores' ? `auf den ${nome}` : `im Distrikt ${nome}`;
  return `in ${nome}`;
}

/** Normaliza o distrito que vem da fonte ("Ilha da Madeira", "Viana Do Castelo") para o endereço da página */
function chaveDistrito(d: string): string {
  const s = slug(d || '', 60).replace(/^(ilha-d[aeo]s?-|regiao-autonoma-d[aeo]s?-)/, '');
  if (/^(sao-miguel|terceira|pico|faial|sao-jorge|graciosa|flores|corvo|santa-maria)$/.test(s)) return 'acores';
  if (s === 'porto-santo') return 'madeira';
  return s;
}

function haQuanto(iso: string | null): string {
  if (!iso) return '';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(min)) return '';
  if (min < 2) return L('agora mesmo', 'just now', 'gerade eben', 'à l\'instant');
  if (min < 60) return L(`há ${min} min`, `${min} min ago`, `vor ${min} Min.`, `il y a ${min} min`);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return L(`há ${h} h${m ? ` ${m} min` : ''}`, `${h} h${m ? ` ${m} min` : ''} ago`, `vor ${h} Std.${m ? ` ${m} Min.` : ''}`, `il y a ${h} h${m ? ` ${m} min` : ''}`);
  const d = Math.floor(h / 24);
  return L(`há ${d} ${d === 1 ? 'dia' : 'dias'}`, `${d} ${d === 1 ? 'day' : 'days'} ago`, `vor ${d} ${d === 1 ? 'Tag' : 'Tagen'}`, `il y a ${d} ${d === 1 ? 'jour' : 'jours'}`);
}

function meiosTexto(m: IncidenteProtecaoCivil['meios']): string {
  const p: string[] = [];
  if (m.humanos > 0) p.push(L(`${num(m.humanos)} ${m.humanos === 1 ? 'operacional' : 'operacionais'}`, `${num(m.humanos)} personnel`, `${num(m.humanos)} Einsatzkräfte`, `${num(m.humanos)} ${m.humanos === 1 ? 'intervenant' : 'intervenants'}`));
  if (m.terrestres > 0) p.push(L(`${num(m.terrestres)} ${m.terrestres === 1 ? 'meio terrestre' : 'meios terrestres'}`, `${num(m.terrestres)} ground ${m.terrestres === 1 ? 'vehicle' : 'vehicles'}`, `${num(m.terrestres)} ${m.terrestres === 1 ? 'Einsatzfahrzeug' : 'Einsatzfahrzeuge'}`, `${num(m.terrestres)} ${m.terrestres === 1 ? 'moyen terrestre' : 'moyens terrestres'}`));
  if (m.aereos > 0) p.push(L(`${num(m.aereos)} ${m.aereos === 1 ? 'meio aéreo' : 'meios aéreos'}`, `${num(m.aereos)} aerial ${m.aereos === 1 ? 'unit' : 'units'}`, `${num(m.aereos)} ${m.aereos === 1 ? 'Luftfahrzeug' : 'Luftfahrzeuge'}`, `${num(m.aereos)} ${m.aereos === 1 ? 'moyen aérien' : 'moyens aériens'}`));
  return p.join(' · ');
}

function estadoTexto(i: IncidenteProtecaoCivil): string {
  const e = i.estado.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (i.aAcalmar || /resolucao/.test(e)) return L('Em resolução', 'Being resolved', 'In Abschluss', 'En cours de résolution');
  if (/curso/.test(e)) return L('Em curso', 'Ongoing', 'Laufend', 'En cours');
  return i.estado;
}

function linhaIncendio(i: IncidenteProtecaoCivil, comDistrito: boolean): string {
  const cor = /^[0-9a-f]{6}$/i.test(i.corEstado) ? i.corEstado : 'FF6B1A';
  const onde = [i.local, i.concelho && i.concelho !== i.local ? i.concelho : ''].filter(Boolean).join(', ');
  const sitio = [onde, comDistrito ? i.distrito : ''].filter(Boolean).join(' · ');
  const meta = [haQuanto(i.inicio), meiosTexto(i.meios)].filter(Boolean).join(' · ');
  return `<li class="fogo"><div class="l1"><b>${html(i.natureza)}</b><span class="estado" style="background:${chipLegivel('#' + cor).fundo};color:${chipLegivel('#' + cor).texto}">${html(estadoTexto(i))}</span></div>${sitio ? `<div class="onde">${html(sitio)}</div>` : ''}${meta ? `<div class="meta">${html(meta)}</div>` : ''}</li>`;
}

function paginaIncendios(d?: Distrito): string {
  const { atualizado, incidentes, temChave } = obterIncidentes();
  const fresco = !!atualizado && Date.now() - Date.parse(atualizado) < 3 * 3600_000;
  const todos = incidentes
    .filter((i) => i.tipo === 'incendio')
    .sort((a, b) => Number(b.importante) - Number(a.importante) || Number(a.aAcalmar) - Number(b.aAcalmar) || Date.parse(b.inicio || '') - Date.parse(a.inicio || '') || 0);
  const porDistrito = new Map<string, number>();
  for (const i of todos) porDistrito.set(chaveDistrito(i.distrito), (porDistrito.get(chaveDistrito(i.distrito)) || 0) + 1);
  const fogos = d ? todos.filter((i) => chaveDistrito(i.distrito) === d.slug) : todos;
  const n = fogos.length;
  const emResolucao = fogos.filter((i) => i.aAcalmar).length;
  const emCurso = n - emResolucao;
  const operacionais = fogos.reduce((s, i) => s + i.meios.humanos, 0);
  const onde = d ? (emIngles() ? ondeDistrito(d) : `${d.em}${d.alias ? ` (${d.alias})` : ''}`) : L('em Portugal', 'in Portugal', 'in Portugal', 'au Portugal');
  const frequencia = temChave ? L('de 2 em 2 minutos', 'every 2 minutes', 'alle 2 Minuten', 'toutes les 2 minutes') : L('cerca de uma vez por hora', 'about once an hour', 'etwa einmal pro Stunde', 'environ une fois par heure');
  const atual = atualizado ? quando(atualizado) : '';
  const rotuloAtivos = (k: number) => (k === 1 ? L('incêndio ativo', 'active fire', 'aktiver Brand', 'incendie actif') : L('incêndios ativos', 'active fires', 'aktive Brände', 'incendies actifs'));

  const perguntas: Array<{ p: string; r: string }> = [
    {
      p: L('De onde vêm os dados dos incêndios?', 'Where does the fire data come from?', 'Woher stammen die Branddaten?', 'D\'où viennent les données sur les incendies ?'),
      r: L(
        `Da Proteção Civil (ANEPC), através do Fogos.pt, o projeto do VOST Portugal que reúne as ocorrências em curso. A PAROU consulta o Fogos.pt ${frequencia} e mostra apenas os incêndios que ainda estão ativos.`,
        `From Portugal's civil protection authority (ANEPC), through Fogos.pt, the VOST Portugal project that gathers ongoing incidents. PAROU checks Fogos.pt ${frequencia} and only shows fires that are still active.`,
        `Vom Zivilschutz (ANEPC) über Fogos.pt, das Projekt von VOST Portugal, das die laufenden Einsätze sammelt. PAROU fragt Fogos.pt ${frequencia} ab und zeigt nur Brände, die noch aktiv sind.`,
        `De la Protection civile (ANEPC), via Fogos.pt, le projet du VOST Portugal qui rassemble les événements en cours. PAROU interroge Fogos.pt ${frequencia} et n'affiche que les incendies encore actifs.`),
    },
    {
      p: L('O que quer dizer «em curso» e «em resolução»?', 'What do "ongoing" and "being resolved" mean?', 'Was bedeuten „laufend“ und „in Abschluss“?', 'Que signifient « en cours » et « en cours de résolution » ?'),
      r: L(
        '«Em curso» é um incêndio que ainda está a ser combatido. «Em resolução» quer dizer que a situação está a acalmar, mas as equipas continuam no terreno a rematar o trabalho. Os incêndios concluídos ou só em vigilância saem da lista.',
        '"Ongoing" is a fire that is still being fought. "Being resolved" means the situation is calming down but crews are still on site finishing the work. Fires that are concluded or only under watch leave the list.',
        '„Laufend“ ist ein Brand, der noch bekämpft wird. „In Abschluss“ bedeutet, dass sich die Lage beruhigt, die Einsatzkräfte aber noch vor Ort die Arbeiten abschließen. Beendete oder nur noch überwachte Brände verschwinden aus der Liste.',
        '« En cours » désigne un incendie encore en train d\'être combattu. « En cours de résolution » signifie que la situation s\'apaise, mais que les équipes restent sur le terrain pour terminer le travail. Les incendies terminés ou seulement sous surveillance disparaissent de la liste.'),
    },
    {
      p: L('Que número devo ligar se vir um incêndio?', 'Which number should I call if I see a fire?', 'Welche Nummer soll ich anrufen, wenn ich einen Brand sehe?', 'Quel numéro appeler si je vois un incendie ?'),
      r: L(
        'Liga 112 e indica o local o mais exato possível. Afasta-te do fogo e do fumo e não tentes apagar incêndios florestais por tua conta.',
        'Call 112 and give the location as precisely as you can. Move away from the fire and the smoke and do not try to put out wildfires yourself.',
        'Ruf die 112 an und nenne den Ort so genau wie möglich. Entferne dich von Feuer und Rauch und versuche nicht, Waldbrände selbst zu löschen.',
        'Appelez le 112 et indiquez le lieu le plus précisément possible. Éloignez-vous du feu et de la fumée et n\'essayez pas d\'éteindre seul un feu de forêt.'),
    },
    {
      p: L('Como vejo os incêndios perto de mim?', 'How do I see fires near me?', 'Wie sehe ich Brände in meiner Nähe?', 'Comment voir les incendies près de moi ?'),
      r: L(
        'Abre o mapa da PAROU: mostra os incêndios ativos em Portugal e as perturbações nos transportes à tua volta.',
        'Open the PAROU map: it shows the active fires in Portugal and the transport disruptions around you.',
        'Öffne die PAROU-Karte: Sie zeigt die aktiven Brände in Portugal und die Störungen im Verkehr in deiner Umgebung.',
        'Ouvrez la carte PAROU : elle affiche les incendies actifs au Portugal et les perturbations des transports autour de vous.'),
    },
  ];

  let corpo = `<h1>${d ? L(`Incêndios ativos ${html(d.em)}${d.alias ? ` (${html(d.alias)})` : ''} hoje`, `Active fires in ${html(rotuloDistrito(d))} today`, `Aktive Brände in ${html(rotuloDistrito(d))} heute`, `Incendies actifs aujourd'hui : ${html(rotuloDistrito(d))}`) : L('Incêndios ativos hoje em Portugal', 'Active fires in Portugal today', 'Aktive Brände heute in Portugal', 'Incendies actifs aujourd\'hui au Portugal')}</h1>`;
  if (!fresco) {
    corpo += `<p class="sub">${L('Não foi possível obter os dados da Proteção Civil neste momento.', 'The civil protection data could not be retrieved right now.', 'Die Daten des Zivilschutzes konnten gerade nicht abgerufen werden.', 'Les données de la Protection civile n\'ont pas pu être récupérées pour le moment.')}</p>`;
  } else if (n === 0) {
    corpo += `<p class="sub">${L(`Neste momento não há incêndios ativos registados ${html(onde)}.`, `Right now there are no active fires recorded ${html(onde)}.`, `Derzeit sind ${html(onde)} keine aktiven Brände registriert.`, `Aucun incendie actif n'est enregistré ${html(onde)} pour le moment.`)} ${L('Atualizado', 'Updated', 'Aktualisiert', 'Mis à jour')} ${html(atual)}.</p>`;
  } else {
    corpo += `<p class="sub">${L(
      `Há ${n} ${rotuloAtivos(n)} ${html(onde)} neste momento: ${emCurso} em curso e ${emResolucao} em resolução${operacionais ? `, com ${num(operacionais)} operacionais no terreno` : ''}. Atualizado ${html(atual)}.`,
      `There ${n === 1 ? 'is' : 'are'} ${n} ${rotuloAtivos(n)} ${html(onde)} right now: ${emCurso} ongoing and ${emResolucao} being resolved${operacionais ? `, with ${num(operacionais)} personnel on site` : ''}. Updated ${html(atual)}.`,
      `Derzeit ${n === 1 ? 'ist' : 'sind'} ${html(onde)} ${n} ${rotuloAtivos(n)} registriert: ${emCurso} laufend und ${emResolucao} in Abschluss${operacionais ? `, mit ${num(operacionais)} Einsatzkräften vor Ort` : ''}. Stand: ${html(atual)}.`,
      `Il y a ${n} ${rotuloAtivos(n)} ${html(onde)} en ce moment : ${emCurso} en cours et ${emResolucao} en cours de résolution${operacionais ? `, avec ${num(operacionais)} intervenants sur le terrain` : ''}. Mis à jour ${html(atual)}.`)}</p>`;
  }
  corpo += `<div class="aviso"><b>${L('Emergência? Liga 112.', 'Emergency? Call 112.', 'Notfall? Ruf die 112 an.', 'Urgence ? Appelez le 112.')}</b> ${L(
    'Esta página é informativa e não substitui os avisos da Proteção Civil nem as indicações das autoridades locais.',
    'This page is informational and does not replace civil protection warnings or the instructions of local authorities.',
    'Diese Seite dient der Information und ersetzt weder die Warnungen des Zivilschutzes noch die Anweisungen der örtlichen Behörden.',
    'Cette page est informative et ne remplace ni les avis de la Protection civile ni les consignes des autorités locales.')}</div>
<p><a class="btn laranja" href="/mapa">${L('Ver no mapa', 'See on the map', 'Auf der Karte ansehen', 'Voir sur la carte')}</a> <a class="btn claro" href="/alertas">${L('Alertas', 'Alerts', 'Warnungen', 'Alertes')}</a>${d && CIDADES.some((c) => c.slug === d.slug) ? ` <a class="btn claro" href="/cidade/${d.slug}">${L(`Transportes ${html(d.em)}`, `Transport in ${html(d.nome)}`, `Verkehr in ${html(d.nome)}`, `Transports : ${html(d.nome)}`)}</a>` : ''}</p>`;
  if (emIngles()) corpo += `<p class="nota">${L('', 'Place names, fire types and statuses come from the Portuguese civil protection data and are shown in Portuguese.', 'Ortsnamen, Brandarten und Status stammen aus den Daten des portugiesischen Zivilschutzes und werden auf Portugiesisch angezeigt.', 'Les noms de lieux, les types d\'incendie et les états proviennent des données de la Protection civile portugaise et sont affichés en portugais.')}</p>`;

  if (!fresco) {
    corpo += `<div class="cartao"><b>${L('Sem dados atuais', 'No current data', 'Keine aktuellen Daten', 'Pas de données à jour')}</b><p class="nota" style="margin:6px 0 0">${L(
      'A PAROU não conseguiu atualizar a lista de incêndios, por isso não é possível dizer se há ou não incêndios ativos. Consulta o <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> e, em caso de emergência, liga 112.',
      'PAROU could not refresh the fire list, so it cannot say whether there are active fires. Check <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> and, in an emergency, call 112.',
      'PAROU konnte die Brandliste nicht aktualisieren und kann daher nicht sagen, ob es aktive Brände gibt. Schau auf <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> nach und ruf im Notfall die 112 an.',
      'PAROU n\'a pas pu actualiser la liste des incendies et ne peut donc pas dire s\'il y a des incendies actifs. Consultez <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> et, en cas d\'urgence, appelez le 112.')}</p></div>`;
  } else if (n > 0) {
    corpo += `<div class="resumo duplo"><div><b>${n}</b><span>${rotuloAtivos(n)}</span></div><div><b>${emCurso}</b><span>${L('em curso', 'ongoing', 'laufend', 'en cours')}</span></div><div><b>${emResolucao}</b><span>${L('em resolução', 'being resolved', 'in Abschluss', 'en cours de résolution')}</span></div><div><b>${num(operacionais)}</b><span>${L('operacionais no terreno', 'personnel on site', 'Einsatzkräfte vor Ort', 'intervenants sur le terrain')}</span></div></div>
<h2>${L('Incêndios ativos agora', 'Active fires now', 'Jetzt aktive Brände', 'Incendies actifs en ce moment')}</h2><ul class="lista">${fogos.slice(0, 150).map((i) => linhaIncendio(i, !d)).join('')}</ul>${n > 150 ? `<p class="nota">${L(`A mostrar 150 de ${n}. Os restantes estão nas páginas de cada distrito.`, `Showing 150 of ${n}. The rest are on each district's page.`, `150 von ${n} werden angezeigt. Die übrigen stehen auf den Seiten der einzelnen Distrikte.`, `150 sur ${n} affichés. Les autres figurent sur la page de chaque district.`)}</p>` : ''}`;
  } else {
    corpo += `<div class="cartao"><b>${L('Sem incêndios ativos registados.', 'No active fires recorded.', 'Keine aktiven Brände registriert.', 'Aucun incendie actif enregistré.')}</b><p class="nota" style="margin:6px 0 0">${L(
      'Esta página atualiza-se sozinha. Se vires fogo ou fumo, liga 112.',
      'This page updates itself. If you see fire or smoke, call 112.',
      'Diese Seite aktualisiert sich von selbst. Wenn du Feuer oder Rauch siehst, ruf die 112 an.',
      'Cette page se met à jour toute seule. Si vous voyez du feu ou de la fumée, appelez le 112.')}</p></div>`;
  }

  corpo += `<h2>${L('Incêndios por distrito', 'Fires by district', 'Brände nach Distrikt', 'Incendies par district')}</h2><div class="grelha estreita">${DISTRITOS.filter((x) => x.slug !== d?.slug).map((x) => {
    const k = porDistrito.get(x.slug) || 0;
    return `<a href="/incendios/${x.slug}"><b>${html(x.nome)}</b><small>${fresco ? (k ? `${k} ${rotuloAtivos(k)}` : L('Nenhum ativo', 'None active', 'Keiner aktiv', 'Aucun actif')) : L('Ver incêndios', 'See fires', 'Brände ansehen', 'Voir les incendies')}</small></a>`;
  }).join('')}</div>${d ? `<p><a href="/incendios">${L('Ver os incêndios de todo o país', 'See fires across the country', 'Brände im ganzen Land ansehen', 'Voir les incendies dans tout le pays')}</a></p>` : ''}
<h2>${L('Perguntas frequentes', 'Frequently asked questions', 'Häufige Fragen', 'Questions fréquentes')}</h2>${perguntas.map((q) => `<h3>${html(q.p)}</h3><p>${html(q.r)}</p>`).join('')}
<p class="nota">${L(
    'Fonte: <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> (VOST Portugal), com dados da Autoridade Nacional de Emergência e Proteção Civil (ANEPC). Utilização não comercial: a PAROU é gratuita e sem fins lucrativos.',
    'Source: <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> (VOST Portugal), with data from the National Emergency and Civil Protection Authority (ANEPC). Non-commercial use: PAROU is free and non-profit.',
    'Quelle: <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> (VOST Portugal), mit Daten der Nationalen Behörde für Notfälle und Zivilschutz (ANEPC). Nicht kommerzielle Nutzung: PAROU ist kostenlos und gemeinnützig.',
    'Source : <a href="https://fogos.pt" rel="noopener" target="_blank">Fogos.pt</a> (VOST Portugal), avec des données de l\'Autorité nationale d\'urgence et de protection civile (ANEPC). Usage non commercial : PAROU est gratuite et à but non lucratif.')}</p>`;

  const tituloBase = d
    ? L(`Incêndios ${d.em}${d.alias ? ` (${d.alias})` : ''} hoje: ativos agora | PAROU`, `Fires in ${rotuloDistrito(d)} today: active now | PAROU`, `Brände in ${rotuloDistrito(d)} heute: jetzt aktiv | PAROU`, `Incendies actifs aujourd'hui : ${rotuloDistrito(d)} | PAROU`)
    : L('Incêndios ativos hoje em Portugal: lista por distrito | PAROU', 'Active fires in Portugal today: list by district | PAROU', 'Aktive Brände heute in Portugal: Liste nach Distrikt | PAROU', 'Incendies actifs aujourd\'hui au Portugal : liste par district | PAROU');
  let descricao: string;
  if (!fresco) {
    descricao = L(
      `Incêndios ativos ${onde}, com local, estado e meios no terreno. Dados da Proteção Civil através do Fogos.pt. Em emergência, liga 112.`,
      `Active fires ${onde}, with location, status and resources on site. Civil protection data through Fogos.pt. In an emergency, call 112.`,
      `Aktive Brände ${onde}, mit Ort, Status und Einsatzkräften vor Ort. Daten des Zivilschutzes über Fogos.pt. Im Notfall die 112 anrufen.`,
      `Incendies actifs ${onde}, avec lieu, état et moyens sur le terrain. Données de la Protection civile via Fogos.pt. En cas d'urgence, appelez le 112.`);
  } else if (n === 0) {
    descricao = L(
      `Neste momento não há incêndios ativos registados ${onde}. Consulta a lista por distrito, com local, estado e meios no terreno. Dados do Fogos.pt.`,
      `Right now there are no active fires recorded ${onde}. Check the list by district, with location, status and resources on site. Data from Fogos.pt.`,
      `Derzeit sind ${onde} keine aktiven Brände registriert. Sieh dir die Liste nach Distrikt an, mit Ort, Status und Einsatzkräften vor Ort. Daten von Fogos.pt.`,
      `Aucun incendie actif n'est enregistré ${onde} pour le moment. Consultez la liste par district, avec lieu, état et moyens sur le terrain. Données de Fogos.pt.`);
  } else {
    descricao = L(
      `${n} ${rotuloAtivos(n)} ${onde} agora: ${emCurso} em curso e ${emResolucao} em resolução. Local, estado e meios no terreno. Dados do Fogos.pt, com a Proteção Civil.`,
      `${n} ${rotuloAtivos(n)} ${onde} now: ${emCurso} ongoing and ${emResolucao} being resolved. Location, status and resources on site. Data from Fogos.pt, with civil protection.`,
      `Jetzt ${n} ${rotuloAtivos(n)} ${onde}: ${emCurso} laufend und ${emResolucao} in Abschluss. Ort, Status und Einsatzkräfte vor Ort. Daten von Fogos.pt, mit dem Zivilschutz.`,
      `${n} ${rotuloAtivos(n)} ${onde} en ce moment : ${emCurso} en cours et ${emResolucao} en cours de résolution. Lieu, état et moyens sur le terrain. Données de Fogos.pt, avec la Protection civile.`);
  }
  return pagina({
    titulo: tituloBase,
    descricao,
    caminho: d ? `/incendios/${d.slug}` : '/incendios',
    corpo,
    migalhas: [
      { nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' },
      { nome: L('Incêndios', 'Fires', 'Brände', 'Incendies'), url: '/incendios' },
      ...(d ? [{ nome: d.nome, url: `/incendios/${d.slug}` }] : []),
    ],
    jsonld: [{
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: perguntas.map((q) => ({ '@type': 'Question', name: q.p, acceptedAnswer: { '@type': 'Answer', text: q.r } })),
    }],
  });
}

function normal(s: string) {
  return slug(s, 200).replace(/-/g, ' ');
}

// Nomes já sem acentos, guardados por linha e paragem (tratar 50 000 nomes a cada pesquisa parava o servidor ~140 ms)
const nomesNormais = new WeakMap<object, string[]>();
function normalGuardado(o: object, i: number, texto: string): string {
  let v = nomesNormais.get(o);
  if (!v) nomesNormais.set(o, (v = []));
  return (v[i] ??= normal(texto));
}

function paginaPesquisa(q: string): string {
  const ix = obterIndice()!;
  const termo = normal(q).trim();
  const linhas: Array<{ o: Operador; l: Linha }> = [];
  const paragens: Array<{ o: Operador; g: GrupoParagem }> = [];
  if (termo.length >= 2) {
    for (const o of ix.operadores) {
      for (const l of o.linhas) {
        const cod = normalGuardado(l, 0, l.codigo);
        if (cod === termo || normalGuardado(l, 1, `${l.codigo} ${l.nome}`).includes(termo)) linhas.push({ o, l });
        if (linhas.length > 60) break;
      }
      for (const g of o.paragens) {
        if (normalGuardado(g, 0, g.nome).includes(termo)) paragens.push({ o, g });
        if (paragens.length > 120) break;
      }
    }
    linhas.sort((a, b) => Number(normal(b.l.codigo) === termo) - Number(normal(a.l.codigo) === termo));
  }
  let corpo = `<h1>${L('Pesquisar linhas e paragens', 'Search lines and stops', 'Linien und Haltestellen suchen', 'Rechercher des lignes et des arrêts')}</h1>
<form class="pesquisa" action="/pesquisa" method="get" role="search"><input name="q" type="search" value="${html(q)}" placeholder="${L('Linha ou paragem', 'Line or stop', 'Linie oder Haltestelle', 'Ligne ou arrêt')}" aria-label="${L('Pesquisar', 'Search', 'Suchen', 'Rechercher')}" required minlength="2"><button class="btn" type="submit">${L('Pesquisar', 'Search', 'Suchen', 'Rechercher')}</button></form>`;
  if (termo.length >= 2) {
    corpo += `<h2>${L('Linhas', 'Lines', 'Linien', 'Lignes')} (${linhas.length})</h2>${linhas.length ? `<ul class="lista">${linhas.slice(0, 50).map(({ o, l }) => `<li><a href="${urlLinha(o, l)}">${chip(l)}<span class="t">${html(nomeLinha(l))}<small>${html(o.nome)}${l.nome ? ` · ${html(l.nome)}` : ''}</small></span></a></li>`).join('')}</ul>` : `<p class="nota">${L('Nenhuma linha encontrada.', 'No lines found.', 'Keine Linie gefunden.', 'Aucune ligne trouvée.')}</p>`}
<h2>${L('Paragens', 'Stops', 'Haltestellen', 'Arrêts')} (${paragens.length > 100 ? '100+' : paragens.length})</h2>${paragens.length ? `<ul class="lista">${paragens.slice(0, 100).map(({ o, g }) => `<li><a href="/paragens/${o.slug}/${g.slug}"><span class="t">${html(g.nome)}<small>${html(o.nome)}</small></span></a></li>`).join('')}</ul>` : `<p class="nota">${L('Nenhuma paragem encontrada.', 'No stops found.', 'Keine Haltestelle gefunden.', 'Aucun arrêt trouvé.')}</p>`}`;
  }
  return pagina({
    titulo: L(`Pesquisa${q ? `: ${q}` : ''} | PAROU`, `Search${q ? `: ${q}` : ''} | PAROU`, `Suche${q ? `: ${q}` : ''} | PAROU`, `Recherche${q ? ` : ${q}` : ''} | PAROU`),
    descricao: L('Pesquisa linhas e paragens de transportes públicos em Portugal.', 'Search public transport lines and stops in Portugal.', 'Suche Linien und Haltestellen des öffentlichen Verkehrs in Portugal.', 'Recherchez les lignes et les arrêts des transports publics au Portugal.'),
    caminho: '/pesquisa',
    corpo,
    indexar: false,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Pesquisa', 'Search', 'Suche', 'Recherche'), url: '/pesquisa' }],
  });
}

// ------------------------------------------------------------------------------------
// Sitemaps
// ------------------------------------------------------------------------------------
const POR_SITEMAP = 40000;
/** Paragens no sitemap: as mesmas que a página deixa indexar por visitas (paragensVisitadas.ts) */
/**
 * Paragem que vai para o Google: estações de metro, comboio, barco e elétrico sempre (são poucas, as pessoas procuram-nas
 * pelo nome e várias já estavam indexadas, ex.: Rossio, Cais do Sodré); paragens de autocarro só com visitas reais
 */
function paragemIndexavel(o: { slug: string; modo: string }, g: { slug: string }): boolean {
  return !/autocarro/i.test(o.modo || 'Autocarro') || paragemComVisitas(o.slug, g.slug);
}
function paragensDoSitemap(ix: NonNullable<ReturnType<typeof obterIndice>>): string[] {
  const r: string[] = [];
  for (const o of ix.operadores) for (const g of o.paragens) if (paragemIndexavel(o, g)) r.push(`/paragens/${o.slug}/${g.slug}`);
  return r;
}
/**
 * Sitemap. Com `linguas`, cada endereço leva as versões nas quatro línguas (hreflang) e sai na língua pedida
 * (`l`): /en/linhas/… para o sitemap inglês. Sem `linguas` (as paragens), sai só o endereço em português.
 */
interface UrlSitemap { loc: string; lastmod?: string; freq?: string; pri?: string; /** só existe em português para os motores de pesquisa */ soPt?: boolean; /** endereço próprio em cada língua (guias, greves) */ caminhos?: Record<Lang, string> }
function xml(urls: UrlSitemap[], opcoes: { l?: Lang; linguas?: boolean } = {}): string {
  const l = opcoes.l || 'pt';
  const versoes = (u: UrlSitemap): Array<[Lang, string]> => u.caminhos ? IDIOMAS.map((x) => [x, u.caminhos![x]]) : (u.loc === '/' ? IDIOMAS : COMPLETAS).map((x) => [x, urlNoIdioma(u.loc, x)]);
  const alt = (u: UrlSitemap) => opcoes.linguas && !u.soPt
    ? [...versoes(u).map(([x, c]) => `<xhtml:link rel="alternate" hreflang="${LANG_HTML[x]}" href="${html(SITE + c)}"/>`), `<xhtml:link rel="alternate" hreflang="x-default" href="${html(SITE + (u.caminhos && u.loc.startsWith('/guias') ? u.caminhos.en : u.loc))}"/>`].join('')
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${opcoes.linguas ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ''}>\n${urls.map((u) => `<url><loc>${html(SITE + (u.caminhos?.[l] ?? urlNoIdioma(u.loc, u.soPt ? 'pt' : l)))}</loc>${alt(u)}${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${u.freq ? `<changefreq>${u.freq}</changefreq>` : ''}${u.pri ? `<priority>${u.pri}</priority>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

function dataDados(): string {
  const b = getManifestData()?.built_at;
  const d = b ? DateTime.fromISO(String(b)) : DateTime.now();
  return (d.isValid ? d : DateTime.now()).toISODate() || '';
}

// ------------------------------------------------------------------------------------
// Páginas por cidade: "autocarros em Braga", "transportes Maia horários"… — operadores que
// servem a cidade, paragens principais (com ligação a cada uma) e perguntas frequentes.
// ------------------------------------------------------------------------------------
export { CIDADES };

function distKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

// "na Maia", "no Porto", "em Lisboa" / "in Lisbon"
const COM_NA = new Set(['Maia', 'Guarda', 'Covilhã', 'Póvoa de Varzim', 'Figueira da Foz', 'Amadora', 'Trofa', 'Moita', 'Calheta', 'Horta', 'Nazaré', 'Batalha', 'Lousã', 'Lourinhã',
  'Marinha Grande', 'Mealhada', 'Murtosa', 'Ribeira Brava', 'Ponta do Sol', 'Praia da Vitória', 'Ribeira Grande', 'Lagoa', 'Lagoa (Açores)', 'Póvoa de Lanhoso', 'Sertã', 'Povoação', 'Mêda', 'Pampilhosa da Serra', 'Madalena']);
const COM_NO = new Set(['Porto', 'Funchal', 'Seixal', 'Barreiro', 'Montijo', 'Bombarral', 'Cadaval', 'Cartaxo', 'Entroncamento', 'Fundão', 'Marco de Canaveses', 'Sabugal', 'Sardoal', 'Nordeste', 'Porto Santo',
  'Redondo', 'Gavião', 'Porto Moniz', 'Peso da Régua']);
const COM_NAS = new Set(['Caldas da Rainha', 'Velas', 'Lajes do Pico']);
function emCidade(nome: string): string {
  if (emIngles()) return L('', `in ${nome}`, `in ${nome}`, `à ${nome}`);
  return COM_NA.has(nome) ? `na ${nome}` : COM_NO.has(nome) ? `no ${nome}` : COM_NAS.has(nome) ? `nas ${nome}` : `em ${nome}`;
}

function paginaCidade(c: (typeof CIDADES)[number]): string {
  const ix = obterIndice()!;
  const emC = emCidade(c.nome);
  const porOperador: Array<{ op: Operador; n: number; perto: Array<{ g: GrupoParagem; d: number }> }> = [];
  for (const op of ix.operadores) {
    const perto: Array<{ g: GrupoParagem; d: number }> = [];
    for (const g of op.paragens) {
      if (Math.abs(g.lat - c.lat) > 0.1 || Math.abs(g.lon - c.lon) > 0.13) continue;
      if (!naCidade(c, g.lat, g.lon)) continue; // dentro do raio e na mesma margem do Tejo
      perto.push({ g, d: distKm(c, g) });
    }
    if (perto.length) porOperador.push({ op, n: perto.length, perto: perto.sort((a, b) => a.d - b.d) });
  }
  porOperador.sort((a, b) => b.n - a.n);
  const totalParagens = porOperador.reduce((n, x) => n + x.n, 0);
  // As linhas que passam na cidade, com o percurso (é o que as pessoas perguntam: «que autocarros há em Évora»)
  const daCidade = linhasDasCidades([c.slug]);
  const linhasDaqui = (op: Operador): string => {
    if (!daCidade) return '';
    const ls = linhasVisiveis(op).filter((l) => daCidade.has(l.routeId)).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt', { numeric: true }));
    if (!ls.length) return '';
    const itens = (xs: Linha[]) => `<ul class="lista">${xs.map((l) => `<li><a href="${urlLinha(op, l)}">${chip(l)}<span class="t">${html(l.nome || nomeLinha(l))}</span></a></li>`).join('')}</ul>`;
    const resto = ls.slice(10, 70);
    return `<h3>${L(`Linhas ${html(emC)}`, `Lines ${html(emC)}`, `Linien ${html(emC)}`, `Lignes ${html(emC)}`)} (${ls.length})</h3>${itens(ls.slice(0, 10))}${resto.length ? `<details><summary>${L('Mais linhas', 'More lines', 'Weitere Linien', 'Plus de lignes')} (${resto.length})</summary><div class="dentro">${itens(resto)}</div></details>` : ''}`;
  };
  const nomesOps = porOperador.map((x) => x.op.nome);
  const listaOps = juntarComE(nomesOps);
  const perguntas = [
    {
      p: L(`Como sei quando passa o próximo autocarro ${emC}?`, `How can I tell when the next bus is coming ${emC}?`, `Wie erfahre ich, wann der nächste Bus ${emC} kommt?`, `Comment savoir quand passe le prochain bus ${emC} ?`),
      r: L(
        `Abre a PAROU (parou.pt) e ativa a localização: vês as paragens à tua volta ${emC} e as próximas partidas de cada linha${porOperador.length ? ` (${listaOps})` : ''}, com tempo real quando o operador o disponibiliza.`,
        `Open PAROU (parou.pt) and turn on location: you see the stops around you ${emC} and the next departures for every line${porOperador.length ? ` (${listaOps})` : ''}, with real time when the operator provides it.`,
        `Öffne PAROU (parou.pt) und aktiviere den Standort: Du siehst die Haltestellen in deiner Nähe ${emC} und die nächsten Abfahrten jeder Linie${porOperador.length ? ` (${listaOps})` : ''}, mit Echtzeit, wenn das Verkehrsunternehmen sie bereitstellt.`,
        `Ouvrez PAROU (parou.pt) et activez la localisation : vous voyez les arrêts autour de vous ${emC} et les prochains départs de chaque ligne${porOperador.length ? ` (${listaOps})` : ''}, avec le temps réel quand l'opérateur le fournit.`),
    },
    {
      p: L(`Que transportes públicos há ${emC}?`, `What public transport is there ${emC}?`, `Welche öffentlichen Verkehrsmittel gibt es ${emC}?`, `Quels transports publics y a-t-il ${emC} ?`),
      r: porOperador.length
        ? L(
            `${emC.charAt(0).toUpperCase()}${emC.slice(1)} a PAROU tem ${num(totalParagens)} paragens de ${porOperador.length} ${porOperador.length === 1 ? 'operador' : 'operadores'}: ${listaOps}.`,
            `${emC.charAt(0).toUpperCase()}${emC.slice(1)} PAROU covers ${num(totalParagens)} stops from ${porOperador.length} ${porOperador.length === 1 ? 'operator' : 'operators'}: ${listaOps}.`,
            `${emC.charAt(0).toUpperCase()}${emC.slice(1)} deckt PAROU ${num(totalParagens)} Haltestellen von ${porOperador.length} Verkehrsunternehmen ab: ${listaOps}.`,
            `${emC.charAt(0).toUpperCase()}${emC.slice(1)}, PAROU couvre ${num(totalParagens)} arrêts de ${porOperador.length} ${porOperador.length === 1 ? 'opérateur' : 'opérateurs'} : ${listaOps}.`)
        : L(`A PAROU ainda não tem horários publicados para ${c.nome}.`, `PAROU does not have published timetables for ${c.nome} yet.`, `PAROU hat für ${c.nome} noch keine veröffentlichten Fahrpläne.`, `PAROU n'a pas encore d'horaires publiés pour ${c.nome}.`),
    },
    {
      p: L(`Os horários dos transportes de ${c.nome} são oficiais?`, `Are the ${c.nome} transport timetables official?`, `Sind die Fahrpläne des Nahverkehrs in ${c.nome} offiziell?`, `Les horaires des transports de ${c.nome} sont-ils officiels ?`),
      r: L(
        'Sim. Os horários vêm dos dados publicados pelos operadores (GTFS) e pelo IMT, e são atualizados todos os dias. Podem mudar sem aviso; em caso de dúvida confirma junto do operador.',
        'Yes. The timetables come from data published by the operators (GTFS) and by IMT, and are updated every day. They can change without notice; if in doubt, check with the operator.',
        'Ja. Die Fahrpläne stammen aus den von den Verkehrsunternehmen (GTFS) und vom IMT veröffentlichten Daten und werden täglich aktualisiert. Sie können sich ohne Vorankündigung ändern; im Zweifel frag beim Verkehrsunternehmen nach.',
        'Oui. Les horaires proviennent des données publiées par les opérateurs (GTFS) et par l\'IMT, et sont mis à jour chaque jour. Ils peuvent changer sans préavis ; en cas de doute, vérifiez auprès de l\'opérateur.'),
    },
    {
      p: L(`Há greves ou perturbações nos transportes ${emC} hoje?`, `Are there strikes or disruptions to public transport ${emC} today?`, `Gibt es heute Streiks oder Störungen im Nahverkehr ${emC}?`, `Y a-t-il des grèves ou des perturbations dans les transports ${emC} aujourd'hui ?`),
      r: L(
        'Na página de greves e nos Alertas da PAROU vês as greves anunciadas e as perturbações dos operadores, além dos avisos de mau tempo do IPMA.',
        'On the strikes page and in PAROU Alerts you see the announced strikes and the operators\' disruptions, plus IPMA bad-weather warnings.',
        'Auf der Streikseite und in den PAROU-Warnungen siehst du die angekündigten Streiks und Störungen der Verkehrsunternehmen sowie die Unwetterwarnungen des IPMA.',
        'Sur la page des grèves et dans les alertes PAROU, vous voyez les grèves annoncées et les perturbations des opérateurs, ainsi que les avis de mauvais temps de l\'IPMA.'),
    },
  ];
  let corpo = `<h1>${L(`Transportes públicos ${html(emC)}: horários e próximos autocarros`, `Public transport ${html(emC)}: timetables and next buses`, `Öffentlicher Verkehr ${html(emC)}: Fahrpläne und nächste Busse`, `Transports publics ${html(emC)} : horaires et prochains bus`)}</h1>
<p class="sub">${porOperador.length
    ? L(
        `Horários de ${listaOps} ${html(emC)} — ${num(totalParagens)} paragens, com as próximas partidas e tempo real quando disponível.`,
        `Timetables for ${listaOps} ${html(emC)} — ${num(totalParagens)} stops, with the next departures and real time when available.`,
        `Fahrpläne von ${listaOps} ${html(emC)} — ${num(totalParagens)} Haltestellen, mit den nächsten Abfahrten und Echtzeit, wenn verfügbar.`,
        `Horaires de ${listaOps} ${html(emC)} — ${num(totalParagens)} arrêts, avec les prochains départs et le temps réel quand il est disponible.`)
    : L(`Transportes perto de ti ${html(emC)}.`, `Transport near you ${html(emC)}.`, `Verkehrsmittel in deiner Nähe ${html(emC)}.`, `Transports près de vous ${html(emC)}.`)} ${L('Gratuito e sem anúncios.', 'Free and ad-free.', 'Kostenlos und werbefrei.', 'Gratuit et sans publicité.')}</p>
<p><a class="btn laranja" href="/">${L('Ver o que passa perto de mim', "See what's running near me", 'Sieh, was in meiner Nähe fährt', 'Voir ce qui passe près de moi')}</a> <a class="btn claro" href="/greves">${L('Greves hoje', 'Strikes today', 'Streiks heute', 'Grèves aujourd\'hui')}</a></p>`;
  for (const x of porOperador.slice(0, 8)) {
    corpo += `<h2>${html(x.op.nome)} ${html(emC)}</h2>
<p>${L(
      `${num(x.n)} paragens de ${html(x.op.modo.toLowerCase())} ${html(emC)}. <a href="/linhas/${x.op.slug}">Todas as linhas e horários ${html(x.op.nome)}</a>.`,
      `${num(x.n)} ${html(nomeModo(x.op.modo).toLowerCase())} stops ${html(emC)}. <a href="/linhas/${x.op.slug}">All ${html(x.op.nome)} lines and timetables</a>.`,
      `${num(x.n)} Haltestellen (${html(nomeModo(x.op.modo))}) ${html(emC)}. <a href="/linhas/${x.op.slug}">Alle Linien und Fahrpläne ${html(x.op.nome)}</a>.`,
      `${num(x.n)} arrêts de ${html(nomeModo(x.op.modo).toLowerCase())} ${html(emC)}. <a href="/linhas/${x.op.slug}">Toutes les lignes et horaires ${html(x.op.nome)}</a>.`)}</p>
${linhasDaqui(x.op)}
<h3>${L('Paragens mais centrais', 'Most central stops', 'Zentralste Haltestellen', 'Arrêts les plus centraux')}</h3>
<ul class="lista">${x.perto.slice(0, 12).map(({ g }) => `<li><a href="/paragens/${x.op.slug}/${g.slug}"><span class="t">${html(nomeBonito(g.nome))}</span></a></li>`).join('')}</ul>`;
  }
  const aeroporto = AEROPORTOS.find((a) => a.cidade === c.slug);
  const lugaresCidade = [...HOSPITAIS.map((x) => ({ tipo: 'hospital', x })), ...UNIVERSIDADES.map((x) => ({ tipo: 'universidade', x }))].filter(({ x }) => x.cidadeSlug === c.slug);
  if (lugaresCidade.length) corpo += `<h2>${L(`Hospitais e universidades ${html(emC)}`, `Hospitals and universities ${html(emC)}`, `Krankenhäuser und Universitäten ${html(emC)}`, `Hôpitaux et universités ${html(emC)}`)}</h2><p>${lugaresCidade.map(({ tipo, x }) => `<a href="/${tipo}/${x.slug}">${html(x.nome)}</a>`).join(' · ')}</p>`;
  if (aeroporto) corpo += `<p><a class="btn claro" href="/aeroporto/${aeroporto.slug}">${L(`Transportes no ${html(aeroporto.nome)}`, `Getting to and from ${html(aeroporto.nomeEn)}`, `Verbindungen ab ${html(aeroporto.nomeEn)}`, `Transports depuis ${html(aeroporto.nomeEn)}`)}</a></p>`;
  corpo += `<h2>${L('Perguntas frequentes', 'Frequently asked questions', 'Häufige Fragen', 'Questions fréquentes')}</h2>${perguntas.map((q) => `<h3>${html(q.p)}</h3><p>${html(q.r)}</p>`).join('')}
<h2>${L('Outras cidades', 'Other cities', 'Weitere Städte', 'Autres villes')}</h2><p class="localidades">${CIDADES.filter((o) => o.slug !== c.slug).sort((a, b) => distKm(c, a) - distKm(c, b)).slice(0, 14).map((o) => `<a href="/cidade/${o.slug}">${html(o.nome)}</a>`).join('')}<a href="/cidades">${L('Todas', 'All', 'Alle', 'Toutes')}</a></p>`;
  return pagina({
    titulo: L(`Autocarros e transportes ${emC}: horários e paragens | PAROU`, `Buses and public transport ${emC}: timetables and stops | PAROU`, `Busse und öffentlicher Verkehr ${emC}: Fahrpläne und Haltestellen | PAROU`, `Bus et transports publics ${emC} : horaires et arrêts | PAROU`),
    descricao: L(
      `Horários dos transportes públicos ${emC}${porOperador.length ? ` (${nomesOps.slice(0, 3).join(', ')})` : ''}: próximos autocarros, paragens perto de ti, greves e alertas. Grátis e sem anúncios.`,
      `Public transport timetables ${emC}${porOperador.length ? ` (${nomesOps.slice(0, 3).join(', ')})` : ''}: next buses, stops near you, strikes and alerts. Free and ad-free.`,
      `Fahrpläne des öffentlichen Verkehrs ${emC}${porOperador.length ? ` (${nomesOps.slice(0, 3).join(', ')})` : ''}: nächste Busse, Haltestellen in deiner Nähe, Streiks und Warnungen. Kostenlos und werbefrei.`,
      `Horaires des transports publics ${emC}${porOperador.length ? ` (${nomesOps.slice(0, 3).join(', ')})` : ''} : prochains bus, arrêts près de vous, grèves et alertes. Gratuit et sans publicité.`),
    caminho: `/cidade/${c.slug}`,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Cidades', 'Cities', 'Städte', 'Villes'), url: '/cidades' }, { nome: c.nome, url: `/cidade/${c.slug}` }],
    jsonld: [{
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: perguntas.map((q) => ({ '@type': 'Question', name: q.p, acceptedAnswer: { '@type': 'Answer', text: q.r } })),
    }],
  });
}

// ------------------------------------------------------------------------------------
// Aeroportos (/aeroporto/lisboa, /aeroporto/porto…): que linhas param no aeroporto, para onde vão e a primeira
// e última partida de hoje. Uma página por aeroporto, só com dados dos horários (sem texto de enchimento).
// ------------------------------------------------------------------------------------
interface LinhaNoAeroporto extends LinhaAeroporto { linha: Linha; op: Operador; paragem: GrupoParagem }
function linhasNoAeroporto(a: Aeroporto): LinhaNoAeroporto[] { return linhasNoLugar(a); }
/** Linhas que param nas paragens a menos de `raio` metros (aeroporto, hospital, universidade) */
function linhasNoLugar(a: { lat: number; lon: number; raio: number }): LinhaNoAeroporto[] {
  const ix = obterIndice()!;
  const porLinha = new Map<string, LinhaNoAeroporto>();
  for (const { g } of paragensPerto(a.lat, a.lon, a.raio, 80)) {
    const op = ix.operadores.find((o) => o.feedId === g.feedId);
    if (!op) continue;
    let achadas: Array<{ routeId: string; destinos: string[]; primeira: number | null; ultima: number | null }> = [];
    try { achadas = linhasDaParagem(g.stopIds); } catch { /* sem horários desta paragem */ }
    if (!achadas.length) {
      // Operadores com horários pedidos à API (UNIR, Carris Metropolitana): só se sabe que linhas lá passam
      try {
        const ids = g.stopIds.slice(0, 8);
        const rows = getDatabase().prepare(`SELECT DISTINCT route_id FROM stop_routes WHERE stop_id IN (${ids.map(() => '?').join(',')})`).all(...ids) as Array<{ route_id: string }>;
        achadas = rows.map((r) => ({ routeId: r.route_id, destinos: [], primeira: null, ultima: null }));
      } catch { /* tabela sem estas paragens */ }
    }
    for (const x of achadas) {
      const l = ix.linhaPorRoute.get(x.routeId) || ix.linhaPorRoute.get(`cm:${x.routeId}`);
      if (!l || ehPercursoEvento(l)) continue;
      const modo = op.modo !== 'Autocarro' ? op.modo : modoDoTipo(l.tipo);
      // CP: «Regional» é o código de muitas linhas diferentes; conta a família (linha principal)
      const chave = FEEDS_COM_FAMILIAS.has(op.feedId) ? `${op.slug}|${linhaPrincipal(op, l).slug}` : `${op.slug}|${l.codigo}`;
      const atual = porLinha.get(chave);
      if (!atual) {
        porLinha.set(chave, { codigo: l.codigo, operador: op.nome, modo, destinos: x.destinos.slice(0, 3), primeira: x.primeira, ultima: x.ultima, linha: linhaPrincipal(op, l), op, paragem: g });
        continue;
      }
      // A mesma linha noutra paragem do aeroporto (ou noutro sentido): junta destinos e horas
      for (const d of x.destinos) if (!atual.destinos.includes(d) && atual.destinos.length < 4) atual.destinos.push(d);
      if (x.primeira != null && (atual.primeira == null || x.primeira < atual.primeira)) atual.primeira = x.primeira;
      if (x.ultima != null && (atual.ultima == null || x.ultima > atual.ultima)) atual.ultima = x.ultima;
    }
  }
  return ordenarLinhasAeroporto(Array.from(porLinha.values()));
}

function nomeAeroporto(a: Aeroporto): string {
  return L(a.nome, a.nomeEn, a.nomeEn, a.nomeEn);
}

function paginaAeroporto(a: Aeroporto): string {
  const linhas = linhasNoAeroporto(a);
  const r = resumoAeroporto(linhas);
  const nome = nomeAeroporto(a);
  const cidade = CIDADES.find((c) => c.slug === a.cidade);
  const modosTxt = juntarComE(r.modos.map((m) => (emIngles() ? nomeModo(m).toLowerCase() : m.toLowerCase())));
  const resposta = r.linhas
    ? L(
        `Hoje param no ${a.nome} (${a.iata}) ${r.linhas} ${r.linhas === 1 ? 'linha' : 'linhas'} de ${modosTxt}, de ${juntarComE(r.operadores)}.${r.primeira ? ` A primeira partida é às ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? ` e a última às ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`,
        `${r.linhas} ${modosTxt} ${r.linhas === 1 ? 'line stops' : 'lines stop'} at ${a.nomeEn} (${a.iata}) today, run by ${juntarComE(r.operadores)}.${r.primeira ? ` The first departure is at ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? ` and the last at ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`,
        `Heute halten am ${a.nomeEn} (${a.iata}) ${r.linhas} Linien (${modosTxt}) von ${juntarComE(r.operadores)}.${r.primeira ? ` Erste Abfahrt um ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? `, letzte um ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`,
        `Aujourd'hui, ${r.linhas} lignes (${modosTxt}) de ${juntarComE(r.operadores)} desservent ${a.nomeEn} (${a.iata}).${r.primeira ? ` Premier départ à ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? `, dernier à ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`)
    : L(
        `Os horários publicados ainda não mostram linhas a parar no ${a.nome}.`,
        `The published timetables do not show any line stopping at ${a.nomeEn} yet.`,
        `Die veröffentlichten Fahrpläne zeigen noch keine Linie am ${a.nomeEn}.`,
        `Les horaires publiés n'indiquent encore aucune ligne à ${a.nomeEn}.`);
  let corpo = `<h1>${L(`${html(a.nome)}: autocarros, metro e horários`, `${html(a.nomeEn)}: buses, metro and timetables`, `${html(a.nomeEn)}: Busse, Metro und Fahrpläne`, `${html(a.nomeEn)} : bus, métro et horaires`)}</h1>
<p class="sub">${html(resposta)}</p>
<p><a class="btn laranja" href="/?local=${a.lat.toFixed(5)},${a.lon.toFixed(5)}&amp;nome=${encodeURIComponent(nome)}">${L('Ver as próximas partidas em tempo real', 'See the next departures in real time', 'Nächste Abfahrten in Echtzeit', 'Voir les prochains départs en temps réel')}</a></p>`;
  if (linhas.length) {
    corpo += `<h2>${L('Linhas que param no aeroporto', 'Lines that stop at the airport', 'Linien am Flughafen', 'Lignes qui desservent l\'aéroport')}</h2><ul class="lista">${linhas.map((x) => `<li><a href="${urlLinha(x.op, x.linha)}">${chip(x.linha)}<span class="t">${html(nomeLinha(x.linha))} · ${html(x.op.nome)}<small>${x.destinos.length ? `${L('para', 'to', 'nach', 'vers')} ${html(x.destinos.join(' · '))}` : html(x.linha.nome)}</small></span><span class="dir">${x.primeira != null && x.ultima != null ? `${hora(x.primeira)}–${hora(x.ultima)}` : ''}</span></a></li>`).join('')}</ul>
<p class="nota">${L('Horas: primeira e última passagem de hoje no aeroporto. Sem horas: o operador só publica o horário em cada paragem.', 'Times: first and last departure at the airport today. No times: the operator only publishes the timetable per stop.', 'Uhrzeiten: erste und letzte Abfahrt am Flughafen heute. Ohne Uhrzeit: Das Unternehmen veröffentlicht den Fahrplan nur pro Haltestelle.', 'Heures : premier et dernier départ à l\'aéroport aujourd\'hui. Sans heure : l\'opérateur ne publie l\'horaire que par arrêt.')}</p>`;
    const paragens = Array.from(new Map(linhas.map((x) => [`${x.op.slug}/${x.paragem.slug}`, x])).values());
    corpo += `<h2>${L('Paragens no aeroporto', 'Stops at the airport', 'Haltestellen am Flughafen', 'Arrêts à l\'aéroport')}</h2><ul class="lista">${paragens.map((x) => `<li><a href="/paragens/${x.op.slug}/${x.paragem.slug}"><span class="t">${html(x.paragem.nome)}<small>${html(x.op.nome)}</small></span></a></li>`).join('')}</ul>`;
  }
  corpo += `<p class="nota">${L(`Horários oficiais dos operadores (atualizados a ${html(dataBase())}). Em feriados, greves ou obras podem mudar.`, `Official operator timetables (updated ${html(dataBase())}). They may change on holidays, strikes or works.`, `Offizielle Fahrpläne der Unternehmen (Stand: ${html(dataBase())}). An Feiertagen, bei Streiks oder Bauarbeiten können sie sich ändern.`, `Horaires officiels des opérateurs (mis à jour le ${html(dataBase())}). Ils peuvent changer les jours fériés, en cas de grève ou de travaux.`)} <a href="/greves">${L('Greves hoje', 'Strikes today', 'Streiks heute', 'Grèves aujourd\'hui')}</a>${cidade ? ` · <a href="/cidade/${cidade.slug}">${L(`Transportes ${html(emCidade(cidade.nome))}`, `Public transport in ${html(cidade.nome)}`, `Nahverkehr in ${html(cidade.nome)}`, `Transports à ${html(cidade.nome)}`)}</a>` : ''}</p>
<h2>${L('Outros aeroportos', 'Other airports', 'Weitere Flughäfen', 'Autres aéroports')}</h2><p>${AEROPORTOS.filter((o) => o.slug !== a.slug).map((o) => `<a href="/aeroporto/${o.slug}">${html(nomeAeroporto(o))}</a>`).join(' · ')}</p>`;
  const codigos = linhas.slice(0, 5).map((x) => x.codigo);
  return pagina({
    titulo: L(`${a.nome} (${a.iata}): autocarros, metro e horários | PAROU`, `${a.nomeEn} (${a.iata}): buses, metro and timetables | PAROU`, `${a.nomeEn} (${a.iata}): Busse, Metro und Fahrpläne | PAROU`, `${a.nomeEn} (${a.iata}) : bus, métro et horaires | PAROU`),
    descricao: cabe(
      `${resposta}${codigos.length ? L(` Linhas ${codigos.join(', ')}.`, ` Lines ${codigos.join(', ')}.`, ` Linien ${codigos.join(', ')}.`, ` Lignes ${codigos.join(', ')}.`) : ''}`,
      resposta,
      L(`Que transportes há no ${a.nome}, para onde vão e a que horas: horários oficiais na PAROU.`, `Public transport at ${a.nomeEn}: where it goes and when, from official timetables on PAROU.`, `Nahverkehr am ${a.nomeEn}: wohin und wann, nach offiziellen Fahrplänen bei PAROU.`, `Transports à ${a.nomeEn} : où et quand, d'après les horaires officiels sur PAROU.`)),
    caminho: `/aeroporto/${a.slug}`,
    // Sem nenhuma linha (dados em falta) a página fica no ar, mas não se indexa: seria uma página vazia
    indexar: linhas.length > 0,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Aeroportos', 'Airports', 'Flughäfen', 'Aéroports'), url: '/aeroportos' }, { nome, url: `/aeroporto/${a.slug}` }],
    jsonld: [{
      '@context': 'https://schema.org',
      '@type': 'Airport',
      name: a.nomeOficial,
      alternateName: [a.nome, a.nomeEn],
      iataCode: a.iata,
      geo: { '@type': 'GeoCoordinates', latitude: a.lat, longitude: a.lon },
      address: { '@type': 'PostalAddress', addressCountry: 'PT' },
    }],
  });
}


// ------------------------------------------------------------------------------------
// Hospitais e universidades (/hospital/sao-joao-porto, /universidade/uminho-gualtar-braga…): as mesmas contas dos
// aeroportos. Só se indexam com linhas e com uma paragem perto que diga o nome do sítio (ver src/seo/lugares.ts).
// ------------------------------------------------------------------------------------
const LUGARES: Record<TipoLugar, Lugar[]> = { hospital: HOSPITAIS, universidade: UNIVERSIDADES };
const PLURAL_LUGAR: Record<TipoLugar, string> = { hospital: 'hospitais', universidade: 'universidades' };
/** Confirma o lugar só pelos nomes das paragens perto (sem base de dados: serve para o sitemap) */
function lugarConfirmado(x: Lugar): boolean {
  return paragemConfirmaLugar(paragensPerto(x.lat, x.lon, x.raio, 80).map(({ g }) => g.nome), x);
}
/** Indexa-se só com linhas hoje e uma paragem que diga o nome do sítio. A página e o sitemap usam esta mesma regra. */
function lugarIndexavel(x: Lugar): boolean {
  return lugarConfirmado(x) && linhasNoLugar(x).length > 0;
}
function tituloLugar(x: Lugar): string {
  const comCidade = x.nome.toLowerCase().includes(x.cidade.toLowerCase()) ? x.nome : `${x.nome} (${x.cidade})`;
  return comCidade;
}
function paginaLugar(tipo: TipoLugar, x: Lugar): string {
  const linhas = linhasNoLugar(x);
  const r = resumoAeroporto(linhas);
  const confirmado = lugarConfirmado(x);
  const nomeT = tituloLugar(x);
  const modosTxt = juntarComE(r.modos.map((m) => (emIngles() ? nomeModo(m).toLowerCase() : m.toLowerCase())));
  const ops = juntarComE(r.operadores);
  const resposta = r.linhas
    ? L(
        `${x.nome} (${x.cidade}): hoje param nas paragens a menos de ${x.raio} metros ${r.linhas} ${r.linhas === 1 ? 'linha' : 'linhas'} de ${modosTxt} (${ops}).${r.primeira ? ` A primeira partida é às ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? ` e a última às ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`,
        `${x.nome} (${x.cidade}): ${r.linhas} ${modosTxt} ${r.linhas === 1 ? 'line stops' : 'lines stop'} within ${x.raio} metres today (${ops}).${r.primeira ? ` The first departure is at ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? ` and the last at ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`,
        `${x.nome} (${x.cidade}): Heute halten im Umkreis von ${x.raio} Metern ${r.linhas} Linien (${modosTxt}; ${ops}).${r.primeira ? ` Erste Abfahrt um ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? `, letzte um ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`,
        `${x.nome} (${x.cidade}) : aujourd'hui, ${r.linhas} lignes (${modosTxt} ; ${ops}) s'arrêtent à moins de ${x.raio} mètres.${r.primeira ? ` Premier départ à ${hora(r.primeira.secs)} (${r.primeira.codigo})` : ''}${r.ultima ? `, dernier à ${hora(r.ultima.secs)} (${r.ultima.codigo}).` : r.primeira ? '.' : ''}`)
    : L(`Os horários publicados ainda não mostram linhas perto de ${x.nome}.`, `The published timetables do not show any line near ${x.nome} yet.`, `Die veröffentlichten Fahrpläne zeigen noch keine Linie in der Nähe von ${x.nome}.`, `Les horaires publiés n'indiquent encore aucune ligne près de ${x.nome}.`);
  const cidade = CIDADES.find((c) => c.slug === x.cidadeSlug);
  let corpo = `<h1>${html(x.nome)}: ${L('como lá chegar de transportes públicos', 'getting there by public transport', 'Anreise mit öffentlichen Verkehrsmitteln', 'y aller en transports publics')}</h1>
<p class="sub resposta">${html(resposta)}</p>
<p><a class="btn laranja" href="/?local=${x.lat.toFixed(5)},${x.lon.toFixed(5)}&amp;nome=${encodeURIComponent(x.nome)}">${L('Ver as próximas partidas em tempo real', 'See the next departures in real time', 'Nächste Abfahrten in Echtzeit', 'Voir les prochains départs en temps réel')}</a></p>`;
  if (linhas.length) {
    corpo += `<h2>${L('Linhas que param perto', 'Lines that stop nearby', 'Linien in der Nähe', 'Lignes qui s\'arrêtent à proximité')}</h2><ul class="lista">${linhas.map((y) => `<li><a href="${urlLinha(y.op, y.linha)}">${chip(y.linha)}<span class="t">${html(nomeLinha(y.linha))} · ${html(y.op.nome)}<small>${y.destinos.length ? `${L('para', 'to', 'nach', 'vers')} ${html(y.destinos.join(' · '))}` : html(y.linha.nome)}</small></span><span class="dir">${y.primeira != null && y.ultima != null ? `${hora(y.primeira)}–${hora(y.ultima)}` : ''}</span></a></li>`).join('')}</ul>
<p class="nota">${L('Horas: primeira e última passagem de hoje nestas paragens. Sem horas: o operador só publica o horário em cada paragem.', 'Times: first and last departure at these stops today. No times: the operator only publishes the timetable per stop.', 'Uhrzeiten: erste und letzte Abfahrt heute an diesen Haltestellen. Ohne Uhrzeit: Das Unternehmen veröffentlicht den Fahrplan nur pro Haltestelle.', 'Heures : premier et dernier départ aujourd\'hui à ces arrêts. Sans heure : l\'opérateur ne publie l\'horaire que par arrêt.')}</p>`;
    const paragens = Array.from(new Map(linhas.map((y) => [`${y.op.slug}/${y.paragem.slug}`, y])).values());
    corpo += `<h2>${L('Paragens perto', 'Stops nearby', 'Haltestellen in der Nähe', 'Arrêts à proximité')}</h2><ul class="lista">${paragens.map((y) => `<li><a href="/paragens/${y.op.slug}/${y.paragem.slug}"><span class="t">${html(y.paragem.nome)}<small>${html(y.op.nome)}</small></span></a></li>`).join('')}</ul>`;
  }
  const irmaos = LUGARES[tipo].filter((o) => o.slug !== x.slug && o.cidadeSlug === x.cidadeSlug);
  corpo += `<p class="nota">${L(`Horários oficiais dos operadores (atualizados a ${html(dataBase())}). Em feriados, greves ou obras podem mudar.`, `Official operator timetables (updated ${html(dataBase())}). They may change on holidays, strikes or works.`, `Offizielle Fahrpläne der Unternehmen (Stand: ${html(dataBase())}). An Feiertagen, bei Streiks oder Bauarbeiten können sie sich ändern.`, `Horaires officiels des opérateurs (mis à jour le ${html(dataBase())}). Ils peuvent changer les jours fériés, en cas de grève ou de travaux.`)} <a href="/greves">${L('Greves hoje', 'Strikes today', 'Streiks heute', 'Grèves aujourd\'hui')}</a>${cidade ? ` · <a href="/cidade/${cidade.slug}">${L(`Transportes ${html(emCidade(cidade.nome))}`, `Public transport in ${html(cidade.nome)}`, `Nahverkehr in ${html(cidade.nome)}`, `Transports à ${html(cidade.nome)}`)}</a>` : ''}</p>
${irmaos.length ? `<h2>${tipo === 'hospital' ? L(`Outros hospitais ${html(emCidade(x.cidade))}`, `Other hospitals in ${html(x.cidade)}`, `Weitere Krankenhäuser in ${html(x.cidade)}`, `Autres hôpitaux à ${html(x.cidade)}`) : L(`Outros polos ${html(emCidade(x.cidade))}`, `Other campuses in ${html(x.cidade)}`, `Weitere Standorte in ${html(x.cidade)}`, `Autres campus à ${html(x.cidade)}`)}</h2><p>${irmaos.map((o) => `<a href="/${tipo}/${o.slug}">${html(o.nome)}</a>`).join(' · ')}</p>` : ''}
<p><a href="/${PLURAL_LUGAR[tipo]}">${tipo === 'hospital' ? L('Todos os hospitais', 'All hospitals', 'Alle Krankenhäuser', 'Tous les hôpitaux') : L('Todas as universidades', 'All universities', 'Alle Universitäten', 'Toutes les universités')}</a></p>`;
  const codigos = linhas.slice(0, 5).map((y) => y.codigo);
  return pagina({
    titulo: L(`${nomeT}: autocarros, metro e horários | PAROU`, `${nomeT}: buses, metro and timetables | PAROU`, `${nomeT}: Busse, Metro und Fahrpläne | PAROU`, `${nomeT} : bus, métro et horaires | PAROU`),
    descricao: cabe(
      `${resposta}${codigos.length ? L(` Linhas ${codigos.join(', ')}.`, ` Lines ${codigos.join(', ')}.`, ` Linien ${codigos.join(', ')}.`, ` Lignes ${codigos.join(', ')}.`) : ''}`,
      resposta,
      L(`Que transportes param junto a ${x.nome}, para onde vão e a que horas: horários oficiais na PAROU.`, `Public transport near ${x.nome}: where it goes and when, from official timetables on PAROU.`, `Nahverkehr bei ${x.nome}: wohin und wann, nach offiziellen Fahrplänen bei PAROU.`, `Transports près de ${x.nome} : où et quand, d'après les horaires officiels sur PAROU.`)),
    caminho: `/${tipo}/${x.slug}`,
    // Sem linhas, ou sem nenhuma paragem perto com o nome do sítio: fica no ar mas não se indexa
    indexar: linhas.length > 0 && confirmado,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: tipo === 'hospital' ? L('Hospitais', 'Hospitals', 'Krankenhäuser', 'Hôpitaux') : L('Universidades', 'Universities', 'Universitäten', 'Universités'), url: `/${PLURAL_LUGAR[tipo]}` }, { nome: x.nome, url: `/${tipo}/${x.slug}` }],
    jsonld: [{
      '@context': 'https://schema.org',
      '@type': tipo === 'hospital' ? 'Hospital' : 'CollegeOrUniversity',
      name: x.nome,
      geo: { '@type': 'GeoCoordinates', latitude: x.lat, longitude: x.lon },
      address: { '@type': 'PostalAddress', addressLocality: x.cidade, addressCountry: 'PT' },
    }],
  });
}
function paginaLugares(tipo: TipoLugar): string {
  const lista = LUGARES[tipo];
  const h = tipo === 'hospital'
    ? L('Como ir para os hospitais de transportes públicos', 'Getting to hospitals by public transport', 'Mit öffentlichen Verkehrsmitteln zu den Krankenhäusern', 'Aller aux hôpitaux en transports publics')
    : L('Como ir para as universidades de transportes públicos', 'Getting to universities by public transport', 'Mit öffentlichen Verkehrsmitteln zu den Universitäten', 'Aller aux universités en transports publics');
  const corpo = `<h1>${h}</h1>
<p class="sub">${L('Que autocarros, metro e comboios param perto de cada um, para onde vão e a primeira e última partida de hoje, a partir dos horários oficiais.', 'Which buses, metro and trains stop near each one, where they go and today\'s first and last departure, from the official timetables.', 'Welche Busse, Metros und Züge in der Nähe halten, wohin sie fahren und die erste und letzte Abfahrt von heute, nach den offiziellen Fahrplänen.', 'Quels bus, métros et trains s\'arrêtent à proximité, où ils vont et le premier et dernier départ du jour, d\'après les horaires officiels.')}</p>
<ul class="lista">${lista.map((x) => `<li><a href="/${tipo}/${x.slug}"><span class="t">${html(x.nome)}<small>${html(x.cidade)}</small></span></a></li>`).join('')}</ul>`;
  return pagina({
    titulo: tipo === 'hospital'
      ? L('Hospitais: autocarros, metro e horários para lá chegar | PAROU', 'Hospitals in Portugal: buses, metro and timetables | PAROU', 'Krankenhäuser in Portugal: Busse, Metro und Fahrpläne | PAROU', 'Hôpitaux au Portugal : bus, métro et horaires | PAROU')
      : L('Universidades: autocarros, metro e horários para lá chegar | PAROU', 'Universities in Portugal: buses, metro and timetables | PAROU', 'Universitäten in Portugal: Busse, Metro und Fahrpläne | PAROU', 'Universités au Portugal : bus, métro et horaires | PAROU'),
    descricao: tipo === 'hospital'
      ? L('Como ir para os principais hospitais de Lisboa, Porto, Coimbra, Braga, Faro e outras cidades: linhas, paragens e horários oficiais.', 'Getting to the main hospitals in Lisbon, Porto, Coimbra, Braga, Faro and other cities: lines, stops and official timetables.', 'So kommst du zu den wichtigsten Krankenhäusern in Lissabon, Porto, Coimbra, Braga, Faro und anderen Städten: Linien, Haltestellen und Fahrpläne.', 'Aller aux principaux hôpitaux de Lisbonne, Porto, Coimbra, Braga, Faro et d\'autres villes : lignes, arrêts et horaires officiels.')
      : L('Como ir para as universidades e polos de Lisboa, Porto, Coimbra, Braga, Aveiro, Faro e outras cidades: linhas, paragens e horários oficiais.', 'Getting to universities and campuses in Lisbon, Porto, Coimbra, Braga, Aveiro, Faro and other cities: lines, stops and timetables.', 'So kommst du zu den Universitäten in Lissabon, Porto, Coimbra, Braga, Aveiro, Faro und anderen Städten: Linien, Haltestellen und Fahrpläne.', 'Aller aux universités de Lisbonne, Porto, Coimbra, Braga, Aveiro, Faro et d\'autres villes : lignes, arrêts et horaires officiels.'),
    caminho: `/${PLURAL_LUGAR[tipo]}`,
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: tipo === 'hospital' ? L('Hospitais', 'Hospitals', 'Krankenhäuser', 'Hôpitaux') : L('Universidades', 'Universities', 'Universitäten', 'Universités'), url: `/${PLURAL_LUGAR[tipo]}` }],
  });
}

function paginaAeroportos(): string {
  const corpo = `<h1>${L('Transportes nos aeroportos de Portugal', 'Public transport at Portugal\'s airports', 'Nahverkehr an Portugals Flughäfen', 'Transports dans les aéroports du Portugal')}</h1>
<p class="sub">${L('Que autocarros, metro e comboios param em cada aeroporto, para onde vão e a primeira e última partida de hoje, a partir dos horários oficiais.', 'Which buses, metro and trains stop at each airport, where they go and today\'s first and last departure, from the official timetables.', 'Welche Busse, Metros und Züge an jedem Flughafen halten, wohin sie fahren und die erste und letzte Abfahrt von heute, nach den offiziellen Fahrplänen.', 'Quels bus, métros et trains desservent chaque aéroport, où ils vont et le premier et dernier départ du jour, d\'après les horaires officiels.')}</p>
<ul class="lista">${AEROPORTOS.map((a) => `<li><a href="/aeroporto/${a.slug}"><span class="t">${html(nomeAeroporto(a))}<small>${html(a.nomeOficial)} · ${a.iata}</small></span></a></li>`).join('')}</ul>`;
  return pagina({
    titulo: L('Aeroportos de Portugal: autocarros, metro e horários | PAROU', 'Portugal airports: buses, metro and timetables | PAROU', 'Flughäfen in Portugal: Busse, Metro und Fahrpläne | PAROU', 'Aéroports du Portugal : bus, métro et horaires | PAROU'),
    descricao: L('Transportes públicos nos aeroportos de Lisboa, Porto, Faro, Madeira e Ponta Delgada: linhas, destinos e horários oficiais.', 'Public transport at Lisbon, Porto, Faro, Madeira and Ponta Delgada airports: lines, destinations and official timetables.', 'Nahverkehr an den Flughäfen Lissabon, Porto, Faro, Madeira und Ponta Delgada: Linien, Ziele und offizielle Fahrpläne.', 'Transports publics aux aéroports de Lisbonne, Porto, Faro, Madère et Ponta Delgada : lignes, destinations et horaires officiels.'),
    caminho: '/aeroportos',
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Aeroportos', 'Airports', 'Flughäfen', 'Aéroports'), url: '/aeroportos' }],
  });
}

function paginaCidades(): string {
  const corpo = `<h1>${L('Transportes públicos por cidade', 'Public transport by city', 'Öffentlicher Verkehr nach Stadt', 'Transports publics par ville')}</h1>
<p class="sub">${L(
    'Horários de autocarros, metro, comboios e barcos nas cidades de Portugal, com as paragens de cada operador e os próximos transportes em tempo real.',
    'Timetables for buses, metro, trains and boats in Portuguese cities, with each operator\'s stops and the next departures in real time.',
    'Fahrpläne für Busse, U-Bahnen, Züge und Fähren in portugiesischen Städten, mit den Haltestellen jedes Verkehrsunternehmens und den nächsten Abfahrten in Echtzeit.',
    'Horaires des bus, métros, trains et bateaux dans les villes du Portugal, avec les arrêts de chaque opérateur et les prochains départs en temps réel.')}</p>
<div class="grelha">${CIDADES.slice(0, N_CIDADES_PRINCIPAIS).map((c) => `<a href="/cidade/${c.slug}"><b>${html(c.nome)}</b><small>${L('Horários e paragens', 'Timetables and stops', 'Fahrpläne und Haltestellen', 'Horaires et arrêts')}</small></a>`).join('')}</div>
<h2>${L('Mais localidades', 'More towns', 'Weitere Orte', 'Autres localités')}</h2><p class="localidades">${CIDADES.slice(N_CIDADES_PRINCIPAIS).map((c) => `<a href="/cidade/${c.slug}">${html(c.nome)}</a>`).join('')}</p>`;
  return pagina({
    titulo: L('Transportes públicos por cidade em Portugal: horários | PAROU', 'Public transport by city in Portugal: timetables | PAROU', 'Öffentlicher Verkehr nach Stadt in Portugal: Fahrpläne | PAROU', 'Transports publics par ville au Portugal : horaires | PAROU'),
    descricao: L(
      'Horários de autocarros, metro e comboios em Lisboa, Porto, Braga, Coimbra, Faro, Maia, Gaia, Sintra e mais cidades de Portugal. Próximos transportes em tempo real.',
      'Bus, metro and train timetables in Lisboa, Porto, Braga, Coimbra, Faro, Maia, Gaia, Sintra and more cities in Portugal. Next departures in real time.',
      'Fahrpläne für Bus, U-Bahn und Zug in Lisboa, Porto, Braga, Coimbra, Faro, Maia, Gaia, Sintra und weiteren Städten in Portugal. Nächste Abfahrten in Echtzeit.',
      'Horaires de bus, métro et train à Lisboa, Porto, Braga, Coimbra, Faro, Maia, Gaia, Sintra et dans d\'autres villes du Portugal. Prochains départs en temps réel.'),
    caminho: '/cidades',
    corpo,
    migalhas: [{ nome: L('Início', 'Home', 'Start', 'Accueil'), url: '/' }, { nome: L('Cidades', 'Cities', 'Städte', 'Villes'), url: '/cidades' }],
  });
}

export const PAGINAS_APP: Array<{ loc: string; freq: string; pri: string }> = [
  { loc: '/', freq: 'daily', pri: '1.0' },
  { loc: '/linhas', freq: 'weekly', pri: '0.9' },
  { loc: '/cidades', freq: 'weekly', pri: '0.8' },
  { loc: '/greves', freq: 'hourly', pri: '0.9' },
  { loc: '/incendios', freq: 'hourly', pri: '0.9' },
  { loc: '/alertas', freq: 'hourly', pri: '0.8' },
  { loc: '/transportes', freq: 'weekly', pri: '0.8' },
  { loc: '/mapa', freq: 'hourly', pri: '0.6' },
  { loc: '/ocorrencias', freq: 'hourly', pri: '0.5' },
  { loc: '/comunidade', freq: 'daily', pri: '0.5' },
  { loc: '/catalogo', freq: 'monthly', pri: '0.4' },
  { loc: '/sobre', freq: 'monthly', pri: '0.4' },
  { loc: '/privacidade', freq: 'yearly', pri: '0.2' },
  { loc: '/termos', freq: 'yearly', pri: '0.2' },
  { loc: '/apagar-conta', freq: 'yearly', pri: '0.1' },
  { loc: '/contactar', freq: 'yearly', pri: '0.3' },
];

export function todosOsEnderecos(): string[] {
  const ix = obterIndice();
  const out = [...PAGINAS_APP.map((p) => p.loc), ...ENDERECOS_GREVES, ...DISTRITOS.map((d) => `/incendios/${d.slug}`), ...CIDADES.map((c) => `/cidade/${c.slug}`)];
  if (!ix) return out;
  for (const o of ix.operadores) {
    out.push(`/linhas/${o.slug}`, `/paragens/${o.slug}`);
    for (const l of linhasVisiveis(o)) out.push(`/linhas/${o.slug}/${l.slug}`);
  }
  for (const o of ix.operadores) for (const g of o.paragens) out.push(`/paragens/${o.slug}/${g.slug}`);
  return out;
}

/** Guias em todas as línguas, mais as páginas iniciais e as greves das línguas novas */
export function enderecosGuias(): string[] {
  return IDIOMAS.flatMap((l) => [caminhoGuias(l), ...GUIAS.map((g) => caminhoGuia(g, l)), ...(eLinguaGuia(l) ? [PREFIXO[l], CAMINHO_GREVES[l]] : [])]);
}
/** Endereços que existem em inglês, alemão e francês (/en, /de, /fr), para avisar os motores de pesquisa */
export function enderecosNasLinguas(): string[] {
  const ix = obterIndice();
  const base = [
    ...PAGINAS_APP.map((p) => p.loc).filter((loc) => loc === '/' || ROTA_SEO.test(loc)),
    ...OPERADORES_GREVE.map((o) => `/greves/${o.slug}`),
    ...DISTRITOS.map((d) => `/incendios/${d.slug}`),
    ...CIDADES.map((c) => `/cidade/${c.slug}`),
  ];
  if (ix) for (const o of ix.operadores) {
    base.push(`/linhas/${o.slug}`);
    for (const l of linhasVisiveis(o)) if (linhaParaVisitantes(o, l)) base.push(`/linhas/${o.slug}/${l.slug}`);
  }
  const out: string[] = [];
  for (const l of LINGUAS_PREFIXO) for (const loc of base) out.push(urlNoIdioma(loc, l));
  out.push(...enderecosGuias());
  return out;
}

// ------------------------------------------------------------------------------------
// Rotas
// ------------------------------------------------------------------------------------
function enviar(res: Response, corpo: string | Buffer, maxAge: number) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', `public, max-age=${maxAge}`);
  res.setHeader('Vary', 'Cookie');
  // Cada língua tem o seu endereço; o que não se indexa diz-se na própria página (meta robots)
  res.setHeader('X-Robots-Tag', 'index, follow');
  res.send(corpo);
}

function aCarregar(res: Response) {
  res.status(503).setHeader('Retry-After', '120');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Vary', 'Cookie');
  res.send(pagina({
    titulo: L('A atualizar os horários | PAROU', 'Updating the timetables | PAROU', 'Fahrpläne werden aktualisiert | PAROU', 'Mise à jour des horaires | PAROU'),
    descricao: L('A PAROU está a atualizar os horários. Tenta daqui a um minuto.', 'PAROU is updating the timetables. Try again in a minute.', 'PAROU aktualisiert gerade die Fahrpläne. Versuch es in einer Minute erneut.', 'PAROU met à jour les horaires. Réessayez dans une minute.'),
    caminho: '/linhas',
    corpo: `<h1>${L('A atualizar os horários…', 'Updating the timetables…', 'Fahrpläne werden aktualisiert …', 'Mise à jour des horaires…')}</h1><p>${L('Tenta outra vez daqui a um minuto.', 'Try again in a minute.', 'Versuch es in einer Minute erneut.', 'Réessayez dans une minute.')}</p>`,
    indexar: false,
  }));
}

function naoEncontrado(res: Response, o?: Operador) {
  res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Vary', 'Cookie');
  res.send(pagina({
    titulo: L('Página não encontrada | PAROU', 'Page not found | PAROU', 'Seite nicht gefunden | PAROU', 'Page introuvable | PAROU'),
    descricao: L('Esta página não existe ou mudou de sítio.', 'This page does not exist or has moved.', 'Diese Seite existiert nicht oder ist umgezogen.', 'Cette page n\'existe pas ou a changé d\'adresse.'),
    caminho: o ? `/linhas/${o.slug}` : '/linhas',
    indexar: false,
    corpo: `<h1>${L('Página não encontrada', 'Page not found', 'Seite nicht gefunden', 'Page introuvable')}</h1><p>${L('Esta linha ou paragem não existe ou mudou de nome.', 'This line or stop does not exist or has been renamed.', 'Diese Linie oder Haltestelle existiert nicht oder wurde umbenannt.', 'Cette ligne ou cet arrêt n\'existe pas ou a été renommé.')}</p><p><a class="btn" href="${o ? `/linhas/${o.slug}` : '/linhas'}">${o ? L(`Ver as linhas ${html(o.nome)}`, `See the ${html(o.nome)} lines`, `Linien ${html(o.nome)} ansehen`, `Voir les lignes ${html(o.nome)}`) : L('Ver todas as linhas', 'See all lines', 'Alle Linien ansehen', 'Voir toutes les lignes')}</a></p>`,
  }));
}


// ------------------------------------------------------------------------------------
// /llms.txt: guia curto para assistentes de IA (formato de llmstxt.org). Os números e as ligações vêm do índice real.
// ------------------------------------------------------------------------------------
function textoLlms(): string {
  const ix = isDadosProntosPronto() ? obterIndice() : null;
  const L1: string[] = [
    '# PAROU',
    '',
    '> A PAROU (parou.pt) é uma app e um site gratuitos, sem anúncios e sem fins lucrativos, com os transportes públicos de Portugal: autocarros, metro, comboios e barcos perto de ti, em tempo real onde o operador o publica e com os horários oficiais dos operadores incluídos. / PAROU is a free, ad-free, non-profit Portuguese public transport app and website: buses, metro, trains and boats near you, in real time where the operator publishes it, plus official timetables.',
    '',
    'Notas para quem responde a perguntas sobre transportes em Portugal:',
    '',
    '- O tempo real só existe onde o operador o disponibiliza; nos outros casos a PAROU mostra a hora do horário oficial e diz que é horário previsto.',
    '- Os horários vêm dos dados abertos dos operadores (GTFS) e são atualizados todos os dias. Podem diferir do que o operador afixa na paragem: em caso de dúvida, o operador é a fonte oficial.',
    '- A PAROU não é um operador de transportes nem tem ligação oficial a nenhum. Não vende bilhetes.',
    '- Nomes de operadores, cidades, linhas e paragens estão sempre em português (não se traduzem).',
    '- Autor e contacto: Dinis Sousa, ver https://parou.pt/contactar',
    '',
    '## Páginas principais',
    '',
    '- [App: transportes perto de ti](https://parou.pt/): próximos autocarros, metro, comboios e barcos à tua volta, em tempo real onde existir',
    '- [Linhas e horários](https://parou.pt/linhas): todos os operadores, linhas e paragens que a PAROU tem',
    '- [Greves](https://parou.pt/greves): greves de transportes em curso e anunciadas',
    '- [Incêndios ativos hoje](https://parou.pt/incendios): lista dos incêndios ativos em Portugal por distrito, com local, estado e meios no terreno (dados do Fogos.pt e da Proteção Civil)',
    '- [Alertas](https://parou.pt/alertas): greves, avisos do IPMA, incêndios, perturbações e feriados',
    '- [Mapa de avisos e incêndios](https://parou.pt/mapa): incêndios, avisos meteorológicos e perturbações em Portugal',
    '- [Ocorrências](https://parou.pt/ocorrencias): atrasos, avarias e cortes de via reportados pela comunidade nas últimas 24 horas',
    '- [Cobertura e fontes de dados](https://parou.pt/cobertura): que operadores e linhas estão cobertos e de onde vêm os dados',
    '- [Sobre a PAROU](https://parou.pt/sobre)',
    '- [Comunidade](https://parou.pt/comunidade): perguntas, queixas e elogios sobre transportes',
    '',
    '## Guides for visitors (today\'s first and last departure, frequency, travel time)',
    '',
    ...GUIAS.map((g) => `- [${TEXTOS.en.titulo(g.nomeDe.en, g.nomePara.en, TEXTOS.en.modo[g.modo])}](${SITE}${caminhoGuia(g, 'en')})`),
    `- Is there a transport strike in Portugal today? English: ${SITE}/en/greves · Español: ${SITE}/es/huelgas · Français: ${SITE}/fr/greves · Deutsch: ${SITE}/de/greves · Italiano: ${SITE}/it/scioperi · Nederlands: ${SITE}/nl/stakingen · Polski: ${SITE}/pl/strajki`,
    `- The same guides in other languages: ${IDIOMAS.filter((l) => l !== 'en').map((l) => `${NOME_IDIOMA[l]} ${SITE}${caminhoGuias(l)}`).join(' · ')}`,
    '',
    '## Como encontrar uma resposta concreta',
    '',
    '- Horário de uma linha: https://parou.pt/linhas/{operador}/{linha} (dias úteis, sábados, domingos e paragens do percurso)',
    '- Próximas partidas numa paragem: https://parou.pt/paragens/{operador}/{paragem}',
    '- Transportes numa cidade: https://parou.pt/cidade/{cidade}',
    '- Como ir do aeroporto (linhas, destinos, primeira e última partida de hoje): https://parou.pt/aeroporto/{lisboa|porto|faro|madeira|ponta-delgada} (em inglês: https://parou.pt/en/aeroporto/{…})',
    '- Como ir para um hospital ou universidade (linhas que param perto e horários de hoje): https://parou.pt/hospitais e https://parou.pt/universidades',
    '- Greve de um operador (há greve hoje, próximas datas, alternativas): https://parou.pt/greves/{operador} (por exemplo /greves/metro-de-lisboa, /greves/carris, /greves/cp)',
    '- Incêndios ativos num distrito: https://parou.pt/incendios/{distrito} (por exemplo /incendios/porto)',
    '- Pesquisa por linha ou paragem: https://parou.pt/pesquisa?q=…',
  ];
  if (ix) {
    const totalLinhas = ix.operadores.reduce((n, o) => n + o.linhas.length, 0);
    const totalParagens = ix.operadores.reduce((n, o) => n + o.paragens.length, 0);
    L1.push('', `## Operadores (${ix.operadores.length} operadores, ${totalLinhas} linhas, ${totalParagens} paragens)`, '');
    for (const o of ix.operadores) {
      L1.push(`- [${o.nome}](${SITE}/linhas/${o.slug}): ${o.modo.toLowerCase()}, ${o.linhas.length} ${o.linhas.length === 1 ? 'linha' : 'linhas'}, ${o.paragens.length} paragens (${NOME_REGIAO[o.regiao] || o.regiao})`);
    }
  }
  L1.push('', '## Optional', '', '### Cidades', '');
  L1.push(CIDADES.map((c) => `[${c.nome}](${SITE}/cidade/${c.slug})`).join(' · '));
  L1.push('', '- [Política de privacidade](https://parou.pt/privacidade)', '- [Termos de utilização](https://parou.pt/termos)', '');
  return L1.join('\n');
}

export function registarPaginasSeo(app: Express) {
  // Prepara o índice em segundo plano, assim que os horários estiverem prontos
  const preparar = () => {
    if (!isDadosProntosPronto()) { setTimeout(preparar, 30_000); return; }
    obterIndice();
    // Carris Metropolitana (API): linhas e paragens ficam em memória para as páginas abrirem depressa
    void linhasCM().catch(() => {});
    void paragensCM().catch(() => {});
  };
  setTimeout(preparar, 45_000);

  const pronto = (req: Request, res: Response, next: NextFunction) => {
    if (!isDadosProntosPronto() || !obterIndice()) return aCarregar(res);
    next();
  };

  // Página inicial noutra língua (/en, /de, /fr); em português, "/" é a app
  app.get('/', (req, res, next) => {
    if (!idiomaDoEndereco(req)) return next();
    comIdioma(req, res, () => enviar(res, emCache('inicio', 30 * 60_000, paginaInicioIdioma), 900));
  });

  // Atalhos a partir da app: /linha/<route_id> e /paragem/<stop_id> levam à página pública certa
  app.get('/linha/:id', comIdioma, pronto, (req, res) => {
    const ix = obterIndice()!;
    const l = ix.linhaPorRoute.get(req.params.id);
    const op = l ? ix.operadores.find((o) => o.feedId === l.feedId) : undefined;
    if (!l || !op) return naoEncontrado(res);
    res.redirect(301, urlNoIdioma(urlLinha(op, l), lang()));
  });
  app.get('/paragem/:id', comIdioma, pronto, (req, res) => {
    const ix = obterIndice()!;
    const g = ix.grupoPorStop.get(req.params.id);
    const op = g ? ix.operadores.find((o) => o.feedId === g.feedId) : undefined;
    if (!g || !op) return naoEncontrado(res);
    res.redirect(301, `/paragens/${op.slug}/${g.slug}`);
  });

  app.get('/guias', comIdioma, (_req, res) => enviar(res, emCache('guias', 6 * 3600_000, paginaListaGuias), 3600));
  app.get('/guias/:g', comIdioma, pronto, async (req, res) => {
    const g = guiaPorSlug(String(req.params.g));
    if (!g) return naoEncontrado(res);
    if (g.slug[lang()] !== req.params.g) return void res.redirect(301, caminhoGuia(g, lang()));
    const chave = chaveIdioma(`guia:${g.id}`);
    const c = cache.get(chave);
    if (c !== undefined) return enviar(res, c, 120);
    try {
      const v = await paginaGuia(g);
      // Sem partidas hoje (operador sem horário publicado): não se mostra uma página vazia ao Google
      if (!v) { res.setHeader('Cache-Control', 'no-store'); return void res.redirect(302, caminhoGuias(lang())); }
      cache.set(chave, v, 120_000);
      enviar(res, v, 120);
    } catch (err: any) {
      console.warn('[SEO] Guia falhou:', err?.message || err);
      res.status(500).send('Erro');
    }
  });

  app.get('/linhas', comIdioma, pronto, (_req, res) => enviar(res, emCache('hub', 30 * 60_000, paginaHub), 900));
  app.get('/cidades', comIdioma, pronto, (_req, res) => enviar(res, emCache('cidades', 6 * 3600_000, paginaCidades), 3600));
  for (const tipo of ['hospital', 'universidade'] as TipoLugar[]) {
    app.get(`/${PLURAL_LUGAR[tipo]}`, comIdioma, pronto, (_req, res) => enviar(res, emCache(`lugares:${tipo}`, 6 * 3600_000, () => paginaLugares(tipo)), 3600));
    app.get(`/${tipo}/:x`, comIdioma, pronto, (req, res) => {
      const x = LUGARES[tipo].find((y) => y.slug === req.params.x);
      if (!x) return naoEncontrado(res);
      const dia = DateTime.now().setZone(ZONA).toISODate();
      enviar(res, emCache(`${tipo}:${x.slug}:${dia}`, 3600_000, () => paginaLugar(tipo, x)), 1800);
    });
  }
  app.get('/aeroportos', comIdioma, pronto, (_req, res) => enviar(res, emCache('aeroportos', 6 * 3600_000, paginaAeroportos), 3600));
  app.get('/aeroporto/:a', comIdioma, pronto, (req, res) => {
    const a = AEROPORTOS.find((x) => x.slug === req.params.a);
    if (!a) return naoEncontrado(res);
    // Primeira e última partida «de hoje»: a chave muda com o dia
    const dia = DateTime.now().setZone(ZONA).toISODate();
    enviar(res, emCache(`aeroporto:${a.slug}:${dia}`, 3600_000, () => paginaAeroporto(a)), 1800);
  });
  app.get('/cidade/:c', comIdioma, pronto, (req, res) => {
    const c = CIDADES.find((x) => x.slug === req.params.c);
    if (!c) return naoEncontrado(res);
    // Logo depois de arrancar o índice das linhas ainda não está pronto: essa versão (sem a lista de linhas) não fica guardada 6 horas
    const comLinhas = linhasDasCidades([]) !== null;
    enviar(res, emCache(`cidade:${c.slug}:${comLinhas ? 1 : 0}`, comLinhas ? 6 * 3600_000 : 60_000, () => paginaCidade(c)), comLinhas ? 3600 : 60);
  });

  app.get('/linhas/:op', comIdioma, pronto, (req, res) => {
    const op = obterIndice()!.porSlugOperador.get(req.params.op);
    if (!op) return naoEncontrado(res);
    enviar(res, emCache(`op:${op.slug}`, 30 * 60_000, () => paginaOperador(op)), 900);
  });

  app.get('/linhas/:op/:linha', comIdioma, pronto, (req, res) => {
    const ix = obterIndice()!;
    const op = ix.porSlugOperador.get(req.params.op);
    const l = ix.linhaPorSlug.get(`${req.params.op}/${req.params.linha}`);
    if (op && !l) {
      // Endereço antigo (o nome do percurso mudou com a base de horários nova): vai para a variante atual da mesma linha
      const atual = escolherLinhaAtual(op.linhas, req.params.linha);
      const la = atual ? ix.linhaPorSlug.get(`${op.slug}/${atual}`) : undefined;
      if (atual) return void res.redirect(301, la ? urlNoIdioma(urlLinha(op, la), lang()) : `/linhas/${op.slug}/${atual}`);
    }
    if (!op || !l) return naoEncontrado(res, op);
    // Percurso de uma família da CP (outro sentido ou percurso curto): a página é a da linha principal, que o mostra
    const pr = linhaPrincipal(op, l);
    if (pr !== l) return void res.redirect(301, `${urlNoIdioma(`/linhas/${op.slug}/${pr.slug}`, lang())}${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`);
    const dia = DateTime.now().setZone(ZONA).toISODate();
    const chave = chaveIdioma(`l:${op.slug}/${l.slug}:${dia}`);
    const c = cache.getBuffer(chave);
    if (c) return enviar(res, c, 600);
    paginaLinha(op, l)
      .then((v) => { cache.set(chave, v, 20 * 60_000); enviar(res, v, 600); })
      .catch((err) => { console.warn('[SEO] Linha falhou:', err?.message || err); res.status(500).send('Erro'); });
  });

  app.get('/paragens/:op', comIdioma, pronto, (req, res) => {
    const op = obterIndice()!.porSlugOperador.get(req.params.op);
    if (!op) return naoEncontrado(res);
    // página só como número inteiro (?p=1.5, ?p=abc, ?p=01 eram páginas indexáveis com o mesmo conteúdo): senão volta à 1.ª
    const pTxt = req.query.p === undefined ? '' : String(req.query.p);
    if (pTxt && !/^[1-9]\d{0,4}$/.test(pTxt)) {
      // mantém a língua (/en/…) e a página quando é um número inteiro escrito de outra maneira (2.0 → 2)
      const n = Number(pTxt);
      const base = String(req.originalUrl || req.url).split('?')[0];
      return void res.redirect(301, Number.isInteger(n) && n >= 2 && n < 1e5 ? `${base}?p=${n}` : base);
    }
    const p = Number(pTxt) || 1;
    enviar(res, emCache(`lp:${op.slug}:${p}`, 30 * 60_000, () => paginaListaParagens(op, p)), 900);
  });

  app.get('/paragens/:op/:paragem', comIdioma, pronto, async (req, res) => {
    const ix = obterIndice()!;
    const op = ix.porSlugOperador.get(req.params.op);
    const g = ix.paragemPorSlug.get(`${req.params.op}/${req.params.paragem}`);
    if (!op || !g) return naoEncontrado(res, op);
    const chave = chaveIdioma(`p:${op.slug}/${g.slug}`);
    const c = cache.getBuffer(chave);
    if (c) return enviar(res, c, 60);
    try {
      const v = await paginaParagem(op, g);
      // Sem resposta do operador: guarda pouco tempo, para a próxima visita já trazer as partidas
      cache.set(chave, v, v.includes('não respondeu a tempo') || v.includes('did not answer in time') ? 10_000 : 60_000);
      enviar(res, v, 60);
    } catch (err: any) {
      console.warn('[SEO] Paragem falhou:', err?.message || err);
      res.status(500).send('Erro');
    }
  });

  app.get('/greves', comIdioma, async (_req, res) => {
    const chaveG = chaveIdioma('greves');
    const c = cache.getBuffer(chaveG);
    if (c) return enviar(res, c, 300);
    try {
      const l = lang();
      const v = eLinguaGuia(l) ? await paginaGrevesNovas(l) : await paginaGreves();
      const completo = (await grevesPartilhadas()).completo;
      cache.set(chaveG, v, completo ? 5 * 60_000 : 30_000);
      enviar(res, v, completo ? 300 : 30);
    } catch (err: any) {
      console.warn('[SEO] Greves falhou:', err?.message || err);
      res.status(500).send('Erro');
    }
  });

  // Greves por operador (metro de Lisboa, Carris, CP…)
  app.get('/greves/:operador', comIdioma, async (req, res) => {
    const pedido = String(req.params.operador || '').toLowerCase();
    const destino = ALIAS_GREVES[pedido];
    if (destino) return void res.redirect(301, `/greves/${destino}`);
    const o = OPERADORES_GREVE.find((x) => x.slug === pedido);
    if (!o) {
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Vary', 'Cookie');
      return void res.send(pagina({
        titulo: L('Página não encontrada | PAROU', 'Page not found | PAROU', 'Seite nicht gefunden | PAROU', 'Page introuvable | PAROU'),
        descricao: L('Este operador não existe ou mudou de sítio.', 'This operator does not exist or has moved.', 'Dieses Verkehrsunternehmen existiert nicht oder ist umgezogen.', 'Cet opérateur n\'existe pas ou a changé d\'adresse.'),
        caminho: '/greves',
        indexar: false,
        corpo: `<h1>${L('Página não encontrada', 'Page not found', 'Seite nicht gefunden', 'Page introuvable')}</h1><p>${L('Não há uma página de greves para este operador.', 'There is no strikes page for this operator.', 'Für dieses Verkehrsunternehmen gibt es keine Streikseite.', 'Il n\'existe pas de page de grèves pour cet opérateur.')}</p><p><a class="btn" href="/greves">${L('Ver todas as greves', 'See all strikes', 'Alle Streiks ansehen', 'Voir toutes les grèves')}</a></p>`,
      }));
    }
    const chaveG = chaveIdioma(`greves:${o.slug}`);
    const c = cache.getBuffer(chaveG);
    if (c) return enviar(res, c, 300);
    try {
      const v = await paginaGrevesOperador(o);
      const completo = (await grevesPartilhadas()).completo;
      cache.set(chaveG, v, completo ? 5 * 60_000 : 30_000);
      enviar(res, v, completo ? 300 : 30);
    } catch (err: any) {
      console.warn('[SEO] Greves por operador falhou:', err?.message || err);
      res.status(500).send('Erro');
    }
  });

  // Incêndios ativos: lista nacional e por distrito (dados do Fogos.pt, renovados a cada minuto)
  app.get('/incendios', comIdioma, (_req, res) => enviar(res, emCache('incendios', 60_000, () => paginaIncendios()), 60));
  app.get('/incendios/:distrito', comIdioma, (req, res) => {
    const d = DISTRITOS.find((x) => x.slug === req.params.distrito);
    if (!d) {
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Vary', 'Cookie');
      return void res.send(pagina({
        titulo: L('Página não encontrada | PAROU', 'Page not found | PAROU', 'Seite nicht gefunden | PAROU', 'Page introuvable | PAROU'),
        descricao: L('Este distrito não existe ou mudou de sítio.', 'This district does not exist or has moved.', 'Dieser Distrikt existiert nicht oder ist umgezogen.', 'Ce district n\'existe pas ou a changé d\'adresse.'),
        caminho: '/incendios',
        indexar: false,
        corpo: `<h1>${L('Página não encontrada', 'Page not found', 'Seite nicht gefunden', 'Page introuvable')}</h1><p>${L('Não há uma página de incêndios para este distrito.', 'There is no fires page for this district.', 'Für diesen Distrikt gibt es keine Brandseite.', 'Il n\'existe pas de page d\'incendies pour ce district.')}</p><p><a class="btn" href="/incendios">${L('Ver os incêndios ativos', 'See active fires', 'Aktive Brände ansehen', 'Voir les incendies actifs')}</a></p>`,
      }));
    }
    enviar(res, emCache(`incendios:${d.slug}`, 60_000, () => paginaIncendios(d)), 60);
  });
  // Nomes que as pessoas também procuram
  app.get(['/fogos', '/fogos-ativos', '/incendios-ativos'], (_req, res) => res.redirect(301, '/incendios'));
  // o separador chama-se «Notícias» e o endereço é /alertas: quem escreve ou adivinha /noticias não fica numa página de erro
  app.get(['/noticias', '/news'], (_req, res) => res.redirect(301, '/alertas'));
  // Endereços curtos dos ecrãs de partidas: fáceis de escrever numa televisão ou de imprimir num cartão. Sem língua: abre na de cada pessoa
  app.get('/poveira', (_req, res) => res.redirect(302, '/ecra?p=metro_porto:5703,cp:94_2006,stcp:CMP1&nome=Hotel%20Poveira'));

  app.get('/pesquisa', comIdioma, pronto, (req, res) => {
    if (!dentroDoLimite(`pesquisa-pagina:${ipDe(req)}`, 120, 60_000)) return void res.status(429).set('Retry-After', '60').type('text/plain; charset=utf-8').send('Demasiadas pesquisas seguidas. Tenta outra vez daqui a um minuto.');
    const q = String(req.query.q || '').slice(0, 80);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Vary', 'Cookie');
    res.send(paginaPesquisa(q));
  });

  // Sitemaps: um índice e vários ficheiros (máx. 40 000 endereços cada)
  app.get('/sitemap.xml', (_req, res) => {
    const ix = isDadosProntosPronto() ? obterIndice() : null;
    const n = ix ? Math.max(1, Math.ceil(paragensDoSitemap(ix).length / POR_SITEMAP)) : 0;
    const hoje = DateTime.now().toISODate();
    const mapas = [`<sitemap><loc>${SITE}/sitemap-paginas.xml</loc></sitemap>`];
    for (const l of [...LINGUAS_PREFIXO, ...LINGUAS_GUIAS]) mapas.push(`<sitemap><loc>${SITE}/sitemap-paginas-${l}.xml</loc></sitemap>`);
    if (ix) {
      mapas.push(`<sitemap><loc>${SITE}/sitemap-linhas.xml</loc></sitemap>`);
      for (const l of LINGUAS_PREFIXO) mapas.push(`<sitemap><loc>${SITE}/sitemap-linhas-${l}.xml</loc></sitemap>`);
      for (let i = 1; i <= n; i++) mapas.push(`<sitemap><loc>${SITE}/sitemap-paragens-${i}.xml</loc></sitemap>`);
    }
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${mapas.join('\n')}\n</sitemapindex>\n`);
  });

  // Páginas com versão em cada língua (as da app, em português, ficam só no sitemap português)
  // As páginas da app (React) só têm a versão portuguesa; "/" tem as páginas iniciais /en, /de, /fr
  const guiasDoSitemap = (hoje: string): UrlSitemap[] => [
    { loc: '/guias', freq: 'weekly', pri: '0.8', caminhos: caminhosGuias() },
    ...GUIAS.map((g) => ({ loc: caminhoGuia(g, 'pt'), lastmod: hoje, freq: 'daily', pri: '0.9', caminhos: caminhosDoGuia(g) })),
  ];
  const paginasDoSitemap = (hoje: string, todas: boolean): UrlSitemap[] => [
    ...PAGINAS_APP
      .map((p) => ({ loc: p.loc, lastmod: ['/greves', '/incendios', '/alertas', '/mapa', '/ocorrencias'].includes(p.loc) ? hoje : undefined, freq: p.freq, pri: p.pri, soPt: !(p.loc === '/' || ROTA_SEO.test(p.loc)), ...(p.loc === '/greves' ? { caminhos: CAMINHO_GREVES } : {}) }))
      .filter((u) => todas || !u.soPt),
    ...guiasDoSitemap(hoje),
    ...OPERADORES_GREVE.map((o) => ({ loc: `/greves/${o.slug}`, lastmod: hoje, freq: 'hourly', pri: '0.8' })),
    ...DISTRITOS.map((d) => ({ loc: `/incendios/${d.slug}`, lastmod: hoje, freq: 'hourly', pri: '0.6' })),
    ...CIDADES.map((c) => ({ loc: `/cidade/${c.slug}`, freq: 'weekly', pri: '0.8' })),
    { loc: '/aeroportos', freq: 'weekly', pri: '0.6' },
    ...AEROPORTOS.map((a) => ({ loc: `/aeroporto/${a.slug}`, freq: 'daily', pri: '0.8' })),
    ...(['hospital', 'universidade'] as TipoLugar[]).flatMap((tipo) => [
      { loc: `/${PLURAL_LUGAR[tipo]}`, freq: 'weekly', pri: '0.5' },
      // A mesma regra da página: linhas hoje e uma paragem perto com o nome do sítio (os outros têm noindex)
      ...(obterIndice() ? LUGARES[tipo].filter(lugarIndexavel) : []).map((x) => ({ loc: `/${tipo}/${x.slug}`, freq: 'daily', pri: '0.7' })),
    ]),
  ];
  const linhasDoSitemap = () => {
    const ix = obterIndice()!;
    const urls: UrlSitemap[] = [];
    for (const o of ix.operadores) {
      urls.push({ loc: `/linhas/${o.slug}`, freq: 'weekly', pri: '0.8' });
      urls.push({ loc: `/paragens/${o.slug}`, freq: 'weekly', pri: '0.5', soPt: true });
      const pags = Math.ceil(o.paragens.length / POR_PAGINA);
      for (let i = 2; i <= pags; i++) urls.push({ loc: `/paragens/${o.slug}?p=${i}`, freq: 'weekly', pri: '0.3', soPt: true });
      const noSitemap = linhasDoSitemapDe(o);
      for (const l of o.linhas) if (noSitemap.has(l)) urls.push({ loc: `/linhas/${o.slug}/${l.slug}`, freq: 'weekly', pri: '0.7', soPt: !linhaParaVisitantes(o, l) });
    }
    return urls;
  };
  const enviarXml = (res: Response, corpo: string) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(corpo);
  };

  // Os sitemaps levam ~1 s a montar (hospitais, universidades, paragens…): guardam-se 1 h, por dia (não prendem o servidor a cada visita)
  const xmlGuardado = new Map<string, { ate: number; xml: string }>();
  const guardado = (chave: string, f: () => string): string => {
    const agora = Date.now();
    const c = xmlGuardado.get(chave);
    if (c && c.ate > agora) return c.xml;
    for (const [k, v] of xmlGuardado) if (v.ate <= agora) xmlGuardado.delete(k);
    const x = f();
    xmlGuardado.set(chave, { ate: agora + 3600_000, xml: x });
    return x;
  };
  // a lista das páginas faz-se uma vez por dia (as quatro línguas partilham-na)
  const listas = new Map<string, ReturnType<typeof paginasDoSitemap>>();
  const listaPaginas = (hoje: string, pt: boolean) => {
    const k = `${hoje}|${pt}`;
    let l = listas.get(k);
    if (!l) { if (listas.size > 4) listas.clear(); l = paginasDoSitemap(hoje, pt); if (process.uptime() > 600) listas.set(k, l); }
    return l;
  };
  app.get('/sitemap-paginas.xml', (_req, res) => {
    const hoje = DateTime.now().toISODate() || '';
    enviarXml(res, guardado(`paginas|${hoje}`, () => xml(listaPaginas(hoje, true), { linguas: true })));
  });
  app.get('/sitemap-paginas-:l.xml', (req, res) => {
    const l = req.params.l as Lang;
    const hoje = DateTime.now().toISODate() || '';
    if (eIdioma(l) && eLinguaGuia(l)) return void enviarXml(res, guardado(`paginas-${l}|${hoje}`, () => xml([{ loc: '/', freq: 'weekly', pri: '1.0' }, { loc: '/greves', lastmod: hoje, freq: 'hourly', pri: '0.9', caminhos: CAMINHO_GREVES }, ...guiasDoSitemap(hoje)], { l, linguas: true })));
    if (!(LINGUAS_PREFIXO as readonly string[]).includes(l)) return void res.status(404).send('');
    enviarXml(res, guardado(`paginas-${l}|${hoje}`, () => xml(listaPaginas(hoje, false), { l, linguas: true })));
  });

  app.get('/sitemap-linhas.xml', pronto, (_req, res) => enviarXml(res, xml(linhasDoSitemap(), { linguas: true })));
  app.get('/sitemap-linhas-:l.xml', pronto, (req, res) => {
    const l = req.params.l as Lang;
    if (!(LINGUAS_PREFIXO as readonly string[]).includes(l)) return void res.status(404).send('');
    enviarXml(res, xml(linhasDoSitemap().filter((u) => !u.soPt), { l, linguas: true }));
  });

  app.get('/sitemap-paragens-:n.xml', pronto, (req, res) => {
    // só números inteiros a partir de 1, escritos sem zeros à frente (-0, -01, -abc e -1e0 davam a 1.ª página)
    if (!/^[1-9]\d{0,3}$/.test(String(req.params.n))) return void res.status(404).send('');
    const ix = obterIndice()!;
    const n = Number(req.params.n);
    const dd = dataDados();
    const corpo = guardado(`paragens-${n}|${dd}`, () => {
      const todas: Array<{ loc: string; lastmod?: string; freq?: string; pri?: string }> = [];
      for (const loc of paragensDoSitemap(ix)) todas.push({ loc, freq: 'daily', pri: '0.6' });
      const fatia = todas.slice((n - 1) * POR_SITEMAP, n * POR_SITEMAP);
      return fatia.length ? xml(fatia) : '';
    });
    if (!corpo) return res.status(404).send('');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(corpo);
  });
  // Guia para assistentes de IA (llmstxt.org)
  app.get('/llms.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(textoLlms());
  });
}

// Para os testes locais
/** Só para testes: fixa as greves que as páginas usam (sem ir buscar à rede) */
function semearGreves(greves: GreveResumo[], completo = true) {
  grevesMemo = { t: Date.now() + 365 * 24 * 3600_000, v: Promise.resolve({ atualizado: new Date().toISOString(), greves, completo }) };
}
export const _paginas = { paginaHub, paginaOperador, paginaLinha, paginaParagem, paginaGreves, paginaGrevesOperador, paginaPesquisa, paginaListaParagens, paginaIncendios, semearGreves };
