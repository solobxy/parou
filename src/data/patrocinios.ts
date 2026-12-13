// Patrocínios locais: uma linha no fim das partidas da paragem, só quando a paragem fica dentro do raio.
// A lista publicada fica VAZIA. Enquanto estiver vazia, a linha não aparece em lado nenhum.
//
// Para acrescentar um patrocinador:
//  1. Põe o logótipo em public/patrocinios/ (png ou svg, servido pelo próprio site; nada de endereços externos).
//  2. Acrescenta um objeto a PATROCINIOS, com active: true.
//  3. name até 28 caracteres, subline até 45. O que passar disto é cortado.
//  4. url tem de ser http ou https. Abre noutro separador, com rel sponsored.
//  5. lat/lon é o sítio do estabelecimento. radius_m é o raio em metros (omissão: 300).
//     Usa as coordenadas da paragem; a app não pede localização nova.
//  6. start e end são dias AAAA-MM-DD, inclusive, no calendário de Lisboa. Omite para não limitar.
//  7. id: minúsculas, números e hífens (até 40). É a chave dos totais no painel de estatísticas.
//
// Quem vê a linha: no máximo 1 vez por sessão (sessionStorage) e 2 por dia (localStorage). Sem cookies.
// Ocultar esconde ESSE patrocinador 30 dias. Duas ocultações escondem todos durante 90 dias.
// Não aparece em greve, alerta, percurso de linha, a bordo, a planear viagem, noutra hora,
// enquanto as partidas carregam, nem com o convite de instalar ou de avisos de linha no ecrã.
//
// Exemplo (desligado; não está na lista):
// {
//   id: 'cafe-exemplo',
//   name: 'Café da Esquina',
//   subline: 'Aberto até às 19h',
//   url: 'https://example.com',
//   logo: '/patrocinios/cafe-exemplo.png',
//   lat: 41.14961,
//   lon: -8.61099,
//   radius_m: 300,
//   start: '2026-01-01',
//   end: '2026-03-31',
//   active: false,
// }

export interface Patrocinador {
  /** Chave estável (minúsculas, números, hífens). Entra nos totais do dia. */
  id: string;
  /** Nome visível, até 28 caracteres. */
  name: string;
  /** Uma linha por baixo do nome, até 45 caracteres. */
  subline: string;
  /** Página do patrocinador (http ou https). */
  url: string;
  /** Caminho no próprio site, ex. «/patrocinios/cafe.png». Sem isto, usa-se um ícone. */
  logo?: string;
  lat: number;
  lon: number;
  /** Raio em metros à volta do estabelecimento. Omissão: 300. */
  radius_m?: number;
  /** Primeiro dia inclusive (AAAA-MM-DD, Lisboa). */
  start?: string;
  /** Último dia inclusive (AAAA-MM-DD, Lisboa). */
  end?: string;
  /** false (ou ausente) não aparece. */
  active: boolean;
}

/** Lista publicada. Vazia de propósito: sem um patrocinador real, não se mostra nada. */
export const PATROCINIOS: readonly Patrocinador[] = [];
