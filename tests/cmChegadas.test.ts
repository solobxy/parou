import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chegadaSemEntradaCM,
  letreiroEEstaParagem,
  limparFinsDeCarreiraCM,
  paragensCmParaEnriquecer,
} from '../src/server/cmChegadas';
import { RealtimeEngine } from '../src/server/realtimeEngine';
import { DepartureEngine } from '../src/server/departureEngine';

const PARAGEM = 'Marquês de Pombal (Metro) P1';

test('fim de carreira da CM sai; a partida e a paragem a meio ficam', () => {
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 53, headsign: 'Marquês Pombal (Metro)' }, PARAGEM), true);
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 54, headsign: 'Marquês de Pombal' }, PARAGEM), true);
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 1, headsign: 'Amadora (Hospital)' }, PARAGEM), false);
  // carreira circular: a origem (sequência 1) deixa entrar, mesmo com o letreiro desta paragem
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 1, headsign: 'Marquês Pombal (Metro)' }, PARAGEM), false);
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 40, headsign: 'Marquês Pombal (Metro)' }, PARAGEM), true);
  // Campolide é a meio: o letreiro é o destino, não o nome da paragem
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 51, headsign: 'Marquês Pombal (Metro)' }, 'Campolide'), false);
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 12, headsign: 'Lisboa (M. Pombal)' }, 'Av. Fontes Pereira de Melo'), false);
  // nome parecido, sítio diferente
  assert.equal(letreiroEEstaParagem('Marquês Pombal (Metro)', 'Rua Marquês de Pombal'), false);
  // sem nome não se adivinha: uma paragem a meio não pode desaparecer
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 53, headsign: 'Marquês Pombal (Metro)' }, ''), false);
  // letreiro «Lisboa (M. Pombal)» não é o nome da paragem: sem o padrão não se adivinha
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 29, headsign: 'Lisboa (M. Pombal)' }, 'Marquês de Pombal (Metro) P6', null, 'cm:060405'), false);
  // com o padrão, a última sequência desta paragem é o fim, mesmo com outro letreiro
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 29, headsign: 'Lisboa (M. Pombal)' }, 'Marquês de Pombal (Metro) P6', { lastSeq: 29, lastStop: '060405' }, 'cm:060405'), true);
  // a meio do padrão fica, mesmo com sequência alta
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 27, headsign: 'Lisboa (M. Pombal)' }, 'Campolide', { lastSeq: 29, lastStop: '060405' }, 'cm:060031'), false);
  // padrão de outra paragem não retira esta
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 29, headsign: 'Lisboa (M. Pombal)' }, 'Campolide', { lastSeq: 29, lastStop: '060405' }, 'cm:060031'), false);
});

test('pickup_type da CM manda, quando a API o traz', () => {
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 1, headsign: 'Amadora (Hospital)', pickup_type: 1 }, PARAGEM), true);
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 53, headsign: 'Marquês Pombal (Metro)', pickup_type: 0 }, PARAGEM), false);
  assert.equal(chegadaSemEntradaCM({ stop_sequence: 8, headsign: 'Amadora (Hospital)', pickup_type: '1' }, 'Campolide'), true);
});

test('o Perto pede partidas às paragens da CM que ficam depois das 8 mais perto', () => {
  const paragens = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: i === 0 ? 'metro_lisboa:MP' : `carris:${1200 + i}`, feed_ids: [i === 0 ? 'metro_lisboa' : 'carris'] })),
    { id: 'cm:060033', feed_ids: ['carris_metropolitana'], member_stop_ids: ['cm:060033'] },
    { id: 'carris:1221', feed_ids: ['carris'] },
    { id: 'cm:060123', feed_ids: ['carris_metropolitana'] },
    { id: 'cm:060462', feed_ids: ['carris_metropolitana'] },
  ];
  assert.deepEqual(paragensCmParaEnriquecer(paragens).map((p) => p.id), ['cm:060033', 'cm:060123', 'cm:060462']);
  // já está nas 8 primeiras: o horário completo trata dela, não se pede outra vez
  const dentro = [{ id: 'cm:060033', feed_ids: ['carris_metropolitana'] }, { id: 'carris:1', feed_ids: ['carris'] }];
  assert.deepEqual(paragensCmParaEnriquecer(dentro), []);
});

