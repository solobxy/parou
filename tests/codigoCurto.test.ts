import test from 'node:test';
import assert from 'node:assert/strict';
import { codigoCurto } from '../src/utils/codigoCurto';

test('quadradinho da linha: nomes compridos continuam a distinguir-se', () => {
  const casos: Array<[string, string]> = [['801', '801'], ['Fertagus', 'Fertagus'], ['Rápida Verde', 'Verde'], ['Rápida Vermelha', 'Vermelha'], ['Linha Azul', 'Azul'],
    ['Scalabus 1', 'Scal 1'], ['Scalabus 3', 'Scal 3'], ['Scalabus 1 Noite', 'Scal 1N'], ['Azul Norte', 'A. Norte'], ['Azul Sul', 'Azul Sul'], ['Norte (sábado)', 'Norte'],
    ['Estrelinha', 'Estrelinha'], ['Lobo Marinho', 'L. Marinho'], ['', '']];
  for (const [de, para] of casos) assert.equal(codigoCurto(de), para, de);
});
