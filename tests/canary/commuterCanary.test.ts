/**
 * Canário sintético de 26 percursos de quem vai trabalhar.
 * Sem gtfs.db (CI) os testes saltam; com a base: npm run test:canary
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DateTime } from 'luxon';

const DB = path.join(process.env.PAROU_DATA_DIR || '/tmp/parou-dados', 'gtfs.db');
const temBase = fs.existsSync(DB);

type Cenario = {
  nome: string;
  o: [number, number];
  d: [number, number];
  dest: string;
  quando: string; // ISO local Lisboa
  exigeTransporte?: boolean;
};

const CENARIOS: Cenario[] = [
  { nome: '01 Aliados → Aeroporto Porto 05:00', o: [41.1485, -8.6109], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-21T05:00:00', exigeTransporte: true },
  { nome: '02 Aeroporto Porto → Aliados 05:00', o: [41.2372, -8.6699], d: [41.1485, -8.6109], dest: 'Aliados', quando: '2026-12-21T05:00:00', exigeTransporte: true },
  { nome: '03 Trindade → Aeroporto Lisboa 07:30', o: [38.7206, -9.1456], d: [38.7700, -9.1290], dest: 'Aeroporto de Lisboa', quando: '2026-12-21T07:30:00', exigeTransporte: true },
  { nome: '04 Faro estação → Aeroporto Faro 08:00', o: [37.0194, -7.9322], d: [37.0177, -7.9692], dest: 'Aeroporto de Faro', quando: '2026-12-21T08:00:00', exigeTransporte: true },
  { nome: '05 Aliados → Aeroporto Porto 23:45', o: [41.1485, -8.6109], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-21T23:45:00', exigeTransporte: true },
  { nome: '06 Campanhã → Aeroporto 00:20', o: [41.1488, -8.5856], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-22T00:20:00', exigeTransporte: true },
  { nome: '07 Casa da Música → Aeroporto 08:15', o: [41.1580, -8.6290], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-21T08:15:00', exigeTransporte: true },
  { nome: '08 São Bento → Aeroporto 09:00', o: [41.1456, -8.6104], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-21T09:00:00', exigeTransporte: true },
  { nome: '09 Boavista → Aeroporto 05:15', o: [41.1579, -8.6291], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-21T05:15:00', exigeTransporte: true },
  { nome: '10 Oriente → Aeroporto Lisboa 06:40', o: [38.7678, -9.0990], d: [38.7700, -9.1290], dest: 'Aeroporto de Lisboa', quando: '2026-12-21T06:40:00', exigeTransporte: true },
  { nome: '11 Cais do Sodré → Aeroporto Lisboa 07:10', o: [38.7060, -9.1450], d: [38.7700, -9.1290], dest: 'Aeroporto de Lisboa', quando: '2026-12-21T07:10:00', exigeTransporte: true },
  { nome: '12 Aeroporto Faro → Faro centro 21:30', o: [37.0177, -7.9692], d: [37.0194, -7.9322], dest: 'Faro', quando: '2026-12-21T21:30:00', exigeTransporte: true },
  { nome: '13 Aliados → Matosinhos 00:40', o: [41.1485, -8.6109], d: [41.1821, -8.6891], dest: 'Matosinhos', quando: '2026-12-22T00:40:00', exigeTransporte: true },
  { nome: '14 Aliados → Gaia 00:35', o: [41.1485, -8.6109], d: [41.1239, -8.6118], dest: 'Gaia', quando: '2026-12-22T00:35:00' },
  { nome: '15 Hosp. S. João → Aliados 05:00', o: [41.1810, -8.6010], d: [41.1485, -8.6109], dest: 'Aliados', quando: '2026-12-21T05:00:00', exigeTransporte: true },
  { nome: '16 Maia → Aeroporto 06:10', o: [41.2357, -8.6199], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-21T06:10:00', exigeTransporte: true },
  { nome: '17 Braga centro → estação 08:00', o: [41.5503, -8.4201], d: [41.5475, -8.4344], dest: 'Braga', quando: '2026-12-21T08:00:00' },
  { nome: '18 Coimbra Portagem → Coimbra-B 08:20', o: [40.2081, -8.4292], d: [40.2240, -8.4400], dest: 'Coimbra-B', quando: '2026-12-21T08:20:00' },
  { nome: '19 Funchal → Aeroporto Madeira 09:00', o: [32.6480, -16.9080], d: [32.6942, -16.7745], dest: 'Aeroporto da Madeira', quando: '2026-12-21T09:00:00' },
  { nome: '20 Ponta Delgada → Aeroporto 10:00', o: [37.7412, -25.6756], d: [37.7428, -25.6979], dest: 'Aeroporto de Ponta Delgada', quando: '2026-12-21T10:00:00' },
  { nome: '21 Campanhã → Oriente 07:00', o: [41.1488, -8.5856], d: [38.7678, -9.0990], dest: 'Oriente', quando: '2026-12-21T07:00:00', exigeTransporte: true },
  { nome: '22 Maia centro → Porto Aliados 08:00', o: [41.2357, -8.6199], d: [41.1485, -8.6109], dest: 'Aliados', quando: '2026-12-21T08:00:00', exigeTransporte: true },
  { nome: '23 Trindade → Aeroporto Porto 00:10 metro/madrugada', o: [41.1520, -8.6094], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-22T00:10:00' },
  { nome: '24 Aliados → Aeroporto 3M 00:25', o: [41.1485, -8.6109], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-22T00:25:00', exigeTransporte: true },
  { nome: '25 Lisboa 24:xx CM → madrugada', o: [38.7223, -9.1393], d: [38.7071, -9.1355], dest: 'Cais do Sodré', quando: '2026-12-22T00:15:00' },
  { nome: '26 fallback resto do dia / amanhã 23:10 interior', o: [41.1485, -8.6109], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto', quando: '2026-12-21T23:10:00', exigeTransporte: true },
];

describe('commuter canary', { skip: !temBase }, () => {
  before(async () => {
    if (!temBase) return;
    process.env.PAROU_DATA_DIR = path.dirname(DB);
    const { esperarIndice } = await import('../../src/server/planeadorIndice.ts');
    const ix = await esperarIndice(60_000);
    assert.ok(ix, 'índice do planeador');
  });

  for (const c of CENARIOS) {
    it(c.nome, { timeout: 60_000 }, async () => {
      const { planearViagem } = await import('../../src/server/planeador.ts');
      const quando = DateTime.fromISO(c.quando, { zone: 'Europe/Lisbon' }).toJSDate();
      const r = await planearViagem(c.o[0], c.o[1], c.d[0], c.d[1], c.dest, quando);
      assert.ok(r && Array.isArray(r.routes), 'resposta do planeador');
      if (c.exigeTransporte) {
        const uteis = r.routes.filter((x) => x.id !== 'a-pe');
        assert.ok(uteis.length >= 1, `${c.nome}: sem percurso de transporte`);
      }
    });
  }
});

describe('commuter canary skip', { skip: temBase }, () => {
  it('salta sem gtfs.db', () => {
    assert.equal(temBase, false);
  });
});
