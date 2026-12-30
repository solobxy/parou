import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copiasASair, esperaAteProximaCopia } from '../src/server/comunidade/copias';

const agora = Date.parse('2026-12-30T22:55:00Z');
const H = 3600_000;

test('reiniciar a app não faz outra cópia se a última tiver menos de 6 horas', () => {
  const info = (h: number) => `quando=${new Date(agora - h * H).toISOString()}\ncomunidade=ok(1b)\n`;
  assert.equal(esperaAteProximaCopia(info(1), agora), 5 * H);
  assert.equal(esperaAteProximaCopia(info(5.99), agora), 2 * 60_000);
  assert.equal(esperaAteProximaCopia(info(9), agora), 2 * 60_000);
  assert.equal(esperaAteProximaCopia(null, agora), 2 * 60_000, 'servidor novo');
  assert.equal(esperaAteProximaCopia('estragado', agora), 2 * 60_000);
  assert.equal(esperaAteProximaCopia(info(-3), agora), 2 * 60_000, 'hora no futuro');
  assert.equal(esperaAteProximaCopia(info(1).replace('=ok(1b)', '=ERRO'), agora), 2 * 60_000, 'uma base falhou: tenta logo');
});

test('bases que só crescem: fica a última de cada um dos últimos 3 dias', () => {
  const f = ['27T23', '28T23', '29T00', '29T07', '29T22', ...Array.from({ length: 23 }, (_, i) => `30T${String(i).padStart(2, '0')}`)]
    .map((x) => `atrasos-2026-12-${x}.db`);
  const saem = copiasASair([...f, 'ultima', 'comunidade-2026-12-01T10.db', 'atrasos-2026-12-13T04.db.novo'], 'atrasos', 2, false, agora);
  assert.deepEqual(f.filter((x) => !saem.includes(x)), ['atrasos-2026-12-28T23.db', 'atrasos-2026-12-29T22.db', 'atrasos-2026-12-30T22.db']);
  assert.ok(saem.every((x) => x.startsWith('atrasos-') && x.endsWith('.db')), 'nunca toca nas outras');
});

test('contas e comunidade: 30 dias, com uma de cada 6 horas nos últimos 2', () => {
  const f = ['2026-11-29T23', '2026-11-30T23', '2026-12-10T18', '2026-12-28T23', '2026-12-29T00', '2026-12-29T01', '2026-12-29T07', '2026-12-29T22',
    '2026-12-30T05', '2026-12-30T06', '2026-12-30T11', '2026-12-30T21', '2026-12-30T22'].map((x) => `comunidade-${x}.db`);
  const saem = copiasASair(f, 'comunidade', 30, true, agora);
  assert.deepEqual(saem, ['2026-11-29T23', '2026-12-29T00', '2026-12-30T06', '2026-12-30T21'].map((x) => `comunidade-${x}.db`));
});

test('a cópia mais recente nunca sai, mesmo com a app parada há meses', () => {
  assert.deepEqual(copiasASair(['push-2026-01-02T05.db', 'push-2026-01-03T05.db'], 'push', 30, true, agora), ['push-2026-01-02T05.db']);
  assert.deepEqual(copiasASair([], 'push', 30, true, agora), []);
});
