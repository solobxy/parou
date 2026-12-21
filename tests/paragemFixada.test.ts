import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nomeParagemFixada, pareceIdentificadorParagem } from '../src/utils/paragemFixada.ts';
import { formatTransitName } from '../src/utils/transitFormatter.ts';

describe('nome de paragem fixada restaurada só com o id', () => {
  it('não mostra o identificador em bruto quando a lista de perto já tem o nome', () => {
    assert.equal(pareceIdentificadorParagem('stcp:1al5', 'stcp:1al5'), true);
    assert.equal(formatTransitName('stcp:1al5'), 'Stcp:1al5');
    const nome = nomeParagemFixada('stcp:1al5', 'stcp:1al5', [{ id: 'stcp:1al5', name: 'Aliados' }]);
    assert.equal(nome, 'Aliados');
  });

  it('sem lista de perto usa um texto limpo, não o id', () => {
    assert.equal(nomeParagemFixada('stcp:1al5', 'stcp:1al5'), 'Paragem');
    assert.equal(nomeParagemFixada('stcp:1al5', ''), 'Paragem');
  });

  it('mantém o nome guardado quando já é um nome real', () => {
    assert.equal(nomeParagemFixada('stcp:1al5', 'Aliados', [{ id: 'stcp:1al5', name: 'Outro' }]), 'Aliados');
  });
});
