// Índice das páginas públicas (SEO): operadores, linhas e paragens com endereços estáveis e
// legíveis (ex.: /linhas/stcp/801-av-aliados-s-pedro-da-cova, /paragens/stcp/passal).
// É construído a partir da base de horários e refeito quando chega uma base nova.
import { getDatabase } from '../db/gtfsDatabase';
import { getVersaoBaseAtiva } from '../dadosProntos';
import { nomeBonito, nomeParaEndereco, semAcentos, slug } from './texto';
import { corDaLinha } from '../../data/coresOperadores';

export interface Operador {
  feedId: string;
  slug: string;
  nome: string;
  regiao: string;
  modo: string; // Autocarro, Metro, Comboio, Barco
  linhas: Linha[];
  paragens: GrupoParagem[];
}

export interface Linha {
  routeId: string;
  feedId: string;
  slug: string;
  codigo: string; // "801", "Linha Azul", "Intercidades"
  sigla: string; // texto curto para o símbolo da linha ("801", "Az", "IC")
  nome: string; // "Av. Aliados – S. Pedro da Cova"
  tipo: number; // GTFS route_type
  cor: string;
}

export interface GrupoParagem {
  id: string; // stop_id de referência
  feedId: string;
  slug: string;
  nome: string;
  lat: number;
  lon: number;
  stopIds: string[];
}

interface Indice {
  versao: string;
  operadores: Operador[];
  porSlugOperador: Map<string, Operador>;
  linhaPorSlug: Map<string, Linha>; // `${opSlug}/${linhaSlug}`
  linhaPorRoute: Map<string, Linha>;
  paragemPorSlug: Map<string, GrupoParagem>; // `${opSlug}/${paragemSlug}`
  grupoPorStop: Map<string, GrupoParagem>;
  grelha: Map<string, GrupoParagem[]>; // células de ~1 km para "paragens perto"
}

