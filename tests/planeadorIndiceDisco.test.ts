import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardarIndice, lerIndice, chaveDoIndice } from '../src/server/planeadorIndiceDisco';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'indice-'));
const f = path.join(pasta, 'x.indice');
const padrao = (i: number) => ({ feed: 'a', feedSaida: 'a', route: `r${i}`, routeIdx: i, modo: i % 4, stops: Int32Array.of(i, i + 1), nT: 1, dep: Int32Array.of(60, 120), arr: Int32Array.of(60, 110), seq: Int32Array.of(1, 2), pick: Uint8Array.of(0, 1), tripId: [`v${i}`], service: ['s'], headsign: ['Ção'] });
const ix: any = { db: { antiga: true }, construidoEm: 5, stopId: ['p1', 'p2'], stopIdx: new Map([['p1', 0], ['p2', 1]]), lat: Float64Array.of(41.1, NaN), lon: Float64Array.of(-8.6, NaN), padroes: Array.from({ length: 950 }, (_, i) => padrao(i)), psStart: Int32Array.of(0, 1), psPat: Int32Array.of(0), psPos: Int32Array.of(0), grelha: new Map([[7, [0, 1]]]), grelhaS: new Map([[7, [0]]]), viz: new Map([[0, 'usado']]), vizS: new Map(), nRotas: 950, estacao: Uint8Array.of(1, 0), unirComHorarios: true };

test('o índice guardado volta igual, com a base nova e sem os vizinhos em memória', async () => {
  await guardarIndice(f, 'chave', ix);
  const db = {};
  const lido: any = await lerIndice(f, 'chave', db);
  assert.equal(lido.db, db);
  assert.equal(lido.viz.size, 0);
  assert.deepEqual({ ...lido, db: 0, viz: 0 }, { ...ix, db: 0, viz: 0 });
});

test('com outra chave (base ou código novos), sem ficheiro ou com ele cortado, não se usa', async () => {
  await guardarIndice(f, 'chave', ix);
  assert.equal(await lerIndice(f, 'outra', {}), null);
  assert.equal(await lerIndice(path.join(pasta, 'nada'), 'chave', {}), null);
  fs.truncateSync(f, Math.floor(fs.statSync(f).size / 2));
  await assert.rejects(lerIndice(f, 'chave', {}));
});

test('bases de teste (sem data de construção) não se guardam', () => {
  assert.equal(chaveDoIndice({ prepare: () => ({ get: () => ({}) }) }, null), null);
});
