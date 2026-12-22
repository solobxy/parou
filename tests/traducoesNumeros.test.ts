import test from 'node:test';
import assert from 'node:assert/strict';
import { comNumerosCertos } from '../src/server/traducoesAvisos';

test('um ano trocado pelo tradutor volta ao certo', () => {
  assert.equal(comNumerosCertos('Greve - Atualização - 21-12-2026', 'Streik – Update – 21.12.2023'), 'Streik – Update – 21.12.2026');
});
test('traduções certas ficam iguais, mesmo com horas noutro formato', () => {
  for (const [a, b] of [['Linhas 3008, 3012 e 98', 'Lines 3008, 3012 and 98'], ['Corte às 15h30', 'Closed at 3:30 pm'], ['1.250 viagens', '1,250 trips'.replace(',', '')]]) assert.equal(comNumerosCertos(a, b), b);
});
test('com vários números errados fica o original', () => {
  assert.equal(comNumerosCertos('Linhas 2125 e 2133', 'Lines 2215 and 2313'), 'Linhas 2125 e 2133');
});
