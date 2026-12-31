/**
 * Cores de marca dos operadores de transporte em Portugal.
 *
 * Regra de produto: cada operador usa a cor principal com que as pessoas o reconhecem
 * em todo o lado (cartões de partida, Perto, detalhe da paragem, Horários, listas, selos).
 * As cores por série do GTFS (ex.: o roxo da série 800 da STCP) não entram na interface.
 *
 * Exceção: Metro do Porto e Metro de Lisboa mantêm a cor oficial de cada linha, porque
 * é assim que se identifica a linha.
 */

export const COR_OMISSAO = '#2563EB';

/** Cor principal de cada feed / operador. Chaves normalizadas (minúsculas, `_`). */
export const COR_MARCA_OPERADOR: Record<string, string> = {
  // Porto e AMP
  stcp: '#0072C6',
  unir: '#EAB308',
  metro_porto: '#003DA5',

  // Lisboa e AML
  carris: '#F2B705',
  carris_metropolitana: '#F5B800',
  metro_lisboa: '#EE1C25',
  cp: '#00843D',
  fertagus: '#005AA9',
  transtejo_soflusa: '#F26522',
  mts: '#009FE3',
  tcb_barreiro: '#1F7A3A',
  mobicascais: '#0A8F86',

  // Norte e Centro
  tub_braga: '#0069B4',
  guimabus: '#2E7D4F',
  tuba_barcelos: '#C41E3A',
  mobiave: '#0066A1',
  smtuc: '#C8102E',
  metro_mondego: '#C48A00',
  sit_coimbra: '#0055A4',
  busway_aveiro: '#0077C8',
  aveirobus: '#0077C8',
  muv_viana: '#0077B6',
  tut_torres_vedras: '#0055A4',
  covilha_mobilidade: '#C2410C',
  tce_evora: '#1F7A3A',
  ave_mobilidade: '#0066A1',
  mov_cavado: '#1F7A3A',
  transdev_cavado: '#E30613',
  flaviamobil: '#0055A4',
  cim_ttm: '#8B4513',
  tamega_sousa: '#0066A1',
  urbanos_vila_real: '#0055A4',
  lamego: '#8B1E3F',
  mobi_vdl: '#0077C8',
  mobilis_leiria: '#0077C8',
  rodoviaria_lis: '#E30613',
  pombus: '#C8102E',
  toma_caldas: '#F39200',
  rodalentejo: '#00843D',
  meio_tejo: '#00857A',
  barraqueiro_oeste_linhas: '#C8102E',
  boa_viagem: '#00843D',
  ribatejana: '#1D4F91',
  rodoviaria_oeste: '#0077A8',
  tuviana: '#0B6FA4',
  tac: '#00843D',
  sabugal: '#B5121B',
  transdev_beira_baixa: '#E2001A',
  transdev_beiras: '#E2001A',
  transdev_douro: '#E2001A',
  transdev_alto_minho: '#E2001A',
  alto_minho: '#0F5BB5',
  mobiazores: '#0E8AA0',
  sao_jorge: '#E2001A',
  flores_utc: '#1E4B8F',
  gouveia_estrelinha: '#1B8FCB',
  leziria: '#0072BC',
  stub_braganca: '#139A4B',
  smat_portalegre: '#C79A00',
  sines_urbano: '#0A6EBD',
  elvas_urbano: '#7B5EA7',
  muv_viseu: '#8A7400',
  tumg: '#00963A',
  tus_sjm: '#14808F',
  tupr_regua: '#1F3A5F',
  vaievem_seia: '#2B7FB8',
  anadiasim: '#A3158C',
  vieiramob: '#B45309',
  nonio_alcacer: '#4D7C0F',
  trancoso_sim: '#5F7A1F',
  transfer_golega: '#00803A',
  pdl_minibus: '#00964C',
  atf_fundao: '#1D70B8',
  sintra_434: '#00843D',
  flexibus_almada: '#00A3AD',
  nisa_social: '#8E0F55',
  moura_urbano: '#0A6E4F',
  montemor_urbano: '#7A1F3D',
  atlanticoline: '#0067B1',
  atlantic_ferries: '#00508F',
  porto_santo_line: '#0B3C7D',
  barcos_algarve: '#1B5E9E',
  barco_figueira: '#003A70',
  tua_casa_arruda: '#0A7E8C',
  moimenta_sim: '#5B3F98',
  armamar_sim: '#24892E',
  tarouca_municipal: '#8A1538',
  melgaco_municipal: '#2C7A3F',
  trevo_evora: '#017682',
  urbanas_beja: '#E30613',
  guarda: '#1D6F42',
  covilha: '#00558C',
  barraqueiro_oeste: '#0055A4',
  mobicab: '#C2410C',

  // Algarve
  vamus: '#E85D04',
  proximo_faro: '#E85D04',
  giro: '#00A3A1',
  sobe_desce_tavira: '#0077B6',
  'tld-4257': '#E85D04',
  'tld-4316': '#0077B6',
  'tld-4317': '#2E7D4F',
  'tld-4318': '#C2410C',
  'tld-4319': '#0077B6',

  // Madeira e Açores
  horarios_funchal: '#EAB308',
  siga_rodoeste: '#0055A5',
  cam_madeira: '#C41E3A',
  azoresbus: '#005EB8',
  farias_faial: '#C8102E',
  utc_pico: '#1F7A3A',
  tsm_santa_maria: '#0077B6',

  // Longo curso
  flixbus_pt: '#73D700',
};

