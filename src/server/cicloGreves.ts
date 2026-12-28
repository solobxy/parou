// =====================================================================================
// PAROU.PT — Ciclo de vida das greves e alterações de serviço
//
// Uma greve só entra na app quando está confirmada. Sai, encolhe ou muda de dia quando uma fonte
// credível ou oficial diz que foi desconvocada, suspensa, adiada, ou que o serviço já retomou.
// O operador manda sobre as notícias. Entre notícias, fica a informação mais específica e mais
// recente — nunca a janela mais larga.
// =====================================================================================
import { DateTime } from 'luxon';
import type { CentralAlert } from '../types/alerts';

const ZONA = 'Europe/Lisbon';
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const semAcentosCiclo = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Órgãos cuja notícia de pré-aviso ou de convocatória chega para confirmar uma greve */
export const FONTES_CREDIVEIS = new Set([
  'Lusa', 'RTP Notícias', 'RTP', 'Público', 'Observador', 'Jornal de Notícias', 'JN',
  'SIC Notícias', 'SIC', 'Expresso', 'ECO', 'Diário de Notícias', 'DN', 'CNN Portugal', 'TSF',
]);

/** Quem convoca ou decide: o aviso deles confirma a greve mesmo sem jornal */
export const FONTES_OFICIAIS_GREVE = new Set([
  'SMAQ (sindicato dos maquinistas)',
  'Conselho Económico e Social',
  'DGERT',
]);

export function eFonteCredivel(fonte: string): boolean {
  const f = String(fonte || '').trim();
  if (FONTES_CREDIVEIS.has(f) || FONTES_OFICIAIS_GREVE.has(f)) return true;
  const n = semAcentosCiclo(f);
  return [...FONTES_CREDIVEIS, ...FONTES_OFICIAIS_GREVE].some((x) => n === semAcentosCiclo(x) || n.startsWith(`${semAcentosCiclo(x)} `));
}

export function eFonteOficialGreve(fonte: string): boolean {
  const f = String(fonte || '');
  if (FONTES_OFICIAIS_GREVE.has(f)) return true;
  return /operador|avisos oficiais|gtfs-rt|tml go hub|metro do porto|carris metropolitana|cp —|tub —/i.test(f);
}

/** Rumores, opinião e ameaças: não são uma greve confirmada */
export const RE_RUMOR = /\bpossive(?:l|is) greves?\b|\bameaca(?:m|r)?(?: de)? greve\b|\bameaca\b.{0,40}\bgreve|\bpondera(?:m)? (?:fazer |convocar )?(?:uma )?greve|\bpode(?:m)? (?:haver|vir a haver) greve|\badmite(?:m)? (?:uma )?greve|\bnao esta descartad|\bhipotese de greve|\brumor(?:es)? de greve|\bpodera(?:o)? (?:haver|fazer) greve|\bsem confirmacao\b|\bnao confirmad/;

/** Desconvocada, suspensa, cancelada, levantada, acordo, sem efeito — a greve deixa de existir */
export const RE_DESCONVOCADA = /\bdesconvoc|\bsuspend\w* (?:a |da |o |do )?(?:greve|paralisacao)|\b(?:greve|paralisacao) (?:foi |e |esta )?(?:suspensa|cancelada|desconvocada|levantada|anulada)|\bcancela\w* (?:a |o )?(?:greve|paralisacao)|\bsem greve\b|\bnao (?:havera|vai haver|ha) greve|\bfim da greve|\bacordo (?:poe fim|evita|para por fim)|\blevanta(?:m|ram)? (?:a |o )?(?:greve|paralisacao)|\bsem efeito\b|\bgreve (?:fica |foi )?sem efeito|\bdesist(?:e|em|iu|iram) da greve/;

/** Adiada: a janela muda para outra data */
export const RE_ADIADA = /\b(?:greve|paralisacao)\b.{0,40}\badiad|\badiad[ao]s?\b.{0,40}\b(?:greve|paralisacao|para)\b|\badiam (?:a |o )?(?:greve|paralisacao)|\bgreve passa para\b|\bnova data (?:da |para a )?greve/;

/** Acabou mais cedo, ou o serviço já retomou */
export const RE_FIM_ANTECIPADO = /\b(?:greve|paralisacao) (?:terminou|acabou|foi terminada)(?: mais cedo)?|\bterminou mais cedo\b|\bacabou mais cedo\b|\bcirculacao (?:retomada|normalizada|reposta|restabelecida)|\bservico (?:retomado|normalizado|reposto|restabelecido)|\bretoma(?:r|da)? (?:a |o )?(?:circulacao|servico)|\bja circulam\b|\bvoltou a circular\b|\bregresso a normalidade\b/;

export type TipoCiclo = 'desconvocada' | 'adiada' | 'terminou_cedo' | 'normalizada' | 'rumor' | 'anuncio' | null;

