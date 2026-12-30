import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { atrasosDoComboio, atrasosDosComboios, guardarQuadro, limparComboios } from '../src/server/cpPlaneador';
import { camadaTempoReal, horaPrevista, limparTempoRealPlaneador } from '../src/server/tempoRealPlaneador';
import { DateTime } from 'luxon';

const ESTACOES = ['cp:94_1', 'cp:94_2', 'cp:94_3', 'cp:94_4'];
const H = 3600;
beforeEach(() => limparTempoRealPlaneador());

test('um comboio 18 min atrasado na estação de partida leva o atraso até ao fim', () => {
  const r = atrasosDoComboio(ESTACOES, [12 * H, 12 * H + 600, 12 * H + 1200, 12 * H + 1800], new Map([['94_1', 1080]]))!;
  assert.deepEqual([...r.atrasos], [1080, 1080, 1080, 1080]);
  assert.equal(r.desde, 0);
});

test('antes da primeira estação com quadro não se inventa atraso', () => {
  const r = atrasosDoComboio(ESTACOES, [0, 600, 1200, 1800], new Map([['94_3', 600]]))!;
  assert.equal(r.desde, 2);
  assert.deepEqual([...r.atrasos], [0, 0, 600, 600]);
  assert.equal(atrasosDoComboio(ESTACOES, [0, 600, 1200, 1800], new Map([['94_9', 600]])), null);
});

test('um comboio que recupera tempo nunca chega antes de ter saído da estação anterior', () => {
  const r = atrasosDoComboio(ESTACOES, [0, 120, 240, 360], new Map([['94_1', 600], ['94_2', 0]]))!;
  const horas = [0, 120, 240, 360].map((h, i) => h + r.atrasos[i]);
  assert.deepEqual(horas, [...horas].sort((a, b) => a - b));
});

test('só contam os comboios de que a CP dá o atraso, e um adiantado sai à hora', () => {
  guardarQuadro('94_1', [{ trainNumber: 521, delay: 5 }, { trainNumber: 522 }, { trainNumber: 523, delay: -3 }, { trainNumber: 524, delay: 999 }]);
  const m = atrasosDosComboios();
  assert.deepEqual([...m.keys()].sort(), ['521', '523']);
  assert.equal(m.get('521')!.get('94_1'), 300);
  assert.equal(m.get('523')!.get('94_1'), 0);
  assert.equal(atrasosDosComboios(Date.now() + 10 * 60_000).size, 0, 'quadros velhos deixam de valer');
  limparComboios();
});

test('o planeador usa a hora com atraso, hoje, e o horário nos outros dias', () => {
  const dep = [12 * H, 12 * H + 600, 12 * H + 1200, 12 * H + 1800];
  const ix: any = {
    stopId: ESTACOES,
    padroes: [{ feed: 'cp', freq: null, nT: 1, stops: Int32Array.from([0, 1, 2, 3]), tripId: ['cp:15715_20261214'], dep: Int32Array.from(dep), arr: Int32Array.from(dep), seq: Int32Array.from([1, 2, 3, 4]) }],
  };
  guardarQuadro('94_2', [{ trainNumber: 15715, delay: 20 }]);
  const hoje = DateTime.now().setZone('Europe/Lisbon');
  const rt = camadaTempoReal(ix, hoje.toFormat('yyyyMMdd'));
  assert.deepEqual(horaPrevista(ix, rt, 0, 0, 1, false), { hora: dep[1] + 1200, atraso: 1200 });
  assert.deepEqual(horaPrevista(ix, rt, 0, 0, 0, false), { hora: dep[0] }, 'antes do quadro: hora do horário, sem dizer que está em direto');
  assert.equal(camadaTempoReal(ix, hoje.plus({ days: 1 }).toFormat('yyyyMMdd')), undefined);
});
