import test from 'node:test';
import assert from 'node:assert/strict';
import {
  avisoDoSite,
  avisoServicoOficial,
  ligacoesDasPaginas,
  ligacoesDeNoticias,
  ligacoesDeServico,
  SITES_OPERADORES,
} from '../src/server/avisosOperadores.ts';

const agora = new Date('2026-12-28T23:00:00Z');
const carris = SITES_OPERADORES.find((x) => x.operador === 'Carris')!;
const stcp = SITES_OPERADORES.find((x) => x.operador === 'STCP')!;

test('Carris: a homepage entra com a lista; a passagem de ano não fica de fora só porque a lista não a mostra', () => {
  const lista = `<a href="/viaje/alteracoes-de-servico/horarios-especiais-de-natal-e-ano-novo/">Horários Especiais de Natal e Ano Novo</a>`;
  const home = `<a href="/viaje/alteracoes-de-servico/as1962026-funcionamento-da-carris-na-passagem-de-ano/">Funcionamento da CARRIS na passagem de ano</a>
    <a href="/viaje/alteracoes-de-servico/alteracao-de-percurso-e-novos-horarios-79b/">Alteração de Percurso e Novos Horários</a>
    <a href="/viaje/carreiras/">Carreiras</a>`;
  const soLista = ligacoesDeServico(lista, carris.paginas[0]);
  assert.equal(soLista.some((u) => u.includes('as1962026')), false);
  const juntas = ligacoesDasPaginas([
    { html: lista, base: carris.paginas[0] },
    { html: home, base: 'https://www.carris.pt/' },
  ]);
  assert.ok(juntas.some((u) => u.includes('as1962026-funcionamento-da-carris-na-passagem-de-ano')), juntas.join('\n'));
  assert.ok(juntas.some((u) => u.includes('alteracao-de-percurso-e-novos-horarios-79b')));
  assert.equal(juntas.some((u) => /\/viaje\/carreiras\/?$/.test(u)), false);
});

test('Carris: o aviso da passagem de ano (cortes a partir das 16h, 15E até às 3h) fica com o dia 31 e a madrugada', () => {
  const pagina = `<title>Condicionamento de circulação | 31 de dezembro</title>
    <h1>Serviço da CARRIS na Passagem de Ano</h1>
    <main><p>Na noite de 31 de dezembro para 1 de janeiro, a CARRIS funciona com condicionamentos devido aos cortes de circulação.
    A partir das 16h, algumas zonas da cidade terão condicionamentos: Praça do Comércio, Rua do Arsenal, Av. Ribeira das Naus, Av. 24 de Julho.
    708 Percurso alterado. 709, 711, 728. 15E é prolongada até às 3h.</p>
    <p>Data de atualização: 22/12/2026</p></main>`;
  const a: any = avisoDoSite(carris, 'https://www.carris.pt/viaje/alteracoes-de-servico/as1962026-funcionamento-da-carris-na-passagem-de-ano/', pagina, agora);
  assert.ok(a, 'o aviso da passagem de ano tem de entrar');
  assert.equal(a.operador, 'Carris');
  assert.ok(Date.parse(a.start_datetime) >= Date.parse('2026-12-31T15:00:00Z'), a.start_datetime);
  assert.ok(Date.parse(a.start_datetime) <= Date.parse('2026-12-31T16:00:00Z'), a.start_datetime);
  assert.ok(Date.parse(a.end_datetime) >= Date.parse('2027-01-01T02:00:00Z'), a.end_datetime);
  assert.ok(Date.parse(a.end_datetime) <= Date.parse('2027-01-02T08:00:00Z'), a.end_datetime);
  assert.ok((a.linhas || []).includes('15E') || /15E/.test(a.descrição));
});

test('STCP: os concertos na Av. dos Aliados até 3 de janeiro não caducam a 10 dias do primeiro dia citado', () => {
  const titulo = 'VÁRIAS LINHAS - ALTERAÇÃO DE PERCURSO - CONCERTOS DE NATAL - PORTO';
  const texto = 'Nos dias 1, 5, 6, 8, 12, 13 de dezembro e 3 de janeiro, entre as 17h00 e as 20h00, devido à realização do evento Concertos de Natal na Avenida dos Aliados (Porto), as linhas 200, 202 e 304 alteram o percurso.';
  const a = avisoServicoOficial(stcp, 'https://stcp.pt/pt/viajar/alteracoes-de-servico/varias-linhas-alteracao-de-percurso-concertos-de-natal---porto', titulo, texto, null, agora);
  assert.ok(a, 'o aviso ainda vale a 28 de dezembro porque o último dia é 3 de janeiro');
  assert.equal(a!.operador, 'STCP');
  assert.ok(Date.parse(a!.end_datetime!) >= Date.parse('2027-01-03T20:00:00Z'), String(a!.end_datetime));
});

