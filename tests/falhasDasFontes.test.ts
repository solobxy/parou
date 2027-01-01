import test from 'node:test';
import assert from 'node:assert/strict';
import { atualizarFalhas } from '../src/server/centralAlertsEngine';

test('uma fonte que falhou e voltou deixa de estar em falha, mesmo sem nenhum aviso em memória', () => {
  const falhas = new Map<string, number>();
  atualizarFalhas(falhas, new Set(['Notícias — greves', 'CP']), ['Notícias — greves', 'CP'], 1000);
  assert.deepEqual([...falhas], [['Notícias — greves', 1000], ['CP', 1000]]);
  // a seguir só a CP falha; as notícias não têm avisos e por isso não vêm na lista das fontes
  atualizarFalhas(falhas, new Set(['CP']), ['CP'], 2000);
  assert.deepEqual([...falhas], [['CP', 1000]], 'a CP mantém a hora da primeira falha');
  atualizarFalhas(falhas, new Set(), [], 3000);
  assert.equal(falhas.size, 0);
});
