// UNIR (Área Metropolitana do Porto): os horários vêm da AMP. Os servidores da AMP só aceitam
// ligações a partir de Portugal, por isso o pedido é feito pelo telemóvel de quem usa a app
// (o servidor da PAROU está fora do país). A AMP devolve o horário do dia inteiro de cada
// paragem; guardamos 30 min e calculamos os minutos que faltam no momento de mostrar.

import type { CandidatoUnir, TransitRouteOption } from '../types/perto';
import { COR_MARCA_OPERADOR } from '../data/coresOperadores';

const BASE = 'https://paragens.amp.pt/acarto2/get_horarios_prg';
const ZONA = 'Europe/Lisbon';
const COR_UNIR = COR_MARCA_OPERADOR.unir;
const VALIDADE_MS = 30 * 60_000;
const FALHA_MS = 2 * 60_000;

export interface PassagemUnir {
  linha: string;
  destino: string;
  /** Segundos desde a meia-noite do dia do horário */
  segundos: number;
  /** Instante da passagem (epoch em segundos) */
  epoch: number;
  parcial: boolean;
  sentido: string;
  /** Identificador da viagem na AMP (igual em todas as paragens da viagem) */
  viagem: string;
  /** Código da paragem (ex.: gon:1031) a que esta passagem se refere */
  paragem: string;
  /** Nome da paragem, como a AMP o escreve */
  nomeParagem?: string;
}

interface Entrada { t: number; ok: boolean; lista: PassagemUnir[]; nome?: string }
const cache = new Map<string, Entrada>();
const aDecorrer = new Map<string, Promise<Entrada>>();

/** Data (AAAA-MM-DD) e segundos desde a meia-noite em Lisboa */
function agoraLisboa(desvioDias = 0): { dia: string; segundos: number; meiaNoiteEpoch: number } {
  const agora = new Date(Date.now() + desvioDias * 86400_000);
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(agora);
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value || 0);
  const h = v('hour') % 24;
  const segundos = h * 3600 + v('minute') * 60 + v('second');
  const dia = `${v('year')}-${String(v('month')).padStart(2, '0')}-${String(v('day')).padStart(2, '0')}`;
  return { dia, segundos, meiaNoiteEpoch: Math.floor(agora.getTime() / 1000) - segundos };
}

function limpar(s: unknown): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

