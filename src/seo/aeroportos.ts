// =====================================================================================
// Aeroportos: páginas «como ir do aeroporto» com as linhas que lá param (dados reais dos horários).
//
// Porquê: no ChatGPT as entradas mais vistas na PAROU são viagens de e para aeroportos (Faro 16, Porto 3M e
// metro E, Vilamoura–aeroporto 55), muitas vezes em inglês (estatísticas privadas, nov.–dez. 2026). São poucas
// páginas (uma por aeroporto), cada uma com as linhas, destinos e primeira/última partida de hoje.
// Este ficheiro é puro (sem base de dados) para poder ser testado sozinho.
// =====================================================================================

export interface Aeroporto {
  slug: string;
  nome: string; // nome usado em português («Aeroporto de Lisboa»)
  nomeEn: string; // como os turistas o pesquisam («Lisbon Airport»)
  nomeOficial: string;
  iata: string;
  cidade: string; // slug da página /cidade/… mais perto (pode não existir)
  lat: number;
  lon: number;
  raio: number; // metros à volta do terminal em que uma paragem conta como «do aeroporto»
}

export const AEROPORTOS: Aeroporto[] = [
  { slug: 'lisboa', nome: 'Aeroporto de Lisboa', nomeEn: 'Lisbon Airport', nomeOficial: 'Aeroporto Humberto Delgado', iata: 'LIS', cidade: 'lisboa', lat: 38.7700, lon: -9.1290, raio: 900 },
  { slug: 'porto', nome: 'Aeroporto do Porto', nomeEn: 'Porto Airport', nomeOficial: 'Aeroporto Francisco Sá Carneiro', iata: 'OPO', cidade: 'porto', lat: 41.2372, lon: -8.6699, raio: 700 },
  { slug: 'faro', nome: 'Aeroporto de Faro', nomeEn: 'Faro Airport', nomeOficial: 'Aeroporto Gago Coutinho', iata: 'FAO', cidade: 'faro', lat: 37.0177, lon: -7.9692, raio: 700 },
  { slug: 'madeira', nome: 'Aeroporto da Madeira', nomeEn: 'Madeira Airport (Funchal)', nomeOficial: 'Aeroporto Internacional da Madeira Cristiano Ronaldo', iata: 'FNC', cidade: 'funchal', lat: 32.6942, lon: -16.7745, raio: 700 },
  { slug: 'ponta-delgada', nome: 'Aeroporto de Ponta Delgada', nomeEn: 'Ponta Delgada Airport (Azores)', nomeOficial: 'Aeroporto João Paulo II', iata: 'PDL', cidade: 'ponta-delgada', lat: 37.7428, lon: -25.6979, raio: 700 },
];

export interface LinhaAeroporto {
  codigo: string;
  operador: string;
  modo: string; // Autocarro, Metro, Comboio, Barco
  destinos: string[];
  primeira: number | null; // segundos desde a meia-noite (hoje)
  ultima: number | null;
}

export interface ResumoAeroporto {
  linhas: number;
  operadores: string[];
  modos: string[];
  primeira: { secs: number; codigo: string } | null;
  ultima: { secs: number; codigo: string } | null;
}

/** Números para a resposta curta do topo da página (o que as pessoas perguntam: que linhas, primeira e última) */
export function resumoAeroporto(linhas: LinhaAeroporto[]): ResumoAeroporto {
  let primeira: ResumoAeroporto['primeira'] = null;
  let ultima: ResumoAeroporto['ultima'] = null;
  for (const l of linhas) {
    if (l.primeira != null && (!primeira || l.primeira < primeira.secs)) primeira = { secs: l.primeira, codigo: l.codigo };
    if (l.ultima != null && (!ultima || l.ultima > ultima.secs)) ultima = { secs: l.ultima, codigo: l.codigo };
  }
  const unicos = (xs: string[]) => Array.from(new Set(xs.filter(Boolean)));
  return {
    linhas: linhas.length,
    operadores: unicos(linhas.map((l) => l.operador)),
    modos: unicos(linhas.map((l) => l.modo)),
    primeira,
    ultima,
  };
}

/** Ordem de leitura: metro e comboio primeiro (o que a maioria procura), depois por código */
export function ordenarLinhasAeroporto<T extends LinhaAeroporto>(linhas: T[]): T[] {
  const peso = (m: string) => (m === 'Metro' ? 0 : m === 'Comboio' ? 1 : m === 'Barco' ? 3 : 2);
  return linhas.slice().sort((a, b) => peso(a.modo) - peso(b.modo)
    || a.operador.localeCompare(b.operador, 'pt')
    || a.codigo.localeCompare(b.codigo, 'pt', { numeric: true }));
}
