import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoGreveOficial, grevesDasNoticias } from '../src/server/grevesNoticias';
import { horaFimEscrita } from '../src/server/grevesNoticias';
import { grevesDosAvisos, greveDoTroco, diasDaCp } from '../src/server/grevesPlaneador';
import { avisoDoSite, eGreveQueAcabou } from '../src/server/avisosOperadores';
import { greveAcabada } from '../src/server/centralAlertsEngine';
import { DateTime } from 'luxon';

// Textos verdadeiros de dezembro de 2026 (auditoria de 22/12)
const MTS = 'A MTS recebeu um pré-aviso de greve, convocada pelo Sindicato Nacional dos Maquinistas dos Caminhos de Ferro Portugueses, para o período compreendido entre as 04h00 do dia 22 de dezembro de 2026 e as 08h00 do dia 1 de janeiro de 2027. A greve abrange a prestação de todo e qualquer trabalho nos seguintes períodos: . Das 04h00 do dia 22 de dezembro às 04h00 do dia 24 de dezembro;. Das 19h00 do dia 24 de dezembro às 08h00 do dia 25 de dezembro;. Das 20h00 do dia 31 de dezembro às 08h00 do dia 1 de janeiro de 2027. A MTS informa que poderão ocorrer fortes perturbações na circulação, com possíveis constrangimentos e alterações ao serviço ao longo deste período. Entre as 04h00 e as 19h00 do dia 24 de dezembro e, entre as 08h00 do dia 25 de dezembro e as 20h00 do dia 31 de dezembro, a greve abrange as duas últimas horas do período de trabalho. No âmbito dos serviços mínimos decretados, nos dias 22, 23, 28, 29 e 30 de dezembro será assegurada a circulação na Linha 3 (Cacilhas/Universidade) entre as 07h00 e as 09h00 e entre as 17h00 e as 19h00.';
const CP = 'Entre 19 e 23 de dezembro, preveem-se fortes perturbações na circulação dos Comboios Urbanos de Lisboa, com uma redução significativa do número de comboios em circulação e a possibilidade de períodos prolongados sem serviço ferroviário, sobretudo nas linhas de Sintra e do Sado. Preveem-se, ainda, impactos relevantes na circulação de comboios nos seguintes dias/serviços: Alfa Pendular e Intercidades: 19 e 31 de dezembro e 1 de janeiro; Regional e InterRegional: 19 e 31 de dezembro; Urbanos do Porto: 19 e 31 de dezembro; Urbanos de Coimbra: 19 e 31 de dezembro. Recomendamos aos Clientes que consultem a informação.';
const agora = new Date('2026-12-22T13:00:00Z');
const lx = (s: string) => Date.parse(`${s}:00Z`); // em dezembro Lisboa = UTC

test('greve total só nos períodos anunciados; no resto pode falhar, mas não se diz que não há serviço', () => {
  const a: any = avisoGreveOficial({ operador: 'Metro Sul do Tejo', regiao: '', municipios: [], titulo: 'Pré-Aviso de Greve de 22 de Dezembro a 1 de Janeiro', texto: MTS, publicada: '2026-12-17T14:54:31.000Z', url: 'https://www.mts.pt/', fonte: 'Operadores' }, agora);
  assert.deepEqual(a.greve_total, [['2026-12-22T04:00:00.000Z', '2026-12-24T04:00:00.000Z'], ['2026-12-24T19:00:00.000Z', '2026-12-25T08:00:00.000Z'], ['2026-12-31T20:00:00.000Z', '2027-01-01T08:00:00.000Z']]);
  assert.deepEqual(a.servico_na_greve.diasMinimos, ['2026-12-22', '2026-12-23', '2026-12-28', '2026-12-29', '2026-12-30']);
  const g = grevesDosAvisos([a], agora.getTime());
  const e = (linha: string, quando: string) => { const r = greveDoTroco('mts', lx(quando), g, { linha }); return !r ? 'normal' : r.semServico ? 'sem' : r.reduzido ? 'minimos' : 'pode falhar'; };
  assert.equal(e('1', '2026-12-22T01:30'), 'normal', 'antes das 4h ainda não há greve');
  assert.equal(e('1', '2026-12-22T10:00'), 'sem');
  assert.equal(e('3', '2026-12-23T08:00'), 'minimos');
  assert.equal(e('3', '2026-12-23T12:00'), 'sem');
  assert.equal(e('1', '2026-12-24T12:00'), 'pode falhar');
  assert.equal(e('3', '2026-12-24T08:00'), 'pode falhar', 'a 24 não há serviços mínimos decretados');
  assert.equal(e('1', '2026-12-24T20:00'), 'sem');
  assert.equal(e('1', '2026-12-26T12:00'), 'pode falhar');
  assert.equal(e('3', '2026-12-28T08:00'), 'minimos');
  assert.equal(e('1', '2026-12-31T21:00'), 'sem');
  assert.equal(e('1', '2027-01-01T12:00'), 'normal', 'a greve acaba às 8h');
});

