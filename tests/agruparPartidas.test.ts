import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparPartidas, intercalar } from '../src/utils/agruparPartidas';

test('a mesma linha para o mesmo destino aparece uma vez, com as seguintes ao lado', () => {
  const deps = [
    { l: '600', d: 'Aliados', scheduled_time: '10:00' }, { l: '703', d: 'Cordoaria', scheduled_time: '10:05' },
    { l: '600', d: 'Aliados', scheduled_time: '10:12' }, { l: '600', d: 'Maia', scheduled_time: '10:15' },
    { l: '600', d: 'Aliados', scheduled_time: '10:24' }, { l: '600', d: 'Aliados', scheduled_time: '10:36' },
  ];
  const g = agruparPartidas(deps, (x) => `${x.l}|${x.d}`);
  assert.deepEqual(g.map((x) => `${x.primeira.l} ${x.primeira.d}`), ['600 Aliados', '703 Cordoaria', '600 Maia']);
  assert.deepEqual(g[0].seguintes, ['10:12', '10:24']);
  assert.deepEqual(g[1].seguintes, []);
});

test('uma paragem com muitas linhas não esconde as outras paragens guardadas', () => {
  assert.deepEqual(intercalar([['a1', 'a2', 'a3', 'a4'], ['b1'], ['c1', 'c2']], 4), ['a1', 'b1', 'c1', 'a2']);
  assert.deepEqual(intercalar([[], ['b1']], 4), ['b1']);
});
