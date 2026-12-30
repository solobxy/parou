// Avisos oficiais que nenhum leitor automático apanha (publicados só em imagem, ou uma nota no fim de outro aviso). Entram aqui à
// mão, com a fonte e com fim marcado: saem sozinhos quando acabam, sem ninguém ter de os tirar.
import type { CentralAlert } from '../types/alerts';

export const FONTE_AVISOS_FIXOS = 'Avisos oficiais do operador';

type Aviso = Pick<CentralAlert, 'id' | 'tipo' | 'título' | 'descrição' | 'operador' | 'linhas' | 'região' | 'municípios' | 'source_url'> & { start: string; end: string; publicado: string };

/** STCP, 29/12/2026: onde cada linha acaba e começa na Baixa do Porto na noite da passagem de ano (imagens 5 a 8 da publicação) */
const TERMINOS_STCP: Array<[string, string[]]> = [
  ['Carmo', ['200', '201', '207', '208', '300', '302', '501', '12M', '13M']],
  ['Cordoaria', ['507', '601', '602', '900']],
  ['Sá da Bandeira', ['305', '700', '800', '801', '7M', '8M', '9M']],
  ['Bolhão', ['202', '304', '401', '502', '600', '701', '702', '703', '2M', '3M', '4M', '5M']],
  ['São Bento', ['500', '901', '906', '1M']],
  ['Alexandre Herculano', ['207', '301', '400']],
  ['Batalha', ['904', '905', '10M']],
  ['Campo 24 de Agosto', ['303']],
];

const AVISOS: Aviso[] = [{
  id: 'fixo-stcp-terminos-passagem-de-ano-2026',
  tipo: 'alteração de percurso',
  título: 'STCP na passagem de ano: onde apanhar o autocarro na Baixa do Porto',
  descrição: `Entre as 18h00 de 31 de dezembro e as 8h00 de 1 de janeiro, estas linhas acabam e começam noutro sítio. ${TERMINOS_STCP.map(([s, l]) => `${s}: ${l.join(', ')}`).join('. ')}. Elétricos: 1 e 18 com o horário normal; a linha 22 acaba às 18h00.`,
  operador: 'STCP',
  linhas: [...new Set(TERMINOS_STCP.flatMap(([, l]) => l))],
  região: 'Área Metropolitana do Porto',
  municípios: ['Porto'],
  source_url: 'https://stcp.pt/pt/noticias/stcp-mobiliza-operacao-especial-para-assegurar-transporte-durante-toda-a-noite-de-ano-novo',
  start: '2026-12-31T18:00:00.000Z', end: '2027-01-01T08:00:00.000Z', publicado: '2026-12-29T19:00:00.000Z',
}, {
  // no aviso da greve da passagem de ano a Metro do Porto junta esta nota, que se perdia quando a greve acabava
  id: 'fixo-metro-porto-ajustes-janeiro-2027',
  tipo: 'alteração de horário',
  título: 'Metro do Porto com menos metros a 2 e de 4 a 8 de janeiro',
  descrição: 'Por causa da greve dos maquinistas, o metro circula nestes dias com menos viagens. A linha E (aeroporto) é a que mais perde: 37 metros por sentido em vez de 67. As linhas A, B, C e F também têm outro horário; a D fica igual. As horas que vês na PAROU para estes dias já são as novas.',
  operador: 'Metro do Porto',
  linhas: [],
  região: 'Área Metropolitana do Porto',
  municípios: ['Porto', 'Matosinhos', 'Vila Nova de Gaia', 'Maia', 'Gondomar', 'Vila do Conde', 'Póvoa de Varzim'],
  source_url: 'https://www.metrodoporto.pt/pages/630?news_id=667',
  start: '2027-01-02T00:00:00.000Z', end: '2027-01-08T23:59:59.000Z', publicado: '2026-12-29T10:00:00.000Z',
}];

/** Os que ainda não acabaram */
export function avisosFixos(agora: Date = new Date()): CentralAlert[] {
  return AVISOS.filter((a) => Date.parse(a.end) > agora.getTime()).map(({ start, end, publicado, ...a }) => ({
    ...a, external_id: a.id, paragens: [], start_datetime: start, end_datetime: end, published_datetime: publicado,
    source: FONTE_AVISOS_FIXOS, last_update: agora.toISOString(), status: Date.parse(start) > agora.getTime() ? 'Futuro' : 'Ativo', severity: 'Moderada',
  } as CentralAlert));
}

/** Metro de Lisboa, 31/12/2026: as estações abertas das 19h às 2h só vêm no mapa (imagem) do aviso; as outras ficam fechadas */
const ESTACOES_ABERTAS_ML = {
  Azul: ['Reboleira', 'Pontinha', 'Colégio Militar/Luz', 'Jardim Zoológico', 'São Sebastião', 'Marquês de Pombal', 'Baixa / Chiado', 'Santa Apolónia'],
  Amarela: ['Odivelas', 'Campo Grande', 'Saldanha', 'Marquês de Pombal', 'Rato'],
  Verde: ['Telheiras', 'Campo Grande', 'Alameda', 'Rossio', 'Baixa / Chiado', 'Cais do Sodré'],
  Vermelha: ['São Sebastião', 'Saldanha', 'Alameda', 'Oriente', 'Aeroporto'],
};

/** Junta a um aviso lido sozinho o que o operador só publicou em imagem (se o aviso deixar de existir, isto também) */
export function completarDaImagem(a: CentralAlert): CentralAlert {
  if (a.tipo !== 'greve' || !/metrolisboa\.pt\/2026\/12\/29\/servico-minimos-greve-31-de-dezembro/.test(String(a.source_url || ''))) return a;
  const lista = Object.entries(ESTACOES_ABERTAS_ML).map(([l, e]) => `Linha ${l}: ${e.join(', ').replace(/ \/ /g, '-')}`).join('. ');
  a.so_nestas_estacoes = { de: '2026-12-31T19:00:00.000Z', ate: '2027-01-01T02:00:00.000Z', estacoes: [...new Set(Object.values(ESTACOES_ABERTAS_ML).flat())] };
  if (!a.descrição.startsWith('Estações abertas')) a.descrição = `Estações abertas das 19h00 às 2h00: ${lista}. Todas as outras estão fechadas. ${a.descrição}`;
  return a;
}
