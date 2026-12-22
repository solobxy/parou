import test from 'node:test';
import assert from 'node:assert/strict';
import { semVersaoCM } from '../src/server/codigosCM';
import { passagensHojeCM } from '../src/server/seo/carrisMetropolitana';

test('o número da linha da Carris Metropolitana vem sem a versão do horário', () => {
  assert.equal(semVersaoCM('[BNA17]2039'), '2039');
  assert.equal(semVersaoCM('[FNANW][A2L1N]4001_0'), '4001_0');
  assert.equal(semVersaoCM('2039'), '2039');
  assert.equal(semVersaoCM(null), '');
});

test('as passagens de uma paragem (resposta real de 22/12/2026) saem com o número limpo', async () => {
  const antes = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify([
    { headsign: 'Bucelas', line_id: '[BNA17]2039', pattern_id: '[BNA17]2039_0_2', route_id: '[BNA17]2039_0', scheduled_arrival: '17:37:00', estimated_arrival: null },
  ]), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  try {
    assert.deepEqual((await passagensHojeCM('070035')).map((p) => p.linha), ['2039']);
  } finally { globalThis.fetch = antes; }
});
