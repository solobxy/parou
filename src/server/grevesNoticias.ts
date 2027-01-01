// =====================================================================================
// PAROU.PT — Greves anunciadas nas notícias
//
// Nem todos os operadores publicam as greves num sítio que se possa ler (a Metro do Porto anunciou a greve de 27/11/2026
// só por comunicado às redações; o site continuava a mostrar "Ok" em todas as linhas). Os órgãos de comunicação social
// publicam esses comunicados em minutos. Aqui lêem-se os RSS de órgãos nacionais e, quando um título anuncia uma greve
// de um operador de transportes com o dia indicado, cria-se um aviso de greve com a notícia como fonte (dito como tal).
// Regras:
//  - só títulos com "greve"/"paralisação" (ou o fim/adiamento de uma) e o nome do operador; nunca rumores;
//  - o dia tem de vir no texto ("27 de novembro", "sexta-feira", "amanhã", "hoje"), contado a partir da data da notícia;
//  - as notícias ficam na memória até a greve acabar; uma desconvocação, adiamento ou retoma antecipada fecha o aviso;
//  - se o operador já tem aviso oficial de greve para esse dia, a notícia não acrescenta nada (fica o oficial);
//  - só entra greve confirmada: operador, CES/DGERT, pré-aviso relatado por órgão credível, ou dois órgãos credíveis.
// =====================================================================================
import { comPrazoCerto } from './prazoCerto';
import fs from 'node:fs';
import path from 'node:path';
import { DateTime } from 'luxon';
import { anoMaisPerto } from './anoDaData';
import { servicoPorExcecao, periodosEncerrados, diasComAjustes, semDiaDaDeclaracao } from './greveServico';
import type { CentralAlert } from '../types/alerts';
import {
  classificarCiclo, confirmacaoSuficiente, eEncerramentoDeGreve, eFonteCredivel, eRumorDeGreve,
  especificidadeDaJanela, horaFimAntecipado, horaFimNoUltimoDia, janelaHorariaNoDia, novaDataAdiada, tituloRelevanteParaGreve,
  type EncerramentoGreve,
} from './cicloGreves';

function janelaCandidatoPerto(c: { inicio: DateTime; fim: DateTime }, publicada: DateTime): boolean {
  const diaIni = publicada.setZone(ZONA).startOf('day');
  const diaFim = publicada.setZone(ZONA).endOf('day');
  if (c.inicio <= diaFim && c.fim >= diaIni) return true;
  return c.inicio >= publicada && c.inicio.diff(publicada, 'days').days <= 7;
}

const ZONA = 'Europe/Lisbon';
const UA = 'PAROU.PT/AlertCenter/2.0 (+https://parou.pt)';

/** Nome com que se lêem os RSS do Google Notícias (o jornal de cada notícia vem no fim do título: «… - Público») */
export const FONTE_GOOGLE_NOTICIAS = 'Google Notícias';

export const FONTES_RSS_GREVES = [
  { nome: 'SMAQ (sindicato dos maquinistas)', url: 'https://smaq.pt/feed/' },
  { nome: 'Conselho Económico e Social', url: 'https://ces.pt/feed/' },
  { nome: 'RTP Notícias', url: 'https://www.rtp.pt/noticias/rss/pais' },
  { nome: 'RTP Notícias', url: 'https://www.rtp.pt/noticias/rss/economia' },
  { nome: 'RTP Notícias', url: 'https://www.rtp.pt/noticias/rss' },
  { nome: 'Observador', url: 'https://observador.pt/feed/' },
  { nome: 'SAPO 24', url: 'https://24.sapo.pt/rss' },
  { nome: 'Público', url: 'https://feeds.feedburner.com/PublicoRSS' },
  { nome: 'Público', url: 'https://feeds.feedburner.com/PublicoLocal' },
  { nome: 'Diário de Notícias', url: 'https://www.dn.pt/feed' },
  { nome: 'Correio da Manhã', url: 'https://www.cmjornal.pt/rss' },
  { nome: 'ECO', url: 'https://eco.sapo.pt/feed/' },
  // regionais (comunicados de operadores locais saem primeiro aqui): Coimbra, Minho, Algarve, Leiria, Aveiro
  { nome: 'Notícias de Coimbra', url: 'https://www.noticiasdecoimbra.pt/feed/' },
  { nome: 'O Minho', url: 'https://ominho.pt/feed/' },
  { nome: 'Postal do Algarve', url: 'https://postal.pt/feed/' },
  { nome: 'Região de Leiria', url: 'https://www.regiaodeleiria.pt/feed/' },
  { nome: 'Diário de Aveiro', url: 'https://www.diarioaveiro.pt/feed/' },
  { nome: 'Executive Digest', url: 'https://executivedigest.sapo.pt/feed/' },
  { nome: 'Notícias ao Minuto', url: 'https://www.noticiasaominuto.com/rss/pais' },
  { nome: 'TSF', url: 'https://feeds.feedburner.com/tsf-ultimas' },
  // Google Notícias (RSS público de pesquisa): junta num só sítio os títulos de todos os jornais, incluindo os que não têm
  // RSS que se possa ler (Público, Renascença, SIC, JN, Lusa). A 16/12/2026 era a única fonte lida com a greve da Metro
  // Transportes do Sul de 22–23/12 («Nova greve na Metro Transportes do Sul: dia 22, 23 e na Passagem de Ano – Público»).
  { nome: FONTE_GOOGLE_NOTICIAS, url: 'https://news.google.com/rss/search?q=greve+(comboios+OR+comboio+OR+metro+OR+autocarros+OR+maquinistas+OR+barcos+OR+CP+OR+Carris+OR+STCP+OR+Fertagus+OR+Transtejo+OR+UNIR)+when:14d&hl=pt-PT&gl=PT&ceid=PT:pt-150' },
  { nome: FONTE_GOOGLE_NOTICIAS, url: 'https://news.google.com/rss/search?q=%22pr%C3%A9-aviso+de+greve%22+OR+%22servi%C3%A7os+m%C3%ADnimos%22+transportes+when:14d&hl=pt-PT&gl=PT&ceid=PT:pt-150' },
  { nome: FONTE_GOOGLE_NOTICIAS, url: 'https://news.google.com/rss/search?q=greve+(desconvocada+OR+cancelada+OR+suspensa+OR+adiada+OR+%22circula%C3%A7%C3%A3o+retomada%22+OR+%22terminou+mais+cedo%22)+transportes+when:14d&hl=pt-PT&gl=PT&ceid=PT:pt-150' },
];

/** Quem convoca as greves (sindicato dos maquinistas: CP, Metro do Porto, Metro Sul do Tejo) e quem decide os serviços mínimos (CES) */
export const FONTES_DE_QUEM_CONVOCA = new Set(['SMAQ (sindicato dos maquinistas)', 'Conselho Económico e Social']);

/** Uma pesquisa por operador, de hora a hora, com 30 dias para trás: as pesquisas gerais dão no máximo 100 notícias, e numa
 *  semana cheia de greves as de um operador ficavam de fora. Também repõe o que a app não leu enquanto esteve parada. */
