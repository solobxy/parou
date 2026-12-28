import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonaDoPonto } from '../src/server/dadosProntos.ts';
import { DateTime } from 'luxon';

test('quando sem fuso nos Açores é hora local dos Açores; Madeira fica em Lisboa', () => {
  assert.equal(zonaDoPonto(37.7412, -25.6756), 'Atlantic/Azores');
  assert.equal(zonaDoPonto(38.6552, -27.2179), 'Atlantic/Azores');
  assert.equal(zonaDoPonto(32.6669, -16.9241), 'Europe/Lisbon');
  assert.equal(zonaDoPonto(38.7223, -9.1393), 'Europe/Lisbon');
  const acores = DateTime.fromISO('2026-12-29T08:30', { zone: zonaDoPonto(37.7412, -25.6756) });
  const lisboa = DateTime.fromISO('2026-12-29T08:30', { zone: 'Europe/Lisbon' });
  assert.equal(acores.hour, 8);
  assert.equal(lisboa.setZone('Atlantic/Azores').hour, 7);
  assert.ok(acores.toMillis() > lisboa.toMillis());
});
