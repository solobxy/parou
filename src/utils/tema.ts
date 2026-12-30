// Temas da app: Claro (o de sempre, para toda a gente), Escuro, Âmbar (laranja, mais "premium"), Azul (azul e branco),
// Vermelho, Verde, XP (Windows XP à moda antiga) e Natal.
// A escolha fica guardada neste aparelho. O <html> leva data-tema="escuro", "ambar", "porto", … (o claro não leva nada),
// e é o CSS (gerado no build a partir das cores da app, ver vite.temas.ts, e src/temas.css) que muda as cores.
//
// Natal: liga-se sozinho a 1 de dezembro e desliga-se sozinho a 6 de janeiro, todos os anos, só para quem está no Claro
// (quem escolheu outro tema fica com o seu). Quem muda de tema durante a época não volta a ver o Natal até ao ano seguinte.
// A mesma regra está no script do index.html (aplica o tema antes de pintar): ver ESCOLHA_TEMA_INLINE.
export type TemaId = 'claro' | 'escuro' | 'ambar' | 'porto' | 'vermelho' | 'verde' | 'xp' | 'natal';

export interface InfoTema {
  id: TemaId;
  nome: string;
  descricao: string;
  /** Cor da barra do telemóvel (theme-color) */
  corBarra: string;
  /** Cores da miniatura: fundo, cartão, texto, destaque */
  mini: { fundo: string; cartao: string; texto: string; destaque: string };
  /** Só aparece no seletor durante a época (Natal) */
  sazonal?: boolean;
  /** Nome noutras línguas quando a tradução geral não serve (ex.: «Natal» é «Christmas Day» como feriado) */
  nomes?: Partial<Record<string, string>>;
}

export const TEMAS: InfoTema[] = [
  { id: 'claro', nome: 'Claro', descricao: 'O de sempre', corBarra: '#FFFFFF', mini: { fundo: '#F4F4F2', cartao: '#FFFFFF', texto: '#111111', destaque: '#FF6B1A' } },
  { id: 'escuro', nome: 'Escuro', descricao: 'Descansa a vista à noite', corBarra: '#161618', mini: { fundo: '#0F0F10', cartao: '#222225', texto: '#F2F2F0', destaque: '#FF6B1A' } },
  { id: 'ambar', nome: 'Âmbar', descricao: 'Mais laranja, em vidro', corBarra: '#FFE9D2', mini: { fundo: '#FFD9B5', cartao: '#FFF4E8', texto: '#2A170B', destaque: '#FF6B1A' } },
  { id: 'porto', nome: 'Azul', descricao: 'Azul e branco, à moda do Porto', corBarra: '#FFFFFF', mini: { fundo: '#EDF2FA', cartao: '#FFFFFF', texto: '#0B1A36', destaque: '#0B46B0' } },
  { id: 'vermelho', nome: 'Vermelho', descricao: 'Carmim e branco', corBarra: '#FFFFFF', mini: { fundo: '#F6EEEF', cartao: '#FFFFFF', texto: '#1F0E12', destaque: '#A3123A' } },
  { id: 'verde', nome: 'Verde', descricao: 'Verde-garrafa e branco', corBarra: '#FFFFFF', mini: { fundo: '#EEF4F0', cartao: '#FFFFFF', texto: '#0E1C14', destaque: '#17703F' } },
  { id: 'xp', nome: 'XP', descricao: 'Windows XP, à moda antiga', corBarra: '#0A55D6', mini: { fundo: '#ECE9D8', cartao: '#FFFFFF', texto: '#000000', destaque: '#0A55D6' } },
  { id: 'natal', nome: 'Natal', descricao: 'Até ao Dia de Reis', corBarra: '#FFFFFF', mini: { fundo: '#F8F1E7', cartao: '#FFFFFF', texto: '#1F1A17', destaque: '#B3122E' }, sazonal: true, nomes: { en: 'Christmas', de: 'Weihnachten', fr: 'Noël', es: 'Navidad', it: 'Natale', nl: 'Kerst', pl: 'Święta' } },
];

const CHAVE = 'parou_tema';
/** Época de Natal em que a pessoa trocou o Natal por outro tema (ex.: «2026» para dez. 2026 – jan. 2027) */
const CHAVE_NATAL_RECUSADO = 'parou_natal_recusado';
export const EVENTO_TEMA = 'parou_tema_mudou';

