import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimativaCarris, viagemInteira, type EmCurso } from '../src/server/carrisTempoReal';

// Passagem de ano: a Carris corta as linhas na Baixa. A viagem passa a ter outro código na base, mas o autocarro continua a dizer o antigo.
const base = 'carris:17396_20260606_76_0_25';
const passagens = ['A', 'B', 'C', 'D', 'E'].map((stop, i) => ({ seq: i + 1, stop: `carris:${stop}`, seg: 68400 + i * 300, lat: 38.7, lon: -9.1 + i / 100 }));
const emDireto = new Map<string, EmCurso>([[base, { atraso: 120, sequencia: 2, parado: false, veiculo: '15', passagens } as EmCurso]]);
const agora = 1798743600;
const dep = (trip_id: string, stop: string) => ({ trip_id, stop_id: `carris:${stop}`, dep_epoch_secs: agora + 600 });

test('uma viagem encurtada recebe as horas em direto do seu veículo, só no pedaço onde ele está', () => {
  assert.equal(viagemInteira(`${base}~festc12d20261231`), base);
  assert.equal(viagemInteira(base), null);
  assert.equal(viagemInteira(`${base}~fest20270101h0117`), null, 'partida a mais: é uma cópia a outra hora');
  assert.equal(viagemInteira(`${base}~fest20270101h0117~festc3d20270101`), null);
  assert.equal(estimativaCarris(dep(base, 'C'), emDireto, agora, () => 1)?.epoch, agora + 720, 'viagem normal, como antes');
  assert.equal(estimativaCarris(dep(`${base}~festc0d20261231`, 'B'), emDireto, agora, () => 1)?.epoch, agora + 720);
  assert.equal(estimativaCarris(dep(`${base}~festc1d20261231`, 'E'), emDireto, agora, () => 4), null, 'o veículo ainda está do outro lado do corte');
  assert.equal(estimativaCarris(dep(`${base}~fest20270101h0117`, 'C'), emDireto, agora, () => 1), null);
});
