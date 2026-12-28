import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { execFile } from 'child_process';
import { DatabaseSync } from 'node:sqlite';
import { DateTime } from 'luxon';
import { DB_FILE, getAppState, setAppState, reloadDatabaseConnection, getDatabase, getActiveServiceIds } from './db/gtfsDatabase';

const BASE_URL = process.env.PAROU_DADOS_URL || 'https://github.com/solobxy/parou-dados/releases/download/dados';
const FICHEIRO_NOVO = `${DB_FILE}.new`;
const INTERVALO_MS = 30 * 60 * 1000;
const NOVA_TENTATIVA_MS = 5 * 60 * 1000;

export interface OperadorEmFalta {
  id: string;
  operador: string;
  estado: string;
  motivo: string;
}

export interface EstadoDados {
  isLoading: boolean;
  totalOperators: number;
  loadedOperators: number;
  currentOperator: string;
  currentFeedId: string;
  message: string;
  updatedAt: string;
  dataset_built_at?: string;
  /** Operadores do manifesto que não entraram na base, com o motivo (ficheiro vazio, etc.) */
  unloadedOperators?: OperadorEmFalta[];
}

/** Texto do loading-status: nunca diz que está tudo carregado se faltar um operador. */
export function mensagemOperadoresCarregados(
  loaded: number,
  total: number,
  emFalta: OperadorEmFalta[] = [],
): string {
  if (total > 0 && loaded >= total && emFalta.length === 0) return 'Todos os operadores carregados';
  const nomes = emFalta.map((o) => {
    const motivo = o.motivo || o.estado || 'sem dados';
    return `${o.id}${o.operador ? ` (${o.operador})` : ''}: ${motivo}`;
  });
  const base = `${loaded}/${total} operadores carregados`;
  return nomes.length ? `${base}. Em falta: ${nomes.join('; ')}` : base;
}

export function operadoresEmFaltaDoManifesto(feeds: Array<{ id?: string; operator_name?: string; status?: string; last_error?: string | null }> | undefined): OperadorEmFalta[] {
  if (!Array.isArray(feeds)) return [];
  return feeds
    .filter((f) => f?.id && String(f.status || 'OK').toUpperCase() !== 'OK')
    .map((f) => ({
      id: String(f.id),
      operador: String(f.operator_name || f.id),
      estado: String(f.status || 'SEM DADOS'),
      motivo: String(f.last_error || f.status || 'sem dados'),
    }));
}

let estado: EstadoDados = {
  isLoading: true, totalOperators: 0, loadedOperators: 0, currentOperator: '',
  currentFeedId: '', message: 'A carregar horários…', updatedAt: new Date().toISOString(),
};
let emCurso = false;
let iniciado = false;
let basePronta = false;
let manifestData: any = null;
let manifestFeedsMap = new Map<string, any>();

// Cache em memória de serviços ativos por dia e fuso horário (Regra 1)
export interface ActiveServicesResult {
  dateStr: string;
  timezone: string;
  activeSet: Set<string>; // "${feed_id}:${service_id}"
  feedsWithoutCalendar: Set<string>; // feed_id
}

const servicesCache = new Map<string, ActiveServicesResult>();

export function clearServicesCache(): void {
  servicesCache.clear();
}

