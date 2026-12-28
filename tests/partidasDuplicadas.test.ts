import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-dup-'));
process.env.PAROU_DATA_DIR = dir;

const { getDatabase, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase.ts');
const { DepartureEngine } = await import('../src/server/departureEngine.ts');
const { eAliasAntigoVazio } = await import('../src/server/coverageService.ts');

test('duas viagens iguais da mesma linha, destino e hora aparecem uma só vez', async () => {
  const db = getDatabase();
  db.prepare("UPDATE feeds SET status = 'OK', operator_name = 'TSM (Santa Maria)' WHERE id = 'tsm_santa_maria'").run();
  db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon) VALUES (?,?,?,?,?)')
    .run('tsm_santa_maria:tsm_29', 'tsm_santa_maria', 'Farmácia', 36.953056, -25.143057);
  db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon) VALUES (?,?,?,?,?)')
    .run('tsm_santa_maria:tsm_28', 'tsm_santa_maria', 'Alem', 36.95, -25.14);
  db.prepare('INSERT INTO routes (route_id, feed_id, route_short_name, route_long_name, route_type) VALUES (?,?,?,?,3)')
    .run('tsm_santa_maria:tsm_1', 'tsm_santa_maria', '1', 'Malbusca - Vila do Porto');
  const trip = db.prepare('INSERT INTO trips (trip_id, feed_id, route_id, service_id, trip_headsign) VALUES (?,?,?,?,?)');
  trip.run('tsm_santa_maria:tsm_1_9', 'tsm_santa_maria', 'tsm_santa_maria:tsm_1', 'tsm_s1', 'Alem');
  trip.run('tsm_santa_maria:tsm_1_12', 'tsm_santa_maria', 'tsm_santa_maria:tsm_1', 'tsm_s2', 'Alem');
  const exc = db.prepare('INSERT INTO calendar_dates (feed_id, service_id, date, exception_type) VALUES (?,?,?,?)');
  exc.run('tsm_santa_maria', 'tsm_s1', '20261229', 1);
  exc.run('tsm_santa_maria', 'tsm_s2', '20261229', 1);
  const st = db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES (?,?,?,?,?,?,0)');
  for (const tid of ['tsm_santa_maria:tsm_1_9', 'tsm_santa_maria:tsm_1_12']) {
    st.run('tsm_santa_maria', tid, 'tsm_santa_maria:tsm_29', 45600, 45600, 1);
    st.run('tsm_santa_maria', tid, 'tsm_santa_maria:tsm_28', 45660, 45660, 2);
  }
  const r = await DepartureEngine.nextDepartures('tsm_santa_maria:tsm_29', '2026-12-29T08:30:00Z', 15, { umaPorLinha: true });
  const iguais = r.departures.filter((d) => d.route_short_name === '1' && d.headsign === 'Alem' && d.scheduled_time === '12:40' && (d.day_label === 'hoje' || !d.day_label));
  assert.equal(iguais.length, 1, JSON.stringify(r.departures.map((d) => `${d.trip_id} ${d.scheduled_time} ${d.headsign}`)));
  _fecharDbParaTeste();
});

test('aliases antigos sem dados não entram na lista pública', () => {
  assert.equal(eAliasAntigoVazio({ id: 'giro_albufeira', lines_count: 0, stops_count: 0, trips_count: 0 }), true);
  assert.equal(eAliasAntigoVazio({ id: 'giro', lines_count: 11, stops_count: 230, trips_count: 541 }), false);
  assert.equal(eAliasAntigoVazio({ id: 'smtuc_coimbra', stops_count: 0 }), true);
  assert.equal(eAliasAntigoVazio({ id: 'vamus', stops_count: 10 }), false);
});

after(() => {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* pasta temporária */ }
});
