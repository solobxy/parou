import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { diasDaGreve, grevesDasNoticias, horaFimEscrita } from '../src/server/grevesNoticias';
import { novaDataAdiada } from '../src/server/cicloGreves';
import { avisoServicoOficial, SITES_OPERADORES } from '../src/server/avisosOperadores';

const em = (iso: string) => DateTime.fromISO(iso, { zone: 'Europe/Lisbon' });
const dias = (t: string, iso: string) => diasDaGreve(t, em(iso)).map((d) => d.toISODate());

// 1/1/2027: uma notícia desse dia sobre a greve de 31 de dezembro criou um aviso de greve do Metro do Porto para 31/12/2027
test('em janeiro, «31 de dezembro» é o dia que passou', () => {
  assert.deepEqual(dias('Metro do Porto. Segundo dia de greve com adesão total. A situação é igual à de quinta-feira, 31 de dezembro', '2027-01-01T16:03:59Z'), ['2026-12-31']);
  const n = { titulo: 'Metro do Porto. Greve dos trabalhadores com adesão total pelo segundo dia seguido', resumo: 'A situação desta sexta-feira é semelhante à de quinta-feira, 31 de dezembro.', fonte: 'Diário de Notícias', url: 'https://exemplo.pt/a', data: '2027-01-01T16:03:59.000Z' };
  for (const agora of ['2027-01-01T17:00:00Z', '2027-01-03T10:00:00Z', '2027-03-01T10:00:00Z'])
    assert.ok(!grevesDasNoticias([n], new Date(agora)).some((a) => String(a.start_datetime) > '2027-01-15'), agora);
});
test('em dezembro, janeiro continua a ser o ano seguinte', () => {
  assert.deepEqual(dias('Greve na CP a 2 de janeiro', '2026-12-20T10:00:00Z'), ['2027-01-02']);
  assert.deepEqual(dias('Greve da Metro do Porto a 31 de dezembro e 1 de janeiro', '2026-12-14T10:00:00Z'), ['2026-12-31', '2027-01-01']);
  assert.deepEqual(dias('Greve na CP a 27 de novembro', '2026-11-10T10:00:00Z'), ['2026-11-27']);
});
test('horas escritas e datas adiadas', () => {
  assert.equal(horaFimEscrita('a greve durou até às 22h00 de 31 de dezembro', em('2027-01-02T10:00:00Z'))?.toISODate(), '2026-12-31');
  assert.equal(horaFimEscrita('greve até às 4h00 de 2 de janeiro', em('2026-12-30T10:00:00Z'))?.toISODate(), '2027-01-02');
  assert.equal(novaDataAdiada('A greve foi adiada para 15 de setembro', em('2027-02-01T10:00:00Z'))?.toISODate(), '2027-09-15');
});

const carris = SITES_OPERADORES.find((s) => s.operador === 'Carris')!;
const aviso = (titulo: string, texto: string, pub: string, agora: string) => avisoServicoOficial(carris, 'https://www.carris.pt/viaje/alteracoes-de-servico/x/', titulo, texto, pub, new Date(agora));
test('aviso de um operador em janeiro: dia de dezembro passou, prazo até dezembro é para a frente', () => {
  const passou = aviso('Alteração de percurso da carreira 758', 'No dia 30 de dezembro a carreira 758 teve o percurso alterado por causa de obras na via.', '2027-01-04T10:00:00Z', '2027-01-05T10:00:00Z');
  assert.ok(!passou || String(passou.start_datetime) < '2027-01-10', JSON.stringify(passou?.start_datetime));
  const intervalo = aviso('Alteração de percurso da carreira 758', 'De 22 a 31 de dezembro a carreira 758 teve o percurso alterado por causa de obras na via.', '2027-01-04T10:00:00Z', '2027-01-05T10:00:00Z');
  assert.ok(!intervalo || String(intervalo.start_datetime) < '2027-01-10', JSON.stringify(intervalo?.start_datetime));
  const prazo = aviso('Alteração de percurso da carreira 758', 'A partir de 11 de janeiro e até 31 de dezembro a carreira 758 tem o percurso alterado por causa de obras na via.', '2027-01-04T10:00:00Z', '2027-01-05T10:00:00Z');
  assert.equal(String(prazo?.start_datetime).slice(0, 10), '2027-01-11');
  assert.ok(String(prazo?.end_datetime) >= '2027-12-31', String(prazo?.end_datetime));
});
