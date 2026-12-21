/** Texto da frescura dos dados em direto, e se já passaram mais de 2 min. */
export function estadoFrescura(quando: number | null, agora = Date.now()): { texto: string; stale: boolean; segundos: number } {
  if (quando == null || !Number.isFinite(quando)) return { texto: '', stale: false, segundos: 0 };
  const segundos = Math.max(0, Math.round((agora - quando) / 1000));
  if (segundos > 120) return { texto: 'Sem atualização há >2 min', stale: true, segundos };
  if (segundos < 8) return { texto: 'Atualizado agora', stale: false, segundos };
  return { texto: `há {n} s`, stale: false, segundos };
}

/** Mostra «Previsto» quando a partida não vem em direto e não está sem serviço. */
export function mostraPrevisto(isRealtime: boolean, greve?: string): boolean {
  return !isRealtime && greve !== 'sem-servico';
}

/** Minutos até à partida, para o sino de aviso (>5 min). */
export function minutosAtePartida(dep: { countdown_minutes?: number; etaMinutes?: number; departureMinutes?: number; minutesRemaining?: number }): number | null {
  for (const k of ['countdown_minutes', 'etaMinutes', 'departureMinutes', 'minutesRemaining'] as const) {
    const n = dep[k];
    if (typeof n === 'number' && Number.isFinite(n)) return n;
  }
  return null;
}
