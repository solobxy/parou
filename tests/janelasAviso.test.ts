import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisoServicoOficial, linhasCitadas, SITES_OPERADORES, textoLimpo } from '../src/server/avisosOperadores';
import { aplicarJanelaAtual, janelasDoAviso, lerJanelas } from '../src/server/janelasAviso';
import { grevesDosAvisos, greveDoTroco } from '../src/server/grevesPlaneador';

const site = (n: string) => SITES_OPERADORES.find((x) => x.operador === n)!;
const lx = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Lisbon' }).slice(0, 16);
const dia30 = new Date('2026-12-30T21:00:00Z');
const carris = (texto: string, pub: string, agora = dia30) => avisoServicoOficial(site('Carris'), 'https://www.carris.pt/viaje/alteracoes-de-servico/x/', 'Alteração de percurso', texto, pub, agora) as any;

test('um corte de um só dia acaba nesse dia, mesmo com «a partir da R. Belém» no percurso', () => {
  const texto = '714, 728, 751 | Alteração de percurso. No dia 12 de dezembro , entre as 8h e as 20h , as carreiras 714, 728 e 751 circulam com percurso alterado. 714 e 728. No sentido Restelo, a partir da R. Belém, circulam via:. Pç. Império.';
  assert.equal(carris(texto, '2026-12-12T00:00:00Z'), null, 'a 30 de dezembro já não existe');
  const nesseDia = carris(texto, '2026-12-12T00:00:00Z', new Date('2026-12-12T07:00:00Z'));
  assert.deepEqual([lx(nesseDia.start_datetime), lx(nesseDia.end_datetime)], ['2026-12-12 08:00', '2026-12-12 20:00']);
  assert.deepEqual(nesseDia.linhas, ['714', '728', '751']);
  assert.equal(carris('No dia 5 de dezembro, entre as 8h e as 18h , a carreira 67B circula com o percurso alterado. 67B. A partir da R. São João da Mata, circula via:. Lg. Santos.', '2026-12-05T00:00:00Z'), null);
  assert.equal(carris('No dia 2 de dezembro (4ª feira) , entre as 8h e as 18h, as carreiras 720 e 738 circulam com o percurso alterado. A partir da Av. José Manuel Mello, circula via:. Av. Índia.', '2026-12-02T00:00:00Z'), null);
});

test('uma mudança que fica continua a contar', () => {
  for (const q of ['A partir do dia 15 de dezembro', 'A partir de 15 de dezembro', 'A partir da manhã do dia 15 de dezembro', 'A partir desta terça-feira, 15 de dezembro', 'A partir de segunda-feira, 15 de dezembro']) {
    const a = carris(`${q}, a carreira 749 circula com percurso alterado. A partir da R. Belém, segue em frente.`, '2026-12-15T00:00:00Z');
    assert.equal(lx(a?.end_datetime || 0).slice(0, 10), '2027-03-15', q);
  }
});

test('«até meados de dezembro» e «até julho de 2027» acabam quando dizem', () => {
  const t22 = 'A partir do dia 10 de novembro e até meados de dezembro , entre as 10h e as 16h30 , a carreira 22B circula com percurso alterado devido ao corte de circulação na R. dos Mastros.';
  assert.equal(carris(t22, '2026-11-10T00:00:00Z'), null, 'a 30 de dezembro já passou');
  const a = carris(t22, '2026-11-10T00:00:00Z', new Date('2026-11-20T09:00:00Z'));
  assert.equal(lx(a.end_datetime), '2026-12-20 23:59');
  const b = carris('A partir da manhã do dia 11 de novembro e até julho de 2027 , a carreira 776 circula com percurso alterado devido ao corte de circulação.', '2026-11-11T00:00:00Z');
  assert.equal(lx(b.end_datetime), '2027-07-31 23:59');
});

test('duração por extenso e palavras partidas pelas etiquetas', () => {
  const html = '<p>A partir de<b>sta</b> sexta-feira, 13 de novembro, e p<b>elo período previs</b>to de duas semanas, a Linha 204 vai fazer um percurso alternativo.</p>';
  const texto = textoLimpo(html);
  assert.match(texto, /a partir desta sexta-feira.*pelo período previsto de duas semanas/i);
  const f = (agora: Date) => avisoServicoOficial(site('SMTUC'), 'https://www.smtuc.pt/novidades/linha-204/', 'Linha 204 com percurso alternativo a partir desta 6ª feira', texto, '2026-11-12T10:00:00Z', agora) as any;
  assert.equal(lx(f(new Date('2026-11-14T10:00:00Z')).end_datetime), '2026-11-27 23:59');
  assert.equal(f(dia30), null, 'acabou a 27 de novembro');
});

