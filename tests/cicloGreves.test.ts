import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoGreveOficial, encerramentosDasNoticias, grevesDasNoticias } from '../src/server/grevesNoticias';
import { aplicarEncerramentos, classificarCiclo, confirmacaoSuficiente } from '../src/server/cicloGreves';
import { greveDoTroco, grevesDosAvisos } from '../src/server/grevesPlaneador';

const lx = (s: string) => Date.parse(`${s}:00Z`);

test('ciclo: greve anunciada, serviços mínimos, desconvocada dois dias antes', () => {
  const agora = new Date('2026-12-28T19:00:00Z');
  const anuncio = { titulo: 'Sindicato convoca greve da Carris para 30 de dezembro', resumo: 'Pré-aviso de greve na Carris para 30 de dezembro de 2026.', data: '2026-12-20T09:00:00.000Z', url: 'https://rtp/anuncio', fonte: 'RTP Notícias' };
  const minimos = { titulo: 'Decisão de serviços mínimos para greve na Carris', resumo: 'Foi proferida Decisão a 28 de dezembro de 2026. Greve de 24 horas no dia 30 de dezembro de 2026. Serviços mínimos entre as 07h00 e as 09h00.', data: '2026-12-28T10:00:00.000Z', url: 'https://ces.pt/carris', fonte: 'Conselho Económico e Social' };
  const g1 = grevesDasNoticias([anuncio, minimos] as any, agora);
  assert.equal(g1.length, 1);
  assert.equal(g1[0].operador, 'Carris');
  assert.ok(g1[0].start_datetime.startsWith('2026-12-30'));
  const chamada = { titulo: 'Greve da Carris de 30 de dezembro desconvocada após acordo', resumo: 'O sindicato desconvocou a greve. Não haverá greve na Carris.', data: '2026-12-28T18:00:00.000Z', url: 'https://publico/acordo', fonte: 'Público' };
  const g2 = grevesDasNoticias([anuncio, minimos, chamada] as any, agora);
  assert.equal(g2.length, 0, 'desconvocada antes de começar: não fica aviso');
  const vivos = g1.map((a) => ({ ...a }));
  aplicarEncerramentos(vivos, encerramentosDasNoticias([chamada] as any, agora), agora);
  assert.equal(vivos[0].status, 'Cancelado');
  assert.equal(vivos[0].encerrada_por, 'https://publico/acordo');
  assert.equal(grevesDosAvisos(vivos, agora.getTime()).length, 0);
});

test('ciclo: greve termina mais cedo e a circulação é retomada às 10h', () => {
  const agora = new Date('2026-12-30T09:00:00Z');
  const anuncio = { titulo: 'Greve na Carris a 30 de dezembro: pré-aviso de 24 horas', resumo: '', data: '2026-12-20T09:00:00.000Z', url: 'https://rtp/c', fonte: 'RTP Notícias' };
  const [g] = grevesDasNoticias([anuncio] as any, agora);
  assert.ok(g);
  const retoma = { titulo: 'Greve da Carris terminou mais cedo: circulação retomada às 10h', resumo: 'A greve acabou mais cedo. Circulação retomada às 10h00.', data: '2026-12-30T09:30:00.000Z', url: 'https://obs/retoma', fonte: 'Observador' };
  const vivos = [{ ...g }];
  aplicarEncerramentos(vivos, encerramentosDasNoticias([retoma] as any, new Date('2026-12-30T10:05:00Z')), new Date('2026-12-30T10:05:00Z'));
  assert.equal(vivos[0].encerrada_por, 'https://obs/retoma');
  assert.ok(Date.parse(String(vivos[0].end_datetime)) <= Date.parse('2026-12-30T10:00:00.000Z') + 60_000, String(vivos[0].end_datetime));
  const depois = grevesDosAvisos(vivos, Date.parse('2026-12-30T10:30:00Z'));
  assert.equal(greveDoTroco('carris', lx('2026-12-30T10:30'), depois, { linha: '728' }), undefined);
});

test('ciclo: greve adiada muda a janela para a nova data', () => {
  const agora = new Date('2026-12-26T12:00:00Z');
  const anuncio = { titulo: 'STCP: pré-aviso de greve para 30 de dezembro', resumo: '', data: '2026-12-18T09:00:00.000Z', url: 'https://jn/stcp', fonte: 'Jornal de Notícias' };
  const [g] = grevesDasNoticias([anuncio] as any, agora);
  assert.ok(g?.start_datetime.startsWith('2026-12-30'));
  const adiada = { titulo: 'Greve da STCP adiada para 5 de janeiro', resumo: 'A greve de 30 de dezembro foi adiada para 5 de janeiro.', data: '2026-12-26T11:00:00.000Z', url: 'https://rtp/adiada', fonte: 'RTP Notícias' };
  const vivos = [{ ...g }];
  aplicarEncerramentos(vivos, encerramentosDasNoticias([adiada] as any, agora), agora);
  assert.ok(String(vivos[0].start_datetime).startsWith('2027-01-05'), vivos[0].start_datetime);
  assert.equal(vivos[0].encerrada_por, 'https://rtp/adiada');
  const novos = grevesDasNoticias([anuncio, adiada] as any, agora);
  assert.equal(novos.length, 1);
  assert.ok(novos[0].start_datetime.startsWith('2027-01-05'), novos[0].start_datetime);
});

