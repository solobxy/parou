// =====================================================================================
// PAROU.PT — Tempo real dentro do cálculo de percursos
//
// O planeador (RAPTOR, planeadorIndice.ts) trabalha com os horários do GTFS. Aqui junta-se o que os operadores dizem em
// direto sobre as viagens que estão a circular (GTFS-Realtime, "trip updates"):
//   - Carris Metropolitana: previsões da plataforma GO da TML (organização LA3SO), com os mesmos códigos de viagem do GTFS
//     que a base guarda como "cmh:<viagem>";
//   - UNIR: previsões da TMP na mesma plataforma (organização 53JAZ), com os códigos do GTFS da TMP ("unirh:<viagem>");
//   - STCP: previsões oficiais da rede toda ("stcp:<viagem>"), só dos autocarros que já andam;
//   - TUB (Braga): as mesmas previsões que a app já usa nas partidas ("tub_braga:<viagem>");
//   - CP: o atraso de cada comboio nos quadros das estações (cpPlaneador.ts), só no dia de hoje.
// Para cada viagem com previsão calcula-se o atraso em cada paragem do padrão: o motor passa a usar a hora prevista para
// entrar, sair e fazer transbordos, deixa de propor viagens suprimidas e não entra em paragens por onde o veículo já passou
// ou que vai saltar. Nada se inventa: sem previsão recente (menos de 3 min) fica o horário.
// =====================================================================================
import { chaveDaViagemTml, correcaoNaParagem, corrigirPrevisoes, FEEDS_OUTROS_TML, RAMPA_UNIR, repartirPorOperador } from './previsaoTml';
import { atrasosDoComboio, atrasosDosComboios, atualizarComboios, limparComboios, versaoComboios } from './cpPlaneador';
import { numeroComboioCp } from './cpAtrasos';
import { DateTime } from 'luxon';
import type { Indice } from './planeadorIndice';
import { lerHoraDoFicheiro, lerViagensTub, viagensTub, type ViagemTub } from './tubTempoReal';
import { registerCacheClearCallback } from './db/gtfsDatabase';
import { comPosicao, redeStcp, type RedeStcp } from './stcpViagens';

/** Previsões em GTFS-Realtime da Carris Metropolitana (plataforma GO da TML; sem chave) */
export const URL_PREVISOES_CM = 'https://go.tmlmobilidade.pt/hub/api/v1/LA3SO/eta/gtfs.pb';
/** Previsões em GTFS-Realtime da UNIR (TMP, na mesma plataforma; sem chave) */
export const URL_PREVISOES_UNIR = 'https://go.tmlmobilidade.pt/hub/api/v1/53JAZ/eta/gtfs.pb';
/** O mesmo, com todos os operadores da plataforma: MobiCascais, SIGA, CAM, Horários do Funchal e Flaviamobil (só se pede quando faz falta) */
export const URL_PREVISOES_TODOS = 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/eta/gtfs.pb';

/** Valor de atraso que quer dizer "não se pode usar esta paragem nesta viagem" (já passou, vai saltar ou foi suprimida) */
export const NAO = 0x40000000;
/** Previsões com mais de 3 minutos não entram no cálculo */
export const IDADE_MAXIMA_S = 180;
/** Uma previsão a mais de 3 horas do horário é de outro dia (ou está errada): ignora-se a viagem */
const DESVIO_MAXIMO_S = 3 * 3600;
/**
 * Um autocarro não anda 10 min adiantado: uma previsão assim é de um veículo posto na viagem errada (a TML chegou a dar 25 min de
 * avanço). A viagem fica com o horário.
 */
export const ADIANTO_MAXIMO_S = 10 * 60;

const TTL_MS = 20_000;
const ESPERA_APOS_FALHA_MS = 60_000;
const TIMEOUT_MS = 4_000;
const MAX_BYTES = 8 * 1024 * 1024;

interface Fonte { prefixo: string; feed: string; viagens: Map<string, ViagemTub>; hora: number; quando: number }

