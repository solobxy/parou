// Depois da meia-noite (30/12/2026): a API da Carris Metropolitana continua no dia de serviço da véspera até de madrugada. O
// autocarro das 00:41 vem como «24:41:00» e o «05:20» é o da manhã que já passou. Quem só olhava para a hora escondia os
// últimos autocarros da noite e mostrava os de ontem como se fossem os próximos. Com o instante (unix) não há engano.

/** Segundos desde a meia-noite de hoje (pode ser negativo: já passou ontem). Sem instante, só as horas ≥ 24:00 dizem que são da véspera. */
export function segundosDeHoje(segundosDaHora: number, unix: unknown, agoraSegs: number, agoraMs = Date.now()): number {
  const u = Number(unix);
  if (unix !== null && unix !== undefined && unix !== '' && Number.isFinite(u) && u > 1e9) return Math.round(agoraSegs + u - agoraMs / 1000);
  if (segundosDaHora >= 86400 && agoraSegs < 5 * 3600) return segundosDaHora - 86400;
  return segundosDaHora;
}

/** Junta as partidas do dia de serviço da véspera que passam depois da meia-noite, as de hoje e, à noite, as primeiras de amanhã */
export function partidasEmVoltaDaMeiaNoite<T>(doDia: (desvioDias: number) => Array<{ x: T; segundos: number }>, agoraSegs: number, minimo: number): Array<{ x: T; segundos: number }> {
  const ontem = agoraSegs < 6 * 3600 ? doDia(-1).map((d) => ({ x: d.x, segundos: d.segundos - 86400 })) : [];
  let r = [...ontem, ...doDia(0)].filter((d) => d.segundos >= agoraSegs - 60);
  if (r.length < minimo || agoraSegs > 21 * 3600) r = r.concat(doDia(1).map((d) => ({ x: d.x, segundos: d.segundos + 86400 })));
  return r.sort((a, b) => a.segundos - b.segundos);
}
