/**
 * Testes determinísticos do planeador (sem rede): aeroportos, RAPTOR, madrugada e calendário.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-edge-'));
process.env.PAROU_DATA_DIR = tmp;

function distM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000, p = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * p) / 2) ** 2 + Math.cos(aLat * p) * Math.cos(bLat * p) * Math.sin(((bLon - aLon) * p) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function abrirEscrita(): DatabaseSync {
  const db = new DatabaseSync(path.join(tmp, 'gtfs.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  return db;
}

function garantirEsquema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS feeds (id TEXT PRIMARY KEY, operator_name TEXT, mode TEXT, feed_type TEXT, source_origin TEXT, url TEXT, status TEXT);
    CREATE TABLE IF NOT EXISTS stops (stop_id TEXT PRIMARY KEY, feed_id TEXT, stop_name TEXT, stop_lat REAL, stop_lon REAL, location_type INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS routes (route_id TEXT PRIMARY KEY, feed_id TEXT, route_short_name TEXT, route_long_name TEXT, route_type INTEGER);
    CREATE TABLE IF NOT EXISTS trips (trip_id TEXT PRIMARY KEY, feed_id TEXT, route_id TEXT, service_id TEXT, trip_headsign TEXT);
    CREATE TABLE IF NOT EXISTS stop_times (id INTEGER PRIMARY KEY AUTOINCREMENT, feed_id TEXT, trip_id TEXT, stop_id TEXT, arrival_secs INTEGER, departure_secs INTEGER, stop_sequence INTEGER, pickup_type INTEGER DEFAULT 0, drop_off_type INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS calendar (feed_id TEXT, service_id TEXT, monday INTEGER, tuesday INTEGER, wednesday INTEGER, thursday INTEGER, friday INTEGER, saturday INTEGER, sunday INTEGER, start_date TEXT, end_date TEXT, PRIMARY KEY (feed_id, service_id));
    CREATE TABLE IF NOT EXISTS calendar_dates (feed_id TEXT, service_id TEXT, date TEXT, exception_type INTEGER, PRIMARY KEY (feed_id, service_id, date));
    CREATE TABLE IF NOT EXISTS frequencies (id INTEGER PRIMARY KEY AUTOINCREMENT, feed_id TEXT, trip_id TEXT, start_time_secs INTEGER, end_time_secs INTEGER, headway_secs INTEGER, exact_times INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS locais (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, cat TEXT NOT NULL, sitio TEXT, lat REAL NOT NULL, lon REAL NOT NULL, imp REAL NOT NULL, alt TEXT);
    CREATE VIRTUAL TABLE IF NOT EXISTS locais_fts USING fts5(texto, content='', columnsize=0, detail='none', tokenize='unicode61 remove_diacritics 2');
  `);
}

describe('planeador edge cases', () => {
  before(() => {
    const db = abrirEscrita();
    garantirEsquema(db);
    db.close();
  });
  after(() => {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* tmp */ }
  });

  it('ancora POIs de aeroporto no terminal (Porto, Lisboa, Faro) a menos de 50 m', async () => {
    const { ancorarPoiAeroporto, procurarLocais, _teste } = await import('../src/server/pesquisaLocais.ts');
    const { AEROPORTOS } = await import('../src/seo/aeroportos.ts');
    const { _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase.ts');
    _fecharDbParaTeste();
    _teste.limpar();

    const pois = [
      { id: 159, nome: 'Aeroporto Francisco Sá Carneiro', cat: 'aeroporto', sitio: 'Vila do Conde', lat: 41.262643, lon: -8.688533, imp: 0.995, alt: 'Aeroporto do Porto|Porto Airport|Aeroporto de Pedras Rubras' },
      { id: 2, nome: 'Aeroporto Humberto Delgado', cat: 'aeroporto', sitio: 'Loures', lat: 38.78953, lon: -9.138408, imp: 1, alt: 'Aeroporto de Lisboa|Lisbon Airport' },
      { id: 160, nome: 'Aeroporto Gago Coutinho', cat: 'aeroporto', sitio: 'Faro', lat: 37.01219, lon: -7.960851, imp: 0.99, alt: 'Aeroporto Internacional de Faro|Faro Airport' },
    ];
    const db = abrirEscrita();
    garantirEsquema(db);
    for (const p of pois) {
      db.prepare('INSERT OR REPLACE INTO locais (id, nome, cat, sitio, lat, lon, imp, alt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(p.id, p.nome, p.cat, p.sitio, p.lat, p.lon, p.imp, p.alt);
      db.prepare('INSERT INTO locais_fts(rowid, texto) VALUES (?, ?)').run(p.id, `${p.nome} ${p.alt} ${p.sitio}`);
    }
    db.close();
    _fecharDbParaTeste();
    _teste.limpar();

    for (const slug of ['porto', 'lisboa', 'faro'] as const) {
      const a = AEROPORTOS.find((x) => x.slug === slug)!;
      const snap = ancorarPoiAeroporto(pois.find((p) => p.nome === a.nomeOficial || p.alt.includes(a.nome))!);
      assert.ok(distM(snap.lat, snap.lon, a.lat, a.lon) < 50, `${slug} snap ${distM(snap.lat, snap.lon, a.lat, a.lon)} m`);
    }

    const porto = procurarLocais('aeroporto porto', 41.15, -8.61, 5).find((x) => x.cat === 'aeroporto');
    const lisboa = procurarLocais('aeroporto lisboa', 38.72, -9.14, 5).find((x) => x.cat === 'aeroporto');
    const faro = procurarLocais('aeroporto faro', 37.02, -7.93, 5).find((x) => x.cat === 'aeroporto');
    const portoA = AEROPORTOS.find((x) => x.slug === 'porto')!;
    const lisboaA = AEROPORTOS.find((x) => x.slug === 'lisboa')!;
    const faroA = AEROPORTOS.find((x) => x.slug === 'faro')!;
    assert.ok(porto && distM(porto.lat, porto.lon, portoA.lat, portoA.lon) < 50);
    assert.ok(lisboa && distM(lisboa.lat, lisboa.lon, lisboaA.lat, lisboaA.lon) < 50);
    assert.ok(faro && distM(faro.lat, faro.lon, faroA.lat, faroA.lon) < 50);
  });

  it('RAIO_LONGE: diferença de conjuntos dispara mesmo com O.length > 30', async () => {
    const { haParagensNovas, juntarParagensNovas } = await import('../src/server/planeador.ts');
    const O = Array.from({ length: 31 }, (_, i) => ({ id: `o${i}` }));
    const O2 = Array.from({ length: 30 }, (_, i) => ({ id: i < 25 ? `o${i}` : `n${i}` }));
    assert.equal(O2.length > O.length, false);
    assert.equal(haParagensNovas(O, O2), true);
    const juntas = juntarParagensNovas(O, O2);
    assert.ok(juntas.length > O.length);
    assert.ok(juntas.some((p) => p.id === 'n25'));
    assert.equal(juntas.filter((p) => p.id.startsWith('o')).length, 31);
  });

  it('inclui ontem antes das 7:00 e amanhã a partir das 21:00', async () => {
    const { incluiOntemNoPlaneador, incluiAmanhaNoPlaneador } = await import('../src/server/planeador.ts');
    assert.equal(incluiOntemNoPlaneador(5 * 3600), true);
    assert.equal(incluiOntemNoPlaneador(6 * 3600 + 59 * 60), true);
    assert.equal(incluiOntemNoPlaneador(7 * 3600), false);
    assert.equal(incluiAmanhaNoPlaneador(21 * 3600), true);
    assert.equal(incluiAmanhaNoPlaneador(20 * 3600 + 59 * 60), false);
  });

  it('RAPTOR multi-dia: 24:15 de ontem liga ao 00:30 de hoje', async () => {
    const { procurar } = await import('../src/server/planeadorIndice.ts');
    const ix = indiceSintetico([
      padrao('metro', 'm1', [0, 1], [[24 * 3600 + 15 * 60, 24 * 3600 + 40 * 60]], 'ontem'),
      padrao('stcp', '3M', [1, 2], [[50 * 60, 70 * 60]], 'hoje'),
    ]);
    const ativoHoje = (feed: string) => new Set(feed === 'stcp' ? ['hoje'] : []);
    const ativoOntem = (feed: string) => new Set(feed === 'metro' ? ['ontem'] : []);
    const js = procurar(ix, {
      origens: [{ stop: 0, t: 10 * 60 }],
      destinos: new Map([[2, 0]]),
      ativo: ativoHoje,
      dias: [{ desvio: 0, ativo: ativoHoje }, { desvio: 86400, ativo: ativoOntem }],
      maxK: 3,
      limiteSaida: 3 * 3600,
      orcamentoMs: 2000,
    });
    assert.ok(js.length >= 1, 'devia haver percurso com transbordo depois da meia-noite');
    assert.equal(js[0].rides.length, 2);
    assert.equal(js[0].rides[0].desvio, 86400);
  });

  it('chegada a pé ao destino não poda a viagem direta da ronda seguinte', async () => {
    const { procurar } = await import('../src/server/planeadorIndice.ts');
    // 0 origem, 1 destino, 2 paragem a ~80 m do destino
    const ix = indiceSintetico([
      padrao('bus', 'A', [0, 2], [[8 * 3600, 8 * 3600 + 10 * 60]], 's'),
      padrao('bus', 'B', [0, 1], [[8 * 3600 + 20 * 60, 8 * 3600 + 50 * 60]], 's'),
    ], [
      { id: 'a', lat: 41.15, lon: -8.61 },
      { id: 'd', lat: 41.1500, lon: -8.6100 },
      { id: 'n', lat: 41.1504, lon: -8.6100 },
    ]);
    const js = procurar(ix, {
      origens: [{ stop: 0, t: 8 * 3600 }],
      destinos: new Map([[1, 0]]),
      ativo: () => new Set(['s']),
      maxK: 3,
      limiteSaida: 12 * 3600,
      orcamentoMs: 2000,
    });
    assert.ok(js.some((j) => j.rides.length === 1 && ix.padroes[j.rides[0].pat].route === 'B'), 'a direta ao destino tem de aparecer');
  });

  it('limiteSaida não corta a 2.ª perna depois de 3 h', async () => {
    const { procurar } = await import('../src/server/planeadorIndice.ts');
    const ix = indiceSintetico([
      padrao('bus', 'L1', [0, 1], [[8 * 3600 + 10 * 60, 10 * 3600 + 50 * 60]], 's'),
      padrao('bus', 'L2', [1, 2], [[11 * 3600 + 20 * 60, 11 * 3600 + 40 * 60]], 's'),
    ]);
    const js = procurar(ix, {
      origens: [{ stop: 0, t: 8 * 3600 }],
      destinos: new Map([[2, 0]]),
      ativo: () => new Set(['s']),
      maxK: 3,
      limiteSaida: 8 * 3600 + 3 * 3600,
      orcamentoMs: 2000,
    });
    assert.ok(js.length >= 1, 'a 2.ª perna às 11:20 tem de caber quando k > 1');
    assert.equal(js[0].rides.length, 2);
  });

  it('drop_off_type = 1 impede sair nessa paragem', async () => {
    const { construirIndice, procurar } = await import('../src/server/planeadorIndice.ts');
    const { _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase.ts');
    _fecharDbParaTeste();
    const db = abrirEscrita();
    garantirEsquema(db);
    db.exec(`DELETE FROM stop_times; DELETE FROM trips; DELETE FROM stops; DELETE FROM routes;`);
    db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon, location_type) VALUES (?,?,?,?,?,0)').run('s0', 'f', 'A', 41.15, -8.61);
    db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon, location_type) VALUES (?,?,?,?,?,0)').run('s1', 'f', 'B', 41.16, -8.61);
    db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon, location_type) VALUES (?,?,?,?,?,0)').run('s2', 'f', 'C', 41.17, -8.61);
    db.prepare('INSERT INTO routes (route_id, feed_id, route_short_name, route_long_name, route_type) VALUES (?,?,?,?,?)').run('r', 'f', 'X', 'X', 3);
    db.prepare('INSERT INTO trips (trip_id, feed_id, route_id, service_id, trip_headsign) VALUES (?,?,?,?,?)').run('t', 'f', 'r', 's', 'C');
    const ins = db.prepare('INSERT INTO stop_times (feed_id, trip_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type, drop_off_type) VALUES (?,?,?,?,?,?,?,?)');
    ins.run('f', 't', 's0', 8 * 3600, 8 * 3600, 1, 0, 0);
    ins.run('f', 't', 's1', 8 * 3600 + 600, 8 * 3600 + 600, 2, 0, 1);
    ins.run('f', 't', 's2', 8 * 3600 + 1200, 8 * 3600 + 1200, 3, 0, 0);
    db.close();
    _fecharDbParaTeste();
    const dbR = new DatabaseSync(path.join(tmp, 'gtfs.db'), { readOnly: true });
    const ix = await construirIndice(dbR);
    dbR.close();
    const ateB = procurar(ix, {
      origens: [{ stop: ix.stopIdx.get('s0')!, t: 8 * 3600 }],
      destinos: new Map([[ix.stopIdx.get('s1')!, 0]]),
      ativo: () => new Set(['s']),
      maxK: 2, limiteSaida: 12 * 3600, orcamentoMs: 1000,
    });
    const ateC = procurar(ix, {
      origens: [{ stop: ix.stopIdx.get('s0')!, t: 8 * 3600 }],
      destinos: new Map([[ix.stopIdx.get('s2')!, 0]]),
      ativo: () => new Set(['s']),
      maxK: 2, limiteSaida: 12 * 3600, orcamentoMs: 1000,
    });
    assert.equal(ateB.length, 0, 'não se sai em drop_off_type=1');
    assert.ok(ateC.length >= 1, 'pode sair na paragem seguinte');
  });

  it('getActiveServiceIds recua para o último dia da mesma classe quando o calendário caduca', async () => {
    const { getActiveServiceIds, _fecharDbParaTeste } = await import('../src/server/db/gtfsDatabase.ts');
    _fecharDbParaTeste();
    const db = abrirEscrita();
    garantirEsquema(db);
    db.exec(`DELETE FROM calendar; DELETE FROM calendar_dates; DELETE FROM trips;`);
    db.prepare('INSERT INTO trips (trip_id, feed_id, route_id, service_id, trip_headsign) VALUES (?,?,?,?,?)').run('tx', 'exp', 'rx', 'UTEIS', 'X');
    db.prepare('INSERT INTO trips (trip_id, feed_id, route_id, service_id, trip_headsign) VALUES (?,?,?,?,?)').run('ts', 'exp', 'rx', 'SAB', 'X');
    db.prepare('INSERT INTO calendar VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('exp', 'UTEIS', 1, 1, 1, 1, 1, 0, 0, '20200106', '20200110');
    db.prepare('INSERT INTO calendar VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('exp', 'SAB', 0, 0, 0, 0, 0, 1, 0, '20200106', '20200111');
    db.close();
    _fecharDbParaTeste();
    // 2026-12-21 é segunda-feira; o calendário acabou em 2020
    const uteis = getActiveServiceIds('exp', '20261221', 'monday');
    assert.ok(uteis.has('UTEIS'), `esperava UTEIS, veio ${[...uteis]}`);
    const sab = getActiveServiceIds('exp', '20261219', 'saturday');
    assert.ok(sab.has('SAB'), `esperava SAB, veio ${[...sab]}`);
  });
});

