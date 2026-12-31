import fs from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { DateTime } from 'luxon';
import { CoverageReport, NetworkChecklistItem, FeedItem, TestResult } from '../types/coverage';
import { getAllFeeds, getFeedCalendarBounds, logFetch, getAppState, getDatabase } from './db/gtfsDatabase';
import { EXPECTED_NETWORKS } from './gtfsSeedRegistry';
import { isIngestionRunning } from './gtfsIngestionService';
import { getManifestFeedsMap, getManifestData, getEstadoDadosProntos } from './dadosProntos';

const execAsync = promisify(exec);

// In-memory cache for live test connection results
const testResultsMap = new Map<string, TestResult>();

// Mapeamento oficial de URLs diretos para ficheiro GTFS (.zip)
export const DIRECT_GTFS_ZIP_URLS: Record<string, string> = {
  // Carris Metropolitana excluída temporariamente (Regra 4)
  metro_lisboa: 'https://www.metrolisboa.pt/google_transit/googleTransit.zip',
  cp: 'https://publico.cp.pt/gtfs/gtfs.zip',
  fertagus: 'https://www.fertagus.pt/GTFSTMLzip/Fertagus_GTFS.zip',
  transtejo_soflusa: 'https://files.mobilitydatabase.org/mdb-2921/latest.zip',
  mts: 'https://mts.pt/imt/MTS-20240129.zip',
  tcb_barreiro: 'https://backend.tcbarreiro.pt/download-gtfs',
  stcp: 'https://dadosabertos.cm-porto.pt/dataset/71490e40-9e19-11f1-84ed-6abdb6d5cf34/resource/51340c18-0ef5-4895-b099-cf7247ea54f4/download/gtfs_feed.zip',
  metro_porto: 'https://files.mobilitydatabase.org/mdb-2357/latest.zip',
  unir: 'https://files.mobilitydatabase.org/mdb-2550/latest.zip',
  tub_braga: 'https://www.tub.pt/developer/gtfs/feed/tub.zip',
  guimabus: 'https://map.mobility.ubiwhere.com/dataset/ee6d46e4-9f19-4f4a-ab93-1a3cd69df349/resource/08f1ee6c-2d3f-4fb3-a861-5d6fb347a6d4/download/gtfs_gui.zip',
  tuba_barcelos: 'https://map.mobility.ubiwhere.com/dataset/1842a15c-1aec-4f65-8e29-e57c8b4cbd74/resource/a595ee4b-bf86-4323-b1f4-7e3b3eb00e5e/download/gtfs_bar.zip',
  mobiave: 'https://map.mobility.ubiwhere.com/dataset/fe6015e4-86c7-437a-8d31-10759fe21a1d/resource/7ac67ef8-015c-42e8-9546-f6f0be956270/download/gtfs_vnf.zip',
  mobiave_famalicao: 'https://map.mobility.ubiwhere.com/dataset/fe6015e4-86c7-437a-8d31-10759fe21a1d/resource/7ac67ef8-015c-42e8-9546-f6f0be956270/download/gtfs_vnf.zip',
  smtuc: 'https://files.mobilitydatabase.org/mdb-2992/latest.zip',
  smtuc_coimbra: 'https://files.mobilitydatabase.org/mdb-2992/latest.zip',
  vamus: 'https://files.mobilitydatabase.org/tld-4315/latest.zip',
  vamus_algarve: 'https://files.mobilitydatabase.org/tld-4315/latest.zip',
  proximo_faro: 'https://files.mobilitydatabase.org/tld-4321/latest.zip',
  giro: 'https://files.mobilitydatabase.org/tld-4320/latest.zip',
  giro_albufeira: 'https://files.mobilitydatabase.org/tld-4320/latest.zip',
  sobe_desce_tavira: 'https://files.mobilitydatabase.org/tld-4322/latest.zip',
  sobe_e_desce_tavira: 'https://files.mobilitydatabase.org/tld-4322/latest.zip',
  horarios_funchal: 'https://www.horariosdofunchal.pt/googletransit.zip',
  siga_rodoeste: 'https://gtfs.tiim.pt/rede-siga/rede-siga-gtfs.zip',
  cam_madeira: 'https://gtfs.tiim.pt/rede-siga/rede-siga-gtfs.zip',
  'mdb-1272': 'https://files.mobilitydatabase.org/mdb-1272/latest.zip',
  'tld-4257': 'https://files.mobilitydatabase.org/tld-4257/latest.zip',
  'tld-4316': 'https://files.mobilitydatabase.org/tld-4316/latest.zip',
  'tld-4317': 'https://files.mobilitydatabase.org/tld-4317/latest.zip',
  'tld-4318': 'https://files.mobilitydatabase.org/tld-4318/latest.zip',
  'tld-4319': 'https://files.mobilitydatabase.org/tld-4319/latest.zip',
  'tld-7825': 'https://files.mobilitydatabase.org/tld-7825/latest.zip',
  'tld-7876': 'https://files.mobilitydatabase.org/tld-7876/latest.zip',
  'tld-7877': 'https://files.mobilitydatabase.org/tld-7877/latest.zip',
  flixbus_pt: 'https://gtfs.gis.flix.tech/gtfs_generic_eu.zip',
  sit_coimbra: 'https://gtfs.itbusway.eu/GTFS_SIT_Metropolitano.zip',
  azoresbus: 'https://azb.elevensystems.pt/api',
  farias_faial: 'https://www.farias.pt/network-and-schedules',
  utc_pico: 'https://www.utcpico.pt/Schedule',
  tsm_santa_maria: 'https://transportesdesantamaria.com/Schedule',
  mobi_vdl: 'https://mobiviseudaolafoes.pt/Schedule',
  toma_caldas: 'https://www.mcr.pt/viver/toma',
  trevo_evora: 'https://www.trevo.com.pt/',
  rodalentejo: 'https://www.rodalentejo.pt/',
  meio_tejo: 'https://www.meiomt.pt/',
  barraqueiro_oeste_linhas: 'https://barraqueiro-oeste.pt/horarios-em-pdf/',
  boa_viagem: 'https://boa-viagem.pt/horarios-em-pdf/',
  ribatejana: 'https://ribatejana.pt/horarios-em-pdf/',
  rodoviaria_oeste: 'https://rodoviariadooeste.pt/',
  tuviana: 'https://www.cm-viana-castelo.pt/',
  tac: 'https://www.rodalentejo.pt/',
  sabugal: 'https://www.carreirasabugal.pt/Schedule',
  transdev_beira_baixa: 'https://www.transdev.pt/horarios/beira-baixa',
  transdev_beiras: 'https://www.transdev.pt/horarios/beiras-serra-estrela',
  transdev_douro: 'https://www.transdev.pt/horarios/douro',
  transdev_alto_minho: 'https://www.transdev.pt/horarios/alto-minho',
  alto_minho: 'https://www.cim-altominho.pt/pt/transportes-publicos/',
  mobiazores: 'https://www.mobiazores.pt/',
  sao_jorge: 'https://rumoanatureza.pt/carreiras-2/',
  flores_utc: 'https://utc.pt/horario-flores/',
  gouveia_estrelinha: 'https://www.cm-gouveia.pt/transportes-urbanos/',
  leziria: 'https://www.rodoleziria.pt/',
  stub_braganca: 'https://bus.cm-braganca.pt/',
  smat_portalegre: 'https://www.cm-portalegre.pt/municipes/servicos-municipalizados/transportes/horarios/',
  sines_urbano: 'https://www.sines.pt/pages/639',
  elvas_urbano: 'https://cm-elvas.pt/informacao/servico-urbano-de-transporte-flexivel-autocarro-urbano/',
  urbanas_beja: 'https://www.urbanasbeja.pt/',
  guarda: 'https://transportes.mun-guarda.pt/Horarios',
  covilha: 'https://covilhamobilidade.pt/Schedule',
  lamego: 'https://valedoavelamego.pt/Schedule',
  mobicab: 'https://mobicab.pt/horarios/',
  urbanos_vila_real: 'https://www.urbanosvilareal.pt/pt/horarios-pdf/',
  aveirobus: 'https://www.aveirobus.pt/circuito-urbano',
  muv_viseu: 'https://www.cm-viseu.pt/pt/areas-servicos/mobilidade-urbana-estacionamento/tarifarios-e-horarios/',
  tumg: 'https://www.tumg.pt/',
  tus_sjm: 'https://www.cm-sjm.pt/pt/transportes-urbanos',
  tupr_regua: 'https://www.cm-pesoregua.pt/municipio/transportes-urbanos',
  vaievem_seia: 'https://cm-seia.pt/viver/mobilidade/vaievem/',
  anadiasim: 'https://www.cm-anadia.pt/pages/627',
  vieiramob: 'https://vieiramob.pt/mapas/',
  nonio_alcacer: 'https://cm-alcacerdosal.pt/loja-do-municipe/nonio/',
  trancoso_sim: 'https://www.cm-trancoso.pt/municipio/transportes-trancoso-sim/',
  transfer_golega: 'https://www.cm-golega.pt/apoio-ao-municipe/horario-do-transfer',
  atlanticoline: 'https://www.atlanticoline.pt/',
  pdl_minibus: 'https://www.cm-pontadelgada.pt/municipe/transportes-e-mobilidade/mini-bus',
  atf_fundao: 'https://atf.pt/horarios/',
  sintra_434: 'https://www.sintra434.com/pt',
  flexibus_almada: 'https://www.wemob.pt/flexibus',
  nisa_social: 'https://www.cm-nisa.pt/index.php/areas-atividades/acaosocial/nisa-transporte-social',
  moura_urbano: 'https://www.cm-moura.pt/',
  montemor_urbano: 'https://www.rodalentejo.pt/',
  barcos_algarve: 'https://www.rioguadiana.net/',
  barco_figueira: 'https://www.cm-figfoz.pt/',
  tua_casa_arruda: 'https://www.cm-arruda.pt/',
  moimenta_sim: 'https://www.transdev.pt/',
  armamar_sim: 'https://www.transdev.pt/',
  tarouca_municipal: 'https://www.cm-tarouca.pt/pages/308',
  melgaco_municipal: 'https://www.cm-melgaco.pt/',
  busway_aveiro: 'https://gtfs.itbusway.eu/GTFS_CIRA.zip',
  flaviamobil: 'https://go.tmlmobilidade.pt/hub/api/v1/QCY2N/plans/gtfs',
  cim_ttm: 'https://transporte-regular.cim-ttm.pt/MobilityHub.Api/api/Gtfs',
  tamega_sousa: 'https://transportes.cimtamegaesousa.pt/Servico/services/consultas.svc/Feed/OpenGTFS',
};

