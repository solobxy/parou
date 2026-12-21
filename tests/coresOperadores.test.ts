import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  COR_LINHA_METRO_LISBOA,
  COR_LINHA_METRO_PORTO,
  COR_MARCA_OPERADOR,
  chaveOperador,
  corDaLinha,
} from '../src/data/coresOperadores.ts';
import { SEED_FEEDS } from '../src/server/gtfsSeedRegistry.ts';

describe('cores de marca dos operadores', () => {
  it('STCP 801/804 usam o azul STCP, mesmo quando o GTFS traz o roxo da série 800', () => {
    assert.equal(corDaLinha({ feedId: 'stcp', lineCode: '801', routeColor: '#6B2D5B' }), COR_MARCA_OPERADOR.stcp);
    assert.equal(corDaLinha({ feedId: 'stcp', lineCode: '804', routeColor: '7B2D8E' }), '#0072C6');
    assert.equal(corDaLinha({ operatorName: 'STCP (Porto)', lineCode: '200', routeColor: '#FF0000' }), '#0072C6');
  });

  it('UNIR fica distinta do azul STCP nas paragens partilhadas', () => {
    const stcp = corDaLinha({ feedId: 'stcp', lineCode: '801' });
    const unir = corDaLinha({ feedId: 'unir', lineCode: '3001', routeColor: '#003399' });
    assert.equal(unir, COR_MARCA_OPERADOR.unir);
    assert.notEqual(unir, stcp);
  });

  it('UNIR é amarelo e CP é verde', () => {
    assert.equal(COR_MARCA_OPERADOR.unir, '#EAB308');
    assert.equal(corDaLinha({ feedId: 'unir', lineCode: '3001', routeColor: '#0C6E6B' }), '#EAB308');
    assert.equal(corDaLinha({ operatorName: 'UNIR Mobilidade' }), '#EAB308');
    assert.equal(COR_MARCA_OPERADOR.cp, '#00843D');
    assert.equal(corDaLinha({ feedId: 'cp', routeColor: '#000000' }), '#00843D');
    assert.notEqual(COR_MARCA_OPERADOR.unir, COR_MARCA_OPERADOR.cp);
    assert.notEqual(COR_MARCA_OPERADOR.unir, COR_MARCA_OPERADOR.stcp);
  });

  it('os operadores principais usam a cor de marca reconhecível', () => {
    assert.equal(corDaLinha({ feedId: 'carris', routeColor: '#123456' }), '#F2B705');
    assert.equal(corDaLinha({ feedId: 'carris_metropolitana', routeColor: '#00AA00' }), '#F5B800');
    assert.equal(corDaLinha({ feedId: 'cp', routeColor: '#000000' }), '#00843D');
    assert.equal(corDaLinha({ feedId: 'fertagus' }), '#005AA9');
    assert.equal(corDaLinha({ feedId: 'transtejo_soflusa' }), '#F26522');
    assert.equal(corDaLinha({ feedId: 'mts' }), '#009FE3');
    assert.equal(corDaLinha({ feedId: 'tub_braga' }), '#0069B4');
    assert.equal(corDaLinha({ feedId: 'smtuc' }), '#C8102E');
    assert.equal(corDaLinha({ feedId: 'horarios_funchal' }), '#EAB308');
    assert.equal(corDaLinha({ operatorId: 'carris-lisboa' }), '#F2B705');
    assert.equal(corDaLinha({ feedId: 'mdb-1272' }), COR_MARCA_OPERADOR.mobicascais);
  });

  it('cada feed do arranque tem cor de marca', () => {
    for (const feed of SEED_FEEDS) {
      const chave = chaveOperador(feed.id, feed.operator_name);
      assert.ok(chave, `sem chave de operador para ${feed.id}`);
      assert.ok(COR_MARCA_OPERADOR[chave!], `sem cor de marca para ${feed.id} (${chave})`);
    }
  });
});

describe('metro mantém a cor oficial de cada linha', () => {
  it('Metro do Porto: A azul, B vermelho, C verde, D amarelo, E violeta, F laranja', () => {
    assert.equal(corDaLinha({ feedId: 'metro_porto', lineCode: 'A', routeColor: '#111111' }), COR_LINHA_METRO_PORTO.A);
    assert.equal(corDaLinha({ feedId: 'metro_porto', lineCode: 'B' }), COR_LINHA_METRO_PORTO.B);
    assert.equal(corDaLinha({ feedId: 'metro-do-porto', lineCode: 'C' }), COR_LINHA_METRO_PORTO.C);
    assert.equal(corDaLinha({ feedId: 'metro_porto', lineCode: 'D' }), COR_LINHA_METRO_PORTO.D);
    assert.equal(corDaLinha({ feedId: 'metro_porto', lineCode: 'E' }), COR_LINHA_METRO_PORTO.E);
    assert.equal(corDaLinha({ feedId: 'metro_porto', lineCode: 'F' }), COR_LINHA_METRO_PORTO.F);
    assert.equal(corDaLinha({ operatorName: 'Metro do Porto', lineCode: 'Bx' }), COR_LINHA_METRO_PORTO.BX);
  });

  it('Metro de Lisboa: Azul, Amarela, Verde e Vermelha', () => {
    assert.equal(corDaLinha({ feedId: 'metro_lisboa', lineCode: 'Azul', routeColor: '#000000' }), COR_LINHA_METRO_LISBOA.AZUL);
    assert.equal(corDaLinha({ feedId: 'metro_lisboa', lineCode: 'Linha Amarela' }), COR_LINHA_METRO_LISBOA.AMARELA);
    assert.equal(corDaLinha({ feedId: 'metro-de-lisboa', lineName: 'Linha Verde' }), COR_LINHA_METRO_LISBOA.VERDE);
    assert.equal(corDaLinha({ operatorName: 'Metro de Lisboa', lineCode: 'Vermelha' }), COR_LINHA_METRO_LISBOA.VERMELHA);
    assert.equal(corDaLinha({ feedId: 'metro_lisboa', lineCode: 'A' }), COR_LINHA_METRO_LISBOA.A);
  });
});
