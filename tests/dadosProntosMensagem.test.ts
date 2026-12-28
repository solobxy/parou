import test from 'node:test';
import assert from 'node:assert/strict';
import { mensagemOperadoresCarregados, operadoresEmFaltaDoManifesto } from '../src/server/dadosProntos.ts';

test('loading-status não diz que está tudo carregado quando falta um operador', () => {
  assert.equal(mensagemOperadoresCarregados(53, 53, []), 'Todos os operadores carregados');
  const emFalta = operadoresEmFaltaDoManifesto([
    { id: 'stcp', operator_name: 'STCP', status: 'OK' },
    { id: 'tld-7825', operator_name: 'RMTEJO II', status: 'SEM DADOS', last_error: 'O operador publicou o ficheiro sem paragens, linhas nem horários.' },
  ]);
  assert.equal(emFalta.length, 1);
  assert.equal(emFalta[0].id, 'tld-7825');
  const msg = mensagemOperadoresCarregados(52, 53, emFalta);
  assert.match(msg, /52\/53 operadores carregados/);
  assert.match(msg, /tld-7825/);
  assert.match(msg, /ficheiro sem paragens/);
  assert.doesNotMatch(msg, /Todos os operadores carregados/);
});
