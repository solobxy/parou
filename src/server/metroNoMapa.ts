import { DateTime } from 'luxon';
import { getActiveServiceIds, getDatabase } from './db/gtfsDatabase';
import { viagensGemeas } from './viagensGemeas';
import { avisosEmMemoria } from './centralAlertsEngine';
import { corDaLinha } from '../data/coresOperadores';
import { tintaSobre } from './posicaoValida';
import { descodificarPolilinha } from '../utils/caminho';
import { prepararCaminho, projetar, type Caminho } from '../utils/trajetoNoCaminho';
import { fimDaGreveMs, inicioParaMetros } from './grevesPlaneador';
import type { CentralAlert } from '../types/alerts';
import type { PadraoMetro, RespostaMetroNoMapa } from '../types/metroNoMapa';

// Metro do Porto a andar no mapa, pelo horário (pedido do Dinis, 30/12/2026). O operador não publica a posição dos veículos: a app
// calcula onde cada metro vai entre duas estações e diz sempre que é uma estimativa. Para não mostrar o que não se sabe:
//  - o mesmo metro publicado como A e como F aparece uma vez (viagensGemeas.ts);
//  - com greve, interrupção, atrasos ou uma linha parada, os metros dessas linhas desaparecem do mapa enquanto o aviso durar;
//  - sem o desenho dos carris, ou se uma estação não encaixar nele, esse metro não se mostra.

const FEED = 'metro_porto';
const FUTURO_S = 25 * 60;
const LONGE_DO_CARRIL_M = 150;
const TIPOS_QUE_PARAM = new Set(['greve', 'interrupção', 'atraso significativo', 'linha suspensa', 'cancelamento', 'desvio', 'alteração de percurso']);

/** Linhas do Metro do Porto com um aviso a decorrer que muda o serviço. '*' = todas */
export function linhasComProblemas(avisos: CentralAlert[], agora: number): Set<string> {
  const s = new Set<string>();
  for (const a of avisos) {
    if (!/metro do porto/i.test(a.operador || '') || !TIPOS_QUE_PARAM.has(a.tipo) || a.status === 'Cancelado' || (a.status === 'Terminado' && (a.tipo !== 'greve' || a.encerrada_por))) continue;
    const vespera = a.vespera_desde ? Date.parse(a.vespera_desde) : NaN;
    const comeca = Date.parse(a.start_datetime);
    const ini = Math.min(a.tipo === 'greve' ? inicioParaMetros(comeca) : comeca, Number.isFinite(vespera) ? vespera : Infinity);
    const fim = a.end_datetime ? (a.tipo === 'greve' ? fimDaGreveMs(Date.parse(a.end_datetime)) : Date.parse(a.end_datetime)) : Infinity;
    if (!(ini <= agora && agora <= fim)) continue;
    const letras = (a.linhas || []).map((l) => /\b(BX|[A-H])\b/.exec(String(l).toUpperCase().replace(/^LINHA\s+/, ''))?.[1]).filter((x): x is string => Boolean(x));
    if (a.tipo === 'greve' || !letras.length) s.add('*');
    letras.forEach((l) => { s.add(l); if (l === 'B') s.add('BX'); });
  }
  return s;
}

interface Preparado { padroes: PadraoMetro[]; viagens: Array<{ id: string; p: number; h: number[] }> }
let doDia: { chave: string; db: unknown; valor: Preparado } | null = null;

function encaixar(c: Caminho, ps: Array<{ lat: number; lon: number }>): number[] | null {
  const metros: number[] = [];
  let de = 0;
  for (const p of ps) {
    const r = projetar(c, p, de);
    if (!(r.dist <= LONGE_DO_CARRIL_M)) return null;
    metros.push(Math.round(r.s));
    de = r.s;
  }
  return metros;
}

