/**
 * Agrupa só o mesmo poste, de operadores diferentes, no mesmo sentido.
 * Os dois lados da rua ficam sempre separados; o mesmo operador nunca se junta.
 */
import { getDatabase, registerCacheClearCallback } from './db/gtfsDatabase';

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeStopName(name: string): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(estacao|estação|estacao de|estação de|paragem|terminal|cais|apeadeiro|interface|metro|gare|gare do|gare da)\b/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function areNamesSimilar(nameA: string, nameB: string): boolean {
  const normA = normalizeStopName(nameA);
  const normB = normalizeStopName(nameB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.includes(normB) || normB.includes(normA)) return true;
  const wordsA = new Set(normA.split(' ').filter((w) => w.length > 2));
  const wordsB = new Set(normB.split(' ').filter((w) => w.length > 2));
  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection++;
  }
  const minWords = Math.min(wordsA.size, wordsB.size);
  return minWords > 0 && intersection / minWords >= 0.75;
}

export interface ParagemAgrupavel {
  stop_id: string;
  feed_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
  mode: string;
  bearingDeg?: number | null;
}

const HUBS_MULTI_CAIS = [
  'aliados',
  'trindade',
  'bolhao',
  'casa da musica',
  'hospital sao joao',
  'hospital s joao',
  'campanha',
  'marques de pombal',
  'marques pombal',
  'campo grande',
  'cais do sodre',
];

const rumosCache = new Map<string, number | null>();
registerCacheClearCallback(() => rumosCache.clear());

export function limparCacheRumos(): void {
  rumosCache.clear();
}