const pesquisaGoogle = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(`greve ${q} when:30d`)}&hl=pt-PT&gl=PT&ceid=PT:pt-150`;
export const FONTES_POR_OPERADOR = ['"Metro do Porto"', '"Metro de Lisboa"', 'CP comboios', 'STCP OR UNIR', 'Carris', '"Metro Transportes do Sul" OR "Metro Sul do Tejo"', 'Fertagus OR Transtejo OR Soflusa', 'autocarros Coimbra OR Braga OR Madeira OR Açores OR Algarve']
  .map((q) => ({ nome: FONTE_GOOGLE_NOTICIAS, url: pesquisaGoogle(q) }));

export interface NoticiaBruta {
  titulo: string;
  /** texto da notícia que vem no RSS (descrição), sem HTML */
  resumo: string;
  fonte: string;
  url: string;
  /** data de publicação (ISO) */
  data: string;
}

/** Operadores reconhecidos nos títulos: nome com que o aviso fica (o mesmo que grevesPlaneador conhece) e região */
const OPERADORES: Array<{ re: RegExp; nome: string; regiao: string; municipios: string[]; soMaiusculas?: boolean }> = [
  { re: /\bmetro do porto\b|\bmetro porto\b|\bviaporto\b/, nome: 'Metro do Porto', regiao: 'Área Metropolitana do Porto', municipios: ['Porto', 'Matosinhos', 'Vila Nova de Gaia', 'Maia', 'Gondomar', 'Vila do Conde', 'Póvoa de Varzim'] },
  { re: /\bmetro(?:politano)? de lisboa\b/, nome: 'Metro de Lisboa', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Amadora', 'Odivelas'] },
  { re: /\bcarris metropolitana\b/, nome: 'Carris Metropolitana', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa'] },
  { re: /\bcarris\b(?! metropolitana)/, nome: 'Carris', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa'] },
  { re: /\bstcp\b/, nome: 'STCP', regiao: 'Área Metropolitana do Porto', municipios: ['Porto'] },
  { re: /\bfertagus\b/, nome: 'Fertagus', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Almada', 'Seixal', 'Setúbal'] },
  { re: /\btranstejo\b|\bsoflusa\b/, nome: 'Transtejo Soflusa', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Almada', 'Seixal', 'Montijo', 'Barreiro'] },
  // «Metro Sul» (Executive Digest, 14/12/2026), «metro da margem sul» (Time Out), «MTS»
  { re: /\bmetro sul do tejo\b|\bmetro transportes do sul\b|\bmetro sul\b|\bmetro (?:da|na) margem sul\b/, nome: 'Metro Sul do Tejo', regiao: 'Área Metropolitana de Lisboa', municipios: ['Almada', 'Seixal'] },
  { re: /\bMTS\b/, nome: 'Metro Sul do Tejo', regiao: 'Área Metropolitana de Lisboa', municipios: ['Almada', 'Seixal'], soMaiusculas: true },
  { re: /\bmetro mondego\b|\bmetrobus de coimbra\b/, nome: 'Metro Mondego', regiao: 'Coimbra', municipios: ['Coimbra'] },
  { re: /\bsmtuc\b/, nome: 'SMTUC', regiao: 'Coimbra', municipios: ['Coimbra'] },
  { re: /\btub\b|\btransportes urbanos de braga\b/, nome: 'TUB', regiao: 'Braga', municipios: ['Braga'] },
  { re: /\bUNIR\b/, nome: 'UNIR', regiao: 'Área Metropolitana do Porto', municipios: ['Porto'], soMaiusculas: true },
  // resto do país e ilhas (os mesmos nomes que grevesPlaneador.ts liga aos operadores da app)
  { re: /\bguimabus\b/, nome: 'Guimabus', regiao: 'Guimarães', municipios: ['Guimarães'] },
  { re: /\btuba\b.*\bbarcelos\b|\bbarcelos\b.*\btuba\b|transportes urbanos de barcelos/, nome: 'TUBA Barcelos', regiao: 'Barcelos', municipios: ['Barcelos'] },
  { re: /\bmobiave\b/, nome: 'Mobiave', regiao: 'Vila Nova de Famalicão', municipios: ['Vila Nova de Famalicão'] },
  { re: /\bvamus\b/, nome: 'Vamus Algarve', regiao: 'Algarve', municipios: ['Faro', 'Loulé', 'Albufeira', 'Portimão'] },
  { re: /transportes urbanos de faro|\bproximo\b.*\bfaro\b/, nome: 'Próximo', regiao: 'Faro', municipios: ['Faro'] },
  { re: /\bgiro\b.*\balbufeira\b|\balbufeira\b.*\bgiro\b/, nome: 'GIRO', regiao: 'Albufeira', municipios: ['Albufeira'] },
  { re: /\bsobe e desce\b/, nome: 'Sobe e Desce', regiao: 'Tavira', municipios: ['Tavira'] },
  { re: /\bhorarios do funchal\b/, nome: 'Horários do Funchal', regiao: 'Madeira', municipios: ['Funchal'] },
  { re: /\brodoeste\b/, nome: 'Rodoeste', regiao: 'Madeira', municipios: ['Funchal', 'Câmara de Lobos', 'Ribeira Brava', 'Calheta'] },
  { re: /companhia de autocarros da madeira/, nome: 'CAM', regiao: 'Madeira', municipios: ['Funchal', 'Machico', 'Santa Cruz'] },
  { re: /\batlanticoline\b/, nome: 'Atlânticoline', regiao: 'Açores', municipios: ['Ponta Delgada', 'Horta', 'Angra do Heroísmo'] },
  { re: /\bmobicascais\b/, nome: 'MobiCascais', regiao: 'Área Metropolitana de Lisboa', municipios: ['Cascais'] },
  { re: /\btcb\b|transportes colectivos do barreiro|transportes coletivos do barreiro/, nome: 'TCB Barreiro', regiao: 'Área Metropolitana de Lisboa', municipios: ['Barreiro'] },
  { re: /\btut\b.*torres vedras|barraqueiro oeste/, nome: 'TUT Torres Vedras', regiao: 'Oeste', municipios: ['Torres Vedras'] },
  { re: /\bmobilis\b/, nome: 'Mobilis', regiao: 'Leiria', municipios: ['Leiria'] },
  { re: /\baveirobus\b/, nome: 'AveiroBus', regiao: 'Aveiro', municipios: ['Aveiro'] },
  { re: /\bmuv\b.*viseu|viseu.*\bmuv\b|\bberrelhas\b/, nome: 'MUV (Viseu)', regiao: 'Viseu', municipios: ['Viseu'] },
  { re: /\btumg\b/, nome: 'TUMG (Marinha Grande)', regiao: 'Leiria', municipios: ['Marinha Grande'] },
  // greve na Infraestruturas de Portugal (sinalização, circulação): pára os comboios da CP
  { re: /\binfraestruturas de portugal\b/, nome: 'CP', regiao: 'Nacional', municipios: ['Portugal'] },
  // A CP tem avisos oficiais lidos diretamente (cp.pt/avisos): a notícia só entra se o aviso oficial ainda não existir
  { re: /\bcp\b|\bcomboios de portugal\b/, nome: 'CP', regiao: 'Nacional', municipios: ['Portugal'] },
];

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS_SEMANA: Record<string, number> = { segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6, domingo: 7 };

export const semAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Observador/Lusa, 14/12/2026: o lead da greve da passagem de ano diz «31 de janeiro» em vez de «31 de dezembro».
 * O Google Notícias usa esse lead como título. Sem correção, o parser abre uma greve falsa a 31/1/2027 e parte a janela
 * das 4h00. Só se corrige quando o mesmo texto fecha a janela a 2 de janeiro (o erro real) e a notícia é de dezembro
 * ou fala da passagem de ano.
 */
export function corrigirTypoPassagemDeAno(texto: string, publicada: DateTime): string {
  // «as 04:00 de quinta-feira, dia 31» e «as 04h00 do dia 31» são a mesma coisa: o resto do leitor só conhece a segunda forma
  const meses = `${MESES.join('|')}|março`;
  texto = texto.replace(/\b([01]?\d|2[0-4]):([0-5]\d)\b(?!:)/g, '$1h$2')
    .replace(new RegExp(`\\b(?:(?:segunda|ter[cç]a|quarta|quinta|sexta)(?:-feira)?|s[áa]bado|domingo),?\\s+(?=(?:dia\\s+)?\\d{1,2}\\s+de\\s+(?:${meses})\\b|dia\\s+\\d{1,2}\\b)`, 'gi'), '')
    // o mês só no fim («entre as 20h00 do dia 31 e as 06h00 de 1 de janeiro», «entre as 04h00 do dia 02 e as 04h00 de 09 de janeiro»)
    .replace(new RegExp(`(\\d{1,2}h(?:\\d{2})?\\s+(?:de|do)\\s+dia\\s+)(\\d{1,2}),?(\\s+(?:e\\s+as|a\\s+as|às|até\\s+às)\\s+\\d{1,2}h(?:\\d{2})?,?\\s+(?:(?:de|do)\\s+)?(?:dia\\s+)?)(\\d{1,2})(\\s+de\\s+)(${meses})\\b`, 'gi'),
      (_m, a: string, d1: string, meio: string, d2: string, de: string, mes: string) => {
        const k = MESES.indexOf(semAcentos(mes));
        return `${a}${d1} de ${Number(d1) > Number(d2) ? MESES[(k + 11) % 12] : MESES[k]}${meio}${d2}${de}${mes}`;
      });
  const base = publicada.setZone(ZONA);
  const plano = semAcentos(texto);
  const nye = base.month === 12 || /\bpassagem (?:de|do) ano\b|\breveillon\b|\bdezembro\b/.test(plano);
  if (!nye || !/\b31\s+de\s+janeiro\b/.test(plano) || !/\b2\s+de\s+janeiro\b/.test(plano)) return texto;
  return texto.replace(/31(\s+de\s+)janeiro/gi, '31$1dezembro');
}

const RE_GREVE = /\bgreves?\b|\bparalisac/;
/** Greve desconvocada, suspensa, adiada ou acabada: não cria aviso (e retira o que houver para esse operador e dia) */
const RE_ANULADA = { test: (t: string) => eEncerramentoDeGreve(t) };
/** Notícias que falam de greves noutros setores ou de balanços (não anunciam uma greve de transportes) */
const RE_NAO_E = /\b(medicos|enfermeiros|professores|escolas|hospitais|tribunais|oficiais de justica|guardas prisionais|bombeiros|jornalistas|futebol|ryanair|easyjet)\b/;

/** Data mais provável para um dia da semana citado: o próximo a partir do dia da notícia (o próprio dia só com "hoje"/"esta") */
function proximoDiaSemana(base: DateTime, dia: number, incluiHoje: boolean): DateTime {
  let d = base.startOf('day');
  for (let i = 0; i < 8; i++) {
    if (d.weekday === dia && (i > 0 || incluiHoje)) return d;
    d = d.plus({ days: 1 });
  }
  return d;
}

/** O último dia da semana pedido que já passou, a contar do dia da notícia (o próprio dia incluído) */
function ultimoDiaSemana(base: DateTime, dia: number): DateTime {
  let d = base.startOf('day');
  for (let i = 0; i < 7 && d.weekday !== dia; i++) d = d.minus({ days: 1 });
  return d;
}

/** Antes do dia da semana, sinais de que ele já passou: «que começou na», «em greve desde», «na passada», «arrancou às 00h00 de» */
const RE_DIA_JA_PASSOU_ANTES = /\b(?:desde|comecou|comecaram|iniciou(?:-se)?|iniciaram(?:-se)?|iniciad[ao]s?|arrancou|arrancaram|(?:teve|tiveram) inicio|decorreu|decorreram|realizou-se|realizad[ao]s?|aconteceu|ocorreu|passad[ao]|ultim[ao])(?: ja| logo| ainda)?(?: as \d{1,2}(?:h\d{0,2}|:\d{2})(?: horas)?)?(?: de| a| o| no| na| em| ao)?(?: (?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:-feira)?,?)?\s*$/;
/** Depois do dia da semana: «segunda-feira passada», ou o balanço de um dia que já foi («a greve de terça-feira suprimiu…») */
const RE_DIA_JA_PASSOU_DEPOIS = /^(?:\s+e\s+(?:na |no |a |o )?(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:-feira)?)?\s+(?:passad[ao]|(?:foi|foram) (?:afetad|suprimid|cancelad|realizad)[ao]s?|teve|tiveram|registou|cancelou|suprimiu|afetou|paralisou|parou|deixou|provocou|causou)\b/;

/**
 * Dias da greve citados no texto. Ordem de confiança: datas com o mês ("27 de novembro", "de 23 a 27 de novembro",
 * "dias 27 e 28 de novembro"), depois o dia da semana ("sexta-feira"), "amanhã" e "hoje" contados a partir da notícia.
 */
export function diasDaGreve(texto: string, publicada: DateTime): DateTime[] {
  // «admite reflexos já nesta quarta-feira, dia 30, e no sábado, 2 de janeiro» são os efeitos nos dias à volta, não a greve (CP, 30/12/2026)
  const semReflexos = texto.replace(/(?:^|(?<=[.;!?]\s))[^.;!?]*\breflexos?\b[^.;!?]*(?:[.;!?]|$)/gi, ' ');
  if (semReflexos !== texto) { const d = diasDaGreve(semReflexos, publicada); if (d.length) return d; }
  texto = corrigirTypoPassagemDeAno(texto, publicada);
  // «6ª feira» / «4.ª feira» = sexta-feira / quarta-feira
  let t = semAcentos(texto).replace(/\b([2-6])\s*\.?\s*[ªºa]\s*-?\s*feira\b/g, (_m, n) => `${['segunda', 'terca', 'quarta', 'quinta', 'sexta'][Number(n) - 2]}-feira`);
  const base = publicada.setZone(ZONA);
  t = semDiaDaDeclaracao(t, base);
  const dias = new Map<string, DateTime>();
  const juntar = (d: DateTime) => { if (d.isValid) dias.set(d.toISODate()!, d.startOf('day')); };
  // notícia de dezembro sobre janeiro: ano seguinte; notícia de janeiro sobre dezembro: ano anterior (não o dezembro que vem)
  const comAno = (dia: number, mes: number) => anoMaisPerto(DateTime.fromObject({ year: base.year, month: mes, day: dia }, { zone: ZONA }), base);
  // fim de prazo («até 31 de dezembro»): para a frente
  const fimComAno = (dia: number, mes: number) => {
    const d = DateTime.fromObject({ year: base.year, month: mes, day: dia }, { zone: ZONA });
    return d.isValid && d < base.minus({ months: 6 }) ? d.plus({ years: 1 }) : d;
  };
  const meses = MESES.join('|');
  // Dias com nome: «passagem de ano» (31/12 e 1/1), «véspera de Natal»/«consoada» (24/12), «dia de Natal» (25/12). Só os
  // que caem nas próximas semanas a contar da notícia (14/12/2026: «greve total … na sexta-feira e na passagem de ano»).
  const especiais: DateTime[] = [];
  const proximo = (mes: number, dia: number) => {
    let d = DateTime.fromObject({ year: base.year, month: mes, day: dia }, { zone: ZONA });
    if (d < base.startOf('day').minus({ days: 1 })) d = d.plus({ years: 1 });
    return d.diff(base.startOf('day'), 'days').days <= 45 ? d : null;
  };
  if (/\bpassagem (?:de|do) ano\b|\breveillon\b|\bnoite de fim de ano\b/.test(t)) {
    const d = proximo(12, 31);
    if (d) especiais.push(d, d.plus({ days: 1 }));
  }
  if (/\bvespera de natal\b|\bnoite de natal\b|\bconsoada\b/.test(t)) { const d = proximo(12, 24); if (d) especiais.push(d); }
  if (/(?<!\bate ao |\bate o |\bate )\bdia de natal\b/.test(t)) { const d = proximo(12, 25); if (d) especiais.push(d); }
  const comEspeciais = () => {
    juntarAteFim();
    // com o dia 31 escrito, «passagem de ano» é só outra maneira de o dizer: não acrescenta o dia 1 (Metro de Lisboa, greve de
    // 24 horas a 31/12/2026, que marcava também o dia 1)
    const tem31 = [...dias.values()].some((d) => d.month === 12 && d.day === 31);
    for (const d of especiais) if (!(tem31 && d.month === 1 && d.day === 1)) juntar(d);
    return [...dias.values()].sort((a, b) => a.toMillis() - b.toMillis());
  };
  // intervalo: "de 23 a 27 de novembro", "entre 23 e 27 de novembro"
  for (const m of t.matchAll(new RegExp(`\\b(?:de|entre)\\s+(\\d{1,2})\\s+(?:a|e|ate)\\s+(\\d{1,2})\\s+de\\s+(${meses})`, 'g'))) {
    const a = Number(m[1]), b = Number(m[2]), mes = MESES.indexOf(m[3]) + 1;
    if (a >= 1 && b <= 31 && b >= a && b - a <= 14) for (let n = a; n <= b; n++) juntar(comAno(n, mes));
  }
  // lista: "27 e 28 de novembro", "27, 28 e 29 de novembro", "dia 27 de novembro". «até 1 de janeiro» não é um dia de greve,
  // é o fim («CP alerta para perturbações até 1 de janeiro», «paralisação parcial até 9 de janeiro», 14/12/2026): conta só
  // para prolongar uma greve com início conhecido.
  let ateFim: DateTime | null = null;
  for (const m of t.matchAll(new RegExp(`((?:\\b\\d{1,2}\\s*(?:,|e)\\s*)*\\b\\d{1,2})\\s+de\\s+(${meses})`, 'g'))) {
    const mes = MESES.indexOf(m[2]) + 1;
    const ate = /\b(?:ate|termina\w*|prolonga\w* ate)(?: a| ao| o)?(?: dia)?\s*$/.test(t.slice(0, m.index ?? 0)) && !/(?:,|\be\b)/.test(m[1]);
    for (const n of m[1].split(/\s*(?:,|e)\s*/).map(Number)) {
      if (!(n >= 1 && n <= 31)) continue;
      const d = ate ? fimComAno(n, mes) : comAno(n, mes);
      if (ate) { if (d.isValid && (!ateFim || d > ateFim)) ateFim = d.startOf('day'); } else juntar(d);
    }
  }
  // intervalo com o mês nas duas pontas, às vezes com horas: «de 31 de dezembro a 2 de janeiro», «entre as 4h00 de dia 31
  // de dezembro e as 4h00 de 2 de janeiro», «das 04h00 de 22 de dezembro às 04h00 de 24 de dezembro». Uma greve que acaba
  // de madrugada (até às 6h) já não conta esse último dia.
  const H = `(?:(?:as|a|pelas)\\s+(\\d{1,2})h(?:\\d{2})?\\s+(?:de\\s+|do\\s+)?)?`;
  const excluir = new Set<string>();
  const iniciosDeIntervalo = new Set<string>();
  for (const m of t.matchAll(new RegExp(`\\b(?:de|entre|desde|das)\\s+${H}(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${meses})(?:\\s+de\\s+\\d{4})?\\s*,?\\s*(?:a|e|ate)\\s+${H}(?:o\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${meses})`, 'g'))) {
    const ini = comAno(Number(m[2]), MESES.indexOf(m[3]) + 1);
    let fim = comAno(Number(m[5]), MESES.indexOf(m[6]) + 1);
    if (!ini.isValid || !fim.isValid) continue;
    if (fim < ini) fim = fim.plus({ years: 1 });
    const n = Math.round(fim.diff(ini, 'days').days);
    if (n < 0 || n > 21) continue;
    for (let i = 0; i <= n; i++) juntar(ini.plus({ days: i }));
    if (ini.isValid) iniciosDeIntervalo.add(ini.toISODate()!);
    if (m[4] !== undefined && Number(m[4]) <= 6 && n > 0) excluir.add(fim.toISODate()!);
  }
  // fim de madrugada com o princípio dito de outra maneira: «entre as 04h00 de quinta-feira e as 04h00 de 02 de janeiro»
  for (const m of t.matchAll(new RegExp(`\\bentre as\\s+\\d{1,2}h(?:\\d{2})?\\s+(?:de|do)\\s+[^.;]{1,40}?\\s+e\\s+as\\s+0?[0-6]h(?:\\d{2})?\\s+(?:de\\s+|do\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${meses})`, 'g'))) {
    excluir.add(comAno(Number(m[1]), MESES.indexOf(m[2]) + 1).toISODate() || '');
  }
  // o dia em que a greve total acaba às 4h é o mesmo em que a parcial começa: não se apaga
  for (const d of excluir) if (!iniciosDeIntervalo.has(d)) dias.delete(d);
  // «… na passagem de ano e paralisação parcial até 9 de janeiro»: do primeiro dia conhecido até esse fim (no máximo 3 semanas)
  const juntarAteFim = () => {
    if (!ateFim) return;
    const conhecidos = [...dias.values(), ...especiais].sort((a, b) => a.toMillis() - b.toMillis());
    if (!conhecidos.length) return;
    const n = Math.round(ateFim.diff(conhecidos[0], 'days').days);
    if (n <= 0 || n > 21) return;
    for (let i = 0; i <= n; i++) juntar(conhecidos[0].plus({ days: i }));
  };
  // dias sem o mês: «Nova greve na Metro Transportes do Sul: dia 22, 23 e na Passagem de Ano» (Público, 14/12/2026). O mês é
  // o da notícia, ou o seguinte se o dia já passou; só dias nas próximas semanas.
  // Um dia que já passou só salta para o mês seguinte se a notícia não disser mais nenhuma data: «a paralisação na CP, que entre os
  // dias 17 e 23 deste mês afetou a circulação, volta na passagem do ano» (30/12/2026) dava greves falsas a 17 e a 23 de janeiro.
  const temOutraData = dias.size > 0 || especiais.length > 0;
  for (const m of t.matchAll(new RegExp(`\\b(entre os )?dias?\\s+((?:\\d{1,2}\\s*(?:,|e)\\s*)*\\d{1,2})\\b(?!\\s*(?:,|e)\\s*\\d)(?!\\s*(?:h\\b|h\\d|%|:\\d|de\\s+(?:${meses})\\b|anos?\\b|meses\\b|semanas\\b))`, 'g'))) {
    // «os maquinistas da CP iniciaram no dia 17» (Público, 22/12/2026) dava uma greve falsa a 17 de janeiro: é o início de uma
    // greve que já corre. Só conta se for o próprio dia da notícia.
    const depois = t.slice((m.index ?? 0) + m[0].length);
    if (/^\s+d[eo] mes (?:passado|anterior)\b|^\s+do ultimo mes\b/.test(depois)) continue;
    const doProximo = /^\s+do (?:proximo mes|mes que vem|mes seguinte)\b/.test(depois);
    const desteMes = /^\s+(?:deste|neste|do corrente|do presente) mes\b/.exec(depois);
    const jaPassou = RE_DIA_JA_PASSOU_ANTES.test(t.slice(0, m.index ?? 0)) || RE_DIA_JA_PASSOU_DEPOIS.test(depois.slice(desteMes?.[0].length ?? 0));
    let numeros = m[2].split(/\s*(?:,|e)\s*/).map(Number);
    if (m[1] && numeros.length === 2 && numeros[1] > numeros[0] && numeros[1] - numeros[0] <= 14) numeros = Array.from({ length: numeros[1] - numeros[0] + 1 }, (_x, i) => numeros[0] + i);
    for (const n of numeros) {
      if (!(n >= 1 && n <= 31) || (jaPassou && n !== base.day)) continue;
      const seguinte = base.startOf('month').plus({ months: 1 }).set({ day: n });
      let d = doProximo ? seguinte : DateTime.fromObject({ year: base.year, month: base.month, day: n }, { zone: ZONA });
      if (!d.isValid || d < base.startOf('day').minus({ days: 1 })) {
        if (desteMes || temOutraData) continue;
        d = seguinte;
      }
      if (d.isValid && d.diff(base.startOf('day'), 'days').days <= 40) juntar(d);
    }
  }
  if (dias.size) return comEspeciais();
  // dia da semana: só o primeiro que anuncia a greve (os outros costumam ser "impactos já na quinta-feira", tratados à parte)
  // «desta quinta-feira» / «deste sábado» também são o próprio dia (sem «desta», a RTP de 26/11 virava uma greve falsa a 3/12)
  for (const ds of t.matchAll(/\b(?:(esta|nesta|desta|na|proxima|este|neste|deste|no|proximo)\s+)?(segunda|terca|quarta|quinta|sexta)(?:-feira)?\b|\b(?:(este|neste|deste|no|proximo)\s+)?(sabado|domingo)\b/g)) {
    const nome = ds[2] || ds[4];
    const pref = ds[1] || ds[3] || '';
    const pos = ds.index ?? 0;
    const antes = t.slice(0, pos), depois = t.slice(pos + ds[0].length);
    const esteDia = /^(esta|nesta|desta|este|neste|deste)$/.test(pref);
    // «desta quinta-feira» numa notícia publicada já na sexta (logo a seguir à meia-noite, por exemplo) é a véspera
    const foiOntem = esteDia && base.minus({ days: 1 }).weekday === DIAS_SEMANA[nome];
    // dia que já passou («que começou na segunda-feira», «em greve desde segunda-feira», «a greve de terça-feira suprimiu…»):
    // não anuncia uma greve na semana seguinte. Só conta se for o próprio dia da notícia («começou esta segunda-feira»).
    if (foiOntem || RE_DIA_JA_PASSOU_ANTES.test(antes) || RE_DIA_JA_PASSOU_DEPOIS.test(depois)) {
      const foi = ultimoDiaSemana(base, DIAS_SEMANA[nome]);
      if (foi.hasSame(base, 'day')) { juntar(foi); return comEspeciais(); }
      continue;
    }
    // «até sexta-feira» ou «termina na sexta-feira» escrito numa sexta-feira é o próprio dia, não a sexta seguinte
    const ateEsseDia = /\b(?:ate(?: a| ao| o)?|termina|terminam|acaba|acabam)\s*$/.test(antes);
    const primeiro = proximoDiaSemana(base, DIAS_SEMANA[nome], ateEsseDia || esteDia || /\bhoje\b/.test(t));
    juntar(primeiro);
    // «sexta-feira e sábado»: o dia a seguir também
    const outro = /^\s*(?:-feira)?\s*e\s+(?:no\s+|na\s+|o\s+|a\s+)?(segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/.exec(depois.replace(/^-feira/, ''));
    if (outro) {
      const d2 = proximoDiaSemana(primeiro, DIAS_SEMANA[outro[1]], false);
      if (d2.diff(primeiro, 'days').days <= 6) juntar(d2);
    }
    return comEspeciais();
  }
  if (/\bamanha\b/.test(t)) { juntar(base.plus({ days: 1 }).startOf('day')); return comEspeciais(); }
  if (/\bhoje\b/.test(t)) { juntar(base.startOf('day')); return comEspeciais(); }
  return comEspeciais();
}

/** O texto anuncia uma greve futura: data com o mês, «passagem de ano» e afins, ou um verbo de anúncio; ou é do sindicato que a faz */
function anunciaGreve(n: NoticiaBruta): boolean {
  const t = semAcentos(`${n.titulo}. ${n.resumo || ''}`);
  return FONTES_DE_QUEM_CONVOCA.has(n.fonte) || new RegExp(`\\b\\d{1,2}\\s+de\\s+(?:${MESES.join('|')})\\b`).test(t)
    || /\bpassagem (?:de|do) ano\b|\bvespera de natal\b|\bno dia de natal\b|\bconvoc|\bpre-?aviso|\banunci|\bmarcad|\bmarcam?\b|\bagendad|\bvao (?:fazer|parar|estar|entrar)\b|\bvai (?:fazer|parar|estar|haver)\b|\bentram? em greve\b|\bnova greve\b|\bem greve (?:na |no |esta |este |amanha|a \d)|\bamanha\b|\bgreves? .{0,70}\b(?:esta|na|no|nesta|proxim[ao]) (?:segunda|terca|quarta|quinta|sexta|sabado|domingo)/.test(t);
}

/** Greve total seguida de parcial («total de 31 de dezembro a 2 de janeiro e parcial até 9 de janeiro»): o período total. Vazio = tudo igual */
export function totaisDasNoticias(textos: string[], primeiro: DateTime, fim: DateTime, publicada: DateTime): Array<[string, string]> {
  if (!textos.some((x) => /\bparcia(?:l|is)\b/.test(semAcentos(x)))) return [];
  const dentro = (d: DateTime) => d >= primeiro.startOf('day') && d < fim.startOf('day');
  // com horas escritas («entre as 04h00 de 31 de dezembro e as 04h00 de 2 de janeiro»)
  for (const x of textos) {
    const p = periodosTotais(x, publicada, true).filter(([a, b]) => dentro(DateTime.fromISO(a, { zone: ZONA })) && dentro(DateTime.fromISO(b, { zone: ZONA })));
    if (p.length) return p;
  }
  let ate: DateTime | null = null;
  for (const x of textos) {
    const m = new RegExp(`\\btotal\\b(?:(?!parcial)[^.;]){0,80}?\\b(?:a|e|ate)(?: as \\d{1,2}h\\d{0,2} de)?(?: dia)? (\\d{1,2}) de (${MESES.join('|')})`).exec(semAcentos(corrigirTypoPassagemDeAno(x, publicada)));
    if (!m) continue;
    let d = DateTime.fromObject({ year: primeiro.year, month: MESES.indexOf(m[2]) + 1, day: Number(m[1]) }, { zone: ZONA });
    if (d < primeiro.minus({ days: 1 })) d = d.plus({ years: 1 });
    if (d.isValid && d > primeiro && dentro(d) && (!ate || d < ate)) ate = d;
  }
  return ate ? [[primeiro.toUTC().toISO()!, ate.endOf('day').toUTC().toISO()!]] : [];
}

/** O texto só diz «passagem de ano»: os dias 31/12 e 1/1 são uma suposição, que perde para uma notícia com a data */
export function soPassagemDeAno(texto: string, dias: DateTime[]): boolean {
  const t = semAcentos(texto);
  return dias.length === 2 && dias[0].month === 12 && dias[0].day === 31 && dias[1].month === 1 && dias[1].day === 1
    && /\bpassagem (?:de|do) ano\b|\breveillon\b|\bfim de ano\b/.test(t) && !/\b(?:31|1) de (?:dezembro|janeiro)\b/.test(t);
}

/** Dias seguidos agrupados em períodos («17, 18, 19…23 e 31/12–1/1» → dois períodos): cada um é um aviso */
export function periodosDosDias(dias: DateTime[]): DateTime[][] {
  const out: DateTime[][] = [];
  for (const d of [...dias].sort((a, b) => a.toMillis() - b.toMillis())) {
    const ultimo = out[out.length - 1];
    if (ultimo && d.diff(ultimo[ultimo.length - 1], 'days').days <= 1.05) ultimo.push(d);
    else out.push([d]);
  }
  return out;
}

/**
 * Véspera com serviço a acabar mais cedo ("os efeitos começam já na quinta-feira, com o serviço a terminar por volta das
 * 23h00"): devolve a hora (Lisboa) a partir da qual a véspera já conta, ou null.
 */
export function inicioNaVespera(texto: string, primeiro: DateTime, publicada?: DateTime): DateTime | null {
  const fecho = fechoDaVespera(texto, primeiro);
  if (fecho) return DateTime.max(fecho.minus({ hours: 1 }), fecho.set({ hour: 12, minute: 0 }));
  const hora = horaFimVespera(texto, primeiro, publicada);
  if (hora === null) return null;
  // uma hora antes da última partida anunciada (as últimas viagens já não chegam ao fim da linha)
  return primeiro.minus({ days: 1 }).set({ hour: Math.max(12, hora - 1), minute: 0 });
}

/**
 * O operador diz a que horas fecha na véspera: «O Metro encerra hoje, 30 de dezembro, às 23h00», «o serviço de 30 de dezembro
 * termina às 22h30» (Metro de Lisboa, 30/12/2026: juntou isto ao aviso da greve do dia 31, já publicado na véspera).
 */
export function fechoDaVespera(texto: string, primeiro: DateTime): DateTime | null {
  const t = semAcentos(texto);
  const vespera = primeiro.minus({ days: 1 });
  const dia = `0?${vespera.day} de ${MESES[vespera.month - 1]}\\b(?: de 20\\d{2})?`;
  const fecha = '\\b(?:encerra\\w*|fecha\\w*|termina\\w*|acaba\\w*|cessa\\w*|ultim[ao]s? (?:partidas?|viage(?:m|ns)|comboios?|composic(?:ao|oes)|metros?))\\b';
  const horas = '\\b(?:as|pelas|cerca das|a partir das)\\s+(\\d{1,2})(?:h|:|\\s*horas\\b)(\\d{2})?';
  const m = new RegExp(`${fecha}[^.;]{0,80}?\\b${dia}[^.;]{0,30}?${horas}`).exec(t) || new RegExp(`\\b${dia}[^.;]{0,90}?${fecha}[^.;]{0,60}?${horas}`).exec(t);
  const h = m ? Number(m[1]) : NaN;
  return h >= 12 && h <= 23 ? vespera.set({ hour: h, minute: Number(m![2] || 0), second: 0, millisecond: 0 }) : null;
}

/** Fim do serviço na véspera, com minutos: o que o operador escreveu ou, sem isso, a hora habitual destes comunicados */
export function fimNaVespera(texto: string, primeiro: DateTime, publicada?: DateTime): DateTime | null {
  const fecho = fechoDaVespera(texto, primeiro);
  if (fecho) return fecho;
  const hora = horaFimVespera(texto, primeiro, publicada);
  return hora === null ? null : primeiro.minus({ days: 1 }).set({ hour: hora, minute: 0 });
}

/** Hora (0–23) a que o serviço acaba na véspera, ou null se a véspera não é citada */
export function horaFimVespera(texto: string, primeiro: DateTime, publicada?: DateTime): number | null {
  const t = semAcentos(texto);
  const vespera = primeiro.minus({ days: 1 });
  const nomes = Object.keys(DIAS_SEMANA).filter((k) => DIAS_SEMANA[k] === vespera.weekday);
  // «já amanhã» numa notícia publicada dois dias antes da greve (aviso da Metro do Porto de 25/11 para 27/11)
  const amanhaEVespera = !!publicada && publicada.setZone(ZONA).plus({ days: 1 }).hasSame(vespera, 'day') && /\bja amanha\b/.test(t);
  // «véspera de Ano Novo» e «véspera de Natal» são nomes de dias (muitas vezes o próprio dia da greve)
  const citaVespera = amanhaEVespera || /\bvespera\b(?! d[eo] (?:ano novo|natal|passagem))/.test(t) || nomes.some((n) => new RegExp(`\\bja (?:na |no |n[ae]sta |n[ae]ste )?${n}`).test(t));
  if (!citaVespera) return null;
  const h = /(?:terminar|termina|acabar|acaba|ultimas? (?:partidas|viagens|composicoes))[^.]{0,40}?\b(\d{1,2})h(\d{2})?\b/.exec(t);
  // sem hora no texto: o mais habitual nestes comunicados (últimas partidas por volta das 23h)
  const hora = h ? Number(h[1]) : 23;
  return hora >= 12 && hora <= 23 ? hora : null;
}

/** Linhas pelo nome da cor (Metro do Porto e Metro de Lisboa) */
const CORES = ['amarela', 'azul', 'vermelha', 'verde', 'violeta', 'laranja', 'rosa', 'rubi'];

/** O que continua a funcionar durante a greve, quando a notícia ou o aviso o diz ("operando apenas na linha Amarela e entre
 *  Senhora da Hora e Estádio do Dragão", "frequências de 15 minutos entre as 07h00 e as 20h00") */
export interface ServicoNaGreve {
  /** linhas inteiras a funcionar (cor, sem acentos: "amarela") */
  linhas: string[];
  /** troços a funcionar, pelos nomes das estações das pontas (sem acentos) */
  trocos: Array<[string, string]>;
  /** "15 min (7h–20h) · 30 min (6h–7h, 20h–0h)" */
  frequencia?: string;
  /** Horas com serviço, em minutos desde a meia-noite [início, fim] (fim 1440 = meia-noite): fora delas não há viagens */
  horas?: [number, number];
  /** Serviços mínimos só em algumas horas («entre as 07h00 e as 09h00 e entre as 17h00 e as 19h00»): fora delas não há */
  janelas?: Array<[number, number]>;
  /** Dias (AAAA-MM-DD) em que valem os serviços mínimos, quando o aviso os diz */
  diasMinimos?: string[];
  /** Horas, frequências e troços de cada dia (AAAA-MM-DD), quando o aviso os separa: mandam sobre os gerais (greveServico.ts) */
  porDia?: Record<string, { horas?: [number, number]; frequencia?: string; trocos?: Array<[string, string]> }>;
}

/**
 * Períodos em que ninguém trabalha, quando o aviso os separa do resto: «A greve abrange a prestação de todo e qualquer trabalho
 * nos seguintes períodos: das 04h00 do dia 22 de dezembro às 04h00 do dia 24 de dezembro; …» (Metro Sul do Tejo, 22/12/2026 a
 * 1/1/2027). Fora deles a greve é parcial («as duas últimas horas do período de trabalho»): pode haver falhas, mas há serviço.
 */
export function periodosTotais(texto: string, publicada: DateTime, comEntre = false): Array<[string, string]> {
  const t = semAcentos(corrigirTypoPassagemDeAno(texto, publicada));
  const desde = t.search(/\btodo e qualquer trabalho\b|\bgreve total\b/);
  if (desde < 0) return [];
  const base = publicada.setZone(ZONA);
  const out: Array<[string, string]> = [];
  const m = MESES.join('|');
  const quando = (h: string, min: string | undefined, dia: string, mes: string, ano: string | undefined) => {
    let d: DateTime = DateTime.fromObject({ year: Number(ano) || base.year, month: MESES.indexOf(mes) + 1, day: Number(dia), hour: Number(h) % 24, minute: Number(min || 0) }, { zone: ZONA });
    if (!ano) d = anoMaisPerto(d, base);
    return d;
  };
  // a janela parcial («greve parcial entre as 4h00 de 2 de janeiro e as 4h00 de 9 de janeiro») não é greve total.
  // O título pode dizer «parcial até 9» antes do resumo com as horas da greve total: não se corta o texto aí.
  const alvo = t.slice(desde);
  const re = new RegExp(`\\b(?:das${comEntre ? '|entre as' : ''}) (\\d{1,2})h(\\d{2})? (?:horas )?(?:do|de) (?:dia )?(\\d{1,2}) de (${m})(?: de (\\d{4}))? (?:e )?as (\\d{1,2})h(\\d{2})? (?:horas )?(?:do|de) (?:dia )?(\\d{1,2}) de (${m})(?: de (\\d{4}))?`, 'g');
  for (const x of alvo.matchAll(re)) {
    if (/\b(?:greve|paralisacao) parcial\b|\bparcial entre\b/.test(alvo.slice(Math.max(0, (x.index ?? 0) - 40), x.index ?? 0))) continue;
    const a = quando(x[1], x[2], x[3], x[4], x[5]), b = quando(x[6], x[7], x[8], x[9], x[10]);
    if (a.isValid && b.isValid && b > a && b.diff(a, 'days').days <= 21) out.push([a.toUTC().toISO()!, b.toUTC().toISO()!]);
  }
  return out;
}

/** Última hora de fim escrita no texto («até às 04h00 de 9 de janeiro», «às 4h00 de 2 de janeiro»). */
export function horaFimEscrita(texto: string, publicada: DateTime): DateTime | null {
  const t = semAcentos(corrigirTypoPassagemDeAno(texto, publicada));
  const base = publicada.setZone(ZONA);
  let melhor: DateTime | null = null;
  const re = new RegExp(`\\b(?:ate(?:\\s+as|\\s+a)?|(?:e|a)\\s+as)\\s+(\\d{1,2})h(\\d{2})?,?\\s+(?:de\\s+|do\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')})(?:\\s+de\\s+(\\d{4}))?`, 'g');
  // «das 19h de 31 de dezembro às 2h de 1 de janeiro» (sem «até»: sozinho, «às 4h de 31 de dezembro» podia ser o princípio)
  const dia = `(?:de\\s+|do\\s+)?(?:dia\\s+)?\\d{1,2}(?:\\s+de\\s+(?:${MESES.join('|')}))?`;
  const re2 = new RegExp(`\\bdas\\s+\\d{1,2}h(?:\\d{2})?\\s+${dia},?\\s+as\\s+(\\d{1,2})h(\\d{2})?,?\\s+(?:de\\s+|do\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')})(?:\\s+de\\s+(\\d{4}))?`, 'g');
  for (const m of [...t.matchAll(re), ...t.matchAll(re2)]) {
    let d: DateTime = DateTime.fromObject({ year: m[5] ? Number(m[5]) : base.year, month: MESES.indexOf(m[4]) + 1, day: Number(m[3]), hour: Number(m[1]) % 24, minute: Number(m[2] || 0) }, { zone: ZONA });
    if (!m[5]) d = anoMaisPerto(d, base);
    if (d.isValid && (!melhor || d > melhor)) melhor = d;
  }
  return melhor;
}

