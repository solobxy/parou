import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eVoltaSemSentido } from '../src/server/planeador';

const perna = (de: string, para: string) => ({ mode: 'TRANSIT', instruction: '', durationMinutes: 10, fromStopName: de, toStopName: para }) as any;
const o = (walkingMinutes: number, totalDurationMinutes: number, ...legs: any[]) => ({ id: 't', walkingMinutes, totalDurationMinutes, legs });

test('comboio que vai e volta à mesma estação não é uma opção', () => {
  assert.equal(eVoltaSemSentido(o(41, 204, perna('Barcelos', 'Nine'), perna('Nine', 'Barcelos')), 23), true);
  assert.equal(eVoltaSemSentido(o(5, 60, perna('Barcelos', 'Nine'), perna('Nine', 'Barcelos')), Infinity), true);
});
test('andar mais a pé do que indo a pé e chegar mais tarde não serve', () => {
  assert.equal(eVoltaSemSentido(o(25, 40, perna('A', 'B')), 23), true);
});
test('as viagens normais ficam', () => {
  assert.equal(eVoltaSemSentido(o(12, 35, perna('D. João II', 'Carvalhos')), 90), false);
  assert.equal(eVoltaSemSentido(o(22, 22, perna('A', 'B')), 22), false);
  assert.equal(eVoltaSemSentido({ id: 'a-pe', walkingMinutes: 23, totalDurationMinutes: 23, legs: [{ mode: 'WALK', instruction: '', durationMinutes: 23 } as any] }, 23), false);
});
