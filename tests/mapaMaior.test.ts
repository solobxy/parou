import test from 'node:test';
import assert from 'node:assert/strict';
import { puxaoMuda, queGesto } from '../src/utils/mapaMaior';

test('puxar o painel para baixo no topo da lista mostra o mapa; a meio da lista desliza a lista', () => {
  assert.equal(queGesto(2, 30, false, true), 'painel');
  assert.equal(queGesto(2, 30, false, false), 'outro');
  assert.equal(queGesto(2, -30, false, true), 'outro');
  assert.equal(queGesto(30, 10, false, true), 'outro'); // passar os filtros para o lado
  assert.equal(queGesto(3, 3, false, true), null);
});
test('com o mapa grande, puxar para cima volta à lista', () => {
  assert.equal(queGesto(0, -20, true, true), 'painel');
  assert.equal(queGesto(0, 20, true, true), 'outro');
});
test('um toque curto e lento não muda nada; um puxão claro ou rápido muda', () => {
  assert.equal(puxaoMuda(30, 0.1), false);
  assert.equal(puxaoMuda(70, 0.1), true);
  assert.equal(puxaoMuda(25, 0.8), true);
});
