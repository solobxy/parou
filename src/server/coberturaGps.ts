/**
 * Que parte das viagens de cada linha aparece em direto (GPS), medida nos dois últimos dias completos.
 *
 * Serve para não dizer «pode não passar» nas linhas em que quase nunca há sinal: a 603, a 605, a 706 e a 707 da STCP (5 a 16%) e as
 * 9xxx da UNIR em Gaia (0%). O que se viu está em atrasosMedidos.ts (uma leitura de 5 em 5 min); o que se devia ter visto é a
 * duração das viagens do horário. Corre por trás, aos bocados, para nunca parar o servidor.
 */
import { DateTime } from 'luxon';
import { getActiveServiceIds, getDatabase } from './db/gtfsDatabase';
import { amostrasPorLinha } from './atrasosMedidos';
import { definirCobertura } from './direto';

const ZONA = 'Europe/Lisbon';
const LEITURA_S = 300;
const respirar = () => new Promise<void>((r) => setTimeout(r, 15));

/** feed da base -> feed da app */
const FEEDS: Array<[string, string]> = [['stcp', 'stcp'], ['unirh', 'unir']];

export async function medirCobertura(hoje = DateTime.now().setZone(ZONA)): Promise<void> {
  for (const [feed, feedApp] of FEEDS) {
    const visto = new Map<string, number>(), devia = new Map<string, number>();
    for (const atras of [1, 2]) {
      const dia = hoje.minus({ days: atras }), ymd = dia.toFormat('yyyyMMdd');
      const amostras = amostrasPorLinha(feed, ymd);
      if (!amostras.size) continue; // servidor parado nesse dia: não conta
      const servicos = [...getActiveServiceIds(feed, ymd, dia.setLocale('en').toFormat('cccc').toLowerCase())];
      if (!servicos.length) continue;
      const db = getDatabase();
      const viagens = db.prepare(`SELECT trip_id AS t, route_id AS r FROM trips WHERE feed_id = ? AND service_id IN (${servicos.map(() => '?').join(',')})`).all(feed, ...servicos) as Array<{ t: string; r: string }>;
      for (let i = 0; i < viagens.length; i += 100) {
        const lote = viagens.slice(i, i + 100), linha = new Map(lote.map((v) => [v.t, v.r]));
        const horas = db.prepare(`SELECT trip_id AS t, MAX(arrival_secs) - MIN(departure_secs) AS d FROM stop_times WHERE trip_id IN (${lote.map(() => '?').join(',')}) GROUP BY trip_id`).all(...lote.map((v) => v.t)) as Array<{ t: string; d: number }>;
        for (const h of horas) { const l = linha.get(h.t)!; devia.set(l, (devia.get(l) || 0) + Math.max(0, h.d) / LEITURA_S); }
        await respirar();
      }
      for (const [l, n] of amostras) visto.set(l, (visto.get(l) || 0) + n);
    }
    if (!devia.size) continue;
    const cobertura = new Map<string, number>();
    for (const [l, d] of devia) if (d >= 4) cobertura.set(l.replace(/^[a-z_]+:/, ''), (visto.get(l) || 0) / d);
    definirCobertura(feedApp, cobertura);
    console.log(`[GPS] ${feedApp}: ${[...cobertura.values()].filter((c) => c < 0.2).length} de ${cobertura.size} linhas quase nunca dão sinal`);
  }
}

export function iniciarCoberturaGps(): void {
  const correr = () => { medirCobertura().catch((e) => console.warn('[GPS] cobertura:', e?.message || e)); };
  setTimeout(correr, 120_000).unref?.();
  setInterval(correr, 12 * 3600_000).unref?.();
}
