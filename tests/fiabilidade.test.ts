import test from 'node:test';
import assert from 'node:assert/strict';
import { comFiabilidade, usarTabela, bandaDaHora } from '../src/server/fiabilidade';

usarTabela({ 'unir|8003|ut': [900, 33, 57, 14], 'stcp|801|ut': [500, 70, 5, 4] });
const terca = new Date('2026-12-22T17:30:00Z'), sabado = new Date('2026-12-26T17:30:00Z');
const rota = { id: 'x', legs: [
  { mode: 'WALK', durationMinutes: 3 },
  { mode: 'TRANSIT', tripId: 'unirh:1', lineCode: '8003', departureTime: '17:40', arrivalTime: '18:00' },
  { mode: 'WALK', durationMinutes: 2 },
  { mode: 'TRANSIT', tripId: 'stcp:9', lineCode: '801', departureTime: '18:06', arrivalTime: '18:30' },
  { mode: 'TRANSIT', tripId: 'cp:1', lineCode: 'U', departureTime: '18:32', arrivalTime: '18:40' },
] };

test('junta o atraso medido e avisa do transbordo com menos folga do que o atraso habitual', () => {
  const antes = JSON.stringify(rota);
  const [r] = comFiabilidade([rota], terca) as any;
  assert.equal(r.legs[1].fiabilidade.atrasado, 57);
  assert.equal(r.legs[1].fiabilidade.adiantado, 10); // 100 - 33 a horas - 57 atrasadas
  assert.equal(r.legs[3].folgaCurta, 4); // chega 18:00, 2 min a pé, parte 18:06; 57% atrasam mais de 5 min
  assert.equal(r.legs[4].folgaCurta, undefined); // só 5% da 801 atrasam mais de 5 min
  assert.equal(r.legs[4].fiabilidade, undefined); // a CP não é medida
  assert.equal(JSON.stringify(rota), antes, 'não mexe no percurso guardado em memória');
});
test('sem medição para esse dia não diz nada', () => {
  const [r] = comFiabilidade([rota], sabado) as any;
  assert.equal(JSON.stringify(r), JSON.stringify(rota));
  assert.equal(bandaDaHora(5), 'n'); assert.equal(bandaDaHora(6), 'm'); assert.equal(bandaDaHora(16), 't'); assert.equal(bandaDaHora(20), 'n');
});
test('num feriado à semana não usa a medição dos dias úteis', () => {
  const [r] = comFiabilidade([rota], new Date('2026-12-25T17:30:00Z')) as any;
  assert.equal(r.legs[1].fiabilidade, undefined);
});
