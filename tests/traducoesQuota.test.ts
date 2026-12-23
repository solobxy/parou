// Quando o serviço de traduções esgota a quota do dia, a fila pára (não gasta centenas de pedidos em erros) e nada se perde.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PAROU_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'quota-'));
const T = await import('../src/server/traducoesAvisos');

it('quota gasta: um só pedido, pausa de uma hora e depois continua', async () => {
  let n = 0, cheio = true;
  T.usarTradutor(async (x, l) => { n++; if (cheio) throw new T.QuotaGasta('teste'); return `[${l}] ${x}`; });
  await T.pedirTraducoes(['Aviso um', 'Aviso dois'], 0);
  assert.equal(n, 1);
  await T.pedirTraducoes(['Aviso três'], 0);
  assert.equal(n, 1, 'em pausa não pede');
  cheio = false;
  const agora = Date.now;
  Date.now = () => agora() + 61 * 60_000; // fica assim no teste seguinte: a pausa já passou
  await T.pedirTraducoes(['Aviso quatro'], 0);
  assert.equal(n, 1 + 4 * 7);
  for (const a of ['um', 'dois', 'três', 'quatro']) assert.equal(T.traducaoGuardada(`Aviso ${a}`, 'pl'), `[pl] Aviso ${a}`);
});
it('a fila de fundo deixa folga para quem está a ver', async () => {
  const feitos: string[] = [];
  T.usarTradutor(async (x, l) => { feitos.push(x); return `[${l}] ${x}`; });
  await T.pedirTraducoes(Array.from({ length: 30 }, (_, i) => `${i} ${'x'.repeat(400)}`), 0);
  assert.ok(feitos.length < 30 * 7, String(feitos.length));
  T.pedirTraducoesJa(['Isto está no ecrã'], 'en');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(T.traducaoGuardada('Isto está no ecrã', 'en'), '[en] Isto está no ecrã');
});
