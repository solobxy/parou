import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nomeCurtoOperador, operadorDoFeed, operadoresDiretos } from '../src/server/operadoresDaViagem';

const pd = (feed: string, stops: number[], deps: number[][], service: string[], modo = 0) => ({ feed, modo, stops: Int32Array.from(stops), nT: deps.length, dep: Int32Array.from(deps.flat()), pick: new Uint8Array(deps.length * stops.length), service, tripId: [], headsign: [] });
/** índice mínimo: paragens 0 (origem A), 1 (origem B), 2 (meio), 3 (destino) */
function indice(padroes: any[]) {
  const por: Array<Array<[number, number]>> = [[], [], [], []];
  padroes.forEach((p, i) => p.stops.forEach((s: number, pos: number) => por[s].push([i, pos])));
  const psStart = [0], psPat: number[] = [], psPos: number[] = [];
  for (const l of por) { for (const [a, b] of l) { psPat.push(a); psPos.push(b); } psStart.push(psPat.length); }
  return { padroes, psStart: Int32Array.from(psStart), psPat: Int32Array.from(psPat), psPos: Int32Array.from(psPos) } as any;
}
const h = (x: number, m = 0) => x * 3600 + m * 60;

test('operadores com ligação direta: os dois da mesma viagem, só com viagens ativas e na hora', () => {
  const ix = indice([
    pd('tamega_sousa', [0, 2, 3], [[h(8), h(8, 20), h(8, 45)], [h(9), h(9, 20), h(9, 45)]], ['util', 'util']),
    pd('unirh', [1, 3], [[h(7), h(8)], [h(8, 30), h(9, 30)]], ['util', 'util']),
    pd('stcp', [3, 0], [[h(8), h(9)]], ['util']), // sentido contrário
    pd('ave', [0, 3], [[h(8), h(9)]], ['sabado']), // hoje não anda
    pd('longe', [0, 2], [[h(8), h(9)]], ['util']), // não chega ao destino
  ]);
  const dias = [{ desvio: 0, ativo: () => new Set(['util']) }];
  const r = operadoresDiretos(ix, [{ stop: 0, t: h(7, 50) }, { stop: 1, t: h(7, 55) }], [3], dias, h(12));
  assert.deepEqual([...r].map(([o, x]) => [o, x.dep]).sort(), [['tamega_sousa', h(8)], ['unir', h(8, 30)]]);
  assert.equal(operadoresDiretos(ix, [{ stop: 1, t: h(8, 31) }], [3], dias, h(12)).size, 0, 'a última já partiu');
});

test('nomes e ids como a app os mostra', () => {
  assert.equal(operadorDoFeed('unirh'), 'unir');
  assert.equal(operadorDoFeed('cmh'), 'carris_metropolitana');
  assert.equal(nomeCurtoOperador('Tâmega e Sousa (Transdev e outros)'), 'Tâmega e Sousa');
  assert.equal(nomeCurtoOperador('STCP (Porto)'), 'STCP');
  assert.equal(nomeCurtoOperador('CP - Comboios de Portugal'), 'CP');
});
