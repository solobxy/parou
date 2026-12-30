import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDepartureTime } from '../src/utils/transitFormatter';
import { agruparPartidas } from '../src/utils/agruparPartidas';

/** Hora de Lisboa daqui a `min` minutos */
const hora = (min: number) => new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.now() + min * 60000));
const partida = (min: number, resto = {}) => ({ scheduledTime: hora(min), etaMinutes: min, departureMinutes: min, displayText: `segunda-feira ${hora(min)} · Programado`, operatorId: 'vaievem_seia', ...resto });

test('uma partida daqui a 5 dias, à mesma hora de hoje mais 12 minutos, não aparece como «12 min»', () => {
  const p = parseDepartureTime(partida(5 * 1440 + 12));
  assert.ok(Math.abs(p.minutesDiff - (5 * 1440 + 12)) <= 1, String(p.minutesDiff));
  assert.equal(p.bigText, hora(5 * 1440 + 12));
  assert.ok(!/^\d+ min$/.test(p.bigText));
});

test('uma partida de amanhã mais tarde do que agora não aparece como sendo de hoje', () => {
  const p = parseDepartureTime(partida(1440 + 30, { displayText: `amanhã ${hora(1440 + 30)} · Programado` }));
  assert.ok(Math.abs(p.minutesDiff - (1440 + 30)) <= 1, String(p.minutesDiff));
  assert.equal(p.subText, 'amanhã');
});

test('as de hoje continuam a contar com o relógio, mesmo com os minutos do servidor já velhos', () => {
  assert.ok(Math.abs(parseDepartureTime({ ...partida(12), etaMinutes: 19, departureMinutes: 19 }).minutesDiff - 12) <= 1);
  assert.ok(Math.abs(parseDepartureTime(partida(12)).minutesDiff - 12) <= 1);
});

test('«depois às…» só junta partidas seguidas, não as de outro dia', () => {
  const grupos = agruparPartidas([partida(10), partida(40), partida(4 * 1440 + 70)], () => 'x');
  assert.deepEqual(grupos[0].seguintes, [hora(40)]);
});
