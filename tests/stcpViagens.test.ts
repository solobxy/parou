/**
 * STCP em direto para a rede toda. Caso real de Campanhã, 22/12/2026: o 207 das 7:30 para a Foz aparecia «em direto» às 7:34,
 * com a hora do 207 que vinha acabar a viagem ali.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.PAROU_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'stcp-viagens-'));

const varint = (n: number) => { let v = BigInt(n); if (v < 0n) v = BigInt.asUintN(64, v); const o: number[] = []; do { let b = Number(v & 0x7fn); v >>= 7n; if (v > 0n) b |= 0x80; o.push(b); } while (v > 0n); return o; };
const cV = (n: number, v: number) => [...varint(n * 8), ...varint(v)];
const cB = (n: number, b: number[]) => [...varint(n * 8 + 2), ...varint(b.length), ...b];
const cT = (n: number, s: string) => cB(n, [...Buffer.from(s)]);
const evento = (hora: number, atraso: number) => [...cV(1, atraso), ...cV(2, hora)];
type P = [seq: number, paragem: string, hora: number, atraso?: number];
const viagem = (id: string, linha: string, paragens: P[], relacao = 0) => cB(2, [...cT(1, id), ...cB(3, [
  ...cB(1, [...cT(1, id), ...cT(3, '20261222'), ...cV(4, relacao), ...cT(5, linha)]),
  ...paragens.flatMap(([s, p, h, a = 0]) => cB(2, [...cV(1, s), ...cB(2, evento(h, a)), ...cB(3, evento(h, a)), ...cT(4, p), ...cV(5, 0)])),
])]);
const ficheiro = (agora: number, ...v: number[][]) => new Uint8Array([...cB(1, [...cT(1, '2.0'), ...cV(3, agora)]), ...v.flat()]);

describe('STCP: previsões da rede num só ficheiro', async () => {
  const S = await import('../src/server/stcpViagens.ts');
  const agora = Math.floor(Date.now() / 1000);
  const rede = S.lerRede(ficheiro(agora,
    viagem('207_2_11', '207', [[34, 'ABC1', agora + 300, -27], [35, 'CMP1', agora + 874, -27]]), // acaba em Campanhã
    viagem('207_1_5', '207', [[1, 'CMP1', agora + 600], [2, 'PBSS2', agora + 724]]), // ainda não saiu: só horário
    viagem('400_2_3', '400', [[21, 'CMP1', agora + 60, 0], [22, 'XYZ1', agora + 200, 0]]), // a andar, à tabela
    viagem('400_2_4', '400', [], 3), // suprimida
  ));

  it('uma viagem que acaba na paragem não é uma partida', () => {
    assert.deepEqual(S.chegadasNaRede(rede, 'CMP1').map((c) => c.tripId), ['400_2_3', '207_1_5']);
  });
  it('só é «em direto» o autocarro que já anda, mesmo com atraso 0', () => {
    const porId = new Map(S.chegadasNaRede(rede, 'CMP1').map((c) => [c.tripId, c.comGps]));
    assert.equal(porId.get('400_2_3'), true);
    assert.equal(porId.get('207_1_5'), false);
  });
  it('guarda as viagens suprimidas', () => assert.ok(rede.suprimidas.has('400_2_4')));
  it('hora exata e atraso em segundos', () => {
    const c = S.chegadasNaRede(rede, 'ABC1')[0];
    assert.equal(c.epoch, agora + 300);
    assert.equal(c.atrasoS, -27);
  });
  it('destinos: «Campanhã» não é «Foz (Mercado)»', () => {
    assert.equal(S.mesmoDestino('Foz (Mercado)', 'Campanhã'), false);
    assert.equal(S.mesmoDestino('Foz (Mercado)', 'MERCADO DA FOZ'), true);
    assert.equal(S.mesmoDestino('CAMPANHÃ', 'Campanha'), true);
    assert.equal(S.mesmoDestino('', 'Campanhã'), true);
  });
});

describe('minutos como no painel do operador', async () => {
  const { minutosAte } = await import('../src/utils/minutos.ts');
  it('em direto arredonda para baixo; no horário, ao mais próximo', () => {
    assert.equal(minutosAte(4 * 60 + 54, true), 4);
    assert.equal(minutosAte(4 * 60 + 54, false), 5);
    assert.equal(minutosAte(59, true), 0);
    assert.equal(minutosAte(300, true), 5);
    assert.equal(minutosAte(-20, true), 0);
  });
});
