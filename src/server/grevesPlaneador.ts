// =====================================================================================
// PAROU.PT — Greves nos trajetos
//
// Uma greve confirmada pelo operador (avisos oficiais: CP, Metro de Lisboa, TML, Carris Metropolitana…, ou o comunicado do
// operador publicado pela imprensa quando não há aviso no site dele, ver grevesNoticias.ts) aparece no troço
// do trajeto que usa esse operador, se a viagem sai dentro do período da greve, ou num dia em que o operador avisa que
// ainda há perturbações. Sem aviso do operador (no site dele ou comunicado nas notícias), não se mostra nada.
// =====================================================================================
import { numeroDoComboio } from './cpServicosMinimos';
import { DateTime } from 'luxon';
import { avisosEmMemoria } from './centralAlertsEngine';
import { FONTE_AVISOS_FIXOS } from './avisosFixos';
import { operadorDoAviso } from './alertasEngine';
import { diaDeServico, servicoDoDia } from './greveServico';
import { chaveEstacao } from './grevesEstacoes';
import { getDatabase } from './db/gtfsDatabase';
import type { GreveTroco } from '../types/perto';

/** Nomes com que cada operador aparece nos avisos oficiais e nas notícias (comparados sem acentos nem maiúsculas). Todos
 *  os operadores da app, do continente e das ilhas; um operador novo sem entrada aqui usa o nome com que está na base
 *  (ver nomesDoOperador). */
