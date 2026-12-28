/**
 * A app mostra as paragens da Carris Metropolitana e da UNIR como «cm:…» / «unir:…»,
 * mas o horário oficial está nos feeds «cmh» / «unirh» (paragens e linhas com esse prefixo).
 * Sem este mapeamento, /api/transit/stop/:id procura stop_times em «cm:» / «unir:» e devolve 0 partidas.
 */

export interface HorarioDaParagem {
  /** Feed do horário (cmh, unirh, ou o próprio prefixo da app) */
  feedId: string;
  /** stop_id como está em stop_times */
  stopId: string;
  /** Feed da app (carris_metropolitana, unir, …) */
  feedApp: string;
}

export function horarioDaParagem(stopId: string): HorarioDaParagem {
  const id = String(stopId || '');
  if (id.startsWith('cm:') || id.startsWith('cmh:')) {
    const codigo = id.replace(/^cmh?:/, '');
    return { feedId: 'cmh', stopId: `cmh:${codigo}`, feedApp: 'carris_metropolitana' };
  }
  if (id.startsWith('unir:') || id.startsWith('unirh:')) {
    const codigo = id.replace(/^unir(?:h)?:/, '');
    return { feedId: 'unirh', stopId: `unirh:${codigo}`, feedApp: 'unir' };
  }
  const i = id.indexOf(':');
  const feedId = i !== -1 ? id.slice(0, i) : id;
  return { feedId, stopId: id, feedApp: feedId };
}

/** stop_id da app («cm:060451», «unir:prt:2») */
export function idParagemDaApp(stopId: string): string {
  const id = String(stopId || '');
  if (id.startsWith('cmh:')) return `cm:${id.slice(4)}`;
  if (id.startsWith('unirh:')) return `unir:${id.slice(6)}`;
  return id;
}

/** route_id da app («cm:3708», «unir:5003») */
export function idLinhaDaApp(routeId: string): string {
  const id = String(routeId || '');
  if (id.startsWith('cmh:')) return `cm:${id.slice(4)}`;
  if (id.startsWith('unirh:')) return `unir:${id.slice(6)}`;
  return id;
}

/** Parte do stop_id a seguir ao prefixo do feed («unir:prt:2» → «prt:2»). */
export function idSemPrefixo(stopId: string): string {
  const id = String(stopId || '');
  const i = id.indexOf(':');
  return i !== -1 ? id.slice(i + 1) : id;
}

/** As viagens cmh:/unirh: ligam-se às linhas cm:/unir: da tabela routes. */
export const SQL_ROTA_DO_HORARIO = `CASE WHEN t.route_id LIKE 'cmh:%' THEN 'cm:' || substr(t.route_id, 5) WHEN t.route_id LIKE 'unirh:%' THEN 'unir:' || substr(t.route_id, 7) ELSE t.route_id END`;
