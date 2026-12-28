import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ordemDasOpcoes, custoDaOpcao } from '../src/utils/escolhaOpcoes.ts';

const perna = (modo: 'Autocarro' | 'Metro' = 'Autocarro') => ({ mode: 'TRANSIT' as const, transportMode: modo, instruction: 'Andar', durationMinutes: 10 });

/** Faro → Aeroporto, 29/12/2026 08:30: o transbordo e o direto chegam os dois às 09:30. */
const transbordo = {
  id: 't-faro',
  totalDurationMinutes: 60,
  walkingMinutes: 17,
  transfersCount: 1,
  departureTime: '08:30',
  arrivalTime: '09:30',
  legs: [perna(), perna()],
};
const direto = {
  id: 'd-faro',
  totalDurationMinutes: 60,
  walkingMinutes: 24,
  transfersCount: 0,
  departureTime: '08:47',
  arrivalTime: '09:30',
  legs: [perna()],
};

test('à mesma hora de chegada, o direto fica à frente do transbordo dominado', () => {
  const lista = [transbordo, direto].sort(ordemDasOpcoes);
  assert.equal(lista[0].id, 'd-faro');
  assert.equal(lista[1].id, 't-faro');
});

test('o custo antigo punha o transbordo à frente; a ordem nova não', () => {
  assert.ok(custoDaOpcao(transbordo) < custoDaOpcao(direto), 'o transbordo anda menos a pé');
  assert.ok(ordemDasOpcoes(direto, transbordo) < 0);
});

test('Portimão: o direto que chega 4 min antes fica à frente do transbordo dominado', () => {
  const duas = {
    id: 't-ptm', totalDurationMinutes: 96, walkingMinutes: 7, transfersCount: 1,
    departureTime: '08:32', arrivalTime: '10:06', legs: [{ mode: 'TRANSIT' as const, transportMode: 'Comboio' as const, instruction: 'Andar', durationMinutes: 10 }, perna()],
  };
  const uma = {
    id: 'd-ptm', totalDurationMinutes: 93, walkingMinutes: 18, transfersCount: 0,
    departureTime: '08:32', arrivalTime: '10:02', legs: [{ mode: 'TRANSIT' as const, transportMode: 'Comboio' as const, instruction: 'Andar', durationMinutes: 10 }],
  };
  const lista = [duas, uma].sort(ordemDasOpcoes);
  assert.equal(lista[0].id, 'd-ptm');
  assert.equal(lista[1].id, 't-ptm');
});

test('chegar 10 min mais cedo continua a poder ganhar, mesmo com transbordo', () => {
  const cedo = { ...transbordo, id: 'cedo', totalDurationMinutes: 50, arrivalTime: '09:20' };
  const tarde = { ...direto, id: 'tarde', totalDurationMinutes: 60 };
  // diferença > 2 min: volta a mandar o custo / a hora de chegada, sem a regra do empate
  const lista = [tarde, cedo].sort(ordemDasOpcoes);
  assert.equal(lista[0].id, 'cedo');
});