test('linhas: listas com barras e travessões da STCP, linhas de 4 números, e datas que não são linhas', () => {
  assert.deepEqual(linhasCitadas('alterações de percurso:. 701 | 702 | 703 | 5M . IDA . Sem alteração. VOLTA . R. de Costa Cabral. 806 . IDA . Sem alteração.'), ['701', '702', '703', '5M', '806']);
  assert.deepEqual(linhasCitadas('DIA 01 DE JANEIRO DE 2027, das 15H00 às 19H00 . Linhas 200 – 201 – 208 – 501. IDA . Iniciam percurso. VOLTA . Efetuam término. Linha 305 – 801. IDA .'), ['200', '201', '208', '501', '305', '801']);
  assert.deepEqual(linhasCitadas('207 . IDA . Av. X. VOLTA . Sem alterações. 300 . CIRCULAR . Av. Y. 904 - 905 . IDA . Sem.').sort(), ['207', '300', '904', '905']);
  assert.deepEqual(linhasCitadas('percurso:. 200 . IDA . Sem. VOLTA . Pr. 201 | 208 | 501 . Fazem término na Cordoaria. 400 . Efetua o término na R. Alexandre Herculano.').sort(), ['200', '201', '208', '400', '501']);
  assert.deepEqual(linhasCitadas('nas seguintes carreiras:. Carreira. 708 . Percurso alterado - segue via Av. da Peregrinação. 709 . Funciona apenas entre Campo de Ourique e Restauradores. 12E . Funciona até às 15h.'), ['708', '709', '12E']);
  assert.deepEqual(linhasCitadas('as linhas 3606 [Castanheiro] e a linha 4009'), ['3606', '4009']);
  assert.deepEqual(linhasCitadas('as linhas 200 e 201, 4 de janeiro, até às 18H'), ['200', '201']);
  assert.deepEqual(linhasCitadas('as novas linhas 2027'), []);
  assert.deepEqual(linhasCitadas('carreiras 714, 728 e 751'), ['714', '728', '751']);
});

const NATAL = 'Nos dias 1, 5, 6, 8, 12, 13 de dezembro e 3 de janeiro, entre as 17h00 e as 20h00, ou logo que a sinalização o indique, as viaturas destas linhas irão efetuar as seguintes alterações de percurso';
const ANO_NOVO = 'No dia 01 de janeiro de 2027 das 15h00 às 19h00 e dias 02 e 03 de janeiro de 2027, das 16h00 às 21h00 , devido à realização do evento Concertos de Ano Novo (Porto) , alterações de percurso:. DIA 01 DE JANEIRO DE 2027, das 15H00 às 19H00 . Linhas 200 – 201.';
const j = (t: string, a: string, b: string) => janelasDoAviso(t, Date.parse(a), Date.parse(b))?.map(([x, y]) => `${lx(x)}→${lx(y).slice(11)}`);

test('horas só em certos dias', () => {
  assert.deepEqual(j(NATAL, '2026-12-01T00:00:00Z', '2027-01-04T06:00:00Z'), ['2026-12-01 17:00→20:00', '2026-12-05 17:00→20:00', '2026-12-06 17:00→20:00', '2026-12-08 17:00→20:00', '2026-12-12 17:00→20:00', '2026-12-13 17:00→20:00', '2027-01-03 17:00→20:00']);
  assert.deepEqual(j(ANO_NOVO, '2027-01-01T00:00:00Z', '2027-01-04T06:00:00Z'), ['2027-01-01 15:00→19:00', '2027-01-02 16:00→21:00', '2027-01-03 16:00→21:00']);
  assert.deepEqual(j('Aos sábados e aos domingos, a partir do dia 03 de outubro, entre as 09h00 e as 19h00 , devido à Zona pedonal, alterações de percurso', '2026-12-28T00:00:00Z', '2027-01-04T23:59:00Z'), ['2027-01-02 09:00→19:00', '2027-01-03 09:00→19:00']);
  assert.deepEqual(j('Este desvio será realizado entre as 09:00 e as 24:00.', '2027-01-01T00:00:00Z', '2027-01-02T23:59:00Z'), ['2027-01-01 09:00→00:00', '2027-01-02 09:00→00:00']);
  assert.deepEqual(j('Nas noites de 4 a 6 de janeiro, das 22h00 às 6h00, a rua está cortada: desvio', '2027-01-04T00:00:00Z', '2027-01-07T06:00:00Z'), ['2027-01-04 22:00→06:00', '2027-01-05 22:00→06:00', '2027-01-06 22:00→06:00']);
});

