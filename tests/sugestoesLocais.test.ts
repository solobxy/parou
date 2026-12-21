import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { definirBaseParaTestes } from '../src/server/db/gtfsDatabase.ts';
import { procurarLocais, _teste as testeLocais } from '../src/server/pesquisaLocais.ts';
import { _teste as testeParagens } from '../src/server/pesquisaParagens.ts';
import { sugestoesLocais, searchDestinationSuggestions, cacheControlDestinos } from '../src/server/pertoEngine.ts';
import { _teste as testeMoradas } from '../src/server/moradasPortugal.ts';

/** 17 moradas portuguesas típicas, com número de porta, abreviatura ou código postal */
const MORADAS_TESTE: Array<{ q: string; espera: RegExp }> = [
  { q: 'Rua de Santa Catarina 112, Porto', espera: /Santa Catarina/i },
  { q: 'Av. da Boavista 1430, Porto', espera: /Boavista/i },
  { q: 'Rua Augusta 200, Lisboa', espera: /Augusta/i },
  { q: 'Rua de Egas Moniz 49 Porto 4050-236', espera: /Egas Moniz/i },
  { q: 'R. de Santa Catarina 112, Porto', espera: /Santa Catarina/i },
  { q: 'Avenida da Liberdade 110, Lisboa', espera: /Liberdade/i },
  { q: 'Praça do Comércio 1, Lisboa', espera: /Com[eé]rcio/i },
  { q: 'Avenida 25 de Abril 50, Lisboa', espera: /25 de Abril/i },
  { q: 'Rua Garrett 73, Lisboa', espera: /Garrett/i },
  { q: 'Tv. de Cedofeita 20, Porto', espera: /Cedofeita/i },
  { q: 'Rua da Constituição 1234, Porto', espera: /Constitui/i },
  { q: 'Largo do Carmo 12, Lisboa', espera: /Carmo/i },
  { q: 'Calç. da Estrela 80, Lisboa', espera: /Estrela/i },
  { q: 'Av. dos Aliados 100, Porto', espera: /Aliados/i },
  { q: 'Rua de Cedofeita 50 2º Esq, Porto', espera: /Cedofeita/i },
  { q: 'Rua 5 de Outubro 30, Porto', espera: /5 de Outubro/i },
  { q: 'Alameda das Linhas de Torres 200, Lisboa', espera: /Linhas de Torres/i },
];

const LOCAIS: Array<{ nome: string; cat: string; sitio: string; lat: number; lon: number }> = [
  { nome: 'Rua de Santa Catarina', cat: 'rua', sitio: 'Porto', lat: 41.1476, lon: -8.6065 },
  { nome: 'Avenida da Boavista', cat: 'rua', sitio: 'Porto', lat: 41.1580, lon: -8.6290 },
  { nome: 'Rua Augusta', cat: 'rua', sitio: 'Lisboa', lat: 38.7100, lon: -9.1370 },
  { nome: 'Rua de Egas Moniz', cat: 'rua', sitio: 'Porto', lat: 41.1623, lon: -8.6174 },
  { nome: 'Avenida da Liberdade', cat: 'rua', sitio: 'Lisboa', lat: 38.7200, lon: -9.1450 },
  { nome: 'Praça do Comércio', cat: 'praca', sitio: 'Lisboa', lat: 38.7075, lon: -9.1365 },
  { nome: 'Avenida 25 de Abril', cat: 'rua', sitio: 'Lisboa', lat: 38.7000, lon: -9.1780 },
  { nome: 'Rua Garrett', cat: 'rua', sitio: 'Lisboa', lat: 38.7105, lon: -9.1420 },
  { nome: 'Travessa de Cedofeita', cat: 'rua', sitio: 'Porto', lat: 41.1500, lon: -8.6160 },
  { nome: 'Rua da Constituição', cat: 'rua', sitio: 'Porto', lat: 41.1570, lon: -8.6100 },
  { nome: 'Largo do Carmo', cat: 'praca', sitio: 'Lisboa', lat: 38.7120, lon: -9.1405 },
  { nome: 'Calçada da Estrela', cat: 'rua', sitio: 'Lisboa', lat: 38.7135, lon: -9.1600 },
  { nome: 'Avenida dos Aliados', cat: 'rua', sitio: 'Porto', lat: 41.1485, lon: -8.6109 },
  { nome: 'Rua de Cedofeita', cat: 'rua', sitio: 'Porto', lat: 41.1510, lon: -8.6170 },
  { nome: 'Rua 5 de Outubro', cat: 'rua', sitio: 'Porto', lat: 41.1550, lon: -8.6295 },
  { nome: 'Alameda das Linhas de Torres', cat: 'rua', sitio: 'Lisboa', lat: 38.7600, lon: -9.1600 },
  { nome: 'Rua de Santa Catarina', cat: 'rua', sitio: 'Braga', lat: 41.5500, lon: -8.4200 },
];