const SLUG_OPERADOR: Record<string, string> = {
  metro_lisboa: 'metro-de-lisboa', carris: 'carris', cp: 'cp', fertagus: 'fertagus', transtejo_soflusa: 'transtejo-soflusa',
  mts: 'metro-sul-do-tejo', tcb_barreiro: 'tcb-barreiro', stcp: 'stcp', metro_porto: 'metro-do-porto', tub_braga: 'tub-braga',
  guimabus: 'guimabus', tuba_barcelos: 'tuba-barcelos', mobiave: 'mobiave', smtuc: 'smtuc', metro_mondego: 'metro-mondego', vamus: 'vamus-algarve',
  proximo_faro: 'proximo-faro', giro: 'giro-albufeira', sobe_desce_tavira: 'sobe-e-desce-tavira', horarios_funchal: 'horarios-do-funchal',
  siga_rodoeste: 'siga-rodoeste', cam_madeira: 'cam-madeira',
  'mdb-1272': 'mobicascais', carris_metropolitana: 'carris-metropolitana', 'tld-4257': 'autna', 'tld-4316': 'a-onda',
  'tld-4317': 'vai-e-vem', 'tld-4318': 'apanha-me', 'tld-4319': 'circuito-olhao', unir: 'unir',
  sit_coimbra: 'sit-regiao-de-coimbra', busway_aveiro: 'busway-regiao-de-aveiro', ave_mobilidade: 'ave-mobilidade', mov_cavado: 'mov-cavado',
  transdev_cavado: 'transdev-avic-cavado', flaviamobil: 'flaviamobil', cim_ttm: 'terras-de-tras-os-montes', tamega_sousa: 'tamega-e-sousa',
  barraqueiro_oeste_linhas: 'barraqueiro-oeste', boa_viagem: 'boa-viagem', ribatejana: 'ribatejana', rodoviaria_oeste: 'rodoviaria-do-oeste', tuviana: 'tuviana-viana-do-castelo',
  tac: 'rodoviaria-do-alentejo-tac', sabugal: 'carreira-do-sabugal', transdev_beira_baixa: 'transdev-beira-baixa', transdev_beiras: 'transdev-beiras-e-serra-da-estrela',
  transdev_douro: 'transdev-douro', transdev_alto_minho: 'transdev-alto-minho',
  alto_minho: 'alto-minho', mobiazores: 'mobiazores-terceira', sao_jorge: 'autocarros-sao-jorge', flores_utc: 'autocarros-ilha-das-flores', gouveia_estrelinha: 'estrelinha-gouveia', leziria: 'rodoleziria-scalabus',
  stub_braganca: 'stub-braganca', smat_portalegre: 'smat-portalegre', sines_urbano: 'transporte-urbano-sines', elvas_urbano: 'autocarro-urbano-elvas', aveirobus: 'aveirobus',
  muv_viseu: 'muv-viseu', tumg: 'tumg-marinha-grande', tus_sjm: 'tus-sao-joao-da-madeira', tupr_regua: 'tupr-peso-da-regua', vaievem_seia: 'vaievem-seia', anadiasim: 'anadiasim', vieiramob: 'vieiramob', nonio_alcacer: 'nonio-alcacer-do-sal', trancoso_sim: 'trancoso-sim', transfer_golega: 'transfer-golega', pdl_minibus: 'minibus-ponta-delgada', atf_fundao: 'auto-transportes-do-fundao', sintra_434: 'sintra-434-435', flexibus_almada: 'flexibus-almada', nisa_social: 'nisa-transporte-social', moura_urbano: 'transporte-urbano-moura', montemor_urbano: 'transporte-urbano-montemor-o-novo', barcos_algarve: 'barcos-do-algarve', barco_figueira: 'barco-figueira-da-foz', tua_casa_arruda: 'tua-casa-arruda-dos-vinhos', moimenta_sim: 'moimenta-sim', armamar_sim: 'armamar-sim', tarouca_municipal: 'transportes-de-tarouca', melgaco_municipal: 'carreiras-de-melgaco', atlanticoline: 'atlanticoline', atlantic_ferries: 'atlantic-ferries-setubal-troia', porto_santo_line: 'porto-santo-line',
  barraqueiro_oeste: 'tut-torres-vedras', rodoviaria_lis: 'rodoviaria-do-lis', mobilis_leiria: 'mobilis-leiria', pombus: 'pombus', toma_caldas: 'toma-caldas-da-rainha',
  rodalentejo: 'rodoviaria-do-alentejo', meio_tejo: 'meio-medio-tejo', trevo_evora: 'trevo-evora', urbanas_beja: 'urbanas-de-beja', guarda: 'urbanos-da-guarda', covilha: 'covilha-mobilidade',
  azoresbus: 'azoresbus-sao-miguel', farias_faial: 'farias-faial', utc_pico: 'utc-pico', tsm_santa_maria: 'tsm-santa-maria',
  mobi_vdl: 'mobi-viseu-dao-lafoes', lamego: 'transportes-de-lamego', mobicab: 'mobicab-castelo-branco',
  urbanos_vila_real: 'urbanos-de-vila-real',
};

