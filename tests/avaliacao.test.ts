import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { juntarDia, devePedir, depoisDePedir, type EstadoAvaliacao } from '../src/utils/pedidoAvaliacao';

const novo: EstadoAvaliacao = { dias: [], fechos: 0 };
const usar = (e: EstadoAvaliacao, ...dias: string[]) => dias.reduce(juntarDia, e);

test('só pede ao terceiro dia diferente; abrir muitas vezes no mesmo dia conta uma vez', () => {
  let e = usar(novo, '2026-12-01', '2026-12-01', '2026-12-01');
  assert.equal(devePedir(e, '2026-12-01'), false);
  e = usar(e, '2026-12-05');
  assert.equal(devePedir(e, '2026-12-05'), false);
  e = usar(e, '2026-12-20');
  assert.equal(devePedir(e, '2026-12-20'), true);
});
test('depois de responder: 30 dias e mais 3 dias de uso', () => {
  let e = depoisDePedir(usar(novo, '2026-12-01', '2026-12-02', '2026-12-03'), '2026-12-03', true);
  assert.equal(devePedir(juntarDia(e, '2026-12-03'), '2026-12-03'), false);
  e = usar(e, '2026-12-04', '2026-12-05', '2026-12-06');
  assert.equal(devePedir(e, '2026-12-31'), false);
  assert.equal(devePedir(e, '2027-01-02'), true);
});
test('fechar: 60 dias; fechar duas vezes seguidas: nunca mais', () => {
  let e = usar(depoisDePedir(usar(novo, '2026-12-01', '2026-12-02', '2026-12-03'), '2026-12-03', false), '2026-12-04', '2026-12-05', '2026-12-06');
  assert.equal(devePedir(e, '2027-01-20'), false);
  assert.equal(devePedir(e, '2027-02-01'), true);
  e = usar(depoisDePedir(e, '2027-02-01', false), '2027-02-02', '2027-02-03', '2027-02-04');
  assert.equal(devePedir(e, '2028-02-01'), false);
});
test('servidor: uma resposta por pessoa, o texto não se perde e corta-se nos 800 caracteres', async () => {
  process.env.PAROU_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-aval-'));
  const { guardarAvaliacao, resumoAvaliacoes } = await import('../src/server/avaliacoes');
  const t0 = Date.parse('2026-12-22T12:00:00Z');
  guardarAvaliacao({ pessoa: 'a', estrelas: 2 }, t0);
  guardarAvaliacao({ pessoa: 'a', estrelas: 4, texto: 'x'.repeat(2000), lingua: 'es', origem: 'inventada' }, t0 + 1000);
  guardarAvaliacao({ pessoa: 'a', estrelas: 5 }, t0 + 2000);
  guardarAvaliacao({ pessoa: 'b', estrelas: 1, texto: '<script>alert(1)</script>' }, t0);
  const r = resumoAvaliacoes(t0 + 5000);
  assert.equal(r.total, 2);
  assert.equal(r.media, 3);
  assert.equal(r.comTexto, 2);
  assert.equal((r.opinioes[0] as any).texto.length <= 800, true);
  guardarAvaliacao({ pessoa: 'a', estrelas: 3 }, t0 + 25 * 24 * 3600_000);
  assert.equal(resumoAvaliacoes(t0 + 26 * 24 * 3600_000).total, 3);
});
