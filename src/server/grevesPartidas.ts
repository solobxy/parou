// =====================================================================================
// PAROU.PT — Greves nas partidas de uma paragem e no horário do dia
//
// O horário oficial (GTFS) não muda numa greve: é o operador que avisa o que continua a funcionar («só na Linha Amarela e
// entre a Senhora da Hora e o Dragão, de 15 em 15 minutos»), ou que o serviço acaba mais cedo na véspera. Cada partida
// leva o estado que esse aviso lhe dá, com as mesmas regras dos trajetos (grevesPlaneador.ts):
//  - sem-servico: o operador disse o que funciona e esta viagem fica de fora (ou é depois do fim do serviço na véspera);
//  - incerta:     há greve mas o operador não disse o que funciona (pode não se realizar), ou véspera perto do fim;
//  - reduzido:    fica na parte que funciona, mas com as frequências da greve (o horário normal não vale).
// Partidas com tempo real não se marcam: o veículo está mesmo a circular.
// =====================================================================================
import { DateTime } from 'luxon';
import type { AvisoGreve } from './grevesPlaneador';
import { fimDaGreveMs, greveDoTroco } from './grevesPlaneador';
import { diaDeServico, servicoDoDia } from './greveServico';
import { viagemNomes, estacoesEntre, mesmaEstacao, chaveEstacao } from './grevesEstacoes';
import type { GreveTroco } from '../types/perto';

export type EstadoGreve = 'sem-servico' | 'incerta' | 'reduzido' | 'garantido' | 'desvio';

export interface GreveNaPartida {
  estado: EstadoGreve;
  operador: string;
  /** Na greve a viagem só vai até aqui (ex.: o B para a Póvoa só até à Senhora da Hora) */
  ate?: string;
  /** Serviço reduzido com frequência anunciada: passa um a cada N minutos (as horas do horário normal não valem) */
  cada?: number;
  /** Outra partida para o mesmo destino já representa este serviço (de N em N min): não se mostra */
  repetida?: boolean;
}

/**
 * Minutos entre viagens anunciados para a greve à hora da partida. «15 min (7h–20h) · 30 min (6h–7h, 20h–0h)» às 16h → 15.
 * Sem horas indicadas, vale o dia todo.
 */
export function frequenciaNaHora(frequencia: string | undefined, partidaMs: number): number | undefined {
  if (!frequencia || !Number.isFinite(partidaMs)) return undefined;
  const l = DateTime.fromMillis(partidaMs, { zone: 'Europe/Lisbon' });
  const min = l.hour * 60 + l.minute;
  let semHoras: number | undefined;
  for (const parte of String(frequencia).split(/[·;]/)) {
    const m = parte.match(/(\d{1,3})\s*min/i);
    if (!m) continue;
    const n = Number(m[1]);
    const faixas = [...parte.matchAll(/(\d{1,2})\s*h(?:(\d{2}))?\s*[–\-a]+\s*(\d{1,2})\s*h(?:(\d{2}))?/gi)];
    if (!faixas.length) { semHoras = semHoras ?? n; continue; }
    for (const f of faixas) {
      const ini = Number(f[1]) * 60 + Number(f[2] || 0);
      let fim = Number(f[3]) * 60 + Number(f[4] || 0);
      if (fim <= ini) fim += 1440;
      if ((min >= ini && min < fim) || (min + 1440 >= ini && min + 1440 < fim)) return n;
    }
  }
  return semHoras;
}

/**
 * Serviço reduzido de N em N minutos: as horas do horário normal não valem (27/11/2026: o Metro do Porto passava de 15 em
 * 15 min e a app mostrava um metro a cada 2–3 min). Fica uma partida por operador e destino real (a primeira), com «cada»;
 * as outras ficam marcadas como repetidas para as respostas as tirarem.
 */
