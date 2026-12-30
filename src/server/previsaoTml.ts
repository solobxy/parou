import type { ViagemTub } from './tubTempoReal';

// As previsões da plataforma GO da TML (Carris Metropolitana, UNIR, Horários do Funchal, SIGA, CAM…) chegam cedo demais: contam com o
// autocarro a andar sem as demoras das paragens e do trânsito. Medido a 30/12/2026, das 14:00 às 14:35, comparando cada previsão com a
// hora a que o autocarro passou: a 10–20 minutos de distância erravam por mais de 3 minutos, quase sempre para cedo, em 62% dos casos na
// CM, 53% na UNIR, 76% na SIGA e 94% no Funchal. Nos últimos 5 minutos acertam.
//
// O que se faz: quanto mais longe vem o autocarro, mais conta o horário somado ao atraso que ele leva agora (metade, a partir dos 10
// minutos). Com os mesmos dados esses erros passam para 40%, 42%, 49% e 66%, e a mais de 20 minutos de 86% para 57% na CM. Nunca se diz
// que vem mais cedo do que o operador diz. Não chega a acertar sempre: um autocarro a 15 minutos ainda pode apanhar trânsito.

/** Só se corrige com o autocarro já perto de uma paragem (s): é daí que se tira o atraso que leva */
const PERTO_S = 240;
const PESO_MAXIMO = 0.5;
/** A partir de quantos minutos de distância se começa a corrigir, e a partir de quantos se corrige tudo */
export interface Rampa { comeca: number; cheia: number; /** até quanto conta o horário (0,5 se não se disser) */ peso?: number }
const RAMPA: Rampa = { comeca: 3, cheia: 10 };
/** As da UNIR acertam até mais longe (1 min de mediana entre os 5 e os 10 minutos). Medido outra vez à hora de ponta (30/12, 17:47 às
 *  18:14): com { 5, 12 } e metade do horário, 15% das previsões a 10–20 min passavam a chegar mais de 2 minutos tarde demais, e quem confia
 *  nelas perde o autocarro. Assim são 4%, com os mesmos acertos. */
export const RAMPA_UNIR: Rampa = { comeca: 8, cheia: 16, peso: 0.35 };
/** SIGA Rodoeste e CAM, pela mesma razão (tarde demais: 20% → 9% e 11% → 4%) */
export const RAMPA_MADEIRA: Rampa = { comeca: 4, cheia: 12, peso: 0.35 };

/** Muda as horas previstas da viagem (chegada, partida e atraso). Devolve quantas paragens mudaram. */
export function corrigirPrevisoes(v: ViagemTub, horaDoFicheiro: number, rampa: Rampa = RAMPA): number {
  if (v.cancelada || v.paragens.length < 2 || !horaDoFicheiro) return 0;
  const ps = [...v.paragens].filter((p) => !p.saltada && (p.chegada || p.partida)).sort((a, b) => a.sequencia - b.sequencia);
  if (ps.length < 2) return 0;
  const hora = (p: ViagemTub['paragens'][number]) => (p.chegada ?? p.partida) as number;
  const atraso = (p: ViagemTub['paragens'][number]) => p.atrasoChegada ?? p.atrasoPartida ?? p.atraso;
  const primeira = ps[0], a0 = atraso(primeira);
  if (a0 === undefined || hora(primeira) - horaDoFicheiro > PERTO_S) return 0;
  // parado na origem não sai antes da hora
  const leva = primeira.sequencia <= 1 ? Math.max(0, a0) : a0;
  let anterior = hora(primeira), n = 0;
  for (const p of ps.slice(1)) {
    const eta = hora(p), a = atraso(p);
    let nova = eta, corrige = false;
    if (a !== undefined) {
      const min = (eta - horaDoFicheiro) / 60;
      const peso = (rampa.peso ?? PESO_MAXIMO) * Math.max(0, Math.min(1, (min - rampa.comeca) / (rampa.cheia - rampa.comeca)));
      corrige = peso > 0;
      nova = Math.round(eta + peso * (eta - a + leva - eta));
    }
    // perto, a previsão do operador fica como está, mesmo que ponha uma paragem antes da anterior
    nova = corrige ? Math.max(nova, eta, anterior) : eta;
    const mais = nova - eta;
    if (mais > 0) {
      if (p.chegada) p.chegada += mais;
      if (p.partida) p.partida += mais;
      if (p.atraso !== undefined) p.atraso += mais;
      if (p.atrasoChegada !== undefined) p.atrasoChegada += mais;
      if (p.atrasoPartida !== undefined) p.atrasoPartida += mais;
      (p as { corrigida?: number }).corrigida = mais;
      n++;
    }
    anterior = nova;
  }
  return n;
}

