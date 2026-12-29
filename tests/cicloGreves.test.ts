import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoGreveOficial, encerramentosDasNoticias, grevesDasNoticias } from '../src/server/grevesNoticias';
import { aplicarEncerramentos, classificarCiclo, confirmacaoSuficiente, eAlertaDeNoticia, eAlertaOficial } from '../src/server/cicloGreves';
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
  const agora = new Date('2026-12-28T19:00:00Z');
  const oficial: any = {
    id: 'oficial-greve-carris-2026-12-30', tipo: 'greve', status: 'Futuro', operador: 'Carris',
    título: 'Pré-aviso de greve', descrição: '', start_datetime: '2026-12-30T00:00:00.000Z', end_datetime: '2026-12-30T23:59:59.999Z',
    published_datetime: '2026-12-22T10:00:00.000Z',
    source: 'Operadores — avisos oficiais', source_url: 'https://www.carris.pt/greve',
  };
  const chamada = { titulo: 'Greve da Carris desconvocada', resumo: '', data: '2026-12-28T18:00:00.000Z', url: 'https://publico/x', fonte: 'Público' };
  aplicarEncerramentos([oficial], encerramentosDasNoticias([chamada] as any, agora), agora);
  assert.equal(oficial.status, 'Futuro', 'o operador ainda não desconvocou no site');
});

test('ciclo: a fonte das notícias começa por «Notícia — »; a notícia mexe no aviso de notícia e não no oficial', () => {
  const agora = new Date('2026-12-28T19:00:00Z');
  const noticia = grevesDasNoticias([{ titulo: 'Carris: pré-aviso de greve para 30 de dezembro', resumo: '', data: '2026-12-20T09:00:00.000Z', url: 'https://rtp/carris', fonte: 'RTP Notícias' }] as any, agora)[0];
  assert.ok(noticia);
  assert.match(noticia.source, /^Notícia — /);
  assert.equal(eAlertaDeNoticia(noticia.source), true);
  assert.equal(eAlertaOficial(noticia), false);
  assert.equal(eAlertaDeNoticia('Operadores — avisos oficiais'), false);
  assert.equal(eAlertaOficial({ source: 'Operadores — avisos oficiais' }), true);
  assert.equal(eAlertaOficial({ source: 'CP — avisos oficiais' }), true);
  assert.equal(eAlertaOficial({ source: 'Carris Metropolitana (GTFS-RT)' }), true);
  const oficial: any = { ...noticia, id: 'oficial', source: 'Operadores — avisos oficiais', published_datetime: '2026-12-20T09:00:00.000Z' };
  const chamada = { titulo: 'Greve da Carris de 30 de dezembro desconvocada', resumo: '', data: '2026-12-28T18:00:00.000Z', url: 'https://publico/c', fonte: 'Público' };
  const news = { ...noticia };
  aplicarEncerramentos([news], encerramentosDasNoticias([chamada] as any, agora), agora);
  aplicarEncerramentos([oficial], encerramentosDasNoticias([chamada] as any, agora), agora);
  assert.equal(news.status, 'Cancelado');
  assert.equal(oficial.status, 'Futuro');
});

test('ciclo: Metro do Porto — «retoma circulação após greve total» não acaba a fase parcial até 9 de janeiro', () => {
  const alerta: any = {
    id: 'noticia-greve-metro-do-porto-2026-12-31', tipo: 'greve', status: 'Futuro', operador: 'Metro do Porto',
    título: 'Greve no Metro do Porto', descrição: '', source: 'Notícia — Observador', source_url: 'https://obs/mp',
    start_datetime: '2026-12-31T04:00:00.000Z', end_datetime: '2027-01-09T04:00:00.000Z',
    published_datetime: '2026-12-14T18:00:00.000Z',
    greve_total: [['2026-12-31T04:00:00.000Z', '2027-01-02T04:00:00.000Z']],
  };
  const jn = { titulo: 'Metro do Porto retoma circulação após greve total', resumo: 'A circulação foi retomada após a greve total.', data: '2027-01-02T10:00:00.000Z', url: 'https://jn/retoma', fonte: 'Jornal de Notícias' };
  const rtp = { ...jn, url: 'https://rtp/retoma', fonte: 'RTP Notícias' };
  aplicarEncerramentos([alerta], encerramentosDasNoticias([jn, rtp] as any, new Date('2027-01-02T12:00:00Z')), new Date('2027-01-02T12:00:00Z'));
  assert.equal(alerta.end_datetime, '2027-01-09T04:00:00.000Z');
  assert.equal(alerta.status, 'Futuro');
  assert.equal(alerta.encerrada_por, undefined);
});