/** Hora a que a greve começa, quando o texto a diz («entre as 04h00 de 31 de dezembro»). */
export function horaInicioEscrita(texto: string, publicada: DateTime): DateTime | null {
  const t = semAcentos(corrigirTypoPassagemDeAno(texto, publicada));
  const base = publicada.setZone(ZONA);
  const re = new RegExp(`\\b(?:entre as|das|a partir das)\\s+(\\d{1,2})h(\\d{2})?\\s+(?:de\\s+|do\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')})(?:\\s+de\\s+(\\d{4}))?`, 'g');
  for (const m of t.matchAll(re)) {
    // «serviços mínimos entre as 19h00 de dia 31 e as 02h00 de dia 1» é a janela com metro, não o início da greve
    const antes = t.slice(Math.max(0, (m.index ?? 0) - 140), m.index ?? 0);
    if (/\bservicos minimos\b/.test(antes)) continue;
    // «o Metro vai funcionar das 19h de 31 de dezembro às 2h» também é a janela com metro (Expresso, 29/12/2026)
    if (/\b(?:funcion|circul|oper[ao]|abert|assegurad)\w*\b(?:(?!\b(?:greve|paralisa|encerrad|fechad|suspens|sem )\w*)[^.;]){0,40}$/.test(antes)) continue;
    let d: DateTime = DateTime.fromObject({ year: m[5] ? Number(m[5]) : base.year, month: MESES.indexOf(m[4]) + 1, day: Number(m[3]), hour: Number(m[1]) % 24, minute: Number(m[2] || 0) }, { zone: ZONA });
    if (!m[5]) d = anoMaisPerto(d, base);
    if (d.isValid) return d;
  }
  return null;
}

