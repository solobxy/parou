import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { greveDaPartida, estadoDaGreve } from '../src/server/grevesPartidas';

// 1/1/2027: só andavam a Linha D (até Santo Ovídio) e o tronco comum (Senhora da Hora – Campanhã). A Trindade está nos dois:
// o E para o Aeroporto aparecia «de 20 em 20 min» sem dizer que acabava na Senhora da Hora.
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE stops (stop_id TEXT, feed_id TEXT, stop_name TEXT); CREATE TABLE stop_times (trip_id TEXT, stop_id TEXT, stop_sequence INTEGER)');
const viagens: Record<string, string[]> = {
  eIda: ['Estádio do Dragão', 'Campanhã', 'Bolhão', 'Trindade', 'Lapa', 'Casa da Música', 'Senhora da Hora', 'Fonte do Cuco', 'Aeroporto'],
  eVolta: ['Aeroporto', 'Fonte do Cuco', 'Senhora da Hora', 'Casa da Música', 'Lapa', 'Trindade', 'Bolhão', 'Campanhã', 'Estádio do Dragão'],
  cCurta: ['Trindade', 'Bolhão', 'Campanhã'],
  dSul: ['Hospital São João', 'Faria Guimarães', 'Trindade', 'Aliados', 'Santo Ovídio', "Vila d'Este"],
  dNorte: ["Vila d'Este", 'Santo Ovídio', 'Aliados', 'Trindade', 'Faria Guimarães', 'Hospital São João'],
};
const ids = new Map<string, string>();
for (const [trip, nomes] of Object.entries(viagens)) nomes.forEach((n, i) => {
  if (!ids.has(n)) { ids.set(n, `s${ids.size}`); db.prepare('INSERT INTO stops VALUES (?,?,?)').run(ids.get(n)!, 'metro_porto', n); }
  db.prepare('INSERT INTO stop_times VALUES (?,?,?)').run(trip, ids.get(n)!, i);
});
const ms = Date.parse('2027-01-01T13:00:00Z');
const aviso: any = {
  operador: 'Metro do Porto', titulo: 'Greve', url: 'x', inicioMs: Date.parse('2026-12-31T00:00:00Z'), fimMs: Date.parse('2027-01-01T23:59:59Z'), dias: [],
  servico: {
    linhas: ['amarela'], trocos: [['hospital sao joao', 'santo ovidio'], ['senhora da hora', 'estadio do dragao']],
    porDia: { '2027-01-01': { horas: [540, 1200], frequencia: '20 min', trocos: [['hospital sao joao', 'santo ovidio'], ['senhora da hora', 'campanha']] } },
  },
};
const ver = (trip: string, linha: string, paragem: string) => estadoDaGreve(greveDaPartida(db, { feed: 'metro_porto', partidaMs: ms, trip, linha, paragem }, [aviso]), ms);

test('na Trindade (Linha D e tronco comum), cada metro diz até onde vai', () => {
  assert.equal(ver('eIda', 'E', 'Trindade')?.estado, 'reduzido');
  assert.equal(ver('eIda', 'E', 'Trindade')?.ate, 'Senhora da Hora');
  assert.equal(ver('eVolta', 'E', 'Trindade')?.ate, 'Campanhã');
  assert.equal(ver('dSul', 'D', 'Trindade')?.ate, 'Santo Ovídio');
});
test('quem fica todo dentro do que funciona não leva «até»', () => {
  assert.equal(ver('dNorte', 'D', 'Trindade')?.ate, undefined);
  assert.equal(ver('dNorte', 'D', 'Trindade')?.estado, 'reduzido');
  assert.equal(ver('cCurta', 'C', 'Trindade')?.ate, undefined);
  assert.equal(ver('cCurta', 'C', 'Trindade')?.estado, 'reduzido');
});
test('fora do que funciona não há metro', () => {
  assert.equal(ver('eIda', 'E', 'Senhora da Hora')?.estado, 'sem-servico');
  assert.equal(ver('eIda', 'E', 'Campanhã')?.ate, 'Senhora da Hora');
});