/** Uma fonte da plataforma GO da TML: um pedido partilhado por todos, no máximo de 20 em 20 s (60 s depois de uma falha) */
interface FonteTml { nome: string; url: string; prefixo: string; feed: string; dados: Fonte | null; emCurso: Promise<void> | null; ultimoPedido: number; falhou: boolean; ultimoAviso: number }
const fontesTml: FonteTml[] = [
  { nome: 'Carris Metropolitana', url: URL_PREVISOES_CM, prefixo: 'cmh:', feed: 'cmh', dados: null, emCurso: null, ultimoPedido: 0, falhou: false, ultimoAviso: 0 },
  { nome: 'UNIR', url: URL_PREVISOES_UNIR, prefixo: 'unirh:', feed: 'unirh', dados: null, emCurso: null, ultimoPedido: 0, falhou: false, ultimoAviso: 0 },
];
let versao = 0;

async function pedirTml(f: FonteTml): Promise<void> {
  f.ultimoPedido = Date.now();
  try {
    const res = await fetch(f.url, { headers: { 'User-Agent': 'PAROU.PT/2.0 (+https://parou.pt)' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const corpo = new Uint8Array(await res.arrayBuffer());
    if (corpo.byteLength > MAX_BYTES) throw new Error('ficheiro grande demais');
    const hora = lerHoraDoFicheiro(corpo);
    const viagens = new Map<string, ViagemTub>();
    for (const v of lerViagensTub(corpo, hora)) { corrigirPrevisoes(v, hora, f.feed === 'unirh' ? RAMPA_UNIR : undefined); viagens.set(v.tripId, v); }
    f.dados = { prefixo: f.prefixo, feed: f.feed, viagens, hora, quando: Date.now() };
    versao++;
    f.falhou = false;
  } catch (e: any) {
    f.falhou = true;
    if (Date.now() - f.ultimoAviso > 10 * 60 * 1000) {
      f.ultimoAviso = Date.now();
      console.warn(`[Planeador] previsões da ${f.nome}: não consegui ler (${e?.message || e}); uso o horário.`);
    }
  }
}

const idade = (f: { hora: number; quando: number }) => Math.max((Date.now() - f.quando) / 1000, f.hora ? Date.now() / 1000 - f.hora : 0);

/** Os outros operadores da plataforma, repartidos (previsaoTml.ts). Um pedido partilhado, no máximo de 20 em 20 s. */
const outros: { hora: number; quando: number; porFeed: Map<string, Map<string, ViagemTub>>; emCurso: Promise<void> | null; ultimoPedido: number; falhou: boolean; ultimoAviso: number } =
  { hora: 0, quando: 0, porFeed: new Map(), emCurso: null, ultimoPedido: 0, falhou: false, ultimoAviso: 0 };
async function pedirOutros(): Promise<void> {
  outros.ultimoPedido = Date.now();
  try {
    const res = await fetch(URL_PREVISOES_TODOS, { headers: { 'User-Agent': 'PAROU.PT/2.0 (+https://parou.pt)' }, signal: AbortSignal.timeout(2 * TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const corpo = new Uint8Array(await res.arrayBuffer());
    if (corpo.byteLength > MAX_BYTES) throw new Error('ficheiro grande demais');
    const hora = lerHoraDoFicheiro(corpo);
    Object.assign(outros, { porFeed: repartirPorOperador(lerViagensTub(corpo, hora), hora), hora, quando: Date.now(), falhou: false });
    versao++;
  } catch (e: any) {
    outros.falhou = true;
    if (Date.now() - outros.ultimoAviso > 10 * 60 * 1000) {
      outros.ultimoAviso = Date.now();
      console.warn(`[Previsões] ficheiro dos outros operadores: não consegui ler (${e?.message || e}); uso o horário.`);
    }
  }
}
const outrosRecentes = () => outros.quando > 0 && idade(outros) <= IDADE_MAXIMA_S;

/** Previsões de um operador da plataforma GO (UNIR incluída), pelo código da viagem na base (chaveDaViagemTml). null = sem previsões */
export async function viagensTml(feed: string, maxEsperaMs = 1500): Promise<{ viagens: Map<string, ViagemTub>; hora: number } | null> {
  if (feed === 'unir' || feed === 'unirh') return viagensUnir(maxEsperaMs);
  if (!FEEDS_OUTROS_TML.has(feed)) return null;
  const agora = Date.now();
  if (agora - outros.quando >= TTL_MS && !outros.emCurso && agora - outros.ultimoPedido >= (outros.falhou ? ESPERA_APOS_FALHA_MS : TTL_MS)) {
    outros.emCurso = pedirOutros().finally(() => { outros.emCurso = null; });
  }
  if (outros.emCurso && !(outros.quando && idade(outros) < 60)) {
    let t: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([outros.emCurso, new Promise<void>((r) => { t = setTimeout(r, maxEsperaMs); })]);
    if (t) clearTimeout(t);
  }
  const viagens = outros.porFeed.get(feed);
  return viagens && outrosRecentes() ? { viagens, hora: outros.hora } : null;
}

/** A viagem da Carris Metropolitana nas previsões já lidas (para corrigir as horas da API das paragens). Pede o ficheiro se for velho. */
export async function viagensCm(maxEsperaMs = 1500): Promise<Map<string, ViagemTub> | null> {
  const f = fontesTml[0];
  const agora = Date.now();
  if ((!f.dados || agora - f.dados.quando >= TTL_MS) && !f.emCurso && agora - f.ultimoPedido >= (f.falhou ? ESPERA_APOS_FALHA_MS : TTL_MS)) {
    f.emCurso = pedirTml(f).finally(() => { f.emCurso = null; });
  }
  if (f.emCurso && !(f.dados && idade(f.dados) < 60)) {
    let t: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([f.emCurso, new Promise<void>((r) => { t = setTimeout(r, maxEsperaMs); })]);
    if (t) clearTimeout(t);
  }
  return f.dados && idade(f.dados) <= IDADE_MAXIMA_S ? f.dados.viagens : null;
}

/** «14:05:30» + segundos (depois da meia-noite a CM escreve 24:10:00) */
function somarAHora(hora: string, s: number): string {
  const [h, m, seg] = hora.split(':').map(Number);
  const t = (h || 0) * 3600 + (m || 0) * 60 + (seg || 0) + s;
  return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((x) => String(x).padStart(2, '0')).join(':');
}

/**
 * As horas previstas da API da CM vêm cedo demais para os autocarros que ainda estão longe: soma-se o que falta (previsaoTml.ts).
 * Uma previsão mais de 10 min antes do horário não vale: a 1/1/2027 a API dava «19:22» ao 2754 das 19:51 e ao 2750 das 20:23 (autocarros
 * ainda noutra viagem), e as paragens favoritas ou diziam «a chegar» ou deixavam de os mostrar. Fica a hora do horário.
 */
export async function corrigirChegadasCm(chegadas: any[], ler: () => Promise<Map<string, ViagemTub> | null> = () => viagensCm(1200), agoraS = Date.now() / 1000): Promise<void> {
  if (!chegadas.some((a) => a?.estimated_arrival_unix)) return;
  const viagens = chegadas.some((a) => a?.estimated_arrival_unix && a.trip_id) ? await ler().catch(() => null) : null;
  for (const a of chegadas) {
    if (!a?.estimated_arrival_unix) continue;
    const mais = viagens && a.trip_id ? correcaoNaParagem(viagens.get(String(a.trip_id)), Number(a.stop_sequence)) : 0;
    if (mais) {
      a.estimated_arrival_unix += mais;
      if (/^\d{1,2}:\d{2}/.test(String(a.estimated_arrival || ''))) a.estimated_arrival = somarAHora(a.estimated_arrival, mais);
    }
    if (!a.scheduled_arrival_unix || !a.scheduled_arrival) continue;
    // já passou a hora prevista, a do horário ainda não, e a API não o viu passar: não se sabe quando vem
    const jaPassou = !a.observed_arrival_unix && a.estimated_arrival_unix < agoraS - 30 && a.scheduled_arrival_unix > agoraS;
    if (jaPassou || a.estimated_arrival_unix < a.scheduled_arrival_unix - ADIANTO_MAXIMO_S) {
      a.estimated_arrival = null;
      a.estimated_arrival_unix = null;
    }
  }
}

/**
 * Previsões da UNIR (a mesma leitura do cálculo de percursos), para as listas de partidas. null = sem previsões recentes.
 */
export async function viagensUnir(maxEsperaMs = 1500): Promise<{ viagens: Map<string, ViagemTub>; hora: number } | null> {
  const f = fontesTml[1];
  const agora = Date.now();
  if ((!f.dados || agora - f.dados.quando >= TTL_MS) && !f.emCurso && agora - f.ultimoPedido >= (f.falhou ? ESPERA_APOS_FALHA_MS : TTL_MS)) {
    f.emCurso = pedirTml(f).finally(() => { f.emCurso = null; });
  }
  if (f.emCurso && !(f.dados && idade(f.dados) < 60)) {
    let t: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([f.emCurso, new Promise<void>((r) => { t = setTimeout(r, maxEsperaMs); })]);
    if (t) clearTimeout(t);
  }
  return f.dados && idade(f.dados) <= IDADE_MAXIMA_S ? { viagens: f.dados.viagens, hora: f.dados.hora } : null;
}

let tub: Fonte | null = null;
let stcp: Fonte | null = null;
let stcpDe: RedeStcp | null = null;

/**
 * Atualiza as previsões e espera por elas até `maxEsperaMs` (só se não houver nenhumas de há menos de 1 min: aí usa-se o
 * que há e atualiza-se por trás). Chamar no início de cada planeamento.
 */
export async function atualizarTempoReal(maxEsperaMs = 800, estacoesCp: string[] = [], comOutros = false): Promise<void> {
  const agora = Date.now();
  const recente = (f: Fonte | null) => !!f && idade(f) < 60;
  const espera: Promise<unknown>[] = [];
  for (const f of fontesTml) {
    const fresca = !!f.dados && agora - f.dados.quando < TTL_MS;
    if (!fresca && !f.emCurso && agora - f.ultimoPedido >= (f.falhou ? ESPERA_APOS_FALHA_MS : TTL_MS)) {
      f.emCurso = pedirTml(f).finally(() => { f.emCurso = null; });
    }
    if (!fresca && f.emCurso && !recente(f.dados)) espera.push(f.emCurso);
  }
  espera.push(viagensTub(recente(tub) ? 0 : maxEsperaMs).then((d) => {
    if (d && (!tub || tub.viagens !== d.dados)) { tub = { prefixo: 'tub_braga:', feed: 'tub_braga', viagens: d.dados, hora: Math.floor(Date.now() / 1000 - d.idadeS), quando: Date.now() - d.idadeS * 1000 }; versao++; }
  }).catch(() => undefined));
  espera.push(redeStcp(recente(stcp) ? 0 : maxEsperaMs).then((r) => {
    if (!r || r === stcpDe) return;
    stcpDe = r;
    const viagens = new Map<string, ViagemTub>();
    for (const [id, v] of r.viagens) if (comPosicao(v)) viagens.set(id, v);
    for (const id of r.suprimidas) viagens.set(id, { tripId: id, routeId: '', cancelada: true, epoch: r.hora, paragens: [] });
    stcp = { prefixo: 'stcp:', feed: 'stcp', viagens, hora: r.hora, quando: r.quando };
    versao++;
  }).catch(() => undefined));
  if (estacoesCp.length) espera.push(atualizarComboios(estacoesCp));
  if (comOutros) espera.push(viagensTml('horarios_funchal', maxEsperaMs));
  let t: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all(espera), new Promise<void>((r) => { t = setTimeout(r, maxEsperaMs); })]);
  if (t) clearTimeout(t);
}

/** O operador tem esta viagem no ficheiro em direto? null = sem ficheiro recente (não se sabe) */
export function viagemNoFicheiro(feed: string, tripId: string): boolean | null {
  if (feed === 'stcp') return stcpDe && idade(stcpDe) <= IDADE_MAXIMA_S ? stcpDe.viagens.has(tripId.replace(/^stcp:/, '')) : null;
  return null;
}

/** Atrasos de um padrão: viagem (posição no padrão) -> atraso em segundos em cada paragem (ou NAO) */
export interface RtPadrao {
  viagens: Map<number, Int32Array>; maxAtraso: number; maxAdianto: number;
  /** Comboios: viagem -> primeira posição com atraso conhecido (antes dela a hora é a do horário) */
  desde?: Map<number, number>;
}
export type CamadaTempoReal = Map<number, RtPadrao>;

const camadas = new Map<string, CamadaTempoReal>();
let camadasDe: Indice | null = null;
let viagemDe: { ix: Indice; mapa: Map<string, number[]> } | null = null;

registerCacheClearCallback(() => { camadas.clear(); viagemDe = null; camadasDe = null; comboiosDe = null; camadaCp = null; });

/** Código de viagem -> padrão * 2^20 + posição (só dos feeds com previsões; no Funchal o mesmo código serve vários calendários e o motor só usa o do dia) */
function viagensDoIndice(ix: Indice): Map<string, number[]> {
  if (viagemDe && viagemDe.ix === ix) return viagemDe.mapa;
  const mapa = new Map<string, number[]>();
  ix.padroes.forEach((pd, p) => {
    const outro = FEEDS_OUTROS_TML.has(pd.feed);
    if (pd.freq || (!outro && pd.feed !== 'cmh' && pd.feed !== 'unirh' && pd.feed !== 'tub_braga' && pd.feed !== 'stcp')) return;
    for (let t = 0; t < pd.nT; t++) {
      const chave = outro ? `${pd.feed}:${chaveDaViagemTml(pd.feed, pd.tripId[t])}` : pd.tripId[t];
      const l = mapa.get(chave);
      if (l) l.push(p * 1048576 + t); else mapa.set(chave, [p * 1048576 + t]);
    }
  });
  viagemDe = { ix, mapa };
  return mapa;
}

/** Número do comboio -> viagens do índice (o mesmo comboio pode ter horários diferentes conforme o dia; o motor só usa as do dia) */
let comboiosDe: { ix: Indice; mapa: Map<string, number[]> } | null = null;
function comboiosDoIndice(ix: Indice): Map<string, number[]> {
  if (comboiosDe && comboiosDe.ix === ix) return comboiosDe.mapa;
  const mapa = new Map<string, number[]>();
  ix.padroes.forEach((pd, p) => {
    if (pd.freq || pd.feed !== 'cp') return;
    for (let t = 0; t < pd.nT; t++) {
      const n = numeroComboioCp(pd.tripId[t]);
      if (n) mapa.set(n, [...(mapa.get(n) || []), p * 1048576 + t]);
    }
  });
  comboiosDe = { ix, mapa };
  return mapa;
}

/**
 * Camada de tempo real para as viagens de um dia de serviço (aaaammdd). undefined = nada a corrigir.
 * Fica em memória enquanto as previsões não mudarem.
 */
export function camadaTempoReal(ix: Indice, diaServico: string): CamadaTempoReal | undefined {
  const base = camadaDosFicheiros(ix, diaServico);
  // Os quadros da CP são só os de hoje. Os padrões da CP nunca estão na outra camada: junta-se sem a voltar a calcular
  if (diaServico !== DateTime.now().setZone('Europe/Lisbon').toFormat('yyyyMMdd')) return base;
  if (camadaCp?.ix === ix && camadaCp.versao === versaoComboios() && camadaCp.base === base && Date.now() - camadaCp.quando < 60_000) return camadaCp.junta;
  const comboios = atrasosDosComboios();
  let junta = base;
  if (comboios.size) {
    junta = new Map(base || []);
    for (const [n, porEstacao] of comboios) {
      for (const cod of comboiosDoIndice(ix).get(n) || []) {
        const p = Math.floor(cod / 1048576), t = cod % 1048576;
        const pd = ix.padroes[p], nS = pd.stops.length, o = t * nS;
        const r = atrasosDoComboio(Array.from(pd.stops, (x) => ix.stopId[x]), Array.from({ length: nS }, (_, j) => pd.dep[o + j]), porEstacao);
        if (!r) continue;
        let rp = junta.get(p);
        if (!rp) { rp = { viagens: new Map(), maxAtraso: 0, maxAdianto: 0, desde: new Map() }; junta.set(p, rp); }
        rp.viagens.set(t, r.atrasos);
        rp.desde!.set(t, r.desde);
        for (const d of r.atrasos) if (d > rp.maxAtraso) rp.maxAtraso = d;
      }
    }
    if (!junta.size) junta = undefined;
  }
  camadaCp = { ix, versao: versaoComboios(), base, junta, quando: Date.now() };
  return junta;
}
let camadaCp: { ix: Indice; versao: number; base: CamadaTempoReal | undefined; junta: CamadaTempoReal | undefined; quando: number } | null = null;

function camadaDosFicheiros(ix: Indice, diaServico: string): CamadaTempoReal | undefined {
  const deOutros: Fonte[] = outrosRecentes() ? [...outros.porFeed].map(([feed, viagens]) => ({ prefixo: `${feed}:`, feed, viagens, hora: outros.hora, quando: outros.quando })) : [];
  const fontes = [...fontesTml.map((f) => f.dados), tub, stcp, ...deOutros].filter((f): f is Fonte => !!f && idade(f) <= IDADE_MAXIMA_S);
  if (!fontes.length) return undefined;
  if (camadasDe !== ix) { camadas.clear(); camadasDe = ix; }
  const chave = `${diaServico}|${versao}|${fontes.map((f) => f.feed).join(',')}`;
  const ja = camadas.get(chave);
  if (ja) return ja.size ? ja : undefined;
  const noon = DateTime.fromFormat(diaServico, 'yyyyMMdd', { zone: 'Europe/Lisbon' }).set({ hour: 12, minute: 0, second: 0, millisecond: 0 });
  if (!noon.isValid) return undefined;
  const m0 = Math.floor(noon.minus({ hours: 12 }).toSeconds());
  const porViagem = viagensDoIndice(ix);
  const camada: CamadaTempoReal = new Map();
  for (const f of fontes) {
    const outro = FEEDS_OUTROS_TML.has(f.feed);
    for (const [codigo, v] of f.viagens) {
      if (v.dia && v.dia !== diaServico) continue;
      for (const cod of porViagem.get(f.prefixo + (outro ? codigo : v.tripId)) || []) {
        const p = Math.floor(cod / 1048576), t = cod % 1048576;
        const atrasos = atrasosDaViagem(ix, p, t, v, m0, f.prefixo);
        if (!atrasos) continue;
        let rp = camada.get(p);
        if (!rp) { rp = { viagens: new Map(), maxAtraso: 0, maxAdianto: 0 }; camada.set(p, rp); }
        rp.viagens.set(t, atrasos);
        for (const d of atrasos) {
          if (d === NAO) continue;
          if (d > rp.maxAtraso) rp.maxAtraso = d;
          if (-d > rp.maxAdianto) rp.maxAdianto = -d;
        }
      }
    }
  }
  if (camadas.size > 8) camadas.clear();
  camadas.set(chave, camada);
  return camada.size ? camada : undefined;
}

/**
 * Atraso em cada paragem do padrão. Antes da primeira paragem com previsão o veículo já passou (NAO); entre previsões vale a
 * última (como diz a norma GTFS-Realtime); paragens saltadas e viagens suprimidas ficam NAO.
 */
export function atrasosDaViagem(ix: Indice, p: number, t: number, v: ViagemTub, meiaNoite: number, prefixo: string): Int32Array | null {
  const pd = ix.padroes[p], nS = pd.stops.length, o = t * nS;
  const atrasos = new Int32Array(nS).fill(NAO);
  if (v.cancelada) return atrasos;
  const prefixoParagem = prefixo === 'cmh:' ? 'cm:' : prefixo === 'unirh:' ? 'unir:' : prefixo;
  const marcas = new Map<number, { d: number | null; salta: boolean }>();
  let ultima = 0;
  const paragens = [...v.paragens].sort((a, b) => a.sequencia - b.sequencia);
  for (const s of paragens) {
    // posição no padrão: pela sequência do GTFS e, se não bater, pelo código da paragem
    let pos = -1;
    for (let j = ultima; j < nS; j++) if (pd.seq[o + j] === s.sequencia) { pos = j; break; }
    if (pos < 0) for (let j = ultima; j < nS; j++) if (ix.stopId[pd.stops[j]] === prefixoParagem + s.paragem) { pos = j; break; }
    if (pos < 0) continue;
    ultima = pos;
    let d: number | null = null;
    if (s.chegada) d = s.chegada - (meiaNoite + pd.arr[o + pos]);
    else if (s.partida) d = s.partida - (meiaNoite + pd.dep[o + pos]);
    else if (s.atrasoChegada !== undefined) d = s.atrasoChegada;
    else if (s.atrasoPartida !== undefined) d = s.atrasoPartida;
    if (d !== null && Math.abs(d) > DESVIO_MAXIMO_S) return null; // de outro dia
    if (d !== null && d < -ADIANTO_MAXIMO_S) return null; // adiantado demais: previsão de outra viagem
    marcas.set(pos, { d, salta: s.saltada });
  }
  if (!marcas.size) return null;
  const primeira = Math.min(...marcas.keys());
  // Ainda na 1.ª paragem: o autocarro não sai antes da hora, por isso não vem adiantado
  if (primeira === 0) for (const m of marcas.values()) if (m.d !== null && m.d < 0) m.d = 0;
  let atual: number | null = null;
  let conhecida = false;
  // As horas previstas nunca andam para trás ao longo da viagem: a TML às vezes dá a uma paragem mais à frente uma hora antes da
  // de uma paragem anterior, e o motor aproveitava isso para "viajar no tempo" (percursos com a viagem seguinte a sair antes de a
  // anterior chegar). Cada paragem fica, no mínimo, com a hora prevista da anterior.
  let horaAnterior = -Infinity;
  for (let j = primeira; j < nS; j++) {
    const m = marcas.get(j);
    if (m && m.d !== null) { atual = m.d; conhecida = true; }
    if (!conhecida) continue; // sem hora prevista ainda (só "salta"): fica NAO até haver uma
    let d = atual as number;
    const chega = pd.arr[o + j], parte = pd.dep[o + j];
    if (chega + d < horaAnterior) d = horaAnterior - chega;
    horaAnterior = Math.max(horaAnterior, chega + d, parte + d);
    atrasos[j] = m?.salta ? NAO : d;
  }
  return atrasos;
}

/** Hora prevista (segundos do dia de serviço) de partida ou chegada; -1 = não se pode usar; sem previsão, o horário */
export function horaPrevista(ix: Indice, rt: CamadaTempoReal | undefined, p: number, t: number, pos: number, chegada: boolean): { hora: number; atraso?: number } {
  const pd = ix.padroes[p], nS = pd.stops.length;
  const base = chegada ? pd.arr[t * nS + pos] : pd.dep[t * nS + pos];
  const a = rt?.get(p)?.viagens.get(t);
  if (!a) return { hora: base };
  const d = a[pos];
  if (d === NAO) return { hora: -1 };
  const desde = rt?.get(p)?.desde?.get(t);
  if (desde !== undefined && pos < desde) return { hora: base };
  return { hora: base + d, atraso: d };
}

/** Só para os testes: esquece as previsões */
export function limparTempoRealPlaneador(): void {
  for (const f of fontesTml) { f.dados = null; f.emCurso = null; f.ultimoPedido = 0; f.falhou = false; }
  tub = null; camadas.clear(); versao++; limparComboios();
  Object.assign(outros, { hora: 0, quando: 0, porFeed: new Map(), emCurso: null, ultimoPedido: 0, falhou: false });
}
