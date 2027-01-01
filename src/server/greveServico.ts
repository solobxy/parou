// O que funciona numa greve quando o operador o diz «ao contrário» ou dia a dia:
//  - «Com exceção da Linha Amarela (D) (até Santo Ovídio) e do tronco comum (Senhora da Hora-Estádio do Dragão), todas as restantes
//    linhas estarão encerradas», com horas e frequências diferentes a 31/12 e a 1/1 (Metro do Porto, passagem de ano 2026/27);
//  - «o Metro estará encerrado entre as 06h30 e as 19h00 do dia 31 de dezembro» (Metro de Lisboa);
//  - «dia 02 de janeiro e do dia 04 ao dia 08, altura em que haverá pequenos ajustes na operação»: dias de perturbação, não de greve.
import { DateTime } from 'luxon';
import { anoMaisPerto } from './anoDaData';
import type { ServicoNaGreve } from './grevesNoticias';

const ZONA = 'Europe/Lisbon';
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const M = MESES.join('|');
const CORES = 'amarela|azul|vermelha|verde|violeta|laranja|rosa|rubi';
const semAc = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const minutosDe = (h: string, m?: string) => Number(h) * 60 + Number(m || 0);
const frasesDe = (t: string) => t.split(/(?<=[.;!?])\s+/);

/** Linha anunciada só até uma estação («Linha Amarela (D) (até Santo Ovídio)»): a outra ponta (Metro do Porto) */
const PONTA_DA_LINHA: Record<string, string> = { amarela: 'hospital sao joao' };

/** Dia e mês escritos num texto publicado em `base` (o ano mais perto: dezembro → janeiro é o seguinte, janeiro → dezembro o anterior) */
function dataDe(dia: string, mes: string, base: DateTime): DateTime {
  const d = DateTime.fromObject({ year: base.year, month: MESES.indexOf(mes) + 1, day: Number(dia) }, { zone: ZONA });
  return anoMaisPerto(d, base);
}

/** O dia de que a frase fala, se for um só: «no dia 31 de dezembro», «no primeiro dia de 2027» */
function diaDaFrase(frase: string, base: DateTime): string | null | undefined {
  const citados = new Set<string>();
  for (const m of frase.matchAll(new RegExp(`\\b(\\d{1,2}) de (${M})\\b`, 'g'))) {
    const d = dataDe(m[1], m[2], base);
    if (d.isValid) citados.add(d.toISODate()!);
  }
  const primeiro = /\bprimeiro dia (?:de|do ano de) (20\d{2})\b/.exec(frase);
  if (primeiro) citados.add(`${primeiro[1]}-01-01`);
  const semana = /\bna (segunda|terca|quarta|quinta|sexta)-feira\b/.exec(frase);
  if (!citados.size && semana) {
    const alvo = ['segunda', 'terca', 'quarta', 'quinta', 'sexta'].indexOf(semana[1]) + 1;
    let d = base.startOf('day').plus({ days: 1 });
    while (d.weekday !== alvo) d = d.plus({ days: 1 });
    citados.add(d.toISODate()!);
  }
  return citados.size > 1 ? null : citados.size ? [...citados][0] : undefined;
}

