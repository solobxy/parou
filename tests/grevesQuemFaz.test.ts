import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisoGreveOficial, grevesDasNoticias, operadoresEmGreve, servicoNaGreve } from '../src/server/grevesNoticias';
import { servicoDoDia } from '../src/server/greveServico';
import { avisosFixos, completarDaImagem } from '../src/server/avisosFixos';
import { classificarCiclo } from '../src/server/cicloGreves';
import { estacaoFechada, greveDoTroco, grevesDosAvisos } from '../src/server/grevesPlaneador';

const agora = new Date('2026-12-29T21:30:00Z');
const DN = {
  titulo: 'Metro do Porto com serviço "muito condicionado" na Passagem de Ano devido à greve',
  resumo: 'A Metro do Porto alertou esta terça-feira, 29 de dezembro, que o serviço vai estar “muito condicionado” na noite da Passagem de Ano devido a uma greve que vai obrigar a encerrar linhas, limitar horários e alterar a frequência de circulação. Na quinta-feira o metro vai circular apenas entre as 06h00 e as 18h00 naquelas duas vias. Já a STCP anunciou uma operação especial para a noite de 31 de dezembro, com a greve do Metro. Consulte os horários para o dia 02 de janeiro e do dia 04 ao dia 08, altura em que haverá pequenos ajustes na operação também devido à greve.',
  fonte: 'Diário de Notícias', data: '2026-12-29T11:22:00.000Z', url: 'https://dn.pt/a',
};
const CARRIS = {
  titulo: 'Passagem de Ano. Câmara de Lisboa quer reforço da Carris para minimizar impactos da greve do Metro e da CP',
  resumo: 'A Câmara de Lisboa vai fazer um reforço de autocarros e elétricos da Carris no acesso ao Terreiro do Paço na noite de passagem de ano. Com a greve da CP e do Metro, o vereador vê necessidade de o fazer.',
  fonte: 'RTP Notícias', data: '2026-12-29T15:26:34.000Z', url: 'https://rtp.pt/a',
};
const VELHA = { titulo: 'Maquinistas da CP em greve no dia 23 exigem solução `à medida` para os cortes salariais', resumo: '', fonte: 'RTP Notícias', data: '2026-12-26T22:32:15.000Z', url: 'https://rtp.pt/b' };

test('quem reforça ou é só citado no corpo da notícia não fica em greve (Carris e STCP, 29/12/2026)', () => {
  assert.deepEqual(operadoresEmGreve(CARRIS.titulo, CARRIS.resumo).map((o) => o.nome), ['CP']);
  assert.deepEqual(operadoresEmGreve(DN.titulo, DN.resumo).map((o) => o.nome), ['Metro do Porto']);
  assert.deepEqual(operadoresEmGreve('STCP circula toda a noite de Ano Novo com 11 linhas reforçadas, num dia de greve no Metro').map((o) => o.nome), []);
  const g = grevesDasNoticias([DN, CARRIS, VELHA], agora);
  assert.deepEqual([...new Set(g.map((a) => a.operador))].sort(), ['CP', 'Metro do Porto']);
  assert.ok(g.every((a) => a.start_datetime < '2027-01-02'), JSON.stringify(g.map((a) => [a.operador, a.start_datetime, a.end_datetime])));
});

test('uma greve verdadeira continua a entrar, com o operador no título ou só no corpo', () => {
  for (const [t, op] of [['Trabalhadores da Carris em greve a 31 de dezembro', 'Carris'], ['STCP: pré-aviso de greve para 30 de dezembro', 'STCP'], ['Greve na CP e no Metro do Porto na passagem de ano', 'CP,Metro do Porto']] as const) {
    assert.equal(operadoresEmGreve(t).map((o) => o.nome).sort().join(), op.split(',').sort().join(), t);
  }
  assert.deepEqual(operadoresEmGreve('Greve de motoristas a 5 de janeiro', 'Os trabalhadores da STCP marcaram greve para 5 de janeiro.').map((o) => o.nome), ['STCP']);
});

test('«dia 23» lido a 26 não vira uma greve no mês seguinte', () => {
  assert.equal(grevesDasNoticias([VELHA], agora).length, 0);
  const boa = { ...VELHA, titulo: 'Maquinistas da CP em greve a 23 de janeiro', url: 'https://rtp.pt/c' };
  assert.equal(grevesDasNoticias([boa], agora).length, 1);
});

test('pedir que a greve seja desconvocada não a desconvoca', () => {
  assert.equal(classificarCiclo('CP alerta para fortes perturbações e pede que greve seja desconvocada'), null);
  assert.equal(classificarCiclo('Governo quer suspender a greve na CP'), null);
  assert.equal(classificarCiclo('Greve na CP desconvocada após acordo'), 'desconvocada');
  assert.equal(classificarCiclo('Sindicato desconvoca greve no Metro do Porto'), 'desconvocada');
});

