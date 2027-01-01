import { semGritar } from '../utils/semGritar';
import { semEntidades } from '../utils/textoAviso';
import { pedirTraducoes, titulosTraduzidos } from './traducoesAvisos';
// =====================================================================================
// PAROU.PT — Alertas
// Junta numa só resposta o que interessa a quem anda de transportes:
//   - tempo agora (Open-Meteo) e previsão + avisos meteorológicos (IPMA)
//   - feriados nacionais, regionais e municipais (calculados)
//   - perturbações e greves anunciadas pelos operadores (centro de alertas)
//   - notícias de greves, trânsito, mau tempo e obras (RSS de RTP, Público, Observador, CM)
// Cada fonte tem cache própria e falha em silêncio: se uma cair, as outras continuam.
// =====================================================================================
import { DateTime } from 'luxon';
import { categoriaDoAviso } from '../utils/imagemAviso';
import { dadosDoCartaz, type DadosCartaz } from '../utils/cartazAviso';
import { getCentralAlerts, ePlenarioOuConstrangimento } from './centralAlertsEngine';
import { obterIncidentes, IncidenteProtecaoCivil } from './fogosEngine';
import { getDatabase } from './db/gtfsDatabase';
import { areasLocaisAviso, zonaSoDeAvisos, porAreaPreferida, nomeDaZona, regiaoDaZona, NOME_ZONA_AVISO } from './zonasAvisoIlhas';
import { arquivarNoticias } from './historico';

const UA = 'PAROU.PT/2.0 (+https://parou.pt)';
const ZONA = 'Europe/Lisbon';

// ---------------------------------------------------------------------------------
// Cache simples com deduplicação de pedidos em curso
// ---------------------------------------------------------------------------------
const cache = new Map<string, { t: number; v: unknown }>();
const emCurso = new Map<string, Promise<unknown>>();

// Nenhuma fonte pode prender a resposta: se não acabar a tempo, segue com o valor de recurso.
// (Um pedido que nunca terminava deixou /api/alertas sem responder e a página Notícias vazia.)
function comLimite<T>(p: Promise<T>, ms: number, recurso: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(recurso), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      () => { clearTimeout(t); resolve(recurso); },
    );
  });
}

async function emCache<T>(chave: string, ttlMs: number, fn: () => Promise<T>, recurso: T): Promise<T> {
  const c = cache.get(chave);
  if (c && Date.now() - c.t < ttlMs) return c.v as T;
  const pendente = emCurso.get(chave);
  // Já há um valor (um pouco antigo): responde logo com ele e atualiza em segundo plano,
  // para a página nunca ficar à espera de uma fonte lenta. O aquecimento periódico
  // (aquecerAlertas) garante que raramente está desatualizado.
  if (c && Date.now() - c.t < ttlMs * 6) {
    if (!pendente) emCacheAtualizar(chave, ttlMs, fn, recurso, c);
    return c.v as T;
  }
  if (pendente) return pendente as Promise<T>;
  return emCacheAtualizar(chave, ttlMs, fn, recurso, c);
}

function emCacheAtualizar<T>(chave: string, ttlMs: number, fn: () => Promise<T>, recurso: T, c: { t: number; v: unknown } | undefined): Promise<T> {
  const p = (async () => {
    try {
      // Limite duro: um pedido pendurado nunca pode ficar em curso para sempre
      const v = await Promise.race([
        fn(),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('sem resposta em 15 s')), 15_000)),
      ]);
      cache.set(chave, { t: Date.now(), v });
      return v;
    } catch (err) {
      console.warn(`[Alertas] ${chave}: ${(err as Error)?.message || err}`);
      // Mantém o último valor bom durante mais algum tempo; tenta outra vez daqui a 1 min
      if (c) {
        cache.set(chave, { t: Date.now() - ttlMs + 60_000, v: c.v });
        return c.v as T;
      }
      // Fonte em baixo: não volta a tentar durante 5 min (para não atrasar cada pedido)
      cache.set(chave, { t: Date.now() - ttlMs + 5 * 60_000, v: recurso });
      return recurso;
    } finally {
      emCurso.delete(chave);
    }
  })();
  emCurso.set(chave, p);
  return p as Promise<T>;
}

async function buscarJson(url: string, ms = 5000): Promise<any> {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  return r.json();
}