// Fontes concretas de telemetria em tempo real (URL/API real) ou "não integrado"
export const CONCRETE_REALTIME_SOURCES: Record<string, string> = {
  carris_metropolitana: 'https://api.carrismetropolitana.pt/v2',
  stcp: 'https://api.stcp.pt:8443/v1/real',
  unir: 'https://paragens.amp.pt/geoserver/paragens/ows',
  metro_lisboa: 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions',
  tub_braga: 'https://mobibus-gateway.fleetaware.pt/gtfs-rt/feed/',
  mobicascais: 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions',
  fertagus: 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions',
  transtejo_soflusa: 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions',
  horarios_funchal: 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions',
  cam_madeira: 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions',
  siga_rodoeste: 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions',
  smtuc: 'https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles',
  azoresbus: 'https://azb.elevensystems.pt/api/locations',
  mobicab: 'https://mcb.elevensystems.pt/api/locations',
  cp: 'https://www.cp.pt (quadro da estação, só atrasos)',
};

/**
 * 1. "Testar ligação" faz download do ficheiro GTFS (.zip) e confirma que é um GTFS válido.
 */
export async function testFeedConnection(feedId: string, customUrl?: string): Promise<TestResult> {
  const targetUrl = customUrl || DIRECT_GTFS_ZIP_URLS[feedId] || '';
  if (!targetUrl || !targetUrl.startsWith('http')) {
    const res: TestResult = {
      tested_at: new Date().toISOString(),
      success: false,
      valid_gtfs: false,
      message: 'URL inválido ou inexistente para teste.',
    };
    testResultsMap.set(feedId, res);
    return res;
  }

  const startTime = Date.now();
  try {
    const resp = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'PAROU-Coverage-Tester/1.0 (Linux; x86_64)',
        'Accept': 'application/zip, application/octet-stream, */*',
      },
      signal: AbortSignal.timeout(30000), // 30s timeout
    });

    const durationMs = Date.now() - startTime;
    const httpStatus = resp.status;

    if (!resp.ok) {
      const res: TestResult = {
        tested_at: new Date().toISOString(),
        success: false,
        valid_gtfs: false,
        http_status: httpStatus,
        duration_ms: durationMs,
        message: `Falha no download: HTTP ${httpStatus} ${resp.statusText || 'Erro no servidor'}`,
      };
      testResultsMap.set(feedId, res);
      logFetch({
        feed_id: feedId,
        url: targetUrl,
        http_status: httpStatus,
        bytes: 0,
        duration_ms: durationMs,
        timestamp: res.tested_at,
        message: res.message,
      });
      return res;
    }

    // Inspeciona os ficheiros contidos no ZIP via streaming direto para disco
    const tempPath = `/tmp/test_feed_${feedId.replace(/[^a-z0-9]/g, '_')}_${Date.now()}.zip`;
    if (!resp.body) {
      throw new Error('Corpo de resposta HTTP vazio');
    }

    const fileStream = fs.createWriteStream(tempPath);
    await pipeline(Readable.fromWeb(resp.body as any), fileStream);

    const stat = fs.statSync(tempPath);
    const bytes = stat.size;

    // Confirma cabeçalho ZIP a partir do disco: PK\x03\x04
    const fd = fs.openSync(tempPath, 'r');
    const headerBuf = Buffer.alloc(4);
    fs.readSync(fd, headerBuf, 0, 4, 0);
    fs.closeSync(fd);

    if (bytes < 4 || headerBuf[0] !== 0x50 || headerBuf[1] !== 0x4B) {
      try { fs.unlinkSync(tempPath); } catch {}
      const res: TestResult = {
        tested_at: new Date().toISOString(),
        success: false,
        valid_gtfs: false,
        http_status: httpStatus,
        bytes,
        duration_ms: durationMs,
        message: `Ficheiro descarregado (${bytes} bytes) não é um arquivo .zip válido.`,
      };
      testResultsMap.set(feedId, res);
      logFetch({
        feed_id: feedId,
        url: targetUrl,
        http_status: httpStatus,
        bytes,
        duration_ms: durationMs,
        timestamp: res.tested_at,
        message: res.message,
      });
      return res;
    }

    let filesFound: string[] = [];
    try {
      const { stdout } = await execAsync(`unzip -Z1 "${tempPath}"`, { timeout: 10000 });
      filesFound = stdout.split('\n').map((s) => s.trim().replace(/^.*[/\\]/, '')).filter(Boolean);
    } catch {
      let textStr = '';
      try {
        const handle = await fs.promises.open(tempPath, 'r');
        const chunk = Buffer.alloc(65536);
        const { bytesRead } = await handle.read(chunk, 0, 65536, 0);
        await handle.close();
        textStr = chunk.subarray(0, bytesRead).toString('utf-8');
      } catch {}
      const potential = ['agency.txt', 'routes.txt', 'stops.txt', 'trips.txt', 'stop_times.txt', 'calendar.txt', 'calendar_dates.txt'];
      filesFound = potential.filter((p) => textStr.includes(p));
    } finally {
      try {
        await fs.promises.unlink(tempPath);
      } catch {}
    }

    const standardGtfsFiles = ['agency.txt', 'routes.txt', 'stops.txt', 'trips.txt', 'stop_times.txt', 'calendar.txt', 'calendar_dates.txt'];
    const matchedGtfs = filesFound.filter((f) => standardGtfsFiles.includes(f.toLowerCase()));
    const isValidGtfs = matchedGtfs.length >= 2 || filesFound.some((f) => f.toLowerCase() === 'stops.txt' || f.toLowerCase() === 'routes.txt');

    const sizeMb = (bytes / (1024 * 1024)).toFixed(2);
    const sizeKb = Math.round(bytes / 1024);
    const sizeDisplay = bytes >= 1024 * 1024 ? `${sizeMb} MB` : `${sizeKb} KB`;

    const res: TestResult = {
      tested_at: new Date().toISOString(),
      success: isValidGtfs,
      valid_gtfs: isValidGtfs,
      http_status: httpStatus,
      bytes,
      duration_ms: durationMs,
      files_found: matchedGtfs.length > 0 ? matchedGtfs : filesFound.slice(0, 10),
      message: isValidGtfs
        ? `GTFS válido (${sizeDisplay}, ${durationMs}ms): ${matchedGtfs.join(', ')}`
        : `Arquivo .zip descarregado (${sizeDisplay}) mas sem tabelas GTFS essenciais.`,
    };

    testResultsMap.set(feedId, res);
    logFetch({
      feed_id: feedId,
      url: targetUrl,
      http_status: httpStatus,
      bytes,
      duration_ms: durationMs,
      timestamp: res.tested_at,
      message: res.message,
    });
    return res;
  } catch (err: any) {
    const durationMs = Date.now() - startTime;
    const res: TestResult = {
      tested_at: new Date().toISOString(),
      success: false,
      valid_gtfs: false,
      duration_ms: durationMs,
      message: `Erro na ligação: ${err.message || 'Falha de rede ou timeout'}`,
    };
    testResultsMap.set(feedId, res);
    logFetch({
      feed_id: feedId,
      url: targetUrl,
      http_status: 0,
      bytes: 0,
      duration_ms: durationMs,
      timestamp: res.tested_at,
      message: res.message,
      error_details: err.message,
    });
    return res;
  }
}