test('as partidas directas da CM tiram o fim de carreira e uma lista vazia (404) não é falha', async () => {
  const original = globalThis.fetch;
  const agora = 1_700_000_000;
  RealtimeEngine.clearCaches();
  limparFinsDeCarreiraCM();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/v2/patterns/')) {
      const id = decodeURIComponent(url.split('/v2/patterns/')[1] || '');
      const last = id.startsWith('1704_0_1') ? { stop_sequence: 53, stop_id: '999001' } : { stop_sequence: 40, stop_id: '030847' };
      return new Response(JSON.stringify([{ path: [{ stop_sequence: 1, stop_id: '000001' }, last] }]), { status: 200 });
    }
    if (url.endsWith('/999001')) {
      return new Response(JSON.stringify([
        { line_id: '[LA77N]1704', headsign: 'Lisboa (M. Pombal)', stop_sequence: 53, scheduled_arrival: '16:02:00', scheduled_arrival_unix: agora + 120, pattern_id: '[LA77N]1704_0_1' },
        { line_id: '[LA77N]1704', headsign: 'Amadora (Hospital)', stop_sequence: 1, scheduled_arrival: '16:05:00', scheduled_arrival_unix: agora + 300, pattern_id: '1704_0_2' },
        { line_id: '[LA77N]1723', headsign: 'Linda-a-Velha', stop_sequence: 12, scheduled_arrival: '16:20:00', scheduled_arrival_unix: agora + 900, pattern_id: '1723_0_2' },
      ]), { status: 200 });
    }
    if (url.endsWith('/020059')) return new Response('[]', { status: 404 });
    return new Response('nope', { status: 500 });
  }) as typeof fetch;
  try {
    const deps = await RealtimeEngine.getCarrisMetropolitanaDirectDepartures('cm:999001', agora, PARAGEM);
    assert.deepEqual(deps.map((d) => [d.route_short_name, d.stop_sequence, d.headsign]), [
      ['1704', 1, 'Amadora (Hospital)'],
      ['1723', 12, 'Linda-a-Velha'],
    ]);

    const vazia = await RealtimeEngine.getCarrisMetropolitanaArrivals('cm:020059');
    assert.deepEqual(vazia, []);
    assert.equal(RealtimeEngine.tempoRealIndisponivel({
      id: 'cm:020059', name: 'ALMADA', lat: 0, lon: 0, operators: [], modes: [], lines: [],
      member_stop_ids: ['cm:020059'], feed_ids: ['carris_metropolitana'],
    }), false);

    RealtimeEngine.clearCaches();
    const falha = await RealtimeEngine.getCarrisMetropolitanaArrivals('cm:060033');
    assert.deepEqual(falha, []);
    assert.equal(RealtimeEngine.tempoRealIndisponivel({
      id: 'cm:060033', name: PARAGEM, lat: 0, lon: 0, operators: [], modes: [], lines: [],
      member_stop_ids: ['cm:060033'], feed_ids: ['carris_metropolitana'],
    }), true);

    RealtimeEngine.clearCaches();
    const perto = await DepartureEngine.partidasCmDirectas({
      id: 'cm:999001',
      name: PARAGEM,
      member_stop_ids: ['cm:999001'],
      feed_ids: ['carris_metropolitana'],
    }, new Date(agora * 1000), 5);
    assert.deepEqual(perto.departures.map((d) => d.headsign), ['Amadora (Hospital)', 'Linda-a-Velha']);
    assert.equal(perto.tempo_real_indisponivel, false);

    RealtimeEngine.clearCaches();
    limparFinsDeCarreiraCM();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v2/patterns/')) {
        return new Response(JSON.stringify([{ path: [{ stop_sequence: 1, stop_id: '020959' }, { stop_sequence: 14, stop_id: '020512' }, { stop_sequence: 36, stop_id: '020967' }] }]), { status: 200 });
      }
      if (url.endsWith('/020512')) {
        return new Response(JSON.stringify([
          { line_id: '[YA15B]3041', headsign: 'Lazarim (Pilotos)', stop_sequence: 14, scheduled_arrival: '23:26:00', scheduled_arrival_unix: agora - 60, estimated_arrival: '23:37:43', estimated_arrival_unix: agora + 180, pattern_id: '[YA15B]3041_0_1', vehicle_id: '2383' },
        ]), { status: 200 });
      }
      return new Response('nope', { status: 500 });
    }) as typeof fetch;
    const atrasado = await RealtimeEngine.getCarrisMetropolitanaDirectDepartures('cm:020512', agora, 'FEIJÓ');
    assert.equal(atrasado.length, 1);
    assert.equal(atrasado[0].route_short_name, '3041');
    assert.equal(atrasado[0].state, 'TEMPO REAL');
    assert.ok((atrasado[0].realtime_epoch_secs || 0) >= agora);
  } finally {
    globalThis.fetch = original;
    RealtimeEngine.clearCaches();
    limparFinsDeCarreiraCM();
  }
});