export function juntarRepetidas<T>(deps: T[], info: (d: T) => { greve?: GreveNaPartida; feed: string; destino: string; ms: number; linha?: string } | null): void {
  const vistos = new Set<string>();
  // também as sem serviço: uma por linha e destino chega para dizer que não há (não uma lista de horas riscadas)
  const ordem = deps.map((d) => ({ d, i: info(d) })).filter((x) => x.i && (x.i.greve?.cada || x.i.greve?.estado === 'sem-servico')).sort((a, b) => a.i!.ms - b.i!.ms);
  for (const { i } of ordem) {
    const g = i!.greve!;
    const k = g.estado === 'sem-servico'
      ? `${i!.feed}|x|${String(i!.linha || '').toLowerCase()}|${String(i!.destino).toLowerCase()}`
      : `${i!.feed}|${String(g.ate || i!.destino).toLowerCase()}`;
    if (vistos.has(k)) g.repetida = true;
    else vistos.add(k);
  }
}

/** Resumo de um aviso de greve para mostrar por cima de uma lista de partidas */
export interface ResumoGreve {
  titulo: string;
  url: string;
  operador: string;
  /** Vem de uma notícia, não do site do operador */
  noticia?: boolean;
  /** Dia (AAAA-MM-DD) em que começa a greve */
  dia: string;
  /** É a véspera (o serviço acaba mais cedo), não o dia da greve */
  vespera?: boolean;
  /** Hora a que o serviço acaba na véspera ("23:00") */
  fimVespera?: string;
  /** O que funciona, com os nomes das estações como estão na base ("Linha Amarela", "entre Senhora da Hora e Estádio do Dragão") */
  funciona?: string[];
  frequencia?: string;
  /** CP: o aviso tem a lista dos comboios dos serviços mínimos (marcados nas partidas); os outros podem não se realizar */
  minimos?: boolean;
  /** Plenário de trabalhadores: constrangimentos entre estas horas («13:15», «18:15») */
  plenario?: { das: string; as: string };
  /** Aviso do operador para algumas linhas (não é greve): supressão ou desvio */
  aviso?: 'suprimido' | 'desvio';
}

const COR_LINHA: Record<string, string> = { amarela: 'Amarela', azul: 'Azul', vermelha: 'Vermelha', verde: 'Verde', violeta: 'Violeta', laranja: 'Laranja', rosa: 'Rosa', rubi: 'Rubi' };

export function estadoDaGreve(g: GreveTroco | undefined, partidaMs?: number): GreveNaPartida | undefined {
  if (!g) return undefined;
  const estado: EstadoGreve = g.semServico ? 'sem-servico' : g.aviso === 'desvio' ? 'desvio' : g.garantido ? 'garantido' : g.reduzido ? 'reduzido' : 'incerta';
  const cada = estado === 'reduzido' && partidaMs !== undefined ? frequenciaNaHora(g.frequencia, partidaMs) : undefined;
  return { estado, operador: g.operador, ...(estado === 'reduzido' && g.ate ? { ate: g.ate } : {}), ...(cada ? { cada } : {}) };
}

/** Uma partida para marcar: operador, hora (ms), viagem, paragem de onde parte e código da linha */
export interface PartidaParaGreve {
  feed: string;
  partidaMs: number;
  trip?: string;
  /** Nome da paragem de onde parte */
  paragem?: string;
  linha?: string;
}

/** A greve de uma partida numa paragem: dentro do troço anunciado = a paragem fica entre as duas pontas */
export function greveDaPartida(db: any, p: PartidaParaGreve, greves: AvisoGreve[]): GreveTroco | undefined {
  if (!greves.length) return undefined;
  const g = greveDoTrocoDaPartida(db, p, greves);
  if (!g || !g.reduzido || !p.trip || !p.paragem) return g;
  const ate = ateOndeVai(db, p, avisoDe(greves, g));
  return ate ? { ...g, ate } : g;
}

/**
 * Viagem que sai de dentro do troço que funciona e continua para lá dele (ex.: o B do Dragão para a Póvoa, com só o tronco
 * comum Senhora da Hora–Dragão a funcionar): a última estação dentro do troço, onde a viagem acaba nesse dia.
 */
