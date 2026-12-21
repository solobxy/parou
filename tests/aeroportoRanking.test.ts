/**
 * «Aeroporto do Porto» deve pôr Francisco Sá Carneiro à frente de Porto Santo
 * (e o mesmo para Lisboa e Faro, pelos nomes canónicos).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { definirBaseParaTestes } from '../src/server/db/gtfsDatabase.ts';
import { procurarLocais, _teste as testeLocais } from '../src/server/pesquisaLocais.ts';

const LOCAIS: Array<{ nome: string; cat: string; sitio: string; lat: number; lon: number; imp: number; alt: string }> = [
  { nome: 'Aeroporto Francisco Sá Carneiro', cat: 'aeroporto', sitio: 'Porto', lat: 41.2372, lon: -8.6699, imp: 0.95, alt: 'Aeroporto do Porto|Porto Airport' },
  { nome: 'Aeroporto do Porto Santo', cat: 'aeroporto', sitio: 'Porto Santo', lat: 33.0734, lon: -16.3500, imp: 0.7, alt: '' },
  { nome: 'Aeroporto Humberto Delgado', cat: 'aeroporto', sitio: 'Lisboa', lat: 38.7700, lon: -9.1290, imp: 0.96, alt: 'Aeroporto de Lisboa|Lisbon Airport' },
  { nome: 'Aeroporto de Lisboa Portela Parking', cat: 'aeroporto', sitio: 'Lisboa', lat: 38.7750, lon: -9.1350, imp: 0.2, alt: '' },
  { nome: 'Aeroporto Gago Coutinho', cat: 'aeroporto', sitio: 'Faro', lat: 37.0177, lon: -7.9692, imp: 0.9, alt: 'Aeroporto de Faro|Faro Airport' },
  { nome: 'Aeroporto de Faro Praia', cat: 'rua', sitio: 'Faro', lat: 37.0100, lon: -7.9300, imp: 0.3, alt: '' },
];

function abrirBase(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE locais (
      id INTEGER PRIMARY KEY, nome TEXT, cat TEXT, sitio TEXT, lat REAL, lon REAL, imp REAL, alt TEXT
    );
    CREATE VIRTUAL TABLE locais_fts USING fts5(nome, sitio, alt);
  `);
  const ins = db.prepare('INSERT INTO locais (id, nome, cat, sitio, lat, lon, imp, alt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const fts = db.prepare('INSERT INTO locais_fts (rowid, nome, sitio, alt) VALUES (?, ?, ?, ?)');
  LOCAIS.forEach((l, i) => {
    const id = i + 1;
    ins.run(id, l.nome, l.cat, l.sitio, l.lat, l.lon, l.imp, l.alt);
    fts.run(id, l.nome, l.sitio, l.alt);
  });
  return db;
}

describe('ranking dos aeroportos canónicos', () => {
  let db: DatabaseSync;

  before(() => {
    db = abrirBase();
    definirBaseParaTestes(db);
    testeLocais.limpar();
  });

  after(() => {
    definirBaseParaTestes(null);
    try { db.close(); } catch { /* já fechada */ }
  });

  beforeEach(() => {
    testeLocais.limpar();
    definirBaseParaTestes(db);
  });

  it('«Aeroporto do Porto» devolve Francisco Sá Carneiro antes de Porto Santo', () => {
    const r = procurarLocais('Aeroporto do Porto', 41.15, -8.61, 8);
    assert.ok(r.length >= 2, `poucos resultados: ${r.map((x) => x.nome).join(' | ')}`);
    const nomes = r.map((x) => x.nome);
    const iPorto = nomes.findIndex((n) => /Francisco Sá Carneiro/i.test(n));
    const iSanto = nomes.findIndex((n) => /Porto Santo/i.test(n));
    assert.ok(iPorto >= 0, `Francisco Sá Carneiro em falta: ${nomes.join(' | ')}`);
    assert.ok(iSanto >= 0, `Porto Santo em falta: ${nomes.join(' | ')}`);
    assert.ok(iPorto < iSanto, `ordem errada: ${nomes.join(' | ')}`);
    assert.equal(iPorto, 0);
  });

  it('«Aeroporto de Lisboa» devolve Humberto Delgado em primeiro', () => {
    const r = procurarLocais('Aeroporto de Lisboa', 38.72, -9.14, 8);
    assert.ok(r.length >= 1);
    assert.match(r[0].nome, /Humberto Delgado/i);
  });

  it('«Aeroporto de Faro» devolve Gago Coutinho em primeiro', () => {
    const r = procurarLocais('Aeroporto de Faro', 37.02, -7.93, 8);
    assert.ok(r.length >= 1);
    assert.match(r[0].nome, /Gago Coutinho/i);
  });
});