const OPERADORES: Record<string, string[]> = {
  cp: ['cp', 'cp - comboios de portugal', 'comboios de portugal'],
  metro_lisboa: ['metro de lisboa', 'metropolitano de lisboa'],
  carris: ['carris', 'carris (lisboa)'],
  cm: ['carris metropolitana'],
  cmh: ['carris metropolitana'],
  carris_metropolitana: ['carris metropolitana'],
  fertagus: ['fertagus'],
  transtejo_soflusa: ['transtejo soflusa', 'transtejo', 'soflusa'],
  mts: ['metro sul do tejo', 'metro transportes do sul', 'mts'],
  tcb_barreiro: ['tcb barreiro', 'tcb'],
  stcp: ['stcp', 'stcp (porto)'],
  metro_porto: ['metro do porto'],
  unir: ['unir'],
  unirh: ['unir'],
  tub_braga: ['tub', 'tub braga', 'transportes urbanos de braga'],
  guimabus: ['guimabus', 'guimabus (guimaraes)'],
  tuba_barcelos: ['tuba barcelos', 'tuba'],
  mobiave: ['mobiave', 'mobiave (famalicao)'],
  mobiave_famalicao: ['mobiave', 'mobiave famalicao'],
  smtuc: ['smtuc', 'smtuc (coimbra)'],
  smtuc_coimbra: ['smtuc', 'smtuc coimbra'],
  metro_mondego: ['metro mondego', 'metro mondego (coimbra)'],
  vamus: ['vamus algarve', 'vamus'],
  vamus_algarve: ['vamus algarve', 'vamus'],
  proximo_faro: ['proximo', 'proximo (faro)'],
  giro: ['giro', 'giro albufeira'],
  giro_albufeira: ['giro', 'giro albufeira'],
  sobe_desce_tavira: ['sobe e desce', 'sobe e desce (tavira)'],
  sobe_e_desce_tavira: ['sobe e desce', 'sobe e desce tavira'],
  horarios_funchal: ['horarios do funchal'],
  siga_rodoeste: ['rodoeste', 'siga rodoeste'],
  atlantic_ferries: ['atlantic ferries', 'atlantic ferries (setubal - troia)'],
  porto_santo_line: ['porto santo line', 'lobo marinho'],
  cam_madeira: ['cam', 'companhia de autocarros da madeira', 'cam - companhia de autocarros da madeira'],
  barraqueiro_oeste: ['tut torres vedras', 'barraqueiro oeste', 'barraqueiro oeste (tut torres vedras)'],
  tut_torres_vedras: ['tut torres vedras', 'tut - transportes urbanos de torres vedras'],
  'mdb-1272': ['mobicascais', 'cascais proxima'],
  mobicascais: ['mobicascais', 'cascais proxima'],
  mobilis_leiria: ['mobilis', 'mobilis (leiria)'],
  aveirobus: ['aveirobus'],
  sit_coimbra: ['sit metropolitano', 'busway coimbra', 'busway'],
  busway_aveiro: ['busway', 'busway aveiro', 'ciraveiro', 'busway ciraveiro'],
  ave_mobilidade: ['ave mobilidade'],
  mov_cavado: ['mov cavado', 'transdev cavado', 'cavado mobilidade'],
  transdev_cavado: ['transdev', 'avic', 'transdev cavado'],
  flaviamobil: ['flaviamobil'],
  cim_ttm: ['terras de tras-os-montes'],
  tamega_sousa: ['transdev', 'transdev tamega e sousa'],
  rodoviaria_lis: ['rodoviaria do lis', 'rdl'],
  pombus: ['pombus'],
  toma_caldas: ['toma', 'rodoviaria do oeste'],
  rodalentejo: ['rodoviaria do alentejo', 'transportes do alentejo central', 'autocarros do baixo alentejo', 'transportes do alto alentejo'],
  meio_tejo: ['meio', 'rmtejo', 'rodoviaria do tejo', 'medio tejo'],
  barraqueiro_oeste_linhas: ['barraqueiro oeste', 'barraqueiro transportes'],
  boa_viagem: ['boa viagem', 'barraqueiro transportes'],
  ribatejana: ['ribatejana', 'barraqueiro transportes'],
  rodoviaria_oeste: ['rodoviaria do oeste', 'rdo'],
  tuviana: ['tuviana', 'transportes urbanos de viana do castelo'],
  tac: ['rodoviaria do alentejo', 'transportes do alentejo central'],
  sabugal: ['viuva monteiro'],
  transdev_beira_baixa: ['transdev', 'transdev interior', 'transdev beira baixa'],
  transdev_beiras: ['transdev', 'transdev interior', 'transdev beiras e serra da estrela'],
  transdev_douro: ['transdev', 'transdev douro'],
  transdev_alto_minho: ['transdev', 'transdev norte', 'transdev alto minho'],
  alto_minho: ['courense', 'salvador alves pereira', 'auto viacao do minho', 'av minho', 'av melgaco', 'transcunha', 'minho bus', 'barquense'],
  mobiazores: ['mobiazores', 'viacao terceirense', 'evt'],
  sao_jorge: ['rumo a natureza'],
  flores_utc: ['utc flores'],
  gouveia_estrelinha: ['estrelinha'],
  leziria: ['rodoleziria', 'scalabus', 'rodoviaria do tejo'],
  stub_braganca: ['stub', 'transportes urbanos de braganca'],
  smat_portalegre: ['smat', 'transportes de portalegre'],
  sines_urbano: ['transporte urbano de sines'],
  elvas_urbano: ['autocarro urbano de elvas'],
  muv_viseu: ['muv viseu', 'mobilidade urbana de viseu', 'berrelhas'],
  tumg: ['tumg', 'transportes urbanos da marinha grande'],
  tus_sjm: ['transportes urbanos de sao joao da madeira'],
  tupr_regua: ['tupr', 'transportes urbanos do peso da regua'],
  vaievem_seia: ['vaievem'],
  anadiasim: ['anadiasim', 'anadia sim'],
  vieiramob: ['vieiramob', 'giromundo'],
  nonio_alcacer: ['nonio'],
  trancoso_sim: ['trancoso sim'],
  transfer_golega: ['transfer da golega'],
  pdl_minibus: ['minibus de ponta delgada'],
  atf_fundao: ['auto transportes do fundao', 'atf'],
  sintra_434: ['sintra 434', 'scotturb'],
  flexibus_almada: ['flexibus'],
  nisa_social: ['nisa transporte social'],
  moura_urbano: ['transporte urbano de moura'],
  montemor_urbano: ['transporte urbano de montemor-o-novo'],
  barcos_algarve: ['barcos do algarve', 'barcos de olhao', 'silnido', 'animaris', 'transportes rio guadiana'],
  barco_figueira: ['barco da figueira da foz'],
  tua_casa_arruda: ['tua-c.a.s.a.', 'arruda dos vinhos'],
  moimenta_sim: ['moimenta sim', 'mobilidade a beirinha'],
  armamar_sim: ['armamarsim'],
  tarouca_municipal: ['transportes de tarouca'],
  melgaco_municipal: ['carreiras de melgaco', 'mobilytour'],
  atlanticoline: ['atlanticoline'],
  trevo_evora: ['trevo', 'trevo evora', 'rodoviaria do alentejo'],
  urbanas_beja: ['urbanas de beja', 'rodoviaria do alentejo'],
  guarda: ['transportes urbanos da guarda'],
  covilha: ['covilha mobilidade', 'movicovilha'],
  azoresbus: ['azoresbus', 'vale do ave acores', 'vale do ave açores'],
  farias_faial: ['farias lda', 'farias, lda', 'autocarros farias', 'farias (faial)'],
  tsm_santa_maria: ['transportes de santa maria', 'tsm santa maria'],
  utc_pico: ['utc pico', 'uniao de transportes dos carvalhos'],
  mobi_vdl: ['mobiviseudaolafoes', 'mobi viseu dao lafoes', 'viseu dao lafoes'],
  lamego: ['transportes de lamego', 'vale do ave lamego'],
  mobicab: ['mobicab', 'rodonorte castelo branco'],
  urbanos_vila_real: ['urbanos de vila real', 'tuvr'],
};

