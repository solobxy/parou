import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-dia-'));
process.env.PAROU_DATA_DIR = dir;

test('um feriado sem serviço fica sem viagens; só fora das datas publicadas se usa outro dia', async () => {
  const { getDatabase, getActiveServiceIds, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase');
  const db = getDatabase();
  const cal = db.prepare('INSERT INTO calendar (feed_id, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  // Leiria a 25/12/2026: a rede não anda no Natal nem no Ano Novo (exceções do operador)
  cal.run('leiria', 'util', 1, 1, 1, 1, 1, 0, 0, '20261201', '20270131');
  const exc = db.prepare('INSERT INTO calendar_dates (feed_id, service_id, date, exception_type) VALUES (?,?,?,?)');
  exc.run('leiria', 'util', '20261225', 2);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('l1','leiria','r','util')").run();
  // Barcelos só com datas soltas
  for (const d of ['20261230', '20261231', '20270104']) exc.run('barcelos', 'u', d, 1);
  db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES ('b1','barcelos','r','u')").run();

  assert.deepEqual([...getActiveServiceIds('leiria', '20261225', 'friday')], [], 'Natal sem serviço');
  assert.deepEqual([...getActiveServiceIds('leiria', '20261224', 'thursday')], ['util']);
  assert.deepEqual([...getActiveServiceIds('barcelos', '20270101', 'friday')], [], '1 de janeiro sem serviço');
  assert.deepEqual([...getActiveServiceIds('leiria', '20270203', 'wednesday')], ['util'], 'calendário acabado: usa o último dia igual');
  assert.deepEqual([...getActiveServiceIds('barcelos', '20270106', 'wednesday')], ['u'], 'datas acabadas: usa o último dia útil');
  _fecharDbParaTeste();
});