const NOME_OPERADOR: Record<string, string> = {
  metro_lisboa: 'Metro de Lisboa', carris: 'Carris', cp: 'CP – Comboios de Portugal', mts: 'Metro Sul do Tejo',
  stcp: 'STCP', metro_porto: 'Metro do Porto', smtuc: 'SMTUC', metro_mondego: 'Metro Mondego', 'mdb-1272': 'MobiCascais', proximo_faro: 'Próximo',
  giro: 'GIRO', tuba_barcelos: 'TUBA', mobiave: 'Mobiave', guimabus: 'Guimabus', tub_braga: 'TUB', vamus: 'Vamus Algarve',
  sobe_desce_tavira: 'Sobe e Desce', horarios_funchal: 'Horários do Funchal', siga_rodoeste: 'SIGA Rodoeste', cam_madeira: 'CAM',
  tcb_barreiro: 'TCB Barreiro',
  transtejo_soflusa: 'Transtejo e Soflusa', carris_metropolitana: 'Carris Metropolitana', fertagus: 'Fertagus',
  'tld-4257': 'AUTNA', 'tld-4316': 'A Onda', 'tld-4317': 'Vai e Vem', 'tld-4318': 'Apanha-me!', 'tld-4319': 'Circuito Olhão',
  sit_coimbra: 'SIT Metropolitano (Região de Coimbra)', busway_aveiro: 'Busway (Região de Aveiro)', ave_mobilidade: 'Ave Mobilidade',
  mov_cavado: 'Mov Cávado', transdev_cavado: 'Transdev & Avic Cávado', flaviamobil: 'Flaviamobil', cim_ttm: 'Terras de Trás-os-Montes',
  tamega_sousa: 'Tâmega e Sousa', barraqueiro_oeste: 'TUT Torres Vedras', rodoviaria_lis: 'Rodoviária do Lis', mobilis_leiria: 'Mobilis',
  barraqueiro_oeste_linhas: 'Barraqueiro Oeste', boa_viagem: 'Boa Viagem', ribatejana: 'Ribatejana', rodoviaria_oeste: 'Rodoviária do Oeste', tuviana: 'TUViana (Viana do Castelo)',
  tac: 'Rodoviária do Alentejo (TAC)', sabugal: 'Carreira do Sabugal', transdev_beira_baixa: 'Transdev Beira Baixa', transdev_beiras: 'Transdev Beiras e Serra da Estrela',
  transdev_douro: 'Transdev Douro', transdev_alto_minho: 'Transdev Alto Minho',
  alto_minho: 'Autocarros do Alto Minho', mobiazores: 'MobiAzores (Terceira)', sao_jorge: 'Autocarros de São Jorge', flores_utc: 'Autocarros da Ilha das Flores', gouveia_estrelinha: 'Estrelinha (Gouveia)', leziria: 'RodoLezíria e Scalabus (Santarém)',
  stub_braganca: 'STUB (Bragança)', smat_portalegre: 'SMAT (Portalegre)', sines_urbano: 'Autocarro urbano de Sines', elvas_urbano: 'Autocarro urbano de Elvas', aveirobus: 'AveiroBus (Aveiro)',
  muv_viseu: 'MUV (Viseu)', tumg: 'TUMG (Marinha Grande)', tus_sjm: 'TUS (São João da Madeira)', tupr_regua: 'TUPR (Peso da Régua)', vaievem_seia: 'VaieVem (Seia)', anadiasim: 'AnadiaSIM (Anadia)', vieiramob: 'VieiraMOB (Vieira do Minho)', nonio_alcacer: 'Nónio (Alcácer do Sal)', trancoso_sim: 'Trancoso SIM', transfer_golega: 'Transfer da Golegã', pdl_minibus: 'MiniBus de Ponta Delgada', atf_fundao: 'Auto Transportes do Fundão', sintra_434: 'Sintra 434 e 435', flexibus_almada: 'Flexibus (Almada)', nisa_social: 'Nisa Transporte Social', moura_urbano: 'Transporte Urbano de Moura', montemor_urbano: 'Transporte Urbano de Montemor-o-Novo', barcos_algarve: 'Barcos do Algarve', barco_figueira: 'Barco da Figueira da Foz', tua_casa_arruda: 'TUA-C.A.S.A. (Arruda dos Vinhos)', moimenta_sim: 'Moimenta SIM (Moimenta da Beira)', armamar_sim: 'ArmamarSIM (Armamar)', tarouca_municipal: 'Transportes de Tarouca', melgaco_municipal: 'Carreiras de Melgaço', atlanticoline: 'Atlânticoline (barcos dos Açores)', atlantic_ferries: 'Atlantic Ferries (Setúbal – Tróia)', porto_santo_line: 'Porto Santo Line',
  rodalentejo: 'Rodoviária do Alentejo', meio_tejo: 'MEIO (Médio Tejo)', trevo_evora: 'TREVO (Évora)', urbanas_beja: 'Urbanas de Beja', guarda: 'Transportes Urbanos da Guarda', covilha: 'Covilhã Mobilidade',
  toma_caldas: 'TOMA (Caldas da Rainha)', pombus: 'Pombus', azoresbus: 'AzoresBus', farias_faial: 'Farias (Faial)', utc_pico: 'UTC Pico', tsm_santa_maria: 'TSM (Santa Maria)',
  mobi_vdl: 'MobiViseuDãoLafões', lamego: 'Transportes de Lamego', mobicab: 'Mobicab (Castelo Branco)',
  urbanos_vila_real: 'Urbanos de Vila Real',
};