/** Decisão arbitral de serviços mínimos: a data da publicação não é o dia da greve. */
export function eDecisaoServicosMinimos(titulo: string): boolean {
  return /\bdecisao de servicos minimos\b/.test(semAcentos(titulo));
}

/** Tira o dia da decisão («proferida Decisão a 28 de dezembro») quando o texto também diz o dia da greve. */
export function diasSemDataDaDecisao(dias: DateTime[], texto: string, publicada: DateTime): DateTime[] {
  if (!dias.length) return dias;
  const pub = publicada.setZone(ZONA).startOf('day');
  const t = semAcentos(texto);
  const soDecisao = new RegExp(`\\b(?:decisao|proferida|acordao)\\b.{0,40}\\b${pub.day}\\s+de\\s+${MESES[pub.month - 1]}\\b`);
  const greveNesseDia = new RegExp(`\\b(?:greve|paralisac\\w*)\\b(?:(?!decisao|proferida|acordao).){0,40}\\b${pub.day}\\s+de\\s+${MESES[pub.month - 1]}\\b`);
  if (!soDecisao.test(t) || greveNesseDia.test(t)) return dias;
  return dias.filter((d) => !d.hasSame(pub, 'day'));
}

const limparEstacao = (s: string) => s.replace(/\bsra\.?\s/g, 'senhora ').replace(/\bsr\.?\s/g, 'senhor ').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();

