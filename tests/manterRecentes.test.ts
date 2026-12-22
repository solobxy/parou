import test from 'node:test';
import assert from 'node:assert/strict';
import { manterRecentes } from '../src/server/historicoPosicoes';

const v = (id: string, timestamp: number, lat = 41) => ({ id, line_id: '1', operator: 'UNIR', lat, lon: -8.6, timestamp }) as any;
test('um autocarro que a fonte deixa de mandar por momentos fica no mapa até a posição ter 2 minutos', () => {
  const agora = 1_000_000;
  const antes = [v('a', agora - 30), v('b', agora - 60), v('velho', agora - 130)];
  const r = manterRecentes([v('a', agora - 5, 42)], antes, agora * 1000, 120);
  assert.deepEqual(r.map((x) => x.id), ['a', 'b']);
  assert.equal(r[0].lat, 42, 'a posição nova ganha à antiga');
  assert.deepEqual(manterRecentes([], [v('b', agora - 121)], agora * 1000, 120), []);
});
