import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeEngine } from '../src/server/realtimeEngine';

const original = globalThis.fetch;
const demora = (ms: number, resposta: any) => new Promise<any>((ok) => setTimeout(() => ok({ ok: true, json: async () => resposta }), ms));
const partida = (feed: string) => ({ feed_id: feed, stop_id: `${feed}:1`, trip_id: 't', route_id: 'r', route_short_name: '1', headsign: 'X', scheduled_time: '10:00', dep_epoch_secs: Math.floor(Date.now() / 1000) + 600, state: 'PROGRAMADO' }) as any;
const paragem = (feed: string) => ({ id: `${feed}:1`, name: 'P', lat: 40, lon: -8, operators: [], modes: [], lines: [], member_stop_ids: [`${feed}:1`], feed_ids: [feed] }) as any;

test('o site do Metro de Lisboa lento não atrasa paragens de outras terras, e nas do Metro espera-se pouco', async () => {
  let pedidos = 0;
  globalThis.fetch = ((u: any) => { if (/metrolisboa/.test(String(u))) { pedidos++; return demora(4000, { resposta: { azul: 'Ok' } }); } return demora(0, {}); }) as any;
  try {
    let t = Date.now();
    await RealtimeEngine.mergeRealtimeData([partida('vaievem_seia')], paragem('vaievem_seia'), Math.floor(Date.now() / 1000));
    assert.equal(pedidos, 0);
    assert.ok(Date.now() - t < 500);
    t = Date.now();
    await RealtimeEngine.mergeRealtimeData([partida('metro_lisboa')], paragem('metro_lisboa'), Math.floor(Date.now() / 1000));
    assert.equal(pedidos, 1);
    assert.ok(Date.now() - t < 2500, String(Date.now() - t));
    await new Promise((r) => setTimeout(r, 3000));
    assert.equal((await RealtimeEngine.getMetroLisboaStatus()).azul, 'Ok'); // a leitura lenta acabou por trás e ficou guardada
  } finally { globalThis.fetch = original; }
});
