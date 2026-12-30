import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FiltroGps } from '../src/utils/filtroGps';
import { AvaliadorQualidade } from '../src/utils/qualidadeGps';

const T0 = 1_798_640_000_000;
const ler = (f: FiltroGps, s: number, o: any = {}) => f.atualizar({ lat: 41.152 + (o.m || 0) / 111_320, lon: -8.6093, precisao: o.precisao ?? 15, t: T0 + s * 1000, velocidade: o.v ?? null, rumo: o.v ? 0 : null }, T0 + s * 1000);
/** Avisos vistos de segundo a segundo, como no mapa */
function avisos(f: FiltroGps, de: number, ate: number, aCada?: (s: number) => void) {
  const av = new AvaliadorQualidade(); const vistos: string[] = [];
  for (let s = de; s <= ate; s++) {
    aCada?.(s);
    const q = f.estimarEm(T0 + s * 1000)!;
    vistos.push(av.atualizar(q.precisao, f.silencioNormal ? 0 : q.semLeituras, T0 + s * 1000));
  }
  return vistos;
}

test('computador parado: uma leitura e silêncio durante 5 minutos não dá aviso nenhum', () => {
  const f = new FiltroGps(); ler(f, 0); ler(f, 0.4); ler(f, 0.9);
  assert.deepEqual([...new Set(avisos(f, 1, 300))], ['boa']);
  assert.ok(f.estimarEm(T0 + 300_000)!.precisao < 60);
});

test('GPS que falava a cada segundo e se calou (túnel): «sem sinal» aos 20 s', () => {
  const f = new FiltroGps(); for (let s = 0; s <= 30; s++) ler(f, s, { v: 0.1 });
  const r = avisos(f, 31, 60);
  assert.equal(r[17], 'boa'); // 48 s: 18 s calado
  assert.equal(r[19], 'sem-sinal');
  ler(f, 61, { v: 0.1 });
  assert.equal(f.silencioNormal, false);
});

test('metro que entra no túnel com poucas leituras: vinha a andar, conta como falta de sinal', () => {
  const f = new FiltroGps(); for (let s = 0; s < 4; s++) ler(f, s, { v: 14, m: s * 14 });
  assert.equal(avisos(f, 4, 30).at(-1), 'sem-sinal');
});

test('parado mas o telemóvel mexeu-se ou não soube responder: aí sim, sem sinal', () => {
  const f = new FiltroGps(); ler(f, 0); ler(f, 1);
  assert.equal(avisos(f, 2, 40, (s) => { if (s === 10) f.andouSemLeituras(); }).at(-1), 'sem-sinal');
  const g = new FiltroGps(); ler(g, 0); ler(g, 1);
  assert.equal(avisos(g, 2, 40, (s) => { if (s === 35) g.naoRespondeu(); }).at(-1), 'sem-sinal');
  ler(g, 41); assert.equal(g.silencioNormal, true, 'com uma leitura nova volta ao normal');
});

test('posição fraca continua a dizer-se fraca, mesmo parado', () => {
  const f = new FiltroGps(); ler(f, 0, { precisao: 400 });
  assert.equal(avisos(f, 1, 15).at(-1), 'fraca');
});
