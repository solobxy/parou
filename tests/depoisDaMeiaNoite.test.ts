import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partidasEmVoltaDaMeiaNoite, segundosDeHoje } from '../src/server/horaDeServico';

const H = 3600;
const agoraMs = Date.parse('2026-12-30T00:20:00Z'), agora = 20 * 60;
const unix = (iso: string) => Date.parse(iso) / 1000;

test('Carris Metropolitana às 00:20: o «24:41» é daqui a 21 min e o 05:20 de ontem já passou', () => {
  assert.equal(segundosDeHoje(24 * H + 41 * 60, unix('2026-12-30T00:41:00Z'), agora, agoraMs), 41 * 60);
  assert.ok(segundosDeHoje(5 * H + 20 * 60, unix('2026-12-29T05:20:00Z'), agora, agoraMs) < 0);
  // antes da meia-noite nada muda
  assert.equal(segundosDeHoje(24 * H + 10 * 60, unix('2026-12-30T00:10:00Z'), 23 * H, Date.parse('2026-12-29T23:00:00Z')), 24 * H + 10 * 60);
  // sem instante na resposta
  assert.equal(segundosDeHoje(24 * H + 41 * 60, null, agora), 41 * 60);
  assert.equal(segundosDeHoje(24 * H + 41 * 60, undefined, 23 * H), 24 * H + 41 * 60);
  assert.equal(segundosDeHoje(8 * H, null, agora), 8 * H);
});

test('UNIR: depois da meia-noite entram os últimos da véspera; à noite, os primeiros de amanhã', () => {
  const dia = (n: number) => [6 * H, 12 * H, 24 * H + 40 * 60].map((segundos) => ({ x: `${n}`, segundos }));
  assert.deepEqual(partidasEmVoltaDaMeiaNoite(dia, agora, 3).map((d) => [d.x, d.segundos / 60]), [['-1', 40], ['0', 360], ['0', 720], ['0', 1480]]);
  assert.deepEqual(partidasEmVoltaDaMeiaNoite(dia, 11 * H, 1).map((d) => d.x), ['0', '0']);
  assert.deepEqual(partidasEmVoltaDaMeiaNoite(dia, 23 * H, 1).map((d) => [d.x, d.segundos / H]).slice(0, 2), [['0', 24 + 40 / 60], ['1', 30]]);
});
