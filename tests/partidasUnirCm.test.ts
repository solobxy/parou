/**
 * Partidas nas paragens da UNIR e da Carris Metropolitana: a app usa «unir:» / «cm:»,
 * o horário oficial está em «unirh:» / «cmh:». Sem o mapeamento a paragem vinha vazia.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-partidas-'));
process.env.PAROU_DATA_DIR = dir;

const { getDatabase, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase.ts');
const { StopsEngine } = await import('../src/server/stopsEngine.ts');
const { DepartureEngine } = await import('../src/server/departureEngine.ts');
const { horarioDaParagem, idParagemDaApp, idLinhaDaApp } = await import('../src/server/horarioFeed.ts');

function inserirBase() {
  const db = getDatabase();
  db.prepare("UPDATE feeds SET status = 'OK', operator_name = COALESCE(operator_name, ?) WHERE id = ?").run('UNIR', 'unir');
  db.prepare("UPDATE feeds SET status = 'OK' WHERE id = 'carris_metropolitana'").run();
  db.prepare("UPDATE feeds SET status = 'OK' WHERE id = 'stcp'").run();

  const stop = db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon) VALUES (?,?,?,?,?)');
  stop.run('unir:prt:2', 'unir', 'Hospital S. João (Circunvalação)', 41.1827, -8.5996);
  stop.run('unir:prt:3', 'unir', 'Hospital S. João (saída)', 41.1830, -8.5990);
  stop.run('cm:060451', 'carris_metropolitana', 'Cais do Sodré (Metro)', 38.70624, -9.145047);
  stop.run('cm:060452', 'carris_metropolitana', 'Cais do Sodré (Metro)', 38.70650, -9.145200);
  stop.run('cm:060419', 'carris_metropolitana', 'Cais do Sodré (Terminal)', 38.70610, -9.145400);
  stop.run('stcp:TEST1', 'stcp', 'Aliados', 41.148, -8.611);
  stop.run('stcp:TEST2', 'stcp', 'Trindade', 41.152, -8.609);

  const route = db.prepare('INSERT INTO routes (route_id, feed_id, route_short_name, route_long_name, route_type) VALUES (?,?,?,?,3)');
  route.run('unir:5003', 'unir', '5003', 'Hospital S. João – Estádio do Dragão');
  route.run('cm:3708', 'carris_metropolitana', '3708', 'Cais do Sodré – Lisboa');
  route.run('stcp:200', 'stcp', '200', 'Aliados – Trindade');

  const trip = db.prepare('INSERT INTO trips (trip_id, feed_id, route_id, service_id, trip_headsign) VALUES (?,?,?,?,?)');
  trip.run('unirh:t5003', 'unirh', 'unirh:5003', 'ut', 'Estádio do Dragão');
  trip.run('cmh:t3708', 'cmh', 'cmh:3708', 'noite', 'Lisboa (C. Sodré)');
  trip.run('cmh:t3708v', 'cmh', 'cmh:3708', 'noite', 'Costa da Caparica (Terminal)');
  trip.run('stcp:t200', 'stcp', 'stcp:200', 'util', 'Trindade');

  const st = db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES (?,?,?,?,?,?,0)');
  // UNIR: 08:40 e 09:10 no dia 29 (terça)
  st.run('unirh', 'unirh:t5003', 'unirh:prt:2', 8 * 3600 + 40 * 60, 8 * 3600 + 40 * 60, 1);
  st.run('unirh', 'unirh:t5003', 'unirh:prt:3', 8 * 3600 + 50 * 60, 8 * 3600 + 50 * 60, 2);
  // CM noite: 00:24 no poste de partida 060452; 060451 é o fim da carreira (seq 53, pickup 1) e a 54 já não deixa entrar
  st.run('cmh', 'cmh:t3708v', 'cmh:060452', 24 * 3600 + 24 * 60, 24 * 3600 + 24 * 60, 2);
  st.run('cmh', 'cmh:t3708v', 'cmh:060419', 24 * 3600 + 50 * 60, 24 * 3600 + 50 * 60, 3);
  db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES (?,?,?,?,?,?,1)')
    .run('cmh', 'cmh:t3708', 'cmh:060451', 24 * 3600 + 24 * 60, 24 * 3600 + 24 * 60, 53);
  db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES (?,?,?,?,?,?,1)')
    .run('cmh', 'cmh:t3708', 'cmh:060419', 24 * 3600 + 26 * 60, 24 * 3600 + 26 * 60, 54);
  trip.run('cmh:t3708b', 'cmh', 'cmh:3708', 'noite', 'Lisboa (C. Sodré)');
  db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES (?,?,?,?,?,?,1)')
    .run('cmh', 'cmh:t3708b', 'cmh:060451', 25 * 3600 + 24 * 60, 25 * 3600 + 24 * 60, 53);
  db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES (?,?,?,?,?,?,1)')
    .run('cmh', 'cmh:t3708b', 'cmh:060419', 25 * 3600 + 26 * 60, 25 * 3600 + 26 * 60, 54);
  trip.run('cmh:t3708vb', 'cmh', 'cmh:3708', 'noite', 'Costa da Caparica (Terminal)');
  st.run('cmh', 'cmh:t3708vb', 'cmh:060452', 25 * 3600 + 24 * 60, 25 * 3600 + 24 * 60, 2);
  st.run('cmh', 'cmh:t3708vb', 'cmh:060419', 25 * 3600 + 50 * 60, 25 * 3600 + 50 * 60, 3);
  // STCP de dia, para garantir que o mapeamento não parte os outros operadores
  st.run('stcp', 'stcp:t200', 'stcp:TEST1', 8 * 3600 + 35 * 60, 8 * 3600 + 35 * 60, 1);
  st.run('stcp', 'stcp:t200', 'stcp:TEST2', 8 * 3600 + 45 * 60, 8 * 3600 + 45 * 60, 2);

  const cal = db.prepare('INSERT INTO calendar (feed_id, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  cal.run('unirh', 'ut', 1, 1, 1, 1, 1, 0, 0, '20260101', '20271231');
  cal.run('cmh', 'noite', 1, 1, 1, 1, 1, 1, 1, '20260101', '20271231');
  cal.run('stcp', 'util', 1, 1, 1, 1, 1, 0, 0, '20260101', '20271231');
  StopsEngine.clearCache();
}

inserirBase();

after(() => {
  _fecharDbParaTeste();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* tmp */ }
});

