// Véspera de Natal e de Ano Novo: quase todos os operadores acabam mais cedo e recomeçam mais tarde, e muitos só o dizem num
// comunicado (o GTFS fica com o horário normal). Todos os anos, sem ser preciso mexer em nada, a app avisa nessas horas.
export type Quadra = 'natal' | 'ano-novo';

/** Partes da data em Lisboa (o aviso segue a hora de Portugal, esteja o telemóvel no fuso que estiver) */
function emLisboa(agora: Date): { mes: number; dia: number; hora: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(agora).map((x) => [x.type, Number(x.value)]));
  return { mes: p.month, dia: p.day, hora: p.hour };
}

/** Das 12h da véspera às 10h do feriado; fora disso, null. */
export function quadraAgora(agora: Date = new Date()): Quadra | null {
  const { mes, dia, hora } = emLisboa(agora);
  if (mes === 12 && ((dia === 24 && hora >= 12) || (dia === 25 && hora < 10))) return 'natal';
  if ((mes === 12 && dia === 31 && hora >= 12) || (mes === 1 && dia === 1 && hora < 10)) return 'ano-novo';
  return null;
}
