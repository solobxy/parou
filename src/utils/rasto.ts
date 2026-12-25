// O que a app fez nos últimos dias NESTE aparelho: linhas abertas, percursos, erros e demoras. Fica só no aparelho; vai para o servidor
// apenas se a pessoa der 3 estrelas ou menos (ver CartaoAvaliacao), para se perceber o que falhou: a 25/12/2026 alguém deu 1 estrela
// sem escrever nada e não havia maneira de saber porquê. Nunca guarda o que se escreve na pesquisa, moradas nem posições.
export type TipoRasto = 'linha' | 'paragem' | 'percurso' | 'sem_percurso' | 'sem_partidas' | 'pesquisa_vazia' | 'demora' | 'erro' | 'gps';
export interface PassoRasto { q: number; t: TipoRasto; x: string; n?: number }

const CHAVE = 'parou_rasto';
const MAXIMO = 25;
const VALIDADE_MS = 3 * 24 * 3600_000;

export function lerRasto(agora = Date.now()): PassoRasto[] {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE) || '[]');
    return Array.isArray(l) ? l.filter((p) => p && typeof p.q === 'number' && agora - p.q < VALIDADE_MS && p.q <= agora) : [];
  } catch { return []; }
}

/** Junta um passo; o mesmo passo repetido só soma (senão uma avaria que se repete tirava da lista tudo o que veio antes) */
export function juntarPasso(lista: PassoRasto[], t: TipoRasto, x: string, agora: number): PassoRasto[] {
  const texto = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const igual = lista.find((p) => p.t === t && p.x === texto);
  const resto = lista.filter((p) => p !== igual);
  return [...resto, { q: agora, t, x: texto, ...(igual ? { n: (igual.n || 1) + 1 } : {}) }].slice(-MAXIMO);
}

export function anotar(t: TipoRasto, x = ''): void {
  try { localStorage.setItem(CHAVE, JSON.stringify(juntarPasso(lerRasto(), t, x, Date.now()))); } catch { /* sem armazenamento: não se anota */ }
}

/** Nome curto do aparelho e da rede, para saber se é lento ou antigo (sem o identificar) */
export function aparelho(): string {
  try {
    const ua = navigator.userAgent;
    const so = /Android (\d+)/.exec(ua)?.[1] ? `Android ${/Android (\d+)/.exec(ua)![1]}` : /iPhone|iPad/.test(ua) ? `iOS ${/OS (\d+)/.exec(ua)?.[1] || ''}`.trim() : 'computador';
    const rede = (navigator as { connection?: { effectiveType?: string } }).connection?.effectiveType;
    return [so, `${window.innerWidth} px`, rede].filter(Boolean).join(' · ');
  } catch { return ''; }
}