/** Quantos segundos se somaram à previsão do operador nesta paragem desta viagem */
export function correcaoNaParagem(v: ViagemTub | undefined, seq: number): number {
  const p = v?.paragens.find((x) => x.sequencia === seq) as { corrigida?: number } | undefined;
  return p?.corrigida ?? 0;
}

// ---------------------------------------------------------------------------------- os outros operadores do mesmo ficheiro
/** Agência na plataforma → operador na base, e como passar do código da viagem do ficheiro para o da base (sem o prefixo do operador) */
export const OUTROS_NA_TML: Record<string, { feed: string; chave: (id: string, semAgencia: string) => string; corrigir: boolean; rampa?: Rampa }> = {
  HF16N: { feed: 'mdb-1272', chave: (_i, s) => s, corrigir: false }, // MobiCascais: as previsões deles não têm este erro
  GFQYB: { feed: 'cam_madeira', chave: (_i, s) => `op3_${s}`, corrigir: true, rampa: RAMPA_MADEIRA },
  '4R614': { feed: 'siga_rodoeste', chave: (_i, s) => `op2_${s}`, corrigir: true, rampa: RAMPA_MADEIRA },
  NIRIC: { feed: 'flaviamobil', chave: (i) => i, corrigir: false }, // Flaviamobil: a correção não melhorava nada
  REUCE: { feed: 'horarios_funchal', chave: (_i, s) => semCalendarioHf(s), corrigir: true },
};
export const FEEDS_OUTROS_TML = new Set(Object.values(OUTROS_NA_TML).map((o) => o.feed));

/** Horários do Funchal: a viagem do ficheiro e a do horário só diferem no fim («_UNE_046» e «_UNE_044») */
function semCalendarioHf(id: string): string { return id.replace(/_[A-Z]+_\d+$/, ''); }

/** O código com que se procura a viagem de uma partida (`trip_id` da base) nas previsões do operador dela */
export function chaveDaViagemTml(feed: string, tripId: string): string {
  const s = tripId.startsWith(`${feed}:`) ? tripId.slice(feed.length + 1) : tripId;
  return feed === 'horarios_funchal' ? semCalendarioHf(s) : s.trim();
}

/** Reparte as viagens do ficheiro com todos os operadores pelos operadores que interessam aqui */
export function repartirPorOperador(viagens: Iterable<ViagemTub>, hora: number): Map<string, Map<string, ViagemTub>> {
  const r = new Map<string, Map<string, ViagemTub>>();
  for (const v of viagens) {
    const m = /^\[\w+\]\[(\w+)\]([\s\S]*)$/.exec(v.tripId);
    const o = m && OUTROS_NA_TML[m[1]];
    if (!m || !o) continue;
    if (o.corrigir) corrigirPrevisoes(v, hora, o.rampa);
    if (!r.has(o.feed)) r.set(o.feed, new Map());
    r.get(o.feed)!.set(o.chave(v.tripId, m[2].trim()), v);
  }
  return r;
}

/** Zonas onde andam esses operadores: só aí é que o planeador precisa do ficheiro grande */
export function precisaDosOutros(lat: number, lon: number): boolean {
  return lon < -16 || (lat > 38.66 && lat < 38.83 && lon > -9.52 && lon < -9.28) || (lat > 41.35 && lon > -8.05 && lon < -7.2);
}
