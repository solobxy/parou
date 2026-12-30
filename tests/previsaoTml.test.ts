import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chaveDaViagemTml, correcaoNaParagem, corrigirPrevisoes, precisaDosOutros, repartirPorOperador } from '../src/server/previsaoTml';
import { corrigirChegadasCm } from '../src/server/tempoRealPlaneador';
import { estadoNaParagem } from '../src/server/direto';

const H = 1_798_640_000;
/** [ordem, daqui a quantos minutos diz o operador, atraso em minutos] */
const viagem = (ps: Array<[number, number, number]>, extra: any = {}): any => ({ tripId: 't', routeId: '', cancelada: false, epoch: H,
  paragens: ps.map(([sequencia, min, atraso]) => ({ sequencia, paragem: String(sequencia), chegada: H + min * 60, atraso: atraso * 60, saltada: false })), ...extra });
const min = (v: any, q: number) => (v.paragens.find((p: any) => p.sequencia === q).chegada - H) / 60;

test('autocarro 6 min atrasado que o operador diz que recupera tudo: ao longe conta metade do atraso que leva', () => {
  const v = viagem([[5, 1, 6], [8, 3, 5], [15, 12, 2], [30, 25, -4]]);
  assert.equal(corrigirPrevisoes(v, H), 2);
  assert.equal(min(v, 5), 1);
  assert.equal(min(v, 8), 3, 'perto vale o que o operador diz');
  assert.equal(min(v, 15), 14, '12 min + metade de (6 − 2)');
  assert.equal(min(v, 30), 30, '25 min + metade de (6 + 4)');
  assert.equal(v.paragens[2].atraso, 4 * 60, 'o atraso acompanha a hora');
  assert.equal(correcaoNaParagem(v, 15), 120);
  assert.equal(correcaoNaParagem(v, 5), 0);
});

test('nunca diz que vem mais cedo do que o operador diz, e as horas não andam para trás', () => {
  const v = viagem([[5, 1, 0], [15, 12, 5], [16, 11, 4]]);
  corrigirPrevisoes(v, H);
  assert.equal(min(v, 15), 12);
  assert.ok(min(v, 16) >= min(v, 15));
});

test('parado na origem não sai antes da hora; longe de tudo, suprimido ou sem atraso não se mexe', () => {
  const v = viagem([[1, 2, -8], [20, 20, -12]]);
  corrigirPrevisoes(v, H);
  assert.equal(min(v, 20), 26, 'à tabela: 20 min + metade de 12');
  assert.equal(corrigirPrevisoes(viagem([[5, 9, 3], [15, 20, 0]]), H), 0);
  assert.equal(corrigirPrevisoes(viagem([[5, 1, 3], [15, 20, 0]], { cancelada: true }), H), 0);
  const semAtraso = viagem([[5, 1, 3], [15, 20, 0]]); delete semAtraso.paragens[1].atraso;
  assert.equal(corrigirPrevisoes(semAtraso, H), 0);
});

test('as horas da API da Carris Metropolitana levam a mesma correção, por extenso também', async () => {
  const v = viagem([[5, 1, 6], [15, 12, 2]]); corrigirPrevisoes(v, H);
  const chegadas = [{ trip_id: 'X', stop_sequence: 15, estimated_arrival_unix: H + 720, estimated_arrival: '23:59:30' }, { trip_id: 'Y', stop_sequence: 3, estimated_arrival_unix: H + 60, estimated_arrival: '14:00:00' }, { trip_id: 'X', stop_sequence: 15 }];
  await corrigirChegadasCm(chegadas, async () => new Map([['X', v]]));
  assert.deepEqual(chegadas[0], { trip_id: 'X', stop_sequence: 15, estimated_arrival_unix: H + 840, estimated_arrival: '24:01:30' });
  assert.equal(chegadas[1].estimated_arrival_unix, H + 60);
});

test('cada viagem do ficheiro com todos os operadores vai para o seu, com o código que a base usa', () => {
  const f = (tripId: string) => ({ ...viagem([[5, 1, 6], [15, 12, 2]]), tripId });
  const r = repartirPorOperador([f('[KASW2][HF16N]M01-1-027-A-U-13h00-ParedeTerminalC '), f('[8SYUE][GFQYB]DU (PNE)_1zlq127'), f('[MW1BQ][4R614]200_A_1_1300_1329_0_UNE'), f('[1XTTM][NIRIC]IM001B1_10_0_221_13:40'), f('[RYZ6S][REUCE]001_0_1_1300_1329_0_UNE_046'), f('[0GBWR][IA2N9]VER_A_1_1.A16')], H);
  const tem = (feed: string, trip: string) => r.get(feed)?.has(chaveDaViagemTml(feed, trip));
  assert.equal(tem('mdb-1272', 'mdb-1272:M01-1-027-A-U-13h00-ParedeTerminalC'), true);
  assert.equal(tem('cam_madeira', 'cam_madeira:op3_DU (PNE)_1zlq127'), true);
  assert.equal(tem('siga_rodoeste', 'siga_rodoeste:op2_200_A_1_1300_1329_0_UNE'), true);
  assert.equal(tem('flaviamobil', 'flaviamobil:[1XTTM][NIRIC]IM001B1_10_0_221_13:40'), true);
  assert.equal(tem('horarios_funchal', 'horarios_funchal:001_0_1_1300_1329_0_UNE_044'), true);
  assert.equal(r.size, 5, 'o Metro de Lisboa não entra: as previsões deste ficheiro para ele estão erradas');
  assert.equal(correcaoNaParagem(r.get('mdb-1272')!.values().next().value, 15), 0);
  assert.equal(correcaoNaParagem(r.get('siga_rodoeste')!.values().next().value, 15), 84, 'na Madeira o horário conta 35%: com metade, uma em cada cinco previsões chegava tarde demais');
  assert.equal(correcaoNaParagem(r.get('horarios_funchal')!.values().next().value, 15), 120);
  assert.equal(correcaoNaParagem(r.get('flaviamobil')!.values().next().value, 15), 0, 'no Flaviamobil não melhorava nada');
});

test('se o operador tem outra hora marcada para a paragem, a viagem não é a mesma: fica o horário', () => {
  const v = viagem([[5, 4, 2], [6, 6, 2]]);
  assert.equal(estadoNaParagem(v, 6, H + 4 * 60)?.tipo, 'hora');
  assert.equal(estadoNaParagem(v, 6, H - 20 * 60), null);
});

test('o ficheiro grande só se pede na Madeira, em Cascais e no Alto Tâmega', () => {
  assert.deepEqual([[32.65, -16.91], [38.70, -9.42], [41.74, -7.47], [41.15, -8.61], [38.71, -9.14], [40.21, -8.43]].map(([a, b]) => precisaDosOutros(a, b)), [true, true, true, false, false, false]);
});