function padrao(feed: string, route: string, stops: number[], horas: number[][], service: string) {
  const nS = stops.length, nT = horas.length;
  const dep = new Int32Array(nT * nS), arr = new Int32Array(nT * nS), seq = new Int32Array(nT * nS);
  horas.forEach((h, i) => {
    for (let j = 0; j < nS; j++) {
      dep[i * nS + j] = h[j]; arr[i * nS + j] = h[j]; seq[i * nS + j] = j + 1;
    }
  });
  return {
    feed, feedSaida: feed, route, routeIdx: [...route].reduce((a, c) => a + c.charCodeAt(0), route.length * 17), modo: 0,
    stops: Int32Array.from(stops), nT, dep, arr, seq,
    pick: new Uint8Array(nT * nS), drop: new Uint8Array(nT * nS),
    tripId: horas.map((_, i) => `${route}-${i}`), service: horas.map(() => service), headsign: horas.map(() => route),
  };
}

function indiceSintetico(padroes: any[], coords?: Array<{ id: string; lat: number; lon: number }>) {
  const n = coords?.length ?? Math.max(...padroes.flatMap((p) => Array.from(p.stops as Int32Array))) + 1;
  const stopId = coords ? coords.map((c) => c.id) : Array.from({ length: n }, (_, i) => `s${i}`);
  const stopIdx = new Map(stopId.map((id, i) => [id, i]));
  const lat = Float64Array.from(coords ? coords.map((c) => c.lat) : stopId.map((_, i) => 41.15 + i * 0.01));
  const lon = Float64Array.from(coords ? coords.map((c) => c.lon) : stopId.map(() => -8.61));
  const nStops = stopId.length;
  const psStart = new Int32Array(nStops + 1);
  for (const p of padroes) for (let j = 0; j < p.stops.length; j++) psStart[p.stops[j] + 1]++;
  for (let i = 0; i < nStops; i++) psStart[i + 1] += psStart[i];
  const cur = psStart.slice(0, nStops);
  let soma = 0; for (const p of padroes) soma += p.stops.length;
  const psPat = new Int32Array(soma), psPos = new Int32Array(soma);
  padroes.forEach((p, pi) => { for (let j = 0; j < p.stops.length; j++) { const s = p.stops[j]; const x = cur[s]++; psPat[x] = pi; psPos[x] = j; } });
  const grelha = new Map<number, number[]>();
  const celY = (la: number) => Math.floor(la / 0.003), celX = (lo: number) => Math.floor(lo / 0.004);
  const chave = (cy: number, cx: number) => (cy + 50000) * 200000 + (cx + 50000);
  for (let s = 0; s < nStops; s++) {
    const k = chave(celY(lat[s]), celX(lon[s]));
    const l = grelha.get(k); if (l) l.push(s); else grelha.set(k, [s]);
  }
  return {
    db: null, construidoEm: 0, stopId, stopIdx, lat, lon, padroes, psStart, psPat, psPos,
    grelha, grelhaS: grelha, viz: new Map(), vizS: new Map(), nRotas: padroes.length, estacao: new Uint8Array(nStops),
  };
}