async function buscarTexto(url: string, ms = 6000): Promise<string> {
  const r = await fetch(url, {
    headers: { 'User-Agent': `Mozilla/5.0 (compatible; ${UA})`, Accept: 'application/rss+xml, application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(ms),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  const cabeca = new TextDecoder('latin1').decode(buf.slice(0, 200)).toLowerCase();
  const tipo = (r.headers.get('content-type') || '').toLowerCase();
  const latin = /iso-8859-1|latin1|windows-1252/.test(tipo) || /encoding=["'](iso-8859-1|windows-1252)/.test(cabeca);
  return new TextDecoder(latin ? 'windows-1252' : 'utf-8').decode(buf);
}

function semAcentos(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function distanciaKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ---------------------------------------------------------------------------------
// Distritos (IPMA)
// ---------------------------------------------------------------------------------
export interface DistritoIpma {
  area: string; // idAreaAviso (ex.: PRT)
  nome: string; // ex.: Porto
  globalIdLocal: number;
  lat: number;
  lon: number;
  idRegiao: number; // 1 continente, 2 Madeira, 3 Açores
}

// Recurso caso o IPMA não responda (capitais de distrito do continente)
const DISTRITOS_RECURSO: DistritoIpma[] = [
  { area: 'AVR', nome: 'Aveiro', globalIdLocal: 1010500, lat: 40.6413, lon: -8.6535, idRegiao: 1 },
  { area: 'BJA', nome: 'Beja', globalIdLocal: 1020500, lat: 38.02, lon: -7.87, idRegiao: 1 },
  { area: 'BRG', nome: 'Braga', globalIdLocal: 1030300, lat: 41.5475, lon: -8.4227, idRegiao: 1 },
  { area: 'BGC', nome: 'Bragança', globalIdLocal: 1040200, lat: 41.8076, lon: -6.7606, idRegiao: 1 },
  { area: 'CBO', nome: 'Castelo Branco', globalIdLocal: 1050200, lat: 39.8217, lon: -7.4957, idRegiao: 1 },
  { area: 'CBR', nome: 'Coimbra', globalIdLocal: 1060300, lat: 40.2081, lon: -8.4194, idRegiao: 1 },
  { area: 'EVR', nome: 'Évora', globalIdLocal: 1070500, lat: 38.5701, lon: -7.9104, idRegiao: 1 },
  { area: 'FAR', nome: 'Faro', globalIdLocal: 1080500, lat: 37.0146, lon: -7.9331, idRegiao: 1 },
  { area: 'GDA', nome: 'Guarda', globalIdLocal: 1090700, lat: 40.5379, lon: -7.2647, idRegiao: 1 },
  { area: 'LRA', nome: 'Leiria', globalIdLocal: 1100900, lat: 39.7473, lon: -8.8069, idRegiao: 1 },
  { area: 'LSB', nome: 'Lisboa', globalIdLocal: 1110600, lat: 38.766, lon: -9.1286, idRegiao: 1 },
  { area: 'PTG', nome: 'Portalegre', globalIdLocal: 1121400, lat: 39.2967, lon: -7.4284, idRegiao: 1 },
  { area: 'PTO', nome: 'Porto', globalIdLocal: 1131200, lat: 41.158, lon: -8.6294, idRegiao: 1 },
  { area: 'STR', nome: 'Santarém', globalIdLocal: 1141600, lat: 39.2362, lon: -8.685, idRegiao: 1 },
  { area: 'STB', nome: 'Setúbal', globalIdLocal: 1151200, lat: 38.5246, lon: -8.8856, idRegiao: 1 },
  { area: 'VCT', nome: 'Viana do Castelo', globalIdLocal: 1160900, lat: 41.6952, lon: -8.8365, idRegiao: 1 },
  { area: 'VRL', nome: 'Vila Real', globalIdLocal: 1171400, lat: 41.3002, lon: -7.7398, idRegiao: 1 },
  { area: 'VIS', nome: 'Viseu', globalIdLocal: 1182300, lat: 40.6619, lon: -7.9097, idRegiao: 1 },
  { area: 'MCS', nome: 'Funchal', globalIdLocal: 2310300, lat: 32.6485, lon: -16.9084, idRegiao: 2 },
  { area: 'MPS', nome: 'Porto Santo', globalIdLocal: 2320100, lat: 33.07, lon: -16.34, idRegiao: 2 },
  { area: 'AOR', nome: 'Ponta Delgada', globalIdLocal: 3420300, lat: 37.7415, lon: -25.6677, idRegiao: 3 },
  { area: 'ACE', nome: 'Angra do Heroísmo', globalIdLocal: 3430100, lat: 38.67, lon: -27.22, idRegiao: 3 },
  { area: 'ACE', nome: 'Horta', globalIdLocal: 3470100, lat: 38.5363, lon: -28.6315, idRegiao: 3 },
  { area: 'AOC', nome: 'Santa Cruz das Flores', globalIdLocal: 3480200, lat: 39.45, lon: -31.13, idRegiao: 3 },
];

async function obterDistritos(): Promise<DistritoIpma[]> {
  return emCache('ipma:distritos', 24 * 3600_000, async () => {
    const j = await buscarJson('https://api.ipma.pt/open-data/distrits-islands.json');
    const lista: DistritoIpma[] = (j?.data || [])
      .map((d: any) => ({
        area: String(d.idAreaAviso || ''),
        nome: String(d.local || ''),
        globalIdLocal: Number(d.globalIdLocal),
        lat: Number(d.latitude),
        lon: Number(d.longitude),
        idRegiao: Number(d.idRegiao) || 1,
      }))
      .filter((d: DistritoIpma) => d.area && d.nome && Number.isFinite(d.lat) && Number.isFinite(d.lon));
    if (lista.length < 10) throw new Error('lista de distritos incompleta');
    return lista;
  }, DISTRITOS_RECURSO);
}

// ---------------------------------------------------------------------------------
// Tempo
// ---------------------------------------------------------------------------------
type Icone = 'sol' | 'lua' | 'sol-nuvens' | 'lua-nuvens' | 'nuvens' | 'nevoeiro' | 'chuvisco' | 'chuva' | 'aguaceiros' | 'neve' | 'trovoada';

function descreverWmo(codigo: number, dia: boolean): { descricao: string; icone: Icone } {
  if (codigo === 0) return { descricao: 'Céu limpo', icone: dia ? 'sol' : 'lua' };
  if (codigo === 1) return { descricao: 'Pouco nublado', icone: dia ? 'sol-nuvens' : 'lua-nuvens' };
  if (codigo === 2) return { descricao: 'Parcialmente nublado', icone: dia ? 'sol-nuvens' : 'lua-nuvens' };
  if (codigo === 3) return { descricao: 'Nublado', icone: 'nuvens' };
  if (codigo === 45 || codigo === 48) return { descricao: 'Nevoeiro', icone: 'nevoeiro' };
  if (codigo >= 51 && codigo <= 57) return { descricao: 'Chuvisco', icone: 'chuvisco' };
  if (codigo === 61) return { descricao: 'Chuva fraca', icone: 'chuva' };
  if (codigo === 63) return { descricao: 'Chuva', icone: 'chuva' };
  if (codigo === 65) return { descricao: 'Chuva forte', icone: 'chuva' };
  if (codigo === 66 || codigo === 67) return { descricao: 'Chuva gelada', icone: 'chuva' };
  if (codigo >= 71 && codigo <= 77) return { descricao: 'Neve', icone: 'neve' };
  if (codigo === 80) return { descricao: 'Aguaceiros fracos', icone: 'aguaceiros' };
  if (codigo === 81) return { descricao: 'Aguaceiros', icone: 'aguaceiros' };
  if (codigo === 82) return { descricao: 'Aguaceiros fortes', icone: 'aguaceiros' };
  if (codigo === 85 || codigo === 86) return { descricao: 'Aguaceiros de neve', icone: 'neve' };
  if (codigo >= 95) return { descricao: codigo === 95 ? 'Trovoada' : 'Trovoada com granizo', icone: 'trovoada' };
  return { descricao: '—', icone: 'nuvens' };
}

// Tipos de tempo do IPMA (idWeatherType) -> ícone
function iconeIpma(id: number): Icone {
  if (id === 1) return 'sol';
  if (id === 2 || id === 3 || id === 25) return 'sol-nuvens';
  if (id === 4 || id === 5 || id === 24 || id === 27) return 'nuvens';
  if (id === 16 || id === 17 || id === 26) return 'nevoeiro';
  if (id === 6 || id === 7 || id === 8 || id === 15) return 'aguaceiros';
  if (id === 9 || id === 10 || id === 11 || id === 12 || id === 13 || id === 14) return 'chuva';
  if (id === 18 || id === 21 || id === 22) return 'neve';
  if (id === 19 || id === 20 || id === 23) return 'trovoada';
  return 'nuvens';
}

async function tiposTempoIpma(): Promise<Map<number, string>> {
  const lista = await emCache('ipma:tipos', 24 * 3600_000, async () => {
    const j = await buscarJson('https://api.ipma.pt/open-data/weather-type-classe.json');
    return (j?.data || []).map((t: any) => [Number(t.idWeatherType), String(t.descWeatherTypePT || '').trim()] as [number, string]);
  }, [] as Array<[number, string]>);
  return new Map(lista);
}

export interface TempoAgora {
  temperatura: number;
  sensacao?: number;
  codigo: number;
  descricao: string;
  icone: Icone;
  vento?: number;
  dia: boolean;
  hora: string;
}

/** Pedidos novos à Open-Meteo na última hora (a quota diária é partilhada por todos: no máximo 400 por hora) */
let meteoJanela = { ini: 0, n: 0 };
async function tempoAgora(lat: number, lon: number): Promise<TempoAgora | null> {
  // só Portugal (continente, Madeira e Açores): pedidos de fora não gastam a quota
  if (!(lat >= 32 && lat <= 42.3 && lon >= -31.6 && lon <= -6)) return null;
  const la = Math.round(lat * 20) / 20;
  const lo = Math.round(lon * 20) / 20;
  return emCache(`meteo:${la},${lo}`, 10 * 60_000, async () => {
    const agora = Date.now();
    if (agora - meteoJanela.ini > 3600_000) meteoJanela = { ini: agora, n: 0 };
    if (++meteoJanela.n > 400) throw new Error('limite de pedidos à Open-Meteo nesta hora');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day&timezone=Europe%2FLisbon`;
    const j = await buscarJson(url, 6000);
    const c = j?.current;
    if (!c || !Number.isFinite(Number(c.temperature_2m))) throw new Error('sem dados atuais');
    const dia = Number(c.is_day) === 1;
    const codigo = Number(c.weather_code) || 0;
    const { descricao, icone } = descreverWmo(codigo, dia);
    return {
      temperatura: Math.round(Number(c.temperature_2m)),
      sensacao: Number.isFinite(Number(c.apparent_temperature)) ? Math.round(Number(c.apparent_temperature)) : undefined,
      codigo,
      descricao,
      icone,
      vento: Number.isFinite(Number(c.wind_speed_10m)) ? Math.round(Number(c.wind_speed_10m)) : undefined,
      dia,
      hora: String(c.time || '').slice(11, 16),
    };
  }, null);
}

export interface DiaPrevisao {
  data: string;
  rotulo: string;
  tMin: number;
  tMax: number;
  descricao: string;
  icone: Icone;
  probChuva: number;
}

async function previsaoIpma(globalIdLocal: number): Promise<DiaPrevisao[]> {
  const brutos = await emCache(`ipma:prev:${globalIdLocal}`, 30 * 60_000, async () => {
    const j = await buscarJson(`https://api.ipma.pt/open-data/forecast/meteorology/cities/daily/${globalIdLocal}.json`);
    const d = j?.data;
    if (!Array.isArray(d) || d.length === 0) throw new Error('previsão vazia');
    return d as any[];
  }, [] as any[]);
  const tipos = await tiposTempoIpma();
  const hoje = DateTime.now().setZone(ZONA).startOf('day');
  const dias = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
  return brutos
    .filter((d) => String(d.forecastDate) >= hoje.toISODate()!)
    .slice(0, 3)
    .map((d) => {
      const data = String(d.forecastDate);
      const dt = DateTime.fromISO(data, { zone: ZONA });
      const diff = Math.round(dt.diff(hoje, 'days').days);
      const rotulo = diff === 0 ? 'Hoje' : diff === 1 ? 'Amanhã' : dias[dt.weekday - 1];
      const id = Number(d.idWeatherType);
      return {
        data,
        rotulo,
        tMin: Math.round(Number(d.tMin)),
        tMax: Math.round(Number(d.tMax)),
        descricao: tipos.get(id) || '',
        icone: iconeIpma(id),
        probChuva: Math.round(Number(d.precipitaProb) || 0),
      };
    });
}

export interface AvisoMeteo {
  nivel: 'yellow' | 'orange' | 'red';
  tipo: string;
  texto: string;
  inicio: string;
  fim: string;
  area: string;
  distrito: string;
  local: boolean;
  ativo: boolean;
}

async function avisosIpma(areaLocal: string, distritos: DistritoIpma[]): Promise<AvisoMeteo[]> {
  const brutos = await emCache('ipma:avisos', 5 * 60_000, async () => {
    const j = await buscarJson('https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json');
    if (!Array.isArray(j)) throw new Error('formato inesperado');
    return j as any[];
  }, [] as any[]);
  const porArea = porAreaPreferida(distritos);
  // Na ilha da Madeira contam como "aqui" a costa onde se está e as serras
  const locais = new Set(areasLocaisAviso(areaLocal));
  const agora = DateTime.now().setZone(ZONA);
  const peso = { red: 3, orange: 2, yellow: 1 } as const;
  const lista: AvisoMeteo[] = [];
  for (const w of brutos) {
    const nivel = String(w.awarenessLevelID || '');
    if (nivel !== 'yellow' && nivel !== 'orange' && nivel !== 'red') continue;
    const fim = DateTime.fromISO(String(w.endTime || ''), { zone: ZONA });
    const inicio = DateTime.fromISO(String(w.startTime || ''), { zone: ZONA });
    if (!fim.isValid || fim < agora) continue;
    const area = String(w.idAreaAviso || '');
    const local = locais.has(area);
    // Noutros distritos só interessam os avisos laranja e vermelho
    if (!local && nivel === 'yellow') continue;
    lista.push({
      nivel,
      tipo: String(w.awarenessTypeName || 'Aviso'),
      texto: String(w.text || '').trim(),
      inicio: inicio.isValid ? inicio.toISO()! : '',
      fim: fim.toISO()!,
      area,
      distrito: nomeDaZona(area, porArea),
      local,
      ativo: !inicio.isValid || inicio <= agora,
    });
  }
  lista.sort((a, b) => Number(b.local) - Number(a.local) || peso[b.nivel] - peso[a.nivel] || a.inicio.localeCompare(b.inicio));
  return lista.slice(0, 12);
}

// ---------------------------------------------------------------------------------
// Feriados
// ---------------------------------------------------------------------------------
function domingoDePascoa(ano: number): DateTime {
  // Algoritmo de Meeus/Jones/Butcher (calendário gregoriano)
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return DateTime.fromObject({ year: ano, month: mes, day: dia }, { zone: ZONA });
}

// Feriados municipais das capitais de distrito (só os confirmados)
const FERIADOS_MUNICIPAIS: Record<string, { mes: number; dia: number; nome: string }> = {
  Lisboa: { mes: 6, dia: 13, nome: 'Santo António' },
  Porto: { mes: 6, dia: 24, nome: 'São João' },
  Braga: { mes: 6, dia: 24, nome: 'São João' },
  Coimbra: { mes: 7, dia: 4, nome: 'Rainha Santa Isabel' },
  Aveiro: { mes: 5, dia: 12, nome: 'Santa Joana' },
  Évora: { mes: 6, dia: 29, nome: 'São Pedro' },
  Faro: { mes: 9, dia: 7, nome: 'Dia do Município' },
  Setúbal: { mes: 9, dia: 15, nome: 'Bocage' },
  Viseu: { mes: 9, dia: 21, nome: 'São Mateus' },
  Leiria: { mes: 5, dia: 22, nome: 'Dia da Cidade' },
  Funchal: { mes: 8, dia: 21, nome: 'Dia da Cidade' },
};

export interface Feriado {
  data: string;
  nome: string;
  ambito: 'nacional' | 'regional' | 'municipal' | 'tolerancia';
  local?: string;
  diaSemana: string;
  emDias: number;
}

function feriadosDoAno(ano: number, distrito: DistritoIpma): Array<Omit<Feriado, 'diaSemana' | 'emDias'> & { dt: DateTime }> {
  const p = domingoDePascoa(ano);
  const f = (mes: number, dia: number) => DateTime.fromObject({ year: ano, month: mes, day: dia }, { zone: ZONA });
  const lista: Array<Omit<Feriado, 'diaSemana' | 'emDias'> & { dt: DateTime }> = [
    { dt: f(1, 1), nome: 'Ano Novo', ambito: 'nacional', data: '' },
    { dt: p.minus({ days: 47 }), nome: 'Carnaval', ambito: 'tolerancia', data: '' },
    { dt: p.minus({ days: 2 }), nome: 'Sexta-feira Santa', ambito: 'nacional', data: '' },
    { dt: p, nome: 'Páscoa', ambito: 'nacional', data: '' },
    { dt: f(4, 25), nome: 'Dia da Liberdade', ambito: 'nacional', data: '' },
    { dt: f(5, 1), nome: 'Dia do Trabalhador', ambito: 'nacional', data: '' },
    { dt: p.plus({ days: 60 }), nome: 'Corpo de Deus', ambito: 'nacional', data: '' },
    { dt: f(6, 10), nome: 'Dia de Portugal', ambito: 'nacional', data: '' },
    { dt: f(8, 15), nome: 'Assunção de Nossa Senhora', ambito: 'nacional', data: '' },
    { dt: f(10, 5), nome: 'Implantação da República', ambito: 'nacional', data: '' },
    { dt: f(11, 1), nome: 'Dia de Todos os Santos', ambito: 'nacional', data: '' },
    { dt: f(12, 1), nome: 'Restauração da Independência', ambito: 'nacional', data: '' },
    { dt: f(12, 8), nome: 'Imaculada Conceição', ambito: 'nacional', data: '' },
    { dt: f(12, 25), nome: 'Natal', ambito: 'nacional', data: '' },
  ];
  if (distrito.idRegiao === 2) lista.push({ dt: f(7, 1), nome: 'Dia da Região Autónoma da Madeira', ambito: 'regional', local: 'Madeira', data: '' });
  if (distrito.idRegiao === 3) lista.push({ dt: p.plus({ days: 50 }), nome: 'Dia da Região Autónoma dos Açores', ambito: 'regional', local: 'Açores', data: '' });
  const mun = FERIADOS_MUNICIPAIS[distrito.nome];
  if (mun) lista.push({ dt: f(mun.mes, mun.dia), nome: mun.nome, ambito: 'municipal', local: distrito.nome, data: '' });
  return lista;
}

function proximosFeriados(distrito: DistritoIpma): Feriado[] {
  const hoje = DateTime.now().setZone(ZONA).startOf('day');
  const dias = ['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado', 'domingo'];
  const todos = [...feriadosDoAno(hoje.year, distrito), ...feriadosDoAno(hoje.year + 1, distrito)];
  return todos
    .map((x) => ({ ...x, emDias: Math.round(x.dt.startOf('day').diff(hoje, 'days').days) }))
    .filter((x) => x.emDias >= 0 && x.emDias <= 120)
    .sort((a, b) => a.emDias - b.emDias)
    .slice(0, 4)
    .map(({ dt, ...x }) => ({ ...x, data: dt.toISODate()!, diaSemana: dias[dt.weekday - 1] }));
}

/** Feriados nacionais nos próximos `dias` dias (0 = hoje), para a Comunidade avisar na véspera. */
export function feriadosNacionaisProximos(dias = 3): Feriado[] {
  const hoje = DateTime.now().setZone(ZONA).startOf('day');
  const nomesDias = ['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado', 'domingo'];
  const distrito = { idRegiao: 1, nome: '' } as unknown as DistritoIpma;
  return [...feriadosDoAno(hoje.year, distrito), ...feriadosDoAno(hoje.year + 1, distrito)]
    .filter((x) => x.ambito === 'nacional')
    .map((x) => ({ ...x, emDias: Math.round(x.dt.startOf('day').diff(hoje, 'days').days) }))
    .filter((x) => x.emDias >= 0 && x.emDias <= dias)
    .sort((a, b) => a.emDias - b.emDias)
    .map(({ dt, ...x }) => ({ ...x, data: dt.toISODate()!, diaSemana: nomesDias[dt.weekday - 1] }));
}

// ---------------------------------------------------------------------------------
// Perturbações e greves anunciadas pelos operadores
// ---------------------------------------------------------------------------------
type Regiao = 'lisboa' | 'porto' | 'outra';

function regiaoDoDistrito(nome: string): Regiao {
  if (nome === 'Lisboa' || nome === 'Setúbal') return 'lisboa';
  if (nome === 'Porto' || nome === 'Braga' || nome === 'Aveiro') return 'porto';
  return 'outra';
}

export interface OcorrenciaOficial {
  id: string;
  categoria: 'greve' | 'rede' | 'obras';
  tipo: string;
  titulo: string;
  resumo: string;
  operador: string;
  inicio: string;
  fim: string | null;
  estado: 'Ativo' | 'Futuro';
  url: string;
  gravidade: 'Grave' | 'Moderada' | 'Informativo';
  regiao: string;
  linhas: string[];
  local: boolean;
}

async function ocorrenciasOficiais(regiao: Regiao, distrito: string): Promise<OcorrenciaOficial[]> {
  const todas = await Promise.race([
    getCentralAlerts().catch(() => []),
    new Promise<any[]>((r) => setTimeout(() => r([]), 3500)),
  ]);
  const lista: OcorrenciaOficial[] = [];
  const agoraMs = Date.now();
  for (const a of todas as any[]) {
    if (a.status !== 'Ativo' && a.status !== 'Futuro') continue;
    // Informação que já passou não aparece (ex.: greve de ontem, obra que já acabou)
    const fimMs = a.end_datetime ? Date.parse(String(a.end_datetime)) : NaN;
    if (Number.isFinite(fimMs) && fimMs < agoraMs) continue;
    const inicioMs = a.start_datetime ? Date.parse(String(a.start_datetime)) : NaN;
    if (a.tipo === 'greve' && !Number.isFinite(fimMs) && Number.isFinite(inicioMs) && agoraMs - inicioMs > 30 * 3600_000) continue;
    if (avisoSemFimAntigo(a, fimMs, inicioMs, agoraMs)) continue;
    if (/ipma/i.test(String(a.operador || '')) || /ipma/i.test(String(a.source || ''))) continue; // o tempo tem secção própria
    // A região vem do operador (Carris Metropolitana -> Lisboa, STCP/UNIR -> Porto); os
    // municípios só contam para alertas sem região definida.
    const reg = semAcentos(String(a.região || ''));
    const municipios = semAcentos((a.municípios || []).join(' | '));
    const palavraDistrito = new RegExp(`\\b${semAcentos(distrito)}\\b`);
    const daRegiao =
      (regiao === 'lisboa' && /lisboa/.test(reg)) ||
      (regiao === 'porto' && /porto/.test(reg)) ||
      palavraDistrito.test(reg) ||
      ((reg === '' || reg === 'nacional') && palavraDistrito.test(municipios));
    const greve = a.tipo === 'greve';
    if (!daRegiao && !greve) continue;
    const categoria: OcorrenciaOficial['categoria'] = greve ? 'greve' : a.tipo === 'obras' ? 'obras' : 'rede';
    const resumo = semLixoNoInicio(String(a.descrição || '').replace(/\s+/g, ' ').trim());
    lista.push({
      id: String(a.id),
      categoria,
      tipo: String(a.tipo || ''),
      titulo: String(a.título || '').replace(/\s+/g, ' ').trim(),
      resumo: resumo.length > 240 ? `${resumo.slice(0, 237).trimEnd()}…` : resumo,
      operador: String(a.operador || ''),
      inicio: String(a.start_datetime || ''),
      fim: a.end_datetime ? String(a.end_datetime) : null,
      estado: a.status,
      url: String(a.source_url || ''),
      gravidade: a.severity || 'Informativo',
      regiao: String(a.região || ''),
      linhas: Array.isArray(a.linhas) ? a.linhas.slice(0, 6).map(String) : [],
      local: daRegiao,
    });
  }
  // O mesmo aviso chega por duas fontes (TML e Carris Metropolitana): fica um só
  const unicos = new Map<string, OcorrenciaOficial>();
  for (const o of lista) {
    o.linhas = Array.from(new Set(o.linhas.map((l) => l.replace(/_\d+$/, '')))).slice(0, 6);
    // (com o dia de início: o mesmo título com dois períodos, como a greve da MTS de 22–23/12 e da passagem de ano, são dois avisos)
    const chave = `${semAcentos(o.operador)}|${semAcentos(o.titulo).replace(/[^a-z0-9]/g, '')}|${String(o.inicio).slice(0, 10)}`;
    const atual = unicos.get(chave);
    if (!atual || (o.resumo.length > atual.resumo.length)) unicos.set(chave, atual ? { ...o, linhas: Array.from(new Set([...atual.linhas, ...o.linhas])).slice(0, 6) } : o);
  }
  lista.length = 0;
  lista.push(...unicos.values());
  const pesoGrav = { Grave: 2, Moderada: 1, Informativo: 0 } as const;
  lista.sort((x, y) =>
    Number(y.local) - Number(x.local) ||
    Number(y.categoria === 'greve') - Number(x.categoria === 'greve') ||
    Number(y.estado === 'Ativo') - Number(x.estado === 'Ativo') ||
    (pesoGrav[y.gravidade] ?? 0) - (pesoGrav[x.gravidade] ?? 0) ||
    // as que já estão a decorrer: a mais recente primeiro; as que vêm aí: a mais próxima primeiro
    (x.estado === 'Ativo' && y.estado === 'Ativo'
      ? String(y.inicio).localeCompare(String(x.inicio))
      : String(x.inicio).localeCompare(String(y.inicio))),
  );
  return lista.slice(0, 40);
}

// ---------------------------------------------------------------------------------
// Notícias (RSS públicos de órgãos de comunicação social portugueses)
// ---------------------------------------------------------------------------------
const FONTES_RSS = [
  { nome: 'RTP Notícias', url: 'https://www.rtp.pt/noticias/rss/pais' },
  { nome: 'RTP Notícias', url: 'https://www.rtp.pt/noticias/rss' },
  { nome: 'Público', url: 'https://feeds.feedburner.com/PublicoRSS' },
  { nome: 'Público', url: 'https://feeds.feedburner.com/PublicoLocal' },
  { nome: 'Público', url: 'https://feeds.feedburner.com/PublicoSociedade' },
  { nome: 'Observador', url: 'https://observador.pt/feed/' },
  { nome: 'Correio da Manhã', url: 'https://www.cmjornal.pt/rss' },
  { nome: 'Diário de Notícias', url: 'https://www.dn.pt/feed' },
  { nome: 'SAPO 24', url: 'https://24.sapo.pt/rss' },
];

export interface Noticia {
  id: string;
  titulo: string;
  resumo?: string;
  fonte: string;
  url: string;
  data: string;
  categoria: 'greve' | 'transportes' | 'transito' | 'tempo' | 'obras' | 'incendio';
  local: boolean;
}

function decodificarEntidades(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&(?!lt;|gt;|amp;)([A-Za-z]+);/g, (m) => semEntidades(m))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function limparTexto(s: string): string {
  let t = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  t = decodificarEntidades(t);
  t = t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'); // alguns feeds escapam o CDATA
  t = t.replace(/<[^>]+>/g, ' ');
  // «. A MTS recebeu…» (o texto do site começa por um ponto solto) e «2h Incêndio em…» (o jornal junta «há quanto tempo» ao título)
  return semLixoNoInicio(decodificarEntidades(t).replace(/\s+/g, ' ').trim());
}

/** Tira do início de um texto a pontuação solta e o «2h»/«35min» que alguns sites juntam ao título */
export function semLixoNoInicio(s: string): string {
  return s.replace(/^[\s.,;:·|]+(?=[\p{L}\p{N}«"“])/u, '').replace(/^\d{1,2}\s?(?:h|min)\s+(?=\p{Lu})/u, '');
}

function campo(item: string, nome: string): string {
  const m = item.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`, 'i'));
  return m ? m[1] : '';
}

// (os plenários de trabalhadores não são greves: ficam à parte, como «possíveis constrangimentos»)
const RE_GREVE = /\bgreve|\bparalisac|servicos minimos/;
const RE_TRANSPORTES = /\b(comboios?|ferrovi\w*|cp\b|metro\b|metropolitano|carris|stcp|autocarros?|transportes? publicos?|fertagus|transtejo|soflusa|travessia do tejo|navegante|andante|metrobus|brt\b|alta velocidade|aeroporto|ryanair|tap\b|easyjet|maquinistas|revisores|motoristas)/;
const RE_TRANSITO_FORTE = /\b(transito(?! em julgado)|estrada cortada|cortad[ao]s? ao transito|corte de estrada|condicionamento de transito|engarrafamento|filas de transito|ponte 25 de abril|ponte vasco da gama|ponte da arrabida|ponte do freixo|ponte do infante|vci\b|segunda circular|eixo norte-sul|crel|cril|autoestrada|auto-estrada)\b/;
const RE_ACIDENTE = /\b(acidente|despiste|colisao|capotou|atropel\w*)/;
const RE_VIA = /\b(estrada|viacao|rodoviari\w*|a\d{1,2}\b|ic\d{1,2}\b|ip\d{1,2}\b|en\s?\d{1,3}\b|ponte|autoestrada|auto-estrada|camiao|carro|automovel|mota|motociclo|veiculo|comboio|autocarro|eletrico)/;
const RE_TEMPO = /\b(mau tempo|temporal|tempestade|chuva (?:forte|intensa)|inundac\w*|aviso (?:amarelo|laranja|vermelho)|ipma|ventos? fortes?|rajadas|nevoeiro|onda de calor|calor extremo|queda de neve|neve\b|granizo|agitacao maritima|furacao)/;
const RE_OBRAS = /\b(obras|empreitada|requalificac\w*|infraestruturas de portugal|nova linha|linha rubi|linha rosa|linha circular|linha violeta|prolongamento|tunel|viaduto|nova ponte|estacao de (?:metro|comboios?))/;
const RE_INCENDIO = /\b(incendios?|fogos? florest\w*|fogo posto|bombeiros|area ardida|reacendimento|meios aereos|operacionais no combate)\b/;
const RE_EXCLUIR = /\b(futebol|benfica|sporting|fc porto|liga dos campeoes|golo|treinador|ciclismo|formula 1|motogp|selecao nacional|basquetebol|andebol|tenis)\b/;

function classificarNoticia(titulo: string, resumo: string): Noticia['categoria'] | null {
  const t = semAcentos(`${titulo} ${resumo}`);
  const tt = semAcentos(titulo);
  if (RE_EXCLUIR.test(tt)) return null;
  // "UNIR" (rede de autocarros do Porto) só conta em maiúsculas — "unir" é um verbo
  const transportes = RE_TRANSPORTES.test(t) || /\bUNIR\b/.test(`${titulo} ${resumo}`);
  if (RE_GREVE.test(tt) && transportes && !(ePlenarioOuConstrangimento(tt) && !/\bgreve/.test(tt))) return 'greve';
  if (RE_INCENDIO.test(tt)) return 'incendio';
  if (RE_TEMPO.test(tt)) return 'tempo';
  if (RE_TRANSITO_FORTE.test(tt) || (RE_ACIDENTE.test(tt) && RE_VIA.test(t))) return 'transito';
  if (RE_OBRAS.test(tt) && (transportes || RE_VIA.test(t))) return 'obras';
  if (RE_TRANSPORTES.test(tt) || /\bUNIR\b/.test(titulo)) return 'transportes';
  return null;
}

async function lerFeed(fonte: { nome: string; url: string }): Promise<Array<Omit<Noticia, 'local'> & { texto: string }>> {
  return emCache(`rss:${fonte.url}`, 5 * 60_000, async () => {
    const xml = await buscarTexto(fonte.url);
    const itens = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
    const lista: Array<Omit<Noticia, 'local'> & { texto: string }> = [];
    for (const it of itens.slice(0, 60)) {
      const titulo = limparTexto(campo(it, 'title'));
      let url = limparTexto(campo(it, 'link'));
      if (!url) url = limparTexto(campo(it, 'guid'));
      if (!titulo || !/^https?:\/\//.test(url)) continue;
      const resumoBruto = limparTexto(campo(it, 'description'));
      const resumo = resumoBruto.length > 200 ? `${resumoBruto.slice(0, 197).trimEnd()}…` : resumoBruto;
      const dataBruta = limparTexto(campo(it, 'pubDate')) || limparTexto(campo(it, 'dc:date'));
      const dt = DateTime.fromRFC2822(dataBruta).isValid ? DateTime.fromRFC2822(dataBruta) : DateTime.fromISO(dataBruta);
      const categoria = classificarNoticia(titulo, resumoBruto);
      if (!categoria) continue;
      lista.push({
        id: `${fonte.nome}:${url}`,
        titulo,
        resumo: resumo && semAcentos(resumo) !== semAcentos(titulo) ? resumo : undefined,
        fonte: fonte.nome,
        url,
        data: dt.isValid ? dt.toUTC().toISO()! : new Date().toISOString(),
        categoria,
        texto: semAcentos(`${titulo} ${resumoBruto}`),
      });
    }
    // Arquivo permanente das notícias (relatórios e histórico de greves e perturbações)
    try { arquivarNoticias(lista); } catch (e: any) { console.warn('[Histórico] notícias:', e?.message || e); }
    return lista;
  }, []);
}

const TERMOS_REGIAO: Record<Regiao, RegExp> = {
  lisboa: /\b(lisboa|setubal|almada|seixal|barreiro|sintra|cascais|oeiras|amadora|loures|odivelas|ponte 25 de abril|vasco da gama|cril|crel|ic19|ic17|segunda circular|fertagus|transtejo|soflusa|carris|metro de lisboa)\b/,
  porto: /\b(porto|gaia|matosinhos|maia|gondomar|valongo|vila do conde|povoa de varzim|espinho|stcp|metro do porto|vci|arrabida|freixo|andante|braga|aveiro)\b/,
  outra: /$^/,
};

async function noticias(regiao: Regiao, distrito: string): Promise<Noticia[]> {
  const listas = await Promise.all(FONTES_RSS.map((f) => lerFeed(f)));
  const limite = DateTime.now().minus({ days: 4 });
  // Cada tipo de notícia deixa de interessar a seu tempo: uma greve ou um aviso de tempo de
  // ontem já não serve a quem vai sair agora; uma obra continua a interessar uns dias.
  const validadeHoras: Record<Noticia['categoria'], number> = { greve: 30, tempo: 20, transito: 16, transportes: 48, obras: 96, incendio: 24 };
  const vistos = new Set<string>();
  const termoDistrito = new RegExp(`\\b${semAcentos(distrito).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  const todas: Noticia[] = [];
  for (const n of listas.flat().sort((a, b) => b.data.localeCompare(a.data))) {
    if (DateTime.fromISO(n.data) < limite) continue;
    if (Date.now() - Date.parse(n.data) > validadeHoras[n.categoria] * 3600_000) continue;
    const chave = semAcentos(n.titulo).replace(/[^a-z0-9 ]/g, '').split(' ').filter((p) => p.length > 3).slice(0, 7).join(' ');
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const { texto, ...resto } = n;
    todas.push({ ...resto, local: TERMOS_REGIAO[regiao].test(texto) || termoDistrito.test(texto) });
  }
  const peso: Record<Noticia['categoria'], number> = { greve: 5, incendio: 4, tempo: 3, transito: 2, obras: 1, transportes: 1 };
  // As mais relevantes primeiro (da região e de greves/tempo), mas sem esconder as recentes
  todas.sort((a, b) => {
    const pa = (a.local ? 3 : 0) + peso[a.categoria] - (Date.now() - Date.parse(a.data)) / (12 * 3600_000);
    const pb = (b.local ? 3 : 0) + peso[b.categoria] - (Date.now() - Date.parse(b.data)) / (12 * 3600_000);
    return pb - pa;
  });
  return todas.slice(0, 24);
}

// ---------------------------------------------------------------------------------
// Resposta
// ---------------------------------------------------------------------------------
export interface IncendioPerto extends IncidenteProtecaoCivil {
  distanciaKm: number;
  /** No distrito escolhido ou a menos de 40 km */
  perto: boolean;
}

export interface RespostaAlertas {
  /** Incêndios ativos (Fogos.pt / ANEPC) e outras ocorrências da Proteção Civil por perto */
  incendios: { atualizado: string | null; total: number; perto: number; lista: IncendioPerto[] };
  protecaoCivil: IncendioPerto[];
  atualizado: string;
  local: { distrito: string; area: string; regiao: Regiao; lat: number; lon: number; porGps: boolean };
  distritos: Array<{ area: string; nome: string }>;
  tempo: { agora: TempoAgora | null; dias: DiaPrevisao[] };
  avisosMeteo: AvisoMeteo[];
  feriados: Feriado[];
  ocorrencias: OcorrenciaOficial[];
  noticias: Noticia[];
}

export async function obterAlertas(opcoes: { lat?: number; lon?: number; area?: string }): Promise<RespostaAlertas> {
  const distritos = await comLimite(obterDistritos(), 3000, DISTRITOS_RECURSO);
  let distrito: DistritoIpma | undefined;
  const temGps = Number.isFinite(opcoes.lat) && Number.isFinite(opcoes.lon);
  const porArea = porAreaPreferida(distritos);
  if (temGps) {
    distrito = [...distritos].sort(
      (a, b) => distanciaKm(opcoes.lat!, opcoes.lon!, a.lat, a.lon) - distanciaKm(opcoes.lat!, opcoes.lon!, b.lat, b.lon),
    )[0];
  } else if (opcoes.area) {
    distrito = porArea.get(zonaSoDeAvisos(opcoes.area) ? 'MCS' : opcoes.area);
  }
  if (!distrito) distrito = distritos.find((d) => d.area === 'LSB') || distritos[0];
  const lat = temGps ? opcoes.lat! : distrito.lat;
  const lon = temGps ? opcoes.lon! : distrito.lon;
  const regiao = regiaoDoDistrito(distrito.nome);

  const [agora, dias, avisos, ocorrencias, listaNoticias] = await Promise.all([
    comLimite(tempoAgora(lat, lon), 8000, null),
    comLimite(previsaoIpma(distrito.globalIdLocal), 8000, [] as DiaPrevisao[]),
    comLimite(avisosIpma(distrito.area, distritos), 8000, [] as AvisoMeteo[]),
    comLimite(ocorrenciasOficiais(regiao, distrito.nome), 8000, [] as OcorrenciaOficial[]),
    comLimite(noticias(regiao, distrito.nome), 8000, [] as Noticia[]),
  ]);

  // Incêndios e ocorrências da Proteção Civil (já em memória; não atrasa a resposta)
  const pc = obterIncidentes();
  const nomeDistrito = semAcentos(distrito.nome);
  const comDistancia = pc.incidentes.map((i) => {
    const km = Math.round(distanciaKm(lat, lon, i.lat, i.lon) * 10) / 10;
    const perto = km <= 40 || (Boolean(i.distrito) && semAcentos(i.distrito) === nomeDistrito);
    return { ...i, distanciaKm: km, perto };
  });
  const fogos = comDistancia
    .filter((i) => i.tipo === 'incendio')
    .sort((a, b) =>
      Number(b.perto) - Number(a.perto) ||
      Number(b.importante) - Number(a.importante) ||
      Number(a.aAcalmar) - Number(b.aAcalmar) ||
      b.meios.humanos - a.meios.humanos ||
      a.distanciaKm - b.distanciaKm,
    );
  const protecaoCivil = comDistancia
    .filter((i) => i.tipo !== 'incendio' && i.distanciaKm <= 30)
    .sort((a, b) => a.distanciaKm - b.distanciaKm)
    .slice(0, 10);

  return {
    incendios: { atualizado: pc.atualizado, total: fogos.length, perto: fogos.filter((f) => f.perto).length, lista: fogos.slice(0, 40) },
    protecaoCivil,
    atualizado: new Date().toISOString(),
    local: { distrito: distrito.nome, area: distrito.area, regiao, lat, lon, porGps: temGps },
    // Uma opção por zona de aviso: Ponta Delgada (e não Vila do Porto) para o grupo oriental, etc.
    distritos: Array.from(porArea.values())
      .filter((d) => !zonaSoDeAvisos(d.area))
      .map((d) => ({ area: d.area, nome: d.nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt')),
    tempo: { agora, dias },
    avisosMeteo: avisos,
    feriados: proximosFeriados(distrito),
    // títulos (e o resumo das greves) nas outras línguas da app, quando já há tradução; os que faltam ficam na fila
    ocorrencias: ocorrencias.map((o) => ({ ...o, ...comTraducoes(o.titulo, o.categoria === 'greve' ? o.resumo : undefined) })),
    noticias: listaNoticias.map((n) => ({ ...n, ...comTraducoes(n.titulo) })),
  };
}

function comTraducoes(titulo: string, resumo?: string): { titulos?: Record<string, string>; resumos?: Record<string, string> } {
  void pedirTraducoes([titulo, resumo]).catch(() => {});
  const t = titulosTraduzidos(titulo);
  const r = resumo ? titulosTraduzidos(resumo) : undefined;
  return { ...(t ? { titulos: t as Record<string, string> } : {}), ...(r ? { resumos: r as Record<string, string> } : {}) };
}

// Aquece as caches gerais (avisos, notícias) logo no arranque do servidor
export function aquecerAlertas(): void {
  const aquecer = () => {
    obterAlertas({ area: 'LSB' }).catch(() => {});
    obterAlertas({ area: 'PTO' }).catch(() => {});
  };
  setTimeout(aquecer, 15_000);
  // Mantém avisos, notícias e perturbações sempre frescos (quem abre a página recebe logo
  // a informação mais recente, sem esperar pelas fontes)
  setInterval(aquecer, 3 * 60_000);
}

// ---------------------------------------------------------------------------------
// Mapa: o que está a acontecer agora, com posição, para o separador Mapa
// (incêndios e ocorrências da Proteção Civil no sítio exato; avisos do IPMA na capital
// de distrito; perturbações e greves dos operadores na cidade do operador).
// Só entra o que está ativo neste momento (ou começa nas próximas 12 h).
// ---------------------------------------------------------------------------------
export type TipoPontoMapa = 'incendio' | 'acidente' | 'inundacao' | 'protecao_civil' | 'aviso_tempo' | 'sismo' | 'greve' | 'perturbacao' | 'obras';

export interface PontoMapa {
  id: string;
  tipo: TipoPontoMapa;
  lat: number;
  lon: number;
  titulo: string;
  subtitulo: string;
  /** cor principal do símbolo */
  cor: string;
  gravidade: 'Grave' | 'Moderada' | 'Informativo';
  fonte: string;
  url?: string;
  inicio?: string | null;
  fim?: string | null;
  distrito?: string;
}

const CENTRO_OPERADOR: Array<{ re: RegExp; lat: number; lon: number }> = [
  { re: /metro de lisboa|metropolitano de lisboa/, lat: 38.7253, lon: -9.15 },
  { re: /carris metropolitana|tml|transportes metropolitanos de lisboa/, lat: 38.70, lon: -9.10 },
  { re: /\bcarris\b/, lat: 38.7139, lon: -9.1394 },
  { re: /fertagus/, lat: 38.62, lon: -9.10 },
  { re: /transtejo|soflusa|ttsl/, lat: 38.7066, lon: -9.1336 },
  { re: /metro do porto/, lat: 41.1496, lon: -8.6109 },
  { re: /stcp/, lat: 41.1579, lon: -8.6291 },
  { re: /\bunir\b/, lat: 41.18, lon: -8.60 },
  { re: /mts|metro transportes do sul/, lat: 38.66, lon: -9.16 },
  { re: /\bcp\b|comboios de portugal/, lat: 38.7139, lon: -9.1225 },
  { re: /\btub\b|transportes urbanos de braga/, lat: 41.5503, lon: -8.4200 },
];

function jitter(id: string, raio = 0.035): [number, number] {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const ang = (h % 360) * (Math.PI / 180);
  const r = raio * (0.35 + ((h >>> 9) % 100) / 150);
  return [Math.sin(ang) * r, Math.cos(ang) * r * 1.3];
}

/** Aviso de operador sem data de fim que já é antigo: provavelmente já não se aplica.
 *  Obras duram mais (até 60 dias); o resto (perturbações, desvios) só até 3 dias. */
function avisoSemFimAntigo(a: any, fimMs: number, inicioMs: number, agora: number): boolean {
  if (Number.isFinite(fimMs) || !Number.isFinite(inicioMs)) return false;
  const limiteDias = a.tipo === 'obras' ? 60 : 3;
  return agora - inicioMs > limiteDias * 24 * 3600_000;
}

/** Centros dos concelhos da Área Metropolitana de Lisboa (os avisos da Carris Metropolitana indicam o concelho no título) */
const CONCELHOS_AML: Record<string, [number, number]> = {
  lisboa: [38.7223, -9.1393], amadora: [38.7538, -9.2308], odivelas: [38.7928, -9.1833], loures: [38.8309, -9.1685],
  oeiras: [38.697, -9.3103], cascais: [38.6979, -9.4215], sintra: [38.8029, -9.3817], mafra: [38.9371, -9.3263],
  'vila franca de xira': [38.9563, -9.0147], almada: [38.679, -9.1569], seixal: [38.6405, -9.101], barreiro: [38.6631, -9.0724],
  moita: [38.65, -8.9899], montijo: [38.7064, -8.9737], alcochete: [38.7556, -8.9604], palmela: [38.5685, -8.9019],
  sesimbra: [38.444, -9.1015], setubal: [38.5244, -8.8882],
};

/** Avisos que só informam (reforços, novos horários): vivem na página Alertas, não são ocorrências no mapa */
const TIPOS_SO_INFORMATIVOS = new Set(['reforço de serviço', 'novo horário', 'alteração de horário']);

/** Onde pôr um aviso da Carris Metropolitana: nas paragens afetadas, ou no centro do concelho do título */
function posicaoDoAviso(a: any): { lat: number; lon: number } | null {
  const paragens: string[] = Array.isArray(a.paragens) ? a.paragens.map(String).filter(Boolean).slice(0, 10) : [];
  if (paragens.length) {
    try {
      const ids = paragens.map((p) => (p.startsWith('cm:') ? p : `cm:${p}`));
      const rows = getDatabase()
        .prepare(`SELECT stop_lat AS lat, stop_lon AS lon FROM stops WHERE stop_id IN (${ids.map(() => '?').join(',')})`)
        .all(...ids) as Array<{ lat: number; lon: number }>;
      const bons = rows.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
      if (bons.length) {
        const lat = bons.reduce((t, r) => t + r.lat, 0) / bons.length;
        const lon = bons.reduce((t, r) => t + r.lon, 0) / bons.length;
        // Paragens muito afastadas (linhas inteiras): fica a primeira
        const longe = bons.some((r) => distanciaKm(lat, lon, r.lat, r.lon) > 4);
        return longe ? { lat: bons[0].lat, lon: bons[0].lon } : { lat, lon };
      }
    } catch { /* base indisponível: usa o concelho */ }
  }
  const doTitulo = /^\s*([^|]{3,40}?)\s*\|/.exec(String(a.título || ''))?.[1];
  const candidatos = [doTitulo, ...(Array.isArray(a.municípios) ? a.municípios : [])].filter(Boolean).map((x) => semAcentos(String(x)).trim());
  for (const c of candidatos) {
    const centro = CONCELHOS_AML[c];
    if (centro) {
      const [dLat, dLon] = jitter(`aviso:${a.id}`, 0.012);
      return { lat: centro[0] + dLat, lon: centro[1] + dLon };
    }
  }
  return null;
}

export async function obterCamadasMapa(): Promise<{ atualizado: string; incendiosAtualizado: string | null; pontos: PontoMapa[] }> {
  const pontos: PontoMapa[] = [];
  const agora = Date.now();

  // 1. Proteção Civil (Fogos.pt): incêndios, acidentes, inundações — posição exata
  const pc = obterIncidentes();
  for (const i of pc.incidentes) {
    const tipo: TipoPontoMapa = i.tipo === 'incendio' ? 'incendio' : i.tipo === 'acidente' ? 'acidente' : i.tipo === 'inundacao' ? 'inundacao' : 'protecao_civil';
    pontos.push({
      id: `pc:${i.id}`,
      tipo,
      lat: i.lat,
      lon: i.lon,
      titulo: `${i.natureza.split(/ - |\//)[0].trim() || 'Ocorrência'} · ${i.local || i.concelho}`,
      subtitulo: [i.estado, [i.concelho, i.distrito].filter(Boolean).join(', '), i.meios.humanos ? `${i.meios.humanos} operacionais, ${i.meios.terrestres} veículos${i.meios.aereos ? `, ${i.meios.aereos} aéreos` : ''}` : ''].filter(Boolean).join(' · '),
      cor: tipo === 'incendio' ? (i.aAcalmar ? '#F59E0B' : '#D92D20') : tipo === 'inundacao' ? '#2563EB' : '#FF6B1A',
      gravidade: i.importante || i.meios.humanos >= 50 ? 'Grave' : 'Moderada',
      fonte: 'Fogos.pt (ANEPC)',
      url: 'https://fogos.pt',
      inicio: i.inicio,
      distrito: i.distrito,
    });
  }

  // 2. Avisos meteorológicos do IPMA ativos (ou nas próximas 12 h), na capital de distrito
  const distritos = await obterDistritos().catch(() => DISTRITOS_RECURSO);
  // Inclui as zonas da Madeira que não estão na lista do IPMA (costa norte, serras)
  const porArea = porAreaPreferida(distritos);
  const brutos = await emCache('ipma:avisos', 5 * 60_000, async () => {
    const j = await buscarJson('https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json');
    if (!Array.isArray(j)) throw new Error('formato inesperado');
    return j as any[];
  }, [] as any[]);
  const nomesNivel: Record<string, string> = { yellow: 'amarelo', orange: 'laranja', red: 'vermelho' };
  const coresNivel: Record<string, string> = { yellow: '#EAB308', orange: '#FF6B1A', red: '#D92D20' };
  const avisosPorDistrito = new Map<string, any[]>();
  for (const w of brutos) {
    const nivel = String(w.awarenessLevelID || '');
    if (!nomesNivel[nivel]) continue;
    const fim = Date.parse(String(w.endTime || ''));
    const inicio = Date.parse(String(w.startTime || ''));
    if (!Number.isFinite(fim) || fim < agora) continue;
    if (Number.isFinite(inicio) && inicio - agora > 12 * 3600_000) continue;
    const area = String(w.idAreaAviso || '');
    if (!porArea.has(area)) continue;
    avisosPorDistrito.set(area, [...(avisosPorDistrito.get(area) || []), w]);
  }
  const pesoNivel: Record<string, number> = { red: 3, orange: 2, yellow: 1 };
  for (const [area, lista] of avisosPorDistrito) {
    const d = porArea.get(area)!;
    lista.sort((a, b) => pesoNivel[b.awarenessLevelID] - pesoNivel[a.awarenessLevelID]);
    const pior = lista[0];
    const tipos = Array.from(new Set(lista.map((w) => String(w.awarenessTypeName || 'Aviso'))));
    const [dLat, dLon] = jitter(`aviso:${area}`, 0.06);
    pontos.push({
      id: `ipma:${area}`,
      tipo: 'aviso_tempo',
      lat: d.lat + dLat,
      lon: d.lon + dLon,
      titulo: `Aviso ${nomesNivel[pior.awarenessLevelID]} · ${NOME_ZONA_AVISO[area] || d.nome}`,
      subtitulo: `${tipos.join(', ')} · até ${DateTime.fromISO(String(pior.endTime), { zone: ZONA }).toFormat("dd/LL 'às' HH:mm")}`,
      cor: coresNivel[pior.awarenessLevelID],
      gravidade: pior.awarenessLevelID === 'red' ? 'Grave' : pior.awarenessLevelID === 'orange' ? 'Moderada' : 'Informativo',
      fonte: 'IPMA',
      url: 'https://www.ipma.pt/pt/otempo/prev-sam/',
      inicio: String(pior.startTime || ''),
      fim: String(pior.endTime || ''),
      distrito: d.nome,
    });
  }

  // 3. Perturbações, greves e obras anunciadas pelos operadores (ativas agora).
  //    Carris Metropolitana: cada aviso no seu sítio (paragens afetadas ou concelho). Os outros
  //    operadores (e avisos sem posição) ficam num símbolo por operador.
  const oficiais = await Promise.race([
    getCentralAlerts().catch(() => []),
    new Promise<any[]>((r) => setTimeout(() => r([]), 3500)),
  ]);
  const porOperador = new Map<string, { centro: { lat: number; lon: number }; nome: string; itens: any[] }>();
  const individuais = new Map<string, { a: any; pos: { lat: number; lon: number }; linhas: Set<string> }>();
  for (const a of oficiais as any[]) {
    if (a.status !== 'Ativo') continue;
    if (/ipma/i.test(String(a.operador || '')) || /ipma/i.test(String(a.source || ''))) continue;
    if (TIPOS_SO_INFORMATIVOS.has(String(a.tipo))) continue;
    const fimMs = a.end_datetime ? Date.parse(String(a.end_datetime)) : NaN;
    if (Number.isFinite(fimMs) && fimMs < agora) continue;
    const inicioMs = a.start_datetime ? Date.parse(String(a.start_datetime)) : NaN;
    if (Number.isFinite(inicioMs) && inicioMs > agora) continue;
    if (a.tipo === 'greve' && !Number.isFinite(fimMs) && Number.isFinite(inicioMs) && agora - inicioMs > 30 * 3600_000) continue;
    if (avisoSemFimAntigo(a, fimMs, inicioMs, agora)) continue;
    const op = semAcentos(String(a.operador || ''));
    const linhasAviso = (Array.isArray(a.linhas) ? a.linhas : []).map((l: unknown) => String(l).replace(/_\d+$/, ''));
    if (/carris metropolitana|\btml\b/.test(op)) {
      // O mesmo aviso chega por duas fontes (TML e Carris Metropolitana): fica um só
      const chaveAviso = semAcentos(String(a.título || '')).replace(/[^a-z0-9]/g, '');
      const ja = individuais.get(chaveAviso);
      if (ja) { linhasAviso.forEach((l: string) => ja.linhas.add(l)); continue; }
      const pos = posicaoDoAviso(a);
      if (pos) { individuais.set(chaveAviso, { a, pos, linhas: new Set(linhasAviso) }); continue; }
    }
    const centro = CENTRO_OPERADOR.find((c) => c.re.test(op));
    if (!centro) continue;
    const chave = String(centro.re);
    const g = porOperador.get(chave) || { centro, nome: String(a.operador || 'Operador'), itens: [] as any[] };
    g.itens.push(a);
    porOperador.set(chave, g);
  }
  for (const { a, pos, linhas } of individuais.values()) {
    const titulo = String(a.título || '').replace(/\s+/g, ' ').trim();
    const listaLinhas = Array.from(linhas).slice(0, 6);
    pontos.push({
      id: `av:${a.id}`,
      tipo: a.tipo === 'greve' ? 'greve' : a.tipo === 'obras' ? 'obras' : 'perturbacao',
      lat: pos.lat,
      lon: pos.lon,
      titulo: titulo.length > 140 ? `${titulo.slice(0, 137).trimEnd()}…` : titulo || 'Aviso da Carris Metropolitana',
      subtitulo: ['Carris Metropolitana', listaLinhas.length ? `${listaLinhas.length > 1 ? 'linhas' : 'linha'} ${listaLinhas.join(', ')}` : ''].filter(Boolean).join(' · '),
      cor: a.tipo === 'greve' ? '#D92D20' : '#111111',
      gravidade: a.severity === 'Grave' ? 'Grave' : a.severity === 'Moderada' ? 'Moderada' : 'Informativo',
      fonte: 'Carris Metropolitana',
      url: String(a.source_url || '') || undefined,
      inicio: a.start_datetime || null,
      fim: a.end_datetime || null,
    });
  }
  const pesoSev: Record<string, number> = { Grave: 2, Moderada: 1 };
  for (const [chave, g] of porOperador) {
    // Primeiro greves, depois os mais graves
    g.itens.sort((x, y) => Number(y.tipo === 'greve') - Number(x.tipo === 'greve') || (pesoSev[y.severity] || 0) - (pesoSev[x.severity] || 0));
    const principal = g.itens[0];
    const temGreve = g.itens.some((x) => x.tipo === 'greve');
    const grave = g.itens.some((x) => x.severity === 'Grave') || temGreve;
    const n = g.itens.length;
    const titulos = g.itens.slice(0, 3).map((x) => String(x.título || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const [dLat, dLon] = jitter(chave, 0.01);
    pontos.push({
      id: `op:${chave}`,
      tipo: temGreve ? 'greve' : g.itens.every((x) => x.tipo === 'obras') ? 'obras' : 'perturbacao',
      lat: g.centro.lat + dLat,
      lon: g.centro.lon + dLon,
      titulo: n === 1 ? titulos[0] || `${g.nome}: aviso` : `${g.nome}: ${n} avisos ativos`,
      subtitulo: n === 1 ? g.nome : titulos.join(' · ') + (n > 3 ? ` · e mais ${n - 3}` : ''),
      cor: temGreve ? '#D92D20' : '#111111',
      gravidade: grave ? 'Grave' : principal.severity === 'Moderada' ? 'Moderada' : 'Informativo',
      fonte: g.nome,
      url: n === 1 ? String(principal.source_url || '') || undefined : undefined,
      inicio: principal.start_datetime || null,
      fim: principal.end_datetime || null,
    });
  }

  // 4. Sismos recentes (IPMA): sentidos pela população (últimas 48 h) ou de magnitude 3,5 ou mais (últimas 24 h)
  try {
    const sismos = await emCache('ipma:sismos', 10 * 60_000, async () => {
      const respostas = await Promise.allSettled([
        buscarJson('https://api.ipma.pt/open-data/observation/seismic/7.json'),
        buscarJson('https://api.ipma.pt/open-data/observation/seismic/3.json'),
      ]);
      const todos: any[] = [];
      for (const r of respostas) if (r.status === 'fulfilled' && Array.isArray(r.value?.data)) todos.push(...r.value.data);
      if (!todos.length) throw new Error('sem dados');
      return todos;
    }, [] as any[]);
    for (const q of sismos) {
      const quando = Date.parse(`${String(q.time || '')}Z`);
      const mag = Number(q.magnitud);
      const lat = Number(q.lat);
      const lon = Number(q.lon);
      if (!Number.isFinite(quando) || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(mag) || mag < -50) continue;
      const idadeH = (agora - quando) / 3600_000;
      const sentido = q.sensed === true;
      if (idadeH < 0 || !((sentido && idadeH <= 48) || (mag >= 3.5 && idadeH <= 24))) continue;
      const regiao = String(q.local || q.obsRegion || '').replace(/\s+/g, ' ').trim();
      pontos.push({
        id: `sismo:${q.sismoId || `${q.time}:${q.lat}:${q.lon}`}`,
        tipo: 'sismo',
        lat,
        lon,
        titulo: `Sismo de magnitude ${mag.toFixed(1).replace('.', ',')}${regiao ? ` · ${regiao}` : ''}`,
        subtitulo: [sentido ? `Sentido pela população${q.degree ? ` (intensidade ${q.degree})` : ''}` : '', Number.isFinite(Number(q.depth)) ? `profundidade ${Math.round(Number(q.depth))} km` : ''].filter(Boolean).join(' · '),
        cor: '#7C3AED',
        gravidade: mag >= 4.5 ? 'Grave' : mag >= 3.5 || sentido ? 'Moderada' : 'Informativo',
        fonte: 'IPMA',
        url: String(q.shakemapref || '') || 'https://www.ipma.pt/pt/geofisica/sismologia/',
        inicio: new Date(quando).toISOString(),
      });
    }
  } catch { /* sem sismos: o resto do mapa segue */ }

  return { atualizado: new Date().toISOString(), incendiosAtualizado: pc.atualizado, pontos };
}

// ---------------------------------------------------------------------------------
// Avisos para notificações (push): só o que é mesmo importante para quem anda na rua.
//   - greves nos transportes (operadores e notícias), uma por operador
//   - avisos laranja e vermelhos do IPMA, um por distrito e nível
//   - perturbações graves anunciadas pelos operadores
//   - incêndios importantes (Fogos.pt / ANEPC)
// Quem envia (avisosPush.ts) trata de não repetir e de escolher a quem envia.
// ---------------------------------------------------------------------------------
export interface CandidatoPush {
  id: string;
  /** Avisos do mesmo grupo não se repetem durante `pausaHoras` (ex.: a mesma greve em 5 jornais) */
  grupo?: string;
  pausaHoras?: number;
  titulo: string;
  corpo: string;
  /** Distritos a que diz respeito (nomes do IPMA); vazio = todo o país */
  distritos: string[];
  /** Pode tocar de noite (aviso vermelho, incêndio importante) */
  urgente: boolean;
  url: string;
  /** Tipo de aviso (greve, incendio, tempo…), para escolher a imagem no canal do WhatsApp */
  categoria?: string;
  /** Imagem própria do aviso (zona, transporte, tipo, datas) para as publicações automáticas da Comunidade */
  cartaz?: DadosCartaz;
  /** Greves: primeiro dia (aaaa-mm-dd, Lisboa), para a mesma greve não sair outra vez quando muda de fonte */
  dia?: string;
  /** Avisos por linha: só vão a quem guardou uma destas linhas (chaves de chaveLinha), seja qual for o distrito */
  linhas?: string[];
  /** Nome do operador, para o título personalizado com a linha de cada pessoa */
  opNome?: string;
}

const OPERADORES_PUSH: Array<{ chave: string; nome: string; re: RegExp; distritos: string[] }> = [
  { chave: 'metro-lisboa', nome: 'Metro de Lisboa', re: /metro de lisboa|metropolitano de lisboa|metropolitano\b/, distritos: ['Lisboa'] },
  { chave: 'carris-metropolitana', nome: 'Carris Metropolitana', re: /carris metropolitana|transportes metropolitanos de lisboa|\btml\b/, distritos: ['Lisboa', 'Setúbal'] },
  { chave: 'carris', nome: 'Carris', re: /\bcarris\b/, distritos: ['Lisboa'] },
  { chave: 'fertagus', nome: 'Fertagus', re: /fertagus/, distritos: ['Lisboa', 'Setúbal'] },
  { chave: 'transtejo', nome: 'Transtejo/Soflusa', re: /transtejo|soflusa|ttsl|travessia do tejo/, distritos: ['Lisboa', 'Setúbal'] },
  { chave: 'mts', nome: 'Metro Sul do Tejo', re: /metro sul do tejo|\bmts\b|metro transportes do sul|\bmetro sul\b|metro (?:da|na) margem sul/, distritos: ['Setúbal'] },
  { chave: 'metro-porto', nome: 'Metro do Porto', re: /metro do porto|\bviaporto\b/, distritos: ['Porto'] },
  { chave: 'stcp', nome: 'STCP', re: /\bstcp\b/, distritos: ['Porto'] },
  { chave: 'unir', nome: 'UNIR', re: /\bunir\b/, distritos: ['Porto', 'Aveiro'] },
  { chave: 'tub', nome: 'TUB', re: /\btub\b|transportes urbanos de braga/, distritos: ['Braga'] },
  { chave: 'cp', nome: 'CP — Comboios de Portugal', re: /\bcp\b|comboios de portugal|comboios|ferrovi|maquinistas|revisores|infraestruturas de portugal/, distritos: [] },
  { chave: 'aviacao', nome: 'Aeroportos e companhias aéreas', re: /\btap\b|ryanair|easyjet|aeroporto|aeroportos|pilotos|tripulantes|controladores aereos|handling|menzies|groundforce/, distritos: [] },
];

function operadorPush(texto: string) {
  const t = semAcentos(texto);
  return OPERADORES_PUSH.find((o) => o.re.test(t));
}

/**
 * De quem é o aviso. Numa greve manda o operador que o título diz: a Carris Metropolitana também avisa das greves do Metro Sul
 * do Tejo, e a 22/12/2026 essa saiu na Comunidade como «Greve · Carris Metropolitana». Nas greves tiradas de notícias manda o operador
 * do aviso: o título fala de vários («Comboios e metros parados…») e a do Metro do Porto saiu como «Greve · CP» (30/12/2026).
 */
export function operadorDoAviso(a: { id?: string; operador?: string; título?: string }, greve: boolean) {
  if (greve && /^noticia-greve-/.test(String(a.id || ''))) { const o = operadorPush(String(a.operador || '')); if (o) return o; }
  return (greve ? operadorPush(String(a.título || '')) : undefined) || operadorPush(`${a.operador || ''} ${a.título || ''}`);
}

/** Operadores escritos como na lista de linhas da app (feed: "cm", "metro_lisboa"…), quando a linha não traz o nome */
const OPERADOR_DO_FEED: Record<string, string> = {
  'cm': 'carris-metropolitana', 'carris metropolitana': 'carris-metropolitana', 'metro lisboa': 'metro-lisboa', 'ml': 'metro-lisboa',
  'metro porto': 'metro-porto', 'transtejo soflusa': 'transtejo', 'mts': 'mts', 'cp': 'cp', 'stcp': 'stcp', 'carris': 'carris', 'fertagus': 'fertagus',
};
const CORES_METRO_LISBOA: Record<string, string> = { azul: 'azul', amarela: 'amarela', verde: 'verde', vermelha: 'vermelha', az: 'azul', am: 'amarela', vd: 'verde', vm: 'vermelha' };

/**
 * Chave de uma linha para os avisos por linha: operador + código, iguais dos dois lados (a linha guardada na app
 * e a linha no aviso do operador). Sem acentos, sem «Linha» à frente e sem o sufixo de sentido das linhas da
 * Carris Metropolitana («1001_0» → «1001»). Ex.: «Metropolitano de Lisboa» + «Linha Azul» → «metro-lisboa|azul».
 * `nome` (opcional): nome da linha, para o Metro de Lisboa quando o código não diz a cor.
 */
export function chaveLinha(operador: string, linha: string, nome = ''): string {
  const opTexto = semAcentos(String(operador || '')).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const o = operadorPush(opTexto);
  const op = OPERADOR_DO_FEED[opTexto] || (o && o.chave !== 'aviacao' ? o.chave : opTexto.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''));
  let ln = semAcentos(String(linha || '')).replace(/^\[.*?\]/, '').replace(/^linha\s+/, '').replace(/_\d+$/, '').replace(/\s+/g, ' ').trim();
  if (op === 'metro-lisboa') {
    // Metro de Lisboa: a linha é a cor («Linha Azul», «AZ», ou só no nome)
    const cor = (`${ln} ${semAcentos(String(nome || ''))}`.match(/\b(azul|amarela|verde|vermelha|az|am|vd|vm)\b/) || [])[1];
    if (cor) ln = CORES_METRO_LISBOA[cor];
  }
  return op && ln && ln.length <= 40 ? `${op}|${ln}` : '';
}

/**
 * Avisos por linha (para quem guardou a linha): perturbações, desvios, obras e greves de linhas concretas, a começar
 * nas próximas 12 h ou a decorrer há menos de 6 h. Avisos de rede inteira (mais de 30 linhas) ficam de fora: não são
 * «da tua linha» e as greves gerais já chegam pelos avisos do distrito.
 */
export async function candidatosLinhas(lerAvisos: () => Promise<any[]> = () => getCentralAlerts()): Promise<CandidatoPush[]> {
  const agora = Date.now();
  const oficiais = await Promise.race([
    lerAvisos().catch(() => []),
    new Promise<any[]>((r) => setTimeout(() => r([]), 5000)),
  ]);
  // O mesmo aviso chega por duas fontes (TML e Carris Metropolitana): junta-se num só, com as linhas das duas
  const porTitulo = new Map<string, { a: any; op: string; nomeOp: string; chaves: Set<string>; inicioMs: number }>();
  for (const a of oficiais as any[]) {
    if (a.status !== 'Ativo' && a.status !== 'Futuro') continue;
    if (/ipma/i.test(String(a.operador || '')) || /ipma/i.test(String(a.source || ''))) continue;
    if (TIPOS_SO_INFORMATIVOS.has(String(a.tipo))) continue;
    const linhas: string[] = Array.isArray(a.linhas) ? a.linhas.map(String) : [];
    if (linhas.length === 0 || linhas.length > 30) continue;
    const fimMs = a.end_datetime ? Date.parse(String(a.end_datetime)) : NaN;
    if (Number.isFinite(fimMs) && fimMs < agora) continue;
    // um aviso que volta todos os dias à mesma hora avisa uma vez, da primeira, e não todas as manhãs
    const primeira = a.janelas?.[0]?.[0] || a.start_datetime;
    const inicioMs = primeira ? Date.parse(String(primeira)) : NaN;
    if (Number.isFinite(inicioMs) && (inicioMs - agora > 12 * 3600_000 || agora - inicioMs > 6 * 3600_000)) continue;
    const o = operadorPush(String(a.operador || ''));
    if (o?.chave === 'aviacao') continue;
    const chaves = linhas.map((l) => chaveLinha(String(a.operador || ''), l)).filter(Boolean);
    if (chaves.length === 0) continue;
    const op = chaves[0].split('|')[0];
    const k = `${op}|${semAcentos(String(a.título || '')).replace(/[^a-z0-9]/g, '').slice(0, 120)}`;
    const ja = porTitulo.get(k);
    if (ja) { chaves.forEach((c) => ja.chaves.add(c)); continue; }
    porTitulo.set(k, { a, op, nomeOp: o?.nome || String(a.operador || 'Transportes'), chaves: new Set(chaves), inicioMs });
  }
  const lista: CandidatoPush[] = [];
  for (const [k, { a, op, nomeOp, chaves, inicioMs }] of porTitulo) {
    const titulo = String(a.título || '').replace(/\s+/g, ' ').trim();
    const greve = a.tipo === 'greve';
    const quando = Number.isFinite(inicioMs) && inicioMs > agora ? ` · ${quandoCurto(a.start_datetime)}` : '';
    const corpo = `${greve && !/greve/i.test(titulo) ? 'Greve: ' : ''}${titulo.length > 140 ? `${titulo.slice(0, 137).trimEnd()}…` : titulo}${quando}`;
    lista.push({
      // Com o início no id: no Metro de Lisboa o aviso de cada linha volta a abrir com o mesmo id a cada perturbação
      id: `linha:${a.id}@${a.janelas?.[0]?.[0] || a.start_datetime || ''}`,
      // Contra avisos que piscam (abre, fecha, abre) e o mesmo aviso vindo da segunda fonte noutro ciclo
      grupo: `linha:${k}`,
      pausaHoras: op === 'metro-lisboa' ? 2 : 12,
      titulo: nomeOp,
      corpo: corpo || `Aviso da ${nomeOp}`,
      distritos: [],
      urgente: false,
      url: '/alertas',
      categoria: greve ? 'greve' : categoriaDoAviso(a),
      linhas: Array.from(chaves),
      opNome: nomeOp,
    });
  }
  return lista;
}

/**
 * Todos os operadores (chaves de OPERADORES_PUSH) mencionados num texto, para ligar uma greve às páginas por operador.
 * Corrige os cruzamentos óbvios: "Carris Metropolitana" não é a Carris, "Metropolitano do Porto" não é o de Lisboa,
 * e uma greve na Fertagus não é uma greve da CP só porque fala de comboios.
 */
export function operadoresNoTexto(texto: string): string[] {
  const t = semAcentos(texto);
  const achados = new Set(OPERADORES_PUSH.filter((o) => o.chave !== 'aviacao' && o.re.test(t)).map((o) => o.chave));
  if (achados.has('carris-metropolitana')) achados.delete('carris');
  if (achados.has('metro-porto') && !/metro de lisboa|metropolitano de lisboa/.test(t)) achados.delete('metro-lisboa');
  if (achados.has('fertagus') && !/\bcp\b|comboios de portugal/.test(t)) achados.delete('cp');
  return [...achados];
}

/** Distritos mencionados num texto (já sem acentos) */
function distritosNoTexto(texto: string, nomes: string[]): string[] {
  const achados = new Set<string>();
  for (const nome of nomes) {
    const n = semAcentos(nome).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${n}\\b`).test(texto)) achados.add(nome);
  }
  if (TERMOS_REGIAO.lisboa.test(texto)) { achados.add('Lisboa'); }
  if (TERMOS_REGIAO.porto.test(texto)) { achados.add('Porto'); }
  return Array.from(achados);
}

/**
 * Data por extenso, sem "hoje"/"amanhã" ("terça, 25 de novembro às 07:00"): para textos que ficam guardados ou são lidos
 * mais tarde (publicações automáticas da comunidade, posts do canal do WhatsApp). "Amanhã" escrito hoje fica errado amanhã.
 */
export function quandoFixo(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = DateTime.fromISO(String(iso), { zone: ZONA });
  if (!dt.isValid) return '';
  return dt.setLocale('pt-PT').toFormat(dt.hour || dt.minute ? "cccc, d 'de' LLLL 'às' HH:mm" : "cccc, d 'de' LLLL").replace(/-feira/, '');
}

/** Hora relativa ("amanhã às 07:00"), só para notificações push, que se leem no momento */
function quandoCurto(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = DateTime.fromISO(String(iso), { zone: ZONA });
  if (!dt.isValid) return '';
  const hoje = DateTime.now().setZone(ZONA).startOf('day');
  const dias = Math.round(dt.startOf('day').diff(hoje, 'days').days);
  const hora = dt.toFormat('HH:mm');
  if (dias === 0) return `hoje às ${hora}`;
  if (dias === 1) return `amanhã às ${hora}`;
  if (dias === -1) return `desde ontem às ${hora}`;
  return dt.setLocale('pt-PT').toFormat(dt.hour || dt.minute ? "cccc, d 'de' LLLL 'às' HH:mm" : "cccc, d 'de' LLLL");
}

/**
 * `canal`: lista para o painel do WhatsApp do administrador. Mesmas fontes e critérios das notificações,
 * mas com janelas mais largas (uma greve anunciada para daqui a uns dias já vale um post) e, nas
 * perturbações graves, só as de operadores grandes ou que afetam várias linhas.
 */
export async function candidatosPush(opcoes: { canal?: boolean } = {}): Promise<CandidatoPush[]> {
  const canal = Boolean(opcoes.canal);
  const lista: CandidatoPush[] = [];
  const agora = Date.now();
  const distritos = await obterDistritos().catch(() => DISTRITOS_RECURSO);
  const nomesDistritos = Array.from(new Set(distritos.map((d) => d.nome)));

  // 1. Avisos do IPMA laranja e vermelhos (ativos ou nas próximas 12 h), um por distrito e nível
  const porArea = porAreaPreferida(distritos);
  const avisos = await emCache('ipma:avisos', 5 * 60_000, async () => {
    const j = await buscarJson('https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json');
    if (!Array.isArray(j)) throw new Error('formato inesperado');
    return j as any[];
  }, [] as any[]);
  const grupos = new Map<string, any[]>();
  for (const w of avisos) {
    const nivel = String(w.awarenessLevelID || '');
    if (nivel !== 'orange' && nivel !== 'red') continue;
    // Agitação marítima laranja não mexe com quem anda de transportes (só a vermelha)
    if (/agita/i.test(String(w.awarenessTypeName || '')) && nivel !== 'red') continue;
    const fim = Date.parse(String(w.endTime || ''));
    const inicio = Date.parse(String(w.startTime || ''));
    if (!Number.isFinite(fim) || fim < agora) continue;
    if (Number.isFinite(inicio) && inicio - agora > (canal ? 24 : 12) * 3600_000) continue;
    const area = String(w.idAreaAviso || '');
    if (!porArea.has(area)) continue;
    const k = `${area}:${nivel}`;
    grupos.set(k, [...(grupos.get(k) || []), w]);
  }
  for (const [k, ws] of grupos) {
    const [area, nivel] = k.split(':');
    const d = porArea.get(area)!;
    ws.sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
    const tipos = Array.from(new Set(ws.map((w) => String(w.awarenessTypeName || 'Aviso'))));
    const inicio = String(ws[0].startTime || '');
    const fim = ws.map((w) => String(w.endTime || '')).sort().pop() || '';
    // No canal (publicações e WhatsApp, lidos mais tarde) as datas vão por extenso; nas notificações, relativas
    const comeca = Date.parse(inicio) > agora ? `a partir de ${canal ? quandoFixo(inicio) : quandoCurto(inicio)}` : '';
    const ate = fim ? `até ${canal ? quandoFixo(fim) : quandoCurto(fim).replace(/^hoje às /, 'às ')}` : '';
    lista.push({
      id: `ipma:${k}:${inicio}`,
      grupo: `ipma:${k}`,
      pausaHoras: 12,
      titulo: `Aviso ${nivel === 'red' ? 'vermelho' : 'laranja'} · ${NOME_ZONA_AVISO[area] || d.nome}`,
      corpo: [tipos.join(', '), [comeca, ate].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
      // Nas ilhas chega a toda a região (quem escolheu "Funchal (Madeira)" recebe os da costa norte)
      distritos: [d.nome, regiaoDaZona(d.idRegiao)].filter((x): x is string => Boolean(x)),
      urgente: nivel === 'red',
      url: '/alertas',
      categoria: 'tempo',
    });
  }

  // 2. Greves e perturbações graves anunciadas pelos operadores
  const oficiais = await Promise.race([
    getCentralAlerts().catch(() => []),
    new Promise<any[]>((r) => setTimeout(() => r([]), 5000)),
  ]);
  for (const a of oficiais as any[]) {
    if (a.status !== 'Ativo' && a.status !== 'Futuro') continue;
    if (/ipma/i.test(String(a.operador || '')) || /ipma/i.test(String(a.source || ''))) continue;
    const fimMs = a.end_datetime ? Date.parse(String(a.end_datetime)) : NaN;
    if (Number.isFinite(fimMs) && fimMs < agora) continue;
    const inicioMs = a.start_datetime ? Date.parse(String(a.start_datetime)) : NaN;
    const greve = a.tipo === 'greve';
    const grave = a.severity === 'Grave';
    if (!greve && !grave) continue;
    // Greves: anunciadas para as próximas 36 h ou a decorrer (desde há menos de 12 h)
    // Perturbações graves: a decorrer há menos de 3 h ou a começar nas próximas 12 h
    if (Number.isFinite(inicioMs)) {
      if (inicioMs - agora > (greve ? (canal ? 336 : 36) : (canal ? 24 : 12)) * 3600_000) continue;
      if (agora - inicioMs > (greve ? (canal ? 24 : 12) : (canal ? 6 : 3)) * 3600_000) continue;
    }
    const doTitulo = greve ? operadorPush(String(a.título || '')) : undefined;
    const op = operadorDoAviso(a, greve);
    if (op?.chave === 'aviacao') continue; // aviões não são o foco da PAROU (aparecem nos Alertas)
    // No canal, uma linha de bairro com problemas não chega: só operadores grandes ou várias linhas
    if (canal && !greve && (!op || op.chave === 'carris-metropolitana') && (a.linhas?.length || 0) < 3) continue;
    const nomeOp = op?.nome || String(a.operador || 'Transportes');
    const reg = semAcentos(String(a.região || ''));
    const distritosAviso = op ? op.distritos
      : /lisboa/.test(reg) ? ['Lisboa', 'Setúbal'] : /porto/.test(reg) ? ['Porto'] : distritosNoTexto(semAcentos(`${a.título || ''} ${(a.municípios || []).join(' ')}`), nomesDistritos);
    if (!op && distritosAviso.length === 0 && !greve) continue;
    const titulo = String(a.título || '').replace(/\s+/g, ' ').trim();
    const quando = Number.isFinite(inicioMs) && inicioMs > agora ? ` · ${canal ? quandoFixo(a.start_datetime) : quandoCurto(a.start_datetime)}` : '';
    lista.push({
      id: `oficial:${a.id}`,
      grupo: greve ? `greve:${op?.chave || semAcentos(nomeOp)}` : `grave:${op?.chave || semAcentos(nomeOp)}`,
      pausaHoras: greve ? 36 : 4,
      ...(greve && Number.isFinite(inicioMs) ? { dia: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon' }).format(new Date(inicioMs)) } : {}),
      titulo: greve ? `Greve · ${nomeOp}` : nomeOp,
      corpo: `${cortarNaPalavra(titulo, canal ? 170 : 140)}${canal && RE_DIA_ESCRITO.test(semAcentos(titulo)) ? '' : quando}`,
      distritos: distritosAviso,
      urgente: false,
      url: '/alertas',
      categoria: greve ? 'greve' : categoriaDoAviso(a),
      cartaz: dadosDoCartaz(doTitulo ? { ...a, operador: doTitulo.nome } : a),
    });
  }

  // 3. Greves nos transportes nas notícias (publicadas nas últimas 12 h), uma por operador
  const feeds = await Promise.all(FONTES_RSS.map((f) => lerFeed(f).catch(() => [])));
  for (const n of feeds.flat().sort((a, b) => a.data.localeCompare(b.data))) {
    if (n.categoria !== 'greve') continue;
    const idade = agora - Date.parse(n.data);
    if (!Number.isFinite(idade) || idade > (canal ? 36 : 12) * 3600_000 || idade < -3600_000) continue;
    const op = operadorPush(n.texto);
    if (op?.chave === 'aviacao') continue;
    const dist = op ? op.distritos : distritosNoTexto(n.texto, nomesDistritos);
    if (!op && dist.length === 0) continue; // greve que não se sabe onde: não incomoda ninguém
    lista.push({
      id: `noticia:${n.url}`,
      grupo: `greve:${op?.chave || dist.join(',')}`,
      pausaHoras: 36,
      titulo: op ? `Greve · ${op.nome}` : 'Greve nos transportes',
      corpo: `${n.titulo.slice(0, 150)} (${n.fonte})`,
      distritos: dist,
      urgente: false,
      url: '/alertas',
      categoria: 'greve',
    });
  }

  // 4. Incêndios importantes
  for (const i of obterIncidentes().incidentes) {
    if (i.tipo !== 'incendio' || i.aAcalmar) continue;
    if (!i.importante && i.meios.humanos < 150) continue;
    if (!i.distrito) continue;
    lista.push({
      id: `fogo:${i.id}`,
      titulo: `Incêndio · ${i.concelho || i.local}`,
      corpo: [i.local && i.local !== i.concelho ? i.local : '', i.estado, i.meios.humanos ? `${i.meios.humanos} operacionais${i.meios.aereos ? `, ${i.meios.aereos} meios aéreos` : ''}` : ''].filter(Boolean).join(' · ') + ' (Fogos.pt)',
      distritos: i.distrito ? [i.distrito] : [],
      urgente: true,
      url: '/mapa',
      categoria: 'incendio',
    });
  }

  return lista;
}

// ---------------------------------------------------------------------------------
// Greves (página pública /greves): anunciadas pelos operadores e nas notícias
// ---------------------------------------------------------------------------------
export interface GreveResumo {
  id: string;
  titulo: string;
  resumo: string;
  operador: string;
  inicio: string | null;
  fim: string | null;
  aDecorrer: boolean;
  url: string;
  fonte: string;
  origem: 'operador' | 'noticia';
  publicada: string | null;
  /** Operadores a que a greve diz respeito (chaves de OPERADORES_PUSH): para as páginas /greves/<operador> */
  chaves: string[];
  /** Greve geral: conta para todos os operadores */
  geral: boolean;
  /** 'greve' (com selo de greve) ou 'constrangimento' (plenários e possíveis constrangimentos: sem selo de greve) */
  tipo: 'greve' | 'constrangimento';
  /** Outros dias com perturbações previstas pelo operador, fora da greve (AAAA-MM-DD) */
  perturbacoes: string[];
}

/** Greve geral = de todos os transportes. «Greve geral no Metro do Porto» (como alguns jornais dizem de uma greve
 *  total num só operador) não é: com um operador nomeado no aviso ou no título, a greve é só desse operador.
 *  A 16/12/2026 uma notícia assim pôs a greve do Metro do Porto em todos os operadores do país. */
export function eGreveGeral(texto: string, operadoresNomeados: string[]): boolean {
  if (operadoresNomeados.length > 0) return false;
  const t = semAcentos(texto);
  return /greve geral/.test(t) && !/greve geral (no|na|nos|nas|da|do|dos|das) (metro|comboio|cp\b|carris|stcp|fertagus|transtejo|soflusa|unir|metro sul|mts)/.test(t);
}

/** Menos serviço anunciado por causa da greve do próprio operador (greve parcial com horário especial): nas páginas de greves conta
 *  como greve. A 1/1/2027 a do Metro do Porto seguia parcial até dia 8, só estava nos avisos como «alteração de horário» e no dia 2 a
 *  página ia dizer que não havia greve. Quem muda o serviço por causa da greve de outro operador não está em greve. */
const TIPOS_MENOS_SERVICO = new Set(['alteração de horário', 'novo horário', 'cancelamento', 'linha suspensa', 'interrupção']);
export function mudancaPorGreve(a: { tipo?: string; operador?: string; 'título'?: string; 'descrição'?: string }): boolean {
  if (!TIPOS_MENOS_SERVICO.has(String(a.tipo || ''))) return false;
  const t = semAcentos(`${a['título'] || ''}. ${a['descrição'] || ''}`);
  const proprias = operadoresNoTexto(String(a.operador || ''));
  for (const m of t.matchAll(/\b(?:por causa|devido|em (?:virtude|consequencia|resultado)|na sequencia|por motivos?|face)\s+(?:(?:d[aeo]s?|as?)\s+)?(?:uma\s+)?(?:greves?|paralisac(?:ao|oes))\b(?:\s+(?:parcial|total|geral))?([^.;]{0,60})/g)) {
    // «greve do Metro do Porto»: de quem é. «greve dos maquinistas» não diz o operador (e «maquinistas» não é sempre a CP)
    const deQuem = /^\s+(?:d[aeo]s?|n[aeo]s?|em)\s/.test(m[1]) ? operadoresNoTexto(m[1].split(',')[0].replace(/maquinistas|revisores/g, '')) : [];
    if (!deQuem.length || deQuem.some((c) => proprias.includes(c))) return true;
  }
  return false;
}

/** O operador já diz o que muda por causa da greve e isso já está a decorrer: o aviso feito das notícias («o operador ainda não publicou
 *  aviso no site») sai, para não haver duas versões da mesma greve. Antes de começar ficam os dois: a notícia pode ser a da greve total. */
export function semNoticiaRepetida(greves: GreveResumo[], mudancas: Set<string>): GreveResumo[] {
  const emVigor = greves.filter((g) => mudancas.has(g.id) && g.aDecorrer);
  return greves.filter((g) => !(g.origem === 'operador' && g.aDecorrer && /^Not[ií]cia\b/.test(g.fonte) && emVigor.some((m) => m.chaves.some((c) => g.chaves.includes(c)))));
}

export async function obterGreves(): Promise<{ atualizado: string; greves: GreveResumo[]; completo: boolean }> {
  const agora = Date.now();
  const greves: GreveResumo[] = [];
  const mudancas = new Set<string>();
  // "completo" = os avisos dos operadores responderam a tempo: sem isso não se pode dizer que não há greves
  let oficiaisOk = false;
  const oficiais = await Promise.race([
    getCentralAlerts().then((r) => { oficiaisOk = true; return r; }).catch(() => []),
    new Promise<any[]>((r) => setTimeout(() => r([]), 5000)),
  ]);
  const completo = oficiaisOk;
  for (const a of oficiais as any[]) {
    const constrangimento = ePlenarioOuConstrangimento(String(a.título || ''), String(a.descrição || '')) && !/\bgreve/i.test(String(a.título || ''));
    const mudanca = a.tipo !== 'greve' && !constrangimento && mudancaPorGreve(a);
    if (a.tipo !== 'greve' && !constrangimento && !mudanca) continue;
    if (a.status !== 'Ativo' && a.status !== 'Futuro') continue;
    const fimMs = a.end_datetime ? Date.parse(String(a.end_datetime)) : NaN;
    if (Number.isFinite(fimMs) && fimMs < agora) continue;
    const inicioMs = a.start_datetime ? Date.parse(String(a.start_datetime)) : NaN;
    if (!Number.isFinite(fimMs) && Number.isFinite(inicioMs) && agora - inicioMs > 30 * 3600_000) continue;
    if (Number.isFinite(inicioMs) && inicioMs - agora > 45 * 24 * 3600_000) continue;
    const resumo = semLixoNoInicio(String(a.descrição || '').replace(/\s+/g, ' ').trim());
    const tituloOf = String(a.título || 'Greve').replace(/\s+/g, ' ').trim();
    const chavesOp = operadoresNoTexto(String(a.operador || ''));
    const chavesTitulo = operadoresNoTexto(tituloOf);
    // Aviso de cortesia: o feed diz Carris Metropolitana, o título diz Metro Transportes do Sul
    const cortesia = a.tipo === 'greve' && chavesTitulo.length > 0 && chavesOp.length > 0 && !chavesTitulo.some((c) => chavesOp.includes(c));
    const chavesOf = cortesia ? chavesTitulo : (chavesOp.length ? chavesOp : operadoresNoTexto(`${tituloOf} ${resumo}`));
    const operadorMostra = cortesia ? (chavesTitulo[0] === 'mts' ? 'Metro Sul do Tejo' : String(a.operador || '')) : String(a.operador || '');
    if (mudanca) mudancas.add(`oficial:${a.id}`);
    greves.push({
      id: `oficial:${a.id}`,
      chaves: chavesOf,
      geral: eGreveGeral(`${tituloOf} ${resumo}`, chavesOf),
      titulo: tituloOf,
      resumo: resumo.length > 300 ? `${resumo.slice(0, 297).trimEnd()}…` : resumo,
      operador: operadorMostra,
      inicio: a.start_datetime ? String(a.start_datetime) : null,
      fim: a.end_datetime ? String(a.end_datetime) : null,
      aDecorrer: Number.isFinite(inicioMs) ? inicioMs <= agora : a.status === 'Ativo',
      url: String(a.source_url || ''),
      fonte: String(a.source || a.operador || 'Operador'),
      origem: 'operador',
      publicada: a.published_datetime ? String(a.published_datetime) : null,
      tipo: constrangimento ? 'constrangimento' : 'greve',
      perturbacoes: !constrangimento && Array.isArray(a.dias_perturbacao) ? a.dias_perturbacao.map(String) : [],
    });
  }
  const feeds = await Promise.all(FONTES_RSS.map((f) => lerFeed(f).catch(() => [])));
  const vistos = new Set<string>();
  for (const n of feeds.flat().sort((a, b) => b.data.localeCompare(a.data))) {
    // Notícias de plenários nos transportes: à parte, sem selo de greve
    const plenarioNot = n.categoria !== 'greve' && ePlenarioOuConstrangimento(n.titulo) && RE_TRANSPORTES.test(semAcentos(`${n.titulo} ${n.texto}`));
    if (n.categoria !== 'greve' && !plenarioNot) continue;
    const idade = agora - Date.parse(n.data);
    if (!Number.isFinite(idade) || idade > 72 * 3600_000) continue;
    const chave = semAcentos(n.titulo).replace(/[^a-z0-9 ]/g, '').split(' ').filter((p) => p.length > 3).slice(0, 6).join(' ');
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const op = operadorPush(n.texto);
    const chavesNot = operadoresNoTexto(n.titulo);
    greves.push({
      id: `noticia:${n.url}`,
      // Primeiro pelo título (diz de que greve se trata); só se não disser nada, pelo texto todo
      chaves: chavesNot.length ? chavesNot : operadoresNoTexto(n.texto).slice(0, 1),
      geral: eGreveGeral(n.titulo, chavesNot),
      titulo: n.titulo,
      resumo: n.resumo || '',
      operador: op?.nome || '',
      inicio: null,
      fim: null,
      aDecorrer: false,
      url: n.url,
      fonte: n.fonte,
      origem: 'noticia',
      publicada: n.data,
      tipo: plenarioNot ? 'constrangimento' : 'greve',
      perturbacoes: [],
    });
  }
  greves.sort((x, y) =>
    Number(y.origem === 'operador') - Number(x.origem === 'operador') ||
    String(x.inicio || '').localeCompare(String(y.inicio || '')) ||
    String(y.publicada || '').localeCompare(String(x.publicada || '')));
  // A mesma greve chega pelo operador e por um aviso de cortesia de outro feed: fica uma
  const vistas = new Set<string>();
  const unicas: GreveResumo[] = [];
  for (const g of semNoticiaRepetida(greves, mudancas)) {
    if (g.origem === 'operador' && g.tipo === 'greve' && g.chaves.length) {
      const k = `${g.chaves.slice().sort().join(',')}|${String(g.inicio || '').slice(0, 10)}|${String(g.fim || '').slice(0, 10)}`;
      if (vistas.has(k)) continue;
      vistas.add(k);
    }
    unicas.push(g);
  }
  return { atualizado: new Date().toISOString(), greves: unicas.slice(0, 40), completo };
}

// ---------------------------------------------------------------------------------
// Mudanças de horários e percursos anunciadas pelos operadores, para o resumo do dia na Comunidade
// ---------------------------------------------------------------------------------
export interface MudancaServico { id: string; operador: string; titulo: string; peso: number; natal: boolean; inicioMs: number }
/** Corta um título comprido no fim de uma palavra, com reticências (nunca «no regresso às au») */
export function cortarNaPalavra(x: string, max: number): string {
  if (x.length <= max) return x;
  const c = x.slice(0, max - 1);
  return `${c.slice(0, Math.max(c.lastIndexOf(' '), Math.floor(max * 0.6))).replace(/[\s,;:.–-]+$/, '').replace(/\s+(e|a|o|as|os|de|da|do|das|dos|no|na|nos|nas|em|ao|aos|à|às|para|por|com)$/i, '')}…`;
}
/** O título já diz o dia («de 31 de dezembro») */
const RE_DIA_ESCRITO = /\b\d{1,2} (de )?(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/;
const PESO_MUDANCA: Record<string, number> = {
  'novo horário': 5, 'alteração de horário': 5, 'cancelamento': 5, 'linha suspensa': 5, 'reforço de serviço': 4, 'paragem encerrada': 3, 'alteração de percurso': 3, 'interrupção': 4, 'desvio': 2, 'obras': 2,
};
const RE_NATAL = /\bnatal\b|fim de ano|final de ano|ano novo|passagem de ano|\b(24|25|31) (de )?dez/;
export async function mudancasDeServico(): Promise<MudancaServico[]> {
  const lista = await Promise.race([getCentralAlerts().catch(() => []), new Promise<any[]>((r) => setTimeout(() => r([]), 5000))]);
  const saida: MudancaServico[] = [];
  for (const a of lista as any[]) {
    if (a.status !== 'Ativo' && a.status !== 'Futuro') continue;
    const bruto = String(a['título'] || '');
    if (a.tipo === 'greve' || /\bgreve\b/.test(semAcentos(bruto))) continue; // as greves têm publicação própria
    const natal = RE_NATAL.test(semAcentos(bruto)) && !/preco|condicionamento/.test(semAcentos(bruto));
    const peso = (PESO_MUDANCA[a.tipo] || 0) + (natal ? 6 : 0);
    if (!peso || /reposto a normalidade|retoma de percurso|restabelecido/.test(semAcentos(bruto))) continue;
    const inicioMs = Date.parse(String(a.start_datetime || ''));
    if (!Number.isFinite(inicioMs)) continue;
    // «Almada | 3008, 3012…: Desvio de percurso» -> «Almada, 3008, 3012…: Desvio de percurso»; os que gritam ficam em letra normal
    const op = String(a.operador || '');
    let titulo = cortarNaPalavra(semGritar(bruto.replace(/\s+/g, ' ').trim()).replace(/\s+[|–-]\s+/g, ', ').replace(/\s+:/g, ':'), 110);
    // «CP: CP, alterações…» -> «CP: Alterações…»
    if (op && semAcentos(titulo).startsWith(`${semAcentos(op)}, `)) titulo = titulo.slice(op.length + 2).replace(/^./, (x) => x.toUpperCase());
    // «Carreira nº: 040» não diz o que muda
    if (titulo.length < 18 || /^carreiras? n/i.test(titulo)) continue;
    saida.push({ id: String(a.id), operador: String(a.operador || ''), titulo, peso: peso + Math.min(3, (a.linhas?.length || 0) / 5), natal, inicioMs });
  }
  return saida.sort((x, y) => y.peso - x.peso || y.inicioMs - x.inicioMs);
}