test('ciclo: greve parcial de poucas horas no próprio dia', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const n = { titulo: 'Metro de Lisboa com greve parcial a 30 de dezembro entre as 10h00 e as 14h00', resumo: 'Pré-aviso de greve parcial entre as 10h00 e as 14h00 do dia 30 de dezembro.', data: '2026-12-22T09:00:00.000Z', url: 'https://publico/ml', fonte: 'Público' };
  const [g] = grevesDasNoticias([n] as any, agora);
  assert.ok(g);
  assert.equal(g.start_datetime, '2026-12-30T10:00:00.000Z');
  assert.equal(g.end_datetime, '2026-12-30T14:00:00.000Z');
  const avisos = grevesDosAvisos([g], agora.getTime());
  assert.equal(greveDoTroco('metro_lisboa', lx('2026-12-30T09:00'), avisos, { linha: 'AZ' }), undefined);
  assert.ok(greveDoTroco('metro_lisboa', lx('2026-12-30T11:00'), avisos, { linha: 'AZ' }));
  assert.equal(greveDoTroco('metro_lisboa', lx('2026-12-30T15:00'), avisos, { linha: 'AZ' }), undefined);
});

test('ciclo: «possível greve» e «ameaça de greve» não criam greve', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const rumor = { titulo: 'Possível greve na CP na próxima semana', resumo: 'Há ameaça de greve, ainda sem pré-aviso confirmado.', data: '2026-12-27T09:00:00.000Z', url: 'https://cm/rumor', fonte: 'Correio da Manhã' };
  const ameaca = { titulo: 'Sindicatos ameaçam com greve na Fertagus', resumo: 'Ponderam fazer greve se não houver acordo.', data: '2026-12-27T10:00:00.000Z', url: 'https://rtp/ameaca', fonte: 'RTP Notícias' };
  assert.equal(classificarCiclo(`${rumor.titulo}. ${rumor.resumo}`), 'rumor');
  assert.equal(grevesDasNoticias([rumor, ameaca] as any, agora).length, 0);
  assert.equal(confirmacaoSuficiente(['RTP Notícias'], [`${ameaca.titulo}. ${ameaca.resumo}`], true), false);
});

test('ciclo: duas fontes com horas de fim diferentes — fica a mais específica', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const a = { titulo: 'Greve na STCP a 30 de dezembro', resumo: 'Pré-aviso de greve na STCP para 30 de dezembro.', data: '2026-12-20T09:00:00.000Z', url: 'https://rtp/stcp', fonte: 'RTP Notícias' };
  const b = { titulo: 'Greve na STCP a 30 de dezembro termina às 10h00', resumo: 'A paralisação termina às 10h00.', data: '2026-12-21T09:00:00.000Z', url: 'https://publico/stcp', fonte: 'Público' };
  const [g] = grevesDasNoticias([a, b] as any, agora);
  assert.ok(g);
  assert.equal(g.end_datetime, '2026-12-30T10:00:00.000Z');
});

test('ciclo: o aviso oficial do operador manda sobre a notícia', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const oficial = avisoGreveOficial({
    operador: 'Carris', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa'],
    titulo: 'Pré-aviso de greve a 30 de dezembro entre as 06h00 e as 09h00',
    texto: 'A Carris informa que há pré-aviso de greve no dia 30 de dezembro entre as 06h00 e as 09h00.',
    publicada: '2026-12-22T10:00:00.000Z', url: 'https://www.carris.pt/greve', fonte: 'Operadores — avisos oficiais',
  }, agora);
  assert.ok(oficial && !('anulada' in oficial));
  const noticia = { titulo: 'Greve na Carris a 30 de dezembro durante todo o dia', resumo: 'Pré-aviso de greve de 24 horas.', data: '2026-12-21T09:00:00.000Z', url: 'https://obs/carris', fonte: 'Observador' };
  assert.equal(grevesDasNoticias([noticia] as any, agora, [oficial as any]).length, 0, 'com aviso oficial, a notícia não alarga a janela');
  assert.equal((oficial as any).start_datetime, '2026-12-30T06:00:00.000Z');
  assert.equal((oficial as any).end_datetime, '2026-12-30T09:00:00.000Z');
});

test('ciclo: uma notícia não desfaz o aviso oficial ainda publicado', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const oficial: any = {
    id: 'oficial-greve-carris-2026-12-30', tipo: 'greve', status: 'Futuro', operador: 'Carris',
    título: 'Pré-aviso de greve', descrição: '', start_datetime: '2026-12-30T00:00:00.000Z', end_datetime: '2026-12-30T23:59:59.999Z',
    source: 'Operadores — avisos oficiais', source_url: 'https://www.carris.pt/greve',
  };
  const chamada = { titulo: 'Greve da Carris desconvocada', resumo: '', data: '2026-12-28T18:00:00.000Z', url: 'https://publico/x', fonte: 'Público' };
  aplicarEncerramentos([oficial], encerramentosDasNoticias([chamada] as any, agora), agora);
  assert.equal(oficial.status, 'Futuro', 'o operador ainda não desconvocou no site');
});