test('ciclo: desconvocação de há 30 dias não cancela uma greve nova', () => {
  const agora = new Date('2026-12-28T12:00:00Z');
  const nova = grevesDasNoticias([{ titulo: 'Carris: pré-aviso de greve para 30 de dezembro', resumo: '', data: '2026-12-20T09:00:00.000Z', url: 'https://rtp/nova', fonte: 'RTP Notícias' }] as any, agora);
  assert.equal(nova.length, 1);
  const antiga = { titulo: 'Greve da Carris desconvocada', resumo: 'O sindicato desconvocou a greve.', data: '2026-11-28T10:00:00.000Z', url: 'https://publico/antiga', fonte: 'Público' };
  const vivos = nova.map((a) => ({ ...a }));
  aplicarEncerramentos(vivos, encerramentosDasNoticias([antiga] as any, agora), agora);
  assert.equal(vivos[0].status, 'Futuro');
  assert.equal(grevesDasNoticias([
    { titulo: 'Carris: pré-aviso de greve para 30 de dezembro', resumo: '', data: '2026-12-20T09:00:00.000Z', url: 'https://rtp/nova', fonte: 'RTP Notícias' },
    antiga,
  ] as any, agora).length, 1);
});

test('ciclo: «circulação retomada após avaria» não mexe numa greve', () => {
  const agora = new Date('2026-12-30T12:00:00Z');
  const g = grevesDasNoticias([{ titulo: 'Carris: pré-aviso de greve para 30 de dezembro', resumo: '', data: '2026-12-20T09:00:00.000Z', url: 'https://rtp/c', fonte: 'RTP Notícias' }] as any, agora)[0];
  const avaria = { titulo: 'Metro de Lisboa: circulação retomada após avaria', resumo: 'A circulação na Linha Azul foi retomada após avaria.', data: '2026-12-30T11:00:00.000Z', url: 'https://rtp/avaria', fonte: 'RTP Notícias' };
  assert.equal(classificarCiclo(`${avaria.titulo}. ${avaria.resumo}`), null);
  assert.equal(encerramentosDasNoticias([avaria] as any, agora).length, 0);
  const vivos = [{ ...g }];
  aplicarEncerramentos(vivos, encerramentosDasNoticias([avaria] as any, agora), agora);
  assert.equal(vivos[0].status, g.status);
  assert.equal(vivos[0].end_datetime, g.end_datetime);
});

test('ciclo: duas greves do mesmo operador e desconvocação sem data — ambíguo, nenhuma é tocada', () => {
  const agora = new Date('2026-12-28T19:00:00Z');
  const a: any = {
    id: 'g1', tipo: 'greve', status: 'Futuro', operador: 'Carris', título: 'Greve 30', descrição: '',
    start_datetime: '2026-12-30T00:00:00.000Z', end_datetime: '2026-12-30T23:59:59.999Z',
    published_datetime: '2026-12-20T09:00:00.000Z', source: 'Notícia — RTP Notícias', source_url: 'https://rtp/1', last_update: agora.toISOString(),
  };
  const b: any = {
    ...a, id: 'g2', título: 'Greve 2 jan', start_datetime: '2027-01-02T00:00:00.000Z', end_datetime: '2027-01-02T23:59:59.999Z',
    published_datetime: '2026-12-21T09:00:00.000Z', source_url: 'https://rtp/2',
  };
  const chamada = { titulo: 'Greve da Carris desconvocada', resumo: '', data: '2026-12-28T18:00:00.000Z', url: 'https://publico/amb', fonte: 'Público' };
  aplicarEncerramentos([a, b], encerramentosDasNoticias([chamada] as any, agora), agora);
  assert.equal(a.status, 'Futuro');
  assert.equal(b.status, 'Futuro');
  assert.equal(a.encerrada_por, undefined);
  assert.equal(b.encerrada_por, undefined);
});

test('produção: o aviso oficial do Metro de Lisboa acaba às 02:00 de 1 de janeiro quando o CES o diz', async () => {
  const { afinarFimOficialComFontes } = await import('../src/server/grevesNoticias');
  const oficial: any = {
    id: 'oficial-greve-metro-de-lisboa-2026-12-31', tipo: 'greve', status: 'Futuro', operador: 'Metro de Lisboa',
    título: 'Greve | 31 de dezembro', descrição: 'paralisação do seu serviço no dia 31 de dezembro',
    start_datetime: '2026-12-31T00:00:00.000Z', end_datetime: '2026-12-31T23:59:59.999Z',
    source: 'Operadores — avisos oficiais', published_datetime: '2026-12-17T20:27:55.000Z',
  };
  const ces = {
    titulo: 'Decisão de serviços mínimos para greve na METROPOLITANO DE LISBOA, EPE | VÁRIOS SINDICATOS',
    resumo: 'Greve de 24H00 a todos os horários do dia 31 de dezembro de 2026. Serviços mínimos entre as 19h00 de dia 31 de dezembro e as 02h00 de dia 1 de janeiro.',
    data: '2026-12-28T22:26:31.000Z', url: 'https://ces.pt/ml', fonte: 'Conselho Económico e Social',
  };
  afinarFimOficialComFontes([oficial], [ces] as any);
  assert.equal(oficial.end_datetime, '2027-01-01T02:00:00.000Z');
});