async function pedir(codigo: string, desvioDias: number): Promise<Entrada> {
  const { dia, meiaNoiteEpoch } = agoraLisboa(desvioDias);
  const chave = `${codigo}|${dia}`;
  const c = cache.get(chave);
  if (c && Date.now() - c.t < (c.ok ? VALIDADE_MS : FALHA_MS)) return c;
  const ja = aDecorrer.get(chave);
  if (ja) return ja;
  const p = (async (): Promise<Entrada> => {
    try {
      const r = await fetch(`${BASE}?dia=${dia}&id=${encodeURIComponent(codigo)}`, { signal: AbortSignal.timeout(10000), cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let d: any = await r.json();
      if (typeof d === 'string') d = JSON.parse(d);
      if (Array.isArray(d)) throw new Error(limpar(d[0]?.erro) || 'resposta inválida');
      const lista: PassagemUnir[] = (Array.isArray(d?.horarios) ? d.horarios : []).map((x: any) => {
        const [hh, mm, ss] = String(x.chegada || '').split(':').map(Number);
        const segundos = Number.isFinite(hh) ? hh * 3600 + (mm || 0) * 60 + (ss || 0) : Number(x.hora) * 3600 + Number(x.minuto) * 60;
        return {
          linha: limpar(x.linha),
          destino: limpar(x.destino),
          segundos,
          epoch: meiaNoiteEpoch + segundos,
          parcial: /parcelar/i.test(String(x.abrev || '')),
          sentido: limpar(x.sentido),
          viagem: limpar(x.trip_id),
          paragem: codigo,
          nomeParagem: limpar(d?.designa) || undefined,
        };
      }).filter((x: PassagemUnir) => x.linha && Number.isFinite(x.segundos));
      lista.sort((a, b) => a.segundos - b.segundos);
      const e: Entrada = { t: Date.now(), ok: true, lista, nome: limpar(d?.designa) || undefined };
      cache.set(chave, e);
      return e;
    } catch {
      // A AMP não respondeu: o horário oficial da UNIR que a PAROU tem (GTFS da TMP). Antes ficava tudo vazio.
      const reserva = await horarioDaPAROU(codigo, dia, meiaNoiteEpoch);
      if (reserva) {
        const e: Entrada = { t: Date.now(), ok: true, lista: reserva.lista, nome: reserva.nome };
        cache.set(chave, e);
        return e;
      }
      const e: Entrada = { t: Date.now(), ok: false, lista: c?.lista || [] };
      cache.set(chave, e);
      return e;
    } finally {
      aDecorrer.delete(chave);
    }
  })();
  aDecorrer.set(chave, p);
  return p;
}

/** Horário do dia da paragem no servidor da PAROU (mesmo formato da AMP), para quando a AMP não responde */
async function horarioDaPAROU(codigo: string, dia: string, meiaNoiteEpoch: number): Promise<{ lista: PassagemUnir[]; nome?: string } | null> {
  try {
    const r = await fetch(`/api/unir/horarios?id=${encodeURIComponent(codigo)}&dia=${dia}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const d: any = await r.json();
    const lista: PassagemUnir[] = (Array.isArray(d?.horarios) ? d.horarios : []).map((x: any) => {
      const [hh, mm, ss] = String(x.chegada || '').split(':').map(Number);
      const segundos = (hh || 0) * 3600 + (mm || 0) * 60 + (ss || 0);
      return {
        linha: limpar(x.linha), destino: limpar(x.destino), segundos, epoch: meiaNoiteEpoch + segundos, parcial: false,
        sentido: limpar(x.sentido), viagem: limpar(x.trip_id), paragem: codigo, nomeParagem: limpar(d?.designa) || undefined,
      };
    }).filter((x: PassagemUnir) => x.linha && Number.isFinite(x.segundos));
    if (!lista.length) return null;
    lista.sort((a, b) => a.segundos - b.segundos);
    return { lista, nome: limpar(d?.designa) || undefined };
  } catch {
    return null;
  }
}

export interface ResultadoUnir { ok: boolean; passagens: PassagemUnir[] }

/**
 * Próximas passagens nas paragens UNIR indicadas (códigos da AMP, ex. "vng:255").
 * Junta o dia seguinte quando já é tarde, para mostrar as primeiras da manhã.
 */
export async function passagensUnir(codigos: string[], max = 600): Promise<ResultadoUnir> {
  const lista = Array.from(new Set(codigos.map((c) => c.replace(/^unir:/, '').trim()).filter(Boolean)));
  if (!lista.length) return { ok: true, passagens: [] };
  const { segundos } = agoraLisboa();
  // até às 5 h ainda circulam os últimos do dia de serviço da véspera (24:40 = 00:40), que o horário de hoje não traz
  const [hoje, ontem] = await Promise.all([
    Promise.all(lista.map((c) => pedir(c, 0))),
    segundos < 5 * 3600 ? Promise.all(lista.map((c) => pedir(c, -1))) : Promise.resolve([] as Entrada[]),
  ]);
  let todas = [...ontem, ...hoje].flatMap((e) => e.lista);
  const agora = Math.floor(Date.now() / 1000);
  let futuras = todas.filter((x) => x.epoch >= agora - 60);
  if (futuras.length < 6 && segundos > 20 * 3600) {
    const amanha = await Promise.all(lista.map((c) => pedir(c, 1)));
    todas = todas.concat(amanha.flatMap((e) => e.lista));
    futuras = todas.filter((x) => x.epoch >= agora - 60);
  }
  futuras.sort((a, b) => a.epoch - b.epoch);
  return { ok: hoje.some((e) => e.ok), passagens: futuras.slice(0, max) };
}

/** Converte para o formato de partida que a app mostra (minutos calculados agora) */
export function partidasParaMostrar(passagens: PassagemUnir[], corPorLinha?: Map<string, string>, limite = Infinity): any[] {
  const agora = Math.floor(Date.now() / 1000);
  const hojeTxt = new Date().toLocaleDateString('pt-PT', { timeZone: ZONA });
  return passagens
    .filter((x) => x.epoch >= agora - 60)
    .slice(0, limite)
    .map((x) => {
      const min = Math.max(0, Math.round((x.epoch - agora) / 60));
      const hh = String(Math.floor((x.segundos % 86400) / 3600)).padStart(2, '0');
      const mm = String(Math.floor((x.segundos % 3600) / 60)).padStart(2, '0');
      const horaTxt = `${hh}:${mm}`;
      const amanha = min >= 60 && new Date(x.epoch * 1000).toLocaleDateString('pt-PT', { timeZone: ZONA }) !== hojeTxt;
      const texto = min < 60 ? `${horaTxt} · Programado · daqui a ~${min} min` : amanha ? `amanhã às ${horaTxt}` : `${horaTxt} · Programado`;
      return {
        lineCode: x.linha,
        lineName: '',
        lineColor: corPorLinha?.get(x.linha) || COR_UNIR,
        destination: x.destino || 'UNIR',
        operatorName: x.parcial ? 'UNIR · percurso parcial' : 'UNIR',
        operatorId: 'unir',
        // Para abrir o percurso da linha no mapa
        unirLinha: x.linha,
        unirParagem: x.paragem,
        unirSentido: x.sentido,
        transportMode: 'Autocarro',
        departureTime: texto,
        displayText: texto,
        scheduledTime: horaTxt,
        countdown_minutes: min,
        etaMinutes: min,
        departureMinutes: min,
        dep_epoch_secs: x.epoch,
        isRealtime: false,
        state: 'PROGRAMADO',
        statusDescription: 'Horário da AMP',
      };
    });
}

/** Códigos UNIR de uma paragem da lista (unirIds, ou o próprio id "unir:...") */
export function codigosUnir(stop: { id?: string; unirIds?: string[] } | null | undefined): string[] {
  if (!stop) return [];
  if (stop.unirIds?.length) return stop.unirIds;
  if (stop.id?.startsWith('unir:')) return [stop.id.slice(5)];
  return [];
}

// ---------------------------------------------------------------------------------------------
// Planeador: completa uma ligação direta da UNIR (encontrada pelo servidor) com a hora real da
// AMP — a mesma viagem (trip_id) passa na paragem de origem e, mais tarde, na de destino.
// ---------------------------------------------------------------------------------------------

function hmDe(segundos: number): string {
  const s = ((segundos % 86400) + 86400) % 86400;
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

// Motivos pelos quais uma ligação não foi completada (só códigos de paragens e contagens, sem dados
// pessoais): a PertoView envia-os ao servidor quando nenhuma ligação UNIR resulta, para a corrigirmos.
const motivosFalha: string[] = [];
export function motivosFalhaUnir(): string[] { return motivosFalha.splice(0, motivosFalha.length); }

export async function viagemUnir(
  c: CandidatoUnir, destNome: string,
  coordOrigem?: { lat: number; lon: number }, coordDestino?: { lat: number; lon: number },
  /** Instante (epoch em segundos) em que se está na origem; por omissão, agora. Vários destinos: o troço seguinte começa mais tarde. */
  desde?: number,
): Promise<TransitRouteOption | null> {
  const agora = desde ?? Math.floor(Date.now() / 1000);
  // A AMP dá o horário do dia de hoje: para outro dia não há dados
  if (desde && new Date(desde * 1000).toLocaleDateString('pt-PT', { timeZone: ZONA }) !== new Date().toLocaleDateString('pt-PT', { timeZone: ZONA })) return null;
  const [o, d] = await Promise.all([pedir(c.origem.codigo, 0), pedir(c.destino.codigo, 0)]);
  const etiqueta = `${c.linha} ${c.origem.codigo}→${c.destino.codigo}`;
  if (!o.ok) { motivosFalha.push(`${etiqueta}: origem sem resposta`); return null; }
  // Viagens da linha na paragem de origem a que ainda se chega a tempo
  const apanhaveis = o.lista.filter((p) => p.linha === c.linha && p.viagem && p.epoch >= agora + c.origem.minutos * 60 - 30);
  if (!apanhaveis.length) { motivosFalha.push(`${etiqueta}: sem viagens na origem (${o.lista.filter((p) => p.linha === c.linha).length} da linha)`); return null; }

  let melhor: { p: PassagemUnir; chegada: number; estimada: boolean } | null = null;

  // 1) A hora exata da AMP no destino (a mesma viagem passa nas duas paragens)
  if (d.ok) {
    const chegadas = new Map<string, PassagemUnir>();
    for (const x of d.lista) if (x.linha === c.linha && x.viagem) chegadas.set(x.viagem, x);
    for (const p of apanhaveis) {
      const q = chegadas.get(p.viagem);
      if (!q || q.segundos <= p.segundos) continue;
      if (!melhor || q.epoch < melhor.chegada) melhor = { p, chegada: q.epoch, estimada: false };
    }
  }

  // 2) No fim da linha (ex.: Campanhã) a AMP só lista partidas, não há "chegada": usa a paragem
  //    imediatamente antes e soma o tempo médio entre paragens dessa viagem
  if (!melhor && c.anteriores?.length) {
    const respostas = await Promise.all(c.anteriores.map((a) => pedir(a.codigo, 0)));
    for (let i = 0; i < c.anteriores.length && !melhor; i++) {
      const ant = c.anteriores[i];
      const r = respostas[i];
      if (!r.ok) continue;
      const mapa = new Map<string, PassagemUnir>();
      for (const x of r.lista) if (x.linha === c.linha && x.viagem) mapa.set(x.viagem, x);
      for (const p of apanhaveis) {
        const q = mapa.get(p.viagem);
        if (!q || q.segundos <= p.segundos) continue;
        const entre = Math.max(1, c.paragens - ant.passos);
        const ritmo = Math.min(180, Math.max(45, (q.segundos - p.segundos) / entre));
        const chegada = q.epoch + Math.round(ant.passos * ritmo);
        if (!melhor || chegada < melhor.chegada) melhor = { p, chegada, estimada: true };
      }
    }
  }

  if (!melhor) {
    motivosFalha.push(`${etiqueta}: viagem não encontrada no destino (${d.ok ? d.lista.filter((x) => x.linha === c.linha).length : 'sem resposta'}) nem nas ${c.anteriores?.length || 0} anteriores`);
    return null;
  }
  const { p, estimada } = melhor;
  const chegadaFinal = melhor.chegada + c.destino.minutos * 60;
  const saida = p.epoch - c.origem.minutos * 60;
  const total = Math.max(1, Math.round((chegadaFinal - agora) / 60));
  const segsDe = (epoch: number) => {
    const partes = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(epoch * 1000)).split(':').map(Number);
    return (partes[0] % 24) * 3600 + partes[1] * 60;
  };
  const horaSaidaBus = hmDe(p.segundos);
  const pontosLinha = c.pontos || [];
  // Próximas partidas da mesma linha nesta paragem ("também às 13:08, 13:38")
  const tambem = Array.from(new Set(apanhaveis.filter((x) => x.epoch > p.epoch).map((x) => hmDe(x.segundos)))).slice(0, 2);
  const horaChegadaBus = hmDe(segsDe(melhor.chegada));
  const destino = p.destino || c.nome || '';
  return {
    id: `unir-${c.linha}-${p.viagem}`,
    type: 'fastest',
    title: 'Direto',
    badgeLabel: 'Direto',
    totalDurationMinutes: total,
    departureTime: hmDe(segsDe(saida)),
    arrivalTime: hmDe(segsDe(chegadaFinal)),
    walkingDistanceMeters: c.origem.metros + c.destino.metros,
    walkingMinutes: c.origem.minutos + c.destino.minutos,
    transfersCount: 0,
    legs: [
      { mode: 'WALK', instruction: `Ir a pé até ${c.origem.nome}`, durationMinutes: c.origem.minutos, distanceMeters: c.origem.metros, ...(coordOrigem && pontosLinha.length ? { pontos: [coordOrigem, pontosLinha[0]] } : {}) },
      {
        mode: 'TRANSIT',
        instruction: `Apanhar a linha ${c.linha} da UNIR às ${horaSaidaBus} em ${c.origem.nome}${destino ? `, sentido ${destino}` : ''}; sair em ${c.destino.nome} (${c.paragens} ${c.paragens === 1 ? 'paragem' : 'paragens'}) ${estimada ? 'por volta das' : 'às'} ${horaChegadaBus}${tambem.length ? `. Também às ${tambem.join(', ')}` : ''}`,
        transportMode: c.linha === '9901' || c.linha === '9902' ? 'Barco' : 'Autocarro',
        lineCode: c.linha,
        lineName: c.nome,
        lineColor: c.cor || COR_UNIR,
        operatorName: p.parcial ? 'UNIR · percurso parcial' : 'UNIR',
        fromStopName: c.origem.nome,
        toStopName: c.destino.nome,
        stopsCount: c.paragens,
        durationMinutes: Math.max(1, Math.round((melhor.chegada - p.epoch) / 60)),
        isRealtime: false,
        departureTime: horaSaidaBus,
        arrivalTime: horaChegadaBus,
        ...(pontosLinha.length ? { pontos: pontosLinha } : {}),
        ...(pontosLinha.length && c.caminho ? { caminho: c.caminho } : {}),
      },
      { mode: 'WALK', instruction: `Ir a pé até ${destNome}`, durationMinutes: c.destino.minutos, distanceMeters: c.destino.metros, ...(coordDestino && pontosLinha.length ? { pontos: [pontosLinha[pontosLinha.length - 1], coordDestino] } : {}) },
    ],
    realtimeStatus: 'PROGRAMADO',
    realtimeLabel: estimada ? 'Horário da AMP · chegada estimada' : 'Horário da AMP',
    relevantAlerts: [],
    chegadaEpoch: chegadaFinal,
  };
}

const minutosDe = (h: unknown): number | null => { const m = /(\d{1,2}):(\d{2})/.exec(String(h || '')); return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null; };
const simples = (s: unknown): string => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Junta as partidas da UNIR que vêm do servidor (GTFS oficial) com as da AMP (pedidas pelo telemóvel) sem repetir autocarros.
 * São os mesmos, com nomes de destino diferentes («Circular P/ Marginal» e «Circular | Campanhã (Estação) (pela Marginal)»), e
 * a app mostrava cada um duas vezes. Da AMP fica só o que o servidor não tem, com o nome que o servidor usa.
 */
export function juntarPartidasUnir(servidor: any[], amp: any[], jaPassaram?: readonly string[]): any[] {
  // Já passaram, segundo a previsão em direto: não voltam pelo horário da AMP
  if (jaPassaram?.length) amp = amp.filter((a) => !jaPassaram.includes(`${a.lineCode}|${String(a.scheduledTime || '').slice(0, 5)}|${a.unirParagem || ''}`));
  if (!amp.length) return servidor;
  const daUnir = servidor.filter((d) => d?.operatorId === 'unir' || /^unir\b/i.test(String(d?.operatorName || d?.operator || '')));
  if (!daUnir.length) return [...servidor, ...amp];
  const usadas = new Set<any>();
  const nomeDe = new Map<string, any>();
  const linha = (d: any) => String(d.lineCode || d.route_short_name || '');
  const paragem = (d: any) => String(d.unirParagem || String(d.stopId || d.stop_id || '').replace(/^unirh?:/, ''));
  const chave = (d: any) => `${linha(d)}|${paragem(d)}|${simples(d.destination)}`;
  const novas: any[] = [];
  for (const a of amp) {
    const ma = minutosDe(a.scheduledTime);
    let igual: any = null, melhor = 3;
    for (const s of daUnir) {
      if (usadas.has(s) || linha(s) !== linha(a)) continue;
      const ps = paragem(s);
      if (ps && paragem(a) && ps !== paragem(a)) continue;
      const ms = minutosDe(s.scheduledTime || s.scheduled_time);
      if (ma === null || ms === null) continue;
      const d = Math.abs(ma - ms), dif = Math.min(d, 1440 - d) + (simples(s.destination) === simples(a.destination) ? 0 : 0.5);
      if (dif < melhor) { melhor = dif; igual = s; }
    }
    if (igual) { usadas.add(igual); if (!nomeDe.has(chave(a))) nomeDe.set(chave(a), igual.destination); }
    else novas.push(a);
  }
  return [...servidor, ...novas.map((a) => (nomeDe.has(chave(a)) ? { ...a, destination: nomeDe.get(chave(a)) } : a))];
}
