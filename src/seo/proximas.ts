// =====================================================================================
// Próximas partidas a partir do horário de hoje (segundos desde a meia-noite; depois da meia-noite passa de 86400).
// Usado no topo das páginas das linhas e repetido no browser (ver SCRIPT_PROXIMAS em paginas.ts) para não ficar
// desatualizado com a cache. Puro, para ser testado sozinho.
// =====================================================================================

/** As próximas `n` partidas a partir de `agora` (inclui a que sai neste minuto) */
export function proximasDoDia(partidas: number[], agora: number, n = 3): number[] {
  const desde = agora - 59;
  return partidas.filter((s) => Number.isFinite(s) && s >= desde).sort((a, b) => a - b).slice(0, n);
}

/** Segundos desde a meia-noite em Lisboa para um instante (Date) */
export function segundosEmLisboa(d: Date): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d).split(':').map(Number);
  return (p[0] % 24) * 3600 + p[1] * 60 + p[2];
}
