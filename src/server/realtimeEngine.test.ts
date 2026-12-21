import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeEngine } from './realtimeEngine.ts';

const CM = 'https://api.carrismetropolitana.pt/v2/vehicles';

function json(data: unknown, ok = true): Response {
  return {
    ok,
    json: async () => data,
  } as Response;
}

describe('RealtimeEngine.getLiveVehicles', () => {
  const originalFetch = globalThis.fetch;
  let cmCalls = 0;
  let cmImpl: () => Promise<Response>;

  beforeEach(() => {
    RealtimeEngine.clearCaches();
    cmCalls = 0;
    cmImpl = async () => json([]);
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith(CM)) {
        cmCalls += 1;
        return cmImpl();
      }
      return json([], false);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    RealtimeEngine.clearCaches();
    mock.restoreAll();
  });

  it('junta pedidos concorrentes num único fetch (coalescing)', async () => {
    let libertar: () => void = () => {};
    const espera = new Promise<void>((r) => { libertar = r; });
    cmImpl = async () => {
      await espera;
      return json([{ id: 'v1', lat: 38.72, lon: -9.14, line_id: '2701', timestamp: Date.now() / 1000 }]);
    };

    const a = RealtimeEngine.getLiveVehicles();
    const b = RealtimeEngine.getLiveVehicles();
    const c = RealtimeEngine.getLiveVehicles();
    libertar();
    const [ra, rb, rc] = await Promise.all([a, b, c]);
    assert.equal(cmCalls, 1);
    assert.equal(ra, rb);
    assert.equal(rb, rc);
    assert.ok(ra.some((v) => v.id === 'v1'));
  });

  it('guarda resultados vazios (noite) durante o TTL de 6 s', async () => {
    cmImpl = async () => json([]);
    const primeiro = await RealtimeEngine.getLiveVehicles();
    assert.equal(primeiro.length, 0);
    const chamadas = cmCalls;
    const segundo = await RealtimeEngine.getLiveVehicles();
    assert.equal(segundo.length, 0);
    assert.equal(cmCalls, chamadas);
  });

  it('não prende o mapa se a Carris Metropolitana nunca responder', async () => {
    cmImpl = () => new Promise(() => { /* pendurado de propósito */ });
    const inicio = Date.now();
    const lista = await RealtimeEngine.getLiveVehicles();
    assert.ok(Array.isArray(lista));
    assert.ok(Date.now() - inicio < 9_000, 'getLiveVehicles tem de devolver mesmo com um operador pendurado');
  });

  it('um pedido pendurado antigo não impede o pedido seguinte', async () => {
    cmImpl = () => new Promise(() => { /* pendurado de propósito */ });
    const primeiro = RealtimeEngine.getLiveVehicles();
    await new Promise((r) => setTimeout(r, 50));
    cmImpl = async () => json([{ id: 'v2', lat: 38.72, lon: -9.14, line_id: '2701', timestamp: Date.now() / 1000 }]);
    // O primeiro ainda está dentro do prazo: o segundo partilha-o e ambos acabam pelo prazo, sem ficar presos.
    const segundo = RealtimeEngine.getLiveVehicles();
    const [a, b] = await Promise.all([primeiro, segundo]);
    assert.ok(Array.isArray(a) && Array.isArray(b));
  });

  it('usa IDs determinísticos quando o operador não envia id', async () => {
    cmImpl = async () => json([{
      lat: 38.72,
      lon: -9.14,
      line_id: '2701',
      trip_id: 'T1',
      route_id: 'R1',
      timestamp: Date.now() / 1000,
    }]);
    const lista = await RealtimeEngine.getLiveVehicles();
    const cm = lista.find((v) => v.operator === 'Carris Metropolitana');
    assert.ok(cm);
    assert.equal(cm!.id, 'cm:2701:T1');
    RealtimeEngine.clearCaches();
    const outra = await RealtimeEngine.getLiveVehicles();
    const cm2 = outra.find((v) => v.operator === 'Carris Metropolitana');
    assert.equal(cm2!.id, 'cm:2701:T1');
  });
});