export const REGIAO_OPERADOR: Record<string, string> = {
  metro_lisboa: 'Lisboa', carris: 'Lisboa', carris_metropolitana: 'Lisboa', fertagus: 'Lisboa', transtejo_soflusa: 'Lisboa',
  mts: 'Lisboa', tcb_barreiro: 'Lisboa', 'mdb-1272': 'Lisboa',
  stcp: 'Porto', metro_porto: 'Porto', unir: 'Porto',
  tub_braga: 'Minho', guimabus: 'Minho', tuba_barcelos: 'Minho', mobiave: 'Minho',
  smtuc: 'Coimbra', metro_mondego: 'Coimbra', sit_coimbra: 'Coimbra', busway_aveiro: 'Aveiro', aveirobus: 'Aveiro',
  muv_viseu: 'Viseu', tumg: 'Leiria', tus_sjm: 'Porto', tupr_regua: 'Norte', vaievem_seia: 'Guarda', anadiasim: 'Aveiro', vieiramob: 'Minho', nonio_alcacer: 'Alentejo', trancoso_sim: 'Guarda', transfer_golega: 'Ribatejo', pdl_minibus: 'Açores', atf_fundao: 'Castelo Branco', sintra_434: 'Lisboa', flexibus_almada: 'Setúbal', nisa_social: 'Portalegre', moura_urbano: 'Beja', montemor_urbano: 'Évora', barcos_algarve: 'Algarve', barco_figueira: 'Coimbra', tua_casa_arruda: 'Oeste', moimenta_sim: 'Viseu', armamar_sim: 'Viseu', tarouca_municipal: 'Viseu', melgaco_municipal: 'Minho', atlanticoline: 'Açores', atlantic_ferries: 'Lisboa', porto_santo_line: 'Madeira',
  ave_mobilidade: 'Minho', mov_cavado: 'Minho', transdev_cavado: 'Minho',
  flaviamobil: 'Norte', cim_ttm: 'Norte', tamega_sousa: 'Norte',
  rodoviaria_lis: 'Leiria', mobilis_leiria: 'Leiria', pombus: 'Leiria', toma_caldas: 'Leiria',
  barraqueiro_oeste_linhas: 'Oeste', boa_viagem: 'Oeste', rodoviaria_oeste: 'Oeste', ribatejana: 'Ribatejo', tuviana: 'Minho', tac: 'Alentejo', sabugal: 'Guarda',
  transdev_beira_baixa: 'Castelo Branco', transdev_beiras: 'Guarda', transdev_douro: 'Norte', transdev_alto_minho: 'Minho', alto_minho: 'Minho', mobiazores: 'Açores', sao_jorge: 'Açores', flores_utc: 'Açores', gouveia_estrelinha: 'Guarda', leziria: 'Ribatejo', stub_braganca: 'Norte', smat_portalegre: 'Alentejo', sines_urbano: 'Alentejo', elvas_urbano: 'Alentejo',
  rodalentejo: 'Alentejo', meio_tejo: 'Ribatejo', trevo_evora: 'Alentejo', urbanas_beja: 'Alentejo', guarda: 'Guarda', covilha: 'Castelo Branco', barraqueiro_oeste: 'Leiria',
  vamus: 'Algarve', proximo_faro: 'Algarve', giro: 'Algarve', sobe_desce_tavira: 'Algarve', 'tld-4319': 'Algarve',
  horarios_funchal: 'Madeira', siga_rodoeste: 'Madeira', cam_madeira: 'Madeira',
  azoresbus: 'Açores', farias_faial: 'Açores', utc_pico: 'Açores', tsm_santa_maria: 'Açores',
  mobi_vdl: 'Viseu', mobicab: 'Castelo Branco', lamego: 'Norte', urbanos_vila_real: 'Norte',
  cp: 'Todo o país',
};