/** `t` sem acentos e em minúsculas, já com as abreviaturas abertas */
export function servicoPorExcecao(t: string, publicada?: DateTime): ServicoNaGreve | undefined {
  const m = /\bcom exce[cp]\w* d[aeo]s? ([\s\S]{5,220}?),? tod[ao]s as (?:restantes|outras|demais) linhas (?:\w+ ){0,3}?(?:encerrad|fechad|suspens|parad)/.exec(t);
  if (!m) return undefined;
  const linhas = new Set<string>();
  const trocos: Array<[string, string]> = [];
  for (const l of m[1].matchAll(new RegExp(`\\blinhas? (${CORES})\\b(?:\\s*\\([a-z]\\))?(?:\\s*\\(\\s*ate (?:a |ao |as )?([a-z .']{3,40}?)\\s*\\))?`, 'g'))) {
    linhas.add(l[1]);
    if (l[2] && PONTA_DA_LINHA[l[1]]) trocos.push([PONTA_DA_LINHA[l[1]], l[2].trim()]);
  }
  for (const x of m[1].matchAll(/\(\s*([a-z][a-z .']{2,40}?)\s*[-–—]\s*([a-z][a-z .']{2,40}?)\s*\)/g)) trocos.push([x[1].trim(), x[2].trim()]);
  if (!linhas.size && !trocos.length) return undefined;

  const porDia: NonNullable<ServicoNaGreve['porDia']> = {};
  const faixas: Record<string, Array<{ n: number; de?: number; ate?: number }>> = {};
  const base = publicada?.setZone(ZONA);
  let dia: string | null = null;
  for (const frase of base ? frasesDe(t.slice(m.index + m[0].length)) : []) {
    if (/\bajustes\b/.test(frase)) continue;
    const d = diaDaFrase(frase, base!);
    if (d === null) continue; // fala de vários dias
    if (d) dia = d;
    if (!dia) continue;
    const reg = (porDia[dia] ||= {});
    const lista = (faixas[dia] ||= []);
    // «entre as 06h00 e as 07h00 vão realizar-se duas viagens em cada sentido» (na mesma frase ou à parte das horas do dia)
    const viagens = /\bentre as (\d{1,2})h(\d{2})? e as (\d{1,2})h(\d{2})?(?:(?!\bentre as\b)[^.;]){0,40}?\b(duas|tres|quatro|\d) viagens em cada sentido\b/.exec(frase);
    if (viagens) {
      const n = ({ duas: 2, tres: 3, quatro: 4 } as Record<string, number>)[viagens[5]] || Number(viagens[5]);
      const de = minutosDe(viagens[1], viagens[2]), ate = minutosDe(viagens[3], viagens[4]);
      if (n > 0 && ate > de) lista.push({ n: Math.round((ate - de) / n), de, ate });
    }
    const resto = viagens ? frase.replace(viagens[0], ' ') : frase;
    const h = /\bentre as (\d{1,2})h(\d{2})? e as (\d{1,2})h(\d{2})?/.exec(resto);
    if (h && !reg.horas) reg.horas = [minutosDe(h[1], h[2]), minutosDe(h[3], h[4])];
    const ini = /\b(?:inicia|comeca)\w*(?:-se)? as (\d{1,2})h(\d{2})?[^.;]{0,30}?\b(?:termina|acaba)\w* as (\d{1,2})h(\d{2})?/.exec(resto);
    if (ini) reg.horas = [minutosDe(ini[1], ini[2]), minutosDe(ini[3], ini[4])];
    const f = /\b(\d{1,2}) em \1 minutos\b/.exec(resto) || /\ba cada (\d{1,2}) minutos\b/.exec(resto);
    if (f) lista.push({ n: Number(f[1]) });
    // «a estação X estará encerrada neste dia, decorrendo o serviço do tronco comum entre a Senhora da Hora e Campanhã»
    const troco = /\bestacao [a-z .']{3,40}? (?:estara|esta|vai estar|fica|ficara) encerrada\b[^.;]{0,80}?\bentre (?:a |o )?([a-z][a-z .']{2,40}?) e (?:a |o )?([a-z][a-z .']{2,40}?)\s*(?=[.,;”"]|$)/.exec(frase);
    if (troco) reg.trocos = [...trocos.filter(([a]) => a !== troco[1]), [troco[1], troco[2]]];
  }
  const H = (min: number) => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
  for (const k of Object.keys(porDia)) {
    const reg = porDia[k], lista = faixas[k] || [];
    // uma frequência sem horas é o resto do dia, depois das faixas que têm horas
    const fimDasFaixas = Math.max(...lista.map((x) => x.ate ?? -1), reg.horas?.[0] ?? -1);
    const textos = lista.map((x) => (x.de !== undefined ? `${x.n} min (${H(x.de)}–${H(x.ate!)})` : reg.horas ? `${x.n} min (${H(fimDasFaixas)}–${H(reg.horas[1])})` : `${x.n} min`));
    if (textos.length) reg.frequencia = textos.join(' · ');
    if (!reg.horas && !reg.frequencia && !reg.trocos) delete porDia[k];
  }
  return { linhas: [...linhas], trocos, ...(Object.keys(porDia).length ? { porDia } : {}) };
}

/** O serviço que vale num dia: o que o aviso diz para esse dia manda sobre o geral */
export function servicoDoDia<T extends Pick<ServicoNaGreve, 'linhas' | 'trocos' | 'porDia'>>(s: T | undefined, dia: string | null | undefined): T | undefined {
  const d = s && dia ? s.porDia?.[dia] : undefined;
  return s && d ? { ...s, ...d } : s;
}

/** Dia de serviço de uma hora: as viagens até às 3h são do dia anterior */
export function diaDeServico(ms: number): string | null {
  const l = DateTime.fromMillis(ms, { zone: ZONA });
  return (l.hour < 3 ? l.minus({ days: 1 }) : l).toISODate();
}

/** «estará encerrado entre as 06h30 e as 19h00 do dia 31 de dezembro»: períodos sem serviço nenhum */
export function periodosEncerrados(texto: string, publicada: DateTime): Array<[string, string]> {
  const base = publicada.setZone(ZONA);
  const out: Array<[string, string]> = [];
  const re = new RegExp(`\\b(?:encerrad\\w*|sem servico|sem circulacao)\\b[^.;:]{0,30}?\\bentre as (\\d{1,2})h(\\d{2})? e as (\\d{1,2})h(\\d{2})? (?:do |de )?(?:dia )?(\\d{1,2}) de (${M})`, 'g');
  for (const m of semAc(texto).matchAll(re)) {
    const d = dataDe(m[5], m[6], base);
    const a = d.set({ hour: Number(m[1]), minute: Number(m[2] || 0) }), b = d.set({ hour: Number(m[3]) % 24, minute: Number(m[4] || 0) });
    if (a.isValid && b > a) out.push([a.toUTC().toISO()!, b.toUTC().toISO()!]);
  }
  return out;
}

/** Dias a seguir à greve em que o operador só prevê ajustes */
export function diasComAjustes(texto: string, publicada: DateTime, depoisDe: DateTime): string[] {
  const base = publicada.setZone(ZONA);
  const out = new Set<string>();
  for (const f of frasesDe(semAc(texto))) {
    const mes = /\bajustes\b/.test(f) ? new RegExp(`\\bde (${M})\\b`).exec(f) : null;
    if (!mes) continue;
    const juntar = (n: number) => {
      const d = dataDe(String(n), mes[1], base);
      if (d.isValid && d > depoisDe && d.diff(depoisDe, 'days').days <= 21) out.add(d.toISODate()!);
    };
    const resto = f.replace(/\bdias? (\d{1,2}) (?:de [a-z]+ )?ao? (?:dia )?(\d{1,2})\b/g, (_x, a, b) => { for (let n = Number(a); n <= Math.min(31, Number(b)); n++) juntar(n); return ' '; });
    for (const m of resto.matchAll(/\bdias? (\d{1,2})\b/g)) juntar(Number(m[1]));
  }
  return [...out].sort();
}

/**
 * «A Metro do Porto alertou esta terça-feira, 29 de dezembro, que…»: é o dia em que se falou, não um dia de greve. As frases de
 * «ajustes» também não anunciam greve. Recebe e devolve texto sem acentos.
 */
export function semDiaDaDeclaracao(t: string, base: DateTime): string {
  const re = new RegExp(`\\b(?:alert|anunci|diss|inform|comunic|revel|avis|divulg|adiant|confirm|indic|explic|afirm|garant|refer)\\w*\\b(?:(?!\\bgreve|\\bparalisac)[^.;:]){0,40}?\\b(?:esta |nesta |este |neste |hoje)[^.;:]{0,18}?,? ?0?${base.day} de ${MESES[base.month - 1]}\\b`, 'g');
  return frasesDe(t.replace(re, ' ')).filter((f) => !/\bajustes\b/.test(f)).join(' ');
}