test('produção: a mesma greve do Metro Sul do Tejo fica uma só, a do site oficial', async () => {
  const { semGrevesDuplicadas } = await import('../src/server/centralAlertsEngine');
  const oficial = { tipo: 'greve', status: 'Ativo', operador: 'Metro Sul do Tejo', start_datetime: '2026-12-22T04:00:00.000Z', end_datetime: '2027-01-01T08:00:00.000Z', source: 'Operadores — avisos oficiais' };
  const cortesia = { ...oficial, source: 'Carris Metropolitana (GTFS-RT)' };
  const out = semGrevesDuplicadas([cortesia, oficial]);
  assert.equal(out.length, 1);
  assert.equal(out[0].source, 'Operadores — avisos oficiais');
});

test('produção: «após o fim da greve» no aviso da CP não encolhe a janela a zero', async () => {
  const { avisoDaCp } = await import('../src/server/centralAlertsEngine');
  const { classificarCiclo } = await import('../src/server/cicloGreves');
  const corpo = 'Na sequência da greve convocada pelo SMAQ, preveem-se perturbações nos dias 31 de dezembro e 1 de janeiro. Reembolso até 10 dias após o fim da greve.';
  assert.equal(classificarCiclo(`Greve - Atualização. Circulação nos dias 31 de dezembro e 1 de janeiro. ${corpo}`), null);
  const item = { friendlyUrlPath: 'greve-17dezembro-1janeiro', contentFields: { 'pt-PT': [
    { name: 'Text48691729', contentFieldValue: { data: 'Greve - Atualização - 23-12-2026' } },
    { name: 'Campo69402820', contentFieldValue: { data: 'Circulação nos dias 31 de dezembro e 1 de janeiro.' } },
    { name: 'RichText98970637', contentFieldValue: { data: corpo } },
    { name: 'Date35268359', contentFieldValue: { data: '2026-12-17T00:00:00Z' } },
    { name: 'Field40441023', contentFieldValue: { data: '2027-01-01T00:00:00Z' } },
  ] } };
  const a = avisoDaCp(item, '2026-12-28T23:54:00.000Z')!;
  assert.ok(a);
  assert.equal(a.start_datetime, '2026-12-31T00:00:00.000Z');
  assert.equal(a.end_datetime, '2027-01-01T23:59:59.999Z');
  assert.ok(Date.parse(a.end_datetime!) > Date.parse(a.start_datetime));
});

test('produção: uma janela de greve com início igual ao fim não se mostra', async () => {
  const { janelaDeGreveValida } = await import('../src/server/centralAlertsEngine');
  assert.equal(janelaDeGreveValida({ tipo: 'greve', start_datetime: '2026-12-31T00:00:00.000Z', end_datetime: '2026-12-31T00:00:00.000Z' }), false);
  assert.equal(janelaDeGreveValida({ tipo: 'greve', start_datetime: '2026-12-31T04:00:00.000Z', end_datetime: '2027-01-09T04:00:00.000Z' }), true);
});

test('produção: a greve do Metro do Porto mantém total até 2 de janeiro e parcial até 9', () => {
  const natal = new Date('2026-12-28T20:00:00Z');
  const rtp = { titulo: 'Maquinistas convocam greve total no Metro do Porto no período da passagem de ano', resumo: '', data: '2026-12-15T08:00:00.000Z', url: 'https://rtp/1', fonte: 'RTP Notícias' };
  const obs = { titulo: 'Metro do Porto tem prevista greve total entre as 4h00 de dia 31 de dezembro e as 4h00 de 2 de janeiro, seguindo-se uma greve parcial entre as 4h00 de 2 de janeiro e as 4h00 de 9 de janeiro.', resumo: '', data: '2026-12-14T18:25:00.000Z', url: 'https://obs/lead', fonte: 'Observador' };
  const g = grevesDasNoticias([rtp, obs] as any, natal).filter((x) => x.operador === 'Metro do Porto');
  assert.equal(g.length, 1);
  assert.equal(g[0].start_datetime, '2026-12-31T04:00:00.000Z');
  assert.equal(g[0].end_datetime, '2027-01-09T04:00:00.000Z');
  assert.deepEqual(g[0].greve_total, [['2026-12-31T04:00:00.000Z', '2027-01-02T04:00:00.000Z']]);
});
