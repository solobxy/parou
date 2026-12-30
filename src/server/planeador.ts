// =====================================================================================
// PAROU.PT — Planeador de viagens ("Para onde vais?")
//
// Calcula percursos reais com os horários da base (GTFS): viagens diretas e com até três
// transbordos (na mesma paragem ou noutra a poucos metros), a partir das paragens a que se
// chega a pé da origem e do destino. Só usa serviços que funcionam hoje. O motor principal é o
// RAPTOR em memória (planeadorIndice.ts); enquanto o índice não está pronto, usa-se a pesquisa
// SQL de diretas + um transbordo (mais abaixo).
//
// A UNIR não tem horários na base (a AMP só responde a ligações de Portugal): o servidor
// devolve as ligações diretas possíveis (linha, sentido, paragens) e a app completa-as com o
// horário da AMP pedido pelo telemóvel.
// =====================================================================================
import { codigoCurto } from '../utils/codigoCurto';
import { DateTime } from 'luxon';
import { getDatabase, getActiveServiceIds, getAllFeeds } from './db/gtfsDatabase';
import { caminhoDoTroco, caminhoDoTrocoUnir } from './caminhos';
import { caminhoAPe, distanciasAPe, semRuasPeloMeio, type CaminhoAPe } from './caminhoAPe';
import { podarMapa } from './cacheLimitada';
import { AEROPORTOS } from '../seo/aeroportos';
import { atualizarTempoReal, camadaTempoReal, horaPrevista, viagemNoFicheiro } from './tempoRealPlaneador';
import { linhaDaSinal, semSinal } from './direto';
import { estacoesPerto } from './cpPlaneador';
import { precisaDosOutros } from './previsaoTml';
import { janelaTalvez } from './atrasosMedidos';
import { corDaLinha, COR_MARCA_OPERADOR } from '../data/coresOperadores';
import { tarifaDaViagem } from './tarifaAndante';
import { nomeCurtoOperador, operadorDoFeed, operadoresDiretos, type OperadorDaViagem } from './operadoresDaViagem';
import { grevesParaPlaneador, greveDoTroco, estacaoFechada } from './grevesPlaneador';
import { mesmaEstacao, chaveEstacao, viagemNomes, estacoesEntre } from './grevesEstacoes';
import type { TransitRouteOption, RouteLeg, CandidatoUnir, HibridaUnir, PonteUnir, DuplaUnir, CadeiaUnir, LigacaoUnir } from '../types/perto';
import { autocarrosDe, ordemDasOpcoes, maisRapidaDe, greveNaOpcao, aPeLongoAtrasDoTransporte } from '../utils/escolhaOpcoes';
import { indicePronto, esperarIndice, indiceAPreparar, procurar, procurarSemPrender, procurarComUnir, aprenderTransbordo, paragensProximas, classeDeTransporte, MODO_RODOVIARIO, MODO_METRO, MODO_COMBOIO, MODO_BARCO, BIT_METRO, BIT_COMBOIO, BIT_BARCO, type Indice, type Jornada } from './planeadorIndice';

export type { CandidatoUnir };

const ZONA = 'Europe/Lisbon';
const RAIO_A_PE = 900; // metros até às paragens de partida e chegada
const MAX_PARAGENS = 30;
/**
 * Até onde vai a escolha das paragens de partida e de chegada com o motor em memória: todas as que estão ao alcance a pé. Com as 30 mais
 * perto e uma por linha, a paragem certa da linha certa podia ficar de fora (Matosinhos → Valongo, 23/12/2026: +14 min).
 */
const MAX_PARAGENS_MOTOR = 400;
const JANELA_DIRETA = 2 * 3600; // procura partidas nas próximas 2 h
const JANELA_PERNA1 = 75 * 60;
const JANELA_PERNA2 = 3 * 3600;
const RAIO_TRANSBORDO = 300;
const MARGEM_TRANSBORDO = 2 * 60;
const M_POR_MIN = 75; // ~4,5 km/h
const DESVIO_RUAS = 1.3; // a pé não se anda em linha reta
const RAIO_LONGE = 1500; // alcance a pé, só quando não há nada mais perto
/** Ainda sem nada: até ~3 km a pé (aldeias com a paragem longe; o Google também o faz, ex.: Mangualde → Viseu, 1,75 km) */
const RAIO_MUITO_LONGE = 3000;
/** As procuras extra (mais a pé, mais transbordos, outros dias) só correm enquanto o pedido não passar disto (ms) */
const PRAZO_EXTRAS_MS = 7000;
/** Sem percursos, o resto do dia e o dia seguinte têm este tempo garantido (não depende de PRAZO_EXTRAS_MS). */
const PRAZO_FALLBACK_MS = 1500;
/** Com 15+ min de espera pela 1.ª partida, procura-se também nas linhas que só param mais longe (até ~1,5 km e 20 min a pé) */
const ESPERA_PARA_ALARGAR = 15 * 60;
const RAIO_ANEL = 1500;
const MAX_ANEL = 16;
const MAX_MIN_ANEL = 20;
const RAIO_TRANSBORDO_UNIR = 330; // metros a pé entre a paragem onde se sai e a paragem da UNIR onde se entra
const MIN_ESPERA_UNIR = 10; // espera média (min) por uma UNIR, só para escolher entre candidatas

type Modo = NonNullable<RouteLeg['transportMode']>;

interface Paragem { id: string; feed: string; nome: string; lat: number; lon: number; dist: number; minutos: number }
interface Linha { short: string; long: string; tipo: number; cor: string; feed: string }

interface Perna {
  trip: string; route: string; feed: string; destinoViagem: string;
  de: string; para: string; parte: number; chega: number; paragens: number; sa?: number; sb?: number;
  /** Horas previstas em direto (tempo real do operador); atraso à partida, em segundos */
  direto?: boolean; atraso?: number;
}

