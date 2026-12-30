/**
 * Avaliação de 1 estrela de 30/12/2026 («Horários»): nas paragens a UNIR só tinha o horário, um autocarro atrasado saía da lista à
 * hora marcada, e os que nunca dão sinal apareciam como os outros.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DateTime } from 'luxon';
process.env.PAROU_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'unir-paragens-'));

const varint = (n: number) => { let v = BigInt(n); const o: number[] = []; do { let b = Number(v & 0x7fn); v >>= 7n; if (v > 0n) b |= 0x80; o.push(b); } while (v > 0n); return o; };
const cV = (n: number, v: number) => [...varint(n * 8), ...varint(v)];
const cB = (n: number, b: number[]) => [...varint(n * 8 + 2), ...varint(b.length), ...b];
const cT = (n: number, s: string) => cB(n, [...Buffer.from(s)]);
const viagem = (id: string, paragens: Array<[number, number]>) => cB(2, [...cT(1, id), ...cB(3, [...cB(1, cT(1, id)), ...paragens.flatMap(([s, h]) => cB(2, [...cV(1, s), ...cB(2, cV(2, h)), ...cT(4, '900000')]))])]);

const agora = DateTime.now().setZone('Europe/Lisbon');
const meia = agora.set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).minus({ hours: 12 }).toSeconds();
const E0 = Math.floor(agora.toSeconds());
const s0 = E0 - meia; // segundos do dia de serviço
const original = globalThis.fetch;
after(() => { globalThis.fetch = original; });

const D = await import('../src/server/direto.ts');

test('a hora prevista de uma viagem numa paragem', () => {
  const v = (paragens: Array<[number, number]>, extra = {}) => ({ tripId: 't', routeId: '', cancelada: false, epoch: E0, paragens: paragens.map(([sequencia, chegada]) => ({ sequencia, paragem: 'x', chegada, saltada: false })), ...extra }) as any;
  assert.deepEqual(D.estadoNaParagem(v([[10, E0 + 60], [11, E0 + 200]]), 11, E0 - 280), { tipo: 'hora', epoch: E0 + 200, atrasoS: 480 });
  assert.equal(D.estadoNaParagem(v([[10, E0 + 60]]), 9, E0 + 120)?.tipo, 'passou');
  assert.equal(D.estadoNaParagem(v([[10, E0 + 60]]), 9, E0 + 86400), null, 'a viagem de amanhã não passou');
  assert.equal(D.estadoNaParagem(v([[10, E0 + 60]]), 10, E0 + 1500), null, '24 min adiantado: é o veículo na viagem errada');
  assert.equal(D.estadoNaParagem(v([[1, E0 + 300], [2, E0 + 400]]), 2, E0 + 400)?.tipo, 'horario', 'ainda não saiu e vem à tabela: não é uma medição');
  assert.equal(D.estadoNaParagem(v([[1, E0 + 60], [5, E0 + 400]]), 5, E0 + 700)?.tipo, 'horario', 'parado na origem não anda 5 min adiantado');
  assert.equal(D.estadoNaParagem(v([[1, E0 + 60], [5, E0 + 400]]), 5, E0 + 100)?.tipo, 'hora', 'parado na origem mas já atrasado');
  assert.equal(D.estadoNaParagem(v([], { cancelada: true }), 1, E0)?.tipo, 'suprimida');
  assert.equal((D.estadoNaParagem(v([[4, E0 + 500], [5, E0 + 100]]), 5, E0 + 60) as any).epoch, E0 + 500, 'as horas não andam para trás');
});

test('sem sinal: só numa linha que costuma dar, e só depois de o autocarro ter saído', () => {
  D.limparLinhasVistas();
  D.anotarLinhas('stcp', {}, ['305']);
  const o = { noFicheiro: false, linhaComSinal: D.linhaDaSinal('stcp', '305'), saidaDaOrigem: E0 - 600, agora: E0 };
  assert.equal(D.semSinal(o), true);
  assert.equal(D.semSinal({ ...o, noFicheiro: true }), false);
  assert.equal(D.semSinal({ ...o, saidaDaOrigem: E0 - 120 }), false);
  assert.equal(D.semSinal({ ...o, linhaComSinal: D.linhaDaSinal('stcp', '603') }), false, 'a 603 nunca dá sinal');
  assert.equal(D.linhaDaSinal('stcp', '305', Date.now() + 27 * 3600_000), false);
  // com a medição feita: a 605 deu sinal hoje uma vez mas quase nunca dá; a 205 dá quase sempre, mesmo sem nenhum neste momento
  D.anotarLinhas('stcp', {}, ['605']);
  D.definirCobertura('stcp', new Map([['605', 0.15], ['205', 0.8]]));
  assert.deepEqual(['605', '205', '305'].map((l) => D.linhaDaSinal('stcp', l)), [false, true, true]);
});

test('paragem da UNIR: o atrasado continua na lista, o adiantado sai, sem previsão fica o horário, sem alarme', { skip: s0 < 3600 * 2 || s0 > 3600 * 22 }, async () => {
  const { getDatabase } = await import('../src/server/db/gtfsDatabase');
  const db = getDatabase();
  db.prepare("INSERT OR REPLACE INTO feeds (id, operator_name, mode, feed_type, source_origin, url, status) VALUES ('unir','UNIR','Autocarro','GTFS','t','t','active')").run();
  db.prepare("INSERT OR REPLACE INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon) VALUES ('unir:gon:1','unir','Souto',41.14,-8.53)").run();
  for (const l of ['8013', '9001']) db.prepare("INSERT INTO routes (route_id, feed_id, route_short_name, route_long_name, route_type) VALUES (?,'unir',?,?,3)").run(`unir:${l}`, l, `Linha ${l}`);
  db.prepare("INSERT INTO calendar (feed_id, service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday, start_date, end_date) VALUES ('unirh','s',1,1,1,1,1,1,1,'20200101','20991231')").run();
  // [viagem, linha, hora marcada na paragem (s a partir de agora)]; sai da origem 20 min antes e acaba 10 min depois
  const V: Array<[string, string, number]> = [['A:8013:0:1:1', '8013', -300], ['A:8013:0:1:2', '8013', 240], ['A:8013:0:1:3', '8013', 600], ['A:8013:0:1:4', '8013', 2400], ['A:9001:0:1:5', '9001', 420]];
  for (const [t, l, d] of V) {
    db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id, trip_headsign) VALUES (?,'unirh',?,'s',?)").run(`unirh:${t}`, `unirh:${l}`, `Destino ${t.slice(-1)}`);
    [[1, 'unirh:gon:0', d - 1200], [9, 'unirh:gon:1', d], [20, 'unirh:gon:2', d + 600]].forEach(([q, p, x]) =>
      db.prepare("INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES ('unirh',?,?,?,?,?,0)").run(`unirh:${t}`, p, s0 + (x as number), s0 + (x as number), q));
  }
  const ficheiro = new Uint8Array([...cB(1, [...cT(1, '2.0'), ...cV(3, E0)]),
    ...viagem('A:8013:0:1:1', [[8, E0 + 100], [9, E0 + 180], [20, E0 + 800]]), // 8 min atrasado: a hora marcada já passou
    ...viagem('A:8013:0:1:2', [[12, E0 + 60], [20, E0 + 700]])]); // passou antes da hora
  globalThis.fetch = (async (u: any) => (/53JAZ\/eta/.test(String(u)) ? { ok: true, status: 200, arrayBuffer: async () => ficheiro.buffer } : { ok: false, status: 404, json: async () => ({}), text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) })) as any;
  D.limparLinhasVistas();
  const { DepartureEngine } = await import('../src/server/departureEngine');
  const r = await DepartureEngine.nextDepartures({ id: 'unir:gon:1', name: 'Souto', lat: 41.14, lon: -8.53, operators: ['UNIR'], modes: ['Autocarro'], lines: [], member_stop_ids: ['unir:gon:1'], feed_ids: ['unir'] } as any, new Date(), 10);
  const hoje = r.departures.filter((d) => d.dep_epoch_secs < E0 + 3000).map((d) => [d.headsign.slice(-1), d.state, d.sem_sinal || false]);
  assert.deepEqual(hoje, [['1', 'TEMPO REAL', false], ['5', 'PROGRAMADO', false], ['3', 'PROGRAMADO', false], ['4', 'PROGRAMADO', false]]);
  assert.equal(r.departures[0].realtime_epoch_secs, E0 + 180);
  assert.equal(r.departures[0].delay_seconds, 480);
  assert.equal(r.ja_passaram?.length, 1);
  const { juntarPartidasUnir } = await import('../src/services/unirAmp');
  const [linha, hora, paragem] = r.ja_passaram![0].split('|');
  assert.deepEqual(juntarPartidasUnir([], [{ lineCode: linha, scheduledTime: hora, unirParagem: paragem }], r.ja_passaram), [], 'o horário da AMP não o volta a pôr');
});

test('cobertura de GPS medida pelo horário: uma linha sem leituras não conta como tendo sinal', { skip: s0 < 3600 * 2 || s0 > 3600 * 22 }, async () => {
  const { registarAmostras } = await import('../src/server/atrasosMedidos');
  const ontem = agora.minus({ days: 1 });
  registarAmostras(Array.from({ length: 20 }, () => ({ feed: 'unirh', linha: 'unirh:8013', atrasoS: 60 })), ontem);
  D.limparLinhasVistas();
  const { medirCobertura } = await import('../src/server/coberturaGps');
  await medirCobertura(agora, [['unirh', 'unir']]);
  assert.equal(D.linhaDaSinal('unir', '8013'), true);
  D.anotarLinhas('unir', {}, ['9001']);
  assert.equal(D.linhaDaSinal('unir', '9001'), false);
});

test('STCP: autocarro que já devia andar e o ficheiro da rede não tem vem marcado; na 605 (quase nunca dá sinal) não', async () => {
  const S = await import('../src/server/stcpViagens.ts');
  assert.ok(S.comPosicao);
  const { getDatabase } = await import('../src/server/db/gtfsDatabase');
  const db = getDatabase();
  const T: Array<[string, string]> = [['305_a', '305'], ['605_a', '605'], ['305_b', '305']];
  for (const [t, l] of T) { db.prepare("INSERT INTO trips (trip_id, feed_id, route_id, service_id) VALUES (?,'stcp',?,'s')").run(`stcp:${t}`, `stcp:${l}`); }
  const base = Math.floor(s0);
  const saida: Record<string, number> = { '305_a': base - 900, '605_a': base - 900, '305_b': base - 60 };
  for (const [t] of T) [[1, saida[t]], [5, base + 300], [9, base + 900]].forEach(([q, x]) => db.prepare("INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type) VALUES ('stcp',?,?,?,?,?,0)").run(`stcp:${t}`, `stcp:P${q}`, x, x, q));
  const ficheiro = new Uint8Array([...cB(1, [...cT(1, '2.0'), ...cV(3, Math.floor(Date.now() / 1000))]), ...viagem('200_x', [[4, E0 + 100], [5, E0 + 200]])]);
  process.env.STCP_APP_ID = 'x'; process.env.STCP_API_KEY = 'x';
  globalThis.fetch = (async (u: any) => (/tripupdates/.test(String(u)) ? { ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => ficheiro.buffer } : { ok: false, status: 404, headers: new Headers(), json: async () => ({}), text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) })) as any;
  D.limparLinhasVistas();
  D.definirCobertura('stcp', new Map([['305', 0.9], ['605', 0.15]]));
  const { RealtimeEngine } = await import('../src/server/realtimeEngine');
  const deps = T.map(([t, l]) => ({ feed_id: 'stcp', stop_id: 'stcp:P5', trip_id: `stcp:${t}`, route_id: `stcp:${l}`, route_short_name: l, route_long_name: '', route_type: 3, route_color: '', headsign: 'X', operator_name: 'STCP', scheduled_time: '10:00', scheduled_time_iso: '', scheduled_seconds: base + 300, dep_epoch_secs: E0 + 300, stop_sequence: 5, state: 'PROGRAMADO', state_reason: '', is_realtime: false, display_text: '' })) as any[];
  const r = await RealtimeEngine.mergeRealtimeData(deps, { id: 'stcp:P5', name: 'P', lat: 41, lon: -8, operators: [], modes: [], lines: [], member_stop_ids: ['stcp:P5'], feed_ids: ['stcp'] } as any, E0);
  assert.deepEqual(r.filter((d) => T.some(([t]) => d.trip_id === `stcp:${t}`)).map((d) => [d.trip_id, d.sem_sinal || false]), [['stcp:305_a', true], ['stcp:605_a', false], ['stcp:305_b', false]]);
});