/** Frequências e horas com serviço: "de 15 minutos entre as 7h00 e as 20h00 e de 30 minutos entre as 6h00 e as 7h00, assim
 *  como entre as 20h00 e as 00h00" */
function frequenciasNaGreve(t: string): { frequencia?: string; horas?: [number, number] } {
  const partes: string[] = [];
  let ini = Infinity, fim = -Infinity;
  const blocos = [...t.matchAll(/\b(\d{1,2}) minutos\b/g)];
  blocos.forEach((m, i) => {
    const depois = t.slice((m.index ?? 0) + m[0].length, i + 1 < blocos.length ? blocos[i + 1].index : undefined).slice(0, 200);
    const intervalos: string[] = [];
    for (const h of depois.matchAll(/\bentre (?:as|a) (\d{1,2})h(\d{2})? e (?:as|a) (\d{1,2})h(\d{2})?/g)) {
      const a = Number(h[1]) * 60 + Number(h[2] || 0);
      let b = Number(h[3]) * 60 + Number(h[4] || 0);
      if (b <= a) b += 1440;
      if (a >= 1440 || b > 1440 + 360) continue;
      ini = Math.min(ini, a); fim = Math.max(fim, b);
      intervalos.push(`${Number(h[1])}h–${Number(h[3])}h`);
    }
    if (intervalos.length) partes.push(`${m[1]} min (${intervalos.join(', ')})`);
  });
  if (!partes.length) return {};
  return { frequencia: partes.join(' · '), ...(Number.isFinite(ini) && Number.isFinite(fim) ? { horas: [ini, Math.min(fim, 1440 + 360)] as [number, number] } : {}) };
}

export function servicoNaGreve(texto: string, publicada?: DateTime): ServicoNaGreve | undefined {
  // abreviaturas com ponto ("Sra. da Hora", "S. João") partiam a frase em duas
  const t = semAcentos(texto).replace(/\bsra\.\s/g, 'senhora ').replace(/\bsr\.\s/g, 'senhor ').replace(/\bs\.\s(?=[a-z])/g, 'sao ').replace(/\bsto\.\s/g, 'santo ');
  const excecao = servicoPorExcecao(t, publicada);
  if (excecao) return excecao;
  const linhas = new Set<string>();
  const trocos: Array<[string, string]> = [];
  const juntarTroco = (x: string, y: string) => {
    const a = limparEstacao(x), b = limparEstacao(y);
    // "entre as 07h00 e as 20h00" é uma hora, não um troço
    if (!a || !b || /\d/.test(a) || /\d/.test(b)) return;
    if (!trocos.some(([p, q]) => p === a && q === b)) trocos.push([a, b]);
  };
  const janelas: Array<[number, number]> = [];
  const diasMinimos = new Set<string>();
  for (const frase of t.split(/(?<=[.;!?])\s+|:\s+/)) {
    // «só funciona…», ou serviços mínimos «será assegurada a circulação na Linha 3 … entre as 07h00 e as 09h00»
    const minimos = /\bservicos minimos\b/.test(frase) && /\b(assegurad\w*|garantid\w*|realizad\w*|efetuad\w*)\b/.test(frase);
    if (!minimos && (!/\b(apenas|so|exclusivamente|unicamente)\b/.test(frase) || !/\b(opera\w*|funciona\w*|circula\w*|servico|ligac\w*|percurso|viage\w*|realiza\w*)\b/.test(frase))) continue;
    for (const m of frase.matchAll(new RegExp(`\\blinhas? (${CORES.join('|')})\\b(?:\\s*\\([a-z]\\))?`, 'g'))) linhas.add(m[1]);
    // linhas por número ou código («linhas 1, 5 e 7», «na Linha 3», «carreiras 201 e 205»)
    for (const m of frase.matchAll(/\b(?:linhas?|carreiras?)\s+((?:n\.?o?\s*)?[0-9]{1,4}[a-z]?(?:\s*(?:,|e)\s*[0-9]{1,4}[a-z]?)*)\b/g)) {
      for (const c of m[1].replace(/n\.?o?\s*/g, '').split(/\s*(?:,|e)\s*/)) if (c) linhas.add(c.trim());
    }
    if (minimos) {
      if (publicada && /\bdias? \d/.test(frase)) for (const d of diasDaGreve(frase, publicada)) diasMinimos.add(d.toISODate()!);
      for (const h of frase.matchAll(/\bentre (?:as|a) (\d{1,2})h(\d{2})? e (?:as|a) (\d{1,2})h(\d{2})?/g)) {
        const a = Number(h[1]) * 60 + Number(h[2] || 0);
        let b = Number(h[3]) * 60 + Number(h[4] || 0);
        if (b <= a) b += 1440;
        if (a < 1440) janelas.push([a, b]);
      }
    }
    for (const m of frase.matchAll(/\bentre (?:a |o |as |os )?([a-z0-9 .'-]{3,40}?) e (?:a |o |as |os )?([a-z0-9 .'-]{3,40}?)(?=[,;.)]|\s+(?:devido|com|na|no|nas|nos|e (?:na|no|entre)|durante|a partir|ate|das|entre as)\b|$)/g)) juntarTroco(m[1], m[2]);
    // "no eixo Hospital São João-Santo Ovídio, da Linha Amarela (D)" (aviso da Metro do Porto de 25/11/2026)
    for (const m of frase.matchAll(/\beixo (?:entre )?(?:o |a )?([a-z][a-z .']{2,40}?)\s*[-–—]\s*([a-z][a-z .']{2,40}?)(?=[,;.)]|\s+(?:da|na|do|e)\b|$)/g)) juntarTroco(m[1], m[2]);
  }
  if (!linhas.size && !trocos.length) return undefined;
  const f = frequenciasNaGreve(t);
  // com frequências anunciadas, as horas vêm delas; sem elas, as janelas dos serviços mínimos dizem quando há viagens
  return { linhas: [...linhas], trocos, ...f, ...(!f.horas && janelas.length ? { janelas } : {}), ...(!f.horas && janelas.length && diasMinimos.size ? { diasMinimos: [...diasMinimos].sort() } : {}) };
}

function idDe(operador: string, dia: string) {
  return `noticia-greve-${semAcentos(operador).replace(/[^a-z0-9]+/g, '-')}-${dia}`;
}

/** Dias que uma notícia de greve fica guardada (e conta) depois de publicada, se a greve ainda não acabou */
export const DIAS_NA_MEMORIA = 45;

const operadorNoTexto = (o: typeof OPERADORES[0], texto: string) => (o.soMaiusculas ? o.re.test(texto) : o.re.test(semAcentos(texto)));

/** Operadores citados num título (sem repetidos; «Metro Sul» e «MTS» são o mesmo) */
export function operadoresNoTitulo(titulo: string): Array<typeof OPERADORES[0]> {
  const vistos = new Set<string>();
  const out: Array<typeof OPERADORES[0]> = [];
  for (const o of OPERADORES) {
    if (vistos.has(o.nome) || !operadorNoTexto(o, titulo)) continue;
    vistos.add(o.nome);
    out.push(o);
  }
  return out;
}

/**
 * O operador é citado porque reforça ou é alternativa, não porque faz greve: «Câmara de Lisboa quer reforço da Carris para
 * minimizar impactos da greve do Metro e da CP», «STCP circula toda a noite … num dia de greve no Metro» (29/12/2026).
 */
function soReforca(o: typeof OPERADORES[0], titulo: string): boolean {
  const t = o.soMaiusculas ? titulo : semAcentos(titulo);
  const m = o.re.exec(t);
  if (!m) return false;
  const antes = semAcentos(t.slice(Math.max(0, m.index - 45), m.index)), depois = semAcentos(t.slice(m.index + m[0].length, m.index + m[0].length + 45));
  if (/\b(?:reforc\w*|alternativ\w*|aument\w*|mais (?:autocarros|oferta|carreiras|viagens))\b(?:(?!\bgreve)[^.;:]){0,30}$/.test(antes)) return true;
  return /^(?:(?!\bgreve)[^.;:]){0,20}?\b(?:reforc\w*|mobiliza\w*|aument\w*|circula\w* (?:toda|durante toda)|operacao especial)\b/.test(depois);
}

/**
 * Quem faz a greve de que a notícia fala. O título manda: os operadores que só aparecem no corpo são contexto (a 29/12/2026 a
 * STCP ficou «em greve» por o corpo de uma notícia do Metro do Porto falar dos autocarros). Só quando o título não diz nenhum
 * se lê o corpo, e aí só as frases que falam da greve.
 */
export function operadoresEmGreve(titulo: string, resumo = ''): Array<typeof OPERADORES[0]> {
  const doTitulo = operadoresNoTitulo(titulo);
  if (doTitulo.length) return doTitulo.filter((o) => !soReforca(o, titulo));
  const vistos = new Map<string, typeof OPERADORES[0]>();
  for (const f of resumo.split(/(?<=[.;!?])\s+/)) {
    if (!RE_GREVE.test(semAcentos(f)) && !eEncerramentoDeGreve(f)) continue;
    for (const o of operadoresNoTitulo(f)) if (!soReforca(o, f)) vistos.set(o.nome, o);
  }
  return [...vistos.values()];
}

/**
 * Dia só com o número, que já passou neste mês e por isso foi atirado para o mês seguinte: «Maquinistas da CP em greve no dia 23»
 * publicado a 26/12/2026 (uma notícia antiga que o Google voltou a mostrar) dava uma greve a 23 de janeiro.
 */
function diaAdivinhado(texto: string, dia: DateTime, publicada: DateTime): boolean {
  const base = publicada.setZone(ZONA);
  if (dia.hasSame(base, 'month') || dia.day >= base.day) return false;
  const t = semAcentos(corrigirTypoPassagemDeAno(texto, publicada)), mes = MESES[dia.month - 1];
  // a mais de uma semana, o dia tem de estar escrito com o mês, ou caber num intervalo que acabe depois dele («até 9 de janeiro»).
  // Haver um «janeiro» noutro sítio da notícia não chega: foi assim que a 30/12/2026 «os dias 17 e 23 deste mês» viraram janeiro.
  if (dia.diff(base.startOf('day'), 'days').days > 7) {
    if (/\bproximo mes\b|\bmes que vem\b/.test(t)) return false;
    if (dia.month === 1 && dia.day === 1 && /\bpassagem (?:de|do) ano\b|\bano novo\b|\breveillon\b|\bfim de ano\b/.test(t)) return false;
    return ![...t.matchAll(new RegExp(`\\b(\\d{1,2})\\b(?=[^.;]{0,25}\\bde ${mes}\\b)`, 'g'))].some((m) => Number(m[1]) >= dia.day && Number(m[1]) <= 31);
  }
  // com o mês seguinte, a passagem de ano ou um dia da semana escritos, a data não foi adivinhada
  return !new RegExp(`\\b(?:${mes}|passagem (?:de|do) ano|proximo mes|${Object.keys(DIAS_SEMANA).join('|')}|amanha)\\b`).test(t);
}

/** Peso das fontes (a primeira com o mesmo operador e dia fica como fonte do aviso) */
const PRIORIDADE = ['RTP Notícias', 'Observador', 'Público', 'Lusa', 'Jornal de Notícias', 'SIC Notícias', 'Expresso', 'ECO', 'Diário de Notícias', 'CNN Portugal', 'TSF', 'SAPO 24', 'Renascença', 'Correio da Manhã'];

/**
 * Avisos de greve tirados das notícias. Puro (sem rede), para testar.
 * `oficiais` = avisos já lidos dos operadores (se cobrem o mesmo operador e dia, a notícia não entra).
 */
