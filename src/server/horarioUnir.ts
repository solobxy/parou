// =====================================================================================
// UNIR: horário do dia de uma paragem a partir do GTFS oficial da TMP («unirh» na base, o mesmo do planeador).
//
// As partidas da UNIR vêm da AMP (paragens.amp.pt), pedidas pelo telemóvel (a AMP só aceita ligações de Portugal).
// Quando a AMP não responde, a app ficava sem nenhuma partida da UNIR (8/12/2026: o servidor também não chega à AMP, e
// todas as paragens da UNIR apareciam vazias). Isto devolve o horário no mesmo formato da AMP, para servir de reserva.
// =====================================================================================
import { DateTime } from 'luxon';
import { getDatabase } from './db/gtfsDatabase';
import { getActiveServices, isServiceActive } from './dadosProntos';

export interface HorarioUnir {
  /** Número da linha («8006») */
  linha: string;
  destino: string;
  /** HH:MM:SS do dia de serviço (pode passar das 24:00) */
  chegada: string;
  hora: number;
  minuto: number;
  trip_id: string;
  sentido: string;
}

const hms = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** Código da AMP válido («gon:155») */
export const codigoUnirValido = (c: string) => /^[a-z]{2,4}:\d{1,6}$/i.test(c);

/** Horário do dia (AAAA-MM-DD, hora de Lisboa) da paragem da UNIR com o código da AMP («gon:155») */
export function horarioUnirDoDia(codigo: string, dia?: string): { designa: string | null; horarios: HorarioUnir[] } {
  const cod = String(codigo || '').replace(/^unir:/, '').trim().toLowerCase();
  if (!codigoUnirValido(cod)) return { designa: null, horarios: [] };
  const db = getDatabase();
  const d = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia)
    ? DateTime.fromISO(dia, { zone: 'Europe/Lisbon' }).set({ hour: 12 })
    : DateTime.now().setZone('Europe/Lisbon');
  const ativos = getActiveServices(d.toJSDate(), 'Europe/Lisbon');
  const nome = db.prepare('SELECT stop_name FROM stops WHERE stop_id = ?').get(`unir:${cod}`) as { stop_name: string } | undefined;
  const linhas = db.prepare(`
    SELECT st.departure_secs AS s, t.trip_id, t.trip_headsign AS destino, t.direction_id AS sentido, t.route_id, t.service_id, t.feed_id
    FROM stop_times st INDEXED BY idx_stop_times_stop
    JOIN trips t ON t.trip_id = st.trip_id
    WHERE st.stop_id = ?
      AND EXISTS (SELECT 1 FROM stop_times st2 WHERE st2.trip_id = st.trip_id AND st2.stop_sequence > st.stop_sequence)
    ORDER BY st.departure_secs
  `).all(`unirh:${cod}`) as Array<{ s: number; trip_id: string; destino: string | null; sentido: number | null; route_id: string; service_id: string; feed_id: string }>;
  const horarios: HorarioUnir[] = [];
  const vistas = new Set<string>();
  for (const l of linhas) {
    if (!isServiceActive(l.feed_id, l.service_id, ativos)) continue;
    if (vistas.has(l.trip_id)) continue;
    vistas.add(l.trip_id);
    horarios.push({
      linha: String(l.route_id).replace(/^unirh:/, ''),
      destino: l.destino || '',
      chegada: hms(l.s),
      hora: Math.floor(l.s / 3600),
      minuto: Math.floor((l.s % 3600) / 60),
      trip_id: l.trip_id,
      sentido: String(l.sentido ?? ''),
    });
  }
  return { designa: nome?.stop_name || null, horarios };
}