export function getActiveServices(data: Date = new Date(), timezone = 'Europe/Lisbon'): ActiveServicesResult {
  const dt = DateTime.fromJSDate(data).setZone(timezone);
  const d = dt.toFormat('yyyyMMdd');
  const cacheKey = `${d}_${timezone}`;
  const cached = servicesCache.get(cacheKey);
  if (cached) return cached;

  const coluna = dt.toFormat('cccc').toLowerCase();
  const activeSet = new Set<string>();
  const feedsWithoutCalendar = new Set<string>();

  try {
    const db = getDatabase();
    const serviceRows = db.prepare(`
      SELECT feed_id, service_id FROM calendar WHERE start_date <= ? AND end_date >= ? AND ${coluna} = 1
      UNION SELECT feed_id, service_id FROM calendar_dates WHERE date = ? AND exception_type = 1
      EXCEPT SELECT feed_id, service_id FROM calendar_dates WHERE date = ? AND exception_type = 2
    `).all(d, d, d, d) as Array<{ feed_id: string; service_id: string }>;

    for (const r of serviceRows) {
      activeSet.add(`${r.feed_id}:${r.service_id}`);
    }

    // O mesmo critério de getActiveServiceIds: serviços sem viagens não contam, e um dia oco
    // (STCP a 12/01/2027) usa o último dia da mesma classe que tenha viagens.
    const feedsCal = db.prepare(`
      SELECT DISTINCT feed_id FROM calendar UNION SELECT DISTINCT feed_id FROM calendar_dates
    `).all() as Array<{ feed_id: string }>;
    for (const f of feedsCal) {
      const prefixo = `${f.feed_id}:`;
      for (const chave of [...activeSet]) if (chave.startsWith(prefixo)) activeSet.delete(chave);
      for (const sid of getActiveServiceIds(f.feed_id, d, coluna)) activeSet.add(`${f.feed_id}:${sid}`);
    }

    const feedRows = db.prepare(`
      SELECT DISTINCT id as feed_id FROM feeds WHERE id NOT IN (SELECT feed_id FROM calendar UNION SELECT feed_id FROM calendar_dates)
    `).all() as Array<{ feed_id: string }>;

    for (const f of feedRows) {
      feedsWithoutCalendar.add(f.feed_id);
    }
  } catch (err) {
    console.warn('[ActiveServices] Erro ao carregar serviços ativos:', err);
  }

  const result: ActiveServicesResult = {
    dateStr: d,
    timezone,
    activeSet,
    feedsWithoutCalendar,
  };

  servicesCache.set(cacheKey, result);
  return result;
}

export function isServiceActive(
  feedId: string,
  serviceId: string,
  activeServices: ActiveServicesResult
): boolean {
  if (activeServices.feedsWithoutCalendar.has(feedId)) return true;
  return activeServices.activeSet.has(`${feedId}:${serviceId}`);
}

export function getEstadoDadosProntos(): EstadoDados {
  return estado;
}

export function getManifestData(): any {
  return manifestData;
}

// Versão (built_at) da base que está mesmo em uso. O manifesto novo chega antes de a base nova
// estar descarregada; quem guarda resultados em memória (índice das páginas públicas) deve usar
// esta versão, senão refaz o índice com a base antiga e fica com ela até à atualização seguinte.
let versaoBaseAtiva: string | null = null;
export function getVersaoBaseAtiva(): string | null {
  return versaoBaseAtiva;
}

export function getManifestFeedsMap(): Map<string, any> {
  return manifestFeedsMap;
}

export function isDadosProntosPronto(): boolean {
  return basePronta;
}

function baseValida(ficheiro: string): boolean {
  let db: DatabaseSync | null = null;
  try {
    if (!fs.existsSync(ficheiro)) return false;
    db = new DatabaseSync(ficheiro, { readOnly: true });
    const check = db.prepare('PRAGMA quick_check').get() as any;
    const paragens = db.prepare('SELECT COUNT(*) AS n FROM stops').get() as any;
    return check?.quick_check === 'ok' && Number(paragens?.n || 0) > 1000;
  } catch {
    return false;
  } finally {
    try { db?.close(); } catch {}
  }
}

// A verificação completa lê o ficheiro todo (~700 MB): corre noutro processo para o servidor continuar a responder
function baseValidaNoutroProcesso(ficheiro: string): Promise<boolean> {
  const codigo = `const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1],{readOnly:true});`
    + `const c=db.prepare('PRAGMA quick_check').get();const n=db.prepare('SELECT COUNT(*) AS n FROM stops').get();`
    + `process.stdout.write(c&&c.quick_check==='ok'&&Number(n&&n.n||0)>1000?'ok':'falhou')`;
  return new Promise((resolve) => {
    execFile(process.execPath, ['-e', codigo, ficheiro], { timeout: 10 * 60_000, maxBuffer: 1 << 16 }, (err, stdout) => {
      if (err) { console.warn('[Dados] Verificação noutro processo falhou; a verificar aqui:', err.message); return resolve(baseValida(ficheiro)); }
      resolve(String(stdout).trim() === 'ok');
    });
  });
}

