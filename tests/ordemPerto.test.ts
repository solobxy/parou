import test from 'node:test';
import assert from 'node:assert/strict';
import { ordenarPerto } from '../src/utils/ordemPerto';

const ordem = (l: Array<[string, number, number]>) => ordenarPerto(l, (x) => x[1], (x) => x[2]).map((x) => x[0]);

test('em cima do metro, o metro vem primeiro mesmo que um autocarro ao lado passe antes', () => {
  assert.deepEqual(ordem([['metro', 16, 11], ['autocarro', 121, 2], ['700', 307, 1]]), ['metro', 'autocarro', '700']);
});
test('à mesma distância a pé, vem primeiro o que passa mais cedo', () => {
  assert.deepEqual(ordem([['a', 120, 35], ['b', 160, 3]]), ['b', 'a']);
});
test('uma paragem sem partidas fica no fim, mesmo que seja a mais perto', () => {
  assert.deepEqual(ordem([['vazia', 5, Infinity], ['b', 400, 9]]), ['b', 'vazia']);
});
test('o primeiro autocarro de amanhã não passa à frente do que ainda passa hoje', () => {
  assert.deepEqual(ordem([['metro', 8, 3], ['8033 amanhã', 136, 553], ['700', 307, 26]]), ['metro', '700', '8033 amanhã']);
});