test('CP: cada serviço só nos seus dias, com a lista separada por ponto e vírgula', () => {
  const d = diasDaCp(CP, lx('2026-12-17T00:00'))!.diasPorServico;
  assert.deepEqual(d.longo, ['2026-12-19', '2026-12-31', '2027-01-01']);
  assert.deepEqual(d.regional, ['2026-12-19', '2026-12-31']);
  assert.deepEqual(d['urb-porto'], ['2026-12-19', '2026-12-31']);
  assert.deepEqual(d['urb-coimbra'], ['2026-12-19', '2026-12-31']);
  assert.deepEqual(d['urb-lisboa'], ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
  const v = diasDaCp('- Alfa Pendular e Intercidades: 17, 19, 31 de dezembro e 1 de janeiro - Urbanos de Lisboa: de 19 a 23 de dezembro', lx('2026-12-17T00:00'))!.diasPorServico;
  assert.deepEqual(v.longo, ['2026-12-17', '2026-12-19', '2026-12-31', '2027-01-01']);
  assert.equal(v['urb-lisboa'].length, 5);
});

test('uma greve que «iniciaram no dia 17» não é uma greve no dia 17 do mês seguinte', () => {
  const n = { titulo: 'Greve dos maquinistas da CP cancela 56 comboios em Lisboa', resumo: 'Serviços voltaram esta terça-feira a ser afectados pelos períodos de paralisação, total ou parcial, que os maquinistas da CP iniciaram no dia 17 e que deverá durar até ao final do ano.', data: '2026-12-22T10:17:11.000Z', url: 'https://www.publico.pt/x', fonte: 'Público' } as any;
  assert.deepEqual(grevesDasNoticias([n], agora).filter((x) => x.start_datetime.startsWith('2027-01-17')), []);
});

test('«passagem de ano» num título não junta o dia 1 a uma greve de 24 horas a 31 de dezembro', () => {
  const sol = { titulo: 'Passagem de ano com greve no Metro de Lisboa. Trabalhadores dizem que empresa não resolveu problemas', resumo: 'Os trabalhadores anunciaram uma greve de 24 horas para 31 de dezembro.', data: '2026-12-21T14:12:00.000Z', url: 'https://sol/x', fonte: 'Público' } as any;
  const vaga = { titulo: 'Passagem de ano com greve no Metro de Lisboa', resumo: '', data: '2026-12-18T09:00:00.000Z', url: 'https://x/y', fonte: 'Observador' } as any;
  const rtp = { titulo: 'Metro de Lisboa com pré-aviso de greve para 31 de dezembro', resumo: '', data: '2026-12-17T21:21:55.000Z', url: 'https://rtp/x', fonte: 'RTP Notícias' } as any;
  for (const lista of [[sol], [rtp, sol, vaga], [vaga, rtp]]) {
    const [a, ...mais] = grevesDasNoticias(lista, agora);
    assert.equal(mais.length, 0);
    assert.equal(a.end_datetime, '2026-12-31T23:59:59.999Z', lista.map((x) => x.titulo).join(' + '));
  }
  // com mais nada escrito, «passagem de ano» continua a ser 31 e 1
  assert.equal(grevesDasNoticias([vaga], agora)[0].end_datetime, '2027-01-01T23:59:59.999Z');
});

test('greve anunciada por outro operador: fica com o nome de quem faz greve', async () => {
  const { operadorDoAviso } = await import('../src/server/alertasEngine');
  assert.equal(operadorDoAviso({ operador: 'Carris Metropolitana', título: 'Aviso Geral: Greve Metro Transportes do Sul' }, true)?.nome, 'Metro Sul do Tejo');
  assert.equal(operadorDoAviso({ operador: 'Carris Metropolitana', título: 'Aviso Geral: Greve de 24 horas' }, true)?.nome, 'Carris Metropolitana');
  assert.equal(operadorDoAviso({ operador: 'CP', título: 'Perturbações na ligação ao Metro do Porto' }, false)?.nome, 'Metro do Porto');
  assert.equal(operadorDoAviso({ id: 'noticia-greve-metro-do-porto-2026-12-31', operador: 'Metro do Porto', título: 'Comboios e metros parados na passagem do ano' }, true)?.nome, 'Metro do Porto');
});

// Verificação da passagem de ano (25/12/2026): três marcas de greve erradas que as pessoas viam
const itemCp = (lead: string, texto: string, ini = '2026-12-17', fim = '2027-01-01') => ({ friendlyUrlPath: 'greve-17dezembro-1janeiro', contentFields: { 'pt-PT': [
  { name: 'Text48691729', contentFieldValue: { data: 'Greve - Atualização - 23-12-2026' } }, { name: 'Campo69402820', contentFieldValue: { data: lead } },
  { name: 'RichText98970637', contentFieldValue: { data: texto } }, { name: 'Date35268359', contentFieldValue: { data: `${ini}T00:00:00Z` } }, { name: 'Field40441023', contentFieldValue: { data: `${fim}T00:00:00Z` } }] } });
const CP_FIM_DE_ANO = 'Na sequência da greve convocada pelo SMAQ – Sindicato dos Maquinistas, preveem-se perturbações na circulação de comboios nos dias 31 de dezembro e 1 de janeiro , com prováveis impactos na véspera e dia seguinte, em todos os serviços da CP .';

test('CP: o aviso de 17/12 a 1/1 que passou a falar só de 31/12 e 1/1 não marca os comboios do Natal', async () => {
  const { avisoDaCp } = await import('../src/server/centralAlertsEngine');
  const a = avisoDaCp(itemCp('Circulação nos dias 31 de dezembro e 1 de janeiro.', CP_FIM_DE_ANO))!;
  a.status = 'Ativo';
  const g = grevesDosAvisos([a], lx('2026-12-25T15:00'));
  const e = (q: string) => { const r = greveDoTroco('cp', lx(q), g, { linha: 'IC' }); return !r ? 'normal' : r.previsto ? 'previsto' : 'greve'; };
  assert.equal(e('2026-12-25T16:00'), 'normal');
  assert.equal(e('2026-12-29T16:00'), 'normal');
  assert.equal(e('2026-12-30T16:00'), 'previsto');
  assert.equal(e('2026-12-31T10:00'), 'greve');
  assert.equal(e('2027-01-01T22:00'), 'greve');
  assert.equal(e('2027-01-02T10:00'), 'previsto');
  // com os dias separados por serviço, o período do aviso fica como estava
  const b = avisoDaCp(itemCp('Circulação nos dias 31 de dezembro e 1 de janeiro.', CP))!;
  assert.equal(b.start_datetime.slice(0, 10), '2026-12-17');
  // sem dias no resumo, também
  assert.equal(avisoDaCp(itemCp('Perturbações na circulação.', CP_FIM_DE_ANO.replace(/nos dias.*?janeiro ,/, ',')))!.start_datetime.slice(0, 10), '2026-12-17');
});

test('a greve do metro anunciada pela Carris Metropolitana não marca os autocarros dela', () => {
  const a = { operador: 'Carris Metropolitana', tipo: 'greve', status: 'Ativo', título: 'Aviso Geral: Greve Metro Transportes do Sul', descrição: '', start_datetime: '2026-12-22T04:00:00.000Z', end_datetime: '2027-01-01T08:00:00.000Z', source: 'Carris Metropolitana (GTFS-RT)' };
  const g = grevesDosAvisos([a], agora.getTime());
  assert.equal(greveDoTroco('cmh', lx('2026-12-31T21:18'), g, { linha: '3514' }), undefined);
  const deles = grevesDosAvisos([{ ...a, título: 'Aviso Geral: Greve de 24 horas' }], agora.getTime());
  assert.ok(greveDoTroco('cmh', lx('2026-12-31T21:18'), deles, { linha: '3514' }));
});

test('«iniciaram na sexta-feira, dia 18» não é uma greve a 18 do mês seguinte', () => {
  const n = { titulo: 'Suprimidos 166 comboios até às 12h00 devido à greve dos maquinistas da CP', resumo: 'Maquinistas da CP iniciaram na sexta-feira, dia 18, vários períodos de paralisação, total ou parcial. Entre quinta e sexta-feira foram afetados vários serviços.', data: '2026-12-23T12:50:47.000Z', url: 'https://cm/x', fonte: 'Correio da Manhã' } as any;
  assert.deepEqual(grevesDasNoticias([n], new Date('2026-12-25T15:00:00Z')).map((x) => x.start_datetime), []);
});

test('jornal com os acentos noutro formato (ISO-8859-1) lê-se bem', async () => {
  const { textoDoRss } = await import('../src/server/grevesNoticias');
  const xml = (enc: string) => `<?xml version="1.0" encoding="${enc}"?><t>até às 12h, devido à greve</t>`;
  assert.match(textoDoRss(Buffer.from(xml('ISO-8859-1'), 'latin1'), 'text/xml'), /até às 12h, devido à greve/);
  assert.match(textoDoRss(Buffer.from(xml('UTF-8'), 'latin1'), 'text/xml; charset=utf-8'), /até às 12h/, 'diz UTF-8 mas não é');
  assert.match(textoDoRss(Buffer.from(xml('utf-8'), 'utf8'), null), /até às 12h, devido à greve/);
});

test('com o aviso da CP só para 31/12 e 1/1, uma notícia sobre os dias antes não traz a greve de volta ao Natal', async () => {
  const { avisoDaCp } = await import('../src/server/centralAlertsEngine');
  const oficial = avisoDaCp(itemCp('Circulação nos dias 31 de dezembro e 1 de janeiro.', CP_FIM_DE_ANO))!;
  const n = { titulo: 'Greve da CP esta semana em Lisboa, sem serviços mínimos: comboios urbanos suprimidos até 23 de dezembro e como te deslocares até ao dia de Natal', resumo: '', data: '2026-12-21T09:00:00.000Z', url: 'https://x/z', fonte: 'Público' } as any;
  const natal = new Date('2026-12-25T15:00:00Z');
  assert.deepEqual(grevesDasNoticias([n], natal, [oficial]).map((x) => x.start_datetime), []);
  assert.deepEqual(grevesDasNoticias([n], natal).map((x) => x.start_datetime), [], '«até ao dia de Natal» é um fim, não um dia de greve');
  const outra = { ...n, titulo: 'Greve dos maquinistas da CP a 26 de dezembro' };
  assert.deepEqual(grevesDasNoticias([outra], natal, [oficial]).map((x) => x.start_datetime), [], 'o aviso oficial cobre o período inteiro');
  assert.equal(grevesDasNoticias([{ ...n, titulo: 'Greve na Carris no dia de Natal', fonte: 'RTP Notícias' }], natal).length, 1);
});

test('600 notícias mais recentes não apagam a greve do Metro do Porto anunciada a 14/12 para a passagem de ano', async () => {
  const { juntarNaMemoria, _limparMemoria } = await import('../src/server/grevesNoticias');
  _limparMemoria();
  const natal = new Date('2026-12-25T16:00:00Z');
  const porto = { titulo: 'Metro do Porto para na passagem de ano: maquinistas em greve total de 31 de dezembro a 2 de janeiro', resumo: '', data: '2026-12-14T18:00:00.000Z', url: 'https://observador.pt/porto', fonte: 'Observador' };
  const outras = Array.from({ length: 900 }, (_, i) => ({ titulo: `Greve da CP suprimiu ${i} comboios até às 8h00`, resumo: '', data: new Date(Date.parse('2026-12-18T08:00:00Z') + i * 600_000).toISOString(), url: `https://x/${i}`, fonte: 'Outro' }));
  const m = juntarNaMemoria([porto, ...outras], natal.getTime(), false);
  assert.ok(m.length <= 601, String(m.length));
  const g = grevesDasNoticias(m, natal).filter((a) => a.operador === 'Metro do Porto');
  assert.equal(g.length, 1);
  assert.equal(g[0].start_datetime, '2026-12-31T00:00:00.000Z');
  const e = (q: string) => Boolean(greveDoTroco('metro_porto', lx(q), grevesDosAvisos(g, natal.getTime()), { linha: 'D' }));
  assert.deepEqual([e('2026-12-30T12:00'), e('2026-12-31T21:00'), e('2027-01-01T12:00')], [false, true, true]);
  // a mesma notícia com dois endereços do Google conta uma vez
  _limparMemoria();
  assert.equal(juntarNaMemoria([porto, { ...porto, url: 'https://news.google.com/outra' }], natal.getTime(), false).length, 1);
  _limparMemoria();
});

test('consenso: um balanço de uma só fonte com o dia adivinhado não faz greve; duas fontes, ou uma que a anuncia, fazem', () => {
  const natal = new Date('2026-12-25T15:00:00Z');
  const um = { titulo: 'Greve de maquinistas da CP altera manhã de sábado na Grande Lisboa', resumo: '', data: '2026-12-21T09:00:00.000Z', url: 'https://rr/1', fonte: 'Renascença' } as any;
  assert.equal(grevesDasNoticias([um], natal).length, 0);
  assert.equal(grevesDasNoticias([um, { ...um, url: 'https://jn/1', fonte: 'Jornal de Notícias' }], natal).length, 0, 'um balanço sem anúncio não vira greve só com duas fontes');
  assert.equal(grevesDasNoticias([
    { ...um, titulo: 'Greve de maquinistas da CP convocada para sábado na Grande Lisboa', url: 'https://jn/1', fonte: 'Jornal de Notícias' },
    { ...um, titulo: 'Maquinistas da CP convocam greve para sábado', url: 'https://rtp/1', fonte: 'RTP Notícias' },
  ], natal).length, 1);
  const tub = (titulo: string, fonte = 'RTP Notícias') => grevesDasNoticias([{ ...um, titulo, data: '2026-12-24T09:00:00.000Z', url: 'https://rtp/tub', fonte }], natal).length;
  assert.equal(tub('Trabalhadores dos TUB convocam greve para segunda-feira'), 1);
  assert.equal(tub('Greve nos TUB na próxima segunda-feira'), 1);
  assert.equal(tub('Greve na STCP a 28 de dezembro'), 1);
  assert.equal(tub('Trabalhadores dos TUB convocam greve para segunda-feira', 'O Minho'), 0, 'um jornal regional sozinho não confirma');
});

test('Metro do Porto: total até 2 de janeiro (4h, quando há horas) e parcial até dia 9', () => {
  const natal = new Date('2026-12-25T15:00:00Z');
  const a = { titulo: 'Greve no Metro do Porto de 31 de dezembro a 9 de janeiro: paralisação total até 2 de janeiro e greve parcial no regresso ao trabalho e às aulas', resumo: '', data: '2026-12-15T08:00:00.000Z', url: 'https://ps/1', fonte: 'Público' } as any;
  const b = { titulo: 'Metro do Porto terá greve total na passagem de ano e paralisação parcial até 9 de janeiro', resumo: 'O SMAQ convocou uma greve total no Metro do Porto, entre as 04h00 de 31 de dezembro e as 04h00 de 2 de janeiro de 2027. Segue-se uma greve parcial até às 04h00 de 9 de janeiro.', data: '2026-12-14T18:00:00.000Z', url: 'https://obs/1', fonte: 'Observador' } as any;
  const e = (l: any[], q: string) => { const g = grevesDasNoticias(l, natal); assert.equal(g.length, 1); const r = greveDoTroco('metro_porto', lx(q), grevesDosAvisos(g, natal.getTime()), { linha: 'D' }); return !r ? 'normal' : r.previsto ? 'previsto' : 'greve'; };
  for (const l of [[a], [b], [a, b]]) assert.deepEqual([e(l, '2026-12-30T12:00'), e(l, '2026-12-31T21:00'), e(l, '2027-01-01T12:00'), e(l, '2027-01-05T12:00'), e(l, '2027-01-11T12:00')], ['normal', 'greve', 'greve', 'previsto', 'normal'], l.map((x) => x.fonte).join('+'));
  assert.equal(e([a, b], '2027-01-02T10:00'), 'previsto', 'a greve total acaba às 4h de dia 2');
  assert.equal(e([b], '2027-01-09T10:00'), 'normal', 'a greve parcial acaba às 4h de dia 9');
  assert.equal(e([a, b], '2027-01-09T10:00'), 'normal', 'a hora da outra notícia manda sobre o «até 9 de janeiro»');
});

test('Metro do Porto: o lead com «31 de janeiro» (Observador/Lusa, 14/12/2026) não estica a greve até 9 nem inventa 31 de janeiro', async () => {
  const { diasDaGreve, periodosTotais } = await import('../src/server/grevesNoticias');
  const { DateTime } = await import('luxon');
  const natal = new Date('2026-12-28T20:00:00Z');
  const lead = 'Metro do Porto tem prevista greve total entre as 4h00 de dia 31 de janeiro e as 4h00 de 2 de janeiro, seguindo-se uma greve parcial entre as 4h00 de 2 de janeiro e as 4h00 de 9 de janeiro.';
  const publicada = DateTime.fromISO('2026-12-14T18:25:00.000Z');
  assert.deepEqual(diasDaGreve(lead, publicada).map((d) => d.toISODate()), ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
  assert.deepEqual(periodosTotais(lead, publicada, true), [['2026-12-31T04:00:00.000Z', '2027-01-02T04:00:00.000Z']]);
  const rtp = { titulo: 'Maquinistas convocam greve total no Metro do Porto no período da passagem de ano', resumo: '', data: '2026-12-15T08:00:00.000Z', url: 'https://rtp/1', fonte: 'RTP Notícias' };
  const obs = { titulo: lead, resumo: '', data: '2026-12-14T18:25:00.000Z', url: 'https://obs/lead', fonte: 'Observador' };
  const longo = { titulo: 'Greve no Metro do Porto de 31 de dezembro a 9 de janeiro: paralisação total até 2 de janeiro e greve parcial no regresso ao trabalho e às aulas', resumo: '', data: '2026-12-15T08:00:00.000Z', url: 'https://ps/1', fonte: 'Público' };
  const g = grevesDasNoticias([rtp, obs, longo] as any, natal).filter((x) => x.operador === 'Metro do Porto');
  assert.equal(g.length, 1, g.map((x) => `${x.start_datetime} ${x.end_datetime}`).join(' | '));
  assert.equal(g[0].start_datetime, '2026-12-31T04:00:00.000Z');
  assert.equal(g[0].end_datetime, '2027-01-09T04:00:00.000Z');
  assert.deepEqual(g[0].greve_total, [['2026-12-31T04:00:00.000Z', '2027-01-02T04:00:00.000Z']]);
  const e = (q: string) => { const r = greveDoTroco('metro_porto', lx(q), grevesDosAvisos(g, natal.getTime()), { linha: 'D' }); return !r ? 'normal' : r.previsto ? 'previsto' : 'greve'; };
  assert.deepEqual([e('2026-12-31T02:00'), e('2026-12-31T21:00'), e('2027-01-02T10:00'), e('2027-01-05T12:00'), e('2027-01-09T02:00'), e('2027-01-09T10:00'), e('2027-01-31T12:00')], ['normal', 'greve', 'previsto', 'previsto', 'previsto', 'normal', 'normal']);
  const total = greveDoTroco('metro_porto', lx('2027-01-01T00:30'), grevesDosAvisos(g, natal.getTime()), { linha: 'A' });
  assert.equal(total?.total, true, '1 jan 00:30 ainda é greve total até às 04:00 de dia 2');
  const parcial = greveDoTroco('metro_porto', lx('2027-01-05T12:00'), grevesDosAvisos(g, natal.getTime()), { linha: 'A' });
  assert.equal(parcial?.previsto, true);
  assert.equal(parcial?.total, undefined);
});

test('Metro de Lisboa: a greve de 31/12 cobre as 00:30 de 1/1 porque acaba às 02:00', () => {
  const a = { operador: 'Metro de Lisboa', tipo: 'greve', status: 'Futuro', título: 'Metro de Lisboa com pré-aviso de greve para 31 de dezembro', descrição: '', start_datetime: '2026-12-31T00:00:00.000Z', end_datetime: '2027-01-01T02:00:00.000Z', source: 'Notícia — RTP' };
  const g = grevesDosAvisos([a], Date.parse('2026-12-28T23:00:00Z'));
  const r = greveDoTroco('metro_lisboa', Date.parse('2027-01-01T00:30:00Z'), g, { linha: 'Vd' });
  assert.ok(r, 'ainda há greve às 00:30');
  assert.equal(r?.total, true);
  assert.equal(greveDoTroco('metro_lisboa', Date.parse('2027-01-01T02:01:00Z'), g, { linha: 'Vd' }), undefined);
});


test('Metro do Porto: RTP sem hora + Porto Secreto até dia 9 + lead com 4h00 (mesmo vindo do Facebook) acaba às 04:00 de 9 de janeiro', () => {
  const natal = new Date('2026-12-28T20:00:00Z');
  const rtp = { titulo: 'Maquinistas convocam greve total no Metro do Porto no período da passagem de ano', resumo: '', data: '2026-12-15T08:00:00.000Z', url: 'https://rtp/1', fonte: 'RTP Notícias' };
  const ps = { titulo: 'Greve no Metro do Porto de 31 de dezembro a 9 de janeiro: paralisação total até 2 de janeiro e greve parcial no regresso ao trabalho e às aulas', resumo: '', data: '2026-12-15T08:00:00.000Z', url: 'https://ps/1', fonte: 'Público' };
  const fb = { titulo: 'Metro do Porto tem prevista greve total entre as 4h00 de dia 31 de janeiro e as 4h00 de 2 de janeiro, seguindo-se uma greve parcial entre as 4h00 de 2 de janeiro e as 4h00 de 9 de janeiro.', resumo: '', data: '2026-12-14T08:00:00.000Z', url: 'https://fb/1', fonte: 'Facebook' };
  const soJornais = grevesDasNoticias([rtp, ps] as any, natal).filter((x) => x.operador === 'Metro do Porto');
  assert.equal(soJornais.length, 1);
  assert.equal(soJornais[0].end_datetime, '2027-01-09T23:59:59.999Z', 'sem a hora, o dia 9 ia até ao fim do dia');
  const g = grevesDasNoticias([rtp, ps, fb] as any, natal).filter((x) => x.operador === 'Metro do Porto');
  assert.equal(g.length, 1, g.map((x) => `${x.start_datetime} ${x.end_datetime}`).join(' | '));
  assert.equal(g[0].end_datetime, '2027-01-09T04:00:00.000Z');
  assert.equal(g[0].start_datetime, '2026-12-31T04:00:00.000Z');
  const e = (q: string) => { const r = greveDoTroco('metro_porto', lx(q), grevesDosAvisos(g, natal.getTime()), { linha: 'E' }); return !r ? 'normal' : r.previsto ? 'previsto' : 'greve'; };
  assert.equal(e('2027-01-09T03:00'), 'previsto', 'às 03:00 de 9 de janeiro a greve parcial ainda conta');
  assert.equal(e('2027-01-09T08:00'), 'normal', 'às 08:00 de 9 de janeiro já não há greve');
  assert.equal(grevesDasNoticias([fb] as any, natal).length, 0, 'o Facebook sozinho não cria aviso');
});

test('CES: a decisão de serviços mínimos não é greve no dia da publicação; a greve é 31/12 até às 02h00 de 1/1', async () => {
  const { noticiasDoRss, grevesDasNoticias } = await import('../src/server/grevesNoticias');
  const xml = `<?xml version="1.0"?><rss><channel><item>
    <title>Decisão de serviços mínimos para greve na METROPOLITANO DE LISBOA, EPE | VÁRIOS SINDICATOS</title>
    <link>https://ces.pt/2026/12/28/decisao-metro</link>
    <pubDate>Mon, 28 Dec 2026 22:26:31 +0000</pubDate>
    <description>Após constituição do Tribunal Arbitral foi proferida Decisão a 28 de dezembro de 2026: Greve de 24H00 a todos os horários do dia […]</description>
    <content:encoded><![CDATA[Após constituição do Tribunal Arbitral foi proferida Decisão a 28 de dezembro de 2026. Greve de 24H00 a todos os horários do dia 31 de dezembro de 2026. Serviços mínimos entre as 19h00 de dia 31 de dezembro e as 02h00 de dia 1 de janeiro.]]></content:encoded>
  </item></channel></rss>`;
  const ns = noticiasDoRss(xml, 'Conselho Económico e Social');
  assert.equal(ns.length, 1);
  assert.match(ns[0].resumo, /31 de dezembro/);
  assert.match(ns[0].resumo, /02h00/);
  const agora = new Date('2026-12-28T23:00:00Z');
  const g = grevesDasNoticias(ns, agora);
  assert.equal(g.filter((x) => x.start_datetime.startsWith('2026-12-28')).length, 0, g.map((x) => x.id).join(','));
  const nye = g.find((x) => x.operador === 'Metro de Lisboa');
  assert.ok(nye, 'esperava a greve de 31/12');
  assert.equal(nye!.start_datetime.slice(0, 10), '2026-12-31');
  assert.ok(Date.parse(String(nye!.end_datetime || '')) >= Date.parse('2027-01-01T02:00:00.000Z'), String(nye!.end_datetime));
  assert.ok(Date.parse(nye!.start_datetime) < Date.parse('2026-12-31T12:00:00.000Z'), 'a greve não começa às 19h dos mínimos');
});

test('aviso STRIKE da CM sobre o MTS não marca a Carris Metropolitana', async () => {
  const { operadorNomeadoNaGreve } = await import('../src/server/centralAlertsEngine');
  assert.equal(operadorNomeadoNaGreve('Aviso Geral: Greve Metro Transportes do Sul'), 'Metro Sul do Tejo');
  assert.equal(operadorNomeadoNaGreve('Aviso Geral: Greve de 24 horas'), null);
  const a = { operador: 'Carris Metropolitana', tipo: 'greve', status: 'Ativo', título: 'Aviso Geral: Greve Metro Transportes do Sul', descrição: '', start_datetime: '2026-12-22T04:00:00.000Z', end_datetime: '2027-01-01T08:00:00.000Z', source: 'Carris Metropolitana (GTFS-RT)' };
  const g = grevesDosAvisos([a], agora.getTime());
  assert.equal(greveDoTroco('cmh', lx('2026-12-31T21:18'), g, { linha: '3514' }), undefined);
});

test('avisos da Carris: ligações com desenhos dentro e a data de publicação no fim da página', async () => {
  const { ligacoesDeServico, avisoDoSite, SITES_OPERADORES } = await import('../src/server/avisosOperadores');
  const carris = SITES_OPERADORES.find((x) => x.operador === 'Carris')!;
  const svg = `<svg><path d="${'M31.5 76.1 '.repeat(300)}"/></svg>`;
  const lista = `<a href="/viaje/alteracoes-de-servico/horarios-especiais-2027/">${svg}<div class="title">Hor&#225;rios Especiais de Natal e Ano Novo</div><div>14.12.2026</div></a><a href="/viaje/alteracoes-de-servico/">Alterações</a>`;
  assert.deepEqual(ligacoesDeServico(lista, carris.paginas[0]), ['https://www.carris.pt/viaje/alteracoes-de-servico/horarios-especiais-2027/']);
  const pagina = '<title>Hor&#225;rios Especiais de Natal e Ano Novo</title><main><h1>Hor&#225;rios Especiais de Natal e Ano Novo</h1><p>A CARRIS vai funcionar com horários diferentes do habitual nos dias 24, 25 e 31 de dezembro e 1 de janeiro de 2027. 31 de dezembro: Reforço de serviço das carreiras da Rede da Madrugada.</p><p>Data de publicação: 22/12/2026</p></main>';
  const a: any = avisoDoSite(carris, 'https://www.carris.pt/x', pagina, new Date('2026-12-25T15:00:00Z'));
  assert.equal(a.operador, 'Carris');
  assert.ok(Date.parse(a.start_datetime) <= Date.parse('2026-12-24T00:00:00Z') && Date.parse(a.end_datetime) >= Date.parse('2027-01-01T20:00:00Z'), `${a.start_datetime} ${a.end_datetime}`);
});

// Aviso verdadeiro do Metro de Lisboa, com a atualização que juntaram a 30/12/2026
const ML = 'ATUALIZAÇÃO | 30 DE DEZEMBRO . O Metro encerra hoje, 30 de dezembro, às 23h00. Na sequência da greve convocada para amanhã, 31 de dezembro, e por motivos operacionais, o serviço de transporte será antecipadamente encerrado hoje, às 23h00. Mantém-se a informação relativa à interrupção do serviço e aos serviços mínimos previstos para os dias 31 de dezembro e 1 de janeiro, conforme indicado abaixo. O Metro de Lisboa informa que, devido à greve convocada pelos sindicatos representativos dos trabalhadores da Empresa para o dia 31 de dezembro (quinta-feira), prevê-se a interrupção do serviço de transporte e o encerramento das estações. Na sequência da decisão do Tribunal Arbitral, foram decretados serviços mínimos para o dia 31 de dezembro. Assim, o Metro estará encerrado entre as 06h30 e as 19h00 do dia 31 de dezembro . A partir das 19h00, de dia 31 de dezembro, e até às 02h00, de dia 1 de janeiro , está prevista a circulação de comboios nas quatro linhas, em regime de serviço reduzido.';
const ml = (texto: string): any => avisoGreveOficial({ operador: 'Metro de Lisboa', regiao: '', municipios: [], titulo: 'Serviço mínimos | Greve | 31 de dezembro', texto, publicada: '2026-12-29T11:44:05.000Z', url: 'https://www.metrolisboa.pt/', fonte: 'Operadores' }, new Date('2026-12-30T12:00:00Z'));

test('Metro de Lisboa: «encerra hoje, 30 de dezembro, às 23h00» vale na véspera e na madrugada seguinte', () => {
  const a = ml(ML);
  assert.equal(a.vespera_fim, '2026-12-30T23:00:00.000Z');
  assert.equal(a.vespera_desde, '2026-12-30T22:00:00.000Z');
  assert.deepEqual(a.sem_servico_entre, [['2026-12-31T06:30:00.000Z', '2026-12-31T19:00:00.000Z']]);
  const g = grevesDosAvisos([a], lx('2026-12-30T16:00'));
  const e = (quando: string) => { const r = greveDoTroco('metro_lisboa', lx(quando), g, {}); return !r ? 'normal' : r.semServico ? 'sem' : r.previsto ? 'previsto' : 'greve'; };
  assert.deepEqual(['2026-12-30T21:30', '2026-12-30T22:30', '2026-12-30T23:05', '2026-12-31T00:40', '2026-12-31T10:00', '2026-12-31T20:00', '2027-01-01T06:40'].map(e), ['normal', 'previsto', 'sem', 'sem', 'sem', 'greve', 'normal']);
});

test('sem a atualização, ou com «véspera de Ano Novo», não se inventa um fecho', () => {
  assert.equal(ml(ML.slice(ML.indexOf('O Metro de Lisboa informa'))).vespera_fim, undefined);
  assert.equal(ml(ML.slice(ML.indexOf('O Metro de Lisboa informa')).replace('(quinta-feira)', '(véspera de Ano Novo)')).vespera_fim, undefined);
});

test('outras maneiras de dizer que o serviço acaba mais cedo na véspera', () => {
  for (const [frase, fim] of [
    ['No dia 30 de dezembro, o serviço termina às 22h30.', '22:30'], ['As últimas partidas de 30 de dezembro serão às 21h00.', '21:00'],
    ['O serviço fecha a 30 de dezembro pelas 23 horas.', '23:00'], ['A exploração encerra hoje, dia 30 de dezembro, cerca das 22:15.', '22:15'],
  ]) assert.equal(ml(`${frase} Greve no Metro de Lisboa a 31 de dezembro.`).vespera_fim, `2026-12-30T${fim}:00.000Z`, frase);
});

const SITE_ML: any = { operador: 'Metro de Lisboa', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa'], paginas: [] };
const SITE_MTS: any = { operador: 'Metro Sul do Tejo', regiao: '', municipios: [], paginas: [] };
const pagina = (titulo: string, texto: string, data: string) => `<html><head><title>${titulo}</title><meta property="article:published_time" content="${data}"></head><body><article><h1>${titulo}</h1><p>${texto}</p></article></body></html>`;

test('a greve do Metro de Lisboa acaba às 2h de 1 de janeiro, e o aviso não a faz voltar nem a apaga', () => {
  assert.equal(ml(ML).end_datetime, '2027-01-01T02:00:00.000Z');
  const html = pagina('Serviço mínimos | Greve | 31 de dezembro', ML, '2026-12-29T11:44:05+00:00'), url = 'https://www.metrolisboa.pt/2026/12/29/x/';
  const as = (s: string) => new Date(`${s}:00Z`);
  // às 0h30 ainda decorre (as estações abertas são até às 2h); de manhã já não
  assert.equal((avisoDoSite(SITE_ML, url, html, as('2027-01-01T00:30')) as any)?.status, 'Ativo');
  assert.equal(avisoDoSite(SITE_ML, url, html, as('2027-01-01T06:40')), null);
  assert.equal(eGreveQueAcabou(SITE_ML, url, html, as('2027-01-01T06:40')), true);
  const a = { start_datetime: '2026-12-31T00:00:00.000Z', end_datetime: '2027-01-01T02:00:00.000Z', source_url: url };
  assert.equal(greveAcabada(a, [url], lx('2027-01-01T06:40')), true, 'fica guardada: cala as notícias que só dizem os dias');
  assert.deepEqual([greveAcabada(a, [], lx('2027-01-08T06:40')), greveAcabada(a, [], lx('2027-02-20T06:40'))], [true, false], 'sai quando as notícias dela saem da memória');
  assert.equal(greveAcabada(a, [], lx('2026-12-30T12:00')), false, 'antes da greve, um aviso que deixou de o ser sai');
});

test('página fixa «Horários» com o excerto do aviso da greve não é um aviso', () => {
  assert.equal(avisoDoSite(SITE_MTS, 'https://www.mts.pt/horarios/', pagina('Horários', MTS, '2026-12-17T14:54:31+00:00'), agora), null);
  assert.equal((avisoDoSite(SITE_MTS, 'https://www.mts.pt/pre-aviso/', pagina('Pré-Aviso de Greve de 22 de Dezembro a 1 de Janeiro', MTS, '2026-12-17T14:54:31+00:00'), agora) as any)?.tipo, 'greve');
});

test('hora de fim: «das 19h de 31 de dezembro às 2h de 1 de janeiro», mas não «começa às 4h de 31 de dezembro»', () => {
  const pub = DateTime.fromISO('2026-12-29T12:00:00Z', { zone: 'utc' });
  assert.equal(horaFimEscrita('Metro de Lisboa vai funcionar das 19h de 31 de dezembro às 2h de 1 de janeiro', pub)?.toUTC().toISO(), '2027-01-01T02:00:00.000Z');
  assert.equal(horaFimEscrita('A greve começa às 4h de 31 de dezembro', pub), null);
});

test('metros: os da noite de 30 que passam depois da meia-noite não são da greve de 31', () => {
  const g = grevesDosAvisos([{ tipo: 'greve', status: 'Futuro', operador: 'Metro do Porto', 'título': 'Metro condicionado', source_url: 'x', start_datetime: '2026-12-31T00:00:00.000Z', end_datetime: '2027-01-01T23:59:59.999Z', servico_na_greve: { linhas: ['amarela'], trocos: [], porDia: { '2026-12-31': { horas: [360, 1080] } } } }], lx('2026-12-30T16:00'));
  assert.equal(greveDoTroco('metro_porto', lx('2026-12-31T00:42'), g, { linha: 'E' }), undefined);
  assert.equal(greveDoTroco('metro_porto', lx('2026-12-31T06:06'), g, { linha: 'E' })?.semServico, true);
  assert.equal(greveDoTroco('metro_porto', lx('2027-01-02T00:42'), g, { linha: 'E' })?.semServico, true, 'a noite de 1 para 2 ainda é do dia 1');
  // já depois da meia-noite, com o aviso «Terminado», continua a valer até às 3h; de manhã não, e uma greve desconvocada nunca
  const depois = (extra: any, agoraIso: string) => grevesDosAvisos([{ tipo: 'greve', status: 'Terminado', operador: 'Metro do Porto', 'título': 'x', source_url: 'x', start_datetime: '2026-12-31T00:00:00.000Z', end_datetime: '2027-01-01T23:59:59.999Z', ...extra }], lx(agoraIso)).length;
  assert.deepEqual([depois({}, '2027-01-02T00:20'), depois({}, '2027-01-02T03:10'), depois({ encerrada_por: 'y' }, '2027-01-02T00:20')], [1, 0, 0]);
});
