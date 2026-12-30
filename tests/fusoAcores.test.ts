import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonaDoPonto } from '../src/server/dadosProntos.ts';
import { DateTime } from 'luxon';
import { readFileSync } from 'node:fs';
import { OPERADORES_ACORES } from '../src/utils/fuso';
import { parseDepartureTime } from '../src/utils/transitFormatter';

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

test('operadores dos Açores: a lista do fuso tem todos os da região', () => {
  const fonte = readFileSync(new URL('../src/server/seo/indice.ts', import.meta.url), 'utf8');
  const regiao = [...fonte.matchAll(/([a-z0-9_]+): 'Açores'/g)].map((m) => m[1]).filter((x) => x !== 'A');
  assert.ok(regiao.length >= 7, regiao.join());
  for (const id of regiao) assert.ok(OPERADORES_ACORES.has(id), `${id} fora de OPERADORES_ACORES`);
});

test('Perto: nos Açores os minutos contam-se com o relógio dos Açores', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-30T06:19:00Z') }); // 05:19 nos Açores
  assert.equal(parseDepartureTime({ operatorId: 'carris', scheduledTime: '07:05' }).bigText, '46 min');
  const flores = parseDepartureTime({ operatorId: 'flores_utc', scheduledTime: '07:05' });
  assert.equal(flores.minutesDiff, 106);
  assert.equal(flores.bigText, '07:05');
  // daqui a 5 minutos nos Açores: em Lisboa essa hora já passou e dizia «amanhã»
  assert.equal(parseDepartureTime({ route_id: 'azoresbus:azb_303', scheduled_time: '05:24' }).bigText, '5 min');
  assert.equal(parseDepartureTime({ stopId: 'mobiazores:evt_1', countdown_minutes: 12, time: '05:31' }).exactTime, '05:31');
  // à meia-noite: 00:30 em Lisboa ainda é o dia anterior nos Açores
  t.mock.timers.setTime(Date.parse('2026-12-31T00:30:00Z'));
  assert.equal(parseDepartureTime({ operatorId: 'mobiazores', scheduledTime: '23:50' }).bigText, '20 min');
});