export async function atualizarDados(): Promise<void> {
  if (emCurso) return;
  emCurso = true;
  try {
    const resManifest = await fetch(`${BASE_URL}/manifest.json`, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!resManifest.ok) throw new Error(`manifest.json devolveu HTTP ${resManifest.status}`);
    const manifest: any = await resManifest.json();
    manifestData = manifest;
    manifestFeedsMap.clear();
    if (Array.isArray(manifest.feeds)) {
      manifest.feeds.forEach((f: any) => {
        if (f.id) manifestFeedsMap.set(f.id, f);
      });
    }

    const totais = {
      totalOperators: Number(manifest?.totals?.operators || 29),
      loadedOperators: Number(manifest?.totals?.operators_ok || 26),
    };

    const atual = getAppState<string>('dataset_built_at');
    const builtAt = manifest?.built_at || atual;
    if (atual && atual === manifest.built_at && (basePronta || baseUtilizavel(DB_FILE))) {
      basePronta = true;
      versaoBaseAtiva = builtAt || versaoBaseAtiva;
      const emFalta = operadoresEmFaltaDoManifesto(manifest.feeds);
      estado = { ...estado, ...totais, unloadedOperators: emFalta, dataset_built_at: builtAt, isLoading: false, message: mensagemOperadoresCarregados(totais.loadedOperators, totais.totalOperators, emFalta), updatedAt: new Date().toISOString() };
      return;
    }

    estado = { ...estado, ...totais, dataset_built_at: builtAt, isLoading: true, message: `A carregar horários… ${totais.loadedOperators}/${totais.totalOperators}`, updatedAt: new Date().toISOString() };
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

    // Limpa ficheiro temporário antigo se tiver sobrado de tentativa abortada
    try { if (fs.existsSync(FICHEIRO_NOVO)) fs.unlinkSync(FICHEIRO_NOVO); } catch {}
    try { if (fs.existsSync(`${DB_FILE}.bak`)) fs.unlinkSync(`${DB_FILE}.bak`); } catch {}

    const resBase = await fetch(`${BASE_URL}/gtfs.db.gz`, { redirect: 'follow', signal: AbortSignal.timeout(20 * 60 * 1000) });
    if (!resBase.ok || !resBase.body) throw new Error(`gtfs.db.gz devolveu HTTP ${resBase.status}`);
    await pipeline(Readable.fromWeb(resBase.body as any), zlib.createGunzip(), fs.createWriteStream(FICHEIRO_NOVO));

    if (!(await baseValidaNoutroProcesso(FICHEIRO_NOVO))) throw new Error('a base descarregada não passou a verificação');

    // Troca atómica: gtfs.db.new substitui gtfs.db, garantindo no máximo 2 ficheiros em disco durante o processo
    fs.renameSync(FICHEIRO_NOVO, DB_FILE);

    // Apaga imediatamente resíduos para libertar memória em /tmp
    for (const resto of [`${DB_FILE}-wal`, `${DB_FILE}-shm`, `${DB_FILE}.bak`, FICHEIRO_NOVO]) {
      try { if (fs.existsSync(resto)) fs.unlinkSync(resto); } catch {}
    }

    clearServicesCache();
    reloadDatabaseConnection();
    esquecerFusos();
    basePronta = true;
    try { if (builtAt) setAppState('dataset_built_at', builtAt); } catch {}
    versaoBaseAtiva = builtAt || versaoBaseAtiva;
    const emFalta = operadoresEmFaltaDoManifesto(manifest.feeds);
    estado = { ...estado, ...totais, unloadedOperators: emFalta, dataset_built_at: builtAt, isLoading: false, message: mensagemOperadoresCarregados(totais.loadedOperators, totais.totalOperators, emFalta), updatedAt: new Date().toISOString() };
    console.log(`[Dados prontos] Base de ${manifest.built_at} ativa (${totais.loadedOperators}/${totais.totalOperators} operadores).`);
  } catch (err: any) {
    console.warn('[Dados prontos] Não foi possível atualizar:', err?.message || err);
    try { if (fs.existsSync(FICHEIRO_NOVO)) fs.unlinkSync(FICHEIRO_NOVO); } catch {}
    try { if (fs.existsSync(`${DB_FILE}.bak`)) fs.unlinkSync(`${DB_FILE}.bak`); } catch {}
    const temBase = basePronta || baseUtilizavel(DB_FILE);
    if (temBase) {
      basePronta = true;
    }
    estado = { ...estado, isLoading: !temBase, message: temBase ? 'A usar os dados anteriores' : 'A carregar horários… (tentando novamente)', updatedAt: new Date().toISOString() };
    if (!temBase) setTimeout(() => { void atualizarDados(); }, 5000);
  } finally {
    emCurso = false;
  }
}

