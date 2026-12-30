import { DateTime } from 'luxon';
import { getActiveServiceIds, getDatabase } from './db/gtfsDatabase';

// Um só veículo que o operador publica como duas viagens de linhas diferentes.
//
// Metro do Porto: o horário oficial dá a F «Fânzeres – Senhora da Hora» e uma A «Estádio do Dragão – Senhor de Matosinhos» com as
// mesmas horas em todas as estações comuns (331 de 331 viagens da F, 30/12/2026). Na linha só passa um metro: o que vem de Fânzeres
// segue até Senhor de Matosinhos. A app mostrava dois, e o de Fânzeres a acabar cedo demais. Mostra-se o que faz o caminho todo (F);
// a A fica só onde a F não chega e nas viagens em que não há F. A base nova já traz a F prolongada (metro_f.py, parou-dados).

interface Par { feed: string; principal: string; gemea: string }
const PARES: Par[] = [{ feed: 'metro_porto', principal: 'metro_porto:F', gemea: 'metro_porto:A' }];
const TOLERANCIA_S = 60;
const MINIMO_COMUNS = 8;

export interface Viagem { id: string; servico: string; sentido: number; destino: string; paragens: Array<{ id: string; s: number }> }
export interface Gemeas {
  /** viagem gémea → paragens onde a principal passa à mesma hora */
  cobertas: Map<string, Set<string>>;
  /** gémeas que a principal cobre do princípio ao fim */
  inteiras: Set<string>;
  /** viagem principal que no horário acaba antes do sítio para onde vai → destino verdadeiro */
  destino: Map<string, string>;
}

const vazio = (): Gemeas => ({ cobertas: new Map(), inteiras: new Set(), destino: new Map() });

/** `mesmosDias(a, b)`: a gémea do serviço b anda em todos os dias em que anda o serviço a */
export function emparelhar(principais: Viagem[], gemeas: Viagem[], mesmosDias: (a: string, b: string) => boolean): Gemeas {
  const r = vazio();
  for (const p of principais) {
    const horas = new Map(p.paragens.map((x) => [x.id, x.s]));
    for (const g of gemeas) {
      if (g.sentido !== p.sentido || r.cobertas.has(g.id) || !mesmosDias(p.servico, g.servico)) continue;
      const comuns = g.paragens.filter((x) => horas.has(x.id));
      if (comuns.length < MINIMO_COMUNS || comuns.some((x) => Math.abs(x.s - horas.get(x.id)!) > TOLERANCIA_S)) continue;
      const fim = p.paragens[p.paragens.length - 1].id;
      const i = g.paragens.findIndex((x) => x.id === fim);
      const segue = i >= 0 && i < g.paragens.length - 1;
      if (segue) r.destino.set(p.id, g.destino);
      // na última paragem da principal quem mostra a partida é a gémea (no horário a principal acaba ali)
      r.cobertas.set(g.id, new Set(comuns.map((x) => x.id).filter((id) => !(segue && id === fim))));
      if (comuns.length === g.paragens.length) r.inteiras.add(g.id);
      break;
    }
  }
  return r;
}

// guarda-se por dia e por base aberta (a base nova abre outra ligação); este módulo e o gtfsDatabase importam-se um ao outro, por
// isso nada aqui corre ao carregar o módulo
let guardado: { dia: string; db: unknown; valor: Gemeas } | null = null;

function lerViagens(db: any, feed: string, rota: string): Viagem[] {
  const m = new Map<string, Viagem>();
  for (const r of db.prepare(`SELECT t.trip_id AS t, t.service_id AS sv, COALESCE(t.direction_id, 0) AS d, t.trip_headsign AS h, st.stop_id AS p, st.departure_secs AS s
      FROM trips t JOIN stop_times st ON st.trip_id = t.trip_id WHERE t.feed_id = ? AND t.route_id = ? ORDER BY t.trip_id, st.stop_sequence`).all(feed, rota) as Array<{ t: string; sv: string; d: number; h: string | null; p: string; s: number | null }>) {
    let v = m.get(r.t);
    if (!v) { v = { id: r.t, servico: String(r.sv), sentido: Number(r.d), destino: String(r.h || '').trim(), paragens: [] }; m.set(r.t, v); }
    if (r.s !== null) v.paragens.push({ id: r.p, s: Number(r.s) });
  }
  return [...m.values()].filter((v) => v.paragens.length > 1);
}

export function viagensGemeas(): Gemeas {
  const hoje = DateTime.now().setZone('Europe/Lisbon').startOf('day');
  const dia = hoje.toISODate() || '';
  const valor = vazio();
  try {
    const db = getDatabase();
    if (guardado?.dia === dia && guardado.db === db) return guardado.valor;
    for (const par of PARES) {
      const principais = lerViagens(db, par.feed, par.principal);
      const gemeas = principais.length ? lerViagens(db, par.feed, par.gemea) : [];
      if (!gemeas.length) continue;
      const dias = new Map<string, Set<string>>();
      for (let i = -1; i <= 14; i++) {
        const d = hoje.plus({ days: i });
        for (const s of getActiveServiceIds(par.feed, d.toFormat('yyyyLLdd'), d.setLocale('en').toFormat('cccc').toLowerCase())) {
          if (!dias.has(s)) dias.set(s, new Set());
          dias.get(s)!.add(d.toFormat('yyyyLLdd'));
        }
      }
      const r = emparelhar(principais, gemeas, (a, b) => {
        const da = dias.get(a), dbb = dias.get(b);
        return Boolean(da?.size && dbb && [...da].every((x) => dbb.has(x)));
      });
      for (const [k, v] of r.cobertas) valor.cobertas.set(k, v);
      for (const k of r.inteiras) valor.inteiras.add(k);
      for (const [k, v] of r.destino) valor.destino.set(k, v);
    }
    guardado = { dia, db, valor };
  } catch (e: any) {
    console.warn('[Gémeas] não deu para ler:', e?.message || e);
  }
  return valor;
}

/** Tira as passagens em que o mesmo veículo já aparece pela viagem principal e põe o destino verdadeiro nas que o horário corta */
export function semGemeas<T extends { trip_id: string; stop_id: string; feed_id: string; trip_headsign?: string | null }>(linhas: T[]): T[] {
  if (!linhas.length || !PARES.some((p) => linhas[0].feed_id === p.feed)) return linhas;
  const g = viagensGemeas();
  if (!g.cobertas.size) return linhas;
  return linhas.filter((l) => !g.cobertas.get(l.trip_id)?.has(l.stop_id))
    .map((l) => { const d = g.destino.get(l.trip_id); return d ? { ...l, trip_headsign: d } : l; });
}
