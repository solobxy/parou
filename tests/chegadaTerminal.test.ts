import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-chegada-'));
process.env.PAROU_DATA_DIR = dir;

test('a penúltima paragem do mesmo sítio não é partida; origem, meio e último salto distinto ficam', async () => {
  const { getDatabase, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase');
  const { eChegadaAoPosteSeguinteDoMesmoSitio, mesmoSitio } = await import('../src/server/chegadaTerminal');
  const db = getDatabase();
  const stop = db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon) VALUES (?,?,?,?,?)');
  // Rossio: dois postes a ~90 m, como carris:902 e carris:909
  stop.run('carris:902', 'carris', 'Rossio', 38.7138485, -9.1398054);
  stop.run('carris:909', 'carris', 'Rossio', 38.7135607, -9.1388328);
  stop.run('carris:1004', 'carris', 'Restauradores', 38.7156337, -9.1419128);
  stop.run('carris:5508', 'carris', 'Pç. Comércio', 38.7078, -9.1365);
  stop.run('carris:3807', 'carris', 'Cais Sodré', 38.7060, -9.1450);
  // Aliados
  stop.run('stcp:1AL5', 'stcp', 'AV. ALIADOS', 41.14959, -8.61127);
  stop.run('stcp:1AL3', 'stcp', 'ALIADOS', 41.14979, -8.61012);
  stop.run('stcp:TRD5', 'stcp', 'TRINDADE', 41.15221, -8.61005);
  // Último salto distinto e longo
  stop.run('stcp:DTR', 'stcp', 'DIU/TEATRO', 41.153352, -8.676527);
  stop.run('stcp:FOZ', 'stcp', 'FOZ', 41.1500, -8.6760);
  stop.run('longe:A', 'x', 'CONTINENTE', 41.16, -8.63);
  stop.run('longe:B', 'x', 'ROT. A.E.P.', 41.17, -8.63);

  const trip = db.prepare('INSERT INTO trips (trip_id, feed_id, route_id, service_id, trip_headsign) VALUES (?,?,?,?,?)');
  const st = db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES (?,?,?,?,?,?,0)');

  trip.run('t709', 'carris', 'carris:148', 'u', 'Rossio');
  st.run('carris', 't709', 'carris:1004', 100, 100, 10);
  st.run('carris', 't709', 'carris:902', 160, 160, 11);
  st.run('carris', 't709', 'carris:909', 200, 200, 12);

  trip.run('t709o', 'carris', 'carris:148', 'u', 'Campo Ourique');
  st.run('carris', 't709o', 'carris:909', 300, 300, 1);
  st.run('carris', 't709o', 'carris:902', 360, 360, 2);
  st.run('carris', 't709o', 'carris:1004', 420, 420, 3);

  trip.run('t207', 'carris', 'carris:64', 'u', 'Cais Sodré');
  st.run('carris', 't207', 'carris:1004', 100, 100, 39);
  st.run('carris', 't207', 'carris:902', 160, 160, 40);
  st.run('carris', 't207', 'carris:5508', 220, 220, 41);
  st.run('carris', 't207', 'carris:3807', 280, 280, 42);

  trip.run('t202', 'stcp', 'stcp:202', 'u', 'Aliados');
  st.run('stcp', 't202', 'stcp:TRD5', 100, 100, 29);
  st.run('stcp', 't202', 'stcp:1AL5', 160, 160, 30);
  st.run('stcp', 't202', 'stcp:1AL3', 200, 200, 31);

  trip.run('t202o', 'stcp', 'stcp:202', 'u', 'Passeio Alegre');
  st.run('stcp', 't202o', 'stcp:1AL3', 300, 300, 1);
  st.run('stcp', 't202o', 'stcp:TRD5', 360, 360, 2);

  trip.run('tcirc', 'x', 'circ', 'u', 'Rossio');
  st.run('x', 'tcirc', 'carris:902', 100, 100, 1);
  st.run('x', 'tcirc', 'carris:1004', 160, 160, 2);
  st.run('x', 'tcirc', 'carris:5508', 220, 220, 3);
  st.run('x', 'tcirc', 'carris:902', 400, 400, 4);
  st.run('x', 'tcirc', 'carris:1004', 460, 460, 5);

  trip.run('tfoz', 'stcp', 'stcp:204', 'u', 'Foz');
  st.run('stcp', 'tfoz', 'stcp:DTR', 100, 100, 20);
  st.run('stcp', 'tfoz', 'stcp:FOZ', 160, 160, 21);

  trip.run('tlonge', 'x', '601', 'u', 'Rot. AEP');
  st.run('x', 'tlonge', 'longe:A', 100, 100, 8);
  st.run('x', 'tlonge', 'longe:B', 200, 200, 9);

  assert.equal(mesmoSitio('AV. ALIADOS', 'ALIADOS'), true);
  assert.equal(mesmoSitio('Rossio', 'Rossio'), true);
  assert.equal(mesmoSitio('DIU/TEATRO', 'FOZ'), false);

  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('t709', 'carris:902', 11), true, '709 a chegar ao Rossio');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('t709', 'carris:1004', 10), false, 'paragem a meio');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('t709o', 'carris:909', 1), false, 'origem da 709');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('t709o', 'carris:902', 2), false, '902 na volta ainda tem percurso');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('t207', 'carris:902', 40), false, '207 segue para Cais Sodré');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('t202', 'stcp:1AL5', 30), true, '202 a chegar aos Aliados');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('t202o', 'stcp:1AL3', 1), false, 'partida da 202 nos Aliados');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('tcirc', 'carris:902', 1), false, 'circular na origem');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('tcirc', 'carris:902', 4), false, 'na circular a paragem seguinte já tem outro nome');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('tfoz', 'stcp:DTR', 20), false, 'último salto para outro sítio');
  assert.equal(eChegadaAoPosteSeguinteDoMesmoSitio('tlonge', 'longe:A', 8), false, 'último salto longo');

  _fecharDbParaTeste();
});