/** Nomes de um operador: os da lista acima ou, para um operador que ainda não está nela, o nome com que está na base
 *  (com e sem o que vem entre parênteses) */
const nomesDaBase = new Map<string, string[]>();
export function nomesDoOperador(feed: string): string[] {
  const fixos = OPERADORES[feed];
  if (fixos) return fixos;
  let l = nomesDaBase.get(feed);
  if (!l) {
    l = [];
    try {
      const n = String((getDatabase().prepare('SELECT operator_name AS n FROM feeds WHERE id = ?').get(feed) as any)?.n || '');
      if (n) {
        const base = norm(n);
        l = [...new Set([base, norm(n.replace(/\(.*?\)/g, ' ')), ...n.split(/\s+[-–—]\s+/).map(norm)].filter((x) => x.length >= 3))];
      }
    } catch { /* sem base */ }
    // só fica guardado quando a base respondeu (no arranque ainda pode não estar pronta)
    if (l.length) nomesDaBase.set(feed, l);
  }
  return l;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** O que o planeador precisa de cada aviso de greve */
export interface AvisoGreve {
  operador: string;
  titulo: string;
  url: string;
  inicioMs: number;
  /** NaN = sem fim indicado */
  fimMs: number;
  /** Outros dias (AAAA-MM-DD, Lisboa) com perturbações previstas, segundo o operador */
  dias: string[];
  /** Vem de uma notícia (ver grevesNoticias.ts) */
  noticia?: boolean;
  /** Véspera: a partir desta hora o serviço já acaba mais cedo (perturbação prevista, não greve) */
  vesperaMs?: number;
  /** Véspera: a partir desta hora já não há serviço (o operador diz «o serviço termina por volta das 23h») */
  vesperaFimMs?: number;
  /** O que continua a funcionar (linhas pela cor e troços entre duas estações) e a que horas (minutos desde a meia-noite) */
  servico?: { linhas: string[]; trocos: Array<[string, string]>; frequencia?: string; horas?: [number, number]; janelas?: Array<[number, number]>; diasMinimos?: string[]; porDia?: Record<string, { horas?: [number, number]; frequencia?: string; trocos?: Array<[string, string]> }> };
  /** Períodos em que o operador diz que está encerrado [início, fim] em ms (Metro de Lisboa, 31/12/2026: 6h30 às 19h) */
  encerrados?: Array<[number, number]>;
  /** Entre estas horas (ms) só abrem estas estações (chaveEstacao): Metro de Lisboa, 31/12/2026, das 19h às 2h */
  abertas?: { deMs: number; ateMs: number; estacoes: Set<string> };
  /** Períodos de greve total [início, fim] em ms, quando o aviso os separa: fora deles é parcial (pode haver falhas, mas há serviço) */
  totais?: Array<[number, number]>;
  /** CP: dias de perturbação por serviço (longo, regional, urb-lisboa, urb-porto, urb-coimbra), quando o aviso os separa */
  diasPorServico?: Record<string, string[]>;
  /** CP: dias em que a greve vale para todos os serviços (ex.: o dia de maior impacto, só com serviços mínimos) */
  diasTodos?: string[];
  /** CP: comboios dos serviços mínimos por dia (AAAA-MM-DD → números); os outros podem não se realizar */
  comboiosMinimos?: Record<string, string[]>;
  /** Plenário de trabalhadores: entre inicioMs e fimMs preveem-se constrangimentos (não é greve) */
  plenario?: boolean;
  /** Aviso do dia a dia de algumas linhas (supressão, interrupção, desvio): só essas linhas, entre inicioMs e fimMs */
  linhasAfetadas?: string[];
  efeito?: 'suprimido' | 'desvio';
  /** Só vale nestes períodos (ms), dentro de inicioMs–fimMs */
  janelas?: Array<[number, number]>;
}

/** Código de linha para comparar avisos e partidas: maiúsculas, sem zeros à esquerda («072» = «72», «6f» = «6F») */
export const codigoLinha = (l: unknown): string => String(l ?? '').trim().toUpperCase().replace(/^0+(?=\d)/, '');
const TIPOS_SUPRIMIDO = new Set(['cancelamento', 'interrupção', 'linha suspensa']);
const TIPOS_DESVIO = new Set(['alteração de percurso', 'desvio', 'obras']);

/** Troço de um trajeto, para saber se fica na parte que funciona durante a greve */
export interface TrocoParaGreve {
  /** código da linha (Metro do Porto: "D") ou nome ("Amarela") */
  linha?: string;
  /** O troço em relação ao troço anunciado [a, b] (nomes sem acentos): `dentro` = as duas estações do troço ficam entre a e b
   *  (em qualquer linha que lá passe); `passa` = a viagem deste troço passa por a e por b (o troço anunciado é desta linha) */
  dentroDe?: (a: string, b: string) => { dentro: boolean; passa: boolean };
  /** Nomes das estações onde se entra e onde se sai (numa partida, só a de entrada) */
  estacoes?: string[];
  /** Viagem (trip_id): na CP dá o número do comboio, para os serviços mínimos */
  viagem?: string;
}

/** Cor de cada linha pelo código (Metro do Porto: letras; Metro de Lisboa: Az, Am, Vd, Vm) */
const COR_METRO_PORTO: Record<string, string> = { A: 'azul', B: 'vermelha', C: 'verde', D: 'amarela', E: 'violeta', F: 'laranja', G: 'rosa', H: 'rubi' };
const COR_METRO_LISBOA: Record<string, string> = { AZ: 'azul', AM: 'amarela', VD: 'verde', VM: 'vermelha' };

function funcionaNaGreve(feed: string, g: AvisoGreve, troco: TrocoParaGreve | undefined, dia: string | null): boolean {
  const s = g.servico;
  if (!s || !troco) return false;
  if (s.diasMinimos?.length && (!dia || !s.diasMinimos.includes(dia))) return false;
  const linha = norm(String(troco.linha || ''));
  const codigo = String(troco.linha || '').toUpperCase();
  const cor = feed === 'metro_porto' ? COR_METRO_PORTO[codigo] : feed === 'metro_lisboa' ? (COR_METRO_LISBOA[codigo] || linha) : linha;
  // um troço anunciado nessa viagem manda (a linha pode funcionar só em parte); sem troço nela, a linha inteira
  const onde = s.trocos.map(([a, b]) => (troco.dentroDe ? troco.dentroDe(a, b) : { dentro: false, passa: false }));
  if (onde.some((o) => o.dentro)) return true;
  // linha anunciada inteira, a não ser que haja um troço anunciado nela (aí só esse troço funciona)
  return !!cor && s.linhas.includes(cor) && !onde.some((o) => o.passa);
}

const MESES: Record<string, number> = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
/** «17, 19, 31 de dezembro e 1 de janeiro» / «de 19 a 23 de dezembro» → datas AAAA-MM-DD (o ano vem do início da greve) */
export function diasDoTexto(texto: string, inicioMs: number): string[] {
  const t = norm(texto);
  const inicio = DateTime.fromMillis(inicioMs, { zone: 'Europe/Lisbon' });
  const out: string[] = [];
  const data = (d: number, m: number) => {
    let ano = inicio.year;
    if (m < inicio.month - 6) ano++; // dezembro → janeiro do ano seguinte
    const x = DateTime.fromObject({ year: ano, month: m, day: d }, { zone: 'Europe/Lisbon' });
    if (x.isValid) out.push(x.toISODate()!);
  };
  // grupos «<números> de <mês>», cada um com os seus números (e intervalos «de 19 a 23»)
  const re = /((?:\d{1,2}|\s|,|\be\b|\bde\b|\ba\b)+?)\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const mes = MESES[m[2]];
    const parte = m[1];
    const intervalo = /(\d{1,2})\s+a\s+(\d{1,2})/.exec(parte);
    if (intervalo) {
      for (let d = Number(intervalo[1]); d <= Number(intervalo[2]); d++) data(d, mes);
      continue;
    }
    for (const n of parte.match(/\d{1,2}/g) || []) data(Number(n), mes);
  }
  return [...new Set(out)].sort();
}

