// Horário de uma linha numa paragem num dia escolhido: hoje, amanhã ou os dias seguintes (pedido de um passageiro,
// 20/11/2026: «não consigo ver os horários de amanhã»). Conta o dia de serviço: viagens depois da meia-noite ficam no
// fim, como 00:05. Não conta a última paragem de cada viagem nem paragens onde não se pode entrar.
// Se o operador ainda não publicou esse dia, usa o mesmo dia da semana mais perto que esteja publicado e diz «previsto».
import { DateTime } from 'luxon';
import { getDatabase, SEM_APARTE } from './db/gtfsDatabase';
import { getActiveServices, isServiceActive, getManifestData } from './dadosProntos';
import { eChegadaAoPosteSeguinteDoMesmoSitio } from './chegadaTerminal';
import type { AvisoGreve } from './grevesPlaneador';
import { greveDaPartida, estadoDaGreve, grevesDoIntervalo, juntarResumo, type EstadoGreve, type ResumoGreve } from './grevesPartidas';

const ZONA = 'Europe/Lisbon';
/** Até quantos dias à frente se pode pedir (a app mostra 7: hoje e os 6 seguintes) */
export const MAX_DIAS_A_FRENTE = 14;

export interface PartidaDoDia {
  /** Segundos desde a meia-noite do dia de serviço (passa de 86400 depois da meia-noite) */
  s: number;
  hora: string;
  destino: string; /** viagem (trip_id): ao tocar na hora vê-se por onde passa */ v?: string;
  /** Greve nesse dia (aviso do operador): sem serviço, pode não se realizar, ou serviço reduzido com outras frequências */
  greve?: EstadoGreve;
}

export interface HorarioDoDia {
  data: string;
  /** ok: há partidas; sem-partidas: o dia está publicado mas a linha não passa; ultima-paragem: aqui só se chega;
   *  sem-dados: a linha não tem horários nesta paragem (ou nenhum dia publicado) */
  estado: 'ok' | 'sem-partidas' | 'ultima-paragem' | 'sem-dados';
  previsto: boolean;
  /** Dia publicado que serviu de base quando o pedido ainda não estava publicado */
  dataReferencia?: string;
  partidas: PartidaDoDia[];
  /** Avisos de greve que mudam este dia (o que funciona, frequências, véspera a acabar mais cedo) */
  greves?: ResumoGreve[];
}

/** Feriados nacionais (fixos e os da Páscoa: Sexta-feira Santa, Páscoa e Corpo de Deus) */
export function feriadoNacional(d: DateTime): boolean {
  const md = d.toFormat('MM-dd');
  if (['01-01', '04-25', '05-01', '06-10', '08-15', '10-05', '11-01', '12-01', '12-08', '12-25'].includes(md)) return true;
  const y = d.year, a = y % 19, b = Math.floor(y / 100), c = y % 100, dd = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - dd - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const pascoa = DateTime.fromObject({ year: y, month: Math.floor((h + l - 7 * m + 114) / 31), day: ((h + l - 7 * m + 114) % 31) + 1 }, { zone: d.zone });
  const dia = d.startOf('day');
  return [-2, 0, 60].some((k) => pascoa.plus({ days: k }).hasSame(dia, 'day'));
}

/** Data pedida (AAAA-MM-DD), só de ontem até MAX_DIAS_A_FRENTE dias à frente; senão null */
export function lerDataPedida(texto: unknown, hoje: DateTime = DateTime.now().setZone(ZONA)): DateTime | null {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const d = DateTime.fromISO(texto, { zone: ZONA });
  if (!d.isValid) return null;
  const dias = Math.round(d.startOf('day').diff(hoje.setZone(ZONA).startOf('day'), 'days').days);
  return dias >= -1 && dias <= MAX_DIAS_A_FRENTE ? d.startOf('day') : null;
}

