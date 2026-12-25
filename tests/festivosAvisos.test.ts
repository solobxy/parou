import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisosFestivos } from '../src/server/festivosAvisos';

const agora = new Date('2026-12-25T18:00:00Z');
const T = 'https://tub.pt/noticia/1797/';

test('um aviso por operador e por dia, com o resumo no título e o endereço oficial', () => {
  const [a] = avisosFestivos([{ feeds: ['tub_braga'], dia: '2026-12-31', resumo: 'Horário de sábado; termina às 19h00', fonte: T }], agora);
  assert.equal(a.título, '31 de dezembro: horário de sábado; termina às 19h00');
  assert.equal(a.operador, 'TUB'); assert.equal(a.source_url, T); assert.equal(a.status, 'Futuro'); assert.equal(a.tipo, 'alteração de horário');
  assert.equal(a.start_datetime, '2026-12-31T00:00:00.000Z'); assert.equal(a.end_datetime, '2027-01-01T00:00:00.000Z');
});
test('as duas redes do Cávado dão um só aviso', () => {
  assert.equal(avisosFestivos([{ feeds: ['mov_cavado', 'transdev_cavado'], dia: '2027-01-01', resumo: 'Não há autocarros', fonte: T }], agora).length, 1);
});
test('UNIR: as zonas juntas no mesmo aviso, e diz quando a hora é a do ano passado', () => {
  const l = avisosFestivos([{ feeds: ['unirh'], dia: '2026-12-31', resumo: 'Gaia e Espinho: termina às 18h30', fonte: T, previsto: true }, { feeds: ['unirh'], dia: '2026-12-31', resumo: 'Póvoa de Varzim e Vila do Conde: termina às 17h30', fonte: 'https://x.pt/' }], agora);
  assert.equal(l.length, 1); assert.equal(l[0].título, '31 de dezembro: horário especial');
  assert.match(l[0].descrição, /Gaia e Espinho: termina às 18h30\. Póvoa/); assert.match(l[0].descrição, /do ano passado/); assert.equal(l[0].source_url, 'https://x.pt/');
});
test('dias passados, longínquos ou de redes desconhecidas ficam de fora', () => {
  const r = (feeds: string[], dia: string) => ({ feeds, dia, resumo: 'x', fonte: T });
  assert.deepEqual(avisosFestivos([{ ...r(['smtuc'], '2027-01-01'), resumo: 'Horário de domingo' }, r(['tub_braga'], '2026-12-24'), r(['tub_braga'], '2027-04-04'), r(['nao_existe'], '2026-12-31')], agora), []);
});