function abrirBase(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE stops (
      stop_id TEXT PRIMARY KEY, feed_id TEXT NOT NULL, stop_name TEXT NOT NULL,
      stop_lat REAL, stop_lon REAL, zone_id TEXT, parent_station TEXT, location_type INTEGER DEFAULT 0
    );
    CREATE TABLE feeds (
      id TEXT PRIMARY KEY, operator_name TEXT NOT NULL, mode TEXT NOT NULL, feed_type TEXT NOT NULL,
      source_origin TEXT NOT NULL, url TEXT NOT NULL, latest_url TEXT, license_url TEXT, auth_type TEXT,
      auth_key TEXT, etag TEXT, last_modified TEXT, status TEXT NOT NULL, progress TEXT,
      lines_count INTEGER DEFAULT 0, stops_count INTEGER DEFAULT 0, trips_count INTEGER DEFAULT 0,
      valid_from TEXT, valid_until TEXT, realtime_entities TEXT DEFAULT 'Nenhum',
      last_ok TEXT, last_error TEXT, last_fetch_at TEXT
    );
    CREATE TABLE locais (
      id INTEGER PRIMARY KEY, nome TEXT, cat TEXT, sitio TEXT, lat REAL, lon REAL, imp REAL, alt TEXT
    );
    CREATE VIRTUAL TABLE locais_fts USING fts5(nome, sitio, alt);
  `);
  const ins = db.prepare('INSERT INTO locais (id, nome, cat, sitio, lat, lon, imp, alt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const fts = db.prepare('INSERT INTO locais_fts (rowid, nome, sitio, alt) VALUES (?, ?, ?, ?)');
  LOCAIS.forEach((l, i) => {
    const id = i + 1;
    ins.run(id, l.nome, l.cat, l.sitio, l.lat, l.lon, 0.7, '');
    fts.run(id, l.nome, l.sitio, '');
  });
  return db;
}

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('sugestoesLocais com ruas locais', () => {
  let db: DatabaseSync;
  const fetchOriginal = globalThis.fetch;

  before(() => {
    db = abrirBase();
    definirBaseParaTestes(db);
    testeLocais.limpar();
    testeParagens.limpar();
  });

  after(() => {
    definirBaseParaTestes(null);
    try { db.close(); } catch { /* já fechada */ }
    globalThis.fetch = fetchOriginal;
    testeMoradas.limpar();
  });

  beforeEach(() => {
    testeMoradas.limpar();
    testeMoradas.definirEspacoNominatim(0);
    testeLocais.limpar();
    testeParagens.limpar();
    definirBaseParaTestes(db);
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.GEOAPIFY_API_KEY;
    delete process.env.ARCGIS_API_KEY;
  });

  it('encontra a rua local mesmo com número de porta', () => {
    const r = procurarLocais('Rua de Santa Catarina 112, Porto');
    assert.ok(r.length >= 1);
    assert.match(r[0].nome, /Santa Catarina/i);
    assert.equal(r[0].sitio, 'Porto');
    assert.equal(r[0].numeroPedido, '112');
  });

  it('as 17 moradas devolvem pelo menos um resultado certo mesmo com Photon e Nominatim a 429/503', async () => {
    testeMoradas.definirFetch(async (url) => {
      const u = String(url);
      if (u.includes('photon.komoot.io')) return jsonRes(429, { error: 'too many' });
      if (u.includes('nominatim.openstreetmap.org')) return jsonRes(503, { error: 'unavailable' });
      if (u.includes('geoapi.pt')) return jsonRes(503, { error: 'unavailable' });
      return jsonRes(500, {});
    });

    for (const caso of MORADAS_TESTE) {
      const res = await sugestoesLocais(caso.q, 41.15, -8.61, 8);
      assert.ok(res.length >= 1, `${caso.q} devolveu 0 resultados`);
      const texto = res.map((s) => `${s.title} ${s.subtitle} ${s.place || ''}`).join(' | ');
      assert.match(texto, caso.espera, `${caso.q} → ${texto}`);
    }
  });

  it('GET /api/transit/destinations usa Cache-Control: no-store quando a lista vem vazia', async () => {
    testeMoradas.definirFetch(async () => jsonRes(429, {}));
    const app = express();
    app.get('/api/transit/destinations', async (req, res) => {
      const q = String(req.query.q || '').slice(0, 100);
      const suggestions = await searchDestinationSuggestions(q);
      res.setHeader('Cache-Control', cacheControlDestinos(suggestions.length));
      res.json({ suggestions, total: suggestions.length });
    });
    const servidor = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = servidor.address();
      const porto = typeof addr === 'object' && addr ? addr.port : 0;
      const vazio = await fetch(`http://127.0.0.1:${porto}/api/transit/destinations?q=zzzxxyyqqq`);
      assert.equal(vazio.headers.get('Cache-Control'), 'no-store');
      const corpoVazio = await vazio.json() as { suggestions: unknown[] };
      assert.equal(corpoVazio.suggestions.length, 0);

      const cheio = await fetch(`http://127.0.0.1:${porto}/api/transit/destinations?q=${encodeURIComponent('Rua Augusta 200, Lisboa')}`);
      const corpoCheio = await cheio.json() as { suggestions: unknown[] };
      assert.ok(corpoCheio.suggestions.length >= 1);
      assert.equal(cheio.headers.get('Cache-Control'), 'private, max-age=300');
    } finally {
      await new Promise<void>((resolve, reject) => servidor.close((err) => err ? reject(err) : resolve()));
    }
  });
});