const horaDe = (s: number) => {
  const h = Math.floor(s / 3600) % 24;
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

/**
 * `viagem` (opcional): a viagem aberta no Perto. O horário fica com o sentido dela e com todas as linhas do mesmo nome no
 * mesmo operador (a CP tem uma linha por cada par de estações: só pela linha da viagem o horário vinha incompleto).
 */
/** Carris Metropolitana: as partidas em direto vêm com códigos da API da CM (linha «cm:3703», paragem «cm:020085», viagem
 *  sem prefixo), mas os horários estão no feed «cmh» («cmh:3703», «cmh:020085», «cmh:[…]3703_0_2_…»). */
export function codigosCm(routeId: string, stopId: string, viagem?: string): { routeId: string; stopId: string; viagem?: string } {
  // UNIR: a linha e a paragem da app são «unir:…» e o horário oficial (GTFS da TMP) está em «unirh:…»
  if (/^unir:/.test(routeId)) return { routeId: routeId.replace(/^unir:/, 'unirh:'), stopId: stopId.replace(/^unir:/, 'unirh:'), viagem };
  const ehCm = /^cm:/.test(routeId) || /^cm:/.test(stopId);
  if (!ehCm) return { routeId, stopId, viagem };
  const r = routeId.replace(/^cm:(\[[^\]]*\])*/, 'cmh:');
  const st = stopId.replace(/^cm:/, 'cmh:');
  let v = viagem && !/^cmh:/.test(viagem) && !/^cm_trip_/.test(viagem) ? `cmh:${viagem}` : viagem;
  // «cm_trip_[YA15B]3703_0_2_16:24» (partida do horário da API): uma viagem qualquer do mesmo percurso dá o sentido
  const padrao = v && /^cm_trip_/.test(v) ? /^cm_trip_(?:\[[^\]]*\])*(\d+_\d+_\d+)_/.exec(v)?.[1] : undefined;
  if (v && /^cm_trip_/.test(v)) {
    v = undefined;
    if (padrao) {
      const t = getDatabase().prepare("SELECT trip_id AS t FROM trips WHERE route_id = ? AND trip_id LIKE ? LIMIT 1").get(r, `cmh:%]${padrao}_%`) as { t: string } | undefined;
      v = t?.t;
    }
  }
  return { routeId: r, stopId: st, viagem: v };
}

type LinhaParagem = { s: number; sv: string; f: string; h: string | null; pk: number; seq: number; ultima: number; t: string; rs: string | null };

/**
 * UNIR: na app os sentidos são 1 e 2 (da AMP) e no horário oficial 0 e 1, sem regra certa entre uns e outros. O sentido do
 * horário é aquele cujas viagens passam, a seguir a esta paragem, por mais paragens do sentido pedido.
 */
function sentidoUnir(routeId: string, stopId: string, sentido: number): number {
  const db = getDatabase();
  const viagens = db.prepare(`
    SELECT COALESCE(t.direction_id, 0) AS d, MIN(t.trip_id) AS t FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id
    WHERE st.stop_id = ? AND t.route_id = ? GROUP BY 1
  `).all(stopId.replace(/^unir:/, 'unirh:'), routeId.replace(/^unir:/, 'unirh:')) as Array<{ d: number; t: string }>;
  if (viagens.length < 2) return viagens[0]?.d ?? sentido;
  const daApp = (db.prepare('SELECT stop_id AS id FROM stop_routes WHERE route_id = ? AND direction_id = ? ORDER BY stop_sequence').all(routeId, sentido) as Array<{ id: string }>).map((x) => x.id);
  const seguintes = new Set(daApp.slice(daApp.indexOf(stopId) + 1).map((x) => x.replace(/^unir:/, 'unirh:')));
  let melhor = viagens[0].d, pontos = -1;
  for (const v of viagens) {
    const depois = (db.prepare('SELECT stop_id AS id FROM stop_times WHERE trip_id = ? ORDER BY stop_sequence').all(v.t) as Array<{ id: string }>).map((x) => x.id);
    const n = depois.slice(depois.indexOf(stopId.replace(/^unir:/, 'unirh:')) + 1).filter((x) => seguintes.has(x)).length;
    if (n > pontos) { pontos = n; melhor = v.d; }
  }
  return melhor;
}