function ateOndeVai(db: any, p: PartidaParaGreve, aviso: AvisoGreve | undefined): string | undefined {
  const trocos = servicoDoDia(aviso?.servico, diaDeServico(p.partidaMs))?.trocos || [];
  if (!trocos.length || !p.trip || !p.paragem) return undefined;
  const nomes = viagemNomes(db, p.trip);
  const aqui = chaveEstacao(p.paragem);
  const i = nomes.findIndex((x) => chaveEstacao(x.nome) === aqui);
  if (i < 0) return undefined;
  // Uma estação pode estar em dois troços (a Trindade está no da Linha D e no tronco comum): vale o que leva esta viagem mais longe
  let longe = i;
  for (const [a, b] of trocos) {
    const est = estacoesEntre(db, p.feed, a, b);
    if (!est || !est.has(aqui)) continue;
    let j = i;
    while (j + 1 < nomes.length && est.has(chaveEstacao(nomes[j + 1].nome))) j++;
    longe = Math.max(longe, j);
  }
  // no fim da viagem fica tudo dentro: vai até ao destino de sempre
  return longe > i && longe < nomes.length - 1 ? nomes[longe].nome : undefined;
}

function greveDoTrocoDaPartida(db: any, p: PartidaParaGreve, greves: AvisoGreve[]): GreveTroco | undefined {
  return greveDoTroco(p.feed, p.partidaMs, greves, {
    linha: p.linha,
    viagem: p.trip,
    ...(p.paragem ? { estacoes: [p.paragem] } : {}),
    dentroDe: (a, b) => {
      if (!db || !p.trip) return { dentro: false, passa: false };
      const nomes = viagemNomes(db, p.trip);
      const passa = nomes.some((x) => mesmaEstacao(x.nome, a)) && nomes.some((x) => mesmaEstacao(x.nome, b));
      const estacoes = p.paragem ? estacoesEntre(db, p.feed, a, b) : null;
      if (!estacoes || !p.paragem) return { dentro: false, passa };
      // a paragem e a seguinte ficam no troço (na ponta do troço, no sentido de sair dele, já não há viagem)
      const aqui = chaveEstacao(p.paragem);
      const i = nomes.findIndex((x) => chaveEstacao(x.nome) === aqui);
      const seguinte = i >= 0 ? nomes[i + 1] : undefined;
      if (!estacoes.has(aqui)) return { dentro: false, passa };
      if (i < 0) return { dentro: true, passa };
      return { dentro: !!seguinte && estacoes.has(chaveEstacao(seguinte.nome)), passa };
    },
  });
}

/** Avisos que tocam este operador num intervalo (para não fazer contas quando não há greve nenhuma) */
export function grevesDoIntervalo(greves: AvisoGreve[], iniMs: number, fimMs: number): AvisoGreve[] {
  return greves.filter((g) => {
    const comeca = Math.min(g.inicioMs, g.vesperaMs ?? Infinity);
    const acaba = Number.isFinite(g.fimMs) ? fimDaGreveMs(g.fimMs) : DateTime.fromMillis(g.inicioMs, { zone: 'Europe/Lisbon' }).endOf('day').toMillis();
    const ultimoDia = g.dias.length ? DateTime.fromISO(g.dias.slice().sort().pop()!, { zone: 'Europe/Lisbon' }).endOf('day').toMillis() : 0;
    return comeca <= fimMs && Math.max(acaba, ultimoDia) >= iniMs;
  });
}

const nomeBonito = (db: any, feed: string, procurado: string): string => {
  try {
    const r = (db.prepare('SELECT stop_name AS n FROM stops WHERE feed_id = ?').all(feed) as Array<{ n: string }>)
      .map((x) => String(x.n || '')).filter((n) => mesmaEstacao(n, procurado))
      .sort((a, b) => a.length - b.length)[0];
    if (r) return r;
  } catch { /* sem base */ }
  return procurado.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
};