test('STCP: a operação da noite de Ano Novo nas notícias entra, com términos na Baixa entre as 18h e as 8h', () => {
  const html = `<title>STCP mobiliza operação especial para assegurar transporte durante toda a noite de Ano Novo</title>
    <main><p>28 dezembro 2026</p>
    <h1>STCP mobiliza operação especial para assegurar transporte durante toda a noite de Ano Novo</h1>
    <p>A operação especial assegura um serviço contínuo durante toda a noite e madrugada da Passagem de Ano.
    Devido aos condicionamentos de trânsito, entre as 18h00 de 31 de dezembro e as 8h00 de 1 de janeiro, as linhas 200, 201, 202, 304 e 600 terão términos ajustados no Bolhão, Cordoaria e São Bento.</p></main>`;
  const a: any = avisoDoSite(stcp, 'https://stcp.pt/pt/noticias/stcp-mobiliza-operacao-especial-para-assegurar-transporte-durante-toda-a-noite-de-ano-novo', html, agora);
  assert.ok(a, 'a notícia oficial da STCP tem de virar aviso');
  assert.equal(a.operador, 'STCP');
  assert.match(a.título, /Ano Novo|Passagem de Ano|operação especial/i);
  assert.ok(Date.parse(a.start_datetime) >= Date.parse('2026-12-31T00:00:00Z'), a.start_datetime);
  assert.ok(Date.parse(a.end_datetime) >= Date.parse('2027-01-01T08:00:00Z'), `${a.start_datetime} ${a.end_datetime}`);
  assert.ok(Date.parse(a.end_datetime) <= Date.parse('2027-01-02T08:00:00Z'), a.end_datetime);
});

test('«Av. 24 de Julho» e «Campo 24 de Agosto» não são dias do aviso', async () => {
  const { diasCitadosNoTexto } = await import('../src/server/avisosOperadores.ts');
  const { DateTime } = await import('luxon');
  const ref = DateTime.fromISO('2026-12-22', { zone: 'Europe/Lisbon' });
  assert.deepEqual(
    diasCitadosNoTexto('Cortes na Av. 24 de Julho e no Campo 24 de Agosto a 31 de dezembro e 1 de janeiro.', ref).map((d) => d.toISODate()),
    ['2026-12-31', '2027-01-01'],
  );
});

test('STCP: a barra lateral das alterações não tapa o artigo das notícias', () => {
  const html = `
    <a href="/pt/viajar/alteracoes-de-servico/alteracao-percurso-passagem-de-ano-maia">31/12 Maia</a>
    <a href="/pt/noticias/stcp-mobiliza-operacao-especial-para-assegurar-transporte-durante-toda-a-noite-de-ano-novo">STCP mobiliza operação especial</a>
    <a href="/pt/noticias">Notícias</a>`;
  const noticias = ligacoesDeNoticias(html, 'https://stcp.pt/pt/noticias');
  assert.deepEqual(noticias, ['https://stcp.pt/pt/noticias/stcp-mobiliza-operacao-especial-para-assegurar-transporte-durante-toda-a-noite-de-ano-novo']);
  const juntas = ligacoesDasPaginas([{ html, base: 'https://stcp.pt/pt/noticias' }]);
  assert.ok(juntas.some((u) => u.includes('noite-de-ano-novo')));
});

test('um desvio «a partir de» continua depois de 30 dias enquanto o último dia citado ainda não passou', () => {
  const a = avisoServicoOficial(
    stcp,
    'https://stcp.pt/x',
    'ALTERAÇÃO DE PERCURSO - AV. ALIADOS - PORTO',
    'A partir de 18 de novembro, devido à Montagem da Programação de Natal na Avenida dos Aliados, as linhas 202 e 304 alteram o percurso até 6 de janeiro.',
    '2026-11-18T12:00:00Z',
    agora,
  );
  assert.ok(a);
  assert.ok(Date.parse(a!.end_datetime!) >= Date.parse('2027-01-06T20:00:00Z'), String(a!.end_datetime));
});

// ---------------------------------------------------------------------------------------------------------------------
// 30/12/2026: todos os operadores do país. Textos das páginas reais.
// ---------------------------------------------------------------------------------------------------------------------
const site = (n: string) => SITES_OPERADORES.find((x) => x.operador === n)!;
const dia30 = new Date('2026-12-30T17:00:00Z');
const pag = (etiquetas: string, titulo: string, corpo: string) => `<title>${titulo} | Transdev</title><main><div>${etiquetas}</div><h1>${titulo}</h1><p>Estimado(a) cliente,</p>${corpo}</main>`;
const hora = (iso?: string | null) => String(iso || '').slice(0, 16);