/** As passagens de todas as viagens desta linha (e sentido) nesta paragem, sem olhar ao dia */
function linhasDaParagem(routeId: string, stopId: string, sentido: number, viagem?: string): LinhaParagem[] {
  if (/^unir:/.test(routeId) && !viagem) sentido = sentidoUnir(routeId, stopId, sentido);
  ({ routeId, stopId, viagem } = codigosCm(routeId, stopId, viagem));
  const db = getDatabase();
  let linhas: LinhaParagem[];
  const daViagem = viagem
    ? db.prepare('SELECT t.route_id AS r, COALESCE(t.direction_id, 0) AS d, t.feed_id AS f FROM trips t WHERE t.trip_id = ?').get(viagem) as { r: string; d: number; f: string } | undefined
    : undefined;
  if (daViagem) {
    linhas = db.prepare(`
      SELECT st.departure_secs AS s, t.service_id AS sv, t.feed_id AS f, t.trip_headsign AS h, COALESCE(st.pickup_type, 0) AS pk,
             st.trip_id AS t, (SELECT rr.route_short_name FROM routes rr WHERE rr.route_id = t.route_id) AS rs,
             st.stop_sequence AS seq, (SELECT MAX(x.stop_sequence) FROM stop_times x WHERE x.trip_id = st.trip_id) AS ultima
      FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id
      WHERE st.stop_id = ? AND COALESCE(t.direction_id, 0) = ?
        AND (t.route_id = ? OR t.route_id IN (SELECT r2.route_id FROM routes r2 WHERE r2.feed_id = ?
          AND COALESCE(r2.route_short_name, r2.route_id) = (SELECT COALESCE(r1.route_short_name, r1.route_id) FROM routes r1 WHERE r1.route_id = ?)))
    `).all(stopId, daViagem.d, daViagem.r, daViagem.f, daViagem.r) as typeof linhas;
  } else {
    linhas = db.prepare(`
      SELECT st.departure_secs AS s, t.service_id AS sv, t.feed_id AS f, t.trip_headsign AS h, COALESCE(st.pickup_type, 0) AS pk,
             st.trip_id AS t, (SELECT rr.route_short_name FROM routes rr WHERE rr.route_id = t.route_id) AS rs,
             st.stop_sequence AS seq, (SELECT MAX(x.stop_sequence) FROM stop_times x WHERE x.trip_id = st.trip_id) AS ultima
      FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id
      WHERE st.stop_id = ? AND t.route_id = ? AND COALESCE(t.direction_id, 0) = ?
    `).all(stopId, routeId, sentido) as typeof linhas;
  }
  return linhas;
}

/** Partidas desse dia nesta paragem com a viagem (trip_id) e o número de ordem da paragem: para o comprovativo de atraso */
export function viagensDoDia(routeId: string, stopId: string, sentido: number, dia: DateTime, viagem?: string): Array<{ s: number; t: string; seq: number; destino: string }> {
  const ativos = getActiveServices(dia.setZone(ZONA).startOf('day').toJSDate(), ZONA);
  return linhasDaParagem(routeId, stopId, sentido, viagem)
    .filter((l) => Number.isFinite(l.s) && l.pk !== 1 && l.seq < l.ultima && isServiceActive(l.f, l.sv, ativos) && !eChegadaAoPosteSeguinteDoMesmoSitio(l.t, stopId, l.seq, l.s))
    .map((l) => ({ s: l.s, t: l.t, seq: l.seq, destino: (l.h || '').trim() }))
    .sort((x, y) => x.s - y.s);
}

/** Uma viagem desta linha (e sentido) nesta paragem com a hora mais perto de s, em qualquer dia: dá a ordem das paragens
 *  quando o horário desse dia já não está na base (comprovativo de dias antigos) */
export function viagemParecida(routeId: string, stopId: string, sentido: number, viagem: string | undefined, s: number): { t: string; seq: number; s: number } | null {
  let melhor: LinhaParagem | null = null;
  for (const l of linhasDaParagem(routeId, stopId, sentido, viagem)) {
    if (!Number.isFinite(l.s) || l.pk === 1 || l.seq >= l.ultima || eChegadaAoPosteSeguinteDoMesmoSitio(l.t, stopId, l.seq, l.s)) continue;
    if (!melhor || Math.abs(l.s - s) < Math.abs(melhor.s - s)) melhor = l;
  }
  return melhor ? { t: melhor.t, seq: melhor.seq, s: melhor.s } : null;
}

