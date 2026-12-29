import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { caixasCruzam, juntarVeiculosDoCliente, regioesNoEcra, veiculoElevenCliente } from '../src/services/veiculosRegiaoCliente.ts';

const agora = 1_800_000_000;
const fonte = {
  id: 'azb' as const,
  op: 'azb' as const,
  feed: 'azoresbus',
  base: 'https://azb.elevensystems.pt/api',
  caixa: { sul: 37.6, norte: 37.95, oeste: -25.9, leste: -25.0 },
};

describe('veículos da região no browser', () => {
  it('só pede a fonte quando o ecrã cruza a região', () => {
    assert.equal(caixasCruzam({ sul: 37.7, norte: 37.8, oeste: -25.7, leste: -25.6 }, fonte.caixa), true);
    assert.deepEqual(regioesNoEcra({ sul: 38.70, norte: 38.74, oeste: -9.16, leste: -9.12 }), { eleven: [], smtuc: false });
    assert.equal(regioesNoEcra({ sul: 37.72, norte: 37.78, oeste: -25.72, leste: -25.62 }).eleven[0]?.id, 'azb');
    assert.equal(regioesNoEcra({ sul: 39.78, norte: 39.86, oeste: -7.55, leste: -7.43 }).eleven[0]?.id, 'mcb');
    assert.equal(regioesNoEcra({ sul: 40.18, norte: 40.28, oeste: -8.46, leste: -8.38 }).smtuc, true);
  });

  it('aceita uma posição da Eleven com a linha do detalhe e a cor da marca', () => {
    const v = veiculoElevenCliente(fonte, { id: '11011228', position: { lat: 37.74, lon: -25.67 }, speed: 20 }, { route: { nameShort: 'N02' } }, agora);
    assert.equal(v?.id, 'azb:11011228');
    assert.equal(v?.linha, 'N02');
    assert.equal(v?.cor, '#005EB8');
    assert.equal(v?.tinta, '#FFFFFF');
  });

  it('não duplica um veículo que o servidor já enviou e ignora o que está fora da caixa', () => {
    const servidor = [{ id: 'azb:1', op: 'azb' as const, linha: 'N02', lat: 37.74, lon: -25.67, t: agora }];
    const cliente = [
      { id: 'azb:1', op: 'azb' as const, linha: 'N02', lat: 37.74, lon: -25.67, t: agora },
      { id: 'azb:2', op: 'azb' as const, linha: 'N03', lat: 37.75, lon: -25.66, t: agora },
      { id: 'azb:3', op: 'azb' as const, linha: 'N04', lat: 38.72, lon: -9.14, t: agora },
    ];
    const juntos = juntarVeiculosDoCliente(servidor, cliente, { sul: 37.7, norte: 37.8, oeste: -25.7, leste: -25.6 });
    assert.deepEqual(juntos.map((v) => v.id), ['azb:1', 'azb:2']);
  });
});