/** Os metros de um dia de serviço (hora em segundos desde a meia-noite do dia) */
function prepararDia(db: any, dia: DateTime): Preparado {
  const valor: Preparado = { padroes: [], viagens: [] };
  const servicos = [...getActiveServiceIds(FEED, dia.toFormat('yyyyLLdd'), dia.setLocale('en').toFormat('cccc').toLowerCase())];
  if (!servicos.length) return valor;
  const { inteiras } = viagensGemeas();
  const linhas = db.prepare(`SELECT t.trip_id AS t, t.route_id AS r, COALESCE(t.direction_id, 0) AS d, t.shape_id AS f, t.trip_headsign AS h, rt.route_short_name AS l, rt.route_color AS c,
      st.departure_secs AS s, s.stop_id AS id, s.stop_name AS n, s.stop_lat AS lat, s.stop_lon AS lon
    FROM trips t JOIN routes rt ON rt.route_id = t.route_id JOIN stop_times st ON st.trip_id = t.trip_id JOIN stops s ON s.stop_id = st.stop_id
    WHERE t.feed_id = ? AND t.service_id IN (${servicos.map(() => '?').join(',')}) ORDER BY t.trip_id, st.stop_sequence`).all(FEED, ...servicos) as Array<{ t: string; r: string; d: number; f: string | null; h: string; l: string; c: string; s: number | null; id: string; n: string; lat: number; lon: number }>;
  const viagens = new Map<string, typeof linhas>();
  for (const x of linhas) if (!inteiras.has(x.t)) { const v = viagens.get(x.t); if (v) v.push(x); else viagens.set(x.t, [x]); }
  const qForma = db.prepare('SELECT pontos FROM shapes WHERE shape_id = ?');
  const qOutra = db.prepare('SELECT DISTINCT shape_id AS f FROM trips WHERE route_id = ? AND COALESCE(direction_id, 0) = ? AND shape_id IS NOT NULL LIMIT 6');
  const padroes = new Map<string, number>();
  for (const [t, ps] of viagens) {
    if (ps.length < 2 || ps.some((x) => x.s === null)) continue;
    const chave = `${ps[0].r}|${ps[0].d}|${ps.map((x) => x.id).join(',')}`;
    let p = padroes.get(chave);
    if (p === undefined) {
      p = -1;
      const formas = [ps[0].f, ...(qOutra.all(ps[0].r, ps[0].d) as Array<{ f: string }>).map((x) => x.f)].filter((x): x is string => Boolean(x));
      for (const f of new Set(formas)) {
        const texto = (qForma.get(f) as { pontos?: string } | undefined)?.pontos;
        const c = texto ? prepararCaminho(descodificarPolilinha(texto)) : null;
        const metros = c && encaixar(c, ps);
        if (!metros) continue;
        const cor = corDaLinha({ operatorId: FEED, lineCode: ps[0].l, gtfsColor: ps[0].c } as any) || '#003DA5';
        valor.padroes.push({ linha: ps[0].l, cor, tinta: tintaSobre(cor), destino: ps[0].h, caminho: texto!, estacoes: ps.map((x) => x.n), metros });
        p = valor.padroes.length - 1;
        break;
      }
      padroes.set(chave, p);
    }
    if (p >= 0) valor.viagens.push({ id: t.replace(/^metro_porto:/, ''), p, h: ps.map((x) => Number(x.s)) });
  }
  return valor;
}

const guardados = new Map<string, Preparado>();

export function metroNoMapa(agoraMs = Date.now(), avisos: CentralAlert[] = avisosEmMemoria()): RespostaMetroNoMapa {
  const agora = Math.floor(agoraMs / 1000);
  const lis = DateTime.fromMillis(agoraMs, { zone: 'Europe/Lisbon' });
  const problemas = linhasComProblemas(avisos, agoraMs);
  const r: RespostaMetroNoMapa = { agora, base: agora, padroes: [], metros: [], ...(problemas.size ? { paradas: [...problemas] } : {}) };
  if (problemas.has('*')) return r;
  const db = getDatabase();
  if (doDia?.db !== db) { guardados.clear(); doDia = { chave: '', db, valor: { padroes: [], viagens: [] } }; }
  const usados = new Map<string, number>();
  // de madrugada ainda andam metros do dia anterior (25:10)
  for (const dia of lis.hour < 4 ? [lis.minus({ days: 1 }), lis] : [lis]) {
    const chave = dia.toISODate()!;
    let v = guardados.get(chave);
    if (!v) { v = prepararDia(db, dia.startOf('day')); if (guardados.size > 4) guardados.clear(); guardados.set(chave, v); }
    const meiaNoite = Math.floor(dia.startOf('day').set({ hour: 12 }).minus({ hours: 12 }).toSeconds());
    for (const m of v.viagens) {
      const ini = meiaNoite + m.h[0], fim = meiaNoite + m.h[m.h.length - 1];
      if (fim < agora - 60 || ini > agora + FUTURO_S || problemas.has(v.padroes[m.p].linha.toUpperCase())) continue;
      const k = `${chave}|${m.p}`;
      let p = usados.get(k);
      if (p === undefined) { p = r.padroes.push(v.padroes[m.p]) - 1; usados.set(k, p); }
      r.metros.push({ id: `${chave}:${m.id}`, p, h: m.h.map((x) => meiaNoite + x - agora) });
    }
  }
  return r;
}