test('sem certeza fica o período inteiro', () => {
  assert.equal(j('Desvio de percurso de 4 a 20 de janeiro.', '2027-01-04T00:00:00Z', '2027-01-20T23:59:00Z'), undefined);
  assert.equal(j('No dia 5 de janeiro, todo o dia, e no dia 6 de janeiro, das 8h às 12h, há desvio.', '2027-01-04T00:00:00Z', '2027-01-07T06:00:00Z'), undefined, 'o dia 5 não tem horas');
  assert.equal(j('Desvio. A bilheteira funciona das 9h00 às 17h00.', '2027-01-04T00:00:00Z', '2027-01-20T23:59:00Z'), undefined);
  assert.equal(j('No dia 31 de dezembro, entre as 18h00 e as 08h00 do dia seguinte', '2026-12-31T18:00:00Z', '2027-01-01T08:00:00Z'), undefined, 'um só dia já tem as horas no início e no fim');
});

test('o aviso começa e acaba sozinho em cada vez, e só marca as partidas dessas horas', () => {
  const a: any = { id: 'x', tipo: 'alteração de percurso', título: 'CONCERTOS DE ANO NOVO', descrição: ANO_NOVO, operador: 'STCP', linhas: ['200', '201'], source: 'Operadores — avisos oficiais', source_url: 'https://stcp.pt/x',
    start_datetime: '2027-01-01T00:00:00.000Z', end_datetime: '2027-01-04T06:00:00.000Z', status: 'Futuro' };
  lerJanelas(a);
  aplicarJanelaAtual(a, Date.parse('2027-01-01T12:00:00Z'));
  assert.deepEqual([lx(a.start_datetime), lx(a.end_datetime)], ['2027-01-01 15:00', '2027-01-01 19:00']);
  aplicarJanelaAtual(a, Date.parse('2027-01-01T19:00:01Z'));
  assert.equal(lx(a.start_datetime), '2027-01-02 16:00', 'acabou às 19h: passa para o dia seguinte');
  lerJanelas(a); // nova leitura das fontes com o aviso já na 2.ª vez: não encolhe
  assert.equal(a.janelas.length, 3);
  aplicarJanelaAtual(a, Date.parse('2027-01-03T21:30:00Z'));
  assert.equal(lx(a.end_datetime), '2027-01-03 21:00', 'depois da última fica acabado');
  aplicarJanelaAtual(a, Date.parse('2027-01-01T12:00:00Z'));
  const g = grevesDosAvisos([a], Date.parse('2027-01-01T12:00:00Z'));
  const marca = (iso: string) => Boolean(greveDoTroco('stcp', Date.parse(iso), g, { linha: '200' }));
  assert.deepEqual(['2027-01-01T14:55:00Z', '2027-01-01T15:05:00Z', '2027-01-01T19:05:00Z', '2027-01-02T10:00:00Z', '2027-01-02T17:00:00Z', '2027-01-03T20:59:00Z', '2027-01-03T21:01:00Z'].map(marca), [false, true, false, false, true, true, false]);
  assert.equal(Boolean(greveDoTroco('stcp', Date.parse('2027-01-02T17:00:00Z'), g, { linha: '305' })), false);
});

test('o dia escrito no título manda no fim do aviso', () => {
  const f = (titulo: string, texto: string) => avisoServicoOficial(site('Carris'), 'https://www.carris.pt/viaje/alteracoes-de-servico/y/', titulo, texto, '2026-12-22T12:00:00Z', dia30) as any;
  const a = f('Condicionamento de circulação | 31 de dezembro', 'Na noite de 31 de dezembro para 1 de janeiro , a CARRIS funciona com condicionamentos. A partir das 16h , algumas zonas terão condicionamentos. Carreira. 708 . Percurso alterado. 709 . Funciona apenas entre Campo de Ourique e Restauradores. A 1 de janeiro o serviço é o de domingo.');
  assert.deepEqual([lx(a.start_datetime), lx(a.end_datetime)], ['2026-12-31 16:00', '2027-01-01 06:00']);
  assert.deepEqual(a.linhas, ['708', '709']);
  const b = f('Novo percurso da carreira 10 a partir de 4 de janeiro', 'A partir de 4 de janeiro, a carreira 10 passa a circular pela Baixa.');
  assert.equal(lx(b.end_datetime).slice(0, 10), '2027-04-04');
});