function distM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000, p = Math.PI / 180;
  const x = Math.sin(((bLat - aLat) * p) / 2) ** 2 + Math.cos(aLat * p) * Math.cos(bLat * p) * Math.sin(((bLon - aLon) * p) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
export function minutosAPe(metros: number): number {
  return Math.max(1, Math.round((metros * DESVIO_RUAS) / M_POR_MIN));
}
function hm(segs: number): string {
  const s = ((Math.round(segs) % 86400) + 86400) % 86400;
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}
function marcas(n: number) { return Array.from({ length: n }, () => '?').join(','); }

/**
 * Mínimo de paragens de cada meio não rodoviário (metro, comboio, barco) que entram nas candidatas, mesmo que haja mais de `max`
 * paragens de autocarro mais perto: numa rua do centro há dezenas de paragens de autocarro e a estação de metro, a 600 m, ficava
 * de fora das paragens de onde se parte ou a que se chega.
 */
const MIN_PARAGENS_POR_MEIO = 6;

/**
 * Até onde se vai a pé a uma estação de metro, comboio ou barco (mais longe do que a uma paragem de autocarro, como faz
 * o Google Maps: o comboio para Belém e 15 min a pé chega antes do autocarro que pára à porta).
 */
const raioEstacao = (raio: number) => Math.max(raio, Math.min(raio + 500, 2000));

const MAX_EXTRA = 40;

function paragensPerto(lat: number, lon: number, raio = RAIO_A_PE, max = MAX_PARAGENS, feedsSemViagens?: Set<string>, classeDoFeed?: (feed: string) => number, padroesDe?: (id: string) => number[]): Paragem[] {
  const raioMax = classeDoFeed ? raioEstacao(raio) : raio;
  const dLat = raioMax / 111000;
  const dLon = raioMax / (111000 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const rows = getDatabase().prepare(`
    SELECT stop_id, feed_id, stop_name, stop_lat, stop_lon FROM stops
    WHERE stop_lat BETWEEN ? AND ? AND stop_lon BETWEEN ? AND ? AND COALESCE(location_type, 0) = 0
  `).all(lat - dLat, lat + dLat, lon - dLon, lon + dLon) as Array<{ stop_id: string; feed_id: string; stop_name: string; stop_lat: number; stop_lon: number }>;
  const todas = rows
    .filter((r) => !feedsSemViagens || !feedsSemViagens.has(r.feed_id))
    .map((r) => { const d = distM(lat, lon, r.stop_lat, r.stop_lon); return { id: r.stop_id, feed: r.feed_id, nome: r.stop_name, lat: r.stop_lat, lon: r.stop_lon, dist: d, minutos: minutosAPe(d) }; })
    .filter((p) => p.dist <= raio || (classeDoFeed && p.dist <= raioMax && classeDoFeed(p.feed) !== MODO_RODOVIARIO))
    .sort((a, b) => a.dist - b.dist);
  const escolhidas = todas.filter((p) => p.dist <= raio).slice(0, max);
  // Linhas que só param um pouco mais longe: numa rua do centro as 30 paragens mais perto são quase todas das mesmas linhas, e a
  // paragem da linha que dava o melhor percurso (a 330 m, a 7.ª linha diferente) ficava de fora. Entra a mais perto de cada
  // linha (e sentido) que as escolhidas ainda não servem, até mais MAX_EXTRA paragens.
  if (padroesDe) {
    const servidos = new Set<number>();
    for (const p of escolhidas) for (const x of padroesDe(p.id)) servidos.add(x);
    let extra = 0;
    for (const p of todas) {
      if (extra >= MAX_EXTRA || p.dist > raio || escolhidas.includes(p)) continue;
      const novos = padroesDe(p.id).filter((x) => !servidos.has(x));
      if (!novos.length) continue;
      escolhidas.push(p);
      extra++;
      for (const x of novos) servidos.add(x);
    }
  }
  if (classeDoFeed) {
    for (const classe of new Set(todas.map((p) => classeDoFeed(p.feed)))) {
      if (classe === MODO_RODOVIARIO) continue;
      const falta = MIN_PARAGENS_POR_MEIO - escolhidas.filter((p) => classeDoFeed(p.feed) === classe).length;
      if (falta <= 0) continue;
      escolhidas.push(...todas.filter((p) => !escolhidas.includes(p) && classeDoFeed(p.feed) === classe).slice(0, falta));
    }
  }
  return escolhidas;
}

/** Metros pelas ruas já calculados a partir de um ponto (a mesma origem pede-se várias vezes: hora seguinte, outros destinos) */
const redeDoPonto = new Map<string, { quando: number; metros: Map<string, number | null> }>();
const REDE_VALIDADE_MS = 30 * 60_000;

/** O ponto está junto a um terminal de aeroporto (até 700 m) */
function pertoDeTerminal(lat: number, lon: number): boolean {
  return AEROPORTOS.some((a) => distM(lat, lon, a.lat, a.lon) <= 700);
}

/**
 * Metros e minutos a pé até às paragens contados pelas ruas (rede do OpenStreetMap), em vez da linha reta × 1,3: a paragem
 * do outro lado da linha do comboio, de um rio ou de uma autoestrada deixa de parecer "a 2 min". `dist` fica como distância
 * equivalente em linha reta (metros pelas ruas ÷ 1,3), para o resto do planeador continuar a fazer as mesmas contas.
 * Sem rede na zona, ou paragem longe das vias, fica a estimativa de antes.
 */
function paragensPelaRede(lat: number, lon: number, lista: Paragem[]): Paragem[] {
  const alvos = lista.filter((p) => p.dist >= 40 && p.dist <= 1600);
  if (!alvos.length) return lista;
  const chave = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  let memo = redeDoPonto.get(chave);
  if (!memo || Date.now() - memo.quando > REDE_VALIDADE_MS) {
    memo = { quando: Date.now(), metros: new Map() };
    redeDoPonto.set(chave, memo);
    podarMapa(redeDoPonto, 500);
  }
  const faltam = alvos.filter((p) => !memo!.metros.has(p.id));
  if (faltam.length) {
    let r: Array<number | null>;
    try { r = distanciasAPe(lat, lon, faltam); } catch { r = faltam.map(() => null); }
    faltam.forEach((p, i) => memo!.metros.set(p.id, r[i]));
  }
  const novas = new Map<Paragem, Paragem>();
  for (const p of alvos) {
    const m = memo.metros.get(p.id);
    if (m === null || m === undefined) continue;
    // Infinity = os dois lados têm ruas, mas não há caminho razoável entre eles (outro lado de uma linha de comboio, de um
    // rio, de uma via rápida): a paragem fica, com o custo de uma volta grande. Só junto a um terminal de aeroporto é que a
    // falta de caminho é do mapa (as passagens dentro do edifício não estão lá): aí fica a linha reta.
    if (!Number.isFinite(m) && pertoDeTerminal(lat, lon)) continue;
    const real = Number.isFinite(m) ? m : p.dist * 3 + 800;
    const dist = real / DESVIO_RUAS;
    novas.set(p, { ...p, dist, minutos: minutosAPe(dist) });
  }
  return lista.map((p) => novas.get(p) || p).sort((a, b) => a.dist - b.dist);
}

/** Serviços ativos por operador num dia (cache da chamada) */
/** Viagens da Carris Metropolitana do feed "cmh": passam a usar as paragens e o operador da API */
function normalizarCmh(r: { de: string; para: string; feed: string }) {
  if (r.feed === 'unirh') {
    if (r.de.startsWith('unirh:')) r.de = `unir:${r.de.slice(6)}`;
    if (r.para.startsWith('unirh:')) r.para = `unir:${r.para.slice(6)}`;
    r.feed = 'unir';
    return;
  }
  if (r.feed !== 'cmh') return;
  if (r.de.startsWith('cmh:')) r.de = `cm:${r.de.slice(4)}`;
  if (r.para.startsWith('cmh:')) r.para = `cm:${r.para.slice(4)}`;
  r.feed = 'carris_metropolitana';
}

/** Linha como a app a guarda: as viagens "cmh:" usam "cm:" (Carris Metropolitana) e as "unirh:" usam "unir:" (UNIR) */
const rotaDaApp = (r: string): string => (r.startsWith('cmh:') ? `cm:${r.slice(4)}` : r.startsWith('unirh:') ? `unir:${r.slice(6)}` : r);

function servicosDoDia(dataStr: string, diaSemana: string) {
  const cache = new Map<string, Set<string>>();
  return (feed: string) => {
    let s = cache.get(feed);
    if (!s) { s = getActiveServiceIds(feed, dataStr, diaSemana); cache.set(feed, s); }
    return s;
  };
}

/** Ontem até às 7 h (viagens 24:xx–30:xx) e amanhã a partir das 21 h (transbordo 23:45 → 00:30). */
export function incluiOntemNoPlaneador(agoraSegs: number): boolean {
  return agoraSegs < 7 * 3600;
}
export function incluiAmanhaNoPlaneador(agoraSegs: number): boolean {
  return agoraSegs >= 21 * 3600;
}

/** Há paragens novas (diferença de conjuntos), mesmo quando as duas listas têm o mesmo tamanho (máx. 30). */
/**
 * Uma viagem que acaba na estação onde começou, ou em que se anda a pé pelo menos tanto como ir a pé desde o início e demora mais
 * do que isso.
 */
export function eVoltaSemSentido(o: { id: string; walkingMinutes: number; totalDurationMinutes: number; legs: RouteLeg[] }, minAPe: number): boolean {
  const t = o.legs.filter((l) => l.mode === 'TRANSIT');
  if (!t.length) return false;
  const n = (x?: string) => String(x || '').trim().toLowerCase();
  if (t.length > 1 && n(t[0].fromStopName) && n(t[0].fromStopName) === n(t[t.length - 1].toStopName)) return true;
  return o.walkingMinutes >= minAPe && o.totalDurationMinutes > minAPe;
}

export function haParagensNovas(atuais: Array<{ id: string }>, novas: Array<{ id: string }>): boolean {
  const ids = new Set(atuais.map((p) => p.id));
  return novas.some((p) => !ids.has(p.id));
}

/** Junta paragens novas sem encolher a lista já escolhida. */
export function juntarParagensNovas<T extends { id: string }>(atuais: T[], novas: T[]): T[] {
  const ids = new Set(atuais.map((p) => p.id));
  return [...atuais, ...novas.filter((p) => !ids.has(p.id))];
}

/** Meios de transporte que têm de aparecer numa lista de opções, quando servem a viagem sem chegar muito depois da melhor */
export const MODOS_A_GARANTIR: Modo[] = ['Metro', 'Elétrico', 'Comboio', 'Barco'];
const MAX_OPCOES = 5;
const usaModo = (o: { legs: RouteLeg[] }, modo: Modo) => o.legs.some((l) => l.mode === 'TRANSIT' && l.transportMode === modo);

function modoDaLinha(l: Linha | undefined, modoFeed: string | undefined): Modo {
  const mf = String(modoFeed || '').toLowerCase();
  if (mf.includes('metro')) return 'Metro';
  if (mf.includes('comboio')) return 'Comboio';
  if (mf.includes('barco')) return 'Barco';
  switch (l?.tipo) {
    case 0: case 5: case 7: return 'Elétrico';
    case 1: return 'Metro';
    case 2: return 'Comboio';
    case 4: return 'Barco';
    default: return 'Autocarro';
  }
}

/** As viagens de transporte (com horas) de um percurso do motor em memória */
function pernasDeJornada(ix: Indice, j: Jornada): Perna[] {
  return j.rides.map((r) => {
    const pd = ix.padroes[r.pat], nS = pd.stops.length, o = r.t * nS;
    let parte = pd.dep[o + r.b], chega = pd.arr[o + r.a] || pd.dep[o + r.b];
    let direto = false, atraso: number | undefined;
    // A pesquisa usou as horas previstas: as do percurso também (sem previsão, ou se não se pode usar, fica o horário)
    if (j.rt?.has(r.pat)) {
      const hp = horaPrevista(ix, j.rt, r.pat, r.t, r.b, false), hc = horaPrevista(ix, j.rt, r.pat, r.t, r.a, true);
      if (hp.hora >= 0 && hc.hora >= 0 && hp.atraso !== undefined) {
        parte = hp.hora; chega = Math.max(hc.hora, hp.hora); direto = true; atraso = hp.atraso;
      }
    }
    const desvio = r.desvio || 0;
    return {
      trip: pd.tripId[r.t], route: pd.route, feed: pd.feedSaida, destinoViagem: String(pd.headsign[r.t] || '').trim(),
      de: ix.stopId[pd.stops[r.b]], para: ix.stopId[pd.stops[r.a]], parte: parte - desvio, chega: chega - desvio,
      paragens: r.a - r.b, sa: pd.seq[o + r.b], sb: pd.seq[o + r.a],
      ...(direto ? { direto, atraso } : {}),
    };
  });
}

/** Os troços a pé ligam o ponto de partida/chegada às paragens de embarque e desembarque */
export function ligarTrocosAPe(legs: RouteLeg[], origem: { lat: number; lon: number }, destino: { lat: number; lon: number }): void {
  // Só se liga o que se sabe: um transporte sem pontos deixa sem desenho os troços a pé à volta dele (antes o troço a pé
  // ia buscar a paragem de um transporte mais à frente e riscava uma linha reta por cima de tudo, saltando o autocarro)
  let atual: { lat: number; lon: number } | null = origem;
  legs.forEach((l, i) => {
    if (l.mode === 'TRANSIT') {
      const ps = l.pontos;
      atual = ps && ps.length ? ps[ps.length - 1] : null;
      return;
    }
    const prox = legs.slice(i + 1).find((x) => x.mode === 'TRANSIT');
    const fim = prox ? (prox.pontos && prox.pontos.length ? prox.pontos[0] : null) : destino;
    if (!atual || !fim) { delete l.pontos; return; }
    l.pontos = [{ lat: atual.lat, lon: atual.lon }, { lat: fim.lat, lon: fim.lon }];
  });
}

const minutosDoDia = (hhmm?: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

type OpcaoInterna = TransitRouteOption & { _chegada: number; _saida?: number };

/**
 * Troços a pé pelas ruas (rede do OpenStreetMap): o desenho segue as ruas, passeios e escadas, e os metros e minutos passam a
 * ser os do caminho a sério, em vez da linha reta × 1,3. O primeiro troço muda a hora de sair, o último a de chegar; um
 * transbordo que já não cabe entre os dois transportes, ou uma saída que já passou, tira a opção (se houver outras).
 * Sem rede na zona (ou sem caminho razoável) o troço fica como estava.
 */
/** A opção "pode ainda não ter passado" fica logo a seguir à primeira (nunca no topo: não é garantida) */
function depoisDaRecomendada<T extends { _talvez?: boolean }>(lista: T[]): void {
  const i = lista.findIndex((o) => o._talvez);
  if (i < 0 || lista.length < 2) return;
  const [t] = lista.splice(i, 1);
  lista.splice(1, 0, t);
}

export function trocosPelasRuas<T extends OpcaoInterna>(opcoes: T[], agoraSegs: number, aoMedir?: (de: RouteLeg, para: RouteLeg, minutos: number, cabe: boolean) => void): T[] {
  const memo = new Map<string, CaminhoAPe | null>();
  const ruas = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
    const k = `${a.lat.toFixed(5)},${a.lon.toFixed(5)}|${b.lat.toFixed(5)},${b.lon.toFixed(5)}`;
    if (!memo.has(k)) {
      let c: CaminhoAPe | null = null;
      try { c = caminhoAPe(a.lat, a.lon, b.lat, b.lon); } catch { c = null; }
      memo.set(k, c);
    }
    return memo.get(k) || null;
  };
  const impossiveis = new Set<T>();
  for (const o of opcoes) {
    const legs = o.legs;
    legs.forEach((l, i) => {
      if (l.mode !== 'WALK' || !l.pontos || l.pontos.length !== 2) return;
      const c = ruas(l.pontos[0], l.pontos[1]);
      if (!c) return;
      l.pontos = c.pontos.map((p) => ({ lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6 }));
      const min = Math.max(1, Math.round(c.metros / M_POR_MIN));
      const delta = min - (l.durationMinutes || 0);
      l.distanceMeters = c.metros;
      l.durationMinutes = min;
      if (!delta) return;
      const antes = legs.slice(0, i).some((x) => x.mode === 'TRANSIT');
      const depois = legs.slice(i + 1).some((x) => x.mode === 'TRANSIT');
      if (antes && depois && delta < 0) aoMedir?.(legs[i - 1], legs[i + 1], min, true);
      if (!antes && !depois) {
        // só a pé
        o._chegada = agoraSegs + min * 60;
        o.totalDurationMinutes = min;
        o.arrivalTime = hm(o._chegada);
      } else if (!antes) {
        // primeiro troço: sai-se mais cedo (ou mais tarde)
        if (o.possivelAtraso) {
          // sai-se já (o autocarro pode vir atrasado): a hora de saída não muda
        } else if (o._saida !== undefined) {
          o._saida -= delta * 60;
          o.departureTime = hm(o._saida);
          if (o._saida < agoraSegs - 60) impossiveis.add(o);
        } else {
          const s = minutosDoDia(o.departureTime);
          if (s !== null) o.departureTime = hm((s - delta) * 60);
        }
      } else if (!depois) {
        // último troço: chega-se mais tarde (ou mais cedo)
        o._chegada += delta * 60;
        o.arrivalTime = hm(o._chegada);
        o.totalDurationMinutes += delta;
      } else if (delta > 0) {
        // transbordo: tem de caber entre o desembarque e o embarque seguinte
        const ant = legs.slice(0, i).reverse().find((x) => x.mode === 'TRANSIT');
        const prox = legs.slice(i + 1).find((x) => x.mode === 'TRANSIT');
        const a = minutosDoDia(ant?.arrivalTime), b = minutosDoDia(prox?.departureTime);
        const cabe = !(a !== null && b !== null && ((b - a + 1440) % 1440) < min);
        if (!cabe) impossiveis.add(o);
        if (ant && prox) aoMedir?.(ant, prox, min, cabe);
      }
    });
    const aPe = legs.filter((l) => l.mode === 'WALK');
    o.walkingMinutes = aPe.reduce((t, l) => t + (l.durationMinutes || 0), 0);
    o.walkingDistanceMeters = aPe.reduce((t, l) => t + (l.distanceMeters || 0), 0);
  }
  const possiveis = opcoes.filter((o) => !impossiveis.has(o));
  return possiveis.some((o) => o.id !== 'a-pe') ? possiveis : opcoes;
}

/** Junta ao troço de transporte o desenho da estrada (ou do carril) entre o embarque e o desembarque, se a viagem o tem */
function juntarCaminho(l: { pontos?: Array<{ lat: number; lon: number }>; caminho?: string }, trip: string): void {
  try {
    const c = l.pontos && l.pontos.length > 1 ? caminhoDoTroco(trip, l.pontos) : undefined;
    if (c) l.caminho = c;
  } catch { /* sem desenho, a app une as paragens em linha reta */ }
}

export interface RespostaPlano {
  routes: TransitRouteOption[];
  unir: CandidatoUnir[];
  /** Viagem normal + UNIR (o destino só tem paragens da UNIR, ou a UNIR é preciso para lá chegar) */
  hibridas?: HibridaUnir[];
  /** UNIR primeiro, depois o resto (a origem só tem paragens da UNIR) */
  pontes?: PonteUnir[];
  /** Duas linhas da UNIR com transbordo entre elas (as horas vêm da AMP) */
  duplas?: DuplaUnir[];
  /** Três linhas da UNIR seguidas (só quando nem uma ligação direta nem duas linhas chegam lá) */
  cadeias?: CadeiaUnir[];
  /** Combinações gerais com a UNIR (qualquer mistura de linhas normais e da UNIR); só no modo `nivel` */
  ligacoes?: LigacaoUnir[];
  /** Operadores que servem esta viagem (só com dois ou mais), para a pessoa poder escolher um */
  operadores?: OperadorDaViagem[];
  originCoords: { lat: number; lon: number };
  destCoords: { lat: number; lon: number };
  destName: string;
  /** Só quando não há resposta nenhuma por falta de paragens com horários: metros até à mais próxima (-1 = nenhuma a menos de 8 km) */
  longe?: { origem?: number; destino?: number };
}

// Índice das paragens da UNIR por célula (~170 m) e por linha, para encontrar linhas que se cruzam
interface PassoUnir { route: string; sentido: number; seq: number; id: string; nome: string; lat: number; lon: number }
interface IndiceUnir {
  t: number;
  celulas: Map<string, PassoUnir[]>;
  linhas: Map<string, PassoUnir[]>;
  /** Em que linhas (e em que posição de cada uma) passa cada paragem */
  porParagem: Map<string, Array<{ k: string; i: number }>>;
  info: Map<string, PassoUnir>;
  /** Paragens (sem repetir) por célula */
  celulasP: Map<string, string[]>;
}
let indiceUnirCache: IndiceUnir | null = null;
const CEL_LAT = 0.0015, CEL_LON = 0.002;
const chaveCel = (lat: number, lon: number) => `${Math.floor(lat / CEL_LAT)}:${Math.floor(lon / CEL_LON)}`;
function indiceUnir(): IndiceUnir {
  if (indiceUnirCache && Date.now() - indiceUnirCache.t < 6 * 3600_000) return indiceUnirCache;
  const rows = getDatabase().prepare(
    `SELECT sr.route_id AS route, sr.direction_id AS sentido, sr.stop_sequence AS seq, sr.stop_id AS id, s.stop_name AS nome, s.stop_lat AS lat, s.stop_lon AS lon
     FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id WHERE s.feed_id = 'unir'`,
  ).all() as unknown as PassoUnir[];
  const celulas = new Map<string, PassoUnir[]>(), linhas = new Map<string, PassoUnir[]>();
  const porParagem = new Map<string, Array<{ k: string; i: number }>>(), info = new Map<string, PassoUnir>(), celulasP = new Map<string, string[]>();
  for (const r of rows) {
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
    const c = chaveCel(r.lat, r.lon);
    if (!celulas.has(c)) celulas.set(c, []);
    celulas.get(c)!.push(r);
    const k = `${r.route}|${r.sentido}`;
    if (!linhas.has(k)) linhas.set(k, []);
    linhas.get(k)!.push(r);
    if (!info.has(r.id)) {
      info.set(r.id, r);
      if (!celulasP.has(c)) celulasP.set(c, []);
      celulasP.get(c)!.push(r.id);
    }
  }
  for (const [k, l] of linhas) {
    l.sort((a, b) => a.seq - b.seq);
    l.forEach((passo, i) => {
      if (!porParagem.has(passo.id)) porParagem.set(passo.id, []);
      porParagem.get(passo.id)!.push({ k, i });
    });
  }
  indiceUnirCache = { t: Date.now(), celulas, linhas, porParagem, info, celulasP };
  return indiceUnirCache;
}

/**
 * Quanto "custa" (em segundos) andar a pé até à primeira paragem ou desde a última, para o motor escolher. Até 8 min conta o
 * tempo real; daí para a frente cada minuto conta a dobrar. Sem isto, com as estações a 1,4 km, o motor preferia "comboio e
 * 24 min a pé" a um elétrico direto que chega 8 min depois (o Google também pesa mais a caminhada). As horas mostradas são as reais.
 */
function custoAPe(minutos: number): number {
  return (minutos + Math.max(0, minutos - 8)) * 60;
}

/**
 * O que distingue um percurso de outro, para não mostrar o mesmo duas vezes: as linhas (pelo nome que se vê) e as paragens
 * onde se entra e sai. A CP tem um route_id por cada par de estações; o nome da linha é que conta ("Linha de Sintra").
 * Com transbordos, contam as viagens a seguir à primeira (o mesmo comboio apanhado a partir de várias linhas é uma só opção).
 */
function assinaturaDe(pernas: Perna[]): string {
  const linhaVisivel = (p: Perna) => {
    const r = getDatabase().prepare('SELECT route_short_name AS s, route_long_name AS l FROM routes WHERE route_id = ?').get(rotaDaApp(p.route)) as any;
    return `${p.feed}:${String(r?.s || r?.l || p.route).trim().toLowerCase()}`;
  };
  if (pernas.length === 1) return `D:${linhaVisivel(pernas[0])}`;
  return `M:${pernas.slice(1).map((x) => `${linhaVisivel(x)}@${x.de}`).join('>')}`;
}

/** O planeador acabou de arrancar e ainda está a carregar os horários (a app volta a pedir sozinha) */
export class PlaneadorAPreparar extends Error { constructor() { super('planeador a preparar'); } }

/** O autocarro deste troço já devia vir a caminho e o operador não o vê (direto.ts): pode não passar. Só na STCP, onde o sinal é de confiar */
function pernaSemSinal(p: { feed: string; trip: string; route: string; parte: number }, meiaNoite: number): boolean {
  const noFicheiro = viagemNoFicheiro(p.feed, p.trip);
  const agora = Date.now() / 1000;
  if (p.feed !== 'stcp' || noFicheiro !== false || meiaNoite + p.parte - agora > 3 * 3600) return false;
  if (!linhaDaSinal('stcp', p.route.replace(/^[a-z_]+:/, ''))) return false;
  const r = getDatabase().prepare('SELECT departure_secs AS s FROM stop_times WHERE trip_id = ? ORDER BY stop_sequence LIMIT 1').get(p.trip) as { s: number } | undefined;
  return semSinal({ noFicheiro, linhaComSinal: true, saidaDaOrigem: r ? meiaNoite + r.s : null, agora });
}

export async function planearViagem(
  oLat: number, oLon: number, dLat: number, dLon: number, destNome: string, agora: Date = new Date(),
  extras: { ponte?: boolean; /** quantas vezes já se recomeçou por um transbordo não caber pelas ruas */ repetida?: number; /** 0, 1 ou 2: profundidade de uma viagem que continua depois de uma linha da UNIR (modo geral) */ nivel?: number;
    /** Só este operador (operadorDoFeed) */ operador?: string; /** com `operador`: o metro, o comboio e o barco podem completar a viagem, mas o operador tem de lá estar */ comLigacao?: boolean } = {},
): Promise<RespostaPlano> {
  // Acabado de arrancar: espera pelo motor em memória em vez de responder com o SQL (pior e mais lento)
  if (!indicePronto()) await esperarIndice(12_000);
  // Ainda a preparar: pede-se à app que tente daqui a pouco. O motor SQL demorava 20 s e podia dizer "sem percursos" quando os há
  if (indiceAPreparar()) throw new PlaneadorAPreparar();
  // Previsões em direto dos operadores e atrasos dos comboios (no máximo 1,2 s; sem elas fica o horário) e greves oficiais (no máximo 1,5 s)
  const [, greves] = await Promise.all([atualizarTempoReal(1200, [...estacoesPerto(oLat, oLon), ...estacoesPerto(dLat, dLon)], precisaDosOutros(oLat, oLon) || precisaDosOutros(dLat, dLon)), grevesParaPlaneador()]);
  const db = getDatabase();
  const feeds = new Map(getAllFeeds().map((f: any) => [f.id, f]));
  const nomeOperador = (feed: string) => String(feeds.get(feed)?.operator_name || feed.toUpperCase());
  // Açores: os horários dos operadores estão na hora local (uma hora a menos do que Lisboa); a viagem conta-se nessa hora
  const lis = DateTime.fromJSDate(agora).setZone(oLon < -20 && dLon < -20 ? 'Atlantic/Azores' : ZONA);
  const agoraSegs = lis.hour * 3600 + lis.minute * 60 + lis.second;
  /** pedido para sair agora (não para outra hora): só aí se admite que um autocarro venha atrasado */
  const paraAgora = Math.abs(agora.getTime() - Date.now()) <= 5 * 60 * 1000;
  // Meio-dia menos 12 h: nos dias de mudança de hora, startOf('day') pode cair na hora errada
  const epocaMeiaNoite = Math.floor(lis.set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).minus({ hours: 12 }).toSeconds());
  const distTotal = distM(oLat, oLon, dLat, dLon);
  const inicioPlano = Date.now();

  const opcoes: Array<TransitRouteOption & { _chegada: number; _pontos: number; _assinatura: string; _saida?: number; /** sai mais tarde do que a melhor (para quem a perde) */ _seguinte?: boolean; /** 1.º autocarro sem previsão que já devia ter passado (pode vir atrasado) */ _talvez?: boolean }> = [];

  // ------------------------------------------------------------------ a pé
  if (distTotal <= 1600) {
    const min = minutosAPe(distTotal);
    opcoes.push({
      id: 'a-pe', type: 'least_walking', title: 'A pé', badgeLabel: 'A pé',
      totalDurationMinutes: min, departureTime: hm(agoraSegs), arrivalTime: hm(agoraSegs + min * 60),
      walkingDistanceMeters: Math.round(distTotal * DESVIO_RUAS), walkingMinutes: min, transfersCount: 0,
      legs: [{ mode: 'WALK', instruction: `Ir a pé até ${destNome}`, durationMinutes: min, distanceMeters: Math.round(distTotal * DESVIO_RUAS) }],
      realtimeStatus: 'PROGRAMADO', realtimeLabel: 'A pé', relevantAlerts: [],
      _chegada: agoraSegs + min * 60, _pontos: agoraSegs + min * 60, _assinatura: 'a-pe',
    });
  }

  // A UNIR não tem horários na base (vêm da AMP pelo telemóvel). A Carris Metropolitana tem: as
  // viagens estão no feed "cmh" com paragens "cmh:<id>" iguais às "cm:<id>" da API (ver parou-dados).
  // Com os horários da UNIR na base (GTFS da TMP) as paragens da UNIR entram como as outras; sem eles ficam de fora (a AMP completa)
  const unirHorarios = !!indicePronto()?.unirComHorarios;
  const semViagens = new Set<string>(unirHorarios ? [] : ['unir']);
  const classeDoFeed = (feed: string) => classeDeTransporte(null, String(feeds.get(feed)?.mode || ''));
  // Linhas (padrões: linha e sentido) que param em cada paragem, do motor em memória
  const ixP = indicePronto();
  const padroesDe = ixP ? (id: string): number[] => {
    const i = ixP.stopIdx.get(id);
    if (i === undefined) return [];
    const out: number[] = [];
    for (let j = ixP.psStart[i]; j < ixP.psStart[i + 1]; j++) out.push(ixP.psPat[j]);
    return out;
  } : undefined;
  let O = paragensPelaRede(oLat, oLon, paragensPerto(oLat, oLon, RAIO_A_PE, ixP ? MAX_PARAGENS_MOTOR : MAX_PARAGENS, semViagens, classeDoFeed, padroesDe));
  let D = paragensPelaRede(dLat, dLon, paragensPerto(dLat, dLon, RAIO_A_PE, ixP ? MAX_PARAGENS_MOTOR : MAX_PARAGENS, semViagens, classeDoFeed, padroesDe));
  const porId = new Map<string, Paragem>();
  let minO = new Map(O.map((p) => [p.id, p.minutos]));
  let minD = new Map(D.map((p) => [p.id, p.minutos]));
  const registarParagens = () => {
    porId.clear();
    O.forEach((p) => porId.set(`o:${p.id}`, p));
    D.forEach((p) => porId.set(`d:${p.id}`, p));
    minO = new Map(O.map((p) => [p.id, p.minutos]));
    minD = new Map(D.map((p) => [p.id, p.minutos]));
  };
  registarParagens();

  // Só um operador: os outros ficam sem viagens nesse dia (com `comLigacao`, os que não são autocarro ainda podem completar)
  const NENHUM = new Set<string>();
  const serve = (feed: string) => !extras.operador || operadorDoFeed(feed) === extras.operador || (!!extras.comLigacao && classeDeTransporte(null, String(feeds.get(feed)?.mode || '')) !== MODO_RODOVIARIO);
  const servicos = (dataStr: string, diaSemana: string) => { const f = servicosDoDia(dataStr, diaSemana); return extras.operador ? (feed: string) => (serve(feed) ? f(feed) : NENHUM) : f; };

  // Dias de serviço: hoje; de madrugada as viagens de ontem depois da meia-noite (24:xx–30:xx); à noite as de amanhã
  const dias: Array<{ desvio: number; ativo: (feed: string) => Set<string>; data?: string }> = [
    { desvio: 0, ativo: servicos(lis.toFormat('yyyyMMdd'), lis.toFormat('cccc').toLowerCase()), data: lis.toFormat('yyyyMMdd') },
  ];
  if (incluiOntemNoPlaneador(agoraSegs)) {
    const ontem = lis.minus({ days: 1 });
    dias.push({ desvio: 86400, ativo: servicos(ontem.toFormat('yyyyMMdd'), ontem.toFormat('cccc').toLowerCase()), data: ontem.toFormat('yyyyMMdd') });
  }
  if (incluiAmanhaNoPlaneador(agoraSegs)) {
    const amanha = lis.plus({ days: 1 });
    dias.push({ desvio: -86400, ativo: servicos(amanha.toFormat('yyyyMMdd'), amanha.toFormat('cccc').toLowerCase()), data: amanha.toFormat('yyyyMMdd') });
  }

  const linhasCache = new Map<string, Linha>();
  const linha = (route: string): Linha | undefined => {
    if (linhasCache.has(route)) return linhasCache.get(route);
    const r = db.prepare('SELECT route_short_name, route_long_name, route_type, route_color, feed_id FROM routes WHERE route_id = ?').get(rotaDaApp(route)) as any;
    const l = r ? { short: String(r.route_short_name || r.route_long_name || ''), long: String(r.route_long_name || ''), tipo: Number(r.route_type ?? 3), cor: corDaLinha({ feedId: r.feed_id, routeColor: r.route_color, lineCode: r.route_short_name, lineName: r.route_long_name }), feed: r.feed_id }
      // linha que está no horário mas não na lista do operador (Carris Metropolitana 4606): ao menos o número aparece
      : /^(cmh|unirh):[\w-]+$/.test(route) ? { short: route.split(':')[1], long: '', tipo: 3, cor: corDaLinha({ feedId: route.startsWith('cmh') ? 'carris_metropolitana' : 'unir', lineCode: route.split(':')[1] }), feed: route.startsWith('cmh') ? 'carris_metropolitana' : 'unir' } : undefined;
    linhasCache.set(route, l as Linha);
    return l;
  };
  const nomeParagem = new Map<string, string>();
  const nomeDe = (id: string) => {
    if (!nomeParagem.has(id)) nomeParagem.set(id, String((db.prepare('SELECT stop_name FROM stops WHERE stop_id = ?').get(id) as any)?.stop_name || ''));
    return nomeParagem.get(id)!;
  };

  // Troço dentro da parte que funciona durante uma greve ("entre Senhora da Hora e Estádio do Dragão"): as estações entre as
  // duas pontas (numa viagem do operador que passa pelas duas) e o troço vai de uma delas a outra. Só se consulta quando há
  // uma greve com serviço anunciado. Ex.: linha C de Trindade a 24 de Agosto funciona (é o tronco comum), mesmo sem a linha C
  // ir ao Dragão; a linha E de Trindade ao Aeroporto não.
  const trocoNaGreve = (p: Perna, a: string, b: string): { dentro: boolean; passa: boolean } => {
    const estacoes = estacoesEntre(db, p.feed, a, b);
    const nomes = viagemNomes(db, p.trip);
    const nomeDe = nomes.find((x) => x.id === p.de)?.nome, nomePara = nomes.find((x) => x.id === p.para)?.nome;
    const dentro = !!estacoes && !!nomeDe && !!nomePara && estacoes.has(chaveEstacao(nomeDe)) && estacoes.has(chaveEstacao(nomePara));
    const passa = nomes.some((x) => mesmaEstacao(x.nome, a)) && nomes.some((x) => mesmaEstacao(x.nome, b));
    return { dentro, passa };
  };

  const pernaTransito = (p: Perna, desvio: number): RouteLeg => {
    const l = linha(p.route);
    const modo = modoDaLinha(l, feeds.get(p.feed)?.mode);
    const de = nomeDe(p.de), para = nomeDe(p.para);
    // Chip curto: a CP usa nomes de serviço longos ("Linha de Braga")
    const codigo = p.feed === 'cp' ? 'CP' : codigoCurto(l?.short || '');
    return {
      _perna: p,
      mode: 'TRANSIT',
      instruction: `Apanhar ${modo === 'Metro' ? 'o metro' : modo === 'Comboio' ? 'o comboio' : modo === 'Barco' ? 'o barco' : 'a linha'} ${p.feed === 'cp' ? `(${l?.short || l?.long || 'CP'})` : (l?.short || '')} às ${hm(p.parte - desvio)} em ${de}${p.destinoViagem ? `, sentido ${p.destinoViagem}` : ''}; sair em ${para} (${p.paragens} ${p.paragens === 1 ? 'paragem' : 'paragens'}) às ${hm(p.chega - desvio)}`,
      transportMode: modo,
      lineCode: codigo,
      // Nome inteiro, só quando o do quadradinho ficou encurtado: «Apanha linha Rápida Verde»
      ...(p.feed !== 'cp' && l?.short && l.short !== codigo ? { lineCodeFull: l.short } : {}),
      lineName: l?.long || l?.short || '',
      lineId: rotaDaApp(p.route),
      lineColor: l?.cor,
      operatorName: nomeOperador(p.feed),
      fromStopName: de,
      toStopName: para,
      stopsCount: p.paragens,
      durationMinutes: Math.max(1, Math.round((p.chega - p.parte) / 60)),
      isRealtime: !!p.direto,
      ...(p.direto && p.atraso !== undefined ? { atrasoMinutos: Math.round(p.atraso / 60) } : {}),
      ...(!p.direto && desvio === 0 && pernaSemSinal(p, epocaMeiaNoite) ? { semSinal: true } : {}),
      departureTime: hm(p.parte - desvio),
      arrivalTime: hm(p.chega - desvio),
      // Greve confirmada pelo operador no dia e hora deste troço (sem greve fica undefined e não vai na resposta)
      // (na CP vai o nome do serviço, «IC» ou «Linha de Braga», não o «CP» do chip: a greve pode ser só de alguns serviços)
      greve: greveDoTroco(p.feed, (epocaMeiaNoite + p.parte - desvio) * 1000, greves, { linha: p.feed === 'cp' ? (l?.short || l?.long || codigo) : (l?.short || codigo), viagem: p.trip, estacoes: [de, para], dentroDe: (a, b) => trocoNaGreve(p, a, b) }),
      // Para o «Avisar-me» acompanhar o transporte em direto
      tripId: p.trip,
      fromStopId: p.de,
    } as RouteLeg;
  };

  /** Operadores com ligação direta e a hora da primeira partida */
  const operadoresVistos = new Map<string, number>();
  /** Desses, os de autocarro (o metro, o comboio e o barco já têm lugar garantido: MODOS_A_GARANTIR) */
  const deAutocarro = new Set<string>();
  let janela = 3 * 3600; // até onde se procuram partidas (o resto do dia e a manhã seguinte, se não houver nada)
  /** Viagens no máximo por percurso (transbordos + 1); 6 só para viagens longas sem resposta (aldeia → Lisboa → Algarve) */
  let maxKAtual = 4;
  // Estações fechadas pela greve: não se começa nem se acaba nelas (procura-se logo a aberta mais perto)
  const fechada = estacaoFechada(greves, agora.getTime());
  const executar = async () => {
  if (fechada) {
    O = O.filter((p) => !fechada(p.feed, p.nome));
    D = D.filter((p) => !fechada(p.feed, p.nome));
  }
  if (O.length && D.length) {
    const comCmh = (ps: Paragem[]) => ps.flatMap((p) => (p.id.startsWith('cm:') ? [p.id, `cmh:${p.id.slice(3)}`] : p.id.startsWith('unir:') ? [p.id, `unirh:${p.id.slice(5)}`] : [p.id]));
    const idsO = comCmh(O), idsD = comCmh(D);
    // -------------------------------------------------------------- motor em memória (vários transbordos)
    let feito = false;
    const ix = indicePronto();
    if (ix) {
      try {
        const destinosDe = (lista: Paragem[]) => {
          const m = new Map<number, number>();
          for (const p of lista) { const i = ix.stopIdx.get(p.id); if (i !== undefined) m.set(i, custoAPe(p.minutos)); }
          return m;
        };
        const destinos = destinosDe(D);
        /** Último troço a pé: da paragem onde se sai até ao destino. O motor pode sair numa paragem que não é das do destino
         *  e ir a pé até uma delas; aí anda-se direto (antes contava "1 min" a pé e a hora de chegada saía errada). */
        const aPeNoFim = (para: string): { min: number; metros: number } => {
          const pd = porId.get(`d:${para}`);
          if (pd) return { min: pd.minutos, metros: pd.dist };
          const i = ix.stopIdx.get(para);
          const metros = i !== undefined ? distM(ix.lat[i], ix.lon[i], dLat, dLon) : 0;
          return { min: minutosAPe(metros), metros };
        };
        const juntarJornadas = (jornadas: Jornada[], dia: { desvio: number }, talvez = false) => {
          for (const j of jornadas) {
            const pernas: Perna[] = pernasDeJornada(ix, j);
            const primeira = pernas[0], ultima = pernas[pernas.length - 1];
            const fim = aPeNoFim(ultima.para);
            const andarO = minO.get(primeira.de) || 1, andarD = fim.min;
            // "Pode ainda não ter passado": só o 1.º autocarro, sem previsão em direto, que pelo horário passou há pouco antes de
            // se chegar à paragem (com previsão sabe-se onde vem; o metro e o comboio são pontuais). Quanto é "há pouco" depende
            // do operador e da hora: os atrasos medidos nos últimos 14 dias (atrasosMedidos.ts)
            if (talvez) {
              const pd0 = ix.padroes[j.rides[0].pat];
              const chegaParagem = agoraSegs + andarO * 60, passa = primeira.parte - dia.desvio;
              if (primeira.direto || pd0?.modo !== MODO_RODOVIARIO || passa >= chegaParagem || passa < chegaParagem - janelaTalvez(pd0.feed, lis)) continue;
            }
            const legs: RouteLeg[] = [
              { mode: 'WALK', instruction: `Ir a pé até ${nomeDe(primeira.de)}`, durationMinutes: andarO, distanceMeters: Math.round((porId.get(`o:${primeira.de}`)?.dist || 0) * DESVIO_RUAS) },
            ];
            let metrosAPe = (porId.get(`o:${primeira.de}`)?.dist || 0) + fim.metros;
            let andarTotal = andarO + andarD;
            pernas.forEach((pn, i) => {
              if (i > 0) {
                const ant = pernas[i - 1];
                if (ant.para !== pn.de) {
                  const a = ix.stopIdx.get(ant.para), b = ix.stopIdx.get(pn.de);
                  const m = a !== undefined && b !== undefined ? distM(ix.lat[a], ix.lon[a], ix.lat[b], ix.lon[b]) : 0;
                  const min = Math.max(1, minutosAPe(m));
                  legs.push({ mode: 'WALK', instruction: `Ir a pé até ${nomeDe(pn.de)} (transbordo)`, durationMinutes: min, distanceMeters: Math.round(m * DESVIO_RUAS) });
                  metrosAPe += m; andarTotal += min;
                }
              }
              const perna = pernaTransito(pn, dia.desvio);
              if (talvez && i === 0) perna.talvezJaPassou = true;
              legs.push(perna);
            });
            legs.push({ mode: 'WALK', instruction: `Ir a pé até ${destNome}`, durationMinutes: andarD, distanceMeters: Math.round(fim.metros * DESVIO_RUAS) });
            const chegada = ultima.chega + andarD * 60 - dia.desvio;
            const trocas = pernas.length - 1;
            const emDireto = pernas.some((x) => x.direto);
            if (talvez) {
              opcoes.push({
                id: `p-${pernas.map((x) => x.trip).join('-')}-${primeira.de}-${ultima.para}`,
                type: trocas ? 'fewest_transfers' : 'fastest', title: trocas ? 'Com transbordo' : 'Direto',
                badgeLabel: 'Pode ainda não ter passado',
                totalDurationMinutes: Math.round((chegada - agoraSegs) / 60),
                departureTime: hm(agoraSegs), arrivalTime: hm(chegada),
                walkingDistanceMeters: Math.round(metrosAPe * DESVIO_RUAS), walkingMinutes: andarTotal, transfersCount: trocas,
                legs, realtimeStatus: 'PROGRAMADO', realtimeLabel: 'Pode ainda não ter passado', relevantAlerts: [], possivelAtraso: true,
                _saida: agoraSegs, _talvez: true,
                _chegada: chegada, _pontos: chegada + trocas * 6 * 60, _assinatura: `talvez|${assinaturaDe(pernas)}`,
              });
              continue;
            }
            opcoes.push({
              id: `${trocas ? 't' : 'd'}-${pernas.map((x) => x.trip).join('-')}-${primeira.de}-${ultima.para}`,
              type: trocas ? 'fewest_transfers' : 'fastest', title: trocas ? 'Com transbordo' : 'Direto',
              badgeLabel: trocas ? `${trocas} ${trocas === 1 ? 'transbordo' : 'transbordos'}` : 'Direto',
              totalDurationMinutes: Math.round((chegada - agoraSegs) / 60),
              departureTime: hm(primeira.parte - dia.desvio - andarO * 60), arrivalTime: hm(chegada),
              walkingDistanceMeters: Math.round(metrosAPe * DESVIO_RUAS), walkingMinutes: andarTotal, transfersCount: trocas,
              legs, realtimeStatus: emDireto ? 'TEMPO_REAL' : 'PROGRAMADO', realtimeLabel: emDireto ? 'Tempo real' : 'Horário programado', relevantAlerts: [],
              _saida: primeira.parte - dia.desvio - andarO * 60,
              _chegada: chegada, _pontos: chegada + trocas * 6 * 60, // com transbordos, o que distingue um percurso são as viagens a seguir à primeira (o mesmo comboio apanhado a partir de várias linhas é uma só opção)
              _assinatura: assinaturaDe(pernas),
            });
          }
        };
        {
          // Um só RAPTOR no eixo de hoje: ontem (24:xx → 00:xx), hoje e amanhã (23:45 → 00:30) no mesmo percurso
          const dia = { desvio: 0 };
          const base = agoraSegs;
          const origensDe = (lista: Paragem[]) => {
            const out: Array<{ stop: number; t: number }> = [];
            for (const p of lista) { const i = ix.stopIdx.get(p.id); if (i !== undefined) out.push({ stop: i, t: base + custoAPe(p.minutos) }); }
            return out;
          };
          const origens = origensDe(O);
          if (origens.length && destinos.size) {
          const incluiAmanha = dias.some((d) => d.desvio < 0);
          const soHoje = dias.length === 1 && dias[0].desvio === 0;
          const limite = soHoje ? base + janela : Math.max(base + janela, incluiAmanha ? 30 * 3600 : base + janela);
          // Procura alargada: até às 6 h a seguir ao primeiro dia pedido, contadas no eixo de hoje. Só amanhã = até às 54:00
          // (com 30:00 fixas perdia-se tudo o que saía amanhã depois das 6 h, e o ecrã dizia que não havia ligações)
          const limiteAlargado = 30 * 3600 - Math.min(0, Math.max(...dias.map((d) => d.desvio)));
          const pedir = (orig: typeof origens, dest: typeof destinos, orcamentoMs: number, soModos?: number, folgaSemDireto?: number | ((feed: string) => number), soOperador?: string) =>
            // Nos dias seguintes procura-se o dia todo (até às 6 h do outro dia): antes só ia até à hora do pedido menos 8 h e,
            // pedido às 09:15 sem nada nesse dia, não chegava às partidas da manhã seguinte (testes de rotas de 16/12/2026)
            procurarSemPrender(ix, { origens: orig, destinos: dest, ativo: dias[0].ativo, dias: soOperador ? dias.map((d) => ({ ...d, ativo: (f: string) => (operadorDoFeed(f) === soOperador ? d.ativo(f) : NENHUM) })) : dias, maxK: soOperador ? 1 : maxKAtual, limiteSaida: janela > 3 * 3600 && incluiAmanha ? limiteAlargado : limite, orcamentoMs, soModos, folgaSemDireto, rt: dias[0].data ? camadaTempoReal(ix, dias[0].data) : undefined });
          const jornadas = await pedir(origens, destinos, Math.max(janela > 3 * 3600 ? 2000 : 2500, janela > 3 * 3600 ? PRAZO_FALLBACK_MS : 0));
          juntarJornadas(jornadas, dia);
          // O castigo de andar muito (custoAPe) entra na hora a que se chega à paragem: a 12 min a pé "chegava-se" aos 16 e
          // perdia-se o autocarro que passa aos 13 (Faro, Vamus 59, achado na comparação com o Transitous). Procura-se também
          // com o tempo real a pé; quem ordena e corta as opções continua a ser a escolha final, que pesa o esforço.
          if (O.some((p) => p.minutos > 8) || D.some((p) => p.minutos > 8)) {
            const oR: typeof origens = [];
            for (const p of O) { const i = ix.stopIdx.get(p.id); if (i !== undefined) oR.push({ stop: i, t: base + p.minutos * 60 }); }
            const dR = new Map<number, number>();
            for (const p of D) { const i = ix.stopIdx.get(p.id); if (i !== undefined) dR.set(i, p.minutos * 60); }
            if (oR.length && dR.size) juntarJornadas(await pedir(oR, dR, 1200), dia);
          }
          // Menos a pé: o motor só guarda o que chega mais cedo, por isso, se o melhor percurso obriga a andar muito até à
          // primeira paragem ou desde a última, procura-se outra vez só com as paragens mais perto. Ex.: São Bento → Aeroporto
          // (Porto): o metro D e depois o E chega à mesma hora que "11 min a pé até ao Bolhão e o E", mas quase sem andar.
          const melhor = jornadas.length ? jornadas.reduce((a, b) => (b.chegada < a.chegada ? b : a)) : null;
          if (melhor) {
            const pn = pernasDeJornada(ix, melhor);
            const aPeO = minO.get(pn[0].de) || 0, aPeD = aPeNoFim(pn[pn.length - 1].para).min;
            const OP = aPeO >= 7 ? O.filter((p) => p.minutos <= Math.max(3, aPeO - 4)) : O;
            const DP = aPeD >= 7 ? D.filter((p) => p.minutos <= Math.max(3, aPeD - 4)) : D;
            if ((OP !== O && OP.length) || (DP !== D && DP.length)) {
              const o2 = OP.length ? origensDe(OP) : origens, d2 = DP.length ? destinosDe(DP) : destinos;
              if (o2.length && d2.size) juntarJornadas(await pedir(o2, d2, 1200), dia);
            }
          }
          // O mesmo para o metro, o comboio e o barco: o percurso só de metro que o motor acha pode ser "11 min a pé até ao
          // Bolhão e o metro A", quando o D, à porta, leva ao mesmo A com um transbordo (São Bento → Matosinhos Sul)
          for (const [bit, classe] of [[BIT_METRO, MODO_METRO], [BIT_COMBOIO, MODO_COMBOIO], [BIT_BARCO, MODO_BARCO]] as const) {
            // de preferência a só desse meio (a que mistura autocarro pode andar pouco e a só de metro muito)
            const soDoModo = jornadas.filter((j) => j.rides.every((r) => ix.padroes[r.pat].modo === classe));
            const doModo = soDoModo.length ? soDoModo : jornadas.filter((j) => j.rides.some((r) => ix.padroes[r.pat].modo === classe));
            if (!doModo.length) continue;
            const pn = pernasDeJornada(ix, doModo.reduce((a, b) => (b.chegada < a.chegada ? b : a)));
            const aPeO = minO.get(pn[0].de) || 0, aPeD = aPeNoFim(pn[pn.length - 1].para).min;
            if (aPeO < 7 && aPeD < 7) continue;
            const OP = aPeO >= 7 ? O.filter((p) => p.minutos <= Math.max(3, aPeO - 4)) : O;
            const DP = aPeD >= 7 ? D.filter((p) => p.minutos <= Math.max(3, aPeD - 4)) : D;
            const o2 = OP.length ? origensDe(OP) : origens, d2 = DP.length ? destinosDe(DP) : destinos;
            if ((OP.length && OP !== O) || (DP.length && DP !== D)) juntarJornadas(await pedir(o2, d2, 600, bit), dia);
          }
          // As ligações diretas de outros operadores: chegam depois da melhor, por isso o motor deita-as fora, mas são outro bilhete e outro
          // percurso (Freamunde → Pólo Universitário: a 111 escondia sempre a 6613 da UNIR)
          {
            const diretos = operadoresDiretos(ix, origens, destinos.keys(), dias, base + 12 * 3600);
            for (const [op, d] of diretos) { operadoresVistos.set(op, Math.min(d.dep, operadoresVistos.get(op) ?? Infinity)); if (d.modo === MODO_RODOVIARIO) deAutocarro.add(op); }
            if (!extras.operador && melhor) {
              const jaDiretos = new Set(opcoes.filter((o) => o.transfersCount === 0).flatMap((o) => o.legs.map((l) => (l as { _perna?: Perna })._perna?.feed).filter(Boolean).map((f) => operadorDoFeed(f!))));
              const faltam = [...diretos].filter(([op, d]) => d.modo === MODO_RODOVIARIO && !jaDiretos.has(op)).sort((a, b) => a[1].dep - b[1].dep).slice(0, 4);
              for (const [op] of faltam) {
                juntarJornadas(await pedir(origens, destinos, 150, undefined, undefined, op), dia);
              }
            }
          }
          // A seguir: sair de casa depois da melhor (para quem a perde). O motor só dá, para cada número de transbordos, a que
          // chega primeiro; sem isto um terço das viagens ficava com uma só opção. A escolha final só as usa quando há poucas.
          if (melhor) {
            const pn = pernasDeJornada(ix, melhor);
            const base2 = pn[0].parte - (minO.get(pn[0].de) || 1) * 60 + 180; // 3 min depois
            const o3: Array<{ stop: number; t: number }> = [];
            for (const p of O) { const i = ix.stopIdx.get(p.id); if (i !== undefined) o3.push({ stop: i, t: base2 + custoAPe(p.minutos) }); }
            const antes = opcoes.length;
            if (o3.length) juntarJornadas(await pedir(o3, destinos, 500), dia);
            for (let i = antes; i < opcoes.length; i++) opcoes[i]._seguinte = true;
          }
          // Pedido para agora: o autocarro sem previsão em direto que passou na hora há pouco costuma vir atrasado (UNIR, 25/11/2026:
          // 2,5 min em média, metade com 2+ min). Procura-se outra vez deixando-o apanhar até à janela medida para o operador;
          // entra como alternativa marcada, nunca como a recomendada.
          if (paraAgora) juntarJornadas(await pedir(origens, destinos, 600, undefined, (feed) => janelaTalvez(feed, lis)), dia, true);
          }
        }
        feito = true;
      } catch (err: any) {
        console.warn('[Planeador] motor em memória falhou, a usar SQL:', err?.message || err);
        for (let i = opcoes.length - 1; i >= 0; i--) if (opcoes[i].id !== 'a-pe') opcoes.splice(i, 1);
      }
    }

    if (!feito) for (const dia of dias) {
      const base = agoraSegs + dia.desvio;
      // -------------------------------------------------------------- diretas
      const diretas = db.prepare(`
        SELECT a.trip_id AS trip, a.stop_id AS de, a.departure_secs AS parte, b.stop_id AS para, b.arrival_secs AS chega,
               b.stop_sequence - a.stop_sequence AS n, a.stop_sequence AS sa, b.stop_sequence AS sb, t.route_id AS route, t.service_id AS sv, t.feed_id AS feed, t.trip_headsign AS hs
        FROM stop_times a INDEXED BY idx_stop_times_stop
        JOIN stop_times b INDEXED BY idx_stop_times_trip_seq ON b.trip_id = a.trip_id AND b.stop_sequence > a.stop_sequence
        JOIN trips t ON t.trip_id = a.trip_id
        WHERE a.stop_id IN (${marcas(idsO.length)}) AND a.departure_secs BETWEEN ? AND ? AND a.pickup_type != 1
          AND b.stop_id IN (${marcas(idsD.length)})
      `).all(...idsO, base, base + JANELA_DIRETA, ...idsD) as any[];
      for (const r of diretas) {
        if (!dia.ativo(r.feed).has(r.sv)) continue;
        normalizarCmh(r);
        const andarO = minO.get(r.de) || 1, andarD = minD.get(r.para) || 1;
        if (r.parte < base + andarO * 60 - 30) continue; // não dá para chegar à paragem a tempo
        const chegada = (r.chega || r.parte) + andarD * 60 - dia.desvio;
        const perna: Perna = { trip: r.trip, route: r.route, feed: r.feed, destinoViagem: String(r.hs || '').trim(), de: r.de, para: r.para, parte: r.parte, chega: r.chega || r.parte, paragens: r.n, sa: r.sa, sb: r.sb };
        const saida = r.parte - dia.desvio - andarO * 60;
        opcoes.push({
          id: `d-${r.trip}-${r.de}-${r.para}`, type: 'fastest', title: 'Direto', badgeLabel: 'Direto',
          totalDurationMinutes: Math.round((chegada - agoraSegs) / 60),
          departureTime: hm(saida), arrivalTime: hm(chegada),
          walkingDistanceMeters: Math.round(((porId.get(`o:${r.de}`)?.dist || 0) + (porId.get(`d:${r.para}`)?.dist || 0)) * DESVIO_RUAS),
          walkingMinutes: andarO + andarD, transfersCount: 0,
          legs: [
            { mode: 'WALK', instruction: `Ir a pé até ${nomeDe(r.de)}`, durationMinutes: andarO, distanceMeters: Math.round((porId.get(`o:${r.de}`)?.dist || 0) * DESVIO_RUAS) },
            pernaTransito(perna, dia.desvio),
            { mode: 'WALK', instruction: `Ir a pé até ${destNome}`, durationMinutes: andarD, distanceMeters: Math.round((porId.get(`d:${r.para}`)?.dist || 0) * DESVIO_RUAS) },
          ],
          realtimeStatus: 'PROGRAMADO', realtimeLabel: 'Horário programado', relevantAlerts: [],
          _chegada: chegada, _pontos: chegada, _assinatura: assinaturaDe([perna]),
        });
      }

      // -------------------------------------------------------------- um transbordo
      const perna1 = db.prepare(`
        SELECT a.trip_id AS trip, a.stop_id AS de, a.departure_secs AS parte, b.stop_id AS para, b.arrival_secs AS chega,
               b.stop_sequence - a.stop_sequence AS n, a.stop_sequence AS sa, b.stop_sequence AS sb, t.route_id AS route, t.service_id AS sv, t.feed_id AS feed, t.trip_headsign AS hs
        FROM stop_times a INDEXED BY idx_stop_times_stop
        JOIN stop_times b INDEXED BY idx_stop_times_trip_seq ON b.trip_id = a.trip_id AND b.stop_sequence > a.stop_sequence
        JOIN trips t ON t.trip_id = a.trip_id
        WHERE a.stop_id IN (${marcas(idsO.length)}) AND a.departure_secs BETWEEN ? AND ? AND a.pickup_type != 1
      `).all(...idsO, base, base + JANELA_PERNA1) as any[];
      // Melhor chegada a cada paragem intermédia
      const chegaA = new Map<string, Perna>();
      for (const r of perna1) {
        if (!dia.ativo(r.feed).has(r.sv)) continue;
        normalizarCmh(r);
        const andarO = minO.get(r.de) || 1;
        if (r.parte < base + andarO * 60 - 30) continue;
        const ch = (r.chega || r.parte);
        const atual = chegaA.get(r.para);
        // a contar com o tempo a pé até à paragem de partida (sair mais tarde é melhor, a igual chegada)
        if (!atual || ch < atual.chega || (ch === atual.chega && r.parte > atual.parte)) {
          chegaA.set(r.para, { trip: r.trip, route: r.route, feed: r.feed, destinoViagem: String(r.hs || '').trim(), de: r.de, para: r.para, parte: r.parte, chega: ch, paragens: r.n, sa: r.sa, sb: r.sb });
        }
      }
      const perna2 = db.prepare(`
        SELECT a.trip_id AS trip, a.stop_id AS de, a.departure_secs AS parte, b.stop_id AS para, b.arrival_secs AS chega,
               b.stop_sequence - a.stop_sequence AS n, a.stop_sequence AS sa, b.stop_sequence AS sb, t.route_id AS route, t.service_id AS sv, t.feed_id AS feed, t.trip_headsign AS hs
        FROM stop_times b INDEXED BY idx_stop_times_stop
        JOIN stop_times a INDEXED BY idx_stop_times_trip_seq ON a.trip_id = b.trip_id AND a.stop_sequence < b.stop_sequence
        JOIN trips t ON t.trip_id = b.trip_id
        WHERE b.stop_id IN (${marcas(idsD.length)}) AND b.departure_secs BETWEEN ? AND ? AND a.pickup_type != 1
      `).all(...idsD, base + 5 * 60, base + JANELA_PERNA2) as any[];
      const partemDe = new Map<string, Perna[]>();
      for (const r of perna2) {
        if (!dia.ativo(r.feed).has(r.sv)) continue;
        normalizarCmh(r);
        const l = partemDe.get(r.de) || [];
        l.push({ trip: r.trip, route: r.route, feed: r.feed, destinoViagem: String(r.hs || '').trim(), de: r.de, para: r.para, parte: r.parte, chega: r.chega || r.parte, paragens: r.n, sa: r.sa, sb: r.sb });
        partemDe.set(r.de, l);
      }
      if (chegaA.size && partemDe.size) {
        // Coordenadas das paragens de transbordo (para trocar de paragem a pé)
        const ids = Array.from(new Set([...chegaA.keys(), ...partemDe.keys()]));
        const coords = new Map<string, { lat: number; lon: number }>();
        for (let i = 0; i < ids.length; i += 500) {
          const parte = ids.slice(i, i + 500);
          for (const r of db.prepare(`SELECT stop_id, stop_lat, stop_lon FROM stops WHERE stop_id IN (${marcas(parte.length)})`).all(...parte) as any[]) {
            coords.set(r.stop_id, { lat: r.stop_lat, lon: r.stop_lon });
          }
        }
        const grelha = new Map<string, string[]>();
        const celula = (lat: number, lon: number) => `${Math.floor(lat / 0.003)}:${Math.floor(lon / 0.004)}`;
        for (const id of partemDe.keys()) {
          const c = coords.get(id);
          if (!c) continue;
          const k = celula(c.lat, c.lon);
          grelha.set(k, [...(grelha.get(k) || []), id]);
        }
        for (const l of partemDe.values()) l.sort((a, b) => a.parte - b.parte);
        const melhorPorCombo = new Map<string, { p1: Perna; p2: Perna; andar: number; metros: number; chegada: number }>();
        for (const [x, p1] of chegaA) {
          const c = coords.get(x);
          if (!c) continue;
          const cy = Math.floor(c.lat / 0.003), cx = Math.floor(c.lon / 0.004);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            for (const y of grelha.get(`${cy + dy}:${cx + dx}`) || []) {
              const cyC = coords.get(y)!;
              const metros = x === y ? 0 : distM(c.lat, c.lon, cyC.lat, cyC.lon);
              if (metros > RAIO_TRANSBORDO) continue;
              const andar = x === y ? 0 : minutosAPe(metros);
              const pronto = p1.chega + andar * 60 + MARGEM_TRANSBORDO;
              for (const p2 of partemDe.get(y)!) {
                if (p2.parte < pronto) continue;
                if (p2.route === p1.route || p2.trip === p1.trip) continue;
                const chegada = p2.chega + (minD.get(p2.para) || 1) * 60 - dia.desvio;
                const combo = `${p1.route}>${p2.route}`;
                const atual = melhorPorCombo.get(combo);
                if (!atual || chegada < atual.chegada) melhorPorCombo.set(combo, { p1, p2, andar, metros, chegada });
                break; // a primeira que dá é a melhor para esta paragem
              }
            }
          }
        }
        for (const [combo, m] of melhorPorCombo) {
          const andarO = minO.get(m.p1.de) || 1, andarD = minD.get(m.p2.para) || 1;
          const legs: RouteLeg[] = [
            { mode: 'WALK', instruction: `Ir a pé até ${nomeDe(m.p1.de)}`, durationMinutes: andarO, distanceMeters: Math.round((porId.get(`o:${m.p1.de}`)?.dist || 0) * DESVIO_RUAS) },
            pernaTransito(m.p1, dia.desvio),
          ];
          if (m.andar > 0) legs.push({ mode: 'WALK', instruction: `Ir a pé até ${nomeDe(m.p2.de)} (transbordo)`, durationMinutes: m.andar, distanceMeters: Math.round(m.metros * DESVIO_RUAS) });
          legs.push(pernaTransito(m.p2, dia.desvio));
          legs.push({ mode: 'WALK', instruction: `Ir a pé até ${destNome}`, durationMinutes: andarD, distanceMeters: Math.round((porId.get(`d:${m.p2.para}`)?.dist || 0) * DESVIO_RUAS) });
          const saida = m.p1.parte - dia.desvio - andarO * 60;
          const metrosAPe = (porId.get(`o:${m.p1.de}`)?.dist || 0) + m.metros + (porId.get(`d:${m.p2.para}`)?.dist || 0);
          opcoes.push({
            id: `t-${m.p1.trip}-${m.p2.trip}`, type: 'fewest_transfers', title: 'Com transbordo', badgeLabel: '1 transbordo',
            totalDurationMinutes: Math.round((m.chegada - agoraSegs) / 60),
            departureTime: hm(saida), arrivalTime: hm(m.chegada),
            walkingDistanceMeters: Math.round(metrosAPe * DESVIO_RUAS), walkingMinutes: andarO + m.andar + andarD, transfersCount: 1,
            legs, realtimeStatus: 'PROGRAMADO', realtimeLabel: 'Horário programado', relevantAlerts: [],
            _chegada: m.chegada, _pontos: m.chegada + 6 * 60, _assinatura: combo,
          });
        }
      }
    }
  }
  };
  await executar();
  // Espera longa pela 1.ª partida (15+ min): uma linha que passa mais vezes um pouco mais longe (até ~20 min a pé) pode chegar
  // bem antes. Ex.: Rua das Cangostas (S. Pedro da Cova) → Campanhã às 11:20: o 8006 só passa às 12:12 e chega às 12:57; a pé
  // até à paragem do 801 em S. Pedro da Cova apanha-se o das 12:00 e o metro no Dragão, e chega-se ~20 min antes. Entra a
  // paragem mais perto de cada linha (e sentido) que as de até 900 m não servem; quem ordena continua a pesar o andar a pé.
  if (padroesDe && indicePronto()) {
    const emTr = opcoes.filter((o) => o.id !== 'a-pe' && !o._talvez && o._saida !== undefined);
    const espera = emTr.length ? Math.min(...emTr.map((o) => o._saida as number)) - agoraSegs : Infinity;
    if (espera >= ESPERA_PARA_ALARGAR) {
      const anel = (lat: number, lon: number, atuais: Paragem[]): Paragem[] => {
        const servidos = new Set<number>();
        for (const p of atuais) for (const x of padroesDe(p.id)) servidos.add(x);
        const ids = new Set(atuais.map((p) => p.id));
        const novas: Paragem[] = [];
        for (const p of paragensPerto(lat, lon, RAIO_ANEL, 600, semViagens)) {
          if (novas.length >= MAX_ANEL) break;
          if (ids.has(p.id) || p.dist <= RAIO_A_PE) continue;
          const novos = padroesDe(p.id).filter((x) => !servidos.has(x));
          if (!novos.length) continue;
          novas.push(p);
          for (const x of novos) servidos.add(x);
        }
        return paragensPelaRede(lat, lon, novas).filter((p) => p.minutos <= MAX_MIN_ANEL);
      };
      const maisO = anel(oLat, oLon, O), maisD = anel(dLat, dLon, D);
      if (maisO.length || maisD.length) {
        O = [...O, ...maisO];
        D = [...D, ...maisD];
        registarParagens();
        await executar();
      }
    }
  }
  // Sem nada em transporte a menos de ~900 m a pé de cada lado: tenta com mais caminhada (até ~1,5 km),
  // como faz o Google Maps ("801 e depois 19 min a pé"). As paragens e os minutos a pé ficam à vista.
  if (!opcoes.some((o) => o.id !== 'a-pe')) {
    const O2 = paragensPelaRede(oLat, oLon, paragensPerto(oLat, oLon, RAIO_LONGE, MAX_PARAGENS, semViagens, classeDoFeed, padroesDe));
    const D2 = paragensPelaRede(dLat, dLon, paragensPerto(dLat, dLon, RAIO_LONGE, MAX_PARAGENS, semViagens, classeDoFeed, padroesDe));
    const idsO = new Set(O.map((p) => p.id)), idsD = new Set(D.map((p) => p.id));
    if (O2.some((p) => !idsO.has(p.id)) || D2.some((p) => !idsD.has(p.id))) {
      O = juntarParagensNovas(O, O2); D = juntarParagensNovas(D, D2);
      registarParagens();
      await executar();
    }
  }

  const semNada = () => !opcoes.some((o) => o.id !== 'a-pe');
  const temTempo = () => Date.now() - inicioPlano < PRAZO_EXTRAS_MS;
  // Ainda nada: até ~3 km a pé de cada lado (a pé fica à vista; quem ordena pesa o esforço)
  if (semNada() && temTempo()) {
    const O3 = paragensPelaRede(oLat, oLon, paragensPerto(oLat, oLon, RAIO_MUITO_LONGE, MAX_PARAGENS, semViagens, classeDoFeed, padroesDe));
    const D3 = paragensPelaRede(dLat, dLon, paragensPerto(dLat, dLon, RAIO_MUITO_LONGE, MAX_PARAGENS, semViagens, classeDoFeed, padroesDe));
    const idsO3 = new Set(O.map((p) => p.id)), idsD3 = new Set(D.map((p) => p.id));
    if (O3.some((p) => !idsO3.has(p.id)) || D3.some((p) => !idsD3.has(p.id))) {
      O = juntarParagensNovas(O, O3); D = juntarParagensNovas(D, D3);
      registarParagens();
      await executar();
    }
  }
  // Viagem longa sem resposta: até 6 viagens (5 transbordos). Aldeia → cidade → Lisboa → Algarve precisa de 5 ou 6;
  // com 4 não havia percurso, embora cada metade existisse (testes de rotas de 16/12/2026)
  if (semNada() && distTotal > 30_000 && indicePronto() && temTempo()) {
    maxKAtual = 6;
    await executar();
  }

  // Nada nas próximas 3 h (o último serviço já passou, linha pouco frequente, fim de semana…): alarga a procura ao
  // resto do dia e ao dia seguinte todo, para a pessoa saber quando há a próxima ligação (a hora e o dia aparecem na opção).
  if (semNada() && indicePronto()) {
    janela = 16 * 3600;
    if (!dias.some((d) => d.desvio === -86400)) {
      const amanha = lis.plus({ days: 1 });
      dias.push({ desvio: -86400, ativo: servicos(amanha.toFormat('yyyyMMdd'), amanha.toFormat('cccc').toLowerCase()), data: amanha.toFormat('yyyyMMdd') });
    }
    await executar();
    // O dia de amanhã à parte: a viagem começa e acaba nesse dia, em vez de sair hoje e passar a noite numa estação
    if (semNada()) {
      const antes = dias.slice();
      dias.splice(0, dias.length, ...antes.filter((d) => d.desvio === -86400));
      await executar();
      dias.splice(0, dias.length, ...antes);
    }
  }
  // Nem amanhã (sábado → só há na segunda; ilhas com carreiras raras): o dia a seguir, só esse dia
  if (semNada() && indicePronto() && temTempo()) {
    const depois = lis.plus({ days: 2 });
    const antes = dias.splice(0, dias.length, { desvio: -2 * 86400, ativo: servicos(depois.toFormat('yyyyMMdd'), depois.toFormat('cccc').toLowerCase()) });
    await executar();
    dias.splice(0, dias.length, ...antes);
  }

  // Com as paragens longe (procuras de mais a pé), um transporte que chega depois de quem fosse a pé desde já não serve:
  // Requeixo → Azenhas (Aveiro), 4,5 km: «2,6 km a pé + comboio + 1,7 km a pé», 80 min, contra ~78 min a pé (16/12/2026).
  // Sai, e fica a opção a pé (até ~8 km; mais do que isso ninguém faz a pé e mostra-se o transporte que houver).
  if (distTotal <= 8000 && !opcoes.some((o) => o.id === 'a-pe')) {
    const minAPe = minutosAPe(distTotal);
    const chegaAPe = agoraSegs + minAPe * 60;
    const piores = opcoes.filter((o) => o.id !== 'a-pe' && o.walkingMinutes >= 25 && o._chegada >= chegaAPe);
    if (piores.length) {
      for (const o of piores) opcoes.splice(opcoes.indexOf(o), 1);
      opcoes.push({
        id: 'a-pe', type: 'least_walking', title: 'A pé', badgeLabel: 'A pé',
        totalDurationMinutes: minAPe, departureTime: hm(agoraSegs), arrivalTime: hm(chegaAPe),
        walkingDistanceMeters: Math.round(distTotal * DESVIO_RUAS), walkingMinutes: minAPe, transfersCount: 0,
        legs: [{ mode: 'WALK', instruction: `Ir a pé até ${destNome}`, durationMinutes: minAPe, distanceMeters: Math.round(distTotal * DESVIO_RUAS) }],
        realtimeStatus: 'PROGRAMADO', realtimeLabel: 'A pé', relevantAlerts: [],
        _chegada: chegaAPe, _pontos: chegaAPe, _assinatura: 'a-pe',
      });
    }
  }

  // Voltas sem sentido (25/12/2026, Barcelos num dia sem autocarros da cidade): «comboio até Nine e de volta a Barcelos», 3 h, para
  // um sítio a 23 min a pé
  const voltas = opcoes.filter((o) => eVoltaSemSentido(o, distTotal <= 8000 ? minutosAPe(distTotal) : Infinity));
  for (const o of voltas) opcoes.splice(opcoes.indexOf(o), 1);

  // Greve total sem serviços mínimos conhecidos a esta hora: não há comboios, a opção sai da lista.
  // Com serviços mínimos e a viagem dentro deles, fica marcada como incerta (reduzido).
  for (let i = opcoes.length - 1; i >= 0; i--) {
    const o = opcoes[i];
    if (o.id === 'a-pe') continue;
    const cortada = o.legs.some((l) => l.mode === 'TRANSIT' && l.greve && (l.greve.semServico || (l.greve.total && !l.greve.reduzido && !l.greve.garantido)));
    if (cortada) opcoes.splice(i, 1);
  }

  // Só um operador, com o metro ou o comboio a completar: ficam as viagens em que ele entra
  if (extras.operador && extras.comLigacao) {
    for (let i = opcoes.length - 1; i >= 0; i--) if (opcoes[i].id !== 'a-pe' && !opcoes[i].legs.some((l) => operadorDoFeed(String((l as { _perna?: Perna })._perna?.feed || '')) === extras.operador)) opcoes.splice(i, 1);
  }

  // ------------------------------------------------------------------ escolha das melhores
  // Ordena pela hora de chegada (cada transbordo "custa" 6 min) e evita repetir a mesma linha
  opcoes.sort((a, b) => a._pontos - b._pontos);
  const escolhidas: typeof opcoes = [];
  const vistas = new Set<string>();
  // Não vale a pena mostrar opções muito piores do que a melhor (chegam bem mais tarde)
  const melhorChegada = Math.min(...opcoes.filter((o) => o.id !== 'a-pe' && !o._talvez).map((o) => o._chegada));
  const tolerancia = Number.isFinite(melhorChegada) ? Math.max(20 * 60, 0.5 * (melhorChegada - agoraSegs)) : 0;
  // Uma opção é dominada por outra que chega antes (ou à mesma hora) e não dá mais trabalho: nem mais transbordos e a pé,
  // nem claramente mais esforço (minutos a pé + 7 por transbordo). Ex.: "3 autocarros, 44 min" ao lado de "metro + barco, 25 min";
  // "22 min a pé até ao barco" ao lado de "metro + barco" que chega antes.
  const esforco = (x: { walkingMinutes: number; transfersCount: number }) => x.walkingMinutes + 7 * x.transfersCount;
  // Sem autocarros (só metro, comboio, barco) é outra viagem: não apanha trânsito e é a que quem conhece a zona escolhe. Não é
  // "pior em tudo" do que uma com autocarro que chega antes, se não andar muito mais nem tiver mais transbordos. Ex.: Parque
  // Nascente → Parque Maia ao domingo, "metro F + C" desaparecia por "autocarro 205 + metro C" chegar 16 min antes.
  const poupaAutocarro = (o: typeof opcoes[0], e: typeof opcoes[0]) => autocarrosDe(o) < autocarrosDe(e)
    && o.walkingMinutes <= e.walkingMinutes + 6 && o.transfersCount <= e.transfersCount + 1;
  // Uma opção com greve à hora da viagem (pode não circular) não esconde outra sem greve
  const comGreve = (x: typeof opcoes[0]) => x.id !== 'a-pe' && greveNaOpcao(x) === 2;
  const domina = (e: typeof opcoes[0], o: typeof opcoes[0]) => e.id !== 'a-pe' && e !== o && !(comGreve(e) && !comGreve(o)) && e._chegada <= o._chegada && (
    (e.transfersCount <= o.transfersCount && e.walkingMinutes <= o.walkingMinutes + 2) || esforco(e) <= esforco(o) - 3)
    && !poupaAutocarro(o, e);
  // O mesmo transbordo apanhado de um autocarro ou do metro são opções diferentes
  const chave = (o: typeof opcoes[0]) => (autocarrosDe(o) ? o._assinatura : `${o._assinatura}|sem-autocarro`);
  // As que andam muito mais do que a que anda menos (paragens mais longe, ver ESPERA_PARA_ALARGAR) entram no máximo 2 vezes,
  // e há sempre uma das que andam pouco: "8006 + 8017, 8 min a pé" não pode sumir por haver três com 25+ min a pé que chegam antes.
  // (a que anda pouco pode chegar até ao dobro da tolerância depois da melhor: ir mais longe a pé não a pode esconder)
  const comparaveis = opcoes.filter((x) => x.id !== 'a-pe' && !x._talvez && !x._seguinte && Number.isFinite(melhorChegada) && x._chegada - melhorChegada <= 2 * tolerancia);
  const menosAPeTodas = comparaveis.length ? Math.min(...comparaveis.map((x) => x.walkingMinutes)) : Infinity;
  const andaMuito = (x: typeof opcoes[0]) => x.id !== 'a-pe' && x.walkingMinutes > menosAPeTodas + 12;
  const longasAdmitidas = new Set(comparaveis.filter((x) => andaMuito(x) && x._chegada - melhorChegada <= tolerancia).sort(ordemDasOpcoes).slice(0, 2));
  for (const o of opcoes) {
    if (o._seguinte) continue; // as que saem mais tarde só entram no fim, se houver poucas
    if (o._talvez) continue; // "pode ainda não ter passado" entra à parte, no fim
    if (vistas.has(chave(o))) continue;
    if (o.id !== 'a-pe' && Number.isFinite(melhorChegada) && o._chegada - melhorChegada > tolerancia) continue;
    // Transbordos que não ganham nada à melhor direta não interessam
    const melhorDireta = escolhidas.find((e) => e.transfersCount === 0 && e.id !== 'a-pe');
    // (a não ser que ande bem menos: metro D + E no Porto em vez de 11 min a pé até ao E)
    if (o.transfersCount > 0 && melhorDireta && o._chegada >= melhorDireta._chegada - 3 * 60 && o.walkingMinutes > melhorDireta.walkingMinutes - 5) continue;
    // Pior em tudo do que uma já escolhida (chega mais tarde, com mais ou os mesmos transbordos e sem andar menos): não acrescenta nada.
    // Ex.: Almada → Cais do Sodré, "3 autocarros, 44 min" ao lado de "metro + barco, 25 min".
    if (o.id !== 'a-pe' && escolhidas.some((e) => domina(e, o))) continue;
    if (andaMuito(o) && !longasAdmitidas.has(o)) continue;
    vistas.add(chave(o));
    escolhidas.push(o);
    if (escolhidas.length >= 4) break;
  }
  // Segunda passagem, por ordem de chegada (a ordem acima é pela chegada com 6 min por transbordo, e uma opção pode ter
  // entrado antes da que a domina)
  {
    const porChegada = [...escolhidas].sort((a, b) => a._chegada - b._chegada || esforco(a) - esforco(b));
    const mantidas: typeof opcoes = [];
    for (const o of porChegada) if (o.id === 'a-pe' || !mantidas.some((e) => domina(e, o))) mantidas.push(o);
    escolhidas.splice(0, escolhidas.length, ...escolhidas.filter((o) => mantidas.includes(o)));
  }
  // Cada meio de transporte que serve a viagem aparece pelo menos uma vez (o metro, que quase sempre pede transbordo, não pode
  // sumir só porque um autocarro direto chega uns minutos antes), desde que não chegue muito mais tarde do que a melhor opção.
  const garantidas = new Set<string>();
  if (Number.isFinite(melhorChegada)) {
    for (const modo of MODOS_A_GARANTIR) {
      if (escolhidas.some((e) => usaModo(e, modo))) continue;
      // …mas não à custa de muito mais trabalho (mais 12 min a pé do que a que anda menos, ou dois transbordos a mais)
      const emTransito = escolhidas.filter((e) => e.id !== 'a-pe');
      const menosAPe = emTransito.length ? Math.min(...emTransito.map((e) => e.walkingMinutes)) : Infinity;
      const menosTrocas = emTransito.length ? Math.min(...emTransito.map((e) => e.transfersCount)) : Infinity;
      const candidatas = opcoes
        .filter((x) => x.id !== 'a-pe' && !x._talvez && !vistas.has(chave(x)) && usaModo(x, modo) && x._chegada - melhorChegada <= tolerancia
          && x.walkingMinutes <= menosAPe + 11 && x.transfersCount <= menosTrocas + 1)
        // a melhor do meio de transporte: chega cedo e dá pouco trabalho
        .sort((a, b) => (a._chegada + esforco(a) * 60) - (b._chegada + esforco(b) * 60));
      const extra = candidatas[0];
      if (!extra) continue;
      vistas.add(chave(extra));
      escolhidas.push(extra);
      garantidas.add(extra.id);
    }
    // Todas com greve (ex.: metro E para o Aeroporto na greve da Metro do Porto): junta a melhor sem greve, mesmo que chegue
    // bem mais tarde (até 2 h depois), porque as outras podem não circular
    const emTransito = escolhidas.filter((e) => e.id !== 'a-pe');
    if (emTransito.length && emTransito.every(comGreve)) {
      const semGreve = opcoes
        .filter((x) => x.id !== 'a-pe' && !x._talvez && !comGreve(x) && !vistas.has(chave(x)) && x._chegada - melhorChegada <= 2 * 3600)
        .sort((a, b) => (a._chegada + esforco(a) * 60) - (b._chegada + esforco(b) * 60))[0];
      if (semGreve) {
        vistas.add(chave(semGreve));
        escolhidas.push(semGreve);
        garantidas.add(semGreve.id);
      }
    }
    // Uma que anda pouco (até 6 min mais do que a que anda menos), a melhor delas
    if (!escolhidas.some((e) => e.id !== 'a-pe' && e.walkingMinutes <= menosAPeTodas + 6)) {
      const poucoAPe = comparaveis
        .filter((x) => !vistas.has(chave(x)) && x.walkingMinutes <= menosAPeTodas + 6)
        .sort((a, b) => (a._chegada + esforco(a) * 60) - (b._chegada + esforco(b) * 60))[0];
      if (poucoAPe) {
        vistas.add(chave(poucoAPe));
        escolhidas.push(poucoAPe);
        garantidas.add(poucoAPe.id);
      }
    }
    // A que chega mesmo mais cedo está sempre lá, se ganhar 5+ min às outras: pedir mais a pé ou mais um transbordo pesa na ordem,
    // mas não a pode esconder (e «Mais rápido» tem de ser verdade). Amadora → Loures, 23/12/2026: 09:29 em vez de 09:39.
    {
      const maisCedoEscolhida = Math.min(...escolhidas.filter((e) => e.id !== 'a-pe').map((e) => e._chegada));
      const maisCedo = comparaveis.filter((x) => x._chegada <= maisCedoEscolhida - 5 * 60)
        .sort((a, b) => a._chegada - b._chegada || esforco(a) - esforco(b))[0];
      if (maisCedo) {
        vistas.add(chave(maisCedo));
        escolhidas.push(maisCedo);
        garantidas.add(maisCedo.id);
      }
    }
    // Poucas opções (uma ou duas): junta as que saem mais tarde, para quem perde a primeira
    const emTr = () => escolhidas.filter((e) => e.id !== 'a-pe').length;
    if (emTr() && emTr() < 3) {
      const ids = new Set(escolhidas.map((e) => e.id));
      const seguintes = opcoes
        .filter((x) => x._seguinte && !ids.has(x.id) && x._chegada - melhorChegada <= tolerancia
          && !escolhidas.some((e) => e._assinatura === x._assinatura && e._chegada === x._chegada))
        .sort(ordemDasOpcoes);
      const ja = new Set<string>();
      for (const x of seguintes) {
        if (emTr() >= 3) break;
        const k = `${x._assinatura}@${x._saida}`;
        if (ja.has(k)) continue;
        // uma que sai à mesma hora ou depois e é melhor em tudo já lá está
        // (ou qualquer uma das escolhidas: sai à mesma hora ou depois, chega antes e anda menos, como o 8006 + 8017 ao lado do 801 seguinte)
        if (escolhidas.some((e) => domina(e, x) && (e._saida ?? 0) >= (x._saida ?? 0))) continue;
        ja.add(k);
        escolhidas.push(x);
      }
    }
    // Outro operador com ligação direta (outro bilhete, outro percurso): a melhor de cada um, no máximo duas, se não chegar muito depois
    // (até pouco mais do dobro do tempo da melhor, com 20 min pelo menos)
    if (!extras.operador && deAutocarro.size > 1) {
      const opsDe = (o: typeof opcoes[0]) => o.legs.map((l) => (l as { _perna?: Perna })._perna?.feed).filter(Boolean).map((f) => operadorDoFeed(f!));
      const folga = Math.max(20 * 60, 1.25 * (melhorChegada - agoraSegs));
      let n = 0;
      for (const op of deAutocarro) {
        if (n >= 2 || escolhidas.some((e) => opsDe(e).includes(op))) continue;
        const menosAPe = Math.min(...escolhidas.filter((e) => e.id !== 'a-pe').map((e) => e.walkingMinutes), 99);
        const extra = opcoes.filter((x) => x.id !== 'a-pe' && x.transfersCount === 0 && !x._talvez && opsDe(x).includes(op) && !vistas.has(chave(x)) && x._chegada - melhorChegada <= folga && x.walkingMinutes <= menosAPe + 11)
          .sort((a, b) => (a._chegada + esforco(a) * 60) - (b._chegada + esforco(b) * 60))[0];
        if (!extra) continue;
        vistas.add(chave(extra)); escolhidas.push(extra); garantidas.add(extra.id); n++;
      }
    }
    // "Pode ainda não ter passado": o autocarro que devia ter passado há 1–2 min, só se chegar bem antes (3+ min) da melhor garantida
    const garantidaMaisCedo = Math.min(...escolhidas.filter((e) => e.id !== 'a-pe').map((e) => e._chegada));
    const talvez = opcoes.filter((x) => x._talvez && x._chegada <= garantidaMaisCedo - 180)
      .sort((a, b) => a._chegada - b._chegada || a.walkingMinutes - b.walkingMinutes)[0];
    if (talvez) escolhidas.push(talvez);
    // No máximo 5 (é o que a app mostra): saem as piores das que não são a única do seu meio de transporte
    while (escolhidas.length > MAX_OPCOES) {
      const sai = [...escolhidas].reverse().find((e) => e.id !== 'a-pe' && !e._talvez && !garantidas.has(e.id) && !MODOS_A_GARANTIR.some((m) => usaModo(e, m) && escolhidas.filter((x) => usaModo(x, m)).length === 1));
      if (!sai) break;
      escolhidas.splice(escolhidas.indexOf(sai), 1);
    }
  }
  // Mostra-se pela melhor opção (tempo até chegar mais o esforço: a pé, transbordos, autocarros; ver custoDaOpcao), não só pela
  // hora de chegada: "metro F + C, 6 min a pé" à frente de "autocarro + comboio + autocarro, 21 min a pé" que chega 6 min antes
  escolhidas.sort(ordemDasOpcoes);
  escolhidas.splice(0, escolhidas.length, ...aPeLongoAtrasDoTransporte(escolhidas));
  depoisDaRecomendada(escolhidas);
  // Percursos para desenhar no mapa (só das opções escolhidas): as paragens de cada viagem e os troços a pé
  const qPontos = db.prepare(
    `SELECT s.stop_lat AS lat, s.stop_lon AS lon, s.stop_name AS nome FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
     WHERE st.trip_id = ? AND st.stop_sequence BETWEEN ? AND ? ORDER BY st.stop_sequence`,
  );
  // As viagens da Carris Metropolitana (feed "cmh") têm as paragens como "cmh:<id>" nos horários e "cm:<id>" na tabela das
  // paragens: o JOIN não as acha e o troço ficava sem pontos (e o troço a pé seguinte saía do sítio errado)
  const qParagensDaViagem = db.prepare('SELECT stop_id FROM stop_times WHERE trip_id = ? AND stop_sequence BETWEEN ? AND ? ORDER BY stop_sequence');
  const qParagem = db.prepare('SELECT stop_lat AS lat, stop_lon AS lon, stop_name AS nome FROM stops WHERE stop_id = ?');
  const idDaParagem = (id: string) => (id.startsWith('cmh:') ? `cm:${id.slice(4)}` : id.startsWith('unirh:') ? `unir:${id.slice(6)}` : id);
  const paragem = (id: string) => qParagem.get(idDaParagem(id)) as { lat: number; lon: number; nome: string } | undefined;
  // Operadores que a pessoa pode escolher: os das opções à vista e os que têm ligação direta mais tarde
  const operadores: OperadorDaViagem[] = [];
  if (!extras.operador) {
    const ids = new Set<string>();
    for (const o of escolhidas) for (const l of o.legs) { const f = (l as { _perna?: Perna })._perna?.feed; if (f) ids.add(operadorDoFeed(f)); }
    for (const [op] of [...operadoresVistos].sort((a, b) => a[1] - b[1])) ids.add(op);
    for (const id of ids) operadores.push({ id, nome: nomeCurtoOperador(nomeOperador(id)) });
  }
  const pernaDaLeg = new WeakMap<object, Perna>();
  for (const o of escolhidas) {
    const pernasDaOpcao: Perna[] = [];
    let todasComPerna = true;
    for (const l of o.legs as any[]) {
      const p: Perna | undefined = l._perna;
      delete l._perna;
      if (p) pernaDaLeg.set(l, p);
      if (l.mode === 'TRANSIT') { if (p) pernasDaOpcao.push(p); else todasComPerna = false; }
      if (l.mode === 'TRANSIT' && p) {
        try {
          if (p.sa != null && p.sb != null) {
            l.pontos = (qPontos.all(p.trip, p.sa, p.sb) as Array<{ lat: number; lon: number; nome: string }>)
              .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
            if (l.pontos.length < 2) {
              l.pontos = (qParagensDaViagem.all(p.trip, p.sa, p.sb) as Array<{ stop_id: string }>)
                .map((r) => paragem(r.stop_id))
                .filter((x): x is { lat: number; lon: number; nome: string } => !!x && Number.isFinite(x.lat) && Number.isFinite(x.lon));
            }
          }
          // sem a sequência da viagem: pelo menos onde se entra e onde se sai
          if (!l.pontos || l.pontos.length < 2) {
            const a = paragem(p.de), b = paragem(p.para);
            if (a && b && Number.isFinite(a.lat) && Number.isFinite(b.lat)) l.pontos = [a, b];
          }
        } catch { /* sem desenho, o resto funciona */ }
        juntarCaminho(l, p.trip);
      }
    }
    ligarTrocosAPe(o.legs, { lat: oLat, lon: oLon }, { lat: dLat, lon: dLon });
    // Título Andante (só com dados oficiais e certeza; senão a opção vai sem preço)
    if (todasComPerna && pernasDaOpcao.length) {
      const tarifa = tarifaDaViagem(pernasDaOpcao, agora);
      if (tarifa) o.tarifa = tarifa;
    }
  }
  // Troços a pé pelas ruas: desenho, metros e minutos do caminho a sério (e fora as opções que deixam de dar)
  const ixRuas = indicePronto();
  let recomecar = false;
  const pelasRuas = trocosPelasRuas(escolhidas, agoraSegs, (de, para, min, cabe) => {
    const a = pernaDaLeg.get(de), b = pernaDaLeg.get(para);
    if (ixRuas && a && b && aprenderTransbordo(ixRuas, a.para, b.de, min) && !cabe) recomecar = true;
  });
  // Um dos percursos escolhidos não dá (pelas ruas o transbordo demora mais do que o tempo que há): em vez de mostrar só os que
  // sobram, procura-se outra vez já com o tempo certo. Só acontece na primeira vez que se usa esse transbordo.
  if (recomecar && (extras.repetida || 0) < 3 && Date.now() - inicioPlano < 2500) {
    return planearViagem(oLat, oLon, dLat, dLon, destNome, agora, { ...extras, repetida: (extras.repetida || 0) + 1 });
  }
  if (pelasRuas.length !== escolhidas.length) escolhidas.splice(0, escolhidas.length, ...pelasRuas);
  // «A pé» que ficou em linha reta (sem caminho pelas ruas) por cima de um rio ou do mar não é uma opção
  for (let i = escolhidas.length - 1; i >= 0; i--) {
    const o = escolhidas[i];
    if (o.id === 'a-pe' && (o.legs[0] as any)?.pontos?.length === 2 && semRuasPeloMeio(oLat, oLon, dLat, dLon)) escolhidas.splice(i, 1);
  }
  escolhidas.sort(ordemDasOpcoes);
  escolhidas.splice(0, escolhidas.length, ...aPeLongoAtrasDoTransporte(escolhidas));
  depoisDaRecomendada(escolhidas);

  // a "pode ainda não ter passado" nunca é a recomendada nem a mais rápida (não é garantida)
  const garantidasFinais = escolhidas.filter((o) => !o._talvez);
  const melhor = garantidasFinais.filter((o) => o.id !== 'a-pe' && greveNaOpcao(o) < 2)[0]
    || garantidasFinais.filter((o) => o.id !== 'a-pe')[0];
  const maisRapida = maisRapidaDe(garantidasFinais);
  const routes = escolhidas.map(({ _chegada, _pontos, _assinatura, _saida, _seguinte, _talvez, ...resto }) => {
    // Só aparecem quando a viagem sai ou chega noutro dia (0 = hoje): "Sair amanhã às 07:10"
    const o: typeof resto = { ...resto };
    {
      // a pé: sai agora (que pode já ser o dia seguinte, numa hora escolhida) e pode chegar depois da meia-noite
      const saida = o.id === 'a-pe' ? agoraSegs : _saida;
      const dc = Math.floor(_chegada / 86400), ds = saida !== undefined ? Math.floor(saida / 86400) : 0;
      if (dc > 0) o.arrivalDayOffset = dc;
      if (ds > 0) o.departureDayOffset = ds;
    }
    if (maisRapida && o.id === maisRapida.id && greveNaOpcao(o) < 2) return { ...o, highlight: 'mais_rapido' as const, badgeLabel: o.transfersCount ? `Mais rápido · ${o.transfersCount} ${o.transfersCount === 1 ? 'transbordo' : 'transbordos'}` : 'Mais rápido' };
    if (melhor && o.id === melhor.id) {
      const haMaisRapidaComGreve = !!(maisRapida && maisRapida.id !== o.id && greveNaOpcao(maisRapida) === 2 && greveNaOpcao(o) === 0);
      if (haMaisRapidaComGreve) return { ...o, highlight: 'sem_greve' as const, badgeLabel: 'Sem greve' };
      return { ...o, highlight: 'melhor' as const, badgeLabel: 'Melhor opção' };
    }
    return o;
  });

  // ------------------------------------------------------------------ UNIR (o telemóvel completa)
  const unir: CandidatoUnir[] = [];
  // Com horários da UNIR na base, a UNIR já vem nos percursos normais: as pesquisas à parte (horas pela AMP) não fazem falta
  const uO = unirHorarios ? [] : paragensPerto(oLat, oLon, RAIO_A_PE, 400).filter((p) => p.feed === 'unir').slice(0, 25);
  const uD = unirHorarios ? [] : paragensPerto(dLat, dLon, RAIO_A_PE, 400).filter((p) => p.feed === 'unir').slice(0, 25);
  const queAnteriores = db.prepare(
    'SELECT stop_id AS id, stop_sequence AS seq FROM stop_routes WHERE route_id = ? AND direction_id = ? AND stop_sequence > ? AND stop_sequence < ? ORDER BY stop_sequence DESC LIMIT 3',
  );
  const quePercurso = db.prepare(
    `SELECT s.stop_lat AS lat, s.stop_lon AS lon, s.stop_name AS nome FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
     WHERE sr.route_id = ? AND sr.direction_id = ? AND sr.stop_sequence BETWEEN ? AND ? ORDER BY sr.stop_sequence`,
  );
  /** Paragens anteriores a `sb` e percurso entre `sa` e `sb`, para a app completar a hora da UNIR e desenhar a linha */
  const detalheLinhaUnir = (route: string, sentido: number, sa: number, sb: number) => {
    const pontos = (quePercurso.all(route, sentido, sa, sb) as Array<{ lat: number; lon: number; nome: string }>)
      .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
    // O desenho da linha pela estrada (feito pelo mapa de estradas), cortado entre a paragem onde se entra e a de saída
    const caminho = caminhoDoTrocoUnir(route, sentido, pontos);
    return {
      anteriores: (queAnteriores.all(route, sentido, sa, sb) as Array<{ id: string; seq: number }>)
        .map((a) => ({ codigo: a.id.replace(/^unir:/, ''), passos: sb - a.seq })),
      pontos,
      ...(caminho ? { caminho } : {}),
    };
  };
  try {
    if (uO.length && uD.length) {
      const rows = db.prepare(`
        SELECT a.route_id AS route, a.direction_id AS sentido, a.stop_id AS de, a.stop_sequence AS sa, b.stop_id AS para, b.stop_sequence AS sb
        FROM stop_routes a JOIN stop_routes b ON b.route_id = a.route_id AND b.direction_id = a.direction_id AND b.stop_sequence > a.stop_sequence
        WHERE a.stop_id IN (${marcas(uO.length)}) AND b.stop_id IN (${marcas(uD.length)})
      `).all(...uO.map((p) => p.id), ...uD.map((p) => p.id)) as Array<{ route: string; sentido: number; de: string; sa: number; para: string; sb: number }>;
      const mO = new Map(uO.map((p) => [p.id, p])), mD = new Map(uD.map((p) => [p.id, p]));
      const melhor = new Map<string, { r: typeof rows[0]; custo: number }>();
      for (const r of rows) {
        const custo = mO.get(r.de)!.minutos + mD.get(r.para)!.minutos + (r.sb - r.sa) * 0.8;
        const k = `${r.route}|${r.sentido}`;
        const a = melhor.get(k);
        if (!a || custo < a.custo) melhor.set(k, { r, custo });
      }
      for (const { r } of Array.from(melhor.values()).sort((a, b) => a.custo - b.custo).slice(0, 5)) {
        const l = linha(r.route);
        const po = mO.get(r.de)!, pd = mD.get(r.para)!;
        unir.push({
          ...detalheLinhaUnir(r.route, r.sentido, r.sa, r.sb),
          linha: l?.short || r.route.replace(/^unir:/, ''), nome: l?.long || '', cor: l?.cor || COR_MARCA_OPERADOR.unir, sentido: r.sentido, paragens: r.sb - r.sa,
          origem: { codigo: r.de.replace(/^unir:/, ''), nome: po.nome, metros: Math.round(po.dist * DESVIO_RUAS), minutos: po.minutos },
          destino: { codigo: r.para.replace(/^unir:/, ''), nome: pd.nome, metros: Math.round(pd.dist * DESVIO_RUAS), minutos: pd.minutos },
        });
      }
    }
  } catch (err: any) {
    console.warn('[Planeador] UNIR:', err?.message || err);
  }

  // ------------------------------------------------------------------ UNIR em qualquer combinação (modo geral)
  // A UNIR não tem horários aqui, por isso entra na pesquisa com tempos ESTIMADOS (espera média + ~90 s por paragem) só para
  // DESCOBRIR combinações: qualquer mistura de linhas normais (com horas reais) e da UNIR. Cada combinação é partida na
  // primeira linha da UNIR: [viagem normal até lá] + [linha da UNIR] + [o que falta]. A app pede a hora real da UNIR à AMP
  // e volta a perguntar ao servidor como continuar a partir de onde se sai (até 3 níveis).
  const modoLig = extras.nivel !== undefined;
  const nivelLig = Math.max(0, Math.min(2, extras.nivel ?? 0));
  const ligacoes: LigacaoUnir[] = [];
  const emTransitoReg = routes.filter((r) => r.id !== 'a-pe');
  const aPeReg = emTransitoReg.length ? Math.min(...emTransitoReg.map((r) => r.walkingMinutes)) : 0;
  const fracoReg = !emTransitoReg.length || aPeReg > 9 || emTransitoReg[0].transfersCount > 0 || emTransitoReg[0].totalDurationMinutes > 45;
  if (modoLig && !unirHorarios && (fracoReg || uO.length || uD.length)) {
    try {
      const ix = indicePronto();
      const dia = dias[0];
      if (ix) {
        const base = agoraSegs + dia.desvio;
        const oAll = paragensPerto(oLat, oLon, RAIO_A_PE, 45);
        const dAll = paragensPerto(dLat, dLon, RAIO_A_PE, 45);
        const mOa = new Map(oAll.map((p) => [p.id, p])), mDa = new Map(dAll.map((p) => [p.id, p]));
        const origens: Array<{ stop: number; t: number }> = [];
        for (const p of oAll) { const i = ix.stopIdx.get(p.id); if (i !== undefined) origens.push({ stop: i, t: base + p.minutos * 60 }); }
        const destinosS = new Map<number, number>();
        for (const p of dAll) { const i = ix.stopIdx.get(p.id); if (i !== undefined) destinosS.set(i, p.minutos * 60); }
        if (origens.length && destinosS.size) {
          const js = procurarComUnir(ix, { origens, destinos: destinosS, ativo: dia.ativo, maxK: 4, limiteSaida: base + 3 * 3600, orcamentoMs: 900 });
          // pior chegada que ainda interessa: quando o percurso normal é bom, só se for melhor; senão, com a folga habitual
          const limiteLig = Number.isFinite(melhorChegada) ? melhorChegada + (fracoReg ? (20 + Math.min(10, Math.max(0, aPeReg - 9) * 0.75)) * 60 : 0) : Infinity;
          const qNome = db.prepare('SELECT stop_name AS nome, stop_lat AS lat, stop_lon AS lon FROM stops WHERE stop_id = ?');
          const infoParagem = (id: string) => {
            const r = qNome.get(id) as { nome: string; lat: number; lon: number } | undefined;
            return { nome: String(r?.nome || ''), lat: Number(r?.lat), lon: Number(r?.lon) };
          };
          const qPontosL = db.prepare(
            `SELECT s.stop_lat AS lat, s.stop_lon AS lon, s.stop_name AS nome FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
             WHERE st.trip_id = ? AND st.stop_sequence BETWEEN ? AND ? ORDER BY st.stop_sequence`,
          );
          const candidatas = js
            .filter((j) => j.rides.some((r) => ix.padroes[r.pat].freq))
            .sort((a, b) => a.chegada - b.chegada || a.k - b.k);
          const vistas = new Set<string>();
          const maximo = nivelLig === 0 ? 6 : nivelLig === 1 ? 4 : 2;
          const maxNaoFim = nivelLig === 0 ? 4 : nivelLig === 1 ? 2 : 0;
          let naoFim = 0;
          for (const j of candidatas) {
            if (ligacoes.length >= maximo) break;
            if (j.chegada - dia.desvio > limiteLig) continue;
            const m = j.rides.findIndex((r) => ix.padroes[r.pat].freq);
            const ru = j.rides[m];
            const fim = m === j.rides.length - 1;
            if (!fim && (nivelLig >= 2 || naoFim >= maxNaoFim)) continue; // no último nível só cabem ligações que chegam ao destino; e cada continuação custa um pedido
            const pu = ix.padroes[ru.pat];
            const idB = ix.stopId[pu.stops[ru.b]], idA = ix.stopId[pu.stops[ru.a]];
            const sig = `${j.rides.slice(0, m).map((r) => ix.padroes[r.pat].tripId[r.t]).join('>')}|${pu.route}|${pu.dir}|${idB}|${fim}`;
            if (vistas.has(sig)) continue; // uma só proposta por linha e paragem de embarque (a AMP escolhe a melhor saída)
            vistas.add(sig);
            const pB = infoParagem(idB), pA = infoParagem(idA);
            const l = linha(pu.route);

            // viagem normal até à paragem onde se apanha a UNIR (se a houver)
            let prefixo: TransitRouteOption | undefined, chegadaEpoch: number | undefined, transbordo: { lat: number; lon: number; nome: string } | undefined;
            let origemU: CandidatoUnir['origem'];
            if (m > 0) {
              const pernas = pernasDeJornada(ix, { ...j, rides: j.rides.slice(0, m) });
              const prim = pernas[0], ult = pernas[pernas.length - 1];
              const po = mOa.get(prim.de);
              const andarO = Math.max(1, po?.minutos || 1);
              const legs: RouteLeg[] = [
                { mode: 'WALK', instruction: `Ir a pé até ${nomeDe(prim.de)}`, durationMinutes: andarO, distanceMeters: Math.round((po?.dist || 0) * DESVIO_RUAS) },
              ];
              let metrosAPe = po?.dist || 0, andarTotal = andarO;
              pernas.forEach((pn, i) => {
                if (i > 0) {
                  const ant = pernas[i - 1];
                  if (ant.para !== pn.de) {
                    const a = ix.stopIdx.get(ant.para), b = ix.stopIdx.get(pn.de);
                    const mt = a !== undefined && b !== undefined ? distM(ix.lat[a], ix.lon[a], ix.lat[b], ix.lon[b]) : 0;
                    const min = Math.max(1, minutosAPe(mt));
                    legs.push({ mode: 'WALK', instruction: `Ir a pé até ${nomeDe(pn.de)} (transbordo)`, durationMinutes: min, distanceMeters: Math.round(mt * DESVIO_RUAS) });
                    metrosAPe += mt; andarTotal += min;
                  }
                }
                legs.push(pernaTransito(pn, dia.desvio));
              });
              for (const lg of legs as any[]) {
                const pn: Perna | undefined = lg._perna;
                delete lg._perna;
                if (lg.mode === 'TRANSIT' && pn?.sa != null && pn?.sb != null) {
                  try { lg.pontos = (qPontosL.all(pn.trip, pn.sa, pn.sb) as Array<{ lat: number; lon: number }>).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon)); } catch { /* sem desenho */ }
                  juntarCaminho(lg, pn.trip);
                }
              }
              const xi = ix.stopIdx.get(ult.para);
              const xLat = xi !== undefined ? ix.lat[xi] : pB.lat, xLon = xi !== undefined ? ix.lon[xi] : pB.lon;
              ligarTrocosAPe(legs, { lat: oLat, lon: oLon }, { lat: xLat, lon: xLon });
              const chegada = ult.chega - dia.desvio;
              const trocas = pernas.length - 1;
              prefixo = {
                id: `lp-${pernas.map((x) => x.trip).join('-')}-${ult.para}`,
                type: 'fewest_transfers', title: trocas ? 'Com transbordo' : 'Direto',
                badgeLabel: trocas ? `${trocas} ${trocas === 1 ? 'transbordo' : 'transbordos'}` : 'Direto',
                totalDurationMinutes: Math.max(1, Math.round((chegada - agoraSegs) / 60)),
                departureTime: hm(prim.parte - dia.desvio - andarO * 60), arrivalTime: hm(chegada),
                walkingDistanceMeters: Math.round(metrosAPe * DESVIO_RUAS), walkingMinutes: andarTotal, transfersCount: trocas,
                legs, realtimeStatus: 'PROGRAMADO', realtimeLabel: 'Horário programado', relevantAlerts: [],
              };
              chegadaEpoch = epocaMeiaNoite + chegada;
              transbordo = { lat: xLat, lon: xLon, nome: nomeDe(ult.para) };
              const mt = distM(xLat, xLon, pB.lat, pB.lon);
              origemU = { codigo: idB.replace(/^unir:/, ''), nome: pB.nome, metros: Math.round(mt * DESVIO_RUAS), minutos: mt < 15 ? 0 : minutosAPe(mt), lat: pB.lat, lon: pB.lon };
            } else {
              const po = mOa.get(idB);
              origemU = { codigo: idB.replace(/^unir:/, ''), nome: pB.nome, metros: Math.round((po?.dist || 0) * DESVIO_RUAS), minutos: po?.minutos ?? 0, lat: pB.lat, lon: pB.lon };
            }
            const pdD = fim ? mDa.get(idA) : undefined;
            const destinoU: CandidatoUnir['destino'] = fim
              ? { codigo: idA.replace(/^unir:/, ''), nome: pA.nome, metros: Math.round((pdD?.dist || 0) * DESVIO_RUAS), minutos: pdD?.minutos ?? 0, lat: pA.lat, lon: pA.lon }
              : { codigo: idA.replace(/^unir:/, ''), nome: pA.nome, metros: 0, minutos: 0, lat: pA.lat, lon: pA.lon };
            const candidato: CandidatoUnir = {
              ...detalheLinhaUnir(pu.route, pu.dir ?? 0, pu.fseq![ru.b], pu.fseq![ru.a]),
              linha: l?.short || pu.route.replace(/^unir:/, ''), nome: l?.long || '', cor: l?.cor || COR_MARCA_OPERADOR.unir, sentido: pu.dir ?? 0, paragens: ru.a - ru.b,
              origem: origemU, destino: destinoU,
            };
            if (!fim) naoFim++;
            ligacoes.push({
              ...(prefixo ? { prefixo, chegadaEpoch, transbordo } : {}),
              candidato, ponto: { lat: pA.lat, lon: pA.lon, nome: pA.nome }, fim,
              estimativa: Math.max(1, Math.round((j.chegada - dia.desvio - agoraSegs) / 60)),
            });
          }
        }
      }
    } catch (err: any) {
      console.warn('[Planeador] combinações gerais:', err?.message || err);
    }
  }

  // ------------------------------------------------------------------ UNIR + resto da rede (híbridas)
  // Perto do destino (ou da origem) só há paragens da UNIR, que não têm horários no servidor, e nenhuma
  // ligação direta serve: junta-se uma viagem normal (STCP, Metro, CP…) com uma linha da UNIR, nos dois
  // sentidos. A viagem normal vem calculada com horas; a UNIR é completada pelo telemóvel com a AMP.
  const hibridas: HibridaUnir[] = [];
  const pontes: PonteUnir[] = [];
  const emTransito = routes.filter((r) => r.id !== 'a-pe');
  // Só se procura quando o que há não é bom: nada em transporte, a pé mais de ~9 min (a UNIR pode ficar mais perto), com transbordos ou demorado
  const acessoFraco = !emTransito.length || Math.min(...emTransito.map((r) => r.walkingMinutes)) > 9
    || emTransito[0].transfersCount > 0 || emTransito[0].totalDurationMinutes > 45; // também quando o melhor percurso é lento ou com transbordos
  // Entra se chegar até 10 min depois do melhor percurso normal: o telemóvel mostra as duas e a pessoa escolhe
  // e mais ainda quando o melhor percurso normal obriga a andar muito a pé (cada minuto a pé a mais de 9 vale ~45 s de folga, até +10 min):
  // uma UNIR que poupa 10–15 min de caminhada compensa chegar um pouco mais tarde.
  const aPeMelhor = emTransito.length ? Math.min(...emTransito.map((r) => r.walkingMinutes)) : 0;
  const folgaHibrida = (10 + Math.min(10, Math.max(0, aPeMelhor - 9) * 0.75)) * 60;
  const limiteHibrida = Number.isFinite(melhorChegada) ? melhorChegada + folgaHibrida : Infinity;
  if (!modoLig && acessoFraco && (uO.length || uD.length)) {
    const ix = indicePronto();
    const prazo = Date.now() + 2500;
    if (ix) {
      const mDx = new Map(uD.map((p) => [p.id, p]));
      const mOx = new Map(uO.map((p) => [p.id, p]));
      const origensDo = (lista: Paragem[], t0: number) => {
        const out: Array<{ stop: number; t: number }> = [];
        for (const p of lista) { const i = ix.stopIdx.get(p.id); if (i !== undefined) out.push({ stop: i, t: t0 + p.minutos * 60 }); }
        return out;
      };
      const caminhoParaUnir = async () => {
        // Linhas da UNIR que passam perto do destino: a paragem mais próxima por linha e sentido
        const rows = db.prepare(`SELECT route_id AS route, direction_id AS sentido, stop_id AS para, stop_sequence AS sb FROM stop_routes WHERE stop_id IN (${marcas(uD.length)})`)
          .all(...uD.map((p) => p.id)) as Array<{ route: string; sentido: number; para: string; sb: number }>;
        const porLinha = new Map<string, { route: string; sentido: number; para: string; sb: number; minutos: number }>();
        for (const r of rows) {
          const p = mDx.get(r.para); if (!p) continue;
          const k = `${r.route}|${r.sentido}`;
          const a = porLinha.get(k);
          if (!a || p.minutos < a.minutos) porLinha.set(k, { ...r, minutos: p.minutos });
        }
        const linhasSel = Array.from(porLinha.values()).sort((a, b) => a.minutos - b.minutos).slice(0, 8);
        if (!linhasSel.length) return [];
        const qBordos = db.prepare(
          `SELECT sr.stop_id AS id, sr.stop_sequence AS seq, s.stop_name AS nome, s.stop_lat AS lat, s.stop_lon AS lon
           FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
           WHERE sr.route_id = ? AND sr.direction_id = ? AND sr.stop_sequence < ? AND sr.stop_sequence >= ? ORDER BY sr.stop_sequence`,
        );
        type Bordo = { linha: typeof linhasSel[0]; id: string; seq: number; nome: string; lat: number; lon: number; xs: Array<{ idx: number; dist: number }> };
        const bordos: Bordo[] = [];
        const alvos = new Set<number>();
        for (const l of linhasSel) {
          for (const b of qBordos.all(l.route, l.sentido, l.sb, l.sb - 45) as Array<{ id: string; seq: number; nome: string; lat: number; lon: number }>) {
            if (!Number.isFinite(b.lat) || !Number.isFinite(b.lon)) continue;
            const xs = paragensProximas(ix, b.lat, b.lon, RAIO_TRANSBORDO_UNIR).slice(0, 6);
            if (!xs.length) continue;
            bordos.push({ linha: l, id: b.id, seq: b.seq, nome: b.nome, lat: b.lat, lon: b.lon, xs });
            xs.forEach((x) => alvos.add(x.idx));
          }
        }
        if (!bordos.length) return [];
        const cands: Array<{ custo: number; b: Bordo; x: { idx: number; dist: number }; j: Jornada; dia: typeof dias[0] }> = [];
        for (const dia of dias) {
          const base = agoraSegs + dia.desvio;
          const origens = origensDo(O, base);
          if (!origens.length) continue;
          const todos = new Map<number, Jornada[]>();
          await procurarSemPrender(ix, {
            origens, destinos: new Map(Array.from(alvos, (i) => [i, 0] as [number, number])), ativo: dia.ativo,
            maxK: 3, limiteSaida: base + 2 * 3600, orcamentoMs: Math.max(400, prazo - Date.now()), todosAlvos: todos,
          });
          for (const b of bordos) for (const x of b.xs) {
            const js = todos.get(x.idx);
            if (!js) continue;
            let melhor: Jornada | null = null, melhorV = Infinity;
            for (const j of js) { const v = j.chegada + (j.rides.length - 1) * 360; if (v < melhorV) { melhorV = v; melhor = j; } }
            if (!melhor) continue;
            // hora estimada de chegada ao destino: (cada transbordo pesa 6 min), a pé até à UNIR, espera média, viagem, a pé até lá
            const custo = melhorV + minutosAPe(x.dist) * 60 + MIN_ESPERA_UNIR * 60 + (b.linha.sb - b.seq) * 90 + b.linha.minutos * 60;
            cands.push({ custo, b, x, j: melhor, dia });
          }
        }
        cands.sort((a, b) => a.custo - b.custo);
        const porLinhaN = new Map<string, number>();
        const porTransbordoN = new Map<number, number>();
        const vistos = new Set<string>();
        const escolhidas: typeof cands = [];
        for (const c of cands) {
          // só interessa se chegar antes do melhor percurso normal (que pode ser mau: muito a pé, muita espera)
          if (c.custo - c.dia.desvio > limiteHibrida) continue;
          const k = `${c.b.linha.route}|${c.b.linha.sentido}`;
          const sig = `${k}|${c.x.idx}`;
          if (vistos.has(sig) || (porLinhaN.get(k) || 0) >= 2 || (porTransbordoN.get(c.x.idx) || 0) >= 2) continue;
          vistos.add(sig);
          porLinhaN.set(k, (porLinhaN.get(k) || 0) + 1);
          porTransbordoN.set(c.x.idx, (porTransbordoN.get(c.x.idx) || 0) + 1);
          escolhidas.push(c);
          if (escolhidas.length >= 4) break;
        }
        const qPontos = db.prepare(
          `SELECT s.stop_lat AS lat, s.stop_lon AS lon, s.stop_name AS nome FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id
           WHERE st.trip_id = ? AND st.stop_sequence BETWEEN ? AND ? ORDER BY st.stop_sequence`,
        );
        const saida: HibridaUnir[] = [];
        for (const c of escolhidas) {
          const pernas = pernasDeJornada(ix, c.j);
          const prim = pernas[0];
          const andarO = minO.get(prim.de) || 1;
          const legs: RouteLeg[] = [
            { mode: 'WALK', instruction: `Ir a pé até ${nomeDe(prim.de)}`, durationMinutes: andarO, distanceMeters: Math.round((porId.get(`o:${prim.de}`)?.dist || 0) * DESVIO_RUAS) },
          ];
          let metrosAPe = porId.get(`o:${prim.de}`)?.dist || 0;
          let andarTotal = andarO;
          pernas.forEach((pn, i) => {
            if (i > 0) {
              const ant = pernas[i - 1];
              if (ant.para !== pn.de) {
                const a = ix.stopIdx.get(ant.para), b = ix.stopIdx.get(pn.de);
                const m = a !== undefined && b !== undefined ? distM(ix.lat[a], ix.lon[a], ix.lat[b], ix.lon[b]) : 0;
                const min = Math.max(1, minutosAPe(m));
                legs.push({ mode: 'WALK', instruction: `Ir a pé até ${nomeDe(pn.de)} (transbordo)`, durationMinutes: min, distanceMeters: Math.round(m * DESVIO_RUAS) });
                metrosAPe += m; andarTotal += min;
              }
            }
            legs.push(pernaTransito(pn, c.dia.desvio));
          });
          for (const l of legs as any[]) {
            const pn: Perna | undefined = l._perna;
            delete l._perna;
            if (l.mode === 'TRANSIT' && pn?.sa != null && pn?.sb != null) {
              try { l.pontos = (qPontos.all(pn.trip, pn.sa, pn.sb) as Array<{ lat: number; lon: number }>).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon)); } catch { /* sem desenho */ }
              juntarCaminho(l, pn.trip);
            }
          }
          const xLat = ix.lat[c.x.idx], xLon = ix.lon[c.x.idx];
          ligarTrocosAPe(legs, { lat: oLat, lon: oLon }, { lat: xLat, lon: xLon });
          const chegada = c.j.chegada - c.dia.desvio;
          const trocas = pernas.length - 1;
          const bd = c.b, lnh = bd.linha;
          const l = linha(lnh.route), pd = mDx.get(lnh.para)!;
          saida.push({
            prefixo: {
              id: `hp-${pernas.map((x) => x.trip).join('-')}-${ix.stopId[c.x.idx]}`,
              type: 'fewest_transfers', title: trocas ? 'Com transbordo' : 'Direto',
              badgeLabel: trocas ? `${trocas} ${trocas === 1 ? 'transbordo' : 'transbordos'}` : 'Direto',
              totalDurationMinutes: Math.max(1, Math.round((chegada - agoraSegs) / 60)),
              departureTime: hm(prim.parte - c.dia.desvio - andarO * 60), arrivalTime: hm(chegada),
              walkingDistanceMeters: Math.round(metrosAPe * DESVIO_RUAS), walkingMinutes: andarTotal, transfersCount: trocas,
              legs, realtimeStatus: 'PROGRAMADO', realtimeLabel: 'Horário programado', relevantAlerts: [],
            },
            chegadaEpoch: epocaMeiaNoite + chegada,
            transbordo: { lat: xLat, lon: xLon, nome: nomeDe(ix.stopId[c.x.idx]) },
            candidato: {
              ...detalheLinhaUnir(lnh.route, lnh.sentido, bd.seq, lnh.sb),
              linha: l?.short || lnh.route.replace(/^unir:/, ''), nome: l?.long || '', cor: l?.cor || COR_MARCA_OPERADOR.unir, sentido: lnh.sentido, paragens: lnh.sb - bd.seq,
              origem: { codigo: bd.id.replace(/^unir:/, ''), nome: bd.nome, metros: Math.round(c.x.dist * DESVIO_RUAS), minutos: minutosAPe(c.x.dist), lat: bd.lat, lon: bd.lon },
              destino: { codigo: lnh.para.replace(/^unir:/, ''), nome: pd.nome, metros: Math.round(pd.dist * DESVIO_RUAS), minutos: pd.minutos, lat: pd.lat, lon: pd.lon },
            },
          });
        }
        return saida;
      };

      const comecarNaUnir = async () => {
        // Linhas da UNIR que passam perto da origem: a paragem mais próxima por linha e sentido
        const rows = db.prepare(`SELECT route_id AS route, direction_id AS sentido, stop_id AS de, stop_sequence AS sa FROM stop_routes WHERE stop_id IN (${marcas(uO.length)})`)
          .all(...uO.map((p) => p.id)) as Array<{ route: string; sentido: number; de: string; sa: number }>;
        const porLinha = new Map<string, { route: string; sentido: number; de: string; sa: number; minutos: number }>();
        for (const r of rows) {
          const p = mOx.get(r.de); if (!p) continue;
          const k = `${r.route}|${r.sentido}`;
          const a = porLinha.get(k);
          if (!a || p.minutos < a.minutos) porLinha.set(k, { ...r, minutos: p.minutos });
        }
        const linhasSel = Array.from(porLinha.values()).sort((a, b) => a.minutos - b.minutos).slice(0, 10);
        const qSeg = db.prepare(
          `SELECT sr.stop_id AS id, sr.stop_sequence AS seq, s.stop_name AS nome, s.stop_lat AS lat, s.stop_lon AS lon
           FROM stop_routes sr JOIN stops s ON s.stop_id = sr.stop_id
           WHERE sr.route_id = ? AND sr.direction_id = ? AND sr.stop_sequence > ? AND sr.stop_sequence <= ? ORDER BY sr.stop_sequence`,
        );
        type Saida = { id: string; seq: number; nome: string; lat: number; lon: number; ys: Array<{ idx: number; dist: number }> };
        const dia = dias[0];
        const base = agoraSegs + dia.desvio;
        const destinos = new Map<number, number>();
        for (const p of D) { const i = ix.stopIdx.get(p.id); if (i !== undefined) destinos.set(i, p.minutos * 60); }
        // Para cada linha, TODAS as paragens a jusante (até 60) onde se pode sair e continuar noutra rede a pé; uma só pesquisa
        // por linha com todas elas como pontos de partida (cada uma com a hora a que se lá chega: espera média + ~90 s por paragem
        // + a pé até à paragem com horários). Assim a saída mais curta (2–3 paragens) conta tanto como a mais longa.
        const achados: Array<{ est: number; linha: typeof linhasSel[0]; p: Saida }> = [];
        for (const l of linhasSel) {
          if (Date.now() > prazo) break;
          const pts: Array<{ s: Saida }> = [];
          for (const s of qSeg.all(l.route, l.sentido, l.sa, l.sa + 60) as Array<{ id: string; seq: number; nome: string; lat: number; lon: number }>) {
            if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
            if (distM(s.lat, s.lon, dLat, dLon) > distTotal + 300) continue; // não serve afastar-se do destino
            const ys = paragensProximas(ix, s.lat, s.lon, RAIO_TRANSBORDO_UNIR).slice(0, 8);
            if (!ys.length) continue;
            pts.push({ s: { ...s, ys } });
          }
          if (!pts.length) continue;
          const porY = new Map<number, { t: number; p: Saida }>();
          for (const { s } of pts) {
            const tUnir = base + l.minutos * 60 + MIN_ESPERA_UNIR * 60 + (s.seq - l.sa) * 90;
            for (const y of s.ys) {
              const t = tUnir + minutosAPe(y.dist) * 60;
              const a = porY.get(y.idx);
              if (!a || t < a.t) porY.set(y.idx, { t, p: s });
            }
          }
          const origens = Array.from(porY, ([stop, v]) => ({ stop, t: v.t }));
          const tMax = origens.reduce((m, o) => Math.max(m, o.t), 0);
          const js = await procurarSemPrender(ix, { origens, destinos, ativo: dia.ativo, maxK: 3, limiteSaida: tMax + 3 * 3600, orcamentoMs: Math.max(150, Math.min(450, prazo - Date.now())) });
          let melhorL: { est: number; p: Saida } | null = null;
          for (const j of js) {
            if (!j.rides.length) continue;
            const r0 = j.rides[0];
            const o = porY.get(ix.padroes[r0.pat].stops[r0.b]);
            if (!o) continue;
            const est = j.chegada + (j.rides.length - 1) * 360; // cada transbordo pesa 6 min
            if (!melhorL || est < melhorL.est) melhorL = { est, p: o.p };
          }
          if (melhorL) achados.push({ est: melhorL.est, linha: l, p: melhorL.p });
        }
        achados.sort((a, b) => a.est - b.est);
        // Só interessam as que chegam perto do melhor percurso normal (que pode ser mau: muita caminhada); linhas diferentes
        const vistas = new Set<string>();
        const saidas: typeof achados = [];
        for (const c of achados) {
          if (c.est > limiteHibrida) break;
          if (vistas.has(c.linha.route)) continue;
          vistas.add(c.linha.route);
          saidas.push(c);
          if (saidas.length >= 3) break;
        }
        return saidas.map(({ linha: lnh, p }): PonteUnir => {
          const l = linha(lnh.route), po = mOx.get(lnh.de)!;
          return {
            ponto: { lat: p.lat, lon: p.lon, nome: p.nome },
            candidato: {
              ...detalheLinhaUnir(lnh.route, lnh.sentido, lnh.sa, p.seq),
              linha: l?.short || lnh.route.replace(/^unir:/, ''), nome: l?.long || '', cor: l?.cor || COR_MARCA_OPERADOR.unir, sentido: lnh.sentido, paragens: p.seq - lnh.sa,
              origem: { codigo: lnh.de.replace(/^unir:/, ''), nome: po.nome, metros: Math.round(po.dist * DESVIO_RUAS), minutos: po.minutos, lat: po.lat, lon: po.lon },
              destino: { codigo: p.id.replace(/^unir:/, ''), nome: p.nome, metros: 0, minutos: 0, lat: p.lat, lon: p.lon },
            },
          };
        });
      };

      try { if (O.length && uD.length) hibridas.push(...(await caminhoParaUnir())); } catch (err: any) { console.warn('[Planeador] híbridas (fim):', err?.message || err); }
      try { if (D.length && uO.length && extras.ponte !== false) pontes.push(...(await comecarNaUnir())); } catch (err: any) { console.warn('[Planeador] híbridas (início):', err?.message || err); }
    }
  }

  // ------------------------------------------------------------------ UNIR + UNIR (+ UNIR): linhas encadeadas
  // Quando nenhuma linha da UNIR liga os dois lados mas duas (ou três) se encontram a poucos metros umas das outras.
  // O servidor acha a cadeia (não tem os horários da UNIR: estima ~90 s por paragem e uma espera média por linha);
  // a AMP dá as horas reais, cada linha a contar da chegada da anterior.
  const duplas: DuplaUnir[] = [];
  const cadeias: CadeiaUnir[] = [];
  if (!modoLig && acessoFraco && unir.length === 0 && uO.length && uD.length) {
    try {
      const iu = indiceUnir();
      const ESPERA = MIN_ESPERA_UNIR * 60, POR_PARAGEM = 90, ALCANCE = 60;
      const prazoCadeias = Date.now() + 1500;
      const mOu = new Map(uO.map((p) => [p.id, p])), mDu = new Map(uD.map((p) => [p.id, p]));
      const vizCache = new Map<string, Array<{ s: PassoUnir; d: number }>>();
      const vizinhas = (s: PassoUnir) => {
        let v = vizCache.get(s.id);
        if (v) return v;
        v = [];
        const cy = Math.floor(s.lat / CEL_LAT), cx = Math.floor(s.lon / CEL_LON);
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          for (const id of iu.celulasP.get(`${cy + dy}:${cx + dx}`) || []) {
            const o = iu.info.get(id)!;
            const d = id === s.id ? 0 : distM(s.lat, s.lon, o.lat, o.lon);
            if (d <= RAIO_TRANSBORDO_UNIR) v.push({ s: o, d });
          }
        }
        vizCache.set(s.id, v);
        return v;
      };
      // Rótulo: a melhor maneira (mais barata, em segundos desde a partida) de sair de um autocarro da UNIR numa paragem
      type Rotulo = { custo: number; k: string; i: number; j: number; emb: PassoUnir; ant: Rotulo | null; ks: string[]; rotas: string[] };
      const longeDemais = (p: PassoUnir) => distM(p.lat, p.lon, dLat, dLon) > distTotal + 2500;

      // Nível 1: linhas que passam perto da origem (a paragem mais perto por linha e sentido)
      const linhasO = new Map<string, { k: string; i: number; p: Paragem }>();
      for (const po of uO) for (const { k, i } of iu.porParagem.get(po.id) || []) {
        const a = linhasO.get(k);
        if (!a || po.minutos < a.p.minutos) linhasO.set(k, { k, i, p: po });
      }
      const melhorEm = new Map<string, number>(); // custo mínimo já conhecido por paragem, em qualquer nível
      let nivel = new Map<string, Rotulo>();
      for (const A of Array.from(linhasO.values()).sort((x, y) => x.p.minutos - y.p.minutos).slice(0, 10)) {
        const linhaA = iu.linhas.get(A.k)!;
        const emb = linhaA[A.i];
        for (let j = A.i + 1; j < linhaA.length && j <= A.i + ALCANCE; j++) {
          const st = linhaA[j];
          if (longeDemais(st)) continue;
          const custo = A.p.minutos * 60 + ESPERA + (j - A.i) * POR_PARAGEM;
          const ex = nivel.get(st.id);
          if (!ex || custo < ex.custo) nivel.set(st.id, { custo, k: A.k, i: A.i, j, emb, ant: null, ks: [A.k], rotas: [emb.route] });
        }
      }
      for (const [id, r] of nivel) melhorEm.set(id, r.custo);

      type Chegada = { custo: number; r: Rotulo; n: number };
      const chegadas: Chegada[] = [];
      const recolher = (n: number, niv: Map<string, Rotulo>) => {
        for (const [id, r] of niv) {
          const pd = mDu.get(id);
          if (pd) chegadas.push({ custo: r.custo + pd.minutos * 60, r, n });
        }
      };
      const expandir = (anterior: Map<string, Rotulo>) => {
        const novo = new Map<string, Rotulo>();
        for (const [sid, lab] of anterior) {
          if (Date.now() > prazoCadeias) break;
          const sOut = iu.info.get(sid)!;
          for (const { s: n, d } of vizinhas(sOut)) {
            const andar = d < 15 ? 0 : minutosAPe(d) * 60;
            for (const { k, i } of iu.porParagem.get(n.id) || []) {
              const linhaB = iu.linhas.get(k)!;
              if (lab.rotas.includes(linhaB[i].route)) continue; // não voltar a uma linha já usada
              for (let j = i + 1; j < linhaB.length && j <= i + ALCANCE; j++) {
                const st = linhaB[j];
                const custo = lab.custo + andar + ESPERA + (j - i) * POR_PARAGEM;
                const conhecido = melhorEm.get(st.id);
                if (conhecido !== undefined && conhecido <= custo) continue; // já se chega aqui mais depressa (com menos linhas)
                const ex = novo.get(st.id);
                if (ex && ex.custo <= custo) continue;
                if (longeDemais(st)) continue;
                novo.set(st.id, { custo, k, i, j, emb: linhaB[i], ant: lab, ks: [...lab.ks, k], rotas: [...lab.rotas, linhaB[i].route] });
              }
            }
          }
        }
        for (const [id, r] of novo) { const c = melhorEm.get(id); if (c === undefined || r.custo < c) melhorEm.set(id, r.custo); }
        return novo;
      };

      nivel = expandir(nivel); // 2 linhas
      recolher(2, nivel);
      const duplasAchadas = chegadas.filter((c) => c.n === 2).length;
      if (duplasAchadas < 2 && Date.now() < prazoCadeias) {
        nivel = expandir(nivel); // 3 linhas
        recolher(3, nivel);
      }

      // Cadeia → CandidatoUnir por linha
      const montar = (c: Chegada) => {
        const rotulos: Rotulo[] = [];
        for (let r: Rotulo | null = c.r; r; r = r.ant) rotulos.unshift(r);
        const pernas: CandidatoUnir[] = [];
        const transbordos: Array<{ lat: number; lon: number; nome: string }> = [];
        rotulos.forEach((r, m) => {
          const linhaR = iu.linhas.get(r.k)!;
          const emb = linhaR[r.i], des = linhaR[r.j];
          const l = linha(emb.route);
          const ultimo = m === rotulos.length - 1;
          const prox = ultimo ? null : rotulos[m + 1].emb;
          let origem: CandidatoUnir['origem'];
          if (m === 0) {
            const po = mOu.get(emb.id)!;
            origem = { codigo: emb.id.replace(/^unir:/, ''), nome: po.nome, metros: Math.round(po.dist * DESVIO_RUAS), minutos: po.minutos, lat: po.lat, lon: po.lon };
          } else {
            origem = { codigo: emb.id.replace(/^unir:/, ''), nome: emb.nome, metros: 0, minutos: 0, lat: emb.lat, lon: emb.lon };
          }
          let destino: CandidatoUnir['destino'];
          if (prox) {
            const metros = distM(des.lat, des.lon, prox.lat, prox.lon);
            destino = { codigo: des.id.replace(/^unir:/, ''), nome: des.nome, metros: Math.round(metros * DESVIO_RUAS), minutos: metros < 15 ? 0 : minutosAPe(metros), lat: des.lat, lon: des.lon };
            transbordos.push({ lat: prox.lat, lon: prox.lon, nome: prox.nome });
          } else {
            const pd = mDu.get(des.id)!;
            destino = { codigo: des.id.replace(/^unir:/, ''), nome: pd.nome, metros: Math.round(pd.dist * DESVIO_RUAS), minutos: pd.minutos, lat: pd.lat, lon: pd.lon };
          }
          pernas.push({
            ...detalheLinhaUnir(emb.route, emb.sentido, emb.seq, des.seq),
            linha: l?.short || emb.route.replace(/^unir:/, ''), nome: l?.long || '', cor: l?.cor || COR_MARCA_OPERADOR.unir, sentido: emb.sentido, paragens: r.j - r.i,
            origem, destino,
          });
        });
        return { pernas, transbordos };
      };

      chegadas.sort((x, y) => x.custo - y.custo);
      const vistosC = new Set<string>();
      for (const c of chegadas) {
        if (agoraSegs + c.custo > limiteHibrida) break;
        const sig = c.r.ks.join('>');
        if (vistosC.has(sig)) continue;
        vistosC.add(sig);
        const { pernas, transbordos } = montar(c);
        if (c.n === 2) { if (duplas.length < 4) duplas.push({ transbordo: transbordos[0], a: pernas[0], b: pernas[1] }); }
        else if (cadeias.length < 3) cadeias.push({ pernas, transbordos });
        if (duplas.length >= 4 && cadeias.length >= 3) break;
      }
    } catch (err: any) {
      console.warn('[Planeador] UNIR+UNIR:', err?.message || err);
    }
  }

  // Sem resposta nenhuma: se for por não haver paragens com horários por perto, diz-se (e a que distância ficam)
  let longe: RespostaPlano['longe'];
  if (!routes.some((r) => r.id !== 'a-pe') && !unir.length && !hibridas.length && !pontes.length && !duplas.length && !cadeias.length && !ligacoes.length) {
    try {
      const medir = (lat: number, lon: number, perto: boolean) => (perto ? undefined : Math.round(paragensPerto(lat, lon, 8000, 1, semViagens)[0]?.dist ?? -1));
      const l = { origem: medir(oLat, oLon, O.length > 0 || uO.length > 0), destino: medir(dLat, dLon, D.length > 0 || uD.length > 0) };
      if (l.origem !== undefined || l.destino !== undefined) longe = l;
    } catch { /* sem este pormenor, a mensagem fica genérica */ }
  }

  return { routes, unir, hibridas, pontes, duplas, cadeias, ...(modoLig ? { ligacoes } : {}), ...(longe ? { longe } : {}), ...(operadores.length > 1 ? { operadores: operadores.slice(0, 8) } : {}), originCoords: { lat: oLat, lon: oLon }, destCoords: { lat: dLat, lon: dLon }, destName: destNome };
}

/**
 * Só as viagens de um operador. Primeiro só com ele; se não houver nada nas próximas 2 h, deixa o metro, o comboio ou o barco completarem.
 */
export async function planearPorOperador(operador: string, ...a: Parameters<typeof planearViagem>): Promise<RespostaPlano> {
  const [oLat, oLon, dLat, dLon, nome, agora = new Date(), extras = {}] = a;
  const so = await planearViagem(oLat, oLon, dLat, dLon, nome, agora, { ...extras, operador });
  const cedo = (r: RespostaPlano) => r.routes.some((o) => o.id !== 'a-pe' && !o.departureDayOffset && o.totalDurationMinutes <= 240);
  if (cedo(so)) return so;
  const com = await planearViagem(oLat, oLon, dLat, dLon, nome, agora, { ...extras, operador, comLigacao: true });
  return cedo(com) || !so.routes.some((o) => o.id !== 'a-pe') ? com : so;
}
