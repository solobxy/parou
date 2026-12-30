/**
 * Paragens agrupadas (várias plataformas com o mesmo nome): todas as paragens do grupo
 * entram nas consultas de tempo real e da UNIR. Antes cortava-se a 3 STCP e 2 UNIR e
 * faltavam linhas nas interfaces grandes.
 */

export function idsDoPrefixo(ids: readonly string[] | undefined, prefixo: string): string[] {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const id of ids || []) {
    const s = String(id || '').trim();
    if (!s.startsWith(prefixo) || vistos.has(s)) continue;
    vistos.add(s);
    saida.push(s);
  }
  return saida;
}

/** Códigos STCP de um grupo (`stcp:ANT1` → `stcp:ANT1`), sem tecto. */
export function paragensStcpDoGrupo(memberStopIds: readonly string[] | undefined): string[] {
  return idsDoPrefixo(memberStopIds, 'stcp:');
}

/** A paragem tem operador com tempos em direto (STCP, Carris Metropolitana, TUB, UNIR). */
export function pedeTempoReal(stop: { member_stop_ids?: readonly string[]; feed_ids?: readonly string[] }): boolean {
  const ids = stop.member_stop_ids || [];
  if (paragensStcpDoGrupo(ids).length > 0) return true;
  if (ids.some((id) => id.startsWith('cm:') || id.startsWith('cmh:') || id.startsWith('tub_braga:') || id.startsWith('unir:'))) return true;
  return (stop.feed_ids || []).some((f) => f === 'stcp' || f === 'carris_metropolitana' || f === 'tub_braga' || f === 'unir');
}

/**
 * Códigos UNIR a pedir à AMP: só membros `unir:*`.
 * Um poste STCP+UNIR nunca envia o id STCP (`stcp:RF1`) como se fosse código UNIR.
 */
export function idsUnirParaPartidas(stop: { member_stop_ids?: readonly string[]; feed_ids?: readonly string[] }): string[] {
  return codigosUnirDoGrupo(stop.member_stop_ids);
}

/** Códigos UNIR da AMP de um grupo (`unir:vng:255` → `vng:255`), sem tecto. */
export function codigosUnirDoGrupo(memberStopIds: readonly string[] | undefined): string[] {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const id of memberStopIds || []) {
    const s = String(id || '').trim();
    if (!s.startsWith('unir:')) continue;
    const codigo = s.slice(5).trim();
    if (!codigo || vistos.has(codigo)) continue;
    vistos.add(codigo);
    saida.push(codigo);
  }
  return saida;
}