test('Transdev: o aviso fica no operador da região escrita na página, com as datas certas', () => {
  const t = site('Transdev');
  const u = 'https://www.transdev.pt/aviso/constrangimentos-transito-obras-en-201-frossos-braga-0';
  const a: any = avisoDoSite(t, u, pag('<div>Alto Minho</div><div>Cávado</div>', 'CONSTRANGIMENTOS DE TRÂNSITO Obras E.N. 201 (Frossos, Braga)',
    '<p>Informamos que entre os dias 4 e 8 de janeiro, devido à realização de obras na E.N. 201, em Frossos, os seguintes serviços sofrerão desvios de rota, em ambos os sentidos:</p><p>Linha 105 (Braga – Ponte de Lima)</p><p>Linha 206 (Braga – Vila Verde)</p>'), dia30);
  assert.equal(a.operador, 'Transdev', 'duas regiões: fica da Transdev');
  assert.deepEqual([hora(a.start_datetime), hora(a.end_datetime)], ['2027-01-04T00:00', '2027-01-08T23:59'], '«entre os dias 4 e 8» é um intervalo');
  const b: any = avisoDoSite(t, u, pag('<div>Cávado</div>', 'CONSTRANGIMENTOS DE TRÂNSITO: Obras “Rede Pedonal” (Vidoeiro)',
    '<p>Informamos que entre os dias 09 de novembro e 31 de dezembro, devido à empreitada, os seguintes serviços sofrerão desvios: Linha 201.</p>'), dia30);
  assert.equal(b.operador, 'Transdev Cávado');
  assert.deepEqual([hora(b.start_datetime), hora(b.end_datetime)], ['2026-11-09T00:00', '2026-12-31T23:59']);
  const c: any = avisoDoSite(t, u, pag('<div>Alto Minho</div>', 'HORÁRIOS DOS SERVIÇOS ÉPOCA FESTIVA',
    '<p>Nos dias 24 e 31 de dezembro de 2026, não serão realizados quaisquer serviços de transporte nas seguintes linhas: PONTE DE LIMA – GONDUFE.</p>'), dia30);
  assert.equal(c.operador, 'Transdev Alto Minho');
  assert.deepEqual([hora(c.start_datetime), hora(c.end_datetime)], ['2026-12-24T00:00', '2027-01-01T06:00'], 'o dia 31 escrito no aviso não é a data de publicação');
});

test('horários de bilheteiras, lojas e estacionamento não são avisos do serviço', () => {
  for (const x of ['HORÁRIO DA BILHETEIRA DE BRAGA EM ÉPOCA FESTIVA', 'ALTERAÇÃO TEMPORÁRIA DE HORÁRIOS BILHETEIRA BARCELOS (Centro)', 'Alterações nos horários de funcionamento das lojas SMTUC no Natal',
    'Alterações ao normal funcionamento dos parques de estacionamento no Natal', 'Rede e Horários']) {
    assert.equal(avisoDoSite(site('SMTUC'), 'https://www.smtuc.pt/novidades/x/', pag('', x, '<p>Dia 31 de dezembro de 2026: das 07h00 às 17h00. Dia 1 de janeiro de 2027: encerrado.</p>'), dia30), null, x);
  }
});

test('Funchal: o aviso começa e acaba à hora que lá está escrita, e o título diz o que muda', () => {
  const h = (n: string, corpo: string) => `<title>${n}</title><article><h2>${n}</h2><p>31/12/2026</p><p>Data prevista de início: 20:00</p><p>Data prevista de conclusão: 01/01/2027 02:00</p><p>046</p>${corpo}</article>`;
  const a: any = avisoDoSite(site('Horários do Funchal'), 'https://www.horariosdofunchal.pt/index.php?Itemid=269&id=307',
    h('Carreira nº: 046', '<p>Devido a interrupção na Rua Dr. Fernando José Martins, somos forçados a proceder às seguintes alterações: Subida: Efetua o seu itinerário normal até à Rotunda do Tecnopolo, onde retoma o seu trajeto.</p>'), dia30);
  assert.deepEqual([hora(a.start_datetime), hora(a.end_datetime)], ['2026-12-31T20:00', '2027-01-01T02:00'], 'antes ficava até 21 de janeiro');
  assert.equal(a.tipo, 'alteração de percurso', 'a rua está cortada, a carreira anda');
  assert.equal(a.título, 'Alteração de percurso na carreira 46');
  assert.ok(a.descrição.startsWith('Devido a interrupção'), a.descrição.slice(0, 60));
  assert.equal(avisoDoSite(site('Horários do Funchal'), 'https://www.horariosdofunchal.pt/index.php?Itemid=269&id=307', h('Carreira nº: 046', '<p>Devido a interrupção na Rua X, alterações ao percurso normal desta carreira.</p>'), new Date('2027-01-01T02:01:00Z')), null, 'às 2h01 já não conta');
});

