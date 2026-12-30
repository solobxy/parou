import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ordenarPorPesquisa, type LinhaPesquisavel } from '../src/server/pesquisaLinhas';

const L = (id: string, codigo: string, nome: string, modo: string, operador: string): LinhaPesquisavel => ({ id, feed: id.split(':')[0], codigo, nome, modo, operador });
const LINHAS: LinhaPesquisavel[] = [
  L('stcp:1', '1', 'Infante - Passeio Alegre', 'Elétrico', 'STCP'),
  L('stcp:18', '18', 'Carmo - Passeio Alegre', 'Elétrico', 'STCP'),
  L('stcp:22', '22', 'Carmo - Batalha', 'Elétrico', 'STCP'),
  L('stcp:205', '205', 'Campanhã - Castelo do Queijo', 'Autocarro', 'STCP'),
  L('stcp:305', '305', 'Hospital São João - Cordoaria', 'Autocarro', 'STCP'),
  L('smtuc:22', '22', 'Portagem - São Martinho', 'Autocarro', 'SMTUC (Coimbra)'),
  L('carris:28', '28E', 'Martim Moniz - Prazeres', 'Elétrico', 'Carris'),
  L('carris:728', '728', 'Portela - Restelo', 'Autocarro', 'Carris'),
  L('metro_porto:A', 'A', 'Estádio do Dragão - Senhor de Matosinhos', 'Metro', 'Metro do Porto'),
  L('metro_porto:D', 'D', 'Hospital São João - Vila d’Este', 'Metro', 'Metro do Porto'),
  L('metro_lisboa:Vd', 'Vd', 'Verde', 'Metro', 'Metro de Lisboa'),
  L('toma:verde', 'Verde', 'Caldas da Rainha', 'Autocarro', 'TOMA'),
  L('mts:1', '1', 'Corroios - Cacilhas', 'Elétrico', 'Metro Sul do Tejo'),
  L('cp:ap', 'AP', 'Alfa Pendular', 'Comboio', 'CP – Comboios de Portugal'),
  L('fertagus:1', 'F', 'Roma-Areeiro - Setúbal', 'Comboio', 'Fertagus'),
  L('ttsl:1', 'CS', 'Cacilhas - Cais do Sodré', 'Barco', 'Transtejo Soflusa'),
];
const p = (q: string) => ordenarPorPesquisa(LINHAS, q);

test('o meio de transporte escrito com a linha não esvazia a pesquisa', () => {
  assert.deepEqual(p('eletrico 28'), ['carris:28']);
  assert.deepEqual(p('Elétrico 28E'), ['carris:28']);
  assert.deepEqual(p('eléctrico 22'), ['stcp:22']);
  assert.deepEqual(p('tram 28'), ['carris:28']);
  assert.deepEqual(p('autocarro 205'), ['stcp:205']);
  assert.deepEqual(p('linha 22').slice(0, 2), ['stcp:22', 'smtuc:22']);
  assert.equal(p('metro d')[0], 'metro_porto:D');
  assert.equal(p('metro linha a')[0], 'metro_porto:A');
  assert.equal(p('linha a do metro')[0], 'metro_porto:A');
  assert.deepEqual(p('linha verde'), ['metro_lisboa:Vd', 'toma:verde']);
});

test('só o meio de transporte mostra as linhas todas desse meio', () => {
  assert.deepEqual(p('eletrico').sort(), ['carris:28', 'mts:1', 'stcp:1', 'stcp:18', 'stcp:22']);
  assert.deepEqual(p('barco'), ['ttsl:1']);
  assert.deepEqual(p('comboio').sort(), ['cp:ap', 'fertagus:1']);
  assert.deepEqual(p('metro').sort(), ['metro_lisboa:Vd', 'metro_porto:A', 'metro_porto:D', 'mts:1']);
});

test('sem acentos encontra o mesmo que com acentos', () => {
  assert.deepEqual(p('sao joao'), p('São João'));
  assert.deepEqual(p('sao joao').sort(), ['metro_porto:D', 'stcp:305']);
  assert.deepEqual(p('hospital cordoaria'), ['stcp:305']);
});

test('cidade junto com a linha', () => {
  assert.deepEqual(p('22 porto'), ['stcp:22']);
  assert.deepEqual(p('22 coimbra'), ['smtuc:22']);
  assert.deepEqual(p('28 lisboa'), ['carris:28']);
  assert.deepEqual(p('elétrico porto').sort(), ['stcp:1', 'stcp:18', 'stcp:22']);
});

test('o que já funcionava fica igual', () => {
  assert.deepEqual(p('28'), ['carris:28', 'carris:728']);
  assert.deepEqual(p('1').slice(0, 2), ['stcp:1', 'mts:1']);
  assert.equal(p('cp')[0], 'cp:ap');
  assert.deepEqual(p('stcp').length, 5);
  assert.deepEqual(p('passeio alegre'), ['stcp:1', 'stcp:18']);
  assert.deepEqual(p('xyz'), []);
  assert.deepEqual(p('autocarro 999'), []);
});
