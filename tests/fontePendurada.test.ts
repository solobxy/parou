import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PAROU_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-pend-'));

test('um jornal que nunca responde não pára os outros nem as leituras seguintes', { timeout: 40_000 }, async () => {
  const original = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async () => {
    n++;
    if (n === 1) return new Promise(() => { /* pendurado para sempre, sem ligar ao prazo */ });
    return new Response('<rss><channel></channel></rss>', { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  }) as any;
  try {
    const { noticiasDeGreves, estadoDasFontesDeGreves } = await import('../src/server/grevesNoticias');
    const t = Date.now();
    assert.ok(Array.isArray(await noticiasDeGreves()));
    assert.ok(Date.now() - t < 20_000, 'acaba dentro do prazo');
    assert.equal(estadoDasFontesDeGreves().erros.length, 1);
    assert.match(estadoDasFontesDeGreves().erros[0], /sem resposta em 12 s/);
  } finally { globalThis.fetch = original; }
});