export function classificarCiclo(texto: string): TipoCiclo {
  const t = semAcentosCiclo(texto);
  if (RE_RUMOR.test(t) && !/\bpre-?aviso de greve|\bconvocam|\bconvocou|\bconvocada|\bgreve confirmada|\bservicos minimos decretad/.test(t)) return 'rumor';
  if (RE_ADIADA.test(t)) return 'adiada';
  if (RE_DESCONVOCADA.test(t)) return 'desconvocada';
  if (RE_FIM_ANTECIPADO.test(t)) return /\bmais cedo\b|\b\d{1,2}h/.test(t) ? 'terminou_cedo' : 'normalizada';
  return null;
}

export function eRumorDeGreve(texto: string): boolean {
  return classificarCiclo(texto) === 'rumor';
}

export function eEncerramentoDeGreve(texto: string): boolean {
  const c = classificarCiclo(texto);
  return c === 'desconvocada' || c === 'adiada' || c === 'terminou_cedo' || c === 'normalizada';
}

/** Título que o RSS deve guardar: greve, paralisação, ou o fim/adiamento de uma */
export function tituloRelevanteParaGreve(titulo: string): boolean {
  const t = semAcentosCiclo(titulo);
  return /\bgreves?\b|\bparalisac/.test(t) || eEncerramentoDeGreve(titulo);
}

function comAno(dia: number, mes: number, base: DateTime): DateTime {
  let d = DateTime.fromObject({ year: base.year, month: mes, day: dia }, { zone: ZONA });
  if (d.isValid && d < base.minus({ months: 6 })) d = d.plus({ years: 1 });
  return d;
}

/** Hora de fim antecipado («circulação retomada às 10h», «às 10h00») no dia da notícia ou no dia citado */
export function horaFimAntecipado(texto: string, publicada: DateTime): DateTime | null {
  const t = semAcentosCiclo(texto);
  if (!RE_FIM_ANTECIPADO.test(t) && !/\bterminou mais cedo\b|\bacabou mais cedo\b/.test(t)) return null;
  const base = publicada.setZone(ZONA);
  const comDia = new RegExp(`\\b(?:as|pelas)\\s+(\\d{1,2})h(\\d{2})?\\s+(?:de\\s+|do\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')})`).exec(t);
  if (comDia) {
    const d = comAno(Number(comDia[3]), MESES.indexOf(comDia[4]) + 1, base).set({ hour: Number(comDia[1]) % 24, minute: Number(comDia[2] || 0) });
    return d.isValid ? d : null;
  }
  const soHora = /\b(?:as|pelas|a partir das)\s+(\d{1,2})h(\d{2})?/.exec(t);
  if (soHora) {
    const d = base.set({ hour: Number(soHora[1]) % 24, minute: Number(soHora[2] || 0), second: 0, millisecond: 0 });
    return d.isValid ? d : null;
  }
  return base;
}

/** Hora de fim no último dia da greve («termina às 10h00», «até às 18h») */
export function horaFimNoUltimoDia(texto: string, dia: DateTime): DateTime | null {
  const t = semAcentosCiclo(texto);
  const m = /\b(?:termina(?:m)?(?:\s+as)?|ate(?:\s+as)?|acaba(?:m)?(?:\s+as)?)\s+(\d{1,2})h(\d{2})?\b/.exec(t);
  if (!m) return null;
  const d = dia.setZone(ZONA).set({ hour: Number(m[1]) % 24, minute: Number(m[2] || 0), second: 0, millisecond: 0 });
  return d.isValid ? d : null;
}

/** Janela de um só dia com horas («entre as 10h00 e as 14h00», «das 6h às 9h30») */
export function janelaHorariaNoDia(texto: string, dia: DateTime): { inicio: DateTime; fim: DateTime } | null {
  const t = semAcentosCiclo(texto);
  const m = /\b(?:entre as|das)\s+(\d{1,2})h(\d{2})?\s+(?:e as|as)\s+(\d{1,2})h(\d{2})?/.exec(t);
  if (!m) return null;
  const inicio = dia.setZone(ZONA).set({ hour: Number(m[1]) % 24, minute: Number(m[2] || 0), second: 0, millisecond: 0 });
  let fim = dia.setZone(ZONA).set({ hour: Number(m[3]) % 24, minute: Number(m[4] || 0), second: 0, millisecond: 0 });
  if (fim <= inicio) fim = fim.plus({ days: 1 });
  if (!inicio.isValid || !fim.isValid) return null;
  // «serviços mínimos entre as 7h e as 9h» não é a janela da greve
  const antes = t.slice(Math.max(0, (m.index ?? 0) - 80), m.index ?? 0);
  if (/\bservicos minimos\b/.test(antes)) return null;
  return { inicio, fim };
}

/** Nova data de uma greve adiada («adiada para 5 de janeiro», «passa para sexta-feira») */
export function novaDataAdiada(texto: string, publicada: DateTime): DateTime | null {
  const t = semAcentosCiclo(texto);
  if (!RE_ADIADA.test(t) && !/\badiad/.test(t)) return null;
  const base = publicada.setZone(ZONA);
  const m = new RegExp(`\\b(?:adiad[ao]s?|passa(?:m)?|marcada?)\\s+(?:a greve\\s+)?(?:para|ate)\\s+(?:o\\s+dia\\s+|dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')})`).exec(t)
    || new RegExp(`\\bpara\\s+(?:o\\s+dia\\s+|dia\\s+)?(\\d{1,2})\\s+de\\s+(${MESES.join('|')})`).exec(t);
  if (m) {
    const d = comAno(Number(m[1]), MESES.indexOf(m[2]) + 1, base).startOf('day');
    return d.isValid ? d : null;
  }
  return null;
}

