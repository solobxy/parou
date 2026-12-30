import test from 'node:test';
import assert from 'node:assert/strict';
import { lerCodigoRecuperacao, esquecerCodigoRecuperacao } from '../src/utils/linkRecuperacao';

function janela(endereco: string, guardado = new Map<string, string>()) {
  const g = globalThis as any;
  g.sessionStorage = { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v), removeItem: (k: string) => void guardado.delete(k) };
  g.window = { location: { href: endereco }, history: { state: null, replaceState: (_: unknown, __: string, u: string) => { g.window.location.href = new URL(u, endereco).href; } } };
  return guardado;
}

test('o código do email sai do endereço e sobrevive a um recarregamento, até ser usado', () => {
  const s = janela('https://parou.pt/?redefinir=abc123&utm=x');
  assert.equal(lerCodigoRecuperacao(), 'abc123');
  assert.equal((globalThis as any).window.location.href, 'https://parou.pt/?utm=x');
  janela('https://parou.pt/', s);
  assert.equal(lerCodigoRecuperacao(), 'abc123');
  esquecerCodigoRecuperacao();
  assert.equal(lerCodigoRecuperacao(), null);
});
test('sem link não há código, e um guardado há mais de uma hora não serve', () => {
  janela('https://parou.pt/', new Map([['parou_redefinir', JSON.stringify({ codigo: 'velho', t: Date.now() - 2 * 3600_000 })]]));
  assert.equal(lerCodigoRecuperacao(), null);
});
