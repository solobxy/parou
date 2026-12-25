import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoDoMetro, lerEstadoMetro, MORADAS_ESTADO_METRO } from '../src/server/metroLisboaEstado';

const JSON_OK = '{"resposta":{"amarela":" Ok","azul":" Ok","verde":" Ok","vermelha":" Ok","tipo_msg_am":"0","tipo_msg_az":"0","tipo_msg_vd":"0","tipo_msg_vm":"0"},"codigo":"200"}';
const fila = (nome: string, texto: string, bem: boolean) => `<tr class="${bem ? 'semperturbacao' : 'perturbacao'}"><td><img alt="Linha ${nome}"></td><td><ul><li>${texto}</li></ul></td></tr>`;
const HTML = `<table>${fila('Amarela', 'Circula&ccedil;&atilde;o normal', true)}${fila('Azul', 'Circula&ccedil;&atilde;o interrompida entre Baixa-Chiado e Santa Apol&oacute;nia', false)}${fila('Verde', 'Circula&ccedil;&atilde;o normal', true)}${fila('Vermelha', 'Circula&ccedil;&atilde;o normal', true)}</table>`;
const r = (status: number, corpo: string) => ({ ok: status === 200, status, text: async () => corpo });

test('JSON de 25/12/2026: as 4 linhas normais', () => {
  assert.deepEqual(lerEstadoMetro(JSON_OK), ['Amarela', 'Azul', 'Verde', 'Vermelha'].map((nome) => ({ nome, perturbacao: null })));
});
test('JSON com perturbação, serviço encerrado à noite e fecho por greve', () => {
  const j = JSON_OK.replace('"azul":" Ok"', '"azul":" Existem perturba&ccedil;&otilde;es na circula&ccedil;&atilde;o."').replace('"verde":" Ok"', '"verde":"Serviço encerrado"').replace('"vermelha":" Ok"', '"vermelha":"Serviço encerrado por motivo de greve"');
  assert.deepEqual(lerEstadoMetro(j).map((x) => x.perturbacao), [null, 'Existem perturbações na circulação.', null, 'Serviço encerrado por motivo de greve']);
});
test('página HTML continua a ser lida', () => {
  assert.deepEqual(lerEstadoMetro(HTML).map((x) => x.perturbacao), [null, 'Circulação interrompida entre Baixa-Chiado e Santa Apolónia', null, null]);
});
test('resposta a meio ou vazia não dá linhas como normais', () => {
  for (const c of ['', '{}', '{"resposta":{"amarela":" Ok"}}', '{"resposta"', '<html>Erro</html>']) assert.deepEqual(lerEstadoMetro(c), []);
});
test('primeira morada com HTTP 500: usa a segunda', async () => {
  const pedidas: string[] = [];
  const l = await estadoDoMetro(async (u) => { pedidas.push(u); return u === MORADAS_ESTADO_METRO[0] ? r(500, '') : r(200, JSON_OK); });
  assert.equal(l.length, 4); assert.deepEqual(pedidas, MORADAS_ESTADO_METRO);
});
test('as duas em baixo: erro com os dois motivos', async () => {
  await assert.rejects(estadoDoMetro(async (u) => { if (u === MORADAS_ESTADO_METRO[0]) return r(500, ''); throw new Error('sem ligação'); }), /HTTP 500; sem ligação/);
});