const IDS = new Set<string>(TEMAS.map((x) => x.id));
export function eTemaValido(x: unknown): x is TemaId {
  return typeof x === 'string' && IDS.has(x);
}

/** Época de Natal: de 1 de dezembro a 5 de janeiro (a 6, Dia de Reis, já desligou). Data do telemóvel. */
export function emEpocaDeNatal(d: Date = new Date()): boolean {
  const m = d.getMonth();
  return m === 11 || (m === 0 && d.getDate() < 6);
}
/** Identificador da época (o ano do dezembro em que começou) */
export function epocaDeNatal(d: Date = new Date()): string {
  return String(d.getMonth() === 11 ? d.getFullYear() : d.getFullYear() - 1);
}

/**
 * O tema a usar, a partir do que está guardado (puro, para os testes e para o script do index.html).
 * guardado: valor de parou_tema (null = nunca escolheu, ou escolheu o Claro); recusado: valor de parou_natal_recusado.
 */
export function escolherTema(guardado: string | null, recusado: string | null, d: Date = new Date()): TemaId {
  const epoca = emEpocaDeNatal(d);
  if (guardado === 'natal') return epoca ? 'natal' : 'claro';
  // «claro» escrito de propósito (a app nunca o escreve: escolher o Claro apaga a chave) fica sempre Claro
  if (eTemaValido(guardado)) return guardado;
  return epoca && recusado !== epocaDeNatal(d) ? 'natal' : 'claro';
}

/** Os temas que aparecem no seletor agora (o Natal só na época) */
export function temasDisponiveis(d: Date = new Date()): InfoTema[] {
  const epoca = emEpocaDeNatal(d);
  return TEMAS.filter((x) => !x.sazonal || epoca);
}

export function temaGuardado(): TemaId {
  try {
    return escolherTema(localStorage.getItem(CHAVE), localStorage.getItem(CHAVE_NATAL_RECUSADO));
  } catch { return 'claro'; }
}

export function temaAtual(): TemaId {
  const v = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-tema') : null;
  return eTemaValido(v) ? v : 'claro';
}

/** Aplica o tema ao documento (sem guardar). */
export function aplicarTema(id: TemaId) {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  if (id === 'claro') html.removeAttribute('data-tema'); else html.setAttribute('data-tema', id);
  const info = TEMAS.find((x) => x.id === id) || TEMAS[0];
  const meta = document.querySelector('meta[name="theme-color"]');
  // durante a animação de abertura a barra do telemóvel fica preta: a cor do tema entra quando ela acaba (index.html)
  if (document.documentElement.classList.contains('a-abrir')) (window as any).__parouCor = info.corBarra;
  else if (meta) meta.setAttribute('content', info.corBarra);
  const esquema = document.querySelector('meta[name="color-scheme"]');
  if (esquema) esquema.setAttribute('content', id === 'escuro' ? 'dark' : 'light');
}

/** Muda de tema, guarda a escolha neste aparelho e avisa quem estiver a ouvir. */
export function mudarTema(id: TemaId) {
  aplicarTema(id);
  try {
    if (id === 'claro') localStorage.removeItem(CHAVE); else localStorage.setItem(CHAVE, id);
    // trocar o Natal (ou escolher outro) durante a época: o Natal não volta a ligar-se sozinho até ao ano seguinte
    if (emEpocaDeNatal()) {
      if (id === 'natal') localStorage.removeItem(CHAVE_NATAL_RECUSADO); else localStorage.setItem(CHAVE_NATAL_RECUSADO, epocaDeNatal());
    }
  } catch { /* sem armazenamento: vale só até fechar */ }
  try { window.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: id })); } catch { /* ignora */ }
}

/** Arranque: repõe o tema guardado (o script do index.html já o fez antes de pintar; isto só garante a barra). */
export function iniciarTema() {
  aplicarTema(temaGuardado());
  // a app pode ficar aberta de um dia para o outro: ao voltar a ela, o Natal liga-se ou desliga-se sozinho
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const id = temaGuardado();
      if (id === temaAtual()) return;
      aplicarTema(id);
      try { window.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: id })); } catch { /* ignora */ }
    });
  }
}
