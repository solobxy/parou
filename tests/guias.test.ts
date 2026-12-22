import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIAS, TEXTOS, PASTA_GUIAS, guiaPorSlug, numerosDe, caminhoGuia, textoDuracao } from '../src/server/seo/guias';
import { FRASES_NOVAS, GREVES_NOVAS, fraseNova } from '../src/server/seo/frasesNovas';
import { IDIOMAS } from '../src/i18n/linguas';

test('cada guia tem endereço, nomes e dicas nas oito línguas, sem endereços repetidos', () => {
  const vistos = new Set<string>();
  for (const g of GUIAS) for (const l of IDIOMAS) {
    assert.match(g.slug[l], /^[a-z0-9-]+$/);
    assert.ok(g.nomeDe[l] && g.nomePara[l] && g.dicas[l].length && g.dicas[l].every((d) => d.length > 20), `${g.id} ${l}`);
    const c = caminhoGuia(g, l);
    assert.equal(vistos.has(c), false, c);
    vistos.add(c);
    assert.equal(guiaPorSlug(g.slug[l])?.id, g.id, `${l}/${g.slug[l]} leva ao guia certo`);
  }
});
test('os textos existem nas oito línguas e nenhum fica com «undefined»', () => {
  const a = { de: 'A', para: 'B', modo: 'metro', dur: '27 min', n: 3, p: '06:00', u: '00:42', cada: 15, op: 'CP' };
  for (const l of IDIOMAS) {
    const x = TEXTOS[l];
    for (const t of [x.resposta(a), x.resposta({ ...a, cada: null }), x.descricao(a), x.titulo('A', 'B', 'metro'), x.notaHorario('22'), x.qDura('A', 'B'), x.rUltima('1', '2')]) assert.doesNotMatch(t, /undefined|null|\$\{/);
    assert.ok(PASTA_GUIAS[l]);
  }
  for (const [k, v] of Object.entries(FRASES_NOVAS)) assert.equal(v.length === 4 && v.every(Boolean), true, k);
  assert.equal(Object.keys(GREVES_NOVAS).length, 4);
});
test('números dentro das frases', () => {
  assert.equal(fraseNova('12 lines', 0), '12 líneas');
  assert.equal(fraseNova('frase que não existe 3', 1), 'frase que não existe 3');
});
test('a partida da 00:42 é a última do dia, não a primeira', () => {
  const v = (h: number, m: number) => ({ parte: h * 3600 + m * 60, chega: h * 3600 + m * 60 + 1620, linha: 'E' });
  const n = numerosDe([v(0, 42), v(6, 6), v(9, 0), v(9, 15), v(9, 30), v(9, 45), v(23, 30)])!;
  assert.deepEqual([n.primeira, n.ultima, n.duracaoMin, n.cada], ['06:06', '00:42', 27, 15]);
  assert.equal(textoDuracao(170), '2 h 50 min');
});
