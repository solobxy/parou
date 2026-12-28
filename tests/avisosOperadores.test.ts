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
