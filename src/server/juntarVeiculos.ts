import type { LiveVehicle } from './realtimeEngine';

/** Um veículo que já veio do feed direto não volta a entrar pela TML. */
export function juntarVeiculos(listas: LiveVehicle[][]): LiveVehicle[] {
  const porId = new Map<string, LiveVehicle>();
  const visto = new Set<string>();
  for (const lista of listas) {
    for (const v of lista) {
      if (!v?.id || porId.has(v.id)) continue;
      const chave = `${v.operator}|${v.lat.toFixed(4)}|${v.lon.toFixed(4)}|${v.line_id}`;
      if (visto.has(chave)) continue;
      porId.set(v.id, v);
      visto.add(chave);
    }
  }
  return [...porId.values()];
}
