// Texto do aviso «Sem rede · horários guardados de …» (puro, para os testes).

const doisDig = (n: number) => String(n).padStart(2, '0');

function diaDe(ms: number, fuso?: string): { ano: number; mes: number; dia: number; hora: number; min: number } {
  const partes = new Intl.DateTimeFormat('en-GB', {
    ...(fuso ? { timeZone: fuso } : {}), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value || 0);
  return { ano: v('year'), mes: v('month'), dia: v('day'), hora: v('hour'), min: v('minute') };
}

/**
 * Quando foram guardados os horários, curto: «hoje, 14:05», «ontem, 22:10» ou «28/11, 09:30», na hora do telemóvel
 * (fuso só nos testes). hoje/ontem vêm já traduzidos.
 */
export function quandoGuardado(guardadoMs: number, agoraMs: number, hoje = 'hoje', ontem = 'ontem', fuso?: string): string {
  const g = diaDe(guardadoMs, fuso);
  const a = diaDe(agoraMs, fuso);
  const ontemD = diaDe(agoraMs - 24 * 3600_000, fuso);
  const hora = `${doisDig(g.hora)}:${doisDig(g.min)}`;
  if (g.ano === a.ano && g.mes === a.mes && g.dia === a.dia) return `${hoje}, ${hora}`;
  if (g.ano === ontemD.ano && g.mes === ontemD.mes && g.dia === ontemD.dia) return `${ontem}, ${hora}`;
  return `${doisDig(g.dia)}/${doisDig(g.mes)}, ${hora}`;
}

export type EstadoRede = 'ok' | 'sem-rede' | 'rede-fraca' | 'voltou';

/** O que o aviso diz (em português; a componente traduz). null = nada a mostrar. */
export function textoAviso(estado: EstadoRede, guardado: string | null): { chave: string; vars?: Record<string, string> } | null {
  if (estado === 'ok') return null;
  if (estado === 'voltou') return { chave: 'Ligação de volta' };
  if (estado === 'rede-fraca') {
    return guardado ? { chave: 'Rede fraca · horários guardados de {quando}', vars: { quando: guardado } } : { chave: 'Rede fraca · a mostrar a última informação' };
  }
  return guardado ? { chave: 'Sem rede · horários guardados de {quando}', vars: { quando: guardado } } : { chave: 'Sem rede · ainda sem horários guardados' };
}