export function confirmacaoSuficiente(fontes: Iterable<string>, textos: string[], anuncia: boolean): boolean {
  const lista = [...fontes];
  if (textos.some((t) => eRumorDeGreve(t)) && !textos.some((t) => /\bpre-?aviso de greve|\bconvocam|\bconvocou|\bconvocada|\bgreve confirmada|\bservicos minimos/.test(semAcentosCiclo(t)))) return false;
  if (lista.some((f) => eFonteOficialGreve(f) || FONTES_OFICIAIS_GREVE.has(f))) return true;
  const crediveis = lista.filter(eFonteCredivel);
  if (crediveis.length >= 2) return true;
  // um órgão credível que relata o pré-aviso ou a convocatória
  if (crediveis.length >= 1 && anuncia) return true;
  return false;
}

/** Especificidade de uma janela: horas escritas > datas com mês > dia da semana / «passagem de ano» */
export function especificidadeDaJanela(texto: string, vago: boolean): number {
  const t = semAcentosCiclo(texto);
  if (/\b\d{1,2}h(\d{2})?\b/.test(t) && /\b\d{1,2}\s+de\s+(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/.test(t)) return 4;
  if (/\b\d{1,2}\s+de\s+(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/.test(t)) return 3;
  if (/\b\d{1,2}h/.test(t)) return 2;
  if (vago) return 0;
  return 1;
}

export interface EncerramentoGreve {
  operador: string;
  dias: string[];
  tipo: 'desconvocada' | 'adiada' | 'terminou_cedo' | 'normalizada';
  fim?: string;
  novoInicio?: string;
  novoFim?: string;
  fonte: string;
  url: string;
  publicada: string;
  oficial: boolean;
}

const normOp = (s: string) => semAcentosCiclo(s);

function alertaCobreDias(a: CentralAlert, dias: string[]): boolean {
  if (!dias.length || dias.includes('*')) return a.status === 'Ativo' || a.status === 'Futuro';
  const inicio = DateTime.fromISO(a.start_datetime, { zone: 'utc' }).setZone(ZONA).startOf('day');
  const fim = a.end_datetime ? DateTime.fromISO(a.end_datetime, { zone: 'utc' }).setZone(ZONA) : inicio.endOf('day');
  return dias.some((d) => {
    const dia = DateTime.fromISO(d, { zone: ZONA });
    return dia.isValid && dia >= inicio && dia <= fim.endOf('day');
  });
}

/**
 * Aplica desconvocação, adiamento ou fim antecipado aos avisos em memória.
 * Uma notícia não desfaz um aviso oficial ainda publicado; o operador desfaz qualquer fonte.
 */
export function aplicarEncerramentos(alertas: Iterable<CentralAlert>, encerramentos: EncerramentoGreve[], agora: Date = new Date()): number {
  let n = 0;
  const agoraMs = agora.getTime();
  for (const e of encerramentos) {
    for (const a of alertas) {
      if (a.tipo !== 'greve' || (a.status !== 'Ativo' && a.status !== 'Futuro')) continue;
      if (normOp(a.operador) !== normOp(e.operador)) continue;
      const oficial = eFonteOficialGreve(a.source) || !/^Not[ií]cia/.test(String(a.source || ''));
      if (!e.oficial && oficial) continue;
      // adiamento: a notícia pode só trazer a data nova; mexe na greve ainda por começar desse operador
      if (e.tipo === 'adiada' && e.novoInicio) {
        if (a.status !== 'Futuro' && !alertaCobreDias(a, e.dias)) continue;
      } else if (!alertaCobreDias(a, e.dias)) continue;
      a.encerrada_por = e.url;
      a.last_update = agora.toISOString();
      if (e.tipo === 'adiada' && e.novoInicio) {
        a.start_datetime = e.novoInicio;
        if (e.novoFim) a.end_datetime = e.novoFim;
        a.status = Date.parse(a.start_datetime) > agoraMs ? 'Futuro' : (a.end_datetime && Date.parse(a.end_datetime) <= agoraMs ? 'Terminado' : 'Ativo');
        n++;
        continue;
      }
      if (e.tipo === 'terminou_cedo' || e.tipo === 'normalizada') {
        const fim = e.fim || agora.toISOString();
        if (Date.parse(a.start_datetime) > Date.parse(fim)) {
          a.status = 'Cancelado';
        } else {
          a.end_datetime = fim;
          a.status = Date.parse(fim) <= agoraMs ? 'Terminado' : 'Ativo';
        }
        n++;
        continue;
      }
      // desconvocada / cancelada / acordo
      if (Date.parse(a.start_datetime) > agoraMs) a.status = 'Cancelado';
      else {
        a.end_datetime = agora.toISOString();
        a.status = 'Terminado';
      }
      n++;
    }
  }
  return n;
}