export function diferencaAngularDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function rumoEntre(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p = Math.PI / 180;
  const phi1 = lat1 * p;
  const phi2 = lat2 * p;
  const dLon = (lon2 - lon1) * p;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

export function mediaCircularDeg(angs: number[]): number | null {
  if (!angs.length) return null;
  let x = 0;
  let y = 0;
  for (const a of angs) {
    const r = (a * Math.PI) / 180;
    x += Math.cos(r);
    y += Math.sin(r);
  }
  if (Math.hypot(x, y) < 0.25) return null;
  let deg = (Math.atan2(y, x) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg;
}

function nomeHubNormalizado(name: string): string {
  return normalizeStopName(name)
    .replace(/\b(av|avenida|r|rua|lg|largo|praca|pc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Interfaces com vários cais: cada cais fica um pino próprio. */
export function eHubMultiCais(name: string): boolean {
  const n = nomeHubNormalizado(name);
  if (!n) return false;
  for (const hub of HUBS_MULTI_CAIS) {
    if (n === hub || n.startsWith(`${hub} `) || n.endsWith(` ${hub}`) || n.includes(` ${hub} `)) return true;
    if (hub === 'aliados' && (n === 'aliados' || n.endsWith(' aliados') || n.startsWith('aliados '))) return true;
    if (hub === 'casa da musica' && n.includes('casa da musica')) return true;
    if ((hub === 'hospital sao joao' || hub === 'hospital s joao') && /hospital s(ao)? joao/.test(n)) return true;
    if (hub === 'bolhao' && (n === 'bolhao' || n.startsWith('bolhao ') || n.includes(' bolhao'))) return true;
    if (hub === 'campo grande' && (n === 'campo grande' || n.startsWith('campo grande '))) return true;
    if (hub === 'cais do sodre' && n.includes('cais do sodre')) return true;
    if (hub === 'campanha' && n === 'campanha') return true;
    if (hub === 'trindade' && n === 'trindade') return true;
    if ((hub === 'marques de pombal' || hub === 'marques pombal') && /marques (de )?pombal/.test(n)) return true;
  }
  return false;
}

export function podeFundirMesmoPoste(a: ParagemAgrupavel, b: ParagemAgrupavel): boolean {
  if (!a || !b) return false;
  if (a.stop_id === b.stop_id) return false;
  if (a.feed_id === b.feed_id) return false;
  if (a.mode !== b.mode) return false;
  if (eHubMultiCais(a.stop_name) || eHubMultiCais(b.stop_name)) return false;

  const dist = calculateDistanceMeters(a.stop_lat, a.stop_lon, b.stop_lat, b.stop_lon);
  const rumoA = a.bearingDeg;
  const rumoB = b.bearingDeg;
  const ambosRumos = rumoA != null && Number.isFinite(rumoA) && rumoB != null && Number.isFinite(rumoB);

  if (ambosRumos) {
    if (diferencaAngularDeg(rumoA as number, rumoB as number) > 60) return false;
    if (dist <= 10) return true;
    if (dist <= 18 && areNamesSimilar(a.stop_name, b.stop_name)) return true;
    return false;
  }

  return dist <= 8 && areNamesSimilar(a.stop_name, b.stop_name);
}

function mediaCircularOuNulo(valores: Array<number | null | undefined>): number | undefined {
  const nums = valores.filter((v): v is number => v != null && Number.isFinite(v));
  const m = mediaCircularDeg(nums);
  return m == null ? undefined : m;
}

/**
 * Agrupa paragens sem parent_station: só o mesmo poste, operadores diferentes, mesmo sentido.
 * Devolve grupos (cada grupo é uma lista de índices em `paragens`).
 */
/** Só estas paragens precisam de rumo: há outro operador a menos de 18 m. */
export function idsParaCalcularRumo(paragens: Array<{ stop_id: string; feed_id: string; stop_lat: number; stop_lon: number }>): string[] {
  const cell = (lat: number, lon: number) => `${Math.floor(lat * 2000)}_${Math.floor(lon * 2000)}`;
  const grelha = new Map<string, number[]>();
  paragens.forEach((p, i) => {
    const k = cell(p.stop_lat, p.stop_lon);
    const lista = grelha.get(k);
    if (lista) lista.push(i);
    else grelha.set(k, [i]);
  });
  const ids = new Set<string>();
  for (let i = 0; i < paragens.length; i++) {
    const a = paragens[i];
    const baseLat = Math.floor(a.stop_lat * 2000);
    const baseLon = Math.floor(a.stop_lon * 2000);
    for (let dLat = -1; dLat <= 1; dLat++) {
      for (let dLon = -1; dLon <= 1; dLon++) {
        const viz = grelha.get(`${baseLat + dLat}_${baseLon + dLon}`);
        if (!viz) continue;
        for (const j of viz) {
          if (j === i) continue;
          const b = paragens[j];
          if (a.feed_id === b.feed_id) continue;
          if (calculateDistanceMeters(a.stop_lat, a.stop_lon, b.stop_lat, b.stop_lon) <= 18) {
            ids.add(a.stop_id);
            ids.add(b.stop_id);
          }
        }
      }
    }
  }
  return Array.from(ids);
}

export function agruparMesmoPoste(paragens: ParagemAgrupavel[]): number[][] {
  const n = paragens.length;
  const pai = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (pai[i] === i ? i : (pai[i] = find(pai[i])));
  const unir = (i: number, j: number) => {
    const a = find(i);
    const b = find(j);
    if (a !== b) pai[b] = a;
  };

  const cell = (lat: number, lon: number) => `${Math.floor(lat * 2000)}_${Math.floor(lon * 2000)}`;
  const grelha = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = cell(paragens[i].stop_lat, paragens[i].stop_lon);
    const lista = grelha.get(k);
    if (lista) lista.push(i);
    else grelha.set(k, [i]);
  }

  for (let i = 0; i < n; i++) {
    const a = paragens[i];
    const baseLat = Math.floor(a.stop_lat * 2000);
    const baseLon = Math.floor(a.stop_lon * 2000);
    for (let dLat = -1; dLat <= 1; dLat++) {
      for (let dLon = -1; dLon <= 1; dLon++) {
        const vizinhos = grelha.get(`${baseLat + dLat}_${baseLon + dLon}`);
        if (!vizinhos) continue;
        for (const j of vizinhos) {
          if (j <= i) continue;
          if (podeFundirMesmoPoste(a, paragens[j])) unir(i, j);
        }
      }
    }
  }

  const grupos = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const g = grupos.get(r);
    if (g) g.push(i);
    else grupos.set(r, [i]);
  }
  return Array.from(grupos.values());
}

export function rumoDoGrupo(membros: ParagemAgrupavel[]): number | undefined {
  return mediaCircularOuNulo(membros.map((m) => m.bearingDeg));
}

function empurrarAngulo(mapa: Map<string, number[]>, id: string, ang: number) {
  const lista = mapa.get(id);
  if (lista) lista.push(ang);
  else mapa.set(id, [ang]);
}

function rumosDeStopTimes(ids: string[]): Map<string, number[]> {
  const saida = new Map<string, number[]>();
  if (!ids.length) return saida;
  let db: ReturnType<typeof getDatabase>;
  try { db = getDatabase(); } catch { return saida; }

  const porId = new Map<string, { lat: number; lon: number }>();
  try {
    const ph = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT stop_id, stop_lat, stop_lon FROM stops WHERE stop_id IN (${ph})`).all(...ids) as Array<{ stop_id: string; stop_lat: number; stop_lon: number }>;
    for (const r of rows) porId.set(r.stop_id, { lat: r.stop_lat, lon: r.stop_lon });
  } catch { return saida; }

  for (const id of ids) {
    const aqui = porId.get(id);
    if (!aqui) continue;
    let trips: Array<{ trip_id: string; stop_sequence: number }> = [];
    try {
      trips = db.prepare('SELECT trip_id, stop_sequence FROM stop_times WHERE stop_id = ? LIMIT 8').all(id) as Array<{ trip_id: string; stop_sequence: number }>;
    } catch { continue; }
    for (const t of trips) {
      try {
        const next = db.prepare(`
          SELECT s.stop_lat AS lat, s.stop_lon AS lon
          FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
          WHERE st.trip_id = ? AND st.stop_sequence = ?
        `).get(t.trip_id, t.stop_sequence + 1) as { lat: number; lon: number } | undefined;
        if (next && Number.isFinite(next.lat) && Number.isFinite(next.lon)) {
          empurrarAngulo(saida, id, rumoEntre(aqui.lat, aqui.lon, next.lat, next.lon));
          continue;
        }
        const prev = db.prepare(`
          SELECT s.stop_lat AS lat, s.stop_lon AS lon
          FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
          WHERE st.trip_id = ? AND st.stop_sequence = ?
        `).get(t.trip_id, t.stop_sequence - 1) as { lat: number; lon: number } | undefined;
        if (prev && Number.isFinite(prev.lat) && Number.isFinite(prev.lon)) {
          empurrarAngulo(saida, id, rumoEntre(prev.lat, prev.lon, aqui.lat, aqui.lon));
        }
      } catch { /* viagem incompleta */ }
    }
  }
  return saida;
}

function rumosDeStopRoutes(ids: string[]): Map<string, number[]> {
  const saida = new Map<string, number[]>();
  if (!ids.length) return saida;
  let db: ReturnType<typeof getDatabase>;
  try { db = getDatabase(); } catch { return saida; }
  try {
    db.prepare('SELECT 1 FROM stop_routes LIMIT 1').get();
  } catch { return saida; }

  for (const id of ids) {
    let rows: Array<{ route_id: string; direction_id: number; stop_sequence: number }> = [];
    try {
      rows = db.prepare('SELECT route_id, direction_id, stop_sequence FROM stop_routes WHERE stop_id = ? LIMIT 8').all(id) as Array<{ route_id: string; direction_id: number; stop_sequence: number }>;
    } catch { continue; }
    const aqui = db.prepare('SELECT stop_lat, stop_lon FROM stops WHERE stop_id = ?').get(id) as { stop_lat: number; stop_lon: number } | undefined;
    if (!aqui) continue;
    for (const r of rows) {
      try {
        const next = db.prepare(`
          SELECT s.stop_lat AS lat, s.stop_lon AS lon
          FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
          WHERE sr.route_id = ? AND sr.direction_id = ? AND sr.stop_sequence = ?
        `).get(r.route_id, r.direction_id, r.stop_sequence + 1) as { lat: number; lon: number } | undefined;
        if (next && Number.isFinite(next.lat) && Number.isFinite(next.lon)) {
          empurrarAngulo(saida, id, rumoEntre(aqui.stop_lat, aqui.stop_lon, next.lat, next.lon));
          continue;
        }
        const prev = db.prepare(`
          SELECT s.stop_lat AS lat, s.stop_lon AS lon
          FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
          WHERE sr.route_id = ? AND sr.direction_id = ? AND sr.stop_sequence = ?
        `).get(r.route_id, r.direction_id, r.stop_sequence - 1) as { lat: number; lon: number } | undefined;
        if (prev && Number.isFinite(prev.lat) && Number.isFinite(prev.lon)) {
          empurrarAngulo(saida, id, rumoEntre(prev.lat, prev.lon, aqui.stop_lat, aqui.stop_lon));
        }
      } catch { /* rota incompleta */ }
    }
  }
  return saida;
}

/** Rumo de viagem (0–360°) a partir das paragens vizinhas no horário; fica em memória. */
export function obterRumosParagens(stopIds: string[]): Map<string, number> {
  const resultado = new Map<string, number>();
  const emFalta: string[] = [];
  for (const id of stopIds) {
    if (!id) continue;
    if (rumosCache.has(id)) {
      const v = rumosCache.get(id);
      if (v != null) resultado.set(id, v);
    } else {
      emFalta.push(id);
    }
  }
  if (!emFalta.length) return resultado;

  const deTimes = rumosDeStopTimes(emFalta);
  const semTimes = emFalta.filter((id) => !deTimes.has(id));
  const deRoutes = rumosDeStopRoutes(semTimes);

  for (const id of emFalta) {
    const angs = deTimes.get(id) || deRoutes.get(id) || [];
    const media = mediaCircularDeg(angs);
    rumosCache.set(id, media);
    if (media != null) resultado.set(id, media);
  }
  return resultado;
}

export function obterRumoParagem(stopId: string): number | undefined {
  return obterRumosParagens([stopId]).get(stopId);
}