// Verificação leve (sem PRAGMA quick_check, que lê os ~700 MB e bloqueia o servidor durante segundos):
// serve para, no arranque, responder logo com a base que já está no disco em vez de "a atualizar os horários".
function baseUtilizavel(ficheiro: string): boolean {
  let db: DatabaseSync | null = null;
  try {
    if (!fs.existsSync(ficheiro) || fs.statSync(ficheiro).size < 10_000_000) return false;
    db = new DatabaseSync(ficheiro, { readOnly: true });
    const paragens = db.prepare('SELECT COUNT(*) AS n FROM stops').get() as any;
    return Number(paragens?.n || 0) > 1000;
  } catch {
    return false;
  } finally {
    try { db?.close(); } catch {}
  }
}

export function iniciarDadosProntos(): void {
  if (iniciado || process.env.IS_WORKER === 'true') return;
  iniciado = true;
  // A base do disco já serve: as páginas e a app respondem logo; a verificação de versão nova vem a seguir
  if (baseUtilizavel(DB_FILE)) basePronta = true;
  setTimeout(() => { void atualizarDados(); }, 1000);
  setInterval(() => { void atualizarDados(); }, INTERVALO_MS);
}

// Fuso de cada operador. Os operadores novos entram sozinhos (Mobility Database) com ids como "mdb-1234",
// por isso o nome não chega: um operador dos Açores (UTC-1) conhece-se pela posição das paragens.
const fusoPorFeed = new Map<string, string>();

/** Fuso do sítio: Açores (lon < −20, lat 36.5–40) ou Lisboa. A Madeira fica em Lisboa. */
export function zonaDoPonto(lat?: number, lon?: number): string {
  if (typeof lat === 'number' && typeof lon === 'number' && lat > 36.5 && lat < 40 && lon > -32 && lon < -24.5) return 'Atlantic/Azores';
  return 'Europe/Lisbon';
}

export function getFeedTimezone(feedId?: string): string {
  if (!feedId) return 'Europe/Lisbon';
  const clean = feedId.toLowerCase();
  if (clean.includes('acores') || clean.includes('azores') || clean.includes('terceira') || clean.includes('saomiguel') || clean.includes('pico') || clean.includes('faial') || clean.includes('tsm_santa_maria')) {
    return 'Atlantic/Azores';
  }
  const guardado = fusoPorFeed.get(feedId);
  if (guardado) return guardado;
  let fuso = 'Europe/Lisbon';
  try {
    const r = getDatabase()
      .prepare('SELECT AVG(stop_lat) AS lat, AVG(stop_lon) AS lon FROM stops WHERE feed_id = ?')
      .get(feedId) as { lat: number | null; lon: number | null } | undefined;
    if (r && typeof r.lat === 'number' && typeof r.lon === 'number' && r.lat > 36.5 && r.lat < 40 && r.lon > -32 && r.lon < -24.5) fuso = 'Atlantic/Azores';
    fusoPorFeed.set(feedId, fuso);
  } catch {
    // base a carregar: tenta outra vez no próximo pedido
  }
  return fuso;
}

/** A base mudou (dados novos): o fuso de cada operador volta a ser calculado */
export function esquecerFusos(): void {
  fusoPorFeed.clear();
}

export function filtroServicosHoje(alias = 't', data: Date = new Date(), timezone = 'Europe/Lisbon'): string {
  const dt = DateTime.fromJSDate(data).setZone(timezone);
  const d = dt.toFormat('yyyyMMdd');
  const coluna = dt.toFormat('cccc').toLowerCase();
  return `((${alias}.feed_id, ${alias}.service_id) IN (`
    + `SELECT feed_id, service_id FROM calendar WHERE start_date <= '${d}' AND end_date >= '${d}' AND ${coluna} = 1 `
    + `UNION SELECT feed_id, service_id FROM calendar_dates WHERE date = '${d}' AND exception_type = 1 `
    + `EXCEPT SELECT feed_id, service_id FROM calendar_dates WHERE date = '${d}' AND exception_type = 2) `
    + `OR ${alias}.feed_id NOT IN (SELECT feed_id FROM calendar UNION SELECT feed_id FROM calendar_dates))`;
}
