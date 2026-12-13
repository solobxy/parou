import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_AMOSTRAS_FAIXA,
  PUBLICAR_PONTUALIDADE_UNIR,
  chavesDaLinha,
  pontualidadePublica,
  rankingPontualidade,
  resumoDeBaldes,
} from './pontualidade';
import { MIN_AMOSTRAS } from '../atrasosMedidos';

function encher(minuto: number, n: number, hora = 8) {
  return { linha: 'x', hora, minuto, n };
}

test('a horas é −1 a +5 min, mais de 5 min é o resto, com mediana e p90', () => {
  assert.equal(MIN_AMOSTRAS, 300);
  const baldes = [
    encher(-2, 10),
    encher(-1, 20),
    encher(0, 180),
    encher(5, 40),
    encher(6, 30),
    encher(20, 20),
  ];
  const r = resumoDeBaldes(baldes);
  assert.ok(r);
  assert.equal(r.amostras, 300);
  // −1, 0 e 5: 240/300. −2 e ≥6 não contam como a horas.
  assert.equal(r.aHorasPct, 80);
  assert.equal(r.mais5Pct, 16.7);
  assert.equal(r.medianaMin, 0);
  assert.equal(r.p90Min, 6);
  assert.ok(r.faixas.some((f) => f.id === 'manha' && f.amostras === 300));
});

test('abaixo de MIN_AMOSTRAS não há bloco', () => {
  assert.equal(resumoDeBaldes([encher(0, MIN_AMOSTRAS - 1)]), null);
});

test('faixa com poucas amostras sai da tabela', () => {
  const manha = encher(1, MIN_AMOSTRAS, 8);
  const noite = encher(4, MIN_AMOSTRAS_FAIXA - 1, 22);
  const r = resumoDeBaldes([manha, noite]);
  assert.ok(r);
  assert.equal(r.amostras, MIN_AMOSTRAS + MIN_AMOSTRAS_FAIXA - 1);
  assert.deepEqual(r.faixas.map((f) => f.id), ['manha']);
});

test('a UNIR não se publica', () => {
  assert.equal(PUBLICAR_PONTUALIDADE_UNIR, false);
  assert.equal(pontualidadePublica('unir'), false);
  assert.equal(pontualidadePublica('unirh'), false);
  assert.equal(pontualidadePublica('stcp'), true);
  assert.equal(pontualidadePublica('carris_metropolitana'), true);
  assert.equal(pontualidadePublica('cmh'), true);
  assert.equal(pontualidadePublica('tub_braga'), true);
  assert.equal(chavesDaLinha('unir', 'unir:8009'), null);
  assert.equal(chavesDaLinha('unirh', 'unirh:8009'), null);
  const ranking = rankingPontualidade([
    { feedId: 'unir', routeId: 'unir:8009', codigo: '8009', nome: 'Campanhã', slugOperador: 'unir', slugLinha: '8009-campanha' },
  ]);
  assert.deepEqual(ranking, []);
});

test('chaves da Carris Metropolitana, da STCP e da TUB', () => {
  assert.deepEqual(chavesDaLinha('carris_metropolitana', 'cm:4562'), { feed: 'cmh', linhas: ['cmh:4562', 'cm:4562', '4562'] });
  assert.deepEqual(chavesDaLinha('stcp', 'stcp:204'), { feed: 'stcp', linhas: ['stcp:204', 'stcp:204', '204'] });
  assert.equal(chavesDaLinha('tub_braga', 'tub_braga:2')?.feed, 'tub_braga');
});