/** Serviço da CP de uma viagem, pelo nome curto da linha (AP, IC, IR, R ou «Linha de …» dos urbanos) */
export function servicoCp(linha?: string): string | undefined {
  const l = norm(String(linha || ''));
  if (!l) return undefined;
  if (/^(ap|ic|alfa|intercidades)\b/.test(l)) return 'longo';
  if (/^(ir|r|regional|interregional)\b/.test(l)) return 'regional';
  if (/sintra|azambuja|cascais|sado/.test(l)) return 'urb-lisboa';
  if (/aveiro|marco de canaveses|braga|guimaraes/.test(l)) return 'urb-porto';
  if (/figueira|coimbra/.test(l)) return 'urb-coimbra';
  return undefined;
}

/** Aviso da CP que separa os dias por serviço («- Alfa Pendular e Intercidades: 17, 19 … - Urbanos de Lisboa: de 19 a 23 …») */
export function diasDaCp(descricao: string, inicioMs: number): { diasPorServico: Record<string, string[]>; diasTodos: string[] } | null {
  const t = String(descricao || '');
  const por: Record<string, string[]> = {};
  // «Alfa Pendular e Intercidades: 19 e 31 de dezembro e 1 de janeiro; Regional e InterRegional: 19 e 31 de dezembro; …», com
  // travessões ou só com ponto e vírgula (o aviso de 21/12/2026 mudou para «;» e todos os comboios ficavam com greve todos os dias)
  const juntar = (nome: string, dias: string[]) => {
    const por1 = (k: string) => { por[k] = [...new Set([...(por[k] || []), ...dias])].sort(); };
    if (!dias.length) return;
    if (/alfa|intercidades/.test(nome)) por1('longo');
    if (/regional/.test(nome)) por1('regional');
    if (/urbanos de lisboa/.test(nome)) por1('urb-lisboa');
    if (/urbanos do porto/.test(nome)) por1('urb-porto');
    if (/urbanos de coimbra/.test(nome)) por1('urb-coimbra');
  };
  for (const m of t.matchAll(/((?:alfa pendular|intercidades|regiona(?:l|is)|interregional|(?:comboios )?urbanos d[eo] (?:lisboa|porto|coimbra))[^:;.]{0,50}):\s*([^;.:]+?)(?=\s[-–]\s|\n|[;.]|$)/gi)) {
    juntar(norm(m[1]), diasDoTexto(m[2], inicioMs));
  }
  // «Entre 19 e 23 de dezembro, preveem-se fortes perturbações na circulação dos Comboios Urbanos de Lisboa»
  for (const m of t.matchAll(/\b(?:entre|de)\s+(\d{1,2})\s+(?:e|a)\s+(\d{1,2})\s+de\s+([a-zç]+),?\s+([^.:]{0,160}?urbanos d[eo] (?:lisboa|porto|coimbra))/gi)) {
    juntar(norm(m[4]), diasDoTexto(`${m[1]} a ${m[2]} de ${m[3]}`, inicioMs));
  }
  if (!Object.keys(por).length) return null;
  // «Para 18 de dezembro, dia de maior impacto, apenas foram decretados serviços mínimos…»: todos os serviços nesse dia
  const todos: string[] = [];
  const mm = /para\s+(\d{1,2}\s+de\s+[a-zç]+)[^.]{0,80}?(maior impacto|servi[cç]os m[ií]nimos)/i.exec(t);
  if (mm) todos.push(...diasDoTexto(mm[1], inicioMs));
  return { diasPorServico: por, diasTodos: todos };
}

