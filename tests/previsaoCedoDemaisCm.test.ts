import { test } from 'node:test';
import assert from 'node:assert/strict';
import { corrigirChegadasCm } from '../src/server/tempoRealPlaneador';

const u = (h: string) => Date.parse(`2027-01-01T${h}Z`) / 1000;
const chegada = (linha: string, hora: string, previsto: string | null) => ({ line_id: linha, trip_id: `v${linha}`, stop_sequence: 5, scheduled_arrival: hora, scheduled_arrival_unix: u(hora), estimated_arrival: previsto, estimated_arrival_unix: previsto ? u(previsto) : null });

test('previsão muito antes do horário não vale (2754 das 19:51 com «19:22»)', async () => {
  const c = [chegada('2754', '19:51:00', '19:22:33'), chegada('2750', '20:23:56', '19:22:31'), chegada('2772', '19:29:00', '19:31:10'), chegada('2769', '19:42:00', '19:35:00'), chegada('2812', '19:45:55', null)];
  for (const ler of [async () => null, async () => new Map(), async () => { throw new Error('sem rede'); }]) {
    const x = structuredClone(c);
    await corrigirChegadasCm(x, ler as any);
    assert.deepEqual(x.map((a) => a.estimated_arrival), [null, null, '19:31:10', '19:35:00', null]);
    assert.deepEqual(x.map((a) => a.scheduled_arrival), c.map((a) => a.scheduled_arrival));
    assert.equal(x[0].estimated_arrival_unix, null);
  }
});
