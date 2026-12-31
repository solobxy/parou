/**
 * O percurso que a página de uma linha mostra, em cada sentido.
 *
 * Era o da viagem com mais paragens. Se essa viagem fosse uma raridade (na ligação do Seixal, 2 barcos de sábado que passam no Barreiro; na
 * 2801 da Carris Metropolitana, 3 das 181 viagens), a página mostrava paragens onde quase nunca passa nada e escondia o percurso normal:
 * 310 dos 9020 sentidos a 31/12/2026. Agora fica o mais comprido só se os seus troços forem mesmo feitos por metade das viagens; senão, o
 * que melhor resume todas.
 */
export interface Padrao {
  paragens: string[];
  viagens: number;
  exemplo: string;
}

const trocos = (p: string[]): Set<string> => {
  const r = new Set<string>();
  for (let i = 1; i < p.length; i++) r.add(`${p[i - 1]}>${p[i]}`);
  return r;
};

export function escolherPercurso(padroes: Padrao[]): Padrao | undefined {
  const uteis = padroes.filter((p) => p.paragens.length > 0 && p.viagens > 0);
  if (uteis.length < 2) return uteis[0];
  const maisComprido = uteis.reduce((a, b) => (b.paragens.length > a.paragens.length || (b.paragens.length === a.paragens.length && b.viagens > a.viagens) ? b : a));

  const total = uteis.reduce((s, p) => s + p.viagens, 0);
  const feitos = new Map<string, number>();
  let soma = 0;
  const conjuntos = uteis.map((p) => {
    const t = trocos(p.paragens);
    for (const x of t) feitos.set(x, (feitos.get(x) || 0) + p.viagens);
    soma += p.viagens * t.size;
    return t;
  });
  const medir = (t: Set<string>) => {
    if (!t.size) return { uso: 0, nota: 0 };
    let s = 0;
    for (const x of t) s += feitos.get(x) || 0;
    const uso = s / total / t.size; // que parte das viagens faz, em média, cada troço deste percurso
    const resume = s / soma; // que parte dos troços feitos por todas as viagens está neste percurso
    return { uso, nota: (2 * uso * resume) / (uso + resume) };
  };
  const doComprido = medir(conjuntos[uteis.indexOf(maisComprido)]);
  if (doComprido.uso >= 0.5) return maisComprido;
  let melhor = maisComprido;
  let nota = doComprido.nota;
  uteis.forEach((p, i) => {
    const m = medir(conjuntos[i]);
    if (m.nota > nota || (m.nota === nota && p.viagens > melhor.viagens)) {
      melhor = p;
      nota = m.nota;
    }
  });
  return melhor;
}

type Base = { prepare(sql: string): { all(...a: any[]): unknown[]; get(...a: any[]): unknown } };

type Viagem = { trip_id: string; trip_headsign: string | null };

// Uma linha da Carris com 1500 viagens leva 60 a 125 ms (e mais de 1 s com o disco frio): calcula-se uma vez por base. A base nova é outra ligação.
const jaVistas = new WeakMap<object, Map<string, Viagem | undefined>>();

/** A viagem que serve de modelo ao percurso de um sentido da linha (o destino é o dela). */
export function viagemHabitual(db: Base, rota: string, sentido: number): Viagem | undefined {
  let m = jaVistas.get(db);
  if (!m) jaVistas.set(db, (m = new Map()));
  const chave = `${rota}|${sentido}`;
  if (m.has(chave)) return m.get(chave);
  const v = calcularViagemHabitual(db, rota, sentido);
  if (m.size > 15_000) m.clear();
  m.set(chave, v);
  return v;
}

function calcularViagemHabitual(db: Base, rota: string, sentido: number): Viagem | undefined {
  const linhas = db.prepare(`
    SELECT percurso, COUNT(*) AS viagens, MIN(trip_id) AS exemplo
    FROM (
      SELECT t.trip_id, group_concat(st.stop_id, '|' ORDER BY st.stop_sequence) AS percurso
      FROM trips t
      JOIN stop_times st ON t.trip_id = st.trip_id
      WHERE t.route_id = ? AND COALESCE(t.direction_id, 0) = ?
      GROUP BY t.trip_id
    )
    GROUP BY percurso
  `).all(rota, sentido) as Array<{ percurso: string; viagens: number; exemplo: string }>;
  const p = escolherPercurso(linhas.map((l) => ({ paragens: String(l.percurso || '').split('|').filter(Boolean), viagens: Number(l.viagens), exemplo: l.exemplo })));
  return p ? (db.prepare('SELECT trip_id, trip_headsign FROM trips WHERE trip_id = ?').get(p.exemplo) as Viagem | undefined) : undefined;
}