const METRO = 'De acordo com informação prestada pela Via Porto a greve convocada pelo SMAQ (Sindicato Nacional dos Maquinistas dos Caminhos de Ferro Portugueses) vai limitar muito o serviço do Metro do Porto, nos dias 31 de dezembro (quinta-feira) e 01 de janeiro (sexta-feira). Com exceção da Linha Amarela (D) (até Santo Ovídio) e do tronco comum (Senhora da Hora-Estádio do Dragão), todas as restantes linhas estarão encerradas nestas datas. Assim, no dia 31 de dezembro, a operação decorrerá apenas entre as 06h00 e as 18h00 nos referidos percursos. Quanto a frequências, entre as 06h00 e as 07h00 vão realizar-se duas viagens em cada sentido. Daí em diante, estão previstas circulações de 15 em 15 minutos. Já no primeiro dia de 2027, a atividade inicia-se às 09h00 e termina às 20h00, com os veículos a passar a cada 20 minutos, tanto na Linha D como no tronco comum. Por questões de segurança, a estação Estádio do Dragão estará encerrada neste dia, decorrendo o serviço do tronco comum entre a Senhora da Hora e Campanhã. A Metro do Porto lamenta o transtorno causado aos seus clientes. Consulte aqui os horários atualizados para o dia 02 de janeiro e do dia 04 ao dia 08, altura em que haverá pequenos ajustes na operação também devido à greve.';

test('Metro do Porto na passagem de ano: linhas, troços, horas e frequências de cada dia', () => {
  const a = avisoGreveOficial({ operador: 'Metro do Porto', regiao: 'AMP', municipios: ['Porto'], titulo: 'Metro do Porto com serviço muito condicionado na passagem de ano', texto: METRO, publicada: '2026-12-29T10:00:00.000Z', url: 'https://metrodoporto.pt/x', fonte: 'Metro do Porto — avisos' }, agora) as any;
  assert.equal(a.start_datetime, '2026-12-31T00:00:00.000Z');
  assert.equal(a.end_datetime.slice(0, 10), '2027-01-01');
  assert.equal(a.periodo_do_aviso[1].slice(0, 10), '2027-01-08');
  const s = a.servico_na_greve;
  assert.deepEqual(s.linhas, ['amarela']);
  assert.deepEqual(s.trocos, [['hospital sao joao', 'santo ovidio'], ['senhora da hora', 'estadio do dragao']]);
  assert.deepEqual(s.porDia['2026-12-31'], { horas: [360, 1080], frequencia: '30 min (6h–7h) · 15 min (7h–18h)' });
  assert.deepEqual(s.porDia['2027-01-01'].horas, [540, 1200]);
  assert.equal(servicoDoDia(s, '2027-01-01').trocos[1][1], 'campanha');

  const g = grevesDosAvisos([a], agora.getTime());
  const ms = (x: string) => Date.parse(x);
  const tronco = { linha: 'F', dentroDe: (x: string) => ({ dentro: x === 'senhora da hora', passa: true }) };
  const fora = { linha: 'C', dentroDe: () => ({ dentro: false, passa: false }) };
  assert.equal(greveDoTroco('metro_porto', ms('2026-12-31T10:00:00Z'), g, tronco)?.reduzido, true);
  assert.equal(greveDoTroco('metro_porto', ms('2026-12-31T19:00:00Z'), g, tronco)?.semServico, true);
  assert.equal(greveDoTroco('metro_porto', ms('2026-12-31T10:00:00Z'), g, fora)?.semServico, true);
  assert.equal(greveDoTroco('metro_porto', ms('2027-01-01T08:00:00Z'), g, tronco)?.semServico, true);
  assert.equal(greveDoTroco('metro_porto', ms('2027-01-01T10:00:00Z'), g, tronco)?.frequencia, '20 min (9h–20h)');
  // dias de pequenos ajustes: o metro circula, nada fica «incerto»
  assert.equal(greveDoTroco('metro_porto', ms('2027-01-05T10:00:00Z'), g, fora), undefined);
  // o aviso oficial cobre esses dias: as notícias não voltam a pôr uma greve neles
  assert.equal(grevesDasNoticias([DN, { ...DN, url: 'z', titulo: 'Metro do Porto: greve parcial de 4 a 8 de janeiro' }], agora, [a]).length, 0);
});

