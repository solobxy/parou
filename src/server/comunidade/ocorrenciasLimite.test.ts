import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { limiteOcorrencias } from './rotas.ts';

describe('GET /api/comunidade/ocorrencias limit', () => {
  it('usa 50 por omissão', () => {
    assert.equal(limiteOcorrencias(undefined), 50);
    assert.equal(limiteOcorrencias(''), 50);
    assert.equal(limiteOcorrencias('abc'), 50);
    assert.equal(limiteOcorrencias(0), 50);
    assert.equal(limiteOcorrencias(-3), 50);
  });

  it('aceita ?limit= explícito e corta acima de 400', () => {
    assert.equal(limiteOcorrencias('20'), 20);
    assert.equal(limiteOcorrencias('400'), 400);
    assert.equal(limiteOcorrencias('999'), 400);
    assert.equal(limiteOcorrencias(['80']), 80);
  });
});