export const NOME_REGIAO: Record<string, string> = {
  Lisboa: 'Lisboa e Setúbal (Área Metropolitana de Lisboa)',
  Porto: 'Porto (Área Metropolitana do Porto)',
  Minho: 'Braga, Guimarães, Barcelos, Famalicão, Ave e Cávado',
  Coimbra: 'Coimbra e Região de Coimbra',
  Aveiro: 'Região de Aveiro',
  Viseu: 'Viseu e Dão Lafões',
  'Castelo Branco': 'Castelo Branco',
  Leiria: 'Região de Leiria e Oeste',
  Alentejo: 'Alentejo (Évora, Beja, Portalegre e litoral)',
  Guarda: 'Guarda e Serra da Estrela',
  Ribatejo: 'Médio Tejo e Lezíria do Tejo',
  Norte: 'Tâmega e Sousa, Alto Tâmega, Trás-os-Montes, Vila Real e Douro',
  Algarve: 'Algarve',
  Madeira: 'Madeira',
  'Açores': 'Açores',
  'Todo o país': 'Comboios em todo o país',
  Outros: 'Outros operadores',
};

const NOME_SERVICO_CP: Record<string, string> = { AP: 'Alfa Pendular', IC: 'Intercidades', IR: 'Inter-regional', R: 'Regional', U: 'Urbano' };

export function modoDoTipo(tipo: number): string {
  if (tipo === 0 || tipo === 5 || tipo === 7) return 'Elétrico';
  if (tipo === 1) return 'Metro';
  if (tipo === 2) return 'Comboio';
  if (tipo === 4) return 'Barco';
  return 'Autocarro';
}

