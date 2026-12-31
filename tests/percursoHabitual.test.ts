import test from 'node:test';
import assert from 'node:assert/strict';
import { escolherPercurso } from '../src/server/percursoHabitual';

const p = (paragens: string, viagens: number) => ({ paragens: paragens.split(' '), viagens, exemplo: `${paragens}#${viagens}` });

test('Seixal: 2 barcos de sábado pelo Barreiro não mandam no percurso', () => {
  const r = escolherPercurso([p('CaisSodre Seixal Barreiro CaisSodre', 2), p('CaisSodre Barreiro Seixal CaisSodre', 1), p('Seixal Barreiro', 1), p('Seixal CaisSodre', 49)]);
  assert.deepEqual(r?.paragens, ['Seixal', 'CaisSodre']);
});

test('a rápida com 4 paragens ganha às 3 viagens que param em todas', () => {
  const r = escolherPercurso([p('A B C D', 172), p('A a1 a2 a3 a4 a5 a6 B b1 b2 b3 C c1 c2 D', 3)]);
  assert.equal(r?.paragens.length, 4);
});

test('um prolongamento feito só por algumas viagens continua à vista', () => {
  const r = escolherPercurso([p('A B C D E F G H I J', 90), p('A B C D E F G H I J K L', 10)]);
  assert.equal(r?.paragens.length, 12);
});

test('metade das viagens começa mais à frente: fica o percurso inteiro', () => {
  const r = escolherPercurso([p('A B C D E F', 20), p('C D E F', 20)]);
  assert.equal(r?.paragens.length, 6);
});

test('um só percurso, ou nenhum', () => {
  assert.equal(escolherPercurso([p('A B', 3)])?.viagens, 3);
  assert.equal(escolherPercurso([]), undefined);
});

test('na base: a página do Seixal mostra Seixal – Cais do Sodré e o destino certo', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { viagemHabitual } = await import('../src/server/percursoHabitual');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE trips (trip_id TEXT, route_id TEXT, direction_id INTEGER, trip_headsign TEXT); CREATE TABLE stop_times (trip_id TEXT, stop_id TEXT, stop_sequence INTEGER)');
  const viagem = (id: string, destino: string, paragens: string[]) => {
    db.prepare('INSERT INTO trips VALUES (?,?,?,?)').run(id, 'SX', 0, destino);
    paragens.forEach((p, i) => db.prepare('INSERT INTO stop_times VALUES (?,?,?)').run(id, p, i + 1));
  };
  viagem('s1', 'Barreiro', ['cais', 'seixal', 'barreiro', 'cais']);
  for (let i = 0; i < 12; i++) viagem(`u${i}`, 'Cais do Sodré', ['seixal', 'cais']);
  assert.equal(viagemHabitual(db as any, 'SX', 0)?.trip_headsign, 'Cais do Sodré');
  assert.equal(viagemHabitual(db as any, 'nenhuma', 0), undefined);
  db.exec('DELETE FROM trips');
  assert.equal(viagemHabitual(db as any, 'SX', 0)?.trip_headsign, 'Cais do Sodré', 'a segunda vez não volta a ler a base');
});