/** Resumo de um aviso para a lista (com os nomes das estações como aparecem na app) */
export function resumoDaGreve(db: any, feed: string, g: AvisoGreve, vespera: boolean, ms?: number): ResumoGreve {
  const funciona: string[] = [];
  const s = servicoDoDia(g.servico, ms === undefined ? null : diaDeServico(ms));
  if (s) {
    const vistos = new Set<string>();
    for (const [a, b] of s.trocos) {
      const na = nomeBonito(db, feed, a), nb = nomeBonito(db, feed, b);
      const k = [na, nb].sort().join('|');
      if (vistos.has(k)) continue;
      vistos.add(k);
      funciona.push(`${na} – ${nb}`);
    }
    // linha inteira só se nenhum troço anunciado for dessa linha (aí já está acima)
    if (!funciona.length) for (const c of s.linhas) funciona.push(`Linha ${COR_LINHA[c] || c}`);
  }
  const fimV = g.vesperaFimMs !== undefined ? DateTime.fromMillis(g.vesperaFimMs, { zone: 'Europe/Lisbon' }).toFormat('HH:mm') : undefined;
  return {
    titulo: g.titulo, url: g.url, operador: g.operador, ...(g.noticia ? { noticia: true } : {}),
    dia: DateTime.fromMillis(g.inicioMs, { zone: 'Europe/Lisbon' }).toISODate() || '',
    ...(vespera ? { vespera: true, ...(fimV ? { fimVespera: fimV } : {}) } : {}),
    ...(!vespera && funciona.length ? { funciona } : {}),
    ...(!vespera && s?.frequencia ? { frequencia: s.frequencia } : {}),
    ...(!vespera && g.comboiosMinimos ? { minimos: true } : {}),
    ...(g.efeito ? { aviso: g.efeito } : {}),
    ...(g.plenario ? { plenario: { das: DateTime.fromMillis(g.inicioMs, { zone: 'Europe/Lisbon' }).toFormat('HH:mm'), as: DateTime.fromMillis(g.fimMs, { zone: 'Europe/Lisbon' }).toFormat('HH:mm') } } : {}),
  };
}

/** O aviso que deu o estado a uma partida (pelo título e operador), para o resumo */
export function avisoDe(greves: AvisoGreve[], g: GreveTroco): AvisoGreve | undefined {
  return greves.find((x) => x.titulo === g.titulo && x.operador === g.operador && x.url === g.url);
}

/** Junta o resumo do aviso que deu o estado a uma partida (um por aviso; a véspera à parte do dia da greve) */
export function juntarResumo(resumos: Map<string, ResumoGreve>, db: any, feed: string, greves: AvisoGreve[], g: GreveTroco, ms: number): void {
  const aviso = avisoDe(greves, g);
  if (!aviso) return;
  const vespera = !!g.previsto && aviso.vesperaMs !== undefined && (ms < aviso.inicioMs || !!g.semServico);
  const k = `${aviso.operador}|${aviso.titulo}|${vespera ? 'v' : 'g'}`;
  if (!resumos.has(k)) resumos.set(k, resumoDaGreve(db, feed, aviso, vespera, ms));
}

/**
 * Marca as partidas de uma paragem (resposta de /api/transit/stop/:id): cada uma leva `greve` ({estado, operador}) e a
 * resposta leva `greves` (resumo de cada aviso que marcou alguma). Muda os objetos (a resposta pode estar em cache:
 * apaga marcas antigas quando a greve já não se aplica).
 */
