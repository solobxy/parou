import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANTES_S, ondeVai, PARADO_S, temposDoMetro } from '../src/utils/posicaoMetro';
import { linhasComProblemas } from '../src/server/metroNoMapa';

const H = [1000, 1120, 1240, 1240, 1420]; // a 3.ª e a 4.ª estação têm o mesmo minuto no horário
const M = [0, 900, 1800, 2300, 3600];
const T = temposDoMetro(H);

test('sai à hora marcada, nunca antes, e chega à estação seguinte à hora dela', () => {
  assert.deepEqual(ondeVai(T, M, 1000 - ANTES_S), { s: 0, parado: true, proxima: 0 });
  assert.equal(ondeVai(T, M, 999)!.s, 0);
  assert.ok(ondeVai(T, M, 1005)!.s > 0);
  assert.deepEqual(ondeVai(T, M, 1120), { s: 900, parado: true, proxima: 1 });
  assert.equal(ondeVai(T, M, 1120 + PARADO_S - 1)!.parado, true);
  assert.equal(ondeVai(T, M, 1120 + PARADO_S + 5)!.proxima, 2);
});

test('nunca anda para trás nem dá saltos', () => {
  let antes = 0;
  for (let t = 1000; t < 1440; t += 0.5) {
    const o = ondeVai(T, M, t)!;
    assert.ok(o.s >= antes - 1e-6, `recuou às ${t}`);
    assert.ok(o.s - antes < 40, `saltou ${o.s - antes} m às ${t}`);
    antes = o.s;
  }
  assert.equal(antes, 3600);
});

test('antes de aparecer e depois de acabar não está no mapa', () => {
  assert.equal(ondeVai(T, M, 1000 - ANTES_S - 1), null);
  assert.equal(ondeVai(T, M, 1500), null);
});

const aviso = (x: any) => ({ operador: 'Metro do Porto', tipo: 'greve', status: 'Futuro', linhas: [], start_datetime: '2026-12-31T00:00:00.000Z', end_datetime: '2027-01-01T23:59:59.999Z', ...x });
const as = (t: string) => Date.parse(t);

test('greve de 31/12/2026: nesse dia nenhum metro no mapa, na véspera todos', () => {
  assert.deepEqual([...linhasComProblemas([aviso({})], as('2026-12-31T10:00:00Z'))], ['*']);
  assert.equal(linhasComProblemas([aviso({})], as('2026-12-30T14:00:00Z')).size, 0);
  assert.deepEqual([...linhasComProblemas([aviso({ vespera_desde: '2026-12-30T22:00:00.000Z' })], as('2026-12-30T22:30:00Z'))], ['*']);
});

test('uma linha parada tira só os metros dela; um horário novo não tira nenhum', () => {
  const t = as('2026-12-31T10:00:00Z');
  assert.deepEqual([...linhasComProblemas([aviso({ tipo: 'interrupção', linhas: ['Linha B'] })], t)].sort(), ['B', 'BX']);
  assert.equal(linhasComProblemas([aviso({ tipo: 'alteração de horário' })], t).size, 0);
  assert.equal(linhasComProblemas([aviso({ operador: 'Metro de Lisboa' })], t).size, 0);
  assert.equal(linhasComProblemas([aviso({ status: 'Cancelado' })], t).size, 0);
});
