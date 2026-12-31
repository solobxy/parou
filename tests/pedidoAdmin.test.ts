import test from 'node:test';
import assert from 'node:assert/strict';
import { pedirAdmin, SERVIDOR_LENTO } from '../src/services/pedidoAdmin';

const original = globalThis.fetch;
const com = (respostas: Array<number | 'cai' | 'pendurado'>) => {
  let n = 0;
  (globalThis as any).fetch = (_u: string, o: RequestInit) => {
    const r = respostas[Math.min(n++, respostas.length - 1)];
    if (r === 'cai') return Promise.reject(new TypeError('Failed to fetch'));
    if (r === 'pendurado') return new Promise((_ok, mal) => o.signal!.addEventListener('abort', () => mal(o.signal!.reason)));
    return Promise.resolve(new Response('{}', { status: r }));
  };
  return () => n;
};
const rapido = { prazoMs: 30, esperaMs: 1, tentativas: 4 };
const acordado = setInterval(() => {}, 20); // os prazos do Node não seguram o processo sozinhos
test.after(() => { globalThis.fetch = original; clearInterval(acordado); });

test('um pedido sem resposta não fica preso: passa o prazo e tenta outra vez', async () => {
  const quantos = com(['pendurado', 503, 'cai', 200]); const avisos: number[] = [];
  const r = await pedirAdmin('/x', { ...rapido, aoRepetir: (k) => avisos.push(k) });
  assert.equal(r.status, 200); assert.equal(quantos(), 4); assert.deepEqual(avisos, [2, 3, 4]);
});
test('sem acesso (403) não se repete', async () => {
  const quantos = com([403]);
  assert.equal((await pedirAdmin('/x', rapido)).status, 403); assert.equal(quantos(), 1);
});
test('se nunca responde, diz o que se passa em vez de carregar para sempre', async () => {
  const quantos = com(['pendurado']);
  await assert.rejects(pedirAdmin('/x', rapido), new RegExp(SERVIDOR_LENTO.slice(0, 20))); assert.equal(quantos(), 4);
});
