import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { construirIndice, prepararVizinhos, procurar, procurarPassos, mesasGuardadas, aprenderTransbordo } from '../src/server/planeadorIndice';

/** Uma cidade com duas linhas que se cruzam a pé, e a mesma cidade ligada a outra a 400 km por uma linha comprida */
function base() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE stops(stop_id, feed_id, stop_name, stop_lat, stop_lon, location_type);
    CREATE TABLE routes(route_id, feed_id, route_short_name, route_long_name, route_type, route_color);
    CREATE TABLE trips(trip_id, feed_id, route_id, service_id, trip_headsign, direction_id);
    CREATE TABLE stop_times(id INTEGER PRIMARY KEY, trip_id, feed_id, stop_id, arrival_secs, departure_secs, stop_sequence, pickup_type, drop_off_type);
    CREATE TABLE stop_routes(stop_id, route_id, feed_id, seq);`);
  const p = (id: string, la: number, lo: number) => db.prepare('INSERT INTO stops VALUES(?,?,?,?,?,0)').run(id, 'f', id, la, lo);
  p('A', 40.60, -8.60); p('B', 40.62, -8.60); p('B2', 40.6215, -8.601); p('C', 40.64, -8.62); p('LONGE', 37.02, -7.93); p('LONGE2', 37.021, -7.931);
  const linha = (r: string, paragens: string[], horas: number[]) => {
    db.prepare('INSERT INTO routes VALUES(?,?,?,?,3,?)').run(r, 'f', r, r, '');
    horas.forEach((h, n) => {
      db.prepare('INSERT INTO trips VALUES(?,?,?,?,?,0)').run(`${r}-${n}`, 'f', r, 's', paragens[paragens.length - 1]);
      paragens.forEach((s, i) => db.prepare('INSERT INTO stop_times(trip_id,feed_id,stop_id,arrival_secs,departure_secs,stop_sequence,pickup_type,drop_off_type) VALUES(?,?,?,?,?,?,0,0)').run(`${r}-${n}`, 'f', s, h + i * 600, h + i * 600, i + 1));
    });
  };
  linha('L1', ['A', 'B'], [28800]);
  linha('L2', ['B2', 'C'], [31200]);
  linha('Expresso', ['A', 'LONGE'], [28800]);
  linha('Volta', ['LONGE2', 'C'], [30000]);
  return db;
}
const pedido = (ix: any) => ({ origens: [{ stop: ix.stopIdx.get('A'), t: 28000 }], destinos: new Map([[ix.stopIdx.get('C'), 60]]), ativo: () => new Set(['s']), maxK: 4, limiteSaida: 28000 + 6 * 3600, orcamentoMs: 2000 });
const linhas = (ix: any, js: any[]) => js.map((j) => j.rides.map((r: any) => ix.padroes[r.pat].route).join('>'));

test('com as vizinhas todas calculadas encontra-se o mesmo percurso', async () => {
  const ix = await construirIndice(base());
  const antes = linhas(ix, procurar(ix, pedido(ix)));
  await prepararVizinhos(ix);
  assert.equal(ix.vizTodas!.ate, ix.stopId.length);
  assert.deepEqual(linhas(ix, procurar(ix, pedido(ix))), antes);
  assert.ok(antes.some((l) => /L1>L2/.test(l)), JSON.stringify(antes));
});

test('uma viagem dentro da cidade não passa por outra a 400 km', async () => {
  const ix = await construirIndice(base());
  assert.ok(!linhas(ix, procurar(ix, pedido(ix))).some((l) => /Expresso|Volta/.test(l)));
});

test('o tempo a pé medido nas ruas também muda nas vizinhas já calculadas', async () => {
  const ix = await construirIndice(base());
  await prepararVizinhos(ix);
  assert.equal(aprenderTransbordo(ix, 'B', 'B2', 40), true);
  // 40 min a pé: chega a B às 08:10 e já não apanha o das 08:40
  assert.ok(!linhas(ix, procurar(ix, pedido(ix))).some((l) => /L1>L2/.test(l)));
});

test('as tabelas de trabalho reaproveitam-se sem misturar pesquisas, mesmo a meio umas das outras', async () => {
  const ix = await construirIndice(base());
  aprenderTransbordo(ix, 'B', 'B2', 3); // o teste anterior ensinou 40 min
  const outro = (i: any) => ({ ...pedido(i), origens: [{ stop: i.stopIdx.get('A'), t: 28000 }], destinos: new Map([[i.stopIdx.get('LONGE'), 60]]) });
  const a = linhas(ix, procurar(ix, pedido(ix))), b = linhas(ix, procurar(ix, outro(ix)));
  assert.ok(a.length && b.length && String(a) !== String(b), JSON.stringify([a, b]));
  for (let v = 0; v < 5; v++) {
    const g = [procurarPassos(ix, pedido(ix)), procurarPassos(ix, outro(ix)), procurarPassos(ix, pedido(ix))];
    const r: any[] = [];
    while (r.filter(Boolean).length < 3) g.forEach((x, i) => { if (!r[i]) { const p = x.next(); if (p.done) r[i] = p.value; } });
    assert.deepEqual(r.map((x) => linhas(ix, x)), [a, b, a]);
  }
  assert.ok(mesasGuardadas() >= 1 && mesasGuardadas() <= 2, String(mesasGuardadas()));
  // uma pesquisa largada a meio devolve as dela, e a seguinte não herda nada
  const g = procurarPassos(ix, outro(ix)); g.next(); g.return([]);
  assert.deepEqual(linhas(ix, procurar(ix, pedido(ix))), a);
});