function distM(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function distanciaMetros(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  return distM(a, b);
}

function celula(lat: number, lon: number) {
  return `${Math.floor(lat * 100)}:${Math.floor(lon * 80)}`;
}

let indice: Indice | null = null;
let aConstruir = false;

function versaoAtual(): string {
  try { return String(getVersaoBaseAtiva() || 'local'); } catch { return 'local'; }
}

function construir(): Indice {
  const t0 = Date.now();
  const db = getDatabase();
  const feeds = db.prepare(`SELECT id, operator_name, mode FROM feeds WHERE id IN (SELECT DISTINCT feed_id FROM routes)`).all() as Array<{ id: string; operator_name: string; mode: string }>;
  const operadores: Operador[] = [];
  const porSlugOperador = new Map<string, Operador>();
  const linhaPorSlug = new Map<string, Linha>();
  const linhaPorRoute = new Map<string, Linha>();
  const paragemPorSlug = new Map<string, GrupoParagem>();
  const grupoPorStop = new Map<string, GrupoParagem>();
  const grelha = new Map<string, GrupoParagem[]>();

  const primeiraUltima = db.prepare(`
    SELECT (SELECT s.stop_name FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id WHERE st.trip_id = t.trip_id ORDER BY st.stop_sequence ASC LIMIT 1) AS inicio,
           (SELECT s.stop_name FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id WHERE st.trip_id = t.trip_id ORDER BY st.stop_sequence DESC LIMIT 1) AS fim
    FROM trips t WHERE t.route_id = ? LIMIT 1`);
  const comHorarios = new Set<string>((db.prepare('SELECT DISTINCT stop_id FROM stop_times').all() as Array<{ stop_id: string }>).map((r) => r.stop_id));

  for (const f of feeds) {
    const opSlug = SLUG_OPERADOR[f.id] || slug(f.operator_name, 40);
    if (porSlugOperador.has(opSlug)) continue;
    const op: Operador = {
      feedId: f.id,
      slug: opSlug,
      nome: NOME_OPERADOR[f.id] || nomeBonito(f.operator_name),
      regiao: REGIAO_OPERADOR[f.id] || 'Outros',
      modo: f.mode || 'Autocarro',
      linhas: [],
      paragens: [],
    };

    // Linhas
    const rotas = db.prepare(`SELECT route_id, route_short_name, route_long_name, route_type, route_color FROM routes WHERE feed_id = ? ORDER BY route_id`).all(f.id) as Array<{ route_id: string; route_short_name: string | null; route_long_name: string | null; route_type: number; route_color: string | null }>;
    const usados = new Set<string>();
    for (const r of rotas) {
      let codigo = String(r.route_short_name || '').trim();
      const original = codigo;
      // nome: o que se mostra; nomeEnd: o que forma o endereço (não muda quando o nome mostrado melhora)
      let nome = nomeBonito(String(r.route_long_name || '').trim());
      let nomeEnd = nomeParaEndereco(String(r.route_long_name || '').trim());
      if (f.id === 'cp' && NOME_SERVICO_CP[codigo]) codigo = NOME_SERVICO_CP[codigo];
      if (!nome || f.id === 'cp') {
        const pu = primeiraUltima.get(r.route_id) as { inicio?: string; fim?: string } | undefined;
        if (pu?.inicio && pu?.fim) {
          nome = `${nomeBonito(pu.inicio)} – ${nomeBonito(pu.fim)}`;
          nomeEnd = `${nomeParaEndereco(pu.inicio)} – ${nomeParaEndereco(pu.fim)}`;
        }
      }
      if (f.id === 'metro_lisboa' && nome && !/^linha/i.test(nome)) { codigo = `Linha ${nome}`; nome = ''; nomeEnd = ''; }
      nome = nome.replace(/\s+-\s+/g, ' – ');
      nomeEnd = nomeEnd.replace(/\s+-\s+/g, ' – ');
      if (!codigo && !nome) continue;
      let s = slug(`${codigo} ${nomeEnd || nome}`, 70);
      if (usados.has(s)) { let n = 2; while (usados.has(`${s}-${n}`)) n++; s = `${s}-${n}`; }
      usados.add(s);
      const sigla = original && original.length <= 5 ? original
        : f.id === 'cp' ? 'CP'
        : (codigo || nome).split(/\s+/).filter((p) => !/^(de|da|do|dos|das|e)$/i.test(p)).map((p) => p[0]).join('').slice(0, 4).toUpperCase();
      const linha: Linha = { routeId: r.route_id, feedId: f.id, slug: s, codigo, sigla, nome, tipo: Number(r.route_type ?? 3), cor: corDaLinha({ feedId: f.id, routeColor: r.route_color, lineCode: codigo || r.route_short_name, lineName: nome || r.route_long_name }) };
      op.linhas.push(linha);
      linhaPorSlug.set(`${opSlug}/${s}`, linha);
      linhaPorRoute.set(r.route_id, linha);
    }
    if (op.linhas.length === 0) continue;

    // Paragens: as do mesmo nome a menos de 300 m (os dois lados da rua, cais da mesma estação) ficam juntas
    const paragens = db.prepare(`SELECT stop_id, stop_name, stop_lat, stop_lon FROM stops WHERE feed_id = ? AND COALESCE(location_type, 0) = 0 ORDER BY stop_id`).all(f.id) as Array<{ stop_id: string; stop_name: string; stop_lat: number; stop_lon: number }>;
    const porNome = new Map<string, GrupoParagem[]>();
    // Operadores sem horários na base (ex.: Carris Metropolitana, que vem da API em tempo real):
    // entram todas as paragens
    const temViagens = Boolean(db.prepare('SELECT 1 FROM trips WHERE feed_id = ? LIMIT 1').get(f.id));
    for (const p of paragens) {
      if (temViagens && !comHorarios.has(p.stop_id)) continue;
      if (!Number.isFinite(p.stop_lat) || !Number.isFinite(p.stop_lon) || !p.stop_name || p.stop_name.trim().length < 2) continue;
      const chave = semAcentos(p.stop_name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const lista = porNome.get(chave) || [];
      const perto = lista.find((g) => distM(g, { lat: p.stop_lat, lon: p.stop_lon }) < 300);
      if (perto) {
        perto.stopIds.push(p.stop_id);
        const n = perto.stopIds.length;
        perto.lat += (p.stop_lat - perto.lat) / n;
        perto.lon += (p.stop_lon - perto.lon) / n;
      } else {
        lista.push({ id: p.stop_id, feedId: f.id, slug: slug(nomeParaEndereco(p.stop_name), 70), nome: nomeBonito(p.stop_name), lat: p.stop_lat, lon: p.stop_lon, stopIds: [p.stop_id] });
        porNome.set(chave, lista);
      }
    }
    const usadosP = new Set<string>();
    const grupos = Array.from(porNome.values()).flat().sort((a, b) => a.id.localeCompare(b.id));
    for (const g of grupos) {
      let s = g.slug || slug(g.nome, 70);
      if (usadosP.has(s)) { let n = 2; while (usadosP.has(`${s}-${n}`)) n++; s = `${s}-${n}`; }
      usadosP.add(s);
      g.slug = s;
      op.paragens.push(g);
      paragemPorSlug.set(`${opSlug}/${s}`, g);
      for (const id of g.stopIds) grupoPorStop.set(id, g);
      const c = celula(g.lat, g.lon);
      grelha.set(c, [...(grelha.get(c) || []), g]);
    }
    op.linhas.sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt', { numeric: true }) || a.nome.localeCompare(b.nome, 'pt'));
    op.paragens.sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    operadores.push(op);
    porSlugOperador.set(opSlug, op);
  }
  const ordemRegiao = ['Lisboa', 'Porto', 'Todo o país', 'Minho', 'Norte', 'Aveiro', 'Viseu', 'Coimbra', 'Castelo Branco', 'Guarda', 'Leiria', 'Ribatejo', 'Alentejo', 'Algarve', 'Madeira', 'Açores', 'Outros'];
  operadores.sort((a, b) => ordemRegiao.indexOf(a.regiao) - ordemRegiao.indexOf(b.regiao) || b.linhas.length - a.linhas.length);
  console.log(`[SEO] Índice: ${operadores.length} operadores, ${linhaPorRoute.size} linhas, ${paragemPorSlug.size} paragens (${Date.now() - t0} ms)`);
  return { versao: versaoAtual(), operadores, porSlugOperador, linhaPorSlug, linhaPorRoute, paragemPorSlug, grupoPorStop, grelha };
}

/** Índice atual (refeito em segundo plano quando chega uma base de horários nova). */
export function obterIndice(): Indice | null {
  const v = versaoAtual();
  if (!indice || (indice.versao !== v && !aConstruir)) {
    if (!indice) {
      try { indice = construir(); } catch (err: any) { console.warn('[SEO] Índice falhou:', err?.message || err); return null; }
    } else {
      aConstruir = true;
      setTimeout(() => {
        try { indice = construir(); } catch (err: any) { console.warn('[SEO] Índice falhou:', err?.message || err); }
        aConstruir = false;
      }, 50);
    }
  }
  return indice;
}

export function paragensPerto(lat: number, lon: number, raio = 400, max = 12): Array<{ g: GrupoParagem; d: number }> {
  const ix = obterIndice();
  if (!ix) return [];
  const out: Array<{ g: GrupoParagem; d: number }> = [];
  const la = Math.floor(lat * 100);
  const lo = Math.floor(lon * 80);
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const g of ix.grelha.get(`${la + i}:${lo + j}`) || []) {
        const d = distM({ lat, lon }, g);
        if (d <= raio) out.push({ g, d });
      }
    }
  }
  return out.sort((a, b) => a.d - b.d).slice(0, max);
}

export function operadorDoFeed(feedId: string): Operador | undefined {
  return obterIndice()?.operadores.find((o) => o.feedId === feedId);
}