/** O título diz que a greve é de outro operador («Greve Metro Transportes do Sul», num aviso da Carris Metropolitana) */
function greveDeOutro(operador: string, titulo: string): boolean {
  const meu = operadorDoAviso({ operador }, false)?.chave, dito = operadorDoAviso({ título: titulo }, true)?.chave;
  return Boolean(meu && dito && meu !== dito);
}

/**
 * Fim de uma greve para quem viaja: «até 1 de janeiro» (23h59) inclui a noite desse dia de serviço, até às 3h. Às 0h20 os metros dessa
 * noite continuam sem andar, mesmo que o aviso já esteja «Terminado».
 */
export function fimDaGreveMs(fimMs: number): number {
  const l = DateTime.fromMillis(fimMs, { zone: 'Europe/Lisbon' });
  return l.isValid && l.hour === 23 && l.minute === 59 ? l.plus({ hours: 3 }).toMillis() : fimMs;
}
const naUltimaNoite = (a: any, agoraMs: number) => a?.tipo === 'greve' && a.status === 'Terminado' && !a.encerrada_por && !a.sem_confirmacao
  && agoraMs < fimDaGreveMs(Date.parse(String(a.end_datetime || '')));

/** Avisos oficiais de greve ainda a valer (ativos ou futuros) */
export function grevesDosAvisos(alertas: any[], agoraMs = Date.now()): AvisoGreve[] {
  const out: AvisoGreve[] = [];
  for (const a of alertas || []) {
    if (!a || (a.tipo !== 'greve' && !a.plenario) || (a.status !== 'Ativo' && a.status !== 'Futuro' && !naUltimaNoite(a, agoraMs))) continue;
    const inicioMs = Date.parse(String(a.start_datetime || ''));
    const fimMs = a.end_datetime ? Date.parse(String(a.end_datetime)) : NaN;
    if (!Number.isFinite(inicioMs)) continue;
    const dias = Array.isArray(a.dias_perturbacao) ? a.dias_perturbacao.map(String) : [];
    const ultimoDia = dias.length ? DateTime.fromISO(dias.slice().sort().pop()!, { zone: 'Europe/Lisbon' }).endOf('day').toMillis() : NaN;
    const acaba = Math.max(Number.isFinite(fimMs) ? fimDaGreveMs(fimMs) : inicioMs + 30 * 3600_000, Number.isFinite(ultimoDia) ? ultimoDia : 0);
    if (acaba < agoraMs) continue;
    // a Carris Metropolitana avisa da greve do Metro Sul do Tejo: os autocarros dela não estão em greve (25/12/2026)
    if (a.tipo === 'greve' && greveDeOutro(String(a.operador || ''), String(a.título || ''))) continue;
    const porServico = norm(String(a.operador || '')) === 'cp' ? diasDaCp(String(a.descrição || a.descricao || ''), inicioMs) : null;
    out.push({ operador: String(a.operador || ''), titulo: String(a.título || '').replace(/\s+/g, ' ').trim(), url: String(a.source_url || ''), inicioMs, fimMs, dias, ...(porServico ? porServico : {}), ...(/^Not[ií]cia/.test(String(a.source || '')) ? { noticia: true } : {}), ...(a.servico_na_greve ? { servico: a.servico_na_greve } : {}), ...(Array.isArray(a.sem_servico_entre) && a.sem_servico_entre.length ? { encerrados: a.sem_servico_entre.map((p: [string, string]) => [Date.parse(p[0]), Date.parse(p[1])] as [number, number]) } : {}), ...(a.so_nestas_estacoes?.estacoes?.length ? { abertas: { deMs: Date.parse(a.so_nestas_estacoes.de), ateMs: Date.parse(a.so_nestas_estacoes.ate), estacoes: new Set<string>(a.so_nestas_estacoes.estacoes.map(chaveEstacao)) } } : {}), ...(Array.isArray(a.greve_total) && a.greve_total.length ? { totais: a.greve_total.map(([x, y]: [string, string]) => [Date.parse(x), Date.parse(y)] as [number, number]).filter(([x, y]: [number, number]) => Number.isFinite(x) && Number.isFinite(y)) } : {}), ...(a.vespera_desde && Number.isFinite(Date.parse(a.vespera_desde)) ? { vesperaMs: Date.parse(a.vespera_desde) } : {}), ...(a.vespera_fim && Number.isFinite(Date.parse(a.vespera_fim)) ? { vesperaFimMs: Date.parse(a.vespera_fim) } : {}), ...(a.plenario && a.tipo !== 'greve' ? { plenario: true } : {}), ...(a.comboios_minimos && typeof a.comboios_minimos === 'object' && Object.keys(a.comboios_minimos).length ? { comboiosMinimos: a.comboios_minimos } : {}) });
  }
  // avisos do dia a dia com linhas e prazo (supressões, interrupções, desvios): marcam só as partidas dessas linhas
  for (const a of alertas || []) {
    if (!a || a.tipo === 'greve' || a.plenario || (a.status !== 'Ativo' && a.status !== 'Futuro')) continue;
    const efeito = TIPOS_SUPRIMIDO.has(a.tipo) ? 'suprimido' : TIPOS_DESVIO.has(a.tipo) ? 'desvio' : null;
    const linhas = Array.isArray(a.linhas) ? [...new Set(a.linhas.map(codigoLinha).filter(Boolean))] as string[] : [];
    if (!efeito || !linhas.length || (linhas.length > 60 && a.source !== FONTE_AVISOS_FIXOS) || /^Not[ií]cia/.test(String(a.source || ''))) continue;
    // aviso com horas em vários dias (janelasAviso.ts): valem todas as vezes, não só a que está a decorrer
    const janelas = Array.isArray(a.janelas) && a.janelas.length ? (a.janelas as Array<[string, string]>).map(([x, y]) => [Date.parse(x), Date.parse(y)] as [number, number]) : null;
    const inicioMs = janelas ? janelas[0][0] : Date.parse(String(a.start_datetime || ''));
    const fimMs = janelas ? janelas[janelas.length - 1][1] : a.end_datetime ? Date.parse(String(a.end_datetime)) : NaN;
    // sem fim não se sabe até quando: fica na lista de avisos, mas não marca horários
    if (!Number.isFinite(inicioMs) || !Number.isFinite(fimMs) || fimMs < agoraMs || (!janelas && fimMs - inicioMs > 62 * 24 * 3600_000)) continue;
    out.push({ operador: String(a.operador || ''), titulo: String(a.título || '').replace(/\s+/g, ' ').trim(), url: String(a.source_url || ''), inicioMs, fimMs, dias: [], linhasAfetadas: linhas, efeito, ...(janelas ? { janelas } : {}) });
  }
  // avisos que dizem o que funciona primeiro (o «Estado das Linhas» pode dizer só «greve» na mesma altura); os avisos de
  // linhas no fim (uma greve manda)
  return out.sort((x, y) => Number(!!x.efeito) - Number(!!y.efeito) || Number(!!y.servico) - Number(!!x.servico));
}