test('mapeia paragens e linhas da app para o horário cmh/unirh', () => {
  assert.deepEqual(horarioDaParagem('unir:prt:2'), { feedId: 'unirh', stopId: 'unirh:prt:2', feedApp: 'unir' });
  assert.deepEqual(horarioDaParagem('cm:060451'), { feedId: 'cmh', stopId: 'cmh:060451', feedApp: 'carris_metropolitana' });
  assert.equal(horarioDaParagem('stcp:TEST1').stopId, 'stcp:TEST1');
  assert.equal(idParagemDaApp('unirh:prt:2'), 'unir:prt:2');
  assert.equal(idLinhaDaApp('cmh:3708'), 'cm:3708');
});

test('paragem UNIR unir:prt:2 devolve as partidas do GTFS unirh', async () => {
  const r = await DepartureEngine.nextDepartures('unir:prt:2', '2026-12-29T08:30:00+00:00', 10, { umaPorLinha: true });
  assert.equal(r.stop.id, 'unir:prt:2');
  assert.ok(r.departures.length > 0, `esperava partidas UNIR, veio ${r.departures.length} (${r.status_notice})`);
  assert.ok(r.departures.some((d) => d.route_short_name === '5003' || d.scheduled_time === '08:40'));
  assert.ok(r.departures.every((d) => d.feed_id === 'unir'));
  assert.doesNotMatch(String(r.status_notice || ''), /próximos 7 dias/);
});

test('poste de chegada 060451 não mostra a 3708; as partidas saem de 060452', async () => {
  const chegada = await DepartureEngine.nextDepartures('cm:060451', '2026-12-29T08:30:00+00:00', 10, { umaPorLinha: true });
  assert.equal(chegada.stop.id, 'cm:060451');
  assert.equal(chegada.departures.filter((d) => d.route_short_name === '3708' || d.route_id === 'cm:3708').length, 0, JSON.stringify(chegada.departures));
  const r = await DepartureEngine.nextDepartures('cm:060452', '2026-12-29T08:30:00+00:00', 10, { umaPorLinha: true });
  assert.equal(r.stop.id, 'cm:060452');
  assert.ok(r.departures.length > 0, `esperava a 3708 desta noite, veio ${r.departures.length} (${r.status_notice})`);
  assert.ok(r.departures.some((d) => (d.route_short_name === '3708' || d.route_id === 'cm:3708') && /00:24|24:24/.test(d.scheduled_time)));
  assert.ok(r.departures.every((d) => d.headsign !== 'Lisboa (C. Sodré)' || d.stop_sequence !== 53));
  assert.doesNotMatch(String(r.status_notice || ''), /próximos 7 dias/);
});

test('paragem STCP continua a devolver partidas com o id da app', async () => {
  const r = await DepartureEngine.nextDepartures('stcp:TEST1', '2026-12-29T08:30:00+00:00', 10);
  assert.ok(r.departures.length > 0, r.status_notice);
  assert.equal(r.departures[0].route_short_name, '200');
  assert.equal(r.departures[0].stop_id, 'stcp:TEST1');
});
