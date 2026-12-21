/**
 * Agrupamento do mesmo poste (STCP+UNIR) e recusa de fundir o outro lado da rua
 * ou duas paragens do mesmo operador.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  agruparMesmoPoste,
  diferencaAngularDeg,
  podeFundirMesmoPoste,
  type ParagemAgrupavel,
} from '../src/server/stopClustering.ts';
import { idsUnirParaPartidas } from '../src/server/paragensGrupo.ts';
import { calculateDistanceMeters } from '../src/server/stopsEngine.ts';

const RF1: ParagemAgrupavel = {
  stop_id: 'stcp:RF1', feed_id: 'stcp', stop_name: 'RIO FERREIRA',
  stop_lat: 41.151838, stop_lon: -8.507436, mode: 'Autocarro', bearingDeg: 94.3,
};
const RF2: ParagemAgrupavel = {
  stop_id: 'stcp:RF2', feed_id: 'stcp', stop_name: 'RIO FERREIRA',
  stop_lat: 41.15201, stop_lon: -8.507232, mode: 'Autocarro', bearingDeg: 273.9,
};
const GON713: ParagemAgrupavel = {
  stop_id: 'unir:gon:713', feed_id: 'unir', stop_name: 'Rio Ferreira',
  stop_lat: 41.151844, stop_lon: -8.507477, mode: 'Autocarro', bearingDeg: 94.3,
};
const GON480: ParagemAgrupavel = {
  stop_id: 'unir:gon:480', feed_id: 'unir', stop_name: 'Rio Ferreira',
  stop_lat: 41.152007, stop_lon: -8.507138, mode: 'Autocarro', bearingDeg: 273.6,
};

describe('Rio Ferreira: o mesmo poste funde, o outro lado da rua não', () => {
  it('mede as distâncias reais do gtfs (3,50 m e 7,88 m no mesmo lado)', () => {
    assert.ok(Math.abs(calculateDistanceMeters(RF1.stop_lat, RF1.stop_lon, GON713.stop_lat, GON713.stop_lon) - 3.5) < 0.2);
    assert.ok(Math.abs(calculateDistanceMeters(RF2.stop_lat, RF2.stop_lon, GON480.stop_lat, GON480.stop_lon) - 7.88) < 0.2);
    assert.ok(calculateDistanceMeters(RF1.stop_lat, RF1.stop_lon, RF2.stop_lat, RF2.stop_lon) > 25);
  });

  it('funde STCP+UNIR no mesmo poste (≤ 10 m, rumo ≤ 60°) num pino por lado', () => {
    assert.equal(podeFundirMesmoPoste(RF1, GON713), true);
    assert.equal(podeFundirMesmoPoste(RF2, GON480), true);
    const grupos = agruparMesmoPoste([RF1, RF2, GON713, GON480]);
    const ids = grupos.map((g) => g.map((i) => [RF1, RF2, GON713, GON480][i].stop_id).sort());
    const chave = (xs: string[]) => xs.join('|');
    const conjunto = new Set(ids.map(chave));
    assert.equal(grupos.length, 2);
    assert.ok(conjunto.has(chave(['stcp:RF1', 'unir:gon:713'].sort())));
    assert.ok(conjunto.has(chave(['stcp:RF2', 'unir:gon:480'].sort())));
  });

  it('nunca funde os dois lados da rua (~180°), mesmo a 12–25 m', () => {
    assert.ok(diferencaAngularDeg(RF1.bearingDeg!, RF2.bearingDeg!) > 170);
    assert.equal(podeFundirMesmoPoste(RF1, RF2), false);
    assert.equal(podeFundirMesmoPoste(RF1, GON480), false);
    assert.equal(podeFundirMesmoPoste(RF2, GON713), false);
    const quase: ParagemAgrupavel = { ...RF2, stop_lat: RF1.stop_lat + 0.00012, stop_lon: RF1.stop_lon };
    const dist = calculateDistanceMeters(RF1.stop_lat, RF1.stop_lon, quase.stop_lat, quase.stop_lon);
    assert.ok(dist >= 12 && dist <= 25, `dist ${dist}`);
    assert.equal(podeFundirMesmoPoste(RF1, { ...quase, feed_id: 'unir', stop_id: 'unir:x' }), false);
  });
});

describe('mesmo operador e rumo desconhecido', () => {
  it('nunca funde duas paragens do mesmo operador a ≤ 15 m', () => {
    const a: ParagemAgrupavel = { ...RF1, stop_id: 'stcp:A', feed_id: 'stcp' };
    const b: ParagemAgrupavel = {
      ...RF1, stop_id: 'stcp:B', feed_id: 'stcp',
      stop_lat: RF1.stop_lat + 0.00008, bearingDeg: 96,
    };
    assert.ok(calculateDistanceMeters(a.stop_lat, a.stop_lon, b.stop_lat, b.stop_lon) <= 15);
    assert.equal(podeFundirMesmoPoste(a, b), false);
    assert.equal(agruparMesmoPoste([a, b]).length, 2);
  });

  it('sem rumo: funde a ≤ 8 m com nome parecido; acima de 8 m ou nome diferente não', () => {
    const cmA: ParagemAgrupavel = {
      stop_id: 'cm:1', feed_id: 'carris_metropolitana', stop_name: 'Rio Ferreira',
      stop_lat: 41.151838, stop_lon: -8.507436, mode: 'Autocarro', bearingDeg: null,
    };
    const cmPerto: ParagemAgrupavel = {
      stop_id: 'stcp:RF1', feed_id: 'stcp', stop_name: 'RIO FERREIRA',
      stop_lat: 41.151844, stop_lon: -8.507477, mode: 'Autocarro', bearingDeg: 94,
    };
    assert.ok(calculateDistanceMeters(cmA.stop_lat, cmA.stop_lon, cmPerto.stop_lat, cmPerto.stop_lon) <= 8);
    assert.equal(podeFundirMesmoPoste(cmA, cmPerto), true);

    const longe: ParagemAgrupavel = { ...cmPerto, stop_id: 'stcp:LONGE', stop_lat: 41.151920 };
    assert.ok(calculateDistanceMeters(cmA.stop_lat, cmA.stop_lon, longe.stop_lat, longe.stop_lon) > 8);
    assert.equal(podeFundirMesmoPoste(cmA, longe), false);

    const outroNome: ParagemAgrupavel = { ...cmPerto, stop_id: 'stcp:OUTRO', stop_name: 'PARAGEM DIFERENTE' };
    assert.equal(podeFundirMesmoPoste(cmA, outroNome), false);
  });
});

describe('partidas UNIR num poste STCP+UNIR', () => {
  it('pede só os ids unir:* e nunca o id STCP principal', () => {
    const merged = {
      member_stop_ids: ['stcp:RF1', 'unir:gon:713'],
      feed_ids: ['stcp', 'unir'],
    };
    assert.deepEqual(idsUnirParaPartidas(merged), ['gon:713']);
    assert.equal(idsUnirParaPartidas(merged).some((id) => id.includes('stcp') || id === 'RF1' || id === 'stcp:RF1'), false);
  });
});
