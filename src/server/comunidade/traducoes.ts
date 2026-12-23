// Publicações e respostas da Comunidade noutra língua. As frases das publicações automáticas têm tradução feita à mão no telemóvel
// (src/i18n/comunidade); daqui vai só o resto (títulos dos operadores e o que as pessoas escreveram), traduzido uma vez pelo
// serviço de traduções e guardado em disco. O que ainda não estiver traduzido pede-se em segundo plano: nunca atrasa a resposta.
import { COMUNIDADE } from '../../i18n/comunidade/en';
import { EN } from '../../i18n/en';
import { LINGUAS_AVISOS, pedirTraducoesJa, traducaoGuardada, type LinguaAviso } from '../traducoesAvisos';
import { linhaDeNomes, textosDoCartaz } from '../../utils/cartazAviso';
import { traduzirCartaz, traduzirTexto, type Idioma2 } from '../../utils/traduzirPost';
import type { PublicacaoSaida, RespostaSaida } from './discussao';

const NOSSAS: Idioma2 = { t: (x) => x, tem: (k) => k in COMUNIDADE || k in EN, locale: 'pt-PT' };
export const linguaPedida = (x: unknown): LinguaAviso | null => (LINGUAS_AVISOS as string[]).includes(String(x)) ? (String(x) as LinguaAviso) : null;

export function traducoesDe(lingua: LinguaAviso | null, publicacoes: PublicacaoSaida[], respostas: RespostaSaida[] = []): { traducoes?: Record<string, string>; porTraduzir?: number } {
  if (!lingua) return {};
  const segs = new Set<string>();
  const falta = (s: string) => { if (segs.size < 200) segs.add(s); };
  for (const p of publicacoes) {
    traduzirTexto(p.titulo, NOSSAS, falta);
    traduzirTexto(p.texto, NOSSAS, falta);
    if (p.cartaz) traduzirCartaz(textosDoCartaz(p.cartaz), NOSSAS, falta, linhaDeNomes(p.cartaz));
  }
  for (const r of respostas) if (!r.apagada && !r.escondida && !r.bloqueada) traduzirTexto(r.texto, NOSSAS, falta);
  const traducoes: Record<string, string> = {};
  const pedir: string[] = [];
  for (const s of segs) { const t = traducaoGuardada(s, lingua); if (t) traducoes[s] = t; else pedir.push(s); }
  if (pedir.length) pedirTraducoesJa(pedir, lingua);
  return { traducoes, ...(pedir.length ? { porTraduzir: pedir.length } : {}) };
}