test('Madeira (SIGA): título em <h3>, operador pelo título e fim na madrugada de 1 de janeiro', () => {
  const a: any = avisoDoSite(site('SIGA Madeira'), 'https://siga.madeira.gov.pt/noticias/show/2088', `<title>SIGA</title><div><h3 class="mb-0">CAM | Serviços de transporte – Alterações de paragens e horários | Noite de 31 de dezembro de 2026</h3><div>29/12/2026</div>
    <p>No âmbito dos condicionamentos de trânsito previstos para a noite de 31 de dezembro de 2026, as viagens previstas para o dia 31 de dezembro de 2026 serão realizadas às 01h00 do dia 1 de janeiro de 2027. A partir das 20h00 do dia 31 de dezembro de 2026, ficarão desativadas as seguintes paragens.</p></div>`, dia30);
  assert.equal(a.operador, 'CAM');
  assert.equal(hora(a.end_datetime), '2027-01-01T06:00', '«a partir das 20h00» não é uma mudança que fica três meses');
  assert.ok(a.título.includes('31 de dezembro'));
  assert.equal(avisoDoSite(site('SIGA Madeira'), 'https://siga.madeira.gov.pt/noticias/show/1', '<title>SIGA</title><h3>Horários em vigor para 2026 e 2027 na Madeira</h3><p>01/07/2026</p><p>Consulte os horários de verão e de inverno das carreiras.</p>', dia30), null);
});

test('nomes de ruas com datas não acabam o aviso em abril', () => {
  const a: any = avisoServicoOficial(site('Horários do Funchal'), 'https://www.horariosdofunchal.pt/x', 'Alteração de percurso na zona velha', 'No dia 31 de dezembro, as carreiras 1 e 2 seguem pela Praça da Autonomia, Rua Dr. Brito Câmara e 25 de Abril, onde retomam o percurso.', '2026-12-29T12:00:00Z', dia30);
  assert.equal(hora(a.end_datetime), '2027-01-01T06:00');
});

test('mudanças que ficam: contam 90 dias; «duração estimada de 2 semanas» acaba nas 2 semanas; «normalização» não é um aviso', () => {
  const st = site('STCP');
  const a: any = avisoServicoOficial(st, 'https://stcp.pt/x', 'ALTERAÇÃO DE PERCURSO - OBRAS - R. PADRE LUIS CAMPOS', 'A partir de 12 de novembro, a linha 605 altera o percurso devido a obras.', '2026-11-11T12:00:00Z', dia30);
  assert.equal(hora(a?.end_datetime), '2027-02-10T23:59', 'publicado há 49 dias e ainda no site: continua');
  const l100 = ['A partir do dia 9 de novembro de 2026 e com uma duração estimada de 2 semanas, a linha 100 das 17h40 antecipa o horário.', '2026-11-08T12:00:00Z'] as const;
  assert.equal(hora((avisoServicoOficial(st, 'https://x.pt/a', 'ALTERAÇÃO TEMPORÁRIA DE HORÁRIO LINHA 100', l100[0], l100[1], new Date('2026-11-15T12:00:00Z')) as any)?.end_datetime), '2026-11-23T23:59');
  assert.equal(avisoServicoOficial(st, 'https://x.pt/a', 'ALTERAÇÃO TEMPORÁRIA DE HORÁRIO LINHA 100', l100[0], l100[1], dia30), null);
  assert.equal(avisoServicoOficial(st, 'https://x.pt/a', 'NORMALIZAÇÃO DE PARAGEM - OBRAS - R. CONSTITUIÇÃO', 'A partir de 15 de dezembro a paragem volta ao sítio.', '2026-12-14T12:00:00Z', dia30), null);
});

test('Metro de Lisboa: «a partir do próximo dia 28… por um período estimado de 14 meses» começa a 28 e dura 14 meses', () => {
  const a: any = avisoServicoOficial(site('Metro de Lisboa'), 'https://www.metrolisboa.pt/institucional/2026/12/28/obras/', 'Obras externas ao Metro obrigam ao encerramento do acesso norte da estação Campo Grande',
    'O Metropolitano de Lisboa informa que, a partir do próximo dia 28, o acesso norte da estação Campo Grande será temporariamente encerrado, por um período estimado de 14 meses. Em dias de jogo, como o de 31 de dezembro, há sinalização.', '2026-12-28T10:16:22Z', dia30);
  assert.deepEqual([hora(a.start_datetime), hora(a.end_datetime)], ['2026-12-28T00:00', '2028-02-28T23:59']);
  assert.equal(a.status, 'Ativo', 'aparecia como «futuro» com o acesso já fechado');
});