export function marcarGrevesNasPartidas(db: any, deps: any[], greves: AvisoGreve[], nomeParagem: (stopId: string) => string | undefined): ResumoGreve[] {
  const resumos = new Map<string, ResumoGreve>();
  if (!Array.isArray(deps) || !deps.length) return [];
  const epocas = deps.map((d) => Number(d?.dep_epoch_secs) * 1000).filter(Number.isFinite);
  const relevantes = epocas.length ? grevesDoIntervalo(greves, Math.min(...epocas), Math.max(...epocas)) : [];
  for (const d of deps) {
    if (!d) continue;
    delete d.greve;
    if (!relevantes.length || d.state === 'TEMPO REAL' || d.is_realtime) continue;
    const ms = Number(d.dep_epoch_secs) * 1000;
    if (!Number.isFinite(ms) || !d.feed_id) continue;
    const g = greveDaPartida(db, { feed: String(d.feed_id), partidaMs: ms, trip: d.trip_id ? String(d.trip_id) : undefined, paragem: d.stop_id ? nomeParagem(String(d.stop_id)) : undefined, linha: d.route_short_name ? String(d.route_short_name) : undefined }, relevantes);
    const e = estadoDaGreve(g, ms);
    if (!e || !g) continue;
    d.greve = e;
    juntarResumo(resumos, db, String(d.feed_id), relevantes, g, ms);
  }
  juntarRepetidas(deps, (d: any) => d && d.greve ? { greve: d.greve, feed: String(d.feed_id || ''), destino: String(d.headsign || d.trip_headsign || ''), ms: Number(d.dep_epoch_secs) * 1000, linha: String(d.route_short_name || d.route_id || '') } : null);
  return [...resumos.values()];
}

/** De onde vem uma partida (para a marcar com a greve), guardado à parte para não ir na resposta */
export interface OrigemPartida {
  feed: string;
  partidaMs: number;
  trip?: string;
  /** id da paragem de onde parte */
  paragemId?: string;
  linha?: string;
  tempoReal?: boolean;
}
export const origemDaPartida = new WeakMap<object, OrigemPartida>();

/**
 * Marca as partidas que têm origem conhecida (linhas perto de ti, partidas de uma paragem no detalhe da linha):
 * cada uma leva `greve` ({estado, operador, ate}). Apaga marcas antigas (as respostas podem vir da cache).
 */
export function marcarGrevesPorOrigem(db: any, deps: any[], greves: AvisoGreve[]): void {
  if (!Array.isArray(deps) || !deps.length) return;
  const comOrigem = deps.filter((d) => d && typeof d === 'object' && origemDaPartida.has(d));
  for (const d of deps) if (d && typeof d === 'object') delete d.greve;
  if (!comOrigem.length || !greves.length) return;
  const ms = comOrigem.map((d) => origemDaPartida.get(d)!.partidaMs).filter(Number.isFinite);
  if (!ms.length) return;
  const relevantes = grevesDoIntervalo(greves, Math.min(...ms), Math.max(...ms));
  if (!relevantes.length) return;
  const nomes = new Map<string, string | undefined>();
  const nome = (id: string) => {
    if (!nomes.has(id)) { try { nomes.set(id, (db.prepare('SELECT stop_name AS n FROM stops WHERE stop_id = ?').get(id) as any)?.n); } catch { nomes.set(id, undefined); } }
    return nomes.get(id);
  };
  for (const d of comOrigem) {
    const o = origemDaPartida.get(d)!;
    if (o.tempoReal || d.state === 'Tempo Real' || d.is_realtime || !Number.isFinite(o.partidaMs)) continue;
    const g = greveDaPartida(db, { feed: o.feed, partidaMs: o.partidaMs, trip: o.trip, paragem: o.paragemId ? nome(o.paragemId) : undefined, linha: o.linha }, relevantes);
    const e = estadoDaGreve(g, o.partidaMs);
    if (e) d.greve = e;
  }
  juntarRepetidas(comOrigem, (d: any) => d.greve ? { greve: d.greve, feed: origemDaPartida.get(d)!.feed, destino: String(d.destination || ''), ms: origemDaPartida.get(d)!.partidaMs, linha: String(origemDaPartida.get(d)!.linha || d.line_code || '') } : null);
}

/** Cópia da lista sem as partidas repetidas de um serviço de N em N minutos (a lista original pode estar em cache) */
export function semRepetidas<T>(deps: T[] | undefined): T[] {
  // numa greve, o aviso «mesma hora que a F» deixa de fazer sentido (as horas normais não valem e a outra pode ter saído)
  return (deps || []).filter((d: any) => !d?.greve?.repetida).map((d: any) => (d?.greve && d.mesma_hora_que ? { ...d, mesma_hora_que: undefined } : d));
}
