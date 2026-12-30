// Avisos que só valem a certas horas de certos dias: «nos dias 1, 5, 6 de dezembro e 3 de janeiro, entre as 17h00 e as 20h00», «aos sábados
// e aos domingos, entre as 09h00 e as 19h00», «este desvio será realizado entre as 09:00 e as 24:00». Antes o aviso ficava «ativo» do
// primeiro ao último dia, 24 horas por dia, e as partidas dessas linhas vinham marcadas com desvio a todas as horas.
import { DateTime } from 'luxon';
import { diasCitadosNoTexto, intervaloDoTexto } from './avisosOperadores';

export type Janela = [string, string];
const semAc = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');
const TIPOS = new Set(['desvio', 'alteração de percurso', 'obras', 'interrupção', 'cancelamento', 'linha suspensa', 'paragem encerrada']);
const RE_HORAS = /\b(?:entre\s+as|das)\s+(\d{1,2})(?:\s*[h:]\s*(\d{2})?)?\s*(?:horas)?\s*(?:e\s+as|ate\s+as|as)\s+(\d{1,2})\s*[h:]\s*(\d{2})?/g;
/** O texto à volta fala do desvio ou do corte (e não, por exemplo, do horário de uma bilheteira) */
const RE_CORTE = /desvio|percurso|corte|cortad|condicion|interdi|encerr|interromp|interrup|alterad|suprimid|desativad/;

/** Dias da semana escritos no aviso (1 = segunda … 7 = domingo), ou null */
function diasDaSemana(t: string): Set<number> | null {
  const s = new Set<number>();
  if (/dias uteis|segunda(?:-feira)? a sexta/.test(t)) [1, 2, 3, 4, 5].forEach((d) => s.add(d));
  if (/fins? de semana/.test(t)) [6, 7].forEach((d) => s.add(d));
  if (/\b(?:aos?|todos os)\s+(?:sabados?)|\bsabados\b/.test(t)) s.add(6);
  if (/\b(?:aos?|todos os)\s+domingos?|\bdomingos\b/.test(t)) s.add(7);
  return s.size ? s : null;
}

/**
 * Períodos em que o aviso vale mesmo, dentro de [inicio, fim], ou null quando vale o tempo todo (ou não se percebe).
 * Se o aviso citar um dia sem horas ao lado, não se arrisca: fica o período inteiro.
 */
export function janelasDoAviso(texto: string, inicioMs: number, fimMs: number): Janela[] | null {
  if (!Number.isFinite(inicioMs) || !Number.isFinite(fimMs) || fimMs - inicioMs <= 31 * 3600_000 || fimMs - inicioMs > 200 * 86400_000) return null;
  const zona = { zone: 'Europe/Lisbon' };
  const inicio = DateTime.fromMillis(inicioMs, zona), fim = DateTime.fromMillis(fimMs, zona);
  const t = semAc(texto).slice(0, 1500);
  // «todo o dia», ou horas abertas («a partir das 21h50») noutros dias: as que se leem não chegam
  if (/todo o dia|dia inteiro|24 horas/.test(t) || /\b(?:a partir das?|depois das?|apos as?|antes das?|ate as?)\s+\d{1,2}\s*(?:[h:]|horas)/.test(t.replace(RE_HORAS, ' '))) return null;
  const todos: DateTime[] = [];
  for (let d = inicio.startOf('day'); d < fim; d = d.plus({ days: 1 })) todos.push(d);
  const pares = new Map<string, [number, number]>();
  const cobertos = new Set<string>();
  let anterior = 0;
  for (const m of t.matchAll(RE_HORAS)) {
    const i = m.index || 0;
    // só a frase das horas («Desvio. A bilheteira funciona das 9h às 17h» não diz as horas do desvio); «R.» e «Av.» não acabam frases
    const antes = t.slice(Math.max(anterior, i - 220), i).split(/(?<=[a-z0-9)]{5})\s*[.;]\s/).pop() || '';
    anterior = i + m[0].length;
    const h1 = Number(m[1]), h2 = Number(m[3]);
    if (h1 > 23 || h2 > 24) continue;
    const semana = diasDaSemana(antes);
    const intervalo = intervaloDoTexto(antes, inicio);
    const citados = diasCitadosNoTexto(antes, inicio).filter((d) => d >= inicio.startOf('day') && d <= fim);
    let dias: DateTime[];
    if (semana) dias = todos.filter((d) => semana.has(d.weekday));
    else if (intervalo) dias = todos.filter((d) => d >= intervalo.de.startOf('day') && d <= intervalo.ate.endOf('day'));
    else if (citados.length && !/a partir d[eo]/.test(antes)) dias = citados;
    else if (RE_CORTE.test(antes) || RE_CORTE.test(t.slice(anterior, anterior + 60)) || citados.length) dias = todos;
    else continue;
    citados.forEach((d) => cobertos.add(d.toISODate()!));
    for (const d of dias) {
      cobertos.add(d.toISODate()!);
      const a = d.set({ hour: h1, minute: Number(m[2] || 0) });
      let b = h2 === 24 ? d.plus({ days: 1 }).startOf('day') : d.set({ hour: h2, minute: Number(m[4] || 0) });
      if (b <= a) b = b.plus({ days: 1 });
      pares.set(`${a.toMillis()}-${b.toMillis()}`, [a.toMillis(), b.toMillis()]);
    }
  }
  if (!pares.size) return null;
  // um dia do aviso sem horas ao lado: não se sabe, vale o período inteiro
  const porCobrir = diasCitadosNoTexto(t, inicio).filter((d) => d > inicio.startOf('day') && d < fim && !cobertos.has(d.toISODate()!));
  if (porCobrir.length) return null;
  const lista = [...pares.values()].filter(([a, b]) => b > inicioMs && a < fimMs + 86400_000).sort((x, y) => x[0] - y[0]);
  return lista.length ? lista.map(([a, b]) => [new Date(a).toISOString(), new Date(b).toISOString()]) : null;
}

export interface AvisoComJanelas { tipo?: string; título?: string; descrição?: string; start_datetime: string; end_datetime?: string | null; janelas?: Janela[]; periodo_inteiro?: Janela; status?: string }

/** Lê as horas do aviso (uma vez por leitura das fontes). O período inteiro fica guardado: o início e o fim passam a ser os da vez atual */
export function lerJanelas(a: AvisoComJanelas): void {
  if (!TIPOS.has(String(a.tipo)) || !a.end_datetime) return;
  const jaAplicada = a.periodo_inteiro && a.janelas?.some((j) => j[0] === a.start_datetime && j[1] === a.end_datetime);
  const [de, ate] = jaAplicada ? a.periodo_inteiro! : [a.start_datetime, a.end_datetime];
  const janelas = janelasDoAviso(`${a.título || ''}. ${a.descrição || ''}`, Date.parse(de), Date.parse(ate));
  if (janelas) { a.janelas = janelas; a.periodo_inteiro = [de, ate]; } else { delete a.janelas; delete a.periodo_inteiro; }
}

/** Põe o início e o fim da vez que está a decorrer ou da próxima (ou da última, se já passaram todas) */
export function aplicarJanelaAtual(a: AvisoComJanelas, agoraMs: number): void {
  if (!a.janelas?.length) return;
  const j = a.janelas.find((x) => Date.parse(x[1]) > agoraMs) || a.janelas[a.janelas.length - 1];
  a.start_datetime = j[0]; a.end_datetime = j[1];
}
