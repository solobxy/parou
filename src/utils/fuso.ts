// Os Açores têm sempre menos uma hora do que o continente e a Madeira (mudam no mesmo instante). Os horários vêm na hora da
// terra, e a app fazia as contas com a hora de Lisboa: um autocarro da Terceira daqui a 1 h 46 aparecia como «46 min»
// (visto a 30/12/2026 ao juntar a Terceira, São Jorge e as Flores; São Miguel, Pico e Faial também estavam assim).

/** Operadores (feeds) dos Açores. O teste fusoAcores confirma que todos os da região «Açores» estão aqui. */
export const OPERADORES_ACORES: ReadonlySet<string> = new Set([
  'azoresbus', 'atlanticoline', 'pdl_minibus', 'farias_faial', 'utc_pico', 'tsm_santa_maria', 'mobiazores', 'sao_jorge', 'flores_utc',
]);
export const ZONA_LISBOA = 'Europe/Lisbon';
export const ZONA_ACORES = 'Atlantic/Azores';

/** Fuso de um operador, linha, paragem ou viagem pelo id («mobiazores», «mobiazores:evt_9», «line-azoresbus:101») */
export function zonaDoId(id: unknown): string {
  if (typeof id !== 'string') return ZONA_LISBOA;
  const operador = id.replace(/^(?:line|stop)-/, '').split(':')[0];
  return OPERADORES_ACORES.has(operador) ? ZONA_ACORES : ZONA_LISBOA;
}

/** Fuso de uma partida, qualquer que seja o formato em que vem (Perto, Horários, Favoritos) */
export function zonaDaPartida(dep: any): string {
  if (!dep) return ZONA_LISBOA;
  for (const id of [dep.operatorId, dep.operator_id, dep.feed_id, dep.feedId, dep.routeId, dep.route_id, dep.stopId, dep.stop_id, dep.tripId, dep.trip_id, dep.lineId, dep.line_id]) {
    if (typeof id === 'string' && id) return zonaDoId(id);
  }
  return ZONA_LISBOA;
}