test('Metro de Lisboa fechado entre as 6h30 e as 19h de 31 de dezembro; à noite circula em parte', () => {
  const texto = 'O Metro de Lisboa informa que, devido à greve para o dia 31 de dezembro (quinta-feira), prevê-se a interrupção do serviço. Assim, o Metro estará encerrado entre as 06h30 e as 19h00 do dia 31 de dezembro. A partir das 19h00, de dia 31 de dezembro, e até às 02h00, de dia 1 de janeiro , está prevista a circulação de comboios nas quatro linhas, em regime de serviço reduzido, com paragem apenas nas estações indicadas abaixo.';
  const a = avisoGreveOficial({ operador: 'Metro de Lisboa', regiao: 'AML', municipios: ['Lisboa'], titulo: 'Serviço mínimos | Greve | 31 de dezembro', texto, publicada: '2026-12-29T10:00:00.000Z', url: 'https://ml/x', fonte: 'Operadores — avisos oficiais' }, agora) as any;
  const g = grevesDosAvisos([a], agora.getTime());
  assert.equal(greveDoTroco('metro_lisboa', Date.parse('2026-12-31T12:00:00Z'), g, { linha: 'Az' })?.semServico, true);
  const noite = greveDoTroco('metro_lisboa', Date.parse('2026-12-31T21:00:00Z'), g, { linha: 'Az' });
  assert.ok(noite); assert.equal(noite?.semServico, undefined); assert.equal(noite?.total, undefined);
});

test('Metro de Lisboa das 19h às 2h: só as estações do mapa oficial', () => {
  const texto = 'Assim, o Metro estará encerrado entre as 06h30 e as 19h00 do dia 31 de dezembro. A partir das 19h00, de dia 31 de dezembro, e até às 02h00, de dia 1 de janeiro , está prevista a circulação de comboios nas quatro linhas, em regime de serviço reduzido, com paragem apenas nas estações indicadas abaixo.';
  const a = completarDaImagem(completarDaImagem(avisoGreveOficial({ operador: 'Metro de Lisboa', regiao: 'AML', municipios: ['Lisboa'], titulo: 'Serviço mínimos | Greve | 31 de dezembro', texto, publicada: '2026-12-29T10:00:00.000Z', url: 'https://www.metrolisboa.pt/2026/12/29/servico-minimos-greve-31-de-dezembro/', fonte: 'x' }, agora) as any)) as any;
  assert.equal(a.so_nestas_estacoes.estacoes.length, 18);
  assert.equal(a.descrição.match(/Estações abertas/g).length, 1);
  const g = grevesDosAvisos([a], agora.getTime());
  const as = (h: string, ...estacoes: string[]) => greveDoTroco('metro_lisboa', Date.parse(h), g, { linha: 'Az', estacoes });
  assert.equal(as('2026-12-31T21:00:00Z', 'Baixa / Chiado', 'Santa Apolónia')?.reduzido, true);
  assert.equal(as('2026-12-31T21:00:00Z', 'Baixa-Chiado')?.reduzido, true);
  assert.equal(as('2026-12-31T21:00:00Z', 'Terreiro do Paço')?.semServico, true);
  assert.equal(as('2027-01-01T00:30:00Z', 'Rato', 'Picoas')?.semServico, true);
  assert.equal(as('2026-12-31T12:00:00Z', 'Rato')?.semServico, true);
  assert.equal(as('2027-01-01T10:00:00Z', 'Picoas'), undefined);
  const f = estacaoFechada(g, Date.parse('2026-12-31T18:30:00Z'))!;
  assert.equal(f('metro_lisboa', 'Avenida'), true); assert.equal(f('metro_lisboa', 'Rossio'), false); assert.equal(f('carris', 'Avenida'), false);
  assert.equal(estacaoFechada(g, Date.parse('2026-12-30T18:30:00Z')), null);
});

test('o serviço por exceção não estraga os avisos antigos', () => {
  const s = servicoNaGreve('O metro vai funcionar apenas na Linha Amarela e entre a Senhora da Hora e o Estádio do Dragão, com frequências de 15 minutos entre as 07h00 e as 20h00.');
  assert.deepEqual(s?.linhas, ['amarela']); assert.equal(s?.porDia, undefined);
});

test('términos da STCP na passagem de ano: marcam as linhas entre as 18h e as 8h e saem sozinhos', () => {
  const a = avisosFixos(agora);
  assert.ok(a.some((x) => x.operador === 'STCP'));
  const g = grevesDosAvisos(a, agora.getTime());
  assert.equal(greveDoTroco('stcp', Date.parse('2026-12-31T22:00:00Z'), g, { linha: '800' })?.aviso, 'desvio');
  assert.equal(greveDoTroco('stcp', Date.parse('2027-01-01T03:00:00Z'), g, { linha: '8M' })?.aviso, 'desvio');
  assert.equal(greveDoTroco('stcp', Date.parse('2026-12-31T12:00:00Z'), g, { linha: '800' }), undefined);
  assert.equal(greveDoTroco('stcp', Date.parse('2026-12-31T22:00:00Z'), g, { linha: '803' }), undefined);
  assert.equal(avisosFixos(new Date('2027-01-09T00:00:00Z')).length, 0);
  assert.equal(avisosFixos(new Date('2027-01-01T08:00:01Z')).filter((x) => x.operador === 'STCP').length, 0);
});
