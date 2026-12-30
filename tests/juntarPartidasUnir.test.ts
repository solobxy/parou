import { test } from 'node:test';
import assert from 'node:assert/strict';
import { juntarPartidasUnir } from '../src/services/unirAmp';

const s = (lineCode: string, scheduledTime: string, destination: string, stopId = 'unir:gon:276') => ({ lineCode, scheduledTime, destination, stopId, operatorId: 'unir' });
const a = (lineCode: string, scheduledTime: string, destination: string, unirParagem = 'gon:276') => ({ lineCode, scheduledTime, destination, unirParagem, operatorId: 'unir' });
const N = 'Circular | Campanhã (Estação) (pela Marginal)', A = 'Circular P/ Marginal';

test('o mesmo autocarro da UNIR aparece uma vez só (servidor e AMP com nomes diferentes)', () => {
  const r = juntarPartidasUnir([s('8028', '01:31', N), s('8028', '07:09', N)], [a('8028', '01:31', A), a('8028', '07:08', A), a('8028', '07:49', A)]);
  assert.deepEqual(r.map((d) => [d.scheduledTime, d.destination]), [['01:31', N], ['07:09', N], ['07:49', N]]);
});

test('sentidos, linhas e paragens diferentes não se misturam; a meia-noite não atrapalha', () => {
  assert.equal(juntarPartidasUnir([s('8028', '01:31', N)], [a('8028', '01:31', A, 'gon:80')]).length, 2);
  assert.equal(juntarPartidasUnir([s('8019', '10:00', 'Ida'), s('8019', '10:00', 'Volta')], [a('8019', '10:00', 'Volta'), a('8019', '10:00', 'Ida')]).length, 2);
  assert.equal(juntarPartidasUnir([s('8019', '10:00', 'Ida')], [a('8019', '10:10', 'Ida')]).length, 2);
  assert.equal(juntarPartidasUnir([s('8019', '23:59', 'Ida')], [a('8019', '00:00', 'Ida')]).length, 1);
  assert.equal(juntarPartidasUnir([], [a('8019', '10:10', 'Ida')]).length, 1);
  const outro = [{ lineCode: '801', scheduledTime: '10:00', destination: 'X', operatorId: 'stcp', stopId: 'stcp:A' }];
  assert.equal(juntarPartidasUnir(outro, []), outro);
});
