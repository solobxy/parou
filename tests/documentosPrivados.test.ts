import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'));
process.env.PAROU_INTELIGENCIA = pasta;
fs.mkdirSync(path.join(pasta, 'documentos'));
fs.writeFileSync(path.join(pasta, 'documentos', 'estudo.json'), JSON.stringify({ titulo: 'Estudo', blocos: [] }));
fs.writeFileSync(path.join(pasta, 'documentos', 'partido.json'), '{');
fs.writeFileSync(path.join(pasta, 'segredo.json'), JSON.stringify({ titulo: 'Fora da pasta', blocos: [] }));

test('documentos: lista só os que se leem bem', async () => {
  const { listarDocumentos } = await import('../src/server/documentosPrivados');
  assert.deepEqual(listarDocumentos(), [{ id: 'estudo', titulo: 'Estudo' }]);
});
test('documentos: o nome nunca sai da pasta', async () => {
  const { lerDocumento } = await import('../src/server/documentosPrivados');
  assert.ok(lerDocumento('estudo'));
  for (const mau of ['../segredo', '..%2fsegredo', 'estudo.json', '/etc/passwd', '', 'partido', 'nao-existe']) assert.equal(lerDocumento(mau), null, mau);
});
test('documentos: a lista procura sem acentos e ordena', async () => {
  const { filtrarOrdenar } = await import('../src/utils/listaDocumento');
  const i = [{ nome: 'Águeda', sub: 'Águeda', ordem: { n: 1, nome: 'Águeda' } }, { nome: 'Setúbal', sub: 'Setúbal', ordem: { n: 9, nome: 'Setúbal' } }, { nome: 'Algés', sub: 'Oeiras', ordem: { n: 5, nome: 'Algés' } }];
  assert.deepEqual(filtrarOrdenar(i, '', 'n').map((x) => x.nome), ['Setúbal', 'Algés', 'Águeda']);
  assert.deepEqual(filtrarOrdenar(i, '', 'nome').map((x) => x.nome), ['Águeda', 'Algés', 'Setúbal']);
  assert.deepEqual(filtrarOrdenar(i, 'oeiras', 'n').map((x) => x.nome), ['Algés']);
  assert.deepEqual(filtrarOrdenar(i, 'agueda', 'n').map((x) => x.nome), ['Águeda']);
});
