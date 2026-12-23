// Ecrã de partidas: a hora mostrada é a do horário, mesmo à volta da meia-noite
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instanteDaPartida } from '../src/components/Ecra.tsx';
const hora = (ms: number) => new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' }).format(ms);
test('hora certa, depois da meia-noite, atrasada e sem hora', () => {
  const a = Date.parse('2026-12-23T23:50:40Z');
  assert.equal(hora(instanteDaPartida('23:58', 7, a)), '23:58');
  assert.equal(instanteDaPartida('00:10', 19, a) - a, 20 * 60_000 - 40_000);
  assert.equal(instanteDaPartida('24:10', 19, a), instanteDaPartida('00:10', 19, a));
  assert.ok(instanteDaPartida('23:49', 0, a) < a);
  assert.equal(instanteDaPartida(undefined, 5, a), a + 300_000);
  assert.equal(hora(instanteDaPartida('09:05', 555, Date.parse('2026-07-10T22:50:00Z'))), '09:05');
});