const ALIAS_FEED: Record<string, string> = {
  stcp_porto: 'stcp',
  'stcp-porto': 'stcp',
  unir_mobilidade: 'unir',
  'unir-mobilidade': 'unir',
  carris_lisboa: 'carris',
  'carris-lisboa': 'carris',
  'carris-metropolitana': 'carris_metropolitana',
  metro_do_porto: 'metro_porto',
  'metro-do-porto': 'metro_porto',
  'metro-porto': 'metro_porto',
  metro_de_lisboa: 'metro_lisboa',
  'metro-de-lisboa': 'metro_lisboa',
  'metro-lisboa': 'metro_lisboa',
  cp_comboios: 'cp',
  'cp-comboios': 'cp',
  'transtejo-soflusa': 'transtejo_soflusa',
  ttsl: 'transtejo_soflusa',
  metro_sul_do_tejo: 'mts',
  'metro-sul-do-tejo': 'mts',
  'tub-braga': 'tub_braga',
  tub: 'tub_braga',
  smtuc_coimbra: 'smtuc',
  'smtuc-coimbra': 'smtuc',
  'metro-mondego': 'metro_mondego',
  vamus_algarve: 'vamus',
  'vamus-algarve': 'vamus',
  'horarios-funchal': 'horarios_funchal',
  'horarios-do-funchal': 'horarios_funchal',
  'siga-rodoeste': 'siga_rodoeste',
  'cam-madeira': 'cam_madeira',
  'mdb-1272': 'mobicascais',
  'tcb-barreiro': 'tcb_barreiro',
  tuba: 'tuba_barcelos',
  'tuba-barcelos': 'tuba_barcelos',
  mobiave_famalicao: 'mobiave',
  'proximo-faro': 'proximo_faro',
  giro_albufeira: 'giro',
  'giro-albufeira': 'giro',
  sobe_e_desce_tavira: 'sobe_desce_tavira',
  'sobe-e-desce-tavira': 'sobe_desce_tavira',
  flixbus: 'flixbus_pt',
  'flixbus-pt': 'flixbus_pt',
};

/** Cores oficiais das linhas do Metro do Porto. */
export const COR_LINHA_METRO_PORTO: Record<string, string> = {
  A: '#00609C',
  B: '#EE3124',
  BX: '#EE3124',
  C: '#00A651',
  D: '#FFCB05',
  E: '#6F2C91',
  F: '#F58220',
};

/** Cores oficiais das linhas do Metro de Lisboa. */
export const COR_LINHA_METRO_LISBOA: Record<string, string> = {
  AZUL: '#0072CE',
  A: '#0072CE',
  AZ: '#0072CE',
  AMARELA: '#F4B223',
  AMARELO: '#F4B223',
  B: '#F4B223',
  AM: '#F4B223',
  VERDE: '#00A651',
  C: '#00A651',
  VD: '#00A651',
  VERMELHA: '#EE1C25',
  VERMELHO: '#EE1C25',
  D: '#EE1C25',
  VM: '#EE1C25',
};

export interface PedidoCorLinha {
  feedId?: string | null;
  operatorId?: string | null;
  operatorName?: string | null;
  routeColor?: string | null;
  lineCode?: string | null;
  lineName?: string | null;
}