export function grevesDasNoticias(noticias: NoticiaBruta[], agora: Date = new Date(), oficiais: CentralAlert[] = []): CentralAlert[] {
  const agoraL = DateTime.fromJSDate(agora).setZone(ZONA);
  const candidatos = new Map<string, { n: NoticiaBruta; operador: typeof OPERADORES[0]; dias: DateTime[]; inicio: DateTime; fim: DateTime; fontes: Set<string>; vago: boolean; textos: string[]; segura: boolean; espec: number; publicada: DateTime; dele: string }>();
  const anuladas = new Set<string>();
  const adiadasPara = new Map<string, string>();
  const encerramentosSemData: Array<{ operador: string; publicada: DateTime }> = [];
  const ordenadas = [...noticias].sort((a, b) => {
    const pa = PRIORIDADE.indexOf(a.fonte), pb = PRIORIDADE.indexOf(b.fonte);
    return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb) || String(a.data).localeCompare(String(b.data));
  });
  for (const n of ordenadas) {
    const publicada = DateTime.fromISO(n.data, { zone: 'utc' });
    // a notícia fica guardada (memoriaDasNoticias) até a greve acabar: uma greve anunciada a 14/12 para 31/12 tem de continuar
    // na app depois de a notícia sair do RSS; o que conta é a greve ainda não ter acabado (visto abaixo)
    if (!publicada.isValid || publicada < agoraL.minus({ days: DIAS_NA_MEMORIA }) || publicada > agoraL.plus({ hours: 1 })) continue;
    const titulo = semAcentos(n.titulo);
    if ((!RE_GREVE.test(titulo) && !eEncerramentoDeGreve(`${n.titulo}. ${n.resumo || ''}`)) || RE_NAO_E.test(titulo)) continue;
    // todos os operadores do título («Maquinistas convocam greves na CP, Metro do Porto e Metro Sul…»), cada um uma vez
    const operadores = operadoresEmGreve(n.titulo, n.resumo || '');
    if (!operadores.length) continue;
    // Facebook/X não criam aviso (já deram a greve da Metro do Porto a «31 de janeiro»); as horas ficam para o fim
    if (eFonteSoHoras(n.fonte)) continue;
    const texto = `${n.titulo}. ${n.resumo || ''}`;
    if (eRumorDeGreve(texto)) continue;
    const ciclo = classificarCiclo(texto);
    const anulada = ciclo === 'desconvocada' || ciclo === 'terminou_cedo' || ciclo === 'normalizada';
    const adiada = ciclo === 'adiada';
    for (const operador of operadores) {
      // o dia vem primeiro do título (é o que a notícia anuncia), depois do resumo. Com vários operadores, do resumo só contam
      // as frases que falam deste (cada um costuma ter datas suas).
      const frases = operadores.length > 1
        ? (n.resumo || '').split(/(?<=[.;!?])\s+/).filter((f) => operadorNoTexto(operador, f)).join(' ')
        : n.resumo || '';
      // horas, serviço mínimo e tipo de greve também só das frases deste: a 30/12/2026 a CP ficava com as horas e as linhas do Metro do Porto
      const textoDele = `${n.titulo}. ${frases}`;
      let dias = diasDaGreve(n.titulo, publicada);
      // só «passagem de ano» no título: o resumo costuma ter a data certa («greve de 24 horas para 31 de dezembro»)
      const vagoNoTitulo = soPassagemDeAno(n.titulo, dias);
      if (!dias.length || vagoNoTitulo) {
        dias = diasDaGreve(textoDele, publicada);
      }
      // CES «Decisão de serviços mínimos»: o RSS corta o corpo e só deixa a data da decisão (28/12/2026 ≠ greve desse dia)
      if (eDecisaoServicosMinimos(n.titulo) || eDecisaoServicosMinimos(`${n.titulo} ${n.resumo || ''}`)) {
        dias = diasSemDataDaDecisao(diasDaGreve(`${n.titulo}. ${n.resumo || ''}`, publicada), `${n.titulo}. ${n.resumo || ''}`, publicada);
      }
      const vago = vagoNoTitulo && soPassagemDeAno(`${n.titulo}. ${n.resumo || ''}`, dias);
      if (adiada) {
        const nova = novaDataAdiada(texto, publicada);
        const originais = dias.filter((d) => !nova || d.toISODate() !== nova.toISODate());
        for (const d of originais) anuladas.add(`${operador.nome}|${d.toISODate()}`);
        if (!originais.length) encerramentosSemData.push({ operador: operador.nome, publicada });
        if (nova) { dias = [nova]; adiadasPara.set(operador.nome, nova.toISODate()!); }
        else continue;
      } else if (!dias.length) {
        if (anulada) encerramentosSemData.push({ operador: operador.nome, publicada });
        continue;
      }
      dias = dias.filter((d) => !diaAdivinhado(texto, d, publicada));
      if (!dias.length) continue;
      if (anulada) { for (const d of dias) anuladas.add(`${operador.nome}|${d.toISODate()}`); continue; }
      // dias que não seguem uns aos outros são greves à parte (17–23/12 e 31/12–1/1 não é uma greve de 15 dias)
      periodosDosDias(dias).forEach((periodo, i) => {
        const primeiro = periodo[0], fim = periodo[periodo.length - 1].endOf('day');
        if (fim < agoraL) return;
        const chave = `${operador.nome}|${primeiro.toISODate()}`;
        const atual = candidatos.get(chave);
        const espec = especificidadeDaJanela(textoDele, vago);
        if (atual) {
          atual.fontes.add(n.fonte);
          atual.textos.push(textoDele);
          atual.segura ||= anunciaGreve(n);
          // uma data escrita vale mais do que «passagem de ano»
          if (vago && !atual.vago) return;
          if (!vago && atual.vago) { atual.fim = fim; atual.dias = periodo; atual.vago = false; atual.espec = espec; atual.n = n; atual.dele = textoDele; atual.publicada = publicada; return; }
          // a mais específica manda; em empate, a mais recente. Nunca a janela mais larga.
          if (espec > atual.espec || (espec === atual.espec && publicada > atual.publicada)) {
            atual.fim = fim; atual.dias = periodo; atual.espec = espec; atual.n = n; atual.dele = textoDele; atual.publicada = publicada; atual.vago = vago;
          }
          return;
        }
        const inicio = (i === 0 ? inicioNaVespera(textoDele, primeiro, publicada) : null) || primeiro;
        candidatos.set(chave, { n, operador, dias: periodo, inicio, fim, fontes: new Set([n.fonte]), vago, textos: [textoDele], segura: anunciaGreve(n), espec, publicada, dele: textoDele });
      });
    }
  }
  // períodos do mesmo operador que se tocam ou sobrepõem (uma notícia diz «quinta-feira», outra «sexta-feira»): um só aviso
  const porOperador = new Map<string, Array<typeof candidatos extends Map<any, infer V> ? V : never>>();
  for (const c of [...candidatos.values()].sort((a, b) => a.dias[0].toMillis() - b.dias[0].toMillis())) {
    const lista = porOperador.get(c.operador.nome) || [];
    const ant = lista[lista.length - 1];
    if (ant && c.dias[0].toMillis() <= ant.fim.toMillis() + 1000) {
      for (const f of c.fontes) ant.fontes.add(f);
      ant.textos.push(...c.textos); ant.segura ||= c.segura;
      // períodos que se tocam (uma notícia diz «quinta», outra «sexta»): um só aviso, com os dias todos
      if (c.fim > ant.fim) { ant.fim = c.fim; ant.dias = [...ant.dias, ...c.dias.filter((d) => d > ant.dias[ant.dias.length - 1])]; }
      if (c.espec > ant.espec) ant.espec = c.espec;
      continue;
    }
    lista.push(c);
    porOperador.set(c.operador.nome, lista);
  }
  // Horas explícitas de uma rede social (o único sítio onde o lead da Lusa com «4h00 de 9 de janeiro» ainda aparece,
  // porque o Google corta o título do jornal) apertam o fim de um aviso que os jornais já criaram.
  for (const n of ordenadas) {
    if (!eFonteSoHoras(n.fonte)) continue;
    const texto = `${n.titulo}. ${n.resumo || ''}`;
    if (!RE_GREVE.test(semAcentos(n.titulo)) || RE_NAO_E.test(semAcentos(n.titulo))) continue;
    for (const operador of operadoresNoTitulo(n.titulo)) {
      for (const c of porOperador.get(operador.nome) || []) c.textos.push(texto);
    }
  }
  const out: CentralAlert[] = [];
  for (const c of [...porOperador.values()].flat()) {
    // Só greve confirmada: operador/CES/DGERT, pré-aviso num órgão credível, ou dois órgãos credíveis.
    // Um rumor («possível greve», «ameaça») nunca chega. Um balanço de uma fonte só também não.
    if (!confirmacaoSuficiente(c.fontes, c.textos, c.segura)) continue;
    if (c.fontes.size < 2 && !c.segura && ![...c.fontes].some(eFonteCredivel)) continue;
    const novaAdiada = adiadasPara.get(c.operador.nome);
    if (novaAdiada && c.dias[0].toISODate() === novaAdiada) { /* a data nova da greve adiada fica */ }
    else if (c.dias.some((d) => anuladas.has(`${c.operador.nome}|${d.toISODate()}`))) continue;
    else {
      const semData = encerramentosSemData.filter((e) => e.operador === c.operador.nome);
      let cancelar = false;
      for (const e of semData) {
        const mesmos = [...porOperador.values()].flat().filter((x) => x.operador.nome === c.operador.nome);
        const candidatos = mesmos.filter((x) => x.publicada <= e.publicada && janelaCandidatoPerto(x, e.publicada));
        if (candidatos.length > 1) {
          console.warn(`[Greves nas notícias] desconvocação sem data ambígua (${c.operador.nome}): ${candidatos.length} greves; nenhuma sai`);
          continue;
        }
        if (candidatos.length === 1 && candidatos[0] === c) cancelar = true;
      }
      if (cancelar) continue;
    }
    // aviso oficial do mesmo operador que cobre o mesmo dia: fica o oficial (e se o operador o cancelou, a notícia também não
    // volta a pôr a greve)
    const coberto = oficiais.some((a) => a.tipo === 'greve' && semAcentos(a.operador) === semAcentos(c.operador.nome)
      && Date.parse(a.periodo_do_aviso?.[0] || a.start_datetime) <= c.fim.toMillis() && Math.max(a.periodo_do_aviso?.[1] ? Date.parse(a.periodo_do_aviso[1]) : 0, a.end_datetime ? Date.parse(a.end_datetime) : Date.parse(a.start_datetime) + 86_400_000) >= c.dias[0].toMillis());
    if (coberto) continue;
    const dia = c.dias[0].toISODate()!;
    const resumo = (c.n.resumo || '').replace(/\s+/g, ' ').trim();
    const outras = [...c.fontes].filter((f) => f !== c.n.fonte);
    // a fonte vai à frente (o resumo é cortado nos cartões): quem lê sabe logo que vem de uma notícia
    const fontes = [c.n.fonte, ...outras];
    const listaFontes = fontes.length > 1 ? `${fontes.slice(0, -1).join(', ')} e ${fontes[fontes.length - 1]}` : fontes[0];
    const descricao = `Fonte: ${listaFontes} (o operador ainda não publicou aviso no site). ${resumo || c.n.titulo}`.slice(0, 1500);
    // a greve começa no dia anunciado; a véspera (serviço a acabar mais cedo) fica à parte, como perturbação prevista
    const publicadaC = DateTime.fromISO(c.n.data, { zone: 'utc' });
    const totais = totaisDasNoticias(c.textos, c.dias[0], c.fim, publicadaC);
    let startDt = c.dias[0];
    let endDt = c.fim;
    if (totais.length) startDt = DateTime.fromISO(totais[0][0], { zone: 'utc' }).setZone(ZONA);
    else {
      const inicios = c.textos.map((x) => horaInicioEscrita(x, publicadaC)).filter((d): d is DateTime => !!d && d.hasSame(c.dias[0], 'day'));
      if (inicios.length) startDt = inicios.sort((a, b) => a.toMillis() - b.toMillis())[0];
    }
    // greve de poucas horas no próprio dia («entre as 10h00 e as 14h00»)
    if (c.dias.length === 1) {
      const janelas = c.textos.map((x) => janelaHorariaNoDia(x, c.dias[0])).filter((j): j is { inicio: DateTime; fim: DateTime } => !!j);
      if (janelas.length) {
        const melhor = janelas.sort((a, b) => (a.fim.toMillis() - a.inicio.toMillis()) - (b.fim.toMillis() - b.inicio.toMillis()))[0];
        startDt = melhor.inicio; endDt = melhor.fim;
      }
    }
    // «até às 04h00 de 9 de janeiro»: o dia 9 já não é dia de greve. Um título sem hora («até 9 de janeiro») não volta a
    // esticar o aviso até às 23:59 quando outra notícia traz a hora.
    // Entre várias horas de madrugada, fica a mais tardia (o fim da greve, não o da parte total).
    const fins = c.textos.map((x) => horaFimEscrita(x, publicadaC)).filter((d): d is DateTime => !!d && d.hour <= 6 && d > startDt && d <= c.dias[c.dias.length - 1].plus({ days: 1 }).endOf('day'));
    if (fins.length) {
      const ultimo = fins.sort((a, b) => a.toMillis() - b.toMillis()).at(-1)!;
      // aperta um fim às 23:59; se a hora escrita é a madrugada seguinte (Metro de Lisboa, 02h00 de 1 de janeiro), estica
      if (ultimo < endDt || (endDt.hour >= 23 && ultimo > endDt && ultimo.hour <= 6)) endDt = ultimo;
    }
    // Se o fim continua a ser o fim do dia e algum texto acaba de madrugada no dia seguinte ao último dia da greve
    // («às 4h00 de 9 de janeiro» com dias até 8, «02h00 de dia 1 de janeiro» com greve a 31), usa-se essa hora.
    if (endDt.hour >= 23) {
      const madrugada = c.textos.map((x) => horaFimEscrita(x, publicadaC)).filter((d): d is DateTime =>
        !!d && d.hour <= 6 && d > startDt && d.hasSame(c.dias[c.dias.length - 1].plus({ days: 1 }), 'day'));
      if (madrugada.length) {
        const ultimo = madrugada.sort((a, b) => a.toMillis() - b.toMillis()).at(-1)!;
        if (ultimo < endDt || ultimo > endDt) endDt = ultimo;
      }
    }
    // duas fontes com horas de fim diferentes: fica a mais específica (a que escreveu a hora)
    if (endDt.hour >= 23) {
      const horas = c.textos.map((x) => horaFimNoUltimoDia(x, c.dias[c.dias.length - 1])).filter((d): d is DateTime => !!d && d > startDt);
      if (horas.length) endDt = horas.sort((a, b) => a.toMillis() - b.toMillis())[0];
    }
    const start = startDt.toUTC().toISO()!;
    const end = endDt.toUTC().toISO()!;
    const vespera = c.inicio < c.dias[0] ? c.inicio.toUTC().toISO()! : undefined;
    const servico = servicoNaGreve(c.dele, publicadaC);
    const fimV = vespera ? fimNaVespera(c.dele, c.dias[0], publicadaC) : null;
    out.push({
      ...(totais.length ? { greve_total: totais } : {}),
      ...(fimV ? { vespera_fim: fimV.toUTC().toISO()! } : {}),
      ...(servico ? { servico_na_greve: servico } : {}),
      ...(vespera ? { vespera_desde: vespera } : {}),
      id: idDe(c.operador.nome, dia),
      external_id: idDe(c.operador.nome, dia),
      tipo: 'greve',
      título: c.n.titulo.replace(/\s+/g, ' ').trim(),
      descrição: descricao,
      operador: c.operador.nome,
      linhas: [],
      paragens: [],
      região: c.operador.regiao,
      municípios: c.operador.municipios,
      start_datetime: start,
      end_datetime: end,
      published_datetime: DateTime.fromISO(c.n.data).toUTC().toISO() || start,
      source: `Notícia — ${c.n.fonte}`,
      source_url: c.n.url,
      last_update: agora.toISOString(),
      status: Date.parse(start) > agora.getTime() ? 'Futuro' : Date.parse(end) <= agora.getTime() ? 'Terminado' : 'Ativo',
      severity: 'Grave',
    });
  }
  return out;
}

