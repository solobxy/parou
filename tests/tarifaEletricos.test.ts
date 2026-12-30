import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aceitaAndanteOcasional } from '../src/server/tarifaAndante';

test('os elétricos do Porto não aceitam o bilhete Andante ocasional: não se mostra esse preço', () => {
  for (const l of ['1', '18', '22']) assert.equal(aceitaAndanteOcasional('stcp', l), false);
  for (const l of ['205', '1M', '12M', '200', '801']) assert.equal(aceitaAndanteOcasional('stcp', l), true);
  assert.equal(aceitaAndanteOcasional('metro_porto', 'D'), true);
  assert.equal(aceitaAndanteOcasional('unirh', '8003'), true);
  assert.equal(aceitaAndanteOcasional('cp', 'AP'), false);
  assert.equal(aceitaAndanteOcasional('cp', 'U'), true);
  assert.equal(aceitaAndanteOcasional('carris', '28E'), false);
});