export function normalizarHex(cor?: string | null): string | undefined {
  const bruto = String(cor || '').trim();
  if (!bruto) return undefined;
  const hex = bruto.startsWith('#') ? bruto.slice(1) : bruto;
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toUpperCase()}`;
  return undefined;
}

function chaveBruta(valor?: string | null): string {
  return String(valor || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s./]+/g, '_')
    .replace(/-+/g, '_');
}

export function chaveOperador(feedId?: string | null, operatorName?: string | null): string | undefined {
  for (const original of [feedId, operatorName]) {
    const cru = String(original || '').trim().toLowerCase();
    if (!cru) continue;
    if (COR_MARCA_OPERADOR[cru]) return cru;
    if (ALIAS_FEED[cru] && COR_MARCA_OPERADOR[ALIAS_FEED[cru]]) return ALIAS_FEED[cru];
  }
  const candidatos = [feedId, operatorName].map(chaveBruta).filter(Boolean);
  for (const bruto of candidatos) {
    const alias = ALIAS_FEED[bruto] || ALIAS_FEED[bruto.replace(/_/g, '-')] || bruto;
    if (COR_MARCA_OPERADOR[alias]) return alias;
    if (COR_MARCA_OPERADOR[bruto]) return bruto;
    const comHifen = bruto.replace(/_/g, '-');
    if (COR_MARCA_OPERADOR[comHifen]) return comHifen;
  }

  const nome = chaveBruta(operatorName).replace(/_/g, ' ');
  if (!nome) return undefined;
  if (/\bstcp\b/.test(nome)) return 'stcp';
  if (/\bunir\b/.test(nome)) return 'unir';
  if (/metro do porto|metropolitano do porto/.test(nome)) return 'metro_porto';
  if (/metro de lisboa|metropolitano de lisboa/.test(nome)) return 'metro_lisboa';
  if (/carris metropolitana/.test(nome)) return 'carris_metropolitana';
  if (/\bcarris\b/.test(nome)) return 'carris';
  if (/\bcp\b|comboios de portugal/.test(nome)) return 'cp';
  if (/fertagus/.test(nome)) return 'fertagus';
  if (/transtejo|soflusa|ttsl/.test(nome)) return 'transtejo_soflusa';
  if (/metro sul do tejo|\bmts\b/.test(nome)) return 'mts';
  if (/\btub\b|transportes urbanos de braga/.test(nome)) return 'tub_braga';
  if (/smtuc/.test(nome)) return 'smtuc';
  if (/horarios do funchal/.test(nome)) return 'horarios_funchal';
  if (/mobicascais|cascais proxima/.test(nome)) return 'mobicascais';
  if (/vamus/.test(nome)) return 'vamus';
  if (/guimabus|\btug\b/.test(nome)) return 'guimabus';
  if (/\btuba\b/.test(nome)) return 'tuba_barcelos';
  if (/mobiave/.test(nome)) return 'mobiave';
  if (/metro mondego|metrobus/.test(nome)) return 'metro_mondego';
  if (/\btcb\b|barreiro/.test(nome)) return 'tcb_barreiro';
  if (/siga/.test(nome)) return 'siga_rodoeste';
  if (/\bcam\b/.test(nome)) return 'cam_madeira';
  if (/flixbus/.test(nome)) return 'flixbus_pt';
  if (/aveirobus|aveiro bus/.test(nome)) return 'aveirobus';
  if (/viseu/.test(nome) && /\bmuv\b/.test(nome)) return 'muv_viseu';
  if (/\btumg\b|marinha grande/.test(nome)) return 'tumg';
  if (/\btus\b.*madeira/.test(nome)) return 'tus_sjm';
  if (/\btupr\b/.test(nome)) return 'tupr_regua';
  if (/vaievem/.test(nome)) return 'vaievem_seia';
  if (/anadiasim/.test(nome)) return 'anadiasim';
  if (/vieiramob/.test(nome)) return 'vieiramob';
  if (/\bnonio\b/.test(nome)) return 'nonio_alcacer';
  if (/trancoso sim/.test(nome)) return 'trancoso_sim';
  if (/transfer da golega/.test(nome)) return 'transfer_golega';
  if (/minibus de ponta delgada/.test(nome)) return 'pdl_minibus';
  if (/auto transportes do fundao|\batf\b/.test(nome)) return 'atf_fundao';
  if (/sintra 434|scotturb/.test(nome)) return 'sintra_434';
  if (/flexibus/.test(nome)) return 'flexibus_almada';
  if (/nisa transporte social/.test(nome)) return 'nisa_social';
  if (/transporte urbano de moura/.test(nome)) return 'moura_urbano';
  if (/transporte urbano de montemor/.test(nome)) return 'montemor_urbano';
  if (/atlanticoline/.test(nome)) return 'atlanticoline';
  if (/atlantic ferries/.test(nome)) return 'atlantic_ferries';
  if (/porto santo line/.test(nome)) return 'porto_santo_line';
  if (/barcos do algarve|barcos de olhao|rio guadiana|animaris|silnido|praia de faro \(barco\)/.test(nome)) return 'barcos_algarve';
  if (/barco da figueira/.test(nome)) return 'barco_figueira';
  if (/tua-c\.?a\.?s\.?a|arruda dos vinhos/.test(nome)) return 'tua_casa_arruda';
  if (/moimenta sim/.test(nome)) return 'moimenta_sim';
  if (/armamar ?sim/.test(nome)) return 'armamar_sim';
  if (/transportes de tarouca/.test(nome)) return 'tarouca_municipal';
  if (/carreiras de melgaco|mobilytour|transportes santa barbara/.test(nome)) return 'melgaco_municipal';
  if (/\bmuv\b|viana do castelo/.test(nome)) return 'muv_viana';
  if (/\btut\b|torres vedras/.test(nome)) return 'tut_torres_vedras';
  if (/covilha|movicovilha/.test(nome)) return 'covilha_mobilidade';
  if (/\btce\b|evora|trevo/.test(nome)) return 'tce_evora';
  return undefined;
}

export function eMetroComCorDeLinha(chave?: string): boolean {
  return chave === 'metro_porto' || chave === 'metro_lisboa';
}

function codigoLinhaMetro(lineCode?: string | null, lineName?: string | null): string {
  const bruto = `${lineCode || ''} ${lineName || ''}`.trim();
  return bruto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

export function corLinhaMetroPorto(lineCode?: string | null, lineName?: string | null): string | undefined {
  const texto = codigoLinhaMetro(lineCode, lineName);
  const codigo = String(lineCode || '').trim().toUpperCase();
  if (COR_LINHA_METRO_PORTO[codigo]) return COR_LINHA_METRO_PORTO[codigo];
  if (/\bBX\b/.test(texto)) return COR_LINHA_METRO_PORTO.BX;
  const letra = texto.match(/\bLINHA\s+([A-F])\b/) || texto.match(/^([A-F])\b/);
  if (letra) return COR_LINHA_METRO_PORTO[letra[1]];
  return undefined;
}

export function corLinhaMetroLisboa(lineCode?: string | null, lineName?: string | null): string | undefined {
  const texto = codigoLinhaMetro(lineCode, lineName);
  const codigo = String(lineCode || '').trim().toUpperCase().replace(/^LINHA\s+/, '');
  if (COR_LINHA_METRO_LISBOA[codigo]) return COR_LINHA_METRO_LISBOA[codigo];
  if (/\bAZUL\b/.test(texto)) return COR_LINHA_METRO_LISBOA.AZUL;
  if (/\bAMAREL/.test(texto)) return COR_LINHA_METRO_LISBOA.AMARELA;
  if (/\bVERDE\b/.test(texto)) return COR_LINHA_METRO_LISBOA.VERDE;
  if (/\bVERMELH/.test(texto)) return COR_LINHA_METRO_LISBOA.VERMELHA;
  return undefined;
}

export function corMarcaOperador(feedId?: string | null, operatorName?: string | null): string | undefined {
  const chave = chaveOperador(feedId, operatorName);
  return chave ? COR_MARCA_OPERADOR[chave] : undefined;
}

/**
 * Cor a mostrar para uma linha: marca do operador, ou a cor oficial da linha no metro
 * do Porto e de Lisboa. Sem operador conhecido, fica a cor GTFS (ou a omissão).
 */
export function corDaLinha(pedido: PedidoCorLinha = {}): string {
  const feed = pedido.feedId || pedido.operatorId;
  const chave = chaveOperador(feed, pedido.operatorName);
  const gtfs = normalizarHex(pedido.routeColor);

  if (chave === 'metro_porto') {
    return corLinhaMetroPorto(pedido.lineCode, pedido.lineName) || gtfs || COR_MARCA_OPERADOR.metro_porto;
  }
  if (chave === 'metro_lisboa') {
    return corLinhaMetroLisboa(pedido.lineCode, pedido.lineName) || gtfs || COR_MARCA_OPERADOR.metro_lisboa;
  }

  const marca = chave ? COR_MARCA_OPERADOR[chave] : undefined;
  if (marca) return marca;
  return gtfs || COR_OMISSAO;
}
