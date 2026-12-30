import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { decidirAvisos, postsDeGreveSemGreve, type CandidatoLike, type EstadoAvisos } from '../src/server/comunidade/avisosDecisao.ts';
import { aprenderLinhas } from '../src/server/comunidade/linhasNovas.ts';
import { celebracaoDoDia, celebracoesDoAno, festasDoDia } from '../src/utils/festas.ts';
import { avisoDaCp } from '../src/server/centralAlertsEngine.ts';

const estado = (dia: string, hora: number, ja: string[] = [], grupos: Record<string, number> = {}): EstadoAvisos => {
  const agoraMs = Date.parse(`${dia}T${String(hora).padStart(2, '0')}:00:00Z`);
  return { agoraMs, hora, amanha: new Date(Date.parse(`${dia}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10), jaPublicados: new Set(ja), ultimoPorGrupo: new Map(Object.entries(grupos)), naoUrgentes24h: 0, ultimoNaoUrgenteMs: 0, fogos24h: 0, ultimoFogoMs: 0 };
};
const vazio = { candidatos: [] as CandidatoLike[], incidentes: [], feriados: [], festas: [] };
const greve = (id: string, dia: string): CandidatoLike => ({ id: `oficial:${id}`, grupo: 'greve:metro-porto', pausaHoras: 36, titulo: 'Greve · Metro do Porto', corpo: 'Greve no Metro do Porto · quinta, 31 de dezembro', distritos: [], urgente: false, categoria: 'greve', dia });

test('a mesma greve, primeiro nas notícias e depois no operador, sai uma vez; na véspera há um lembrete, uma vez', () => {
  const p1 = decidirAvisos({ ...vazio, candidatos: [greve('noticia', '2026-12-31')] }, estado('2026-12-23', 9));
  assert.equal(p1[0].tipo, 'greve');
  const ja = p1[0].ids.map((x) => x.id), t = Date.parse('2026-12-23T09:00:00Z');
  assert.equal(decidirAvisos({ ...vazio, candidatos: [greve('operador', '2026-12-31')] }, estado('2026-12-26', 9, ja, { 'greve:metro-porto': t })).length, 0);
  const l = decidirAvisos({ ...vazio, candidatos: [greve('operador', '2026-12-31')] }, estado('2026-12-30', 18, ja, { 'greve:metro-porto': t }));
  assert.equal(l[0].post.titulo, 'Amanhã há greve · Metro do Porto');
  assert.equal(decidirAvisos({ ...vazio, candidatos: [greve('operador', '2026-12-31')] }, estado('2026-12-30', 19, [...ja, ...l[0].ids.map((x) => x.id)], { 'greve:metro-porto': t })).length, 0);
});

test('mudanças de horário: um resumo por dia ao fim da tarde, com as de Natal primeiro e sem repetir', () => {
  const m = (id: string, titulo: string, natal = false) => ({ id, operador: 'STCP', titulo, natal, inicioMs: Date.parse('2026-12-24T00:00:00Z') });
  const mudancas = [m('a', 'Alteração de percurso na Rua do Campo Alegre'), m('b', 'Todas as ligações fluviais, 24 dez', true)];
  assert.equal(decidirAvisos({ ...vazio, mudancas }, estado('2026-12-23', 11)).length, 0);
  const p = decidirAvisos({ ...vazio, mudancas }, estado('2026-12-23', 18));
  assert.equal(p[0].tipo, 'mudancas');
  assert.match(p[0].post.titulo, /Natal e Ano Novo/);
  assert.ok(p[0].post.texto.indexOf('fluviais') < p[0].post.texto.indexOf('Campo Alegre'));
  assert.equal(decidirAvisos({ ...vazio, mudancas }, estado('2026-12-24', 18, p[0].ids.map((x) => x.id))).length, 0);
});

test('linhas novas: a primeira leitura só aprende; depois anuncia ao segundo dia; trocar os nomes todos não é novidade', () => {
  const b = new DatabaseSync(':memory:');
  const l = (numero: string, feed = 'stcp') => ({ feed, operador: feed.toUpperCase(), numero, nome: `Linha ${numero}` });
  const base = ['200', '201', '202'].map((n) => l(n));
  assert.equal(aprenderLinhas(b, '2027-01-01', base).length, 0);
  assert.equal(aprenderLinhas(b, '2027-01-02', [...base, l('999')]).length, 0);
  assert.equal(aprenderLinhas(b, '2027-01-02', [...base, l('999')]).length, 0);
  const n = aprenderLinhas(b, '2027-01-03', [...base, l('999')]);
  assert.deepEqual(n.map((x) => [x.operador, x.operadorNovo, x.linhas.map((y) => y.numero)]), [['STCP', false, ['999']]]);
  assert.equal(aprenderLinhas(b, '2027-01-04', [...base, l('999')]).length, 0);
  const outros = ['A', 'B', 'C', 'D'].map((x) => l(x));
  aprenderLinhas(b, '2027-01-05', outros);
  assert.equal(aprenderLinhas(b, '2027-01-06', outros).length, 0);
  aprenderLinhas(b, '2027-01-06', [...outros, l('1', 'novo')]);
  assert.equal(aprenderLinhas(b, '2027-01-07', [...outros, l('1', 'novo')])[0].operadorNovo, true);
});

test('festas: ligam e desligam sozinhas em todos os anos, e a prenda da véspera e do dia é a mesma', () => {
  for (const ano of [2026, 2027, 2028, 2040]) {
    assert.equal(celebracaoDoDia(`${ano}-12-23`), null);
    assert.equal(celebracaoDoDia(`${ano}-12-24`)?.id, `natal-${ano}`);
    assert.equal(celebracaoDoDia(`${ano}-12-25`)?.id, `natal-${ano}`);
    assert.equal(celebracaoDoDia(`${ano}-12-26`), null);
    assert.equal(celebracaoDoDia(`${ano}-12-31`)?.id, `ano-novo-${ano + 1}`);
    assert.equal(celebracaoDoDia(`${ano + 1}-01-01`)?.id, `ano-novo-${ano + 1}`);
    assert.equal(celebracaoDoDia(`${ano + 1}-01-02`), null);
    assert.equal(new Set(celebracoesDoAno(ano).map((c) => c.vista)).size, celebracoesDoAno(ano).length);
    assert.equal(festasDoDia(`${ano}-12-24`)[0].titulo, 'Feliz Natal!');
  }
});

test('a CP a falar de greve no meio de um aviso de mau tempo não é uma greve', () => {
  const campo = (name: string, data: string) => ({ name, label: '', contentFieldValue: { data } });
  const aviso = (titulo: string, lead: string, corpo: string) => avisoDaCp({ friendlyUrlPath: 'x', contentFields: [campo('Text48691729', titulo), campo('Campo69402820', lead), campo('RichText98970637', corpo), campo('Date35268359', '2026-12-19T00:00:00Z'), campo('Field40441023', '2026-12-20T00:00:00Z')] });
  const mau = aviso('Linha de Cascais, aviso meteorológico, 19 e 20 de dezembro', 'Possíveis perturbações na circulação devido ao mau tempo.', 'Recordamos que continua em vigor a greve anunciada.');
  assert.ok(mau); assert.notEqual(mau!.tipo, 'greve');
  assert.equal(aviso('Greve de 17 de dezembro a 1 de janeiro', '', 'Pode haver supressões.')!.tipo, 'greve');
});

test('um post sobre uma greve tirada de uma notícia sai se a greve deixar de existir; os outros ficam', () => {
  const post = (publicacaoId: string, ...ids: string[]) => ({ publicacaoId, ids });
  const falso = post('falso', 'oficial:noticia-greve-metro-do-porto-2027-01-09', 'greve-dia:greve:cp:2027-01-09');
  const verdade = post('verdade', 'oficial:noticia-greve-metro-do-porto-2026-12-31', 'greve-dia:greve:metro-porto:2026-12-31');
  const oficial = post('oficial', 'oficial:mp-667', 'greve-dia:greve:metro-porto:2027-01-20');
  const mp = { id: 'mp-667', operador: 'Metro do Porto', inicio: '2026-12-31T00:00:00.000Z', fim: '2027-01-01T23:59:59.999Z', status: 'Futuro' };
  const posts = [falso, verdade, oficial];
  assert.deepEqual(postsDeGreveSemGreve(posts, [mp], '2026-12-30'), ['falso'], 'a verdadeira passou das notícias para o operador e fica');
  assert.deepEqual(postsDeGreveSemGreve(posts, [mp, { id: 'noticia-greve-metro-do-porto-2027-01-09', operador: 'Metro do Porto', inicio: '2027-01-09T00:00:00.000Z', status: 'Futuro' }], '2026-12-30'), []);
  assert.deepEqual(postsDeGreveSemGreve(posts, [{ ...mp, status: 'Cancelado' }], '2026-12-30'), ['falso', 'verdade'], 'desconvocada: sai');
  assert.deepEqual(postsDeGreveSemGreve(posts, [], '2027-01-10'), [], 'dias que já passaram não se mexem');
});

test('viagens de reforço e os números da FlixBus não são linhas novas', () => {
  const b = new DatabaseSync(':memory:');
  const l = (feed: string, numero: string, nome: string) => ({ feed, operador: feed, numero, nome });
  const antes = [l('flixbus_pt', '1012', 'Lisboa - Lagos'), l('stcp', '200', 'Bolhão')];
  const depois = [...antes, l('flixbus_pt', 'N1155B', 'Booster'), l('flixbus_pt', '1099', 'Porto - Faro'), l('stcp', '200R', 'Reforço 200'), l('stcp', '998', 'Nova'), l('stcp', '22', 'Carmo - Batalha'), l('stcp', '1', 'Infante - Passeio Alegre')];
  aprenderLinhas(b, '2027-01-01', antes);
  aprenderLinhas(b, '2027-01-02', depois);
  assert.deepEqual(aprenderLinhas(b, '2027-01-03', depois).map((x) => [x.operador, x.linhas.map((y) => y.numero)]), [['stcp', ['998']]]);
  assert.equal(aprenderLinhas(b, '2027-01-04', depois).length, 0);
});
