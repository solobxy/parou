import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const guarda = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => guarda.get(k) ?? null, setItem: (k: string, v: string) => { guarda.set(k, v); }, removeItem: (k: string) => { guarda.delete(k); } };
const { registarDestino, destinosRecentes, esquecerDestino, esquecerDestinos, MAX_RECENTES } = await import('../src/utils/destinosRecentes.ts');
const d = (title: string, latitude = 41.15, longitude = -8.6, id = title) => ({ id, title, subtitle: '', latitude, longitude, type: 'PLACE' as const, place: 'Porto', distanceFromUserMeters: 5 });

describe('pesquisas recentes', () => {
  beforeEach(() => guarda.clear());
  it('a última escolhida vem primeiro e não se repete, mesmo com outro código', () => {
    registarDestino(d('Trindade')); registarDestino(d('Bolhão', 41.149)); registarDestino(d('Trindade', 41.15, -8.6, 'outro'));
    assert.deepEqual(destinosRecentes().map((x) => x.title), ['Trindade', 'Bolhão']);
  });
  it('duas ruas com o mesmo nome em terras diferentes ficam as duas', () => {
    registarDestino(d('Rua da Igreja', 41.15)); registarDestino(d('Rua da Igreja', 41.5));
    assert.equal(destinosRecentes().length, 2);
  });
  it('a distância é a de agora e nunca a de quando se escolheu', () => {
    registarDestino(d('Trindade'));
    assert.equal(destinosRecentes()[0].distanceFromUserMeters, undefined);
    assert.ok(!guarda.get('parou_destinos_recentes')!.includes('distanceFromUser'));
    const m = destinosRecentes({ latitude: 41.16, longitude: -8.6 })[0].distanceFromUserMeters!;
    assert.ok(m > 1100 && m < 1125, String(m));
  });
  it('apagar uma, apagar todas, e não crescer sem fim', () => {
    for (let i = 0; i < 30; i++) registarDestino(d(`Local ${i}`, 41 + i / 100));
    assert.equal(destinosRecentes().length, MAX_RECENTES);
    assert.equal(destinosRecentes()[0].title, 'Local 29');
    esquecerDestino(destinosRecentes()[0]);
    assert.equal(destinosRecentes()[0].title, 'Local 28');
    esquecerDestinos();
    assert.equal(destinosRecentes().length, 0);
  });
  it('em «De onde partes?» não aparece o próprio destino', () => {
    registarDestino(d('Trindade')); registarDestino(d('Bolhão', 41.149));
    assert.deepEqual(destinosRecentes(null, d('Bolhão', 41.149)).map((x) => x.title), ['Trindade']);
  });
  it('dados estragados no telemóvel não partem a pesquisa', () => {
    for (const v of ['{', 'null', '{"a":1}', '[1,null,{"title":"x"}]']) { guarda.set('parou_destinos_recentes', v); assert.deepEqual(destinosRecentes(), []); }
  });
});
