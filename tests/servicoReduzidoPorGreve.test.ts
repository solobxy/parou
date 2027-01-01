import test from 'node:test';
import assert from 'node:assert/strict';
import { avisosFixos } from '../src/server/avisosFixos';
import { mudancaPorGreve, semNoticiaRepetida } from '../src/server/alertasEngine';

// A 1/1/2027 as páginas /greves só tinham a greve total do Metro do Porto (até 1/1). A parcial, de 2 a 8, estava nos avisos como
// «alteração de horário»: no dia 2 a página dizia que não havia greve, com a linha do aeroporto a meio gás.
const aviso = (tipo: string, operador: string, titulo: string, descricao: string) => ({ tipo, operador, 'título': titulo, 'descrição': descricao }) as any;

test('menos serviço por causa da greve do próprio operador conta como greve', () => {
  const mp = avisosFixos(new Date('2027-01-02T10:00:00Z')).find((a) => a.operador === 'Metro do Porto')!;
  assert.equal(mudancaPorGreve(mp), true);
  assert.equal(mudancaPorGreve(aviso('alteração de horário', 'Fertagus', 'Horário reduzido a 12 de março', 'Devido à greve dos maquinistas, circulam menos comboios.')), true);
  assert.equal(mudancaPorGreve(aviso('cancelamento', 'Horários do Funchal', 'Viagens suprimidas', 'Na sequência da greve convocada pelo STRAMM, não se realizam as carreiras da manhã.')), true);
  assert.equal(mudancaPorGreve(aviso('novo horário', 'Transtejo Soflusa', 'Travessias por motivo de greve', 'Horário especial na ligação do Seixal.')), true);
});

test('quem não faz a greve não fica em greve', () => {
  assert.equal(mudancaPorGreve(aviso('alteração de horário', 'STCP', 'Mais autocarros na linha 500', 'Devido à greve do Metro do Porto, a linha 500 tem outro horário.')), false);
  assert.equal(mudancaPorGreve(aviso('reforço de serviço', 'Carris', 'Reforço', 'Devido à greve, há mais autocarros.')), false);
  assert.equal(mudancaPorGreve(aviso('desvio', 'Carris', 'Desvio na Avenida', 'Devido à greve geral e à manifestação, a 736 desvia.')), false);
  assert.equal(mudancaPorGreve(aviso('alteração de horário', 'TUB', 'Horário de Carnaval', 'As linhas têm horário de domingo.')), false);
  assert.equal(mudancaPorGreve(aviso('alteração de horário', 'CP', 'Serviço normalizado', 'Apesar da greve, os comboios circulam com o horário habitual.')), false);
});

test('nas páginas: hoje até 1/1 e depois 2/1 a 8/1; com as duas a decorrer só fica a que acaba mais tarde', async () => {
  const { _paginas } = await import('../src/server/seo/paginas');
  const d = (x: number) => new Date(Date.now() + x * 86_400_000).toISOString();
  const dm = (x: number) => new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Lisbon' }).format(new Date(Date.now() + x * 86_400_000));
  const g = (id: string, inicio: string, fim: string, aDecorrer: boolean): any => ({ id, titulo: id, resumo: '', operador: 'Metro do Porto', inicio, fim, aDecorrer, url: '', fonte: '', origem: 'operador', publicada: null, chaves: ['metro-porto'], geral: false, tipo: 'greve', perturbacoes: [] });
  _paginas.semearGreves([g('total', d(-1), d(0.001), true), g('menos metros', d(2), d(8), false)]);
  assert.match(await _paginas.paginaGreves(), new RegExp(`Metro do Porto \\(até ${dm(0.001)} e ${dm(2)} a ${dm(8)}\\)`));
  const { OPERADORES_GREVE } = await import('../src/server/seo/paginas');
  const op = await _paginas.paginaGrevesOperador(OPERADORES_GREVE.find((o) => o.slug === 'metro-do-porto')!);
  assert.match(op.replace(/<[^>]+>/g, ''), /A seguir, a partir de [^.]+ \(«menos metros»\)\./);
  _paginas.semearGreves([g('parcial', d(-3), d(8), true), g('menos metros', d(-1), d(7), true)]);
  const h = await _paginas.paginaGreves();
  assert.match(h, new RegExp(`Metro do Porto \\(até ${dm(8)}\\)`));
  assert.doesNotMatch(h, new RegExp(`até ${dm(8)} e até`));
  assert.doesNotMatch(await _paginas.paginaGrevesOperador(OPERADORES_GREVE.find((o) => o.slug === 'metro-do-porto')!), /A seguir, a partir de/);
});

test('o aviso feito das notícias sai quando o do operador já está em vigor, e nunca antes', () => {
  const g = (id: string, fonte: string, aDecorrer: boolean, chaves = ['metro-porto']): any => ({ id, fonte, aDecorrer, chaves, origem: 'operador', tipo: 'greve' });
  const ids = (x: any[]) => x.map((y) => y.id).join(' ');
  const m = new Set(['mudanca']);
  assert.equal(ids(semNoticiaRepetida([g('noticia', 'Notícia — Jornal', true), g('mudanca', 'Avisos oficiais do operador', true)], m)), 'mudanca');
  assert.equal(ids(semNoticiaRepetida([g('noticia', 'Notícia — Jornal', true), g('mudanca', 'Avisos oficiais do operador', false)], m)), 'noticia mudanca');
  assert.equal(ids(semNoticiaRepetida([g('noticia', 'Notícia — Jornal', true, ['cp']), g('mudanca', 'Avisos oficiais do operador', true)], m)), 'noticia mudanca');
  assert.equal(ids(semNoticiaRepetida([g('oficial', 'Metro do Porto — avisos', true), g('mudanca', 'Avisos oficiais do operador', true)], m)), 'oficial mudanca');
});