/** Entradas antigas do catálogo que repetem um operador com outra entrada (só estas podem sair da lista; um operador
 *  que deixe de ter dados continua a aparecer, com o erro) */
export const ENTRADAS_ANTIGAS = new Set(['mobicascais', 'tut_torres_vedras', 'mobiave_famalicao', 'smtuc_coimbra', 'vamus_algarve', 'sobe_e_desce_tavira', 'giro_albufeira']);
/** Alias antigo sem paragens nem viagens: a lista pública mostra só o operador que tem dados. */
export function eAliasAntigoVazio(f: { id: string; lines_count?: number; stops_count?: number; trips_count?: number }): boolean {
  return ENTRADAS_ANTIGAS.has(f.id) && !(Number(f.lines_count) > 0) && !(Number(f.stops_count) > 0) && !(Number(f.trips_count) > 0);
}
const viagensCache = new Map<string, { n: number; em: number }>();
/** Viagens de um feed de horários (cmh, unirh), contadas na base uma vez por hora */
function viagensDoFeed(feed: string): number {
  const c = viagensCache.get(feed);
  if (c && Date.now() - c.em < 3_600_000) return c.n;
  let n = 0;
  try { n = Number((getDatabase().prepare('SELECT COUNT(*) AS n FROM trips WHERE feed_id = ?').get(feed) as { n?: number } | undefined)?.n || 0); } catch { n = 0; }
  viagensCache.set(feed, { n, em: Date.now() });
  return n;
}

