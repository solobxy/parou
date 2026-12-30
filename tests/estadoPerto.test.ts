import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { estadoDaListaPerto } from '../src/utils/estadoPerto';

test('Perto: a carregar ou com erro nunca diz «0 paragens»', () => {
  assert.equal(estadoDaListaPerto({ paragens: 0, recebidas: 0, aCarregar: true, falhou: false }), 'a-procurar');
  assert.equal(estadoDaListaPerto({ paragens: 0, recebidas: 0, aCarregar: false, falhou: true }), 'falhou');
  assert.equal(estadoDaListaPerto({ paragens: 0, recebidas: 0, aCarregar: false, falhou: false }), 'contagem', 'o servidor respondeu que não há');
  assert.equal(estadoDaListaPerto({ paragens: 0, recebidas: 12, aCarregar: true, falhou: false }), 'contagem', 'filtro sem paragens desse tipo');
  assert.equal(estadoDaListaPerto({ paragens: 5, recebidas: 12, aCarregar: true, falhou: false }), 'contagem');
});

test('Perto: o cabeçalho usa esse estado e os textos existem em todas as línguas', () => {
  assert.match(fs.readFileSync('src/components/PertoView.tsx', 'utf8'), /estadoDaListaPerto\(/);
  for (const l of ['en', 'es', 'fr', 'de', 'it', 'nl', 'pl']) {
    const s = fs.readFileSync(`src/i18n/${l}.ts`, 'utf8');
    for (const k of ['A procurar paragens próximas…', 'Não foi possível carregar os transportes.']) assert.ok(s.includes(`'${k}':`), `${l}: ${k}`);
  }
});
