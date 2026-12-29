// Nenhuma frase das publicações automáticas, das imagens ou das janelas de festa pode ficar em português noutra língua.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { celebracoesDoAno, festasDoAno } from '../src/utils/festas';
import { linhaDeNomes, textosDoCartaz, type DadosCartaz } from '../src/utils/cartazAviso';
import { cartazDaNovidade } from '../src/config/novidadesCenas';
import { NOVIDADES } from '../src/config/novidades';
import { MODELOS, traduzirCartaz, traduzirQuando, traduzirTexto, type Idioma2 } from '../src/utils/traduzirPost';
import * as T from '../src/server/comunidade/avisosTextos';

const LINGUAS = { en: 'en-GB', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', nl: 'nl-NL', pl: 'pl-PL' } as const;
async function idioma(l: keyof typeof LINGUAS): Promise<Idioma2 & { d: Record<string, string> }> {
  const app = (await import(`../src/i18n/${l}`))[l.toUpperCase()] as Record<string, string>;
  const com = (await import(`../src/i18n/comunidade/${l}`)).COMUNIDADE as Record<string, string>;
  const d = { ...com, ...app };
  return { d, locale: LINGUAS[l], tem: (k) => k in d, t: (k, v) => (d[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(v?.[n] ?? `{${n}}`)) };
}
type P = { titulo: string; texto: string; cartaz?: DadosCartaz };
const posts = (): P[] => {
  const p: P[] = [];
  for (const ano of [2026, 2027, 2031]) p.push(...(festasDoAno(ano) as P[]), ...celebracoesDoAno(ano).map((c) => ({ titulo: c.titulo, texto: c.mensagem })));
  p.push(T.postIncendios([{ concelho: 'Arouca', distrito: 'Aveiro', humanos: 320, terrestres: 90, aereos: 6 }]));
  p.push(T.postIncendios([{ concelho: 'Arouca', distrito: 'Aveiro', humanos: 320, terrestres: 90, aereos: 6 }, { concelho: 'Pombal', distrito: 'Leiria', humanos: 200, terrestres: 50, aereos: 0 }]));
  const tipos = ['Precipitação', 'Vento', 'Trovoada', 'Neve', 'Nevoeiro', 'Agitação marítima', 'Tempo Quente', 'Tempo Frio'];
  for (const t of tipos) for (const atualizacao of [false, true]) for (const [v, l] of [[['Porto'], ['Lisboa', 'Faro']], [['Porto', 'Braga'], []], [[], ['Bragança']]] as [string[], string[]][]) p.push(T.postAvisosTempo({ vermelhos: v, laranjas: l, tipos: [t], quando: 'até sáb às 18:00', atualizacao }));
  p.push(T.postFeriado({ nome: 'Dia de Portugal', diaSemana: 'quarta-feira', data: '2026-06-10' } as any));
  p.push(T.postMudancas([{ operador: 'STCP', titulo: 'XPTO' }], true), T.postMudancas([{ operador: 'STCP', titulo: 'XPTO' }], false));
  p.push(T.postLinhasNovas({ operador: 'STCP', linhas: [{ numero: '9', nome: 'XPTO' }], operadorNovo: false } as any), T.postLinhasNovas({ operador: 'STCP', linhas: [{ numero: '9', nome: 'XPTO' }], operadorNovo: true } as any));
  p.push(T.postLembreteGreve({ operador: 'CP', corpo: 'XPTO' }), T.postPerturbacao({ titulo: 'CP', corpo: 'XPTO' }));
  return p;
};

describe('publicações automáticas noutras línguas', () => {
  for (const l of Object.keys(LINGUAS) as (keyof typeof LINGUAS)[]) {
    it(`${l}: textos, imagens e títulos têm tradução`, async () => {
      const i = await idioma(l);
      const faltam = new Set<string>();
      const falta = (s: string) => { if (!/XPTO|· 9$/.test(s)) faltam.add(s); };
      for (const p of posts()) {
        traduzirTexto(p.titulo, i, falta);
        traduzirTexto(p.texto, i, falta);
        if (p.cartaz) traduzirCartaz(textosDoCartaz(p.cartaz), i, falta, linhaDeNomes(p.cartaz));
      }
      // o texto das novidades também: a 23/12/2026 só o título estava traduzido, e a tradução automática tinha acabado por esse dia
      for (const n of NOVIDADES) { const cartaz = cartazDaNovidade(n.titulo); if (cartaz) traduzirCartaz(textosDoCartaz(cartaz), i, falta); else traduzirTexto(n.titulo, i, falta); if (n.comunidade) traduzirTexto(n.comunidade, i, falta); }
      for (const m of MODELOS) if (!i.tem(m)) faltam.add(m);
      assert.deepEqual([...faltam], []);
    });
    it(`${l}: as partes que mudam são as mesmas`, async () => {
      const com = (await import(`../src/i18n/comunidade/${l}`)).COMUNIDADE as Record<string, string>;
      const partes = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join();
      for (const [k, v] of Object.entries(com)) { assert.ok(v.trim(), k); assert.equal(partes(v), partes(k), k); }
    });
  }
  it('datas e listas ficam na língua certa', async () => {
    const en = await idioma('en');
    assert.equal(traduzirTexto('Greve · Metro de Lisboa', en), 'Strike · Metro de Lisboa');
    assert.match(traduzirTexto('Atualização dos avisos do IPMA. O IPMA emitiu aviso laranja para Porto e Braga: vento, precipitação.', en), /orange warning for Porto and Braga: wind, /);
    assert.equal(traduzirQuando('a partir de quinta-feira, 31 de dezembro às 21:00', en), 'from Thursday, 31 December at 21:00'.replace('Thursday, 31', traduzirQuando('quinta-feira, 31 de dezembro', en).replace(/ December$/, '')));
  });
  it('duas frases seguidas não se misturam e o dia entre parênteses traduz-se', async () => {
    const en = await idioma('en');
    const x = traduzirTexto('O IPMA emitiu aviso vermelho, o nível mais grave, para Porto, Beja e mais 1: agitação marítima. Até domingo, 20 de dezembro às 15:00.', en);
    assert.match(x, /for Porto, Beja and 1 more: rough sea\. Until Sunday,? 20 December at 15:00\.$/);
    const falta: string[] = [];
    assert.match(traduzirTexto('Greve dos XPTO (terça, 22 de dezembro às 00:00).', en, (s) => falta.push(s)), /^Greve dos XPTO \(Tuesday,? 22 December at 00:00\)\.$/);
    assert.deepEqual(falta, ['Greve dos XPTO']);
    assert.equal(traduzirTexto('Greve dos XPTO.', { ...en, feitas: { 'Greve dos XPTO': 'XPTO strike' } }), 'XPTO strike.');
  });
  it('o que as pessoas escrevem usa a tradução automática e o resto fica como está', async () => {
    const en = await idioma('en');
    const faltam: string[] = [];
    assert.equal(traduzirTexto('O 801 não passou hoje.', { ...en, feitas: { 'O 801 não passou hoje.': 'The 801 did not come today.' } }), 'The 801 did not come today.');
    assert.equal(traduzirTexto('O 801 não passou hoje.', en, (s) => faltam.push(s)), 'O 801 não passou hoje.');
    assert.deepEqual(faltam, ['O 801 não passou hoje']);
  });
});
