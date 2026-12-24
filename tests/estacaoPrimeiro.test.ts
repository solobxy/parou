// Quem escreve o nome de uma estação quer a estação, não o meio do bairro ou da terra com o mesmo nome (pedido do Dinis: «Campanhã»).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { definirBaseParaTestes } from '../src/server/db/gtfsDatabase.ts';
import { _teste as testeLocais } from '../src/server/pesquisaLocais.ts';
import { _teste as testeParagens } from '../src/server/pesquisaParagens.ts';
import { _teste as testeMoradas } from '../src/server/moradasPortugal.ts';
import { sugestoesLocais } from '../src/server/pertoEngine.ts';

const PORTO: [number, number] = [41.15, -8.61];
const LOCAIS: Array<[string, string, string, number, number, number]> = [
  ['Campanhã', 'bairro', 'Porto', 41.1546, -8.5790, 0.6],
  ['Alfornelos', 'bairro', 'Amadora', 38.7606, -9.2050, 0.6],
  ['Aveiro', 'cidade', '', 40.6405, -8.6538, 1],
  ['Peso da Régua', 'cidade', '', 41.1626, -7.7890, 0.9],
  ['Casa da Música', 'atracao', 'Porto', 41.1589, -8.6307, 0.8],
  ['Canelas', 'vila', 'Vila Nova de Gaia', 41.0800, -8.6000, 0.7],
  ['Sintra', 'bairro', 'Porto', 41.1700, -8.6200, 0.3],
  ['Sintra', 'vila', '', 38.7970, -9.3900, 0.9],
  ['Porto', 'cidade', '', 41.1496, -8.6110, 1],
];
const PARAGENS: Array<[string, string, string, number, number]> = [
  ['metro_porto:1', 'metro_porto', 'Campanhã', 41.1505, -8.5860],
  ['cp:1', 'cp', 'Porto Campanhã', 41.1488, -8.5853],
  ['stcp:1', 'stcp', 'CAMPANHÃ', 41.1502, -8.5862],
  ['metro_lisboa:1', 'metro_lisboa', 'Alfornelos', 38.7605, -9.2047],
  ['cp:2', 'cp', 'Aveiro', 40.6436, -8.6410],
  ['cp:3', 'cp', 'Régua', 41.1560, -7.7830],
  ['metro_porto:2', 'metro_porto', 'Casa da Música', 41.1608, -8.6283],
  ['cp:4', 'cp', 'Canelas', 40.7300, -8.5700],
  ['cp:5', 'cp', 'Sintra', 38.7990, -9.3860],
  // Mais de 400 paragens de autocarro com o mesmo nome perto da pessoa não podem esconder a estação
  ...Array.from({ length: 450 }, (_, i) => [`stcp:a${i}`, 'stcp', `Rua de Aveiro ${i}`, 41.1 + i * 0.0002, -8.6] as [string, string, string, number, number]),
];

describe('a estação vem primeiro na pesquisa', () => {
  let db: DatabaseSync;
  before(() => {
    db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE stops (stop_id TEXT PRIMARY KEY, feed_id TEXT, stop_name TEXT, stop_lat REAL, stop_lon REAL, zone_id TEXT, parent_station TEXT, location_type INTEGER DEFAULT 0);
      CREATE TABLE feeds (id TEXT PRIMARY KEY, operator_name TEXT, mode TEXT, feed_type TEXT, source_origin TEXT, url TEXT, latest_url TEXT, license_url TEXT, auth_type TEXT,
        auth_key TEXT, etag TEXT, last_modified TEXT, status TEXT, progress TEXT, lines_count INTEGER, stops_count INTEGER, trips_count INTEGER, valid_from TEXT, valid_until TEXT,
        realtime_entities TEXT, last_ok TEXT, last_error TEXT, last_fetch_at TEXT);
      CREATE TABLE locais (id INTEGER PRIMARY KEY, nome TEXT, cat TEXT, sitio TEXT, lat REAL, lon REAL, imp REAL, alt TEXT);
      CREATE VIRTUAL TABLE locais_fts USING fts5(nome, sitio, alt);
      INSERT INTO feeds (id, operator_name, mode, status) VALUES ('metro_porto', 'Metro do Porto', 'Metro', 'ok'), ('metro_lisboa', 'Metro de Lisboa', 'Metro', 'ok'),
        ('cp', 'CP – Comboios de Portugal', 'Comboio', 'ok'), ('stcp', 'STCP', 'Autocarro', 'ok');
    `);
    LOCAIS.forEach(([nome, cat, sitio, lat, lon, imp], i) => {
      db.prepare('INSERT INTO locais VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(i + 1, nome, cat, sitio, lat, lon, imp, '');
      db.prepare('INSERT INTO locais_fts (rowid, nome, sitio, alt) VALUES (?, ?, ?, ?)').run(i + 1, nome, sitio, '');
    });
    for (const [id, feed, nome, lat, lon] of PARAGENS) db.prepare('INSERT INTO stops (stop_id, feed_id, stop_name, stop_lat, stop_lon) VALUES (?, ?, ?, ?, ?)').run(id, feed, nome, lat, lon);
    testeLocais.limpar(); testeParagens.limpar(); testeMoradas.limpar();
    testeMoradas.definirFetch(async () => new Response('{}', { status: 503 }));
    definirBaseParaTestes(db);
  });
  after(() => { definirBaseParaTestes(null); db.close(); testeMoradas.limpar(); testeLocais.limpar(); testeParagens.limpar(); });

  const lista = async (q: string, pos?: [number, number]) => (await sugestoesLocais(q, pos?.[0], pos?.[1])).map((s) => `${s.title}|${s.category}`);

  for (const [escrito, nome] of [['Campan', 'Campanhã'], ['Campanhã', 'Campanhã'], ['Alfornelos', 'Alfornelos'], ['Aveiro', 'Aveiro'], ['Aveir', 'Aveiro'], ['Régua', 'Régua']]) {
    it(`«${escrito}» dá a estação primeiro, com e sem localização`, async () => {
      for (const pos of [undefined, PORTO]) assert.equal((await lista(escrito, pos))[0], `${nome}|estacao`);
    });
  }

  it('metro, comboio e autocarro da mesma estação ficam numa só linha', async () => {
    const r = await sugestoesLocais('Campanhã', ...PORTO);
    assert.equal(r.filter((s) => s.category === 'estacao').length, 1);
    for (const op of ['Metro do Porto', 'CP', 'STCP']) assert.ok(r[0].place!.split(' · ').includes(op), r[0].place);
    assert.equal((await lista('Porto Campanhã', PORTO))[0], 'Porto Campanhã|estacao');
  });

  it('a cidade continua logo a seguir à estação', async () => {
    assert.equal((await lista('Aveiro', PORTO))[1], 'Aveiro|cidade');
    assert.equal((await lista('Porto', PORTO))[0], 'Porto|cidade');
  });

  it('num local com porta própria, o local fica primeiro e a estação logo a seguir', async () => {
    assert.deepEqual((await lista('Casa da Música', PORTO)).slice(0, 2), ['Casa da Música|atracao', 'Casa da Música|estacao']);
  });

  it('uma vila ao lado da pessoa ganha a uma estação longe; um bairro pequeno não ganha à estação de Sintra', async () => {
    assert.equal((await lista('Canelas', PORTO))[0], 'Canelas|vila');
    assert.equal((await lista('Sintra', PORTO))[0], 'Sintra|estacao');
  });
});
