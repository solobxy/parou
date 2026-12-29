import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ordemDasOpcoes, custoDaOpcao, maisRapidaDe, aPeLongoAtrasDoTransporte } from '../src/utils/escolhaOpcoes.ts';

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

test('Portimão 29/12: o direto CP que chega mais cedo fica à frente do transbordo que sai antes', () => {
  const transbordo = {
    id: 't-flix', totalDurationMinutes: 217, walkingMinutes: 15, transfersCount: 1,
    departureTime: '09:50', arrivalTime: '12:07',
    legs: [perna(), perna()],
  };
  const diretoCp = {
    id: 'd-cp', totalDurationMinutes: 201, walkingMinutes: 28, transfersCount: 0,
    departureTime: '10:22', arrivalTime: '11:51',
    legs: [{ mode: 'TRANSIT' as const, transportMode: 'Comboio' as const, instruction: 'Andar', durationMinutes: 61 }],
  };
  const lista = [transbordo, diretoCp].sort(ordemDasOpcoes);
  assert.equal(lista[0].id, 'd-cp');
  assert.equal(lista[1].id, 't-flix');
});

test('greve total: a opção sem greve fica à frente mesmo que o metro chegue antes', () => {
  const metro = {
    id: 'metro', totalDurationMinutes: 34, walkingMinutes: 4, transfersCount: 0,
    departureTime: '00:33', arrivalTime: '01:04',
    legs: [{ mode: 'TRANSIT' as const, transportMode: 'Metro' as const, instruction: 'Andar', durationMinutes: 27, greve: { titulo: 'greve total', url: '', operador: 'Metro do Porto', total: true } }],
  };
  const stcp = {
    id: 'stcp', totalDurationMinutes: 46, walkingMinutes: 8, transfersCount: 0,
    departureTime: '00:41', arrivalTime: '01:15',
    legs: [perna()],
  };
  const lista = [metro, stcp].sort(ordemDasOpcoes);
  assert.equal(lista[0].id, 'stcp');
  assert.equal(maisRapidaDe(lista)?.id, 'metro', 'a mais rápida continua a ser a que chega primeiro');
});

test('caminhada com mais de 45 min não fica em primeiro quando há transporte', () => {
  const pe = { id: 'a-pe', totalDurationMinutes: 132, walkingMinutes: 132, transfersCount: 0, legs: [{ mode: 'WALK' as const, instruction: 'Andar', durationMinutes: 132 }] };
  const bus = { id: 'bus', totalDurationMinutes: 279, walkingMinutes: 16, transfersCount: 0, departureTime: '12:36', arrivalTime: '13:09', legs: [perna()] };
  const lista = aPeLongoAtrasDoTransporte([pe, bus].sort(ordemDasOpcoes));
  assert.equal(lista[0].id, 'bus');
  assert.equal(lista[1].id, 'a-pe');
});