export function getCoverageReport(): CoverageReport {
  const rawFeeds = getAllFeeds();
  const calendarBounds = getFeedCalendarBounds();
  const manifestFeeds = getManifestFeedsMap();

  // Data atual em Portugal (agency_timezone Europe/Lisbon)
  const todayLisbon = DateTime.now().setZone('Europe/Lisbon').toISODate() || new Date().toISOString().slice(0, 10);
  const todayClean = todayLisbon.replace(/-/g, '');

  const feeds: FeedItem[] = rawFeeds.map((f) => {
    let status = f.status;
    let progress = f.progress || '';
    let lastError = f.last_error;

    // 1. URL direto do ficheiro GTFS (.zip)
    const directZipUrl = DIRECT_GTFS_ZIP_URLS[f.id] || (f.url && f.url.endsWith('.zip') ? f.url : (f.latest_url || f.url));

    // 2. Validade: prioridade máxima à validade (valid_until) do manifest.json do parou-dados (Regra 5)
    const mFeed = manifestFeeds.get(f.id)
      || manifestFeeds.get(f.id.replace(/_/g, '-'))
      || manifestFeeds.get(f.id.replace(/-/g, '_'));

    const bounds = calendarBounds.get(f.id);
    const boundsH = f.id === 'carris_metropolitana' ? calendarBounds.get('cmh') : f.id === 'unir' ? calendarBounds.get('unirh') : undefined;
    const validFrom = mFeed?.valid_from || bounds?.firstDay || boundsH?.firstDay || f.valid_from || undefined;
    let validUntil = mFeed?.valid_until || bounds?.lastDay || boundsH?.lastDay || f.valid_until || undefined;

    // Fallbacks para operadores cuja validade expirada está documentada
    if (!validUntil && f.id === 'tuba_barcelos') validUntil = '2024-12-31';
    if (!validUntil && (f.id === 'mobiave' || f.id === 'mobiave_famalicao')) validUntil = '2025-12-31';

    if (mFeed?.last_error && !lastError) {
      lastError = mFeed.last_error;
    }

    const linesCount = mFeed?.lines ?? f.lines_count;
    const stopsCount = mFeed?.stops ?? f.stops_count;
    // Carris Metropolitana e UNIR: as viagens estão nos horários à parte (cmh, unirh)
    const feedHorarios = f.id === 'carris_metropolitana' ? 'cmh' : f.id === 'unir' ? 'unirh' : '';
    const tripsCount = feedHorarios ? (viagensDoFeed(feedHorarios) || (mFeed?.trips ?? f.trips_count)) : (mFeed?.trips ?? f.trips_count);

    // 3. Aviso "Desatualizado" quando a validade (último dia com serviço) já passou - aplica-se a qualquer feed
    const validUntilClean = validUntil ? validUntil.replace(/\D/g, '').slice(0, 8) : '';
    const isExpired = Boolean(validUntilClean && validUntilClean < todayClean);

    // 4. Tempo real: fonte concreta (URL/API) ou "não integrado"
    const concreteRealtime = CONCRETE_REALTIME_SOURCES[f.id] || (f.feed_type === 'gtfs_rt' && f.url ? f.url : 'não integrado');

    // Estado da importação real
    if (linesCount > 0 && stopsCount > 0) {
      if (isExpired) {
        status = 'Desatualizado' as any;
        progress = 'horário desatualizado';
      } else {
        status = 'OK';
        progress = progress || 'Importado com sucesso';
      }
    } else {
      if (f.status === 'SEM DADOS') {
        // O operador publicou o ficheiro vazio: não é um erro, só ainda não há dados
        status = 'SEM DADOS' as any;
      } else if (f.status === 'ERROR' || lastError) {
        status = 'ERROR';
      } else if (f.status === 'queued' || f.status === 'downloading' || f.status === 'parsing' || f.status === 'A aguardar') {
        status = f.status;
      } else {
        status = 'SEM DADOS' as any;
        progress = progress || 'Sem viagens ou paragens importadas';
      }
    }

    return {
      ...f,
      lines_count: linesCount,
      stops_count: stopsCount,
      trips_count: tripsCount,
      url: directZipUrl,
      valid_from: validFrom,
      valid_until: validUntil,
      is_expired: isExpired,
      realtime_entities: concreteRealtime,
      realtime_source: concreteRealtime,
      status,
      progress,
      last_error: lastError,
      last_test: testResultsMap.get(f.id),
    };
  });

  // Entradas antigas do catálogo, vazias, do mesmo operador de outra que tem dados (mobicascais / mdb-1272,
  // smtuc_coimbra / smtuc, sobe_e_desce_tavira / sobe_desce_tavira…): saem da lista
  const semAcento = (x: string) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const palavras = (x: string) => semAcento(x).split(/[^a-z0-9]+/).filter(Boolean);
  const chaveId = (x: string) => palavras(x).filter((w) => !['e', 'de', 'do', 'da'].includes(w)).join('');
  const comDados = feeds.filter((f) => f.lines_count > 0);
  const repetida = (f: FeedItem) => {
    if (f.lines_count > 0 || !ENTRADAS_ANTIGAS.has(f.id)) return false;
    const marca = palavras(f.id)[0] || '';
    return comDados.some((o) => o.id !== f.id && (
      (marca.length >= 3 && palavras(o.operator_name).includes(marca)) ||
      (chaveId(o.id).length >= 4 && chaveId(f.id).length >= 4 && (chaveId(f.id).startsWith(chaveId(o.id)) || chaveId(o.id).startsWith(chaveId(f.id))))));
  };
  for (let i = feeds.length - 1; i >= 0; i--) if (repetida(feeds[i])) feeds.splice(i, 1);

  // 5. Os totais do topo contam estes estados reais
  const okFeeds = feeds.filter((f) => f.lines_count > 0 && f.status !== 'ERROR');
  const expiredFeeds = feeds.filter((f) => f.is_expired);
  const realtimeFeeds = feeds.filter((f) => f.realtime_source && f.realtime_source !== 'não integrado');
  const errorFeeds = feeds.filter((f) => f.status === 'ERROR' || f.status === 'falhou');

  const totals = {
    totalFeeds: feeds.length,
    totalLines: feeds.reduce((acc, f) => acc + (f.lines_count || 0), 0),
    totalStops: feeds.reduce((acc, f) => acc + (f.stops_count || 0), 0),
    totalTrips: feeds.reduce((acc, f) => acc + (f.trips_count || 0), 0),
    activeRealtimeCount: realtimeFeeds.length,
    errorCount: errorFeeds.length,
    expiredCount: expiredFeeds.length,
    okCount: okFeeds.length,
  };

  // Map of feeds by normalized name or id for checklist matching
  const feedMapByName = new Map<string, FeedItem>();
  for (const f of feeds) {
    feedMapByName.set(f.operator_name.toLowerCase(), f);
    feedMapByName.set(f.id.toLowerCase(), f);
  }

  // Build Expected Networks Checklist com estado real
  const checklist: NetworkChecklistItem[] = [];

  for (const exp of EXPECTED_NETWORKS) {
    let matched = feedMapByName.get(exp.name.toLowerCase()) || feedMapByName.get(exp.defaultSeedId.toLowerCase());
    if (!matched) {
      for (const [key, f] of feedMapByName.entries()) {
        if (key.includes(exp.name.toLowerCase()) || exp.name.toLowerCase().includes(key)) {
          matched = f;
          break;
        }
      }
    }

    const isCovered = Boolean(matched && (matched.lines_count > 0 || matched.stops_count > 0) && matched.status !== 'ERROR');
    let details = 'Sem dados na base de dados';
    if (matched) {
      const datesStr = matched.valid_from && matched.valid_until 
        ? `${matched.valid_from} até ${matched.valid_until}` 
        : (matched.valid_until || 'validade não declarada');
      const rtStr = matched.realtime_source && matched.realtime_source !== 'não integrado' 
        ? `Tempo real: ${matched.realtime_source}` 
        : 'Tempo real: não integrado';
      
      if (matched.is_expired) {
        details = `Aviso: horário desatualizado (${datesStr}) — ${matched.lines_count} carreiras, ${matched.stops_count} paragens, ${matched.trips_count} viagens. ${rtStr}`;
      } else if (matched.lines_count > 0 || matched.stops_count > 0) {
        details = `${matched.lines_count} carreiras, ${matched.stops_count} paragens, ${matched.trips_count} viagens. Validade: ${datesStr}. ${rtStr}`;
      } else {
        details = matched.last_error || matched.progress || 'Sem rotas importadas na base de dados';
      }
    }

    checklist.push({
      name: exp.name,
      mode: exp.mode,
      isCovered,
      status: matched ? (matched.is_expired ? 'Desatualizado' : matched.status) : 'NOT_CONFIGURED',
      feedId: matched?.id,
      details,
    });
  }

  const workerProgress = getAppState<any>('worker_progress');
  const isRunning = isIngestionRunning();
  const dadosProntos = getEstadoDadosProntos();

  return {
    totals,
    feeds,
    checklist,
    lastSync: new Date().toISOString(),
    dataset_built_at: dadosProntos.dataset_built_at,
    loadingStatus: dadosProntos,
    ingestion: {
      isRunning: isRunning || dadosProntos.isLoading,
      workerProgress: {
        ...(workerProgress || {}),
        ...dadosProntos,
        dataset_built_at: dadosProntos.dataset_built_at,
      },
    },
  };
}
