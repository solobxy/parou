// Uma publicação da Comunidade na língua da app: título, texto e textos da imagem. As frases automáticas da PAROU têm tradução
// feita à mão; o resto vem do servidor (`feitas`, tradução automática), e nesse caso diz-se e dá para ver o original.
import { idioma, LOCALE, t, temTraducao } from '../i18n';
import { linhaDeNomes, textosDoCartaz, type DadosCartaz, type TextosCartaz } from './cartazAviso';
import { traduzirCartaz, traduzirTexto, type Idioma2 } from './traduzirPost';

export type Feitas = Record<string, string>;
export interface PostTraduzido { titulo: string; texto: string; imagem?: TextosCartaz; automatica: boolean }

export function postNaMinhaLingua(p: { titulo: string; texto?: string; cartaz?: DadosCartaz }, feitas: Feitas = {}, original = false): PostTraduzido {
  const base: PostTraduzido = { titulo: p.titulo, texto: p.texto || '', imagem: p.cartaz ? textosDoCartaz(p.cartaz) : undefined, automatica: false };
  if (idioma === 'pt') return base;
  let automatica = false;
  const usadas = new Proxy(feitas, { get: (o, k: string) => { const v = Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined; if (v && v !== k) automatica = true; return v; } });
  const i: Idioma2 = { t, tem: temTraducao, locale: LOCALE, feitas: usadas };
  const titulo = traduzirTexto(p.titulo, i);
  const texto = traduzirTexto(p.texto || '', i);
  if (original) return { ...base, automatica };
  return { titulo, texto, imagem: p.cartaz ? traduzirCartaz(textosDoCartaz(p.cartaz), i, undefined, linhaDeNomes(p.cartaz)) : undefined, automatica };
}