export function horarioDoDia(routeId: string, stopId: string, sentido: number, dia: DateTime, viagem?: string, greves: AvisoGreve[] = []): HorarioDoDia {
  const db = getDatabase();
  const data = dia.setZone(ZONA).startOf('day');
  const base: HorarioDoDia = { data: data.toISODate() || '', estado: 'sem-dados', previsto: false, partidas: [] };
  const linhas = linhasDaParagem(routeId, stopId, sentido, viagem);
  if (linhas.length === 0) return base;
  const saidas = linhas.filter((l) => Number.isFinite(l.s) && l.pk !== 1 && l.seq < l.ultima && !eChegadaAoPosteSeguinteDoMesmoSitio(l.t, stopId, l.seq, l.s));
  if (saidas.length === 0) return { ...base, estado: 'ultima-paragem' };

  // Dias que o operador publicou (o dia pedido pode estar para lá do fim)
  const feedId = saidas[0].f;
  const limites = db.prepare(`
    SELECT MIN(a) AS ini, MAX(b) AS fim FROM (
      SELECT MIN(start_date) AS a, MAX(end_date) AS b FROM calendar WHERE feed_id = ?
      UNION ALL SELECT MIN(date), MAX(date) FROM calendar_dates WHERE feed_id = ? AND exception_type = 1 AND ${SEM_APARTE})
  `).get(feedId, feedId) as { ini: string | null; fim: string | null } | undefined;
  const publicado = (d: DateTime) => {
    const ymd = d.toFormat('yyyyMMdd');
    // Carris Metropolitana: só os próximos 8 dias têm todas as viagens (o GTFS deles é enorme); depois disso o dia viria
    // com só parte das viagens, por isso conta como ainda não publicado (mostra-se o previsto, avisado)
    // (a base tem de ontem até 8 dias depois do dia em que foi construída)
    if (feedId === 'cmh') {
      // o construtor conta os 8 dias a partir do dia em que COMEÇOU (built_at é o fim: tira-se a duração)
      const man = getManifestData() as { built_at?: string; duration_s?: number } | null;
      const b = man?.built_at;
      const fimConstr = b ? DateTime.fromISO(String(b)).setZone(ZONA) : DateTime.now().setZone(ZONA);
      const construida = fimConstr.minus({ seconds: Number(man?.duration_s) || 0 }).startOf('day');
      if (d.startOf('day').diff(construida.isValid ? construida : DateTime.now().setZone(ZONA).startOf('day'), 'days').days > 8) return false;
    }
    return Boolean(limites?.ini && limites?.fim && ymd >= limites.ini && ymd <= limites.fim);
  };
  // Greves: as horas são as do dia pedido (o dia de referência só dá o horário)
  const relevantes = grevesDoIntervalo(greves, data.toMillis(), data.plus({ hours: 30 }).toMillis());
  const nomeParagem = relevantes.length ? String((db.prepare('SELECT stop_name AS n FROM stops WHERE stop_id = ?').get(stopId) as any)?.n || '') : '';
  const resumos = new Map<string, ResumoGreve>();
  const doDia = (d: DateTime) => {
    const ativos = getActiveServices(d.toJSDate(), ZONA);
    const vistas = new Set<string>();
    const out: PartidaDoDia[] = [];
    for (const l of saidas.filter((x) => isServiceActive(x.f, x.sv, ativos)).sort((a, b) => a.s - b.s)) {
      const destino = (l.h || '').trim();
      const chave = `${l.s}|${destino}`;
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      const p: PartidaDoDia = { s: l.s, hora: horaDe(l.s), destino, v: l.t };
      if (relevantes.length) {
        const ms = data.set({ hour: 12 }).minus({ hours: 12 }).plus({ seconds: l.s }).toMillis(); // meio-dia − 12 h (dias de mudança de hora)
        const g = greveDaPartida(db, { feed: l.f, partidaMs: ms, trip: l.t, paragem: nomeParagem || undefined, linha: l.rs || undefined }, relevantes);
        const e = estadoDaGreve(g);
        if (e && g) { p.greve = e.estado; juntarResumo(resumos, db, l.f, relevantes, g, ms); }
      }
      out.push(p);
    }
    return out;
  };
  const comGreves = (h: HorarioDoDia): HorarioDoDia => {
    if (!resumos.size) return h;
    // na véspera, o dia da greve só aparece pelas viagens depois da meia-noite: fica só o aviso da véspera
    const lista = [...resumos.values()];
    const vesperas = new Set(lista.filter((r) => r.vespera).map((r) => `${r.operador}|${r.titulo}`));
    return { ...h, greves: lista.filter((r) => r.vespera || !vesperas.has(`${r.operador}|${r.titulo}`)) };
  };

  if (publicado(data) || !limites?.fim) {
    const partidas = doDia(data);
    return comGreves({ ...base, estado: partidas.length ? 'ok' : 'sem-partidas', partidas });
  }
  // Ainda não publicado (ou já acabou): o mesmo dia da semana mais perto que esteja publicado
  // feriado nacional: vale o horário de domingos e feriados (o domingo publicado mais perto); senão o mesmo dia da semana
  const deltas = feriadoNacional(data)
    ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, -1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11, -12, -13].filter((k) => data.plus({ days: k }).weekday === 7)
    : [-7, -14, -21, -28, 7, 14, 21, 28];
  for (const delta of deltas) {
    const ref = data.plus({ days: delta });
    if (!publicado(ref)) continue;
    const partidas = doDia(ref);
    return comGreves({ ...base, estado: partidas.length ? 'ok' : 'sem-partidas', previsto: true, dataReferencia: ref.toISODate() || undefined, partidas });
  }
  return base;
}
