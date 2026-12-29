import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fonteSemPrender, RealtimeEngine } from '../src/server/realtimeEngine';
import { EsperaFonte } from '../src/server/esperaFonte';
import { veiculosSmtuc, limparCacheSmtuc } from '../src/server/smtucTempoReal';

const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('uma fonte lenta não prende o mapa: acaba em fundo e serve no pedido seguinte', async () => {
  let pedidos = 0;
  const lenta = () => { pedidos++; return dorme(300).then(() => ['autocarro']); };
  const t0 = Date.now();
  assert.deepEqual(await fonteSemPrender('t-lenta', lenta, [] as string[], 50), []);
  assert.ok(Date.now() - t0 < 200);
  // enquanto acaba não se faz outro pedido igual
  await fonteSemPrender('t-lenta', lenta, [] as string[], 20);
  assert.equal(pedidos, 1);
  await dorme(350);
  assert.deepEqual(await fonteSemPrender('t-lenta', () => dorme(300).then(() => ['novo']), [] as string[], 20), ['autocarro']);
});

test('uma fonte que falha não rebenta nada', async () => {
  assert.deepEqual(await fonteSemPrender('t-falha', () => Promise.reject(new Error('x')), [] as string[], 50), []);
});

test('com Coimbra pendurada (29/12/2026) os outros autocarros aparecem em menos de 4 s', { timeout: 20_000 }, async () => {
  const antes = globalThis.fetch;
  globalThis.fetch = (async (u: any, o: any) => {
    const url = String(u?.url || u);
    if (url.includes('agit.pt') || url.includes('elevensystems')) return new Promise((_ok, mal) => { o?.signal?.addEventListener('abort', () => mal(new Error('timeout'))); });
    if (url.includes('api.carrismetropolitana.pt/v2/vehicles')) return new Response(JSON.stringify([{ id: 'a', line_id: '1', lat: 38.7, lon: -9.1, timestamp: Math.floor(Date.now() / 1000) }]), { status: 200 });
    return new Response('[]', { status: 200 });
  }) as typeof fetch;
  try {
    RealtimeEngine.clearCaches();
    const t0 = Date.now();
    const v = await RealtimeEngine.getLiveVehicles();
    assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
    assert.equal(v.length, 1);
  } finally { globalThis.fetch = antes; RealtimeEngine.clearCaches(); }
});

test('uma fonte em baixo descansa cada vez mais; uma recusa (403) só se volta a ver uma hora depois', () => {
  const e = new EsperaFonte();
  assert.equal(e.falhou(new Error('timeout'), 0), true);
  assert.equal(e.descansa(19_000), true); assert.equal(e.descansa(21_000), false);
  assert.equal(e.falhou(new Error('timeout'), 21_000), false); // só um aviso por hora
  assert.equal(e.descansa(21_000 + 39_000), true);
  for (let i = 0; i < 20; i++) e.falhou(new Error('timeout'), 100_000);
  assert.equal(e.descansa(100_000 + 299_000), true); assert.equal(e.descansa(100_000 + 301_000), false);
  e.correu(); assert.equal(e.descansa(100_001), false);
  e.falhou(new Error('HTTP 403: <!DOCTYPE'), 0); assert.equal(e.descansa(59 * 60_000), true);
});

test('com a AGIT em baixo não se repete o pedido a cada atualização do mapa', async () => {
  const antes = globalThis.fetch; let n = 0;
  globalThis.fetch = (async () => { n++; throw new Error('sem rede'); }) as typeof fetch;
  try { limparCacheSmtuc(); await veiculosSmtuc(); const primeira = n; await veiculosSmtuc(); await veiculosSmtuc(); assert.equal(n, primeira); }
  finally { globalThis.fetch = antes; limparCacheSmtuc(); }
});
