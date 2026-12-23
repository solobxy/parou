// Quando se pede a avaliação (estrelas). Ideia do Dinis (22/12/2026), com estas regras:
//  - só a quem abriu a PAROU em 3 dias diferentes (não precisam de ser seguidos);
//  - depois de responder: outra vez passados 30 dias, e só se a usou em mais 3 dias diferentes;
//  - se fechou sem responder: passados 60 dias, também com mais 3 dias de uso; fechou duas vezes seguidas: nunca mais.
// Fica no aparelho (localStorage). Os dias de uso anteriores a isto existir vêm do servidor, do número de visita (juntarDiasAntigos):
// sem eles, a 23/12/2026 ainda ninguém podia ver o pedido, nem quem usava a PAROU há um mês.
const CHAVE = 'parou_avaliacao';
export const DIAS_DE_USO = 3;
export const ESPERA_RESPONDEU = 30;
export const ESPERA_FECHOU = 60;

export interface EstadoAvaliacao {
  /** dias (AAAA-MM-DD) em que a app foi aberta desde o último pedido; chega guardar os primeiros 3 */
  dias: string[];
  /** dia do último pedido e o que a pessoa fez */
  pedido?: string;
  respondeu?: boolean;
  /** vezes seguidas que fechou sem responder */
  fechos: number;
}
const VAZIO: EstadoAvaliacao = { dias: [], fechos: 0 };

const diasEntre = (a: string, b: string): number => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

export function juntarDia(e: EstadoAvaliacao, hoje: string): EstadoAvaliacao {
  if (e.pedido === hoje || e.dias.includes(hoje) || e.dias.length >= DIAS_DE_USO) return e;
  return { ...e, dias: [...e.dias, hoje] };
}
/** Junta os dias que o servidor já tinha deste aparelho. Só contam os que vieram depois do último pedido. */
export function juntarDiasAntigos(e: EstadoAvaliacao, antigos: unknown): EstadoAvaliacao {
  if (!Array.isArray(antigos)) return e;
  const bons = antigos.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && (!e.pedido || d > e.pedido));
  return { ...e, dias: [...new Set([...e.dias, ...bons])].sort().slice(-DIAS_DE_USO) };
}
export function devePedir(e: EstadoAvaliacao, hoje: string): boolean {
  if (e.fechos >= 2 || e.dias.length < DIAS_DE_USO) return false;
  if (!e.pedido) return true;
  return diasEntre(e.pedido, hoje) >= (e.respondeu ? ESPERA_RESPONDEU : ESPERA_FECHOU);
}
export function depoisDePedir(e: EstadoAvaliacao, hoje: string, respondeu: boolean): EstadoAvaliacao {
  return { dias: [], pedido: hoje, respondeu, fechos: respondeu ? 0 : e.fechos + 1 };
}

export const hojeLisboa = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date());
export function lerEstado(): EstadoAvaliacao {
  try {
    const j = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (j && Array.isArray(j.dias)) return { ...VAZIO, ...j, dias: j.dias.filter((d: unknown) => /^\d{4}-\d\d-\d\d$/.test(String(d))), fechos: Number(j.fechos) || 0 };
  } catch { /* sem armazenamento: nunca se pede */ }
  return VAZIO;
}
export function guardarEstado(e: EstadoAvaliacao): void {
  try { localStorage.setItem(CHAVE, JSON.stringify(e)); } catch { /* idem */ }
}
