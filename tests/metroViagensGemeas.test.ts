import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emparelhar, type Viagem } from '../src/server/viagensGemeas';

const COMUM = ['Dragão', 'Campanhã', 'Heroísmo', 'Bolhão', 'Trindade', 'Lapa', 'Música', 'Francos', 'Viso', 'Hora'];
const viagem = (id: string, servico: string, sentido: number, destino: string, nomes: string[], t0: number): Viagem =>
  ({ id, servico, sentido, destino, paragens: nomes.map((n, i) => ({ id: n, s: t0 + i * 120 })) });
const sim = () => true;

test('Venda Nova, 30/12/2026: a F vai para Senhor de Matosinhos e o mesmo metro não aparece também como A', () => {
  const f = viagem('F1', 'FU', 0, 'Senhora da Hora', ['Fânzeres', 'Venda Nova', ...COMUM], 0);
  const a = viagem('A1', 'AU', 0, 'Senhor de Matosinhos', [...COMUM, 'Vasco da Gama', 'Mercado', 'Matosinhos'], 240);
  const r = emparelhar([f], [a], sim);
  assert.equal(r.destino.get('F1'), 'Senhor de Matosinhos');
  assert.deepEqual([...r.cobertas.get('A1')!].sort(), COMUM.slice(0, -1).sort(), 'na Senhora da Hora, onde a F do horário acaba, a partida é a da A');
  assert.equal(r.inteiras.has('A1'), false, 'depois da Senhora da Hora a A continua a aparecer, porque a F do horário não chega lá');
});

test('com a F já prolongada na base, a A gémea sai por inteiro', () => {
  const f = viagem('F1', 'FU', 0, 'Senhor de Matosinhos', ['Fânzeres', ...COMUM, 'Vasco da Gama', 'Matosinhos'], 0);
  const a = viagem('A1', 'AU', 0, 'Senhor de Matosinhos', [...COMUM, 'Vasco da Gama', 'Matosinhos'], 120);
  const r = emparelhar([f], [a], sim);
  assert.equal(r.inteiras.has('A1'), true);
  assert.equal(r.destino.size, 0);
});

test('uma A sem F à mesma hora fica', () => {
  const f = viagem('F1', 'FU', 0, 'Senhora da Hora', ['Fânzeres', ...COMUM], 0);
  const a = viagem('A1', 'AU', 0, 'Senhor de Matosinhos', [...COMUM, 'Matosinhos'], 120 + 450);
  assert.equal(emparelhar([f], [a], sim).cobertas.size, 0);
});

test('sentidos ou dias diferentes nunca se juntam', () => {
  const f = viagem('F1', 'FU', 0, 'Senhora da Hora', COMUM, 0);
  assert.equal(emparelhar([f], [viagem('A1', 'AU', 1, 'x', COMUM, 0)], sim).cobertas.size, 0);
  assert.equal(emparelhar([f], [viagem('A1', 'AS', 0, 'x', COMUM, 0)], () => false).cobertas.size, 0);
});

test('cada A só serve uma F', () => {
  const fs = [viagem('F1', 'FU', 0, 'x', COMUM, 0), viagem('F2', 'FU', 0, 'x', COMUM, 30)];
  assert.equal(emparelhar(fs, [viagem('A1', 'AU', 0, 'y', [...COMUM, 'M'], 0)], sim).destino.size, 1);
});