/** CP: true = o comboio está nos serviços mínimos desse dia; false = há lista desse dia e não está; undefined = sem lista */
function minimoDaCp(g: AvisoGreve, partidaMs: number, viagem?: string): boolean | undefined {
  const lista = g.comboiosMinimos;
  const n = numeroDoComboio(viagem);
  if (!lista || !n) return undefined;
  const l = DateTime.fromMillis(partidaMs, { zone: 'Europe/Lisbon' });
  const dias = [l.toISODate()!, ...(l.hour < 3 ? [l.minus({ days: 1 }).toISODate()!] : [])].filter((d) => Array.isArray(lista[d]) && lista[d].length);
  if (!dias.length) return undefined;
  return dias.some((d) => lista[d].includes(n));
}

const METROS = new Set(['metro_porto', 'metro_lisboa', 'mts']);
/**
 * Quando a greve começa para os metros: «greve a 31 de dezembro», sem hora, é do dia de serviço. Os últimos metros da noite de 30, que
 * passam depois da meia-noite, ainda andam (se o operador fechar mais cedo na véspera di-lo no aviso: vespera_fim).
 */
export function inicioParaMetros(inicioMs: number): number {
  const l = DateTime.fromMillis(inicioMs, { zone: 'Europe/Lisbon' });
  return l.hour === 0 && l.minute === 0 ? l.set({ hour: 3 }).toMillis() : inicioMs;
}