/**
 * O aviso oficial manda na existência da greve; se ele só diz o dia e o CES ou uma notícia confirmada
 * traz a hora de madrugada («02h00 de dia 1 de janeiro»), essa hora aperta ou estica o fim.
 */
export function afinarFimOficialComFontes(alertas: CentralAlert[], noticias: NoticiaBruta[]): number {
  let n = 0;
  for (const a of alertas) {
    if (a.tipo !== 'greve' || !a.end_datetime) continue;
    if (/^Not[ií]cia\b/.test(String(a.source || ''))) continue;
    const fimAtual = DateTime.fromISO(a.end_datetime, { zone: 'utc' }).setZone(ZONA);
    if (!fimAtual.isValid || fimAtual.hour < 23) continue;
    let melhor: DateTime | null = null;
    for (const noticia of noticias) {
      const texto = `${noticia.titulo}. ${noticia.resumo || ''}`;
      if (!operadoresEmGreve(noticia.titulo, noticia.resumo || '').some((o) => semAcentos(o.nome) === semAcentos(a.operador))) continue;
      const publicada = DateTime.fromISO(noticia.data, { zone: 'utc' });
      if (!publicada.isValid) continue;
      const hora = horaFimEscrita(texto, publicada);
      if (!hora || hora.hour > 6) continue;
      const inicio = DateTime.fromISO(a.start_datetime, { zone: 'utc' });
      if (hora.toMillis() <= inicio.toMillis()) continue;
      // só a madrugada a seguir ao último dia do aviso oficial
      if (!hora.hasSame(fimAtual.plus({ days: 1 }), 'day') && !hora.hasSame(fimAtual, 'day')) continue;
      if (!melhor || hora > melhor) melhor = hora;
    }
    if (melhor && melhor.toMillis() !== Date.parse(a.end_datetime)) {
      a.end_datetime = melhor.toUTC().toISO()!;
      a.last_update = new Date().toISOString();
      n++;
    }
  }
  return n;
}

/** Encerramentos, adiamentos e fins antecipados lidos nas notícias (para aplicar aos avisos já em memória). */
export function encerramentosDasNoticias(noticias: NoticiaBruta[], agora: Date = new Date()): EncerramentoGreve[] {
  const agoraL = DateTime.fromJSDate(agora).setZone(ZONA);
  const out: EncerramentoGreve[] = [];
  for (const n of noticias) {
    const publicada = DateTime.fromISO(n.data, { zone: 'utc' });
    if (!publicada.isValid || publicada < agoraL.minus({ days: DIAS_NA_MEMORIA })) continue;
    if (eFonteSoHoras(n.fonte)) continue;
    const texto = `${n.titulo}. ${n.resumo || ''}`;
    const ciclo = classificarCiclo(texto);
    if (ciclo !== 'desconvocada' && ciclo !== 'adiada' && ciclo !== 'terminou_cedo' && ciclo !== 'normalizada') continue;
    if (!eFonteCredivel(n.fonte) && !FONTES_DE_QUEM_CONVOCA.has(n.fonte)) continue;
    const operadores = operadoresEmGreve(n.titulo, n.resumo || '');
    if (!operadores.length) continue;
    let dias = diasDaGreve(n.titulo, publicada);
    if (!dias.length) dias = diasDaGreve(texto, publicada);
    const diasIso = dias.length ? dias.map((d) => d.toISODate()!) : ['*'];
    const fim = (ciclo === 'terminou_cedo' || ciclo === 'normalizada') ? horaFimAntecipado(texto, publicada) : null;
    const nova = ciclo === 'adiada' ? novaDataAdiada(texto, publicada) : null;
    for (const operador of operadores) {
      out.push({
        operador: operador.nome,
        dias: diasIso,
        tipo: ciclo,
        ...(fim ? { fim: fim.toUTC().toISO()! } : {}),
        ...(nova ? { novoInicio: nova.toUTC().toISO()!, novoFim: nova.endOf('day').toUTC().toISO()! } : {}),
        fonte: n.fonte,
        url: n.url,
        publicada: n.data,
        oficial: FONTES_DE_QUEM_CONVOCA.has(n.fonte),
        texto,
      });
    }
  }
  return out;
}

/**
 * Aviso de greve tirado de um aviso oficial do operador (página de notícias do próprio operador, como a Metro do Porto).
 * Mesmas regras de leitura das notícias (dias, véspera, o que funciona); devolve null se não anuncia uma greve com dia,
 * e `{ anulada }` se o aviso diz que a greve foi desconvocada.
 */
export function avisoGreveOficial(o: { operador: string; regiao: string; municipios: string[]; titulo: string; texto: string; publicada: string; url: string; fonte: string; semData?: boolean }, agora: Date = new Date()):
  CentralAlert | { anulada: string[] } | null {
  const publicada = DateTime.fromISO(o.publicada, { zone: 'utc' });
  if (!publicada.isValid) return null;
  const titulo = o.titulo.replace(/\s+/g, ' ').trim();
  const texto = `${titulo}. ${o.texto}`.replace(/\s+/g, ' ').trim();
  if (!RE_GREVE.test(semAcentos(texto)) && !eEncerramentoDeGreve(texto)) return null;
  if (eRumorDeGreve(texto)) return null;
  // sem data de publicação na página, só valem datas com o mês («2 de dezembro»): «sexta-feira» podia ser qualquer uma
  if (o.semData && !new RegExp(`\\b\\d{1,2}\\s+de\\s+(?:${MESES.join('|')})\\b`).test(semAcentos(texto))) return null;
  let dias = diasDaGreve(titulo, publicada);
  if (!dias.length) dias = diasDaGreve(texto, publicada);
  const cicloOficial = classificarCiclo(texto);
  if (cicloOficial === 'desconvocada' || cicloOficial === 'terminou_cedo' || cicloOficial === 'normalizada') {
    return { anulada: dias.length ? dias.map((d) => d.toISODate()!) : ['*'] };
  }
  if (cicloOficial === 'adiada') {
    const nova = novaDataAdiada(texto, publicada);
    if (!nova) return { anulada: dias.length ? dias.map((d) => d.toISODate()!) : ['*'] };
    dias = [nova];
  }
  if (!dias.length) return null;
  const primeiro = dias[0], fim = dias[dias.length - 1].endOf('day');
  const desde = inicioNaVespera(texto, primeiro, publicada);
  const fimV = desde ? fimNaVespera(texto, primeiro, publicada) : null;
  const servico = servicoNaGreve(texto, publicada);
  const totais = periodosTotais(texto, publicada);
  const id = `oficial-greve-${semAcentos(o.operador).replace(/[^a-z0-9]+/g, '-')}-${primeiro.toISODate()}`;
  // com horas escritas, a greve começa e acaba nelas (as viagens da madrugada anterior não são da greve)
  const mesmoDia = (iso: string, d: DateTime) => DateTime.fromISO(iso, { zone: ZONA }).hasSame(d, 'day');
  let start = totais.length && mesmoDia(totais[0][0], primeiro) ? totais[0][0] : primeiro.toUTC().toISO()!;
  let end = totais.length && mesmoDia(totais[totais.length - 1][1], fim) ? totais[totais.length - 1][1] : fim.toUTC().toISO()!;
  // «encerrado entre as 06h30 e as 19h00» não é a janela da greve: à noite continua, com serviço reduzido
  const encerrado = periodosEncerrados(texto, publicada);
  if (dias.length === 1 && !encerrado.length) {
    const janela = janelaHorariaNoDia(texto, primeiro);
    if (janela) { start = janela.inicio.toUTC().toISO()!; end = janela.fim.toUTC().toISO()!; }
  }
  // «até às 02h00, de dia 1 de janeiro»: a greve do dia 31 só acaba na madrugada seguinte
  const naMadrugada = horaFimEscrita(texto, publicada);
  if (naMadrugada && naMadrugada.hour <= 6 && naMadrugada.hasSame(fim.plus({ days: 1 }), 'day') && end === fim.toUTC().toISO()) end = naMadrugada.toUTC().toISO()!;
  const fimCedo = horaFimAntecipado(texto, publicada);
  if (fimCedo && Date.parse(end) > fimCedo.toMillis() && fimCedo.toMillis() >= Date.parse(start)) end = fimCedo.toUTC().toISO()!;
  if (Date.parse(end) < agora.getTime()) return null;
  const ajustes = diasComAjustes(texto, publicada, fim);
  return {
    ...(encerrado.length ? { sem_servico_entre: encerrado } : {}),
    // «pequenos ajustes» nos dias seguintes: o aviso cobre-os (as notícias não põem lá uma greve), mas os metros não ficam «incertos»
    ...(ajustes.length ? { periodo_do_aviso: [start, DateTime.fromISO(ajustes[ajustes.length - 1], { zone: ZONA }).endOf('day').toUTC().toISO()!] as [string, string] } : {}),
    ...(totais.length ? { greve_total: totais } : {}),
    ...(servico ? { servico_na_greve: servico } : {}),
    ...(desde ? { vespera_desde: desde.toUTC().toISO()! } : {}),
    ...(fimV ? { vespera_fim: fimV.toUTC().toISO()! } : {}),
    id, external_id: id, tipo: 'greve', título: titulo, descrição: o.texto.replace(/\s+/g, ' ').trim().slice(0, 1500),
    operador: o.operador, linhas: [], paragens: [], região: o.regiao, municípios: o.municipios,
    start_datetime: start, end_datetime: end, published_datetime: publicada.toUTC().toISO() || start,
    source: o.fonte, source_url: o.url, last_update: agora.toISOString(),
    status: Date.parse(start) > agora.getTime() ? 'Futuro' : Date.parse(end) <= agora.getTime() ? 'Terminado' : 'Ativo',
    severity: 'Grave',
  };
}

// ---------------------------------------------------------------------------------- leitura dos RSS
const ENTIDADES: Record<string, string> = {
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', eacute: 'é', ecirc: 'ê', iacute: 'í', oacute: 'ó', ocirc: 'ô', otilde: 'õ', uacute: 'ú', ccedil: 'ç',
  Aacute: 'Á', Agrave: 'À', Acirc: 'Â', Atilde: 'Ã', Eacute: 'É', Ecirc: 'Ê', Iacute: 'Í', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Uacute: 'Ú', Ccedil: 'Ç',
  laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', ndash: '–', mdash: '—', hellip: '…', ordm: 'º', ordf: 'ª', euro: '€',
};
function decodificar(s: string): string {
  return s
    .replace(/&([a-zA-Z]+);/g, (m, n) => ENTIDADES[n] ?? m)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}
function limpar(s: string): string {
  let t = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  t = decodificar(t).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ');
  return decodificar(t).replace(/\s+/g, ' ').trim();
}
function campo(item: string, nome: string): string {
  const m = item.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`, 'i'));
  return m ? m[1] : '';
}

/** Redes sociais e vídeos que o Google Notícias às vezes mistura (14/12/2026: uma publicação de Facebook dava a greve da
 *  Metro do Porto a «31 de janeiro»): não são fonte de avisos */
const RE_FONTE_REJEITADA = /^(facebook|instagram|x|twitter|youtube|tiktok|linkedin|threads|reddit|pinterest)(\.com)?$/i;
/** Nomes dos jornais como vêm no Google Notícias → os mesmos nomes das outras fontes (para juntar e ordenar) */
const NOMES_JORNAIS: Record<string, string> = { RTP: 'RTP Notícias', 'RTP Notícias': 'RTP Notícias', SIC: 'SIC Notícias', 'SIC Notícias': 'SIC Notícias', 'Diário de Notícias': 'Diário de Notícias', DN: 'Diário de Notícias', JN: 'Jornal de Notícias', 'Jornal de Notícias': 'Jornal de Notícias', 'SAPO': 'SAPO 24', 'Renascença': 'Renascença', 'CNN Portugal': 'CNN Portugal' };

/** Título do Google Notícias «Greve na CP na sexta-feira - Público» → título e jornal (null se for de uma rede social) */
export function tituloDoGoogleNoticias(bruto: string): { titulo: string; jornal: string } | null {
  const i = bruto.lastIndexOf(' - ');
  if (i < 10) return { titulo: bruto, jornal: FONTE_GOOGLE_NOTICIAS };
  const jornal = bruto.slice(i + 3).trim();
  if (RE_FONTE_REJEITADA.test(jornal)) return null;
  return { titulo: bruto.slice(0, i).trim(), jornal: NOMES_JORNAIS[jornal] || jornal };
}

/** Rede social no Google Notícias: não cria aviso, mas o título pode trazer a hora de fim («até às 4h00 de 9 de janeiro»). */
export function tituloSocialDoGoogle(bruto: string): { titulo: string; jornal: string } | null {
  const i = bruto.lastIndexOf(' - ');
  if (i < 10) return null;
  const jornal = bruto.slice(i + 3).trim();
  if (!RE_FONTE_REJEITADA.test(jornal)) return null;
  return { titulo: bruto.slice(0, i).trim(), jornal };
}

export const eFonteSoHoras = (fonte: string) => RE_FONTE_REJEITADA.test(String(fonte || '').replace(/\.com$/i, ''));

/** Notícias de um RSS (só as que falam de greve ou paralisação no título) */
export function noticiasDoRss(xml: string, fonte: string): NoticiaBruta[] {
  const out: NoticiaBruta[] = [];
  const google = fonte === FONTE_GOOGLE_NOTICIAS;
  for (const it of (xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || []).slice(0, google ? 100 : 80)) {
    let titulo = limpar(campo(it, 'title'));
    if (!titulo || !tituloRelevanteParaGreve(titulo)) continue;
    let jornal = fonte;
    if (google) {
      const g = tituloDoGoogleNoticias(titulo);
      if (g) { titulo = g.titulo; jornal = g.jornal; }
      else {
        const social = tituloSocialDoGoogle(titulo);
        if (!social) continue;
        titulo = social.titulo; jornal = social.jornal;
      }
    }
    let url = limpar(campo(it, 'link'));
    if (!url) url = limpar(campo(it, 'guid'));
    if (!/^https?:\/\//.test(url)) continue;
    const bruta = limpar(campo(it, 'pubDate')) || limpar(campo(it, 'dc:date'));
    const dt = DateTime.fromRFC2822(bruta).isValid ? DateTime.fromRFC2822(bruta) : DateTime.fromISO(bruta);
    if (!dt.isValid) continue;
    // no Google Notícias a descrição é a lista de títulos parecidos (de outras greves também): não serve de resumo
    // CES: a description vem cortada («do dia […]») e só traz a data da decisão; o content:encoded tem o dia da greve e as 02h00
    const desc = limpar(campo(it, 'description'));
    const encoded = limpar(campo(it, 'content:encoded'));
    const corpo = encoded.length > desc.length ? encoded : desc;
    out.push({ titulo, resumo: google ? '' : corpo.slice(0, 4000), fonte: jornal, url, data: dt.toUTC().toISO()! });
  }
  return out;
}

// ---------------------------------------------------------------------------------- memória das notícias
// Os RSS só têm as últimas dezenas de notícias: a do dia 14/12 sobre a greve de 31/12 sai do RSS em um ou dois dias. Antes,
// quando saía, o aviso saía também (a greve da Metro do Porto na passagem de ano desaparecia da app uma semana antes). Agora
// cada notícia de greve fica guardada em disco até DIAS_NA_MEMORIA dias, e o aviso só sai quando a greve acaba, é
// desconvocada, ou o operador publica o aviso oficial.
const FICHEIRO_MEMORIA = path.join(process.env.PAROU_DATA_DIR || '/tmp/parou-dados', 'noticias-greves.json');
const MAX_MEMORIA = 600;
let memoria: Map<string, NoticiaBruta> | null = null;

function carregarMemoria(): Map<string, NoticiaBruta> {
  if (memoria) return memoria;
  memoria = new Map();
  try {
    const j = JSON.parse(fs.readFileSync(FICHEIRO_MEMORIA, 'utf8'));
    if (Array.isArray(j?.noticias)) for (const n of j.noticias) if (n?.url && n?.titulo && n?.data) memoria.set(String(n.url), n);
  } catch { /* primeira vez, ou ficheiro estragado: começa vazia */ }
  return memoria;
}

/** Junta as notícias lidas agora às guardadas (as novas ganham), tira as velhas e guarda em disco. Puro quanto à rede. */
export function juntarNaMemoria(novas: NoticiaBruta[], agora = Date.now(), guardar = true): NoticiaBruta[] {
  const m = carregarMemoria();
  for (const n of novas) m.set(n.url, n);
  const limite = agora - DIAS_NA_MEMORIA * 86_400_000;
  for (const [k, n] of m) if (!(Date.parse(n.data) >= limite)) m.delete(k);
  // A mesma notícia chega com endereços diferentes (o Google Notícias dá um por pesquisa): fica uma
  const vistas = new Set<string>();
  for (const n of [...m.values()].sort((a, b) => a.data.localeCompare(b.data))) {
    const k = `${n.fonte}|${semAcentos(n.titulo)}`;
    if (vistas.has(k)) m.delete(n.url); else vistas.add(k);
  }
  // No máximo MAX_MEMORIA, mas nunca à custa de uma greve por acabar: a 25/12/2026 as notícias da greve da Metro do Porto de 31/12
  // (publicadas a 14/12) tinham sido empurradas por 600 mais recentes, e a app dizia que o metro circulava na passagem de ano.
  if (m.size > MAX_MEMORIA) {
    const hoje = DateTime.fromMillis(agora).setZone(ZONA).startOf('day');
    const porAcabar = (n: NoticiaBruta) => operadoresNoTitulo(`${n.titulo} ${n.resumo || ''}`).length > 0 && diasDaGreve(`${n.titulo}. ${n.resumo || ''}`, DateTime.fromISO(n.data, { zone: 'utc' })).some((d) => d >= hoje);
    const ordem = [...m.values()].map((n) => ({ n, fica: porAcabar(n) || eEncerramentoDeGreve(`${n.titulo} ${n.resumo || ''}`) }))
      .sort((x, y) => Number(y.fica) - Number(x.fica) || y.n.data.localeCompare(x.n.data));
    for (const { n } of ordem.slice(Math.max(MAX_MEMORIA, Math.min(ordem.filter((x) => x.fica).length, 3 * MAX_MEMORIA)))) m.delete(n.url);
  }
  if (guardar) {
    try {
      fs.mkdirSync(path.dirname(FICHEIRO_MEMORIA), { recursive: true });
      const tmp = `${FICHEIRO_MEMORIA}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ em: new Date(agora).toISOString(), noticias: [...m.values()] }));
      fs.renameSync(tmp, FICHEIRO_MEMORIA);
    } catch (e: any) {
      console.warn('[Greves nas notícias] memória:', e?.message || e);
    }
  }
  return [...m.values()];
}

/** Só para testes: esvazia a memória (sem tocar no disco) */
export function _limparMemoria(): void { memoria = new Map(); }

let cacheRss: { quando: number; noticias: NoticiaBruta[]; erros: string[] } | null = null;
let emCurso: Promise<NoticiaBruta[]> | null = null;
let ultimaPorOperador = 0;

/** Texto de um RSS com os acentos certos: o Correio da Manhã manda ISO-8859-1 («at\uFFFD \uFFFDs 12h00» em vez de «até às 12h00») */
export function textoDoRss(corpo: Buffer, tipo: string | null): string {
  const dito = /charset=["']?([\w-]+)/i.exec(tipo || '')?.[1] || /<\?xml[^>]*encoding=["']([\w-]+)/i.exec(corpo.subarray(0, 200).toString('latin1'))?.[1] || 'utf-8';
  if (!/^utf-?8$/i.test(dito)) { try { return new TextDecoder(dito).decode(corpo); } catch { /* nome desconhecido */ } }
  const utf8 = corpo.toString('utf8');
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(corpo) : utf8;
}

/** Notícias de greve de todos os RSS mais as guardadas (cache de 5 min; cada fonte que falhar fica de fora sem estragar as
 *  outras). Cada pedido tem prazo (o corpo incluído): uma fonte lenta não segura as outras. */
export async function noticiasDeGreves(): Promise<NoticiaBruta[]> {
  if (cacheRss && Date.now() - cacheRss.quando < 5 * 60_000) return cacheRss.noticias;
  if (emCurso) return emCurso;
  emCurso = (async () => {
    const erros: string[] = [];
    const porOperador = Date.now() - ultimaPorOperador > 55 * 60_000;
    if (porOperador) ultimaPorOperador = Date.now();
    const listas = await Promise.all([...FONTES_RSS_GREVES, ...(porOperador ? FONTES_POR_OPERADOR : [])].map(async (f) => {
      try {
        return await comPrazoCerto((async () => {
          const r = await fetch(f.url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(8000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return noticiasDoRss(textoDoRss(Buffer.from(await r.arrayBuffer()), r.headers.get('content-type')), f.nome);
        })(), 12_000);
      } catch (e: any) {
        // as pesquisas por operador são um reforço: se falharem, tenta-se na leitura seguinte, sem contar como jornal em falha
        if (FONTES_POR_OPERADOR.includes(f)) ultimaPorOperador = 0; else erros.push(`${f.url}: ${e?.message || e}`);
        return [];
      }
    }));
    const vistas = new Set<string>();
    const lidas = listas.flat().filter((n) => (vistas.has(n.url) ? false : (vistas.add(n.url), true)));
    // as guardadas continuam a contar mesmo que todas as fontes falhem agora (uma falha de rede não apaga avisos)
    const noticias = juntarNaMemoria(lidas);
    cacheRss = { quando: lidas.length ? Date.now() : Date.now() - 4 * 60_000, noticias, erros };
    return noticias;
  })().finally(() => { emCurso = null; });
  return emCurso;
}

/** Fontes de notícias em falha na última leitura, e quantas são no total */
export const estadoDasFontesDeGreves = () => ({ erros: cacheRss?.erros || [], total: FONTES_RSS_GREVES.length });
export const errosDasFontesDeGreves = () => cacheRss?.erros || [];