/** Greve que afeta um troço (operador da app e hora de partida), ou undefined */
export function greveDoTroco(feed: string, partidaMs: number, greves: AvisoGreve[], troco?: TrocoParaGreve): GreveTroco | undefined {
  const nomes = nomesDoOperador(feed);
  if (!nomes.length || !Number.isFinite(partidaMs)) return undefined;
  const dia = DateTime.fromMillis(partidaMs, { zone: 'Europe/Lisbon' }).toISODate();
  let previsto: GreveTroco | undefined;
  let deLinha: GreveTroco | undefined;
  for (const g0 of greves) {
    if (!nomes.includes(norm(g0.operador))) continue;
    const g = METROS.has(feed) && !g0.efeito && !g0.plenario ? { ...g0, inicioMs: inicioParaMetros(g0.inicioMs) } : g0;
    // aviso de algumas linhas: só a linha do troço, nas horas do aviso (uma greve, se houver, manda)
    if (g.efeito) {
      if (!deLinha && troco?.linha && g.linhasAfetadas?.includes(codigoLinha(troco.linha)) && partidaMs >= g.inicioMs && partidaMs < g.fimMs && (!g.janelas || g.janelas.some(([x, y]) => partidaMs >= x && partidaMs < y))) {
        deLinha = { titulo: g.titulo, url: g.url, operador: g.operador, aviso: g.efeito };
      }
      continue;
    }
    // plenário: só nas horas anunciadas, como perturbação prevista (pode não se realizar)
    if (g.plenario) {
      if (partidaMs >= g.inicioMs && partidaMs < g.fimMs) previsto = previsto || { titulo: g.titulo, url: g.url, operador: g.operador, previsto: true, plenario: true };
      continue;
    }
    // sem fim indicado: vale até ao fim do dia em que começa (como na página das greves)
    let fim = Number.isFinite(g.fimMs) ? g.fimMs : DateTime.fromMillis(g.inicioMs, { zone: 'Europe/Lisbon' }).endOf('day').toMillis();
    // greve até ao fim do dia: as viagens depois da meia-noite (até às 3h) ainda são do serviço desse dia
    fim = fimDaGreveMs(fim);
    // CP com dias por serviço: cada comboio só tem greve nos dias do seu serviço (ou nos dias de todos)
    if (g.diasPorServico && partidaMs >= g.inicioMs && partidaMs <= fim) {
      const l = DateTime.fromMillis(partidaMs, { zone: 'Europe/Lisbon' });
      const diaServico = (l.hour < 3 ? l.minus({ days: 1 }) : l).toISODate()!;
      if (!(g.diasTodos || []).includes(diaServico)) {
        const cat = servicoCp(troco?.linha);
        // serviço que o aviso não separa: vale o período inteiro da greve
        const listados = cat ? (g.diasPorServico[cat] || [diaServico]) : Object.values(g.diasPorServico).flat();
        // fora dos dias do serviço deste comboio, a greve não o afeta; nos dias dele, segue como greve (pode não se realizar)
        if (!listados.includes(diaServico)) continue;
      }
    }
    // o operador fechou mais cedo na véspera: as viagens depois da meia-noite (até às 4h) ainda eram desse serviço
    if (g.vesperaFimMs !== undefined && partidaMs >= g.vesperaFimMs && partidaMs < Math.max(g.inicioMs, DateTime.fromMillis(g.vesperaFimMs, { zone: 'Europe/Lisbon' }).plus({ days: 1 }).set({ hour: 4, minute: 0 }).toMillis())) {
      return { titulo: g.titulo, url: g.url, operador: g.operador, ...(g.noticia ? { noticia: true } : {}), previsto: true, semServico: true };
    }
    if (partidaMs >= g.inicioMs && partidaMs <= fim) {
      const base: GreveTroco = { titulo: g.titulo, url: g.url, operador: g.operador, ...(g.noticia ? { noticia: true } : {}) };
      // CP: os comboios dos serviços mínimos realizam-se (dia da partida, ou o anterior para os que saem depois da meia-noite)
      const minimo = minimoDaCp(g, partidaMs, troco?.viagem);
      if (minimo === true) return { ...base, reduzido: true, garantido: true };
      if (minimo === false) return base;
      // o operador disse quando está fechado; no resto do dia circula com menos comboios e nem em todas as estações
      if (g.encerrados?.length) {
        if (g.encerrados.some(([a, b]) => partidaMs >= a && partidaMs < b)) return { ...base, semServico: true, total: true };
        // com a lista das estações abertas já não é «pode ser»: nas outras o metro passa sem parar
        const ab = g.abertas;
        if (ab && partidaMs >= ab.deMs && partidaMs < ab.ateMs && troco?.estacoes?.length) {
          return troco.estacoes.every((n) => ab.estacoes.has(chaveEstacao(n))) ? { ...base, reduzido: true } : { ...base, semServico: true };
        }
        return base;
      }
      const servico = servicoDoDia(g.servico, diaDeServico(partidaMs));
      // greve parcial (fora dos períodos de greve total): pode falhar, mas não se diz que não há
      const parcial = !!g.totais?.length && !g.totais.some(([a, b]) => partidaMs >= a && partidaMs < b);
      const total = !parcial && (!!g.totais?.some(([a, b]) => partidaMs >= a && partidaMs < b)
        || feed === 'metro_lisboa' || feed === 'metro_porto'
        || /greve total|paralisa[cç][aã]o total|24\s*h/i.test(g.titulo));
      if (!funcionaNaGreve(feed, { ...g, servico }, troco, dia)) {
        if (g.servico && !parcial) return { ...base, semServico: true, ...(total ? { total: true } : {}) };
        if (parcial && g.noticia) return { ...base, previsto: true };
        return total ? { ...base, total: true } : base;
      }
      // fora das horas anunciadas («de 30 em 30 minutos entre as 6h00 e as 7h00 … e as 00h00») não há viagens
      const h = servico?.horas;
      const janelas = servico?.janelas;
      if (h || janelas?.length) {
        const l = DateTime.fromMillis(partidaMs, { zone: 'Europe/Lisbon' });
        const min = l.hour * 60 + l.minute;
        const dentro = (j: [number, number]) => (min >= j[0] && min < j[1]) || (min + 1440 >= j[0] && min + 1440 < j[1]);
        if (h ? !dentro(h) : !janelas!.some(dentro)) return parcial ? base : { ...base, semServico: true };
      }
      return { ...base, reduzido: true, ...(servico?.frequencia ? { frequencia: servico.frequencia } : {}) };
    }
    const doAviso = { titulo: g.titulo, url: g.url, operador: g.operador, ...(g.noticia ? { noticia: true } : {}) };
    if (g.vesperaMs !== undefined && partidaMs >= g.vesperaMs && partidaMs < g.inicioMs) previsto = previsto || { ...doAviso, previsto: true };
    if (dia && g.dias.includes(dia)) previsto = previsto || { titulo: g.titulo, url: g.url, operador: g.operador, previsto: true };
  }
  return previsto || deLinha;
}

/** Avisos de greve em memória, já lidos (síncrono: partidas e horário do dia) */
export function grevesAgora(): AvisoGreve[] {
  try {
    return grevesDosAvisos(avisosEmMemoria());
  } catch {
    return [];
  }
}

/** Avisos de greve para o planeador: os que já estão em memória (nunca espera pela rede) */
export async function grevesParaPlaneador(): Promise<AvisoGreve[]> {
  try {
    return grevesDosAvisos(avisosEmMemoria());
  } catch {
    return [];
  }
}

/** Estações fechadas a esta hora por causa da greve (o planeador nem começa nem acaba nelas), ou null se não há nenhuma */
export function estacaoFechada(greves: AvisoGreve[], quandoMs: number): ((feed: string, nome: string) => boolean) | null {
  // até 1 h antes já conta: quem sai às 18h30 chega ao metro às 19h
  const g = greves.filter((x) => x.abertas && quandoMs >= x.abertas.deMs - 3600_000 && quandoMs < x.abertas.ateMs);
  if (!g.length) return null;
  return (feed, nome) => g.some((x) => nomesDoOperador(feed).includes(norm(x.operador)) && !x.abertas!.estacoes.has(chaveEstacao(nome)));
}
