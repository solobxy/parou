import { obterIndice, NOME_REGIAO, modoDoTipo } from './src/server/seo/indice';
import express, { Request, Response, NextFunction } from 'express';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { DateTime } from 'luxon';
import dotenv from 'dotenv';
import {
  classifyOccurrenceText,
  extractLocationFromText,
  identifyOperatorFromText,
  detectDuplicateOccurrence,
  summarizeOccurrenceText,
  analyzeOccurrenceAllInOne,
} from './src/server/deterministicNlpEngine';
import { INITIAL_TRANSIT_CATALOG } from './src/data/nationalTransitCatalog';
import { corDaLinha } from './src/data/coresOperadores';
import { TransitCatalogEntry } from './src/types/catalog';
import { searchNormalizedTransit, TRANSIT_SOURCE_REGISTRY, getServiceById } from './src/server/transitEngine';
import { 
  aggregateNationalTransitServices, 
  getNationalServiceById 
} from './src/server/transitAggregatorEngine';
import { LinesEngine, idDaLinhaCp } from './src/server/linesEngine';
import { registarRotasDadosUtilizador } from './src/server/dadosUtilizador';
import { registarRotasComunidade, importarOcorrenciasPublicas, resolverOcorrenciasPublicasAusentes } from './src/server/comunidade/rotas';
import { dentroDoLimite, ipDe } from './src/server/limites';
import { registarRobos } from './src/server/robos';
import { caminhoAPe } from './src/server/caminhoAPe';
import { memoComJuncao } from './src/server/memoJuncao';
import { registarSeguranca, registarEvento } from './src/server/registoSeguranca';
import { registarCspScripts } from './src/server/cspScripts';
import { registarTravaoRaspagem } from './src/server/travaoRaspagem';
import { registarRotasEstatisticas } from './src/server/estatisticas';
import { registarRotasAvaliacoes } from './src/server/avaliacoes';
import { registarRotasPush } from './src/server/avisosPush';
import { registarRotasPartilha } from './src/server/partilhaViagem';
import { registarRotasAutocarroEmFalta } from './src/server/autocarroEmFalta';
import { registarRotasComprovativo, registarPaginaComprovativo } from './src/server/comprovativoAtraso';
import { planearPorOperador, planearViagem, PlaneadorAPreparar } from './src/server/planeador';
import { registarProcura } from './src/server/procuraPlaneador';
import { registarPaginasSeo, registarPrefixosIdioma } from './src/server/seo/paginas';
import { paginaDaApp } from './src/server/seo/spa';
import { comFiabilidade } from './src/server/fiabilidade';
import { registarIndexNow } from './src/server/seo/indexnow';
import { iniciarFogos, obterIncidentes } from './src/server/fogosEngine';
import { getAllFeeds, logFetch, reloadDatabaseConnection, getSentidoParagem } from './src/server/db/gtfsDatabase';
import { eAliasAntigoVazio } from './src/server/coverageService';
import { iniciarMoradas } from './src/server/moradasDescarga';
import { iniciarDadosProntos, getEstadoDadosProntos, isDadosProntosPronto, atualizarDados, getManifestFeedsMap, zonaDoPonto } from './src/server/dadosProntos';
import { iniciarMedicaoAtrasos } from './src/server/atrasosMedidos';
import { iniciarCoberturaGps } from './src/server/coberturaGps';
import { iniciarArquivoHorarios } from './src/server/horariosArquivo';
import { iniciarRelatorios } from './src/server/relatorios';
import {
  getMasterSourceRegistry,
  syncAllOfficialGtfs,
  syncCarrisMetropolitanaApi
} from './src/server/gtfsStreamEngine';
import { 
  getDiscoveredOperators, 
  getDiscoveredSources, 
  runNationalSourceDiscovery, 
  getNationalAggregatorDiagnosticReport 
} from './src/server/sourceDiscoveryEngine';
import { 
  getTmlAgencies, 
  getTmlLines, 
  getTmlAlerts, 
  getTmlVehiclesAudited, 
  getLatestDiagnosticReport,
  getUnirDiagnosticReport
} from './src/server/tmlGoHubService';
import { getStcpLiveVehicles } from './src/server/portoOpenDataService';
import { 
  getCentralAlerts, 
  getCentralAlertsDiagnostic, 
  runCentralAlertsSync,
  saudeDasFontes,
  ultimaSincronizacao,
  incrementNotificationCounter 
} from './src/server/centralAlertsEngine';
import { RealtimeEngine } from './src/server/realtimeEngine';
import { estadoFontesLive } from './src/server/estadoFonteLive';
import { obterAlertas, aquecerAlertas, obterCamadasMapa, candidatosPush } from './src/server/alertasEngine';
import {
  getNearbyTransitData,
  searchDestinationSuggestions,
  cacheControlDestinos,
} from './src/server/pertoEngine';
import { minutosAte } from './src/utils/minutos';

dotenv.config();
// Enforce DISABLE_HMR in AI Studio runtime to disable WebSocket HMR
process.env.DISABLE_HMR = 'true';

const app = express();
app.disable('x-powered-by');
// Contagem diária das visitas dos robôs de pesquisa e de IA (só números; ver src/server/robos.ts)
registarRobos(app);
// «//» no caminho (/en//paragens/…): 301 para o endereço certo, em vez de um 302 que acabava num 404
app.use((req: Request, res: Response, next: NextFunction) => {
  const i = req.url.indexOf('?');
  const caminho = i < 0 ? req.url : req.url.slice(0, i);
  if ((req.method === 'GET' || req.method === 'HEAD') && /\/\/|\\/.test(caminho)) {
    return res.redirect(301, caminho.replace(/\\/g, '/').replace(/\/{2,}/g, '/') + (i < 0 ? '' : req.url.slice(i)));
  }
  next();
});
app.use(compression());
// Ninguém pode meter a PAROU dentro de outro site (proteção contra cliques enganadores)
const CSP_BASE = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', CSP_BASE);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=()');
  next();
});
// Os erros internos nunca mostram a mensagem técnica ao visitante (caminhos, SQL, versões): fica só no registo do servidor
app.use((_req: Request, res: Response, next: NextFunction) => {
  const json = res.json.bind(res);
  res.json = ((corpo?: any) => {
    if (res.statusCode >= 500 && corpo && typeof corpo === 'object' && !Array.isArray(corpo) && ('details' in corpo || ('message' in corpo && 'error' in corpo))) {
      const { details, message, ...resto } = corpo;
      const tecnico = details || message;
      if (tecnico) console.warn(`[Erro ${res.statusCode}] ${String(tecnico).slice(0, 200)}`);
      corpo = resto;
    }
    return json(corpo);
  }) as typeof res.json;
  next();
});
// Registo de segurança: só eventos suspeitos, sem dados pessoais legíveis (ver src/server/registoSeguranca.ts)
registarSeguranca(app);
// Política de scripts (começa em modo de teste: só avisa; ver src/server/cspScripts.ts)
registarCspScripts(app, CSP_BASE);
// Travão à cópia automática das páginas de paragens e linhas (robôs com um IP novo em cada página; ver travaoRaspagem.ts)
registarTravaoRaspagem(app);
// Parâmetros repetidos (?q=a&q=b) ou aninhados (?q[a]=1) deixavam de ser texto e partiam as rotas:
// fica sempre o primeiro valor, e só se for texto.
app.use((req: Request, _res: Response, next: NextFunction) => {
  const q = req.query as Record<string, unknown>;
  for (const k of Object.keys(q)) {
    const v = q[k];
    if (typeof v === 'string') continue;
    q[k] = Array.isArray(v) && typeof v[0] === 'string' ? v[0] : '';
  }
  next();
});
// Versões noutras línguas das páginas públicas: /en/…, /de/…, /fr/… (ver src/server/seo/paginas.ts)
registarPrefixosIdioma(app);
app.use(express.json({ limit: '2mb' }));

// Proteção contra abusos (robôs a pedir sem parar ou uma app com um erro em ciclo): limite
// generoso por endereço IP. Nas redes móveis muitas pessoas partilham o mesmo IP, por isso
// o limite é alto; uma pessoa normal faz umas dezenas de pedidos por minuto.
const LIMITE_POR_MINUTO = Number(process.env.PAROU_LIMITE_API || 1500);
const contagemIp = new Map<string, number>();
let janelaIp = Date.now();
const avisadosIp = new Set<string>();
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const agora = Date.now();
  if (agora - janelaIp > 60_000) { contagemIp.clear(); avisadosIp.clear(); janelaIp = agora; }
  const remoto = req.socket.remoteAddress || '';
  const local = remoto === '127.0.0.1' || remoto === '::1' || remoto === '::ffff:127.0.0.1';
  const ip = (local ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || remoto;
  const n = (contagemIp.get(ip) || 0) + 1;
  contagemIp.set(ip, n);
  if (n > LIMITE_POR_MINUTO) {
    if (!avisadosIp.has(ip)) { avisadosIp.add(ip); console.warn(`[Limite] Demasiados pedidos de ${ip.replace(/\d+$/, 'x')}`); }
    res.setHeader('Retry-After', '30');
    return res.status(429).json({ erro: 'Demasiados pedidos. Tenta daqui a pouco.' });
  }
  next();
});

// Rotas de administração e diagnóstico: só com a chave de administração (ver /etc/parou.env).
// Sem chave configurada ficam todas fechadas. A chave vem só no cabeçalho x-parou-admin (em ?chave= deixou de valer, 25/11/2026).
// Guarda-se no servidor só o resumo SHA-256 da chave (PAROU_ADMIN_HASH), nunca a chave em si.
const CHAVE_ADMIN = String(process.env.PAROU_ADMIN_TOKEN || '').trim();
const RESUMO_ADMIN = String(process.env.PAROU_ADMIN_HASH || '').trim().toLowerCase();
// Atenção: o Express aceita maiúsculas nos endereços (/Api/Coverage/Logs abre a mesma rota) e responde a HEAD como a GET.
// Por isso a lista vale para qualquer método e ignora maiúsculas; e cada rota leva também o próprio "exigirAdmin".
const ROTAS_ADMIN: RegExp[] = [
  /^\/api\/(public-sources\/sync|transit-catalog\/probe|transit\/discovery\/sync|central-alerts\/sync|coverage\/.+|feeds\/.+)\/?$/i,
  /^\/api\/(estatisticas\/resumo|transit\/diagnostic\/national|transit\/tml\/diagnostic|transit\/tml\/unir-diagnostic|central-alerts\/diagnostic|transit\/audit\/availability)\/?$/i,
  /^\/debug(\/.*)?$/i,
];
function pedidoDeAdmin(req: Request): boolean {
  // Só no cabeçalho: no endereço (?chave=…) a chave ficava guardada em históricos, registos e no "Referer" de outros sites
  const dada = String(req.headers['x-parou-admin'] || '');
  if (dada.length < 16) return false;
  const resumoDado = crypto.createHash('sha256').update(dada).digest('hex');
  const esperado = RESUMO_ADMIN.length === 64
    ? RESUMO_ADMIN
    : CHAVE_ADMIN.length >= 16 ? crypto.createHash('sha256').update(CHAVE_ADMIN).digest('hex') : '';
  if (!esperado) return false;
  return crypto.timingSafeEqual(Buffer.from(resumoDado), Buffer.from(esperado));
}
function recusarSemAdmin(req: Request, res: Response) {
  // Com chave errada é alguém a tentar entrar (grave); sem chave é só um robô a passar (ruído normal da internet)
  registarEvento(String(req.headers['x-parou-admin'] || req.query.chave || '') ? 'chave_errada' : 'admin_negado', 403, req);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(403).json({ erro: 'Só para administração.' });
}
app.use((req: Request, res: Response, next: NextFunction) => {
  const protegida = ROTAS_ADMIN.some((re) => re.test(req.path));
  if (!protegida || pedidoDeAdmin(req)) return next();
  return recusarSemAdmin(req, res);
});
/** Segunda fechadura: vai em cada rota de administração, para não depender só da lista acima */
const exigirAdmin = (req: Request, res: Response, next: NextFunction) => (pedidoDeAdmin(req) ? next() : recusarSemAdmin(req, res));
// IndexNow (Bing e outros): avisa das páginas novas quando o parou.pt já aponta para aqui
registarIndexNow(app);
// Cópia de segurança dos favoritos de cada telemóvel (ver src/server/dadosUtilizador.ts)
registarRotasDadosUtilizador(app);
// Contas, favoritos na conta, ocorrências da comunidade e reclamações (antes estavam no Firebase)
registarRotasComunidade(app, {
  eAdmin: pedidoDeAdmin,
  // Para o painel do WhatsApp: poucos avisos, os que valem mesmo um post (sem repetidos, os mais urgentes primeiro)
  avisosCanal: async () => {
    const vistos = new Set<string>();
    return (await candidatosPush({ canal: true }))
      .filter((c) => { const k = c.grupo || c.id; if (vistos.has(k)) return false; vistos.add(k); return true; })
      .sort((a, b) => Number(b.urgente) - Number(a.urgente) || Number(b.categoria === 'greve') - Number(a.categoria === 'greve'))
      .slice(0, 5);
  },
});
// Contagem anónima de utilizadores (só a administração vê os números)
registarRotasEstatisticas(app, { eAdmin: pedidoDeAdmin });
registarRotasAvaliacoes(app, { eAdmin: pedidoDeAdmin });
// Notificações push (greves, avisos de mau tempo, perturbações graves), mesmo com a app fechada
registarRotasPush(app);
registarRotasPartilha(app);
// «Autocarro não passou?»: só recebe avisos (POST), nunca os mostra
registarRotasAutocarroEmFalta(app);
// Comprovativo de atraso: a prova de quando o autocarro passou (calculada noutro processo), com página para mostrar
registarRotasComprovativo(app);
registarPaginaComprovativo(app);
// Páginas públicas para os motores de pesquisa: linhas, paragens, operadores, greves e sitemaps
registarPaginasSeo(app);
// App Android (Trusted Web Activity): prova ao Android que a app pt.parou.app é do parou.pt,
// para abrir em ecrã inteiro sem barra do browser. A chave de envio está aqui; a chave da
// Google Play (assinatura da app) junta-se pela variável ANDROID_SHA256_EXTRA (separadas por vírgula).
const SHA256_ANDROID = [
  '13:BD:79:AE:A8:96:4D:FF:FD:7E:D3:12:46:F5:59:3A:C6:5D:5F:65:90:9C:C0:CB:56:FD:FA:60:EE:DE:27:3B',
  ...String(process.env.ANDROID_SHA256_EXTRA || '').split(',').map((x) => x.trim()).filter(Boolean),
];
app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: 'pt.parou.app', sha256_cert_fingerprints: SHA256_ANDROID },
  }]);
});

// Erros do browser (sem dados pessoais): ficam no registo do servidor para serem corrigidos
let errosNaUltimaHora = 0;
setInterval(() => { errosNaUltimaHora = 0; }, 3600_000);
app.post('/api/erros', (req: Request, res: Response) => {
  try {
    if (errosNaUltimaHora++ < 300) {
      const corpo = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const limpo = (v: unknown, n: number) => String(v ?? '').replace(/[\r\n]+/g, ' ⏎ ').slice(0, n);
      console.warn(`[Erro no browser] ${limpo(corpo.tipo, 20)} | ${limpo(corpo.pagina, 80)} | ${limpo(corpo.mensagem, 300)} | ${limpo(corpo.extra, 600)} | ${limpo(corpo.ua, 120)}`);
    }
  } catch {}
  res.status(204).end();
});

// Incêndios e ocorrências da Proteção Civil (Fogos.pt): atualizados em segundo plano
iniciarFogos();
app.get('/api/incendios', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(obterIncidentes());
});

// ==========================================
// 0. HEALTH CHECK (Responde 200 de imediato para verificações de URL e probes Cloud Run)
// ==========================================
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).send('OK');
});
app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});

const cliPortIndex = process.argv.indexOf('--port');
const cliPort = cliPortIndex !== -1 ? parseInt(process.argv[cliPortIndex + 1], 10) : NaN;
const port = !isNaN(cliPort)
  ? cliPort
  : (process.env.PORT ? Number(process.env.PORT) : 3000);

// ==========================================
// 1. CLASSIFICAR OCORRÊNCIA POR CATEGORIA (Determinístico - Zero IA)
// ==========================================
// Texto livre vindo de qualquer pessoa: corta-se o tamanho e limita-se o ritmo (a análise é feita no servidor)
const ate = (v: unknown, n = 4000) => String(v ?? '').slice(0, n);
app.use('/api/ai', (req: Request, res: Response, next: NextFunction) => {
  if (!dentroDoLimite(`ai:${ipDe(req)}`, 120, 60_000)) return res.status(429).json({ error: 'Demasiados pedidos.' });
  next();
});
app.post('/api/ai/classify', (req: Request, res: Response) => {
  const title = ate(req.body?.title, 400), description = ate(req.body?.description);
  if (!title && !description) {
    return res.status(400).json({ error: 'Título ou descrição são obrigatórios.' });
  }
  const result = classifyOccurrenceText(title, description);
  return res.json(result);
});

// ==========================================
// 2. EXTRAIR CIDADE E LOCALIZAÇÃO ESPECÍFICA (Determinístico - Zero IA)
// ==========================================
app.post('/api/ai/extract-location', (req: Request, res: Response) => {
  const text = ate(req.body?.text);
  if (!text) {
    return res.status(400).json({ error: 'Texto para análise é obrigatório.' });
  }
  const result = extractLocationFromText(text);
  return res.json(result);
});

// ==========================================
// 3. IDENTIFICAR EMPRESA OU SERVIÇO AFETADO (Determinístico - Zero IA)
// ==========================================
app.post('/api/ai/identify-operator', (req: Request, res: Response) => {
  const text = ate(req.body?.text), location = req.body?.location === undefined ? undefined : ate(req.body.location, 300);
  if (!text) {
    return res.status(400).json({ error: 'Texto para análise é obrigatório.' });
  }
  const result = identifyOperatorFromText(text, location);
  return res.json(result);
});

// ==========================================
// 4. DETECTAR OCORRÊNCIAS DUPLICADAS (Determinístico - Zero IA)
// ==========================================
app.post('/api/ai/detect-duplicates', (req: Request, res: Response) => {
  const { newIncident } = req.body || {};
  const existingIncidents = Array.isArray(req.body?.existingIncidents) ? req.body.existingIncidents.slice(0, 300) : null;
  if (!newIncident || !existingIncidents) {
    return res.status(400).json({ error: 'newIncident e existingIncidents são obrigatórios.' });
  }
  const result = detectDuplicateOccurrence(newIncident, existingIncidents);
  return res.json(result);
});

// ==========================================
// 5. RESUMIR DESCRIÇÕES LONGAS (Determinístico - Zero IA)
// ==========================================
app.post('/api/ai/summarize', (req: Request, res: Response) => {
  const text = ate(req.body?.text, 8000);
  if (!text) {
    return res.status(400).json({ error: 'Texto para resumo é obrigatório.' });
  }
  const result = summarizeOccurrenceText(text);
  return res.json(result);
});

// ==========================================
// 6. ANÁLISE INTEGRADA ALL-IN-ONE (Determinístico - Zero IA)
// ==========================================
app.post('/api/ai/analyze-occurrence', (req: Request, res: Response) => {
  const title = ate(req.body?.title, 400), description = ate(req.body?.description);
  if (!title && !description) {
    return res.status(400).json({ error: 'Título ou descrição são obrigatórios.' });
  }
  const result = analyzeOccurrenceAllInOne(title, description);
  return res.json(result);
});

// ==========================================
// 7. FONTES PÚBLICAS & INGESTION ENGINE
// ==========================================
import { 
  REGISTERED_PUBLIC_SOURCES, 
  runAllPublicSourcesIngestion,
  ingestCarrisMetropolitana
} from './src/server/ingestionEngine';

// Recolhe as fontes oficiais, põe as ocorrências na base da comunidade e fecha as que já não existem.
// Corre sozinha (ao arrancar e de 5 em 5 minutos) e também pelo botão da administração.
async function sincronizarFontesOficiais() {
  const { result, occurrences } = await runAllPublicSourcesIngestion();
  const { added, updated } = importarOcorrenciasPublicas(occurrences);
  const fontesOk = ((result as any)?.details || []).filter((d: any) => d?.status === 'success').map((d: any) => String(d.sourceName));
  const { resolvidas, apagadas } = resolverOcorrenciasPublicasAusentes(occurrences.map((o: any) => String(o?.externalId || o?.id || '')), fontesOk);
  if (added || resolvidas || apagadas) console.log(`[Fontes oficiais] ${added} novas, ${updated} atualizadas, ${resolvidas} resolvidas, ${apagadas} limpas`);
  return { result, occurrences, added, updated };
}

// List all registered public sources with audited health status, real URLs, timestamps & errors
app.get('/api/public-sources', (req: Request, res: Response) => {
  return res.json({
    sources: REGISTERED_PUBLIC_SOURCES,
    totalSources: REGISTERED_PUBLIC_SOURCES.length,
    timestamp: Date.now(),
  });
});

// Run live ingestion across all categories (GTFS-RT, APIs, RSS, Official Pages)
app.post('/api/public-sources/sync', exigirAdmin, async (req: Request, res: Response) => {
  try {
    console.log('[Ingestion Engine] A iniciar sincronização auditada de fontes públicas...');
    const startTime = Date.now();
    // As ocorrências das fontes oficiais entram na base da comunidade aqui, no servidor
    const { result, occurrences, added, updated } = await sincronizarFontesOficiais();
    const durationMs = Date.now() - startTime;

    console.log(`[Ingestion Engine] Concluído em ${durationMs}ms. ${occurrences.length} ocorrências reais.`);
    return res.json({
      success: true,
      result,
      occurrences,
      added,
      updated,
      durationMs,
    });
  } catch (error: any) {
    console.error('[Ingestion Engine] Erro na sincronização:', error);
    return res.status(500).json({
      success: false,
      error: 'Erro ao sincronizar dados das fontes públicas.',
      details: error?.message,
    });
  }
});

// Preview normalized live data without writing
// A app pede isto ao abrir e sempre que muda um filtro: guarda-se o resultado 90 s e partilha-se
// entre pedidos (antes, cada pedido ia buscar todas as fontes de novo, ~10 s de trabalho de cada vez).
let previewFontes: { result: any; occurrences: any[] } | null = null;
let previewFontesEm = 0;
let previewFontesPendente: Promise<void> | null = null;
function atualizarPreviewFontes(): Promise<void> {
  if (!previewFontesPendente) {
    previewFontesPendente = runAllPublicSourcesIngestion()
      .then((d) => { previewFontes = d; previewFontesEm = Date.now(); })
      .finally(() => { previewFontesPendente = null; });
  }
  return previewFontesPendente;
}
app.get('/api/public-sources/preview', async (req: Request, res: Response) => {
  try {
    const velho = !previewFontes || Date.now() - previewFontesEm > 90_000;
    if (velho) {
      const p = atualizarPreviewFontes();
      if (!previewFontes) await p; // primeira vez: espera; depois serve a cópia e atualiza em segundo plano
      else p.catch(() => {});
    }
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.json({ result: previewFontes?.result, occurrences: previewFontes?.occurrences || [] });
  } catch (error: any) {
    return res.status(500).json({ error: 'Erro ao recolher antevisão de fontes públicas.' });
  }
});

// ==========================================
// CATÁLOGO NACIONAL DE TRANSPORTES (PAROU.PT)
// Base oficial de operadores, redes e fontes de transporte em Portugal
// ==========================================
let transitCatalogState: TransitCatalogEntry[] = [...INITIAL_TRANSIT_CATALOG];

async function probeSingleCatalogEntry(entry: TransitCatalogEntry): Promise<TransitCatalogEntry> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);

  try {
    const res = await fetch(entry.source_url, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PAROU-PT-Catalog-Validator/2.0',
        'Accept': '*/*',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const isOk = res.status >= 200 && res.status < 400;
    return {
      ...entry,
      sync_status: isOk ? 'Online' : 'Offline',
      validation_status: isOk ? 'Ativa' : 'Erro de ligação',
      sync_http_code: res.status,
      sync_error_detail: isOk ? undefined : `HTTP ${res.status}: ${res.statusText}`,
      last_checked_at: new Date().toISOString(),
      last_update: isOk ? new Date().toISOString() : entry.last_update,
    };
  } catch (error: any) {
    clearTimeout(timeoutId);
    return {
      ...entry,
      sync_status: 'Offline',
      validation_status: 'Erro de ligação',
      sync_http_code: 0,
      sync_error_detail: error.name === 'AbortError' ? 'Tempo de ligação esgotado (timeout 4.5s)' : (error.message || 'Falha de rede/DNS'),
      last_checked_at: new Date().toISOString(),
    };
  }
}

async function probeAllCatalogEntries(): Promise<void> {
  const promises = transitCatalogState.map((entry) => probeSingleCatalogEntry(entry));
  transitCatalogState = await Promise.all(promises);
}

// O estado que interessa a quem usa a app é "temos os horários deste operador?" (e não se o
// site do operador respondeu): vem do manifesto da base de horários.
const FEED_DO_CATALOGO: Record<string, string | null> = {
  'carris-metropolitana': 'carris_metropolitana',
  'metro-lisboa': 'metro_lisboa',
  'unir-mobilidade': 'unir',
  'stcp': 'stcp',
  'metro-porto': 'metro_porto',
  'carris-lisboa': 'carris',
  'cp-comboios': 'cp',
  'fertagus': 'fertagus',
  'transtejo-soflusa': 'transtejo_soflusa',
  'tcb-barreiro': 'tcb_barreiro',
  'tub-braga': 'tub_braga',
  'smtuc-coimbra': 'smtuc',
  'metro-mondego': 'metro_mondego',
  'horarios-funchal': 'horarios_funchal',
  'siga-rodoeste': 'siga_rodoeste',
  'cam-madeira': 'cam_madeira',
  'vamus-algarve': 'vamus',
  'guimabus': 'guimabus',
  'mobilis-leiria': 'mobilis_leiria',
  'mobicascais': 'mdb-1272',
  'muv-viana': null,
  'tut-torres-vedras': 'barraqueiro_oeste',
  'covilha-mobilidade': null,
};
function catalogoComEstadoDosDados(): any[] {
  const feeds = getManifestFeedsMap();
  if (!feeds || feeds.size === 0) return transitCatalogState;
  const lista = transitCatalogState.map((c: any) => {
    if (!(c.id in FEED_DO_CATALOGO)) return c; // portais de dados: fica o teste ao site
    const feedId = FEED_DO_CATALOGO[c.id];
    const f = feedId ? feeds.get(feedId) : null;
    const ok = Boolean(f && String(f.status || '').toUpperCase() === 'OK' && Number(f.stops || 0) > 0);
    return { ...c, sync_status: ok ? 'Online' : 'Pendente' };
  });
  // Os operadores com horários na PAROU que ainda não têm ficha escrita à mão (o catálogo dizia 25 quando há mais de 50)
  const comFicha = new Set(Object.values(FEED_DO_CATALOGO).filter(Boolean));
  const novos = (obterIndice()?.operadores || []).filter((o) => o.linhas.length && !comFicha.has(o.feedId)).map((o) => ({
    id: `auto-${o.slug}`, official_name: o.nome, short_name: o.nome, authority: '', region: NOME_REGIAO[o.regiao] || o.regiao || 'Outros operadores', municipalities: [],
    transport_modes: [...new Set(o.linhas.map((l: any) => modoDoTipo(l.tipo)))], network_scope: 'Regional', network_description: '', official_website: '', source: 'GTFS', source_url: '',
    source_type: 'GTFS', format: 'GTFS', realtime_available: false, alerts_available: false, last_update: '', validation_status: 'Ativa', sync_status: 'Online', last_checked_at: '',
  }));
  const portais = lista.findIndex((c: any) => !(c.id in FEED_DO_CATALOGO));
  return portais < 0 ? [...lista, ...novos] : [...lista.slice(0, portais), ...novos, ...lista.slice(portais)];
}

// Obter catálogo completo com estados de validação em tempo real
app.get('/api/transit-catalog', (req: Request, res: Response) => {
  const catalogo = catalogoComEstadoDosDados();
  return res.json({
    catalog: catalogo,
    total: catalogo.length,
    activeCount: catalogo.filter(c => c.sync_status === 'Online').length,
    realtimeCount: catalogo.filter(c => c.realtime_available).length,
    alertsCount: catalogo.filter(c => c.alerts_available).length,
    timestamp: Date.now(),
  });
});

// Testar ao vivo todas as fontes ou uma fonte específica por ID
app.post('/api/transit-catalog/probe', exigirAdmin, async (req: Request, res: Response) => {
  const { operatorId } = req.body || {};
  try {
    if (operatorId) {
      const idx = transitCatalogState.findIndex(c => c.id === operatorId);
      if (idx === -1) {
        return res.status(404).json({ error: 'Operador não encontrado no catálogo.' });
      }
      const updated = await probeSingleCatalogEntry(transitCatalogState[idx]);
      transitCatalogState[idx] = updated;
      return res.json({ success: true, entry: catalogoComEstadoDosDados()[idx] });
    } else {
      await probeAllCatalogEntries();
      return res.json({
        success: true,
        catalog: catalogoComEstadoDosDados(),
        activeCount: catalogoComEstadoDosDados().filter(c => c.sync_status === 'Online').length,
      });
    }
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao validar fontes do catálogo.', details: err.message });
  }
});

// ==========================================
// MOTOR REAL DE TRANSPORTES E HORÁRIOS (PAROU.PT)
// Normalizador multimodal: TML, UNIR, STCP, Metro, CP, Fertagus, TTSL, etc.
// ==========================================

// API: Pesquisa de Horários Normalizados em Portugal
app.get('/api/transit/search', async (req: Request, res: Response) => {
  if (!dentroDoLimite(`pesquisa-geral:${ipDe(req)}`, 200, 60_000)) return res.status(429).json({ error: 'Demasiadas pesquisas seguidas. Tenta outra vez daqui a um minuto.' });
  try {
    if (!isDadosProntosPronto()) {
      const estado = getEstadoDadosProntos();
      return res.json({
        status: 'loading',
        isLoading: true,
        message: estado.message || 'A carregar horários…',
        totalOperators: estado.totalOperators,
        loadedOperators: estado.loadedOperators,
        results: [],
        total: 0,
        sources_registry: [],
        timestamp: Date.now(),
      });
    }

    const {
      query,
      origin,
      destination,
      stop,
      operator,
      line,
      transport_mode,
      region,
      municipality,
      date,
      time,
      only_realtime,
    } = req.query;

    const data = await aggregateNationalTransitServices({
      query: typeof query === 'string' ? query : undefined,
      origin: typeof origin === 'string' ? origin : undefined,
      destination: typeof destination === 'string' ? destination : undefined,
      stop: typeof stop === 'string' ? stop : undefined,
      operator: typeof operator === 'string' ? operator : undefined,
      line: typeof line === 'string' ? line : undefined,
      transport_mode: typeof transport_mode === 'string' ? transport_mode : undefined,
      region: typeof region === 'string' ? region : undefined,
      municipality: typeof municipality === 'string' ? municipality : undefined,
      date: typeof date === 'string' ? date : undefined,
      time: typeof time === 'string' ? time : undefined,
      only_realtime: only_realtime === 'true',
    });

    return res.json({
      results: data.services,
      services: data.services,
      total: data.total,
      sources_registry: data.registry,
      timestamp: data.timestamp,
    });
  } catch (error: any) {
    console.error('[Transit Search API] Erro ao pesquisar horários:', error);
    return res.json({
      results: [],
      services: [],
      total: 0,
      sources_registry: [],
      timestamp: new Date().toISOString(),
    });
  }
});

// ==========================================
// SOURCE DISCOVERY ENGINE & NATIONAL DIAGNOSTIC
// ==========================================

// API: Operadores Descobertos Nacionalmente (NAP / IMT, TML Hub, Porto Digital)
app.get('/api/transit/discovery/operators', (req: Request, res: Response) => {
  const operators = getDiscoveredOperators();
  return res.json({
    operators,
    total: operators.length,
    timestamp: new Date().toISOString(),
  });
});

// API: Fontes de Dados Descobertas
app.get('/api/transit/discovery/sources', (req: Request, res: Response) => {
  const sources = getDiscoveredSources();
  return res.json({
    sources,
    total: sources.length,
    timestamp: new Date().toISOString(),
  });
});

// API: Executar Descoberta e Validação de Fontes
app.post('/api/transit/discovery/sync', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const result = await runNationalSourceDiscovery();
    return res.json({
      success: true,
      message: 'Descoberta nacional de operadores e fontes concluída com sucesso.',
      result,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao executar descoberta de fontes.', details: err.message });
  }
});

// API: Relatório de Diagnóstico Admin Nacional (12 Colunas por Operador)
app.get('/api/transit/diagnostic/national', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const report = await getNationalAggregatorDiagnosticReport();
    return res.json(report);
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao gerar relatório de diagnóstico nacional.', details: err.message });
  }
});

// API: Registo de Fontes de Transporte (Expandido por fonte oficial com métricas completas e totais nacionais)

app.get('/api/transit/sources', async (req: Request, res: Response) => {
  const feedsBrutos = getAllFeeds();
  // Aliases antigos sem dados (giro_albufeira, smtuc_coimbra, …) repetem o operador que já está OK
  const feeds = feedsBrutos.filter((f) => !eAliasAntigoVazio(f));

  let liveVehiclesList: any[] = [];
  let alertsList: any[] = [];
  try {
    liveVehiclesList = await comPrazo(RealtimeEngine.getLiveVehicles(), 8000, []);
  } catch {}
  try {
    alertsList = await getCentralAlerts();
  } catch {}

  const sources = feeds.map((f) => {
    const fId = (f.id || '').toLowerCase();
    const fName = (f.operator_name || '').toLowerCase();

    const opVehicles = liveVehiclesList.filter((v) => {
      const vOp = (v.operator || '').toLowerCase();
      if (!vOp) return false;
      if (fId === 'carris_metropolitana' && (vOp.includes('carris metropolitana') || vOp === 'cm')) return true;
      if (fId === 'stcp' && vOp.includes('stcp')) return true;
      if (fId === 'metro_lisboa' && vOp.includes('metro de lisboa')) return true;
      if ((fId === 'mdb-1272' || fId === 'mobicascais') && vOp.includes('mobicascais')) return true;
      if (fId === 'fertagus' && vOp.includes('fertagus')) return true;
      if ((fId === 'transtejo_soflusa' || fId === 'transtejo-soflusa') && (vOp.includes('transtejo') || vOp.includes('soflusa'))) return true;
      if ((fId === 'horarios_funchal' || fId === 'horarios-do-funchal') && vOp.includes('funchal')) return true;
      if ((fId === 'cam_madeira' || fId === 'cam-madeira') && (vOp === 'cam' || vOp.includes('madeira'))) return true;
      if ((fId === 'siga_rodoeste' || fId === 'siga-rodoeste') && vOp.includes('siga')) return true;
      if ((fId === 'smtuc' || fId === 'smtuc-coimbra') && vOp.includes('smtuc')) return true;
      if (fId === 'azoresbus' && vOp.includes('azores')) return true;
      if (fId === 'mobicab' && (vOp.includes('mobicab') || vOp.includes('castelo branco'))) return true;
      if (fId === 'carris' && (vOp === 'carris' || (vOp.includes('carris') && !vOp.includes('metropolitana')))) return true;
      if (fId === 'tub_braga' && (vOp === 'tub' || vOp.includes('braga'))) return true;
      if (fId === 'unir' && vOp.includes('unir')) return true;
      return vOp.includes(fId) || (fName.length > 3 && vOp.includes(fName));
    }).length;

    const opAlerts = alertsList.filter((a) => {
      const aOp = (a.operador || a.operator || '').toLowerCase();
      if (!aOp) return false;
      if (fId === 'carris_metropolitana' && (aOp.includes('carris metropolitana') || aOp === 'cm')) return true;
      if (fId === 'stcp' && aOp.includes('stcp')) return true;
      return aOp.includes(fId) || (fName.length > 3 && aOp.includes(fName));
    }).length;

    return {
      source_id: f.id,
      id: f.id,
      operator: f.operator_name,
      operador: f.operator_name,
      region: f.source_origin === 'seed' ? 'Nacional / Regional' : 'Descoberta Automática',
      região: f.source_origin === 'seed' ? 'Nacional / Regional' : 'Descoberta Automática',
      modes: [f.mode],
      modos: [f.mode],
      source_url: f.url,
      url: f.url,
      feed_url: f.latest_url || f.url,
      source_type: (f.feed_type === 'api' ? 'API' : 'GTFS') as any,
      realtime_available: Boolean(f.realtime_entities && f.realtime_entities !== 'Nenhum') || opVehicles > 0,
      alerts_available: Boolean(f.realtime_entities?.includes('Alertas')),
      auth_required: Boolean(f.auth_type && f.auth_type !== 'none'),
      sync_status: (f.status === 'OK'
        ? 'Online'
        : f.status === 'horário expirado'
        ? 'Horário expirado'
        : f.status === 'A aguardar' || f.status === 'queued'
        ? 'Pendente'
        : 'Offline') as any,
      status: f.status,
      estado: f.status,
      status_type: f.status,
      records_count: f.lines_count || 0,
      imported_lines: f.lines_count || 0,
      imported_stops: f.stops_count || 0,
      imported_trips: f.trips_count || 0,
      routes_count: f.lines_count || 0,
      stops_count: f.stops_count || 0,
      trips_count: f.trips_count || 0,
      validity_start: f.valid_from,
      validity_end: f.valid_until,
      valid_from: f.valid_from,
      valid_until: f.valid_until,
      progress: f.progress || f.status,
      received_vehicles: opVehicles,
      presented_vehicles: opVehicles,
      received_alerts: opAlerts,
      last_update: f.last_ok || f.last_fetch_at || new Date().toISOString(),
      last_updated: f.last_ok || f.last_fetch_at,
      last_ok: f.last_ok,
      last_error: f.last_error,
    };
  });

  const totals = {
    total_operators: sources.length,
    total_lines: sources.reduce((a, s) => a + (s.routes_count || 0), 0),
    total_stops: sources.reduce((a, s) => a + (s.stops_count || 0), 0),
    total_trips: sources.reduce((a, s) => a + (s.trips_count || 0), 0),
    ok_count: sources.filter((s) => s.status === 'OK').length,
    expired_count: sources.filter((s) => s.status === 'horário expirado').length,
  };

  return res.json({
    sources,
    totals,
    total: sources.length,
    loading_status: getEstadoDadosProntos(),
    live_vehicles: {
      total: liveVehiclesList.length,
      by_operator: liveVehiclesList.reduce((acc: Record<string, number>, v: { operator?: string }) => {
        const op = String(v.operator || 'desconhecido');
        acc[op] = (acc[op] || 0) + 1;
        return acc;
      }, {}),
      sources: estadoFontesLive(),
    },
    timestamp: Date.now(),
  });
});

app.get('/api/transit/loading-status', (_req: Request, res: Response) => {
  const estado = getEstadoDadosProntos();
  let live: { total: number; by_operator: Record<string, number>; sources: ReturnType<typeof estadoFontesLive> } | undefined;
  try {
    // a app pede isto em cada abertura: só diz o que já está em memória, nunca espera pelos operadores
    const veiculos = RealtimeEngine.veiculosEmMemoria();
    live = {
      total: veiculos.length,
      by_operator: veiculos.reduce((acc: Record<string, number>, v) => {
        acc[v.operator] = (acc[v.operator] || 0) + 1;
        return acc;
      }, {}),
      sources: estadoFontesLive(),
    };
  } catch { /* o estado dos horários continua a ser a resposta principal */ }
  return res.json({ ...estado, live_vehicles: live });
});

// ==========================================
// LINES & HORÁRIOS UNIFIED ENGINE (REQUIREMENT 5)
// ==========================================
/** Linhas perto de um ponto: uma de cada vez, com uma volta ao event loop antes de cada uma (fila de 40) */
let linhasACorrer = false;
const filaLinhas: Array<() => void> = [];
class FilaLinhasCheia extends Error {}
async function umaDeCadaVez<T>(f: () => Promise<T>): Promise<T> {
  if (linhasACorrer) {
    if (filaLinhas.length >= 40) throw new FilaLinhasCheia('fila cheia');
    await new Promise<void>((ok) => filaLinhas.push(ok));
  }
  linhasACorrer = true;
  try {
    // setTimeout (não setImmediate): deixa entrar os pedidos novos que chegaram entretanto, como o /health
    await new Promise<void>((ok) => setTimeout(ok, 5));
    return await f();
  } finally {
    const seguinte = filaLinhas.shift();
    if (seguinte) seguinte(); else linhasACorrer = false;
  }
}

app.get('/api/lines', async (req: Request, res: Response) => {
  try {
    if (!isDadosProntosPronto()) {
      const estado = getEstadoDadosProntos();
      return res.json({
        status: 'loading',
        isLoading: true,
        message: estado.message || 'A carregar horários…',
        totalOperators: estado.totalOperators,
        loadedOperators: estado.loadedOperators,
        lines: [],
        total: 0,
        page: 1,
        total_pages: 1,
      });
    }

    const near = req.query.near as string | undefined;
    const ids = req.query.ids as string | undefined;
    const q = req.query.q as string | undefined;
    const mode = req.query.mode as string | undefined;
    const page = Number(req.query.page) || 1;
    const r = Number(req.query.r) || 500;

    if (near) {
      const [latStr, lonStr] = near.split(',');
      const lat = parseFloat(latStr);
      const lon = parseFloat(lonStr);
      if (isNaN(lat) || isNaN(lon)) {
        return res.status(400).json({ error: 'Parâmetro near inválido. Use near=lat,lon' });
      }
      // Uma zona nova leva 0,15 a 0,8 s de cálculo seguido: uma de cada vez (com uma pausa entre elas para o resto do
      // servidor responder), 60 por minuto por endereço e uma fila de 40; com a fila cheia, 503
      if (!dentroDoLimite(`linhas-perto:${ipDe(req)}`, 60, 60_000)) {
        res.setHeader('Retry-After', '20');
        return res.status(429).json({ error: 'Demasiados pedidos. Tenta daqui a pouco.' });
      }
      let lines: Awaited<ReturnType<typeof LinesEngine.getLinesNear>>;
      try {
        lines = await umaDeCadaVez(() => LinesEngine.getLinesNear(lat, lon, r));
      } catch (e) {
        if (e instanceof FilaLinhasCheia) { res.setHeader('Retry-After', '10'); return res.status(503).json({ error: 'Muitos pedidos agora. Tenta daqui a pouco.' }); }
        throw e;
      }
      marcarGrevesNasLinhas(lines);
      // cópias: a lista vem da cache e as partidas repetidas (serviço de N em N min na greve) só saem desta resposta
      const visiveis = lines.map((l: any) => (l.departures?.some((d: any) => d?.greve?.repetida) ? { ...l, departures: semRepetidas(l.departures) } : l));
      return res.json({ lines: visiveis, total: visiveis.length });
    }

    if (ids) {
      const idList = ids.split(',').map((s) => s.trim()).filter(Boolean);
      const lines = await LinesEngine.getLinesByIds(idList);
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({ lines, total: lines.length });
    }

    // ?cidades=porto,braga: só as linhas que passam nessas cidades (as "minhas cidades" da pessoa)
    const cidades = cidadesValidas(req.query.cidades);
    if (cidades.length > 0) {
      const rotas = linhasDasCidades(cidades);
      if (!rotas) {
        // Índice dos horários ainda a construir (acontece logo a seguir a um arranque): a app volta a tentar
        return res.json({ status: 'loading', isLoading: true, message: 'A preparar as tuas cidades…', lines: [], total: 0, page: 1, total_pages: 1 });
      }
      const filtrado = await LinesEngine.searchLines(q, mode, page, 50, rotas);
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({ ...filtrado, cidades });
    }

    const result = await LinesEngine.searchLines(q, mode, page, 50);
    res.setHeader('Cache-Control', 'public, max-age=120');
    return res.json(result);
  } catch (err: any) {
    console.error('[API /api/lines] Erro:', err);
    return res.status(500).json({ error: 'Erro ao consultar linhas.', details: err.message });
  }
});

// Quantas linhas tem cada cidade: o seletor das "minhas cidades" usa-o para dizer onde ainda não há horários
let contagemCidades: { quando: number; dados: Record<string, number> } | null = null;
app.get('/api/lines/cidades', async (_req: Request, res: Response) => {
  try {
    if (contagemCidades && Date.now() - contagemCidades.quando < 600_000) {
      res.setHeader('Cache-Control', 'public, max-age=600');
      return res.json({ cidades: contagemCidades.dados });
    }
    const dados: Record<string, number> = {};
    for (const c of CIDADES) {
      const rotas = linhasDasCidades([c.slug]);
      if (!rotas) return res.json({ status: 'loading', isLoading: true, cidades: {} });
      dados[c.slug] = rotas.size === 0 ? 0 : (await LinesEngine.searchLines(undefined, undefined, 1, 1, rotas)).total;
    }
    contagemCidades = { quando: Date.now(), dados };
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.json({ cidades: dados });
  } catch (err: any) {
    console.error('[API /api/lines/cidades] Erro:', err);
    return res.status(500).json({ error: 'Erro ao contar as linhas das cidades.' });
  }
});

app.get('/api/lines/:id', async (req: Request, res: Response) => {
  try {
    if (!isDadosProntosPronto()) {
      return res.status(503).json({
        status: 'loading',
        isLoading: true,
        message: 'A carregar horários…',
      });
    }
    const line = await LinesEngine.getLineDetail(req.params.id);
    if (!line) {
      return res.status(404).json({ error: 'Linha não encontrada.' });
    }
    return res.json(line);
  } catch (err: any) {
    console.error('[API /api/lines/:id] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter detalhe da linha.', details: err.message });
  }
});

// Horário de uma linha numa paragem num dia escolhido: hoje, amanhã e os dias seguintes (até 14 dias à frente)
app.get('/api/lines/:id/dia', (req: Request, res: Response) => {
  try {
    if (!isDadosProntosPronto()) {
      return res.status(503).json({ status: 'loading', isLoading: true, message: 'A carregar horários…' });
    }
    const data = lerDataPedida(req.query.data);
    const paragem = typeof req.query.paragem === 'string' ? req.query.paragem.slice(0, 200) : '';
    const sentido = Math.min(9, Math.max(0, Math.trunc(Number(req.query.sentido) || 0)));
    if (!data || !paragem) {
      return res.status(400).json({ error: 'Pedido inválido: falta a paragem ou a data (de ontem até 14 dias à frente).' });
    }
    // ?viagem=<trip_id> (Perto, percurso aberto): o sentido dessa viagem e todas as linhas com o mesmo nome
    const viagem = typeof req.query.viagem === 'string' ? req.query.viagem.slice(0, 200) : undefined;
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json(horarioDoDia(idDaLinhaCp(String(req.params.id).slice(0, 200)), paragem, sentido, data, viagem, grevesAgora()));
  } catch (err: any) {
    console.error('[API /api/lines/:id/dia] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter o horário do dia.' });
  }
});

// UNIR: horário do dia de uma paragem (código da AMP, ex. gon:155), no formato da AMP, a partir do GTFS oficial da TMP.
// Reserva para o telemóvel quando a AMP não responde (antes a app ficava sem nenhuma partida da UNIR).
app.get('/api/unir/horarios', async (req: Request, res: Response) => {
  try {
    const id = typeof req.query.id === 'string' ? req.query.id.slice(0, 20) : '';
    const dia = typeof req.query.dia === 'string' ? req.query.dia.slice(0, 10) : undefined;
    if (dia !== undefined && !DateTime.fromISO(dia).isValid) return res.status(400).json({ error: 'Dia inválido (AAAA-MM-DD).' });
    const { horarioUnirDoDia, codigoUnirValido } = await import('./src/server/horarioUnir');
    if (!codigoUnirValido(id.replace(/^unir:/, ''))) return res.status(400).json({ error: 'Código de paragem inválido.' });
    if (!isDadosProntosPronto()) return res.status(503).json({ error: 'A carregar horários.' });
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json(horarioUnirDoDia(id, dia));
  } catch (err: any) {
    console.error('[API /api/unir/horarios] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter o horário.' });
  }
});

app.get('/api/stops/:id/departures', async (req: Request, res: Response) => {
  try {
    if (!isDadosProntosPronto()) {
      return res.json({
        status: 'loading',
        isLoading: true,
        message: 'A carregar horários…',
        stop_id: req.params.id,
        stop_name: '',
        departures: [],
      });
    }
    // entre 1 e 40 partidas (a app pede 5; para usar sem rede guarda até 40 das paragens favoritas)
    const limit = Math.min(40, Math.max(1, Math.floor(Number(req.query.n)) || 5));
    const departures = await LinesEngine.getStopDepartures(req.params.id, limit);
    try { marcarGrevesPorOrigem(getDatabase(), departures.departures as any[], grevesAgora()); } catch (e) { console.error('[greves nas partidas da paragem]', e); }
    return res.json({ ...departures, departures: semRepetidas(departures.departures as any[]) });
  } catch (err: any) {
    console.error('[API /api/stops/:id/departures] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter partidas da paragem.', details: err.message });
  }
});

// API: Detalhe de uma Linha / Serviço Específico
app.get('/api/transit/line/:id', (req: Request, res: Response) => {
  const line = getNationalServiceById(req.params.id) || getServiceById(req.params.id);
  if (!line) {
    return res.status(404).json({ error: 'Linha de transporte não encontrada.' });
  }
  return res.json(line);
});

// API: Auditoria Global de Disponibilidade de Serviços e Deteção de Discrepâncias
app.get('/api/transit/audit/availability', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const { date } = req.query;
    const { auditAllRoutesAvailability } = await import('./src/server/gtfsAuditorEngine');
    const report = await auditAllRoutesAvailability(typeof date === 'string' ? date : undefined);
    return res.json(report);
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao executar auditoria global de disponibilidade.', details: err.message });
  }
});

// ==========================================
// TML GO HUB OFFICIAL ENDPOINTS & AUDIT
// Direct connection to https://go.tmlmobilidade.pt/hub/api/v1
// ==========================================

// TML GO Hub: Diagnóstico Interno do Sistema de Transportes
app.get('/api/transit/tml/diagnostic', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const { diagnostic } = await getTmlVehiclesAudited();
    return res.json(diagnostic);
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao gerar relatório de diagnóstico TML GO Hub.', details: err.message });
  }
});

// TML GO Hub: Diagnóstico Crítico UNIR Realtime (AMP)
app.get('/api/transit/tml/unir-diagnostic', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const unirReport = await getUnirDiagnosticReport();
    return res.json(unirReport);
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao gerar diagnóstico UNIR.', details: err.message });
  }
});

// TML GO Hub & STCP Realtime: Veículos Realtime Auditados (Sem limites artificiais)
app.get('/api/transit/tml/vehicles', async (req: Request, res: Response) => {
  try {
    // Parallel fetch with complete operator fault isolation (Requirement 3 & 4)
    const [tmlResult, stcpResult] = await Promise.allSettled([
      getTmlVehiclesAudited(),
      getStcpLiveVehicles(),
    ]);

    const vehicles: any[] = tmlResult.status === 'fulfilled' ? tmlResult.value.vehicles : [];
    const diagnostic = tmlResult.status === 'fulfilled' ? tmlResult.value.diagnostic : {
      timestamp: new Date().toISOString(),
      vehicles_received: 0,
      vehicles_valid: 0,
      vehicles_discarded: 0,
      discard_reasons: {},
    };

    let allVehicles = [...vehicles];

    // STCP Realtime buses (Porto Open Data: urban-platform-bus-location)
    if (stcpResult.status === 'fulfilled' && Array.isArray(stcpResult.value)) {
      for (const b of stcpResult.value) {
        allVehicles.push({
          id: b.id,
          vehicle_id: b.vehicle_id,
          agency_id: 'stcp',
          agency_name: 'STCP (Porto)',
          line_code: b.line,
          line_name: `Linha ${b.line}`,
          line_color: '#187EC2',
          line_text_color: '#FFFFFF',
          latitude: b.lat,
          longitude: b.lon,
          bearing: b.bearing,
          speed: b.speed,
          current_status: 'IN_TRANSIT_TO',
          last_updated: new Date(b.timestamp * 1000).toISOString(),
        } as any);
      }
    }

    // Optional viewport / bounds filtering if requested by map
    const { minLat, maxLat, minLon, maxLon, agency, line } = req.query;
    let filtered = allVehicles;

    if (minLat && maxLat && minLon && maxLon) {
      const minLt = Number(minLat);
      const maxLt = Number(maxLat);
      const minLn = Number(minLon);
      const maxLn = Number(maxLon);
      filtered = filtered.filter(v => v.latitude >= minLt && v.latitude <= maxLt && v.longitude >= minLn && v.longitude <= maxLn);
    }

    if (agency && typeof agency === 'string' && agency !== 'Todos') {
      filtered = filtered.filter(v => v.agency_name.toLowerCase().includes(agency.toLowerCase()) || v.agency_id === agency);
    }

    if (line && typeof line === 'string') {
      filtered = filtered.filter(v => v.line_code.toLowerCase().includes(line.toLowerCase()));
    }

    return res.json({
      vehicles: filtered,
      total_received: diagnostic.vehicles_received + (allVehicles.length - vehicles.length),
      total_valid: diagnostic.vehicles_valid + (allVehicles.length - vehicles.length),
      total_discarded: diagnostic.vehicles_discarded,
      total_presented: filtered.length,
      discard_reasons: diagnostic.discard_reasons,
      timestamp: diagnostic.timestamp,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao obter veículos em tempo real.', details: err.message });
  }
});

// TML GO Hub: Agências Oficiais e Capacidades
app.get('/api/transit/tml/agencies', async (req: Request, res: Response) => {
  try {
    const agencies = await getTmlAgencies();
    return res.json({ agencies, total: agencies.length });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao obter agências da TML.', details: err.message });
  }
});

// TML GO Hub: Todas as Linhas da Rede (Sem cortes artificiais)
app.get('/api/transit/tml/lines', async (req: Request, res: Response) => {
  try {
    const lines = await getTmlLines();
    return res.json({ lines, total: lines.length });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao obter linhas da rede TML.', details: err.message });
  }
});

// TML GO Hub: Alertas Oficiais de Serviço
app.get('/api/transit/tml/alerts', async (req: Request, res: Response) => {
  try {
    const alerts = await getTmlAlerts();
    return res.json({ alerts, total: alerts.length });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao obter alertas da TML.', details: err.message });
  }
});

// ==========================================
// PAROU.PT — ALERTAS (tempo, avisos IPMA, feriados, greves, perturbações, notícias)
// ==========================================
app.get('/api/alertas', async (req: Request, res: Response) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const area = typeof req.query.area === 'string' ? req.query.area.toUpperCase().slice(0, 4) : undefined;
    const valido = Number.isFinite(lat) && Number.isFinite(lon) && lat > 29 && lat < 44 && lon > -32 && lon < -5;
    const dados = await obterAlertas(valido ? { lat, lon } : { area });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(dados);
  } catch (err: any) {
    console.error('[Alertas API] Erro:', err);
    return res.status(500).json({ error: 'Não foi possível obter os alertas.' });
  }
});
app.get('/api/mapa', async (_req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await obterCamadasMapa());
  } catch (err: any) {
    console.error('[Mapa API] Erro:', err?.message || err);
    res.status(500).json({ error: 'Não foi possível obter o mapa.' });
  }
});
aquecerAlertas();

// ==========================================
// PAROU.PT — CENTRO DE ALERTAS
// Sistema central de alertas auditados
// ==========================================
app.get('/api/central-alerts', async (req: Request, res: Response) => {
  try {
    const { status, tipo, operador, regiao, municipio, linha, search } = req.query;
    const alerts = await getCentralAlerts({
      status: typeof status === 'string' ? (status as any) : undefined,
      tipo: typeof tipo === 'string' ? (tipo as any) : undefined,
      operador: typeof operador === 'string' ? operador : undefined,
      regiao: typeof regiao === 'string' ? regiao : undefined,
      municipio: typeof municipio === 'string' ? municipio : undefined,
      linha: typeof linha === 'string' ? linha : undefined,
      search: typeof search === 'string' ? search : undefined,
    });
    return res.json({
      alerts,
      total: alerts.length,
      timestamp: new Date().toISOString(),
      // hora da última leitura das fontes (para a vigia ver que os avisos não pararam)
      sincronizado_em: ultimaSincronizacao() ? new Date(ultimaSincronizacao()).toISOString() : null,
      // fontes oficiais que não estão a responder (para a vigia e para quem quiser saber se está tudo em dia)
      fontes_em_falha: saudeDasFontes(),
    });
  } catch (err: any) {
    console.error('[Central Alerts API] Erro ao obter alertas:', err);
    return res.status(500).json({ error: 'Erro ao consultar Centro de Alertas.', details: err.message });
  }
});

app.get('/api/central-alerts/diagnostic', exigirAdmin, (req: Request, res: Response) => {
  try {
    const diagnostic = getCentralAlertsDiagnostic();
    return res.json(diagnostic);
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao obter diagnóstico de alertas.', details: err.message });
  }
});

app.post('/api/central-alerts/sync', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const syncRes = await runCentralAlertsSync();
    return res.json({ success: true, ...syncRes });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao sincronizar alertas.', details: err.message });
  }
});

app.post('/api/central-alerts/notify-sent', (req: Request, res: Response) => {
  if (!dentroDoLimite('notify-sent:' + ipDe(req), 120, 3600_000)) return res.status(429).json({ success: false });
  incrementNotificationCounter();
  return res.json({ success: true });
});

// Modo de transporte de uma paragem a partir do modo do feed (usado em /nearby e nas células do mapa)
function modoPrincipalParagem(modo: unknown): 'Autocarro' | 'Metro' | 'Comboio' | 'Barco' {
  const rawMode = String(modo || '').toLowerCase();
  if (rawMode.includes('metro') || rawMode.includes('subway') || rawMode.includes('tram') || rawMode.includes('mst')) return 'Metro';
  if (rawMode.includes('comboio') || rawMode.includes('train') || rawMode.includes('rail') || rawMode.includes('fertagus') || rawMode.includes('cp')) return 'Comboio';
  if (rawMode.includes('barco') || rawMode.includes('ferry') || rawMode.includes('fluvial')) return 'Barco';
  return 'Autocarro';
}

// ==========================================
// PAROU PERTO - NEARBY TRANSIT & MOBILITY API (ALL FEEDS UNIFIED)
// ==========================================
app.get('/api/transit/nearby', async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (!isDadosProntosPronto()) {
      const estado = getEstadoDadosProntos();
      return res.json({
        status: 'loading',
        isLoading: true,
        message: estado.message || 'A carregar horários…',
        totalOperators: estado.totalOperators,
        loadedOperators: estado.loadedOperators,
        stops: [],
        vehicles: [],
        alerts: [],
        radiusMeters: Number(req.query.radius) || 500,
        timestamp: new Date().toISOString(),
      });
    }

    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const radius = Number(req.query.radius) || 500;

    if (isNaN(lat) || isNaN(lon)) {
      return res.status(400).json({ error: 'Parâmetros de latitude e longitude inválidos.' });
    }

    let nearbyStops = await StopsEngine.getNearbyUnifiedStops(lat, lon, radius, 1000);
    // Em zonas com poucas paragens, se não houver nenhuma no raio pedido alarga até 2 km e
    // depois 3 km, para mostrar sempre as mais próximas (com a distância real a pé).
    let raioUsado = radius;
    for (const raio of [2000, 3000]) {
      if (nearbyStops.length > 0 || raio <= raioUsado) continue;
      nearbyStops = await StopsEngine.getNearbyUnifiedStops(lat, lon, raio, 1000);
      raioUsado = raio;
    }
    const now = new Date();

    // As 8 mais perto levam o horário completo. No Marquês de Pombal essas 8 são metro e Carris,
    // e as paragens da Carris Metropolitana (logo a seguir) ficavam com zero partidas. Essas
    // recebem só a API da CM, com prazo de 1,5 s, para o Perto não ficar pendurado.
    const topStops = nearbyStops.slice(0, 8);
    const cmExtra = paragensCmParaEnriquecer(nearbyStops, 8, 12);
    const aplicarPartidas = (stop: (typeof nearbyStops)[number], depResult: { departures: any[]; status_notice?: string; has_realtime: boolean; tempo_real_indisponivel?: boolean; ja_passaram?: string[] }) => {
      // greve/avisos em cada partida (como no detalhe da paragem): sem isto a lista do Perto mostrava o horário normal
      try { marcarGrevesNasPartidas(getDatabase(), depResult.departures as any[], grevesAgora(), nomeDaParagem); } catch (e) { console.error('[greves no Perto]', e); }
      return {
        ...stop,
        // serviço de N em N minutos na greve: uma partida por destino (as horas do horário normal não valem)
        departures: semRepetidas(depResult.departures as any[]),
        status_notice: depResult.status_notice,
        has_realtime: depResult.has_realtime,
        tempo_real_indisponivel: depResult.tempo_real_indisponivel,
        ja_passaram: depResult.ja_passaram,
      };
    };
    const semPartidas = (stop: (typeof nearbyStops)[number]) => ({
      ...stop,
      departures: [] as any[],
      status_notice: undefined,
      has_realtime: false,
    });

    const [enrichedTopStops, enrichedCm, liveVehicles, allAlerts] = await Promise.all([
      Promise.all(
        topStops.map(async (stop) => {
          try {
            return aplicarPartidas(stop, await DepartureEngine.nextDepartures(stop, now, 5, { prazoDireto: 3000 }));
          } catch {
            return semPartidas(stop);
          }
        })
      ),
      Promise.all(
        cmExtra.map(async (stop) => {
          try {
            return aplicarPartidas(stop, await DepartureEngine.partidasCmDirectas(stop, now, 5));
          } catch {
            return semPartidas(stop);
          }
        })
      ),
      // Os veículos do mapa vêm de /api/transit/veiculos: aqui só vão os que já estão em memória (esperar por eles atrasava o Perto
      // 0,5 a 1,5 s em todas as terras, mesmo onde não há veículos em direto)
      Promise.resolve(RealtimeEngine.veiculosEmMemoria()),
      comPrazo(getCentralAlerts(), 1500, []),
    ]);

    const porId = new Map<string, (typeof enrichedTopStops)[number]>();
    for (const stop of [...enrichedTopStops, ...enrichedCm]) porId.set(stop.id, stop);
    const enrichedStops = nearbyStops.map((stop) => porId.get(stop.id) || semPartidas(stop));

    // Format stops to exact NearbyStopItem contract expected by PertoView
    const mappedStops = enrichedStops.map((stop) => {
      const distM = Math.round(StopsEngine.calculateDistanceMeters(lat, lon, stop.lat, stop.lon));
      const formattedDist = distM >= 1000 ? `${(distM / 1000).toFixed(1)} km` : `${distM} m`;
      const walkMins = Math.max(1, Math.round(distM / 80));

      const primaryMode = modoPrincipalParagem(stop.modes[0]);

      const opName = stop.operators[0] || 'Transportes';

      const nextDeps = (stop.departures || []).map((d) => ({
        lineCode: d.route_short_name || d.route_id,
        lineName: d.route_long_name || d.route_short_name || '',
        lineColor: corDaLinha({ feedId: d.feed_id, operatorName: d.operator_name || opName, routeColor: d.route_color, lineCode: d.route_short_name || d.route_id, lineName: d.route_long_name }),
        destination: d.headsign || 'Terminal',
        operatorName: d.operator_name || opName,
        operatorId: d.feed_id,
        tripId: d.trip_id,
        routeId: d.route_id,
        stopId: d.stop_id,
        transportMode: primaryMode as any,
        departureTime: d.display_text,
        displayText: d.display_text,
        scheduledTime: d.scheduled_time,
        expectedTime: d.is_realtime && d.realtime_time ? d.realtime_time : undefined,
        etaMinutes: minutosAte((d.is_realtime && d.realtime_epoch_secs ? d.realtime_epoch_secs : d.dep_epoch_secs) - Date.now() / 1000, Boolean(d.is_realtime && d.realtime_epoch_secs)),
        departureMinutes: minutosAte((d.is_realtime && d.realtime_epoch_secs ? d.realtime_epoch_secs : d.dep_epoch_secs) - Date.now() / 1000, Boolean(d.is_realtime && d.realtime_epoch_secs)),
        isRealtime: d.state === 'TEMPO REAL',
        state: d.state,
        statusDescription: d.state_reason || d.state,
        isDelayed: d.is_delayed,
        ...((d as any).greve?.estado ? { greve: (d as any).greve.estado, ...((d as any).greve.ate ? { greveAte: (d as any).greve.ate } : {}), ...((d as any).greve.cada ? { greveCada: (d as any).greve.cada } : {}) } : {}),
        // Atraso indicado pela própria fonte em tempo real (GPS / API do operador); sem ele não há aviso de atraso
        ...(d.is_realtime && typeof d.delay_seconds === 'number' ? { delaySeconds: d.delay_seconds } : {}),
        ...(d.ainda_na_origem ? { aindaNaOrigem: true } : {}),
        ...(d.sem_sinal ? { semSinal: true } : {}),
      }));

      // Calculate real frequency between departures of the same line if multiple departures exist
      const lineDeparturesMap = new Map<string, number[]>();
      for (const d of (stop.departures || [])) {
        const code = d.route_short_name || d.route_id;
        if (code && d.dep_epoch_secs) {
          const list = lineDeparturesMap.get(code) || [];
          list.push(d.dep_epoch_secs);
          lineDeparturesMap.set(code, list);
        }
      }
      const lineFrequencyMap = new Map<string, number>();
      for (const [code, times] of lineDeparturesMap.entries()) {
        if (times.length >= 2) {
          times.sort((a, b) => a - b);
          let totalDiff = 0;
          for (let k = 1; k < times.length; k++) {
            totalDiff += (times[k] - times[k - 1]);
          }
          const avgIntervalMins = Math.round((totalDiff / (times.length - 1)) / 60);
          if (avgIntervalMins > 0 && avgIntervalMins <= 180) {
            lineFrequencyMap.set(code, avgIntervalMins);
          }
        }
      }

      const lines = (stop.lines && stop.lines.length > 0)
        ? stop.lines.map((l) => {
            const lineCode = l.route_short_name || l.route_id;
            const realFreq = lineFrequencyMap.get(lineCode);
            return {
              code: lineCode,
              name: l.route_long_name || l.route_short_name,
              color: corDaLinha({ feedId: l.feed_id, operatorName: l.operator_name, routeColor: l.route_color, lineCode: l.route_short_name || l.route_id, lineName: l.route_long_name }),
              destination: '',
              ...(realFreq ? { frequencyMinutes: realFreq } : {}),
            };
          })
        : nextDeps.map((d) => {
            const realFreq = lineFrequencyMap.get(d.lineCode);
            return {
              code: d.lineCode,
              name: d.lineName,
              color: d.lineColor,
              destination: d.destination,
              ...(realFreq ? { frequencyMinutes: realFreq } : {}),
            };
          });

      return {
        id: stop.id,
        name: stop.name,
        operatorId: stop.feed_ids[0] || 'transportes',
        operatorName: opName,
        operators: stop.operators,
        ...(typeof stop.bearingDeg === 'number' ? { bearingDeg: stop.bearingDeg } : {}),
        transportMode: primaryMode as any,
        latitude: stop.lat,
        longitude: stop.lon,
        lat: stop.lat,
        lon: stop.lon,
        locality: stop.parent_station ? 'Interface Multimodal' : 'Portugal',
        district: 'Portugal',
        distanceMeters: distM,
        formattedDistance: formattedDist,
        walkingMinutes: walkMins,
        lines: lines,
        nextDepartures: nextDeps,
        activeAlerts: [],
        departures: stop.departures || [],
        status_notice: stop.status_notice,
        has_realtime: stop.has_realtime,
        tempo_real_indisponivel: (stop as any).tempo_real_indisponivel,
        ...((stop as any).ja_passaram ? { jaPassaram: (stop as any).ja_passaram } : {}),
        // UNIR: as partidas são pedidas à AMP pelo telemóvel (o servidor está fora de Portugal)
        ...((stop.member_stop_ids || []).some((m: string) => m.startsWith('unir:'))
          ? { unirIds: (stop.member_stop_ids || []).filter((m: string) => m.startsWith('unir:')).map((m: string) => m.slice(5)) }
          : {}),
      };
    });

    // Paragens com o mesmo nome (uma de cada lado da rua): mostra o sentido de cada uma
    {
      const normalizar = (n: string) => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
      const grupos = new Map<string, number[]>();
      mappedStops.forEach((s, i) => {
        const k = normalizar(s.name);
        if (!k) return;
        grupos.set(k, [...(grupos.get(k) || []), i]);
      });
      for (const indices of grupos.values()) {
        if (indices.length < 2) continue;
        const sentidos = indices.map((i) => getSentidoParagem(enrichedStops[i].member_stop_ids || [enrichedStops[i].id]));
        indices.forEach((i, pos) => {
          const meu = sentidos[pos];
          const s: any = mappedStops[i];
          if (meu.soChegadas) {
            s.direction = 'Só chegadas · fim de linha';
            s.arrivalsOnly = true;
            return;
          }
          // Destinos que as outras paragens com o mesmo nome não têm (o que as distingue)
          const dosOutros = new Set(
            sentidos.filter((_, j) => j !== pos).flatMap((o) => o.destinos.map((d) => d.toLowerCase())),
          );
          const proprios = meu.destinos.filter((d) => !dosOutros.has(d.toLowerCase()));
          // UNIR: nos grandes interfaces (ex.: D. João II) há várias paragens com o mesmo nome e
          // muitas linhas; mostra o que distingue esta das outras, mesmo com muitos destinos
          const soUnir = (enrichedStops[i].member_stop_ids || [enrichedStops[i].id]).every((m: string) => m.startsWith('unir:'));
          if (soUnir && proprios.length > 0) {
            s.direction = proprios.slice(0, 2).join(' · ');
            return;
          }
          // Paragens com linhas para muitos lados (ex.: São Bento): o "sentido" confundia mais do que ajudava
          if (meu.destinos.length === 0 || meu.destinos.length >= 4) return;
          s.direction = (proprios.length > 0 ? proprios : meu.destinos).slice(0, 2).join(' · ');
        });
      }
    }

    // Format vehicles to exact NearbyVehicleItem contract expected by PertoView (< 3 km)
    const mappedVehicles = liveVehicles
      .map((v) => {
        const distM = Math.round(StopsEngine.calculateDistanceMeters(lat, lon, v.lat, v.lon));
        return {
          id: v.id,
          vehicleId: v.id,
          agencyId: v.operator.toLowerCase().replace(/\s+/g, '_'),
          agencyName: v.operator,
          lineCode: v.line_id || 'BUS',
          lineName: `Carreira ${v.line_id}`,
          lineColor: corDaLinha({ operatorName: v.operator, lineCode: v.line_id }),
          latitude: v.lat,
          longitude: v.lon,
          lat: v.lat,
          lon: v.lon,
          distanceMeters: distM,
          formattedDistance: distM >= 1000 ? `${(distM / 1000).toFixed(1)} km` : `${distM} m`,
          bearing: v.bearing,
          speed: v.speed,
          currentStatus: v.speed && v.speed > 5 ? 'Em circulação' : 'Parado',
          statusLabel: v.speed && v.speed > 5 ? 'Em circulação' : 'Parado',
          timestamp: v.timestamp,
        };
      })
      .filter((v) => v.distanceMeters <= 3000);

    // Filter alerts to ONLY those whose affected stops or routes are inside the radius (Rule 5)
    const nearbyStopIdSet = new Set<string>();
    const nearbyLineCodeSet = new Set<string>();

    enrichedStops.forEach((s) => {
      nearbyStopIdSet.add(s.id);
      s.member_stop_ids.forEach((id) => {
        nearbyStopIdSet.add(id);
        const colonIdx = id.indexOf(':');
        if (colonIdx !== -1) nearbyStopIdSet.add(id.slice(colonIdx + 1));
      });
      (s.lines || []).forEach((l: any) => {
        const code = l.code || l.route_short_name;
        if (code) {
          nearbyLineCodeSet.add(String(code).toLowerCase());
          nearbyLineCodeSet.add(String(code).replace(/[^a-z0-9]/gi, '').toLowerCase());
        }
      });
      (s.departures || []).forEach((d: any) => {
        const code = d.route_short_name || d.lineCode;
        if (code) {
          nearbyLineCodeSet.add(String(code).toLowerCase());
          nearbyLineCodeSet.add(String(code).replace(/[^a-z0-9]/gi, '').toLowerCase());
        }
      });
    });

    // Códigos de linha repetem-se entre operadores (ex.: a linha 3506 da Carris Metropolitana, no
    // Seixal, e linhas da UNIR na Maia): um aviso só vale perto se o operador dele também serve aqui
    const normOperador = (t: unknown) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const operadoresPerto = new Set<string>();
    enrichedStops.forEach((s: any) => (s.operators || []).forEach((o: string) => { const n = normOperador(o); if (n) operadoresPerto.add(n); }));
    const operadorServeAqui = (operador: unknown) => {
      const n = normOperador(operador);
      if (!n) return true; // aviso sem operador: não há como excluir
      for (const o of operadoresPerto) if (o.includes(n) || n.includes(o)) return true;
      return false;
    };

    // Greve de um operador que serve aqui (a decorrer ou nas próximas 24 h, véspera incluída): aparece mesmo sem linhas no
    // aviso (a greve da CP ou da Metro do Porto vale para a rede toda). O nome compara-se por palavras ("cp" não é "stcp").
    const agoraNearby = Date.now();
    const operadorPorPalavras = (operador: unknown) => {
      const n = normOperador(operador);
      if (!n) return false;
      for (const o of operadoresPerto) if (` ${o} `.includes(` ${n} `) || ` ${n} `.includes(` ${o} `)) return true;
      return false;
    };
    const greveAqui = (alert: any) => {
      if (alert?.tipo !== 'greve' || alert.status === 'Cancelado' || alert.status === 'Terminado' || !operadorPorPalavras(alert.operador)) return false;
      const ini = Date.parse(String(alert.start_datetime || ''));
      if (!Number.isFinite(ini)) return false;
      const fim = alert.end_datetime ? Date.parse(String(alert.end_datetime)) : ini + 30 * 3600_000;
      const vespera = alert.vespera_desde ? Date.parse(String(alert.vespera_desde)) : NaN;
      const comeca = Number.isFinite(vespera) ? Math.min(ini, vespera) : ini;
      return fim > agoraNearby && comeca - agoraNearby < 24 * 3600_000;
    };
    const nearbyAlerts = allAlerts.filter((alert: any) => {
      if (greveAqui(alert)) return true;
      if (Array.isArray(alert.paragens) && alert.paragens.length > 0 && operadorServeAqui(alert.operador)) {
        if (alert.paragens.some((p: string) => nearbyStopIdSet.has(p) || nearbyStopIdSet.has(`stop-${p}`))) {
          return true;
        }
      }
      if (Array.isArray(alert.linhas) && alert.linhas.length > 0 && operadorServeAqui(alert.operador)) {
        if (
          alert.linhas.some((l: string) => {
            const clean = String(l).toLowerCase();
            const cleanAlnum = clean.replace(/[^a-z0-9]/gi, '');
            return nearbyLineCodeSet.has(clean) || nearbyLineCodeSet.has(cleanAlnum);
          })
        ) {
          return true;
        }
      }
      return false;
    });

    return res.json({
      // Fins de linha (só chegadas) vão para o fim: não servem para apanhar transporte
      stops: [...mappedStops.filter((s: any) => !s.arrivalsOnly), ...mappedStops.filter((s: any) => s.arrivalsOnly)],
      vehicles: mappedVehicles,
      // greves primeiro (é o que mais muda o dia de quem vai apanhar transporte)
      alerts: [...nearbyAlerts.filter((a: any) => a.tipo === 'greve'), ...nearbyAlerts.filter((a: any) => a.tipo !== 'greve')],
      radiusMeters: raioUsado,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    if (err?.message?.includes('malformed')) {
      console.warn('[Nearby Transit API] Anomalia na imagem da base de dados detetada. A recarregar ligação só-leitura...');
      reloadDatabaseConnection();
    } else {
      console.warn('[Nearby Transit API] Aviso na obtenção de transportes próximos:', err?.message || err);
    }
    // Requirement 3: Um erro num operador nunca pode fazer falhar o Perto nem o mapa inteiros
    return res.json({
      stops: [],
      vehicles: [],
      alerts: [],
      radiusMeters: Number(req.query.radius) || 500,
      timestamp: new Date().toISOString(),
    });
  }
});

// Paragens de uma célula do mapa (≈1 km × 1 km): o "Perto" pede as células por onde o utilizador arrasta
// o mapa. Resposta leve (nome, sítio, modo; sem linhas nem partidas) e guardada no servidor e no telemóvel.
const CELULA_LAT = 0.01;
const CELULA_LON = 0.012;
const CELULAS_MAX = 600;
const CELULAS_VALIDADE_MS = 15 * 60_000;
const celulasParagens = new Map<string, { t: number; corpo: string }>();
const celulasEmCurso = new Map<string, Promise<string>>();

async function corpoDaCelula(i: number, j: number): Promise<string> {
  const arredondar = (n: number) => Math.round(n * 1e6) / 1e6;
  const minLat = arredondar(i * CELULA_LAT);
  const maxLat = arredondar((i + 1) * CELULA_LAT);
  const minLon = arredondar(j * CELULA_LON);
  const maxLon = arredondar((j + 1) * CELULA_LON);
  const lista = await StopsEngine.getNearbyUnifiedStops(
    (minLat + maxLat) / 2,
    (minLon + maxLon) / 2,
    10_000_000,
    0,
    { box: { minLat, maxLat, minLon, maxLon }, semLinhas: true, exato: true, rawLimit: 6000 },
  );
  const paragens = lista.map((p) => {
    const unir = (p.member_stop_ids || []).filter((m: string) => m.startsWith('unir:')).map((m: string) => m.slice(5));
    return {
      id: p.id,
      nome: p.name,
      lat: p.lat,
      lon: p.lon,
      modo: modoPrincipalParagem(p.modes[0]),
      op: p.operators[0] || 'Transportes',
      operators: p.operators,
      ...(typeof p.bearingDeg === 'number' ? { bearingDeg: p.bearingDeg } : {}),
      ...(unir.length ? { unir } : {}),
    };
  });
  return JSON.stringify({ i, j, paragens });
}

app.get('/api/transit/stops-cell', async (req: Request, res: Response) => {
  try {
    const i = Number(req.query.i);
    const j = Number(req.query.j);
    // Só células de Portugal (continente e ilhas)
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 2990 || i > 4300 || j < -2800 || j > -400) {
      return res.status(400).json({ error: 'Célula inválida.' });
    }
    if (!isDadosProntosPronto()) {
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ status: 'loading', isLoading: true, i, j, paragens: [] });
    }
    const chave = `${i},${j}`;
    const guardada = celulasParagens.get(chave);
    let corpo: string;
    if (guardada && Date.now() - guardada.t <= CELULAS_VALIDADE_MS) {
      corpo = guardada.corpo;
      // Usada agora: passa para o fim (as mais antigas saem primeiro)
      celulasParagens.delete(chave);
      celulasParagens.set(chave, guardada);
    } else {
      if (guardada) celulasParagens.delete(chave);
      let emCurso = celulasEmCurso.get(chave);
      if (!emCurso) {
        emCurso = corpoDaCelula(i, j).finally(() => celulasEmCurso.delete(chave));
        celulasEmCurso.set(chave, emCurso);
      }
      corpo = await emCurso;
      celulasParagens.set(chave, { t: Date.now(), corpo });
      while (celulasParagens.size > CELULAS_MAX) {
        const maisAntiga = celulasParagens.keys().next().value;
        if (maisAntiga === undefined) break;
        celulasParagens.delete(maisAntiga);
      }
    }
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.type('application/json').send(corpo);
  } catch (err: any) {
    if (err?.message?.includes('malformed')) reloadDatabaseConnection();
    else console.warn('[stops-cell] Aviso:', err?.message || err);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).json({ error: 'Erro ao obter as paragens da zona.' });
  }
});

app.get('/api/transit/destinations', async (req: Request, res: Response) => {
  // Uma pesquisa a cada letra escrita: 150 por minuto chegam a uma pessoa
  if (!dentroDoLimite(`destinos:${ipDe(req)}`, 150, 60_000)) {
    res.setHeader('Retry-After', '20');
    return res.status(429).json({ error: 'Demasiadas pesquisas. Tenta daqui a pouco.', suggestions: [] });
  }
  try {
    const q = String(req.query.q || '').slice(0, 100);
    const lat = req.query.lat ? Number(req.query.lat) : undefined;
    const lon = req.query.lon ? Number(req.query.lon) : undefined;

    const suggestions = await searchDestinationSuggestions(q, Number.isFinite(lat) ? lat : undefined, Number.isFinite(lon) ? lon : undefined);
    // A mesma pesquisa no mesmo sítio repete-se ao apagar e reescrever; respostas vazias não ficam no browser
    res.setHeader('Cache-Control', cacheControlDestinos(suggestions.length));
    return res.json({ suggestions, total: suggestions.length });
  } catch (err: any) {
    console.error('[Destinations API] Erro:', err);
    return res.status(500).json({ error: 'Erro ao pesquisar destinos.', details: err.message });
  }
});

// Caminho a pé pelas ruas entre dois pontos (para desenhar no mapa os troços a pé de uma viagem, em vez da linha reta)
app.get('/api/transit/caminho-a-pe', (req: Request, res: Response) => {
  if (!dentroDoLimite(`ape:${ipDe(req)}`, 120, 60_000)) {
    res.setHeader('Retry-After', '20');
    return res.status(429).json({ error: 'Demasiados pedidos.', caminho: null });
  }
  const [aLat, aLon] = String(req.query.de || '').split(',').slice(0, 2).map(Number);
  const [bLat, bLon] = String(req.query.para || '').split(',').slice(0, 2).map(Number);
  if (![aLat, aLon, bLat, bLon].every(Number.isFinite) || Math.abs(aLat) > 90 || Math.abs(bLat) > 90) {
    return res.status(400).json({ error: 'Coordenadas inválidas.', caminho: null });
  }
  try {
    const r = caminhoAPe(aLat, aLon, bLat, bLon);
    // As ruas mudam pouco: o mesmo pedido (a app arredonda as posições a ~1 m) serve um dia inteiro
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.json(r ? { caminho: r.caminho, metros: r.metros } : { caminho: null });
  } catch (err) {
    console.error('[Caminho a pé] Erro:', err);
    return res.json({ caminho: null });
  }
});

const planosRecentes = memoComJuncao<Awaited<ReturnType<typeof planearViagem>>>({ max: 300, validadeMs: 20_000 });
/** No máximo 4 planeamentos ao mesmo tempo; os outros esperam a vez (fila de 30; cheia = 503) */
const MAX_PLANOS = 4, MAX_FILA_PLANOS = 30;
let planosACorrer = 0;
const filaPlanos: Array<() => void> = [];
class FilaCheia extends Error {}
async function naVez<T>(f: () => Promise<T>): Promise<T> {
  if (planosACorrer >= MAX_PLANOS) {
    if (filaPlanos.length >= MAX_FILA_PLANOS) throw new FilaCheia('fila cheia');
    await new Promise<void>((ok) => filaPlanos.push(ok));
  }
  planosACorrer++;
  try { return await f(); } finally {
    planosACorrer--;
    filaPlanos.shift()?.();
  }
}

app.get('/api/transit/plan-route', async (req: Request, res: Response) => {
  // Um planeamento leva de 50 ms a ~4 s (viagens longas), já sem prender o servidor (a pesquisa cede a vez de ~15 em ~15 ms).
  // Por endereço, 20 por minuto chegam a uma pessoa; 900 por minuto no total; no máximo 4 a calcular ao mesmo tempo
  // (os outros esperam a vez, até 30 na fila), para um robô não pôr o servidor a planear o tempo todo.
  if (!dentroDoLimite(`plano:${ipDe(req)}`, 20, 60_000) || !dentroDoLimite('plano', 900, 60_000)) {
    res.setHeader('Retry-After', '30');
    return res.status(429).json({ error: 'Demasiados pedidos de percurso. Tenta daqui a pouco.' });
  }
  try {
    const originLat = Number(req.query.originLat);
    const originLon = Number(req.query.originLon);
    const destLat = Number(req.query.destLat);
    const destLon = Number(req.query.destLon);
    const destName = String(req.query.destName || 'Destino');

    if (isNaN(originLat) || isNaN(originLon) || isNaN(destLat) || isNaN(destLon)) {
      return res.status(400).json({ error: 'Coordenadas de origem ou destino inválidas.' });
    }

    const t0 = Date.now();
    // Partir a outra hora (opcional): ?quando=2026-10-12T08:30 (hora local da origem) ou ISO completo
    const quandoTxt = typeof req.query.quando === 'string' ? req.query.quando : '';
    let quando = new Date();
    if (quandoTxt) {
      const d = DateTime.fromISO(quandoTxt, { zone: zonaDoPonto(originLat, originLon) });
      if (d.isValid) quando = d.toJSDate();
    }
    // ponte=0: a app já está a continuar uma viagem a partir de uma paragem da UNIR (não voltar a propor outra ponte)
    // nv=0|1|2: a app usa o modo geral da UNIR (combinações de qualquer tipo; o nível é a profundidade da continuação)
    const nv = req.query.nv === undefined ? undefined : Math.max(0, Math.min(2, Number(req.query.nv) || 0));
    // Pedidos iguais ao mesmo tempo (duplo toque, atualizar) partilham o cálculo; o resultado fica 20 s em memória. Só vale para "agora":
    // com hora marcada a chave leva a hora pedida.
    const chavePlano = [originLat, originLon, destLat, destLon].map((n) => n.toFixed(5)).join(',') + `|${destName}|${quandoTxt || Math.floor(Date.now() / 20_000)}|${String(req.query.ponte)}|${nv ?? '-'}`;
    // op=unir: só as viagens desse operador
    const op = typeof req.query.op === 'string' && /^[a-z0-9_-]{2,40}$/i.test(req.query.op) ? req.query.op : '';
    const pontos = [originLat, originLon, destLat, destLon, destName, quando, { ponte: String(req.query.ponte) !== '0', nivel: nv }] as const;
    const routeData = await planosRecentes(`${chavePlano}|${op}`, () => naVez(() => (op ? planearPorOperador(op, ...pontos) : planearViagem(...pontos))));
    console.log(`[Planeador] ${routeData.routes.length} percursos + ${routeData.unir.length} UNIR + ${routeData.hibridas?.length || 0}/${routeData.pontes?.length || 0} híbridas + ${routeData.ligacoes?.length ?? '-'} gerais em ${Date.now() - t0} ms`);
    // procura (privado, agregado em zonas de ~1 km): só o pedido da pessoa, não as continuações da UNIR (ponte=0 / nv)
    if (String(req.query.ponte) !== '0' && nv === undefined) {
      registarProcura({ oLat: originLat, oLon: originLon, dLat: destLat, dLon: destLon, quando, agente: String(req.headers['user-agent'] || ''),
        rotas: routeData.routes as any, extras: (routeData.unir?.length || 0) + (routeData.hibridas?.length || 0) + (routeData.pontes?.length || 0) });
    }
    // Atrasos medidos por linha e hora: em ensaio, só para a administração (ver fiabilidade.ts)
    if (process.env.PAROU_FIABILIDADE !== 'admin' || pedidoDeAdmin(req)) return res.json({ ...routeData, routes: comFiabilidade(routeData.routes as any, quando) });
    return res.json(routeData);
  } catch (err: any) {
    if (err instanceof FilaCheia) { res.setHeader('Retry-After', '10'); return res.status(503).json({ error: 'Muitos pedidos de percurso agora. Tenta daqui a pouco.' }); }
    if (err instanceof PlaneadorAPreparar) { res.setHeader('Retry-After', '3'); return res.status(503).json({ error: 'A preparar os percursos. Tenta daqui a uns segundos.' }); }
    console.error('[Plan Route API] Erro:', err);
    return res.status(500).json({ error: 'Erro ao planear rota de transporte público.', details: err.message });
  }
});

// Automated Polling System:
// - 60s for realtime feeds (Carris Metropolitana GTFS-RT, Central Alerts)
// - 300s (5 min) default for general feeds (IPMA, RSS, Metro)
function startScheduledPolling() {
  console.log('[Polling Engine] Agendador iniciado: 60s para fontes tempo-real (GTFS-RT, Alertas Centrais) e 5 min por defeito para as restantes.');

  // Immediate probe of lightweight public sources & alerts on server startup
  setTimeout(async () => {
    try {
      console.log('[Polling Engine] Probing inicial de fontes públicas em curso...');
      await sincronizarFontesOficiais();
      console.log('[Catalog Engine] Probing inicial do catálogo nacional de transportes...');
      await probeAllCatalogEntries();
      console.log('[Central Alerts] Probing inicial do Centro de Alertas...');
      await runCentralAlertsSync();
    } catch (err) {
      console.warn('[Polling Engine] Probing inicial aviso:', err);
    }
  }, 1000);

  // Periodic catalog re-verification (every 10 minutes)
  setInterval(async () => {
    try {
      console.log('[Catalog Engine] Revalidação periódica do catálogo nacional de transportes...');
      await probeAllCatalogEntries();
    } catch (err) {
      console.warn('[Catalog Engine] Revalidação catálogo aviso:', err);
    }
  }, 10 * 60 * 1000);

  // Realtime polling (every 60 seconds)
  setInterval(async () => {
    try {
      await syncCarrisMetropolitanaApi();
      await ingestCarrisMetropolitana();
      await runCentralAlertsSync();
    } catch (err) {
      console.warn('[Polling Engine 60s GTFS-RT] Aviso:', err);
    }
  }, 60 * 1000);

  // General feeds polling (every 300 seconds / 5 min)
  setInterval(async () => {
    try {
      console.log('[Polling Engine 5 min] Sincronização periódica geral das fontes...');
      await sincronizarFontesOficiais();
    } catch (err) {
      console.warn('[Polling Engine 5 min] Aviso:', err);
    }
  }, 5 * 60 * 1000);
}

// Estatísticas próprias: no servidor real o Caddy responde a /_e.js e /_e antes de chegar aqui.
// Fora dele (testes, desenvolvimento) o script fica vazio e os envios são ignorados, sem erros na consola.
app.get('/_e.js', (_req: Request, res: Response) => {
  res.type('application/javascript').setHeader('Cache-Control', 'no-store');
  res.send('/* estatísticas: só no servidor real */');
});
app.post('/_e', (_req: Request, res: Response) => { res.status(204).end(); });

// ==========================================
// SEO TECHNICAL ENDPOINTS: robots.txt & sitemap.xml
// ==========================================
// /favicon.ico (pedido por browsers antigos e por ferramentas de SEO): o ícone é o SVG
app.get('/favicon.ico', (_req: Request, res: Response) => res.redirect(301, '/favicon.svg'));
app.get('/robots.txt', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  // Só o parou.pt aparece no Google (o endereço de teste do servidor não)
  const host = String(req.headers.host || '').toLowerCase();
  if (host && !/(^|\.)parou\.pt(:\d+)?$/.test(host) && !host.startsWith('localhost')) {
    return res.send('User-agent: *\nDisallow: /\n');
  }
  res.send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /debug/\nDisallow: /pesquisa\nDisallow: /en/pesquisa\nDisallow: /de/pesquisa\nDisallow: /fr/pesquisa\nDisallow: /_estado\nDisallow: /*?reportId=\nDisallow: /*?local=\n\nSitemap: https://parou.pt/sitemap.xml\n`);
});

// Relatórios automáticos do planeador quando uma ligação UNIR falha (só linhas e códigos de paragens, sem dados pessoais).
// Guarda só os 12 mais recentes.
function guardarDiagnostico(prefixo: string, txt: string) {
  const pasta = process.env.PAROU_DATA_DIR || '/tmp/parou-dados';
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, `${prefixo}-${Date.now()}.json`), txt);
  const re = new RegExp(`^${prefixo}-\\d+\\.json$`);
  const antigos = fs.readdirSync(pasta).filter((f) => re.test(f)).sort().reverse().slice(12);
  for (const f of antigos) { try { fs.unlinkSync(path.join(pasta, f)); } catch {} }
}
app.post('/api/diagnostico-unir', (req: Request, res: Response) => {
  try {
    if (!dentroDoLimite(`diag-unir:${ipDe(req)}`, 6, 3600_000) || !dentroDoLimite('diag-unir', 60, 3600_000)) return res.status(429).json({ ok: false });
    const txt = JSON.stringify(req.body || {}).slice(0, 20_000);
    guardarDiagnostico('diag-unir', txt);
    console.log(`[Diag UNIR] relatório recebido (${txt.length} bytes)`);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false });
  }
});

// (sitemap.xml: ver src/server/seo/paginas.ts — índice com páginas, linhas e paragens)

// ==========================================
// FEED CATALOG, INGESTION & COVERAGE API
// ==========================================
import { getCoverageReport, testFeedConnection } from './src/server/coverageService';
import { getFetchLogs, getFeedById, upsertFeed, getDatabase } from './src/server/db/gtfsDatabase';
import { SEED_FEEDS } from './src/server/gtfsSeedRegistry';
import { seedFeedsIfEmpty } from './src/server/db/gtfsDatabase';
import { triggerIngestAll, triggerIngestSingle, isIngestionRunning } from './src/server/gtfsIngestionService';
const startBackgroundWorker = (): void => {};
const triggerDiscovery = (): void => {};
import { FeedItem } from './src/types/coverage';

// 1. Get full coverage report (table, totals, expected networks checklist)
app.get('/api/coverage', (_req: Request, res: Response) => {
  try {
    const report = getCoverageReport();
    res.setHeader('Cache-Control', 'public, max-age=120');
    // nunca mostrar chaves de acesso dos operadores, mesmo vazias
    return res.json(JSON.parse(JSON.stringify(report, (k, v) => (k === 'auth_key' || k === 'authKey' || k === 'apiKey' ? undefined : v))));
  } catch (err: any) {
    console.error('[API /coverage] Erro:', err);
    return res.status(500).json({ error: 'Erro ao gerar relatório de cobertura', details: err?.message });
  }
});

// 1b. Test feed connection & validate GTFS zip (Requirement 1)
app.post('/api/coverage/test-connection', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const { feedId, url } = req.body;
    if (!feedId && !url) {
      return res.status(400).json({ error: 'feedId ou url é obrigatório para testar ligação.' });
    }
    const result = await testFeedConnection(feedId || 'manual', url);
    return res.json(result);
  } catch (err: any) {
    console.error('[API /coverage/test-connection] Erro:', err);
    return res.status(500).json({ error: 'Erro ao testar ligação', details: err?.message });
  }
});

// 2. Get fetch audit logs (MANDATORY RULE 4: log every fetch URL, status, bytes, duration, time)
app.get('/api/coverage/logs', exigirAdmin, (req: Request, res: Response) => {
  try {
    const limit = Math.min(parseInt(String(req.query.limit || '100'), 10), 300);
    const logs = getFetchLogs(limit);
    return res.json({ logs, total: logs.length });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao obter logs de fetch', details: err?.message });
  }
});

// 3. Trigger manual re-run of all feeds import
app.post('/api/coverage/reingest-all', exigirAdmin, async (_req: Request, res: Response) => {
  try {
    void atualizarDados();
    return res.json({ success: true, message: 'A verificar se há dados novos.' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao verificar dados novos', details: err?.message });
  }
});

app.post('/api/coverage/run-discovery', exigirAdmin, async (_req: Request, res: Response) => {
  try {
    void atualizarDados();
    return res.json({ success: true, message: 'A verificar se há dados novos.' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao verificar dados novos', details: err?.message });
  }
});

// 4. Manual Add Feed (Form "Adicionar feed": URL, type, operator name, optional key)
app.post('/api/feeds/manual', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const { url, feed_type, operator_name, mode, key } = req.body;
    if (!url || !url.startsWith('http')) {
      return res.status(400).json({ error: 'URL do feed é obrigatório e deve começar por http/https.' });
    }
    if (!operator_name) {
      return res.status(400).json({ error: 'Nome do operador é obrigatório.' });
    }

    const feedId = `manual_${operator_name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 20)}_${Date.now().toString(36)}`;
    const newFeed: FeedItem = {
      id: feedId,
      operator_name,
      mode: mode || 'Autocarro',
      feed_type: feed_type === 'gtfs_rt' ? 'gtfs_rt' : 'gtfs',
      source_origin: 'manual',
      url,
      auth_key: key || undefined,
      auth_type: key ? 'api_key' : 'none',
      status: 'queued',
      progress: 'queued',
      lines_count: 0,
      stops_count: 0,
      trips_count: 0,
      realtime_entities: feed_type === 'gtfs_rt' ? 'Tempo Real GTFS-RT' : 'Nenhum',
    };

    upsertFeed(newFeed);
    return res.json({ success: true, feed: newFeed });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao adicionar feed manualmente', details: err?.message });
  }
});

// 5. Refresh single feed
app.post('/api/feeds/:id/refresh', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const feed = getFeedById(req.params.id);
    if (!feed) {
      return res.status(404).json({ error: 'Feed não encontrado no catálogo.' });
    }

    void atualizarDados();
    return res.json({ success: true, message: 'A verificar se há dados novos.' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao atualizar feed', details: err?.message });
  }
});

// ==========================================
// DEPARTURES & REAL-TIME API (RULES 1, 2, 3, 5)
// ==========================================
import { StopsEngine } from './src/server/stopsEngine';
import { DepartureEngine, comPrazo } from './src/server/departureEngine';
import { paragensCmParaEnriquecer } from './src/server/cmChegadas';
import { percursoDeViagem, percursoUnir, percursoPorLinha } from './src/server/percursoLinha';
import { filtrarVeiculos, lerCaixa, lerLinhas } from './src/server/veiculos';
import { metroNoMapa } from './src/server/metroNoMapa';
import { desenhosDaLinha } from './src/server/caminhos';
import { calcularABordo } from './src/server/aBordo';
import { horarioDoDia, lerDataPedida } from './src/server/horarioDoDia';
import { grevesAgora } from './src/server/grevesPlaneador';
import { marcarGrevesNasPartidas, marcarGrevesPorOrigem, semRepetidas } from './src/server/grevesPartidas';

/** Linhas perto de ti: cada partida com a greve/aviso do operador (a lista vem da cache; a marca é posta a cada pedido) */
function marcarGrevesNasLinhas(lines: Array<{ departures?: any[] }>): void {
  try {
    const db = getDatabase();
    const greves = grevesAgora();
    for (const l of lines || []) marcarGrevesPorOrigem(db, l.departures || [], greves);
  } catch (e) {
    console.error('[greves nas linhas perto]', e);
  }
}

const nomesDasParagens = new Map<string, string | undefined>();
function nomeDaParagem(id: string): string | undefined {
  if (!nomesDasParagens.has(id)) {
    try { nomesDasParagens.set(id, (getDatabase().prepare('SELECT stop_name AS n FROM stops WHERE stop_id = ?').get(id) as any)?.n); } catch { return undefined; }
    if (nomesDasParagens.size > 20000) nomesDasParagens.clear();
  }
  return nomesDasParagens.get(id);
}

/** Partidas de uma paragem com a greve de cada uma (aviso do operador) e o resumo dos avisos por cima */
function comGreves<T extends { departures?: any[]; partidas?: any[] }>(r: T): T & { greves?: any[] } {
  try {
    const db = getDatabase();
    const nomes = new Map<string, string | undefined>();
    const nome = (id: string) => {
      if (!nomes.has(id)) nomes.set(id, (db.prepare('SELECT stop_name AS n FROM stops WHERE stop_id = ?').get(id) as any)?.n);
      return nomes.get(id);
    };
    const greves = marcarGrevesNasPartidas(db, (r.departures || r.partidas || []) as any[], grevesAgora(), nome);
    // cópia por fora (a resposta pode vir da cache): só o resumo muda
    const { greves: _antigas, ...resto } = r as any;
    if (Array.isArray(resto.departures)) resto.departures = semRepetidas(resto.departures);
    if (Array.isArray(resto.partidas)) resto.partidas = semRepetidas(resto.partidas);
    return (greves.length ? { ...resto, greves } : resto) as T & { greves?: any[] };
  } catch (e) {
    console.error('[greves nas partidas]', e);
    return r;
  }
}
import { cidadesValidas, linhasDasCidades } from './src/server/linhasDasCidades';
import { CIDADES } from './src/data/cidades';
import { DebugEngine } from './src/server/debugEngine';

// 1. Unified Stop Details & Departures (Lists every line and operator serving it)
app.get('/api/transit/stop/:id', async (req: Request, res: Response) => {
  try {
    const stopId = req.params.id;
    // ?ultimas=1[&data=AAAA-MM-DD]: a última partida de cada linha nesse dia (escolher a hora no Perto)
    if (req.query.ultimas === '1') {
      const dia = req.query.data === undefined ? undefined : lerDataPedida(req.query.data);
      if (dia === null) return res.status(400).json({ error: 'Data inválida (de ontem até daqui a uma semana, AAAA-MM-DD).' });
      return res.json(comGreves(await DepartureEngine.ultimasPorLinha(stopId, dia)));
    }
    // ?time=<ISO com fuso>: partidas a partir dessa hora (de ontem até daqui a 7 dias)
    let timeParam = typeof req.query.time === 'string' ? req.query.time : undefined;
    if (timeParam) {
      const paragem = await StopsEngine.getUnifiedStopById(stopId);
      const zona = zonaDoPonto(paragem?.lat, paragem?.lon);
      const pedida = DateTime.fromISO(timeParam, { zone: zona });
      if (!pedida.isValid || pedida.toMillis() < Date.now() - 86_400_000 || pedida.toMillis() > Date.now() + 7 * 86_400_000) {
        return res.status(400).json({ error: 'Hora inválida (de ontem até daqui a 7 dias).' });
      }
      timeParam = pedida.toISO() || undefined;
    }
    // ?linhas=1 (paragem aberta na app): a próxima partida de cada linha + as seguintes
    const umaPorLinha = req.query.linhas === '1';
    const data = await DepartureEngine.nextDepartures(stopId, timeParam || new Date(), 15, { umaPorLinha });
    return res.json(comGreves(data));
  } catch (err: any) {
    console.error('[API /transit/stop/:id] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter partidas da paragem', details: err?.message });
  }
});

// Percurso de uma linha (paragens por ordem, com coordenadas e horas) para desenhar no mapa:
//   ?trip=<trip_id>&stop=<paragem de onde parte>[&rota=<route_id>&dest=<destino>]   (linhas com horários na base; rota e destino servem se o trip_id do tempo real não existir no horário)
//   ?rota=<route_id>&stop=<paragem>&dest=<destino>   (sem trip_id: a viagem da mesma linha que acaba nesse destino; sem horas)
//   ?route=<linha UNIR>&stop=<paragem>&sentido=<n>&destino=<texto>   (UNIR)
app.get('/api/transit/percurso', (req: Request, res: Response) => {
  try {
    const txt = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '');
    const stop = txt(req.query.stop);
    const trip = txt(req.query.trip);
    const route = txt(req.query.route);
    const rota = txt(req.query.rota);
    const percurso = trip
      ? (percursoDeViagem(trip, stop || undefined) || (rota && stop ? percursoPorLinha(rota, txt(req.query.dest) || undefined, stop) : null))
      : route && stop
        ? percursoUnir(route, stop, txt(req.query.sentido) || undefined, txt(req.query.destino) || undefined, txt(req.query.hora) || undefined)
        // Partida sem viagem identificada (só se sabe a linha, o destino e a paragem): usa uma viagem da mesma linha
        : rota && stop
          ? percursoPorLinha(rota, txt(req.query.dest) || undefined, stop)
          : null;
    if (!percurso) return res.status(404).json({ error: 'Percurso indisponível para esta linha.' });
    res.set('Cache-Control', 'public, max-age=300');
    return res.json(percurso);
  } catch (err: any) {
    console.error('[API /transit/percurso] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter o percurso da linha' });
  }
});

// 2. Search / List Unified Stops across ALL feeds
app.get('/api/transit/stops', async (req: Request, res: Response) => {
  try {
    if (!isDadosProntosPronto()) {
      const estado = getEstadoDadosProntos();
      return res.json({
        status: 'loading',
        isLoading: true,
        message: estado.message || 'A carregar horários…',
        totalOperators: estado.totalOperators,
        loadedOperators: estado.loadedOperators,
        stops: [],
        total: 0,
      });
    }
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
    if (q) {
      if (!dentroDoLimite(`pesquisa:${ipDe(req)}`, 240, 60_000)) return res.status(429).json({ error: 'Demasiadas pesquisas seguidas. Tenta outra vez daqui a um minuto.' });
      const stops = await StopsEngine.searchUnifiedStops(q, 30);
      return res.json({ stops, total: stops.length });
    }
    const stops = await StopsEngine.getUnifiedStops();
    return res.json({ stops: stops.slice(0, 100), total: stops.length });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao listar paragens', details: err?.message });
  }
});

// 3. Live Vehicles API (Rule 3 & 4: server cache 15s, vehicles on map only, no invented ETAs)
app.get('/api/transit/vehicles', async (_req: Request, res: Response) => {
  try {
    const vehicles = await comPrazo(RealtimeEngine.getLiveVehicles(), 8000, []);
    res.setHeader('Cache-Control', 'public, max-age=5');
    return res.json({ vehicles, total: vehicles.length, live_sources: estadoFontesLive(), timestamp: new Date().toISOString() });
  } catch (err: any) {
    return res.status(500).json({ error: 'Erro ao obter veículos em direto', details: err?.message });
  }
});

// Autocarros em direto (STCP e Carris Metropolitana) para o mapa: só os das linhas pedidas e/ou dentro de uma caixa.
//   ?linhas=stcp:803,cm:4436   ?caixa=sul,oeste,norte,leste   (pelo menos um dos dois)
// A posição fica só em memória no pedido; a lista vem da mesma cache de 15 s dos veículos.
// Desenhos (pela estrada) de uma linha com autocarros em direto, para o mapa os pôr a andar pelas ruas
app.get('/api/transit/desenhos-linha', (req: Request, res: Response) => {
  try {
    const op = typeof req.query.op === 'string' ? req.query.op.slice(0, 8) : '';
    const linha = typeof req.query.linha === 'string' ? req.query.linha.slice(0, 20) : '';
    const desenhos = desenhosDaLinha(op, linha);
    res.set('Cache-Control', 'public, max-age=3600');
    return res.json({ desenhos });
  } catch (err: any) {
    console.error('[API /transit/desenhos-linha] Erro:', err);
    return res.status(500).json({ desenhos: [] });
  }
});

// Metro do Porto a andar no mapa, pelo horário (sem GPS: a app diz que é uma estimativa)
app.get('/api/transit/metro-no-mapa', (_req: Request, res: Response) => {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json(metroNoMapa());
  } catch (err: any) {
    console.error('[API /transit/metro-no-mapa] Erro:', err);
    return res.status(500).json({ error: 'Erro ao calcular onde vão os metros' });
  }
});

app.get('/api/transit/veiculos', async (req: Request, res: Response) => {
  try {
    const linhas = lerLinhas(req.query.linhas);
    const caixa = lerCaixa(req.query.caixa);
    if (!linhas.size && !caixa) return res.status(400).json({ error: 'Indica as linhas ou uma caixa do mapa.' });
    const todos = await comPrazo(RealtimeEngine.getLiveVehicles(), 8000, []);
    const veiculos = filtrarVeiculos(todos, { linhas, caixa });
    res.set('Cache-Control', 'no-store');
    return res.json({ veiculos, agora: Math.floor(Date.now() / 1000) });
  } catch (err: any) {
    console.error('[API /transit/veiculos] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter os autocarros em direto' });
  }
});

// "A bordo": percurso e paragens seguintes do autocarro em que a pessoa está.
//   ?veiculo=<id>[&desde=<segmento onde ia>][&completo=1]   (sem `completo` não repete a lista de paragens)
app.get('/api/transit/a-bordo', async (req: Request, res: Response) => {
  try {
    const id = typeof req.query.veiculo === 'string' ? req.query.veiculo.slice(0, 80) : '';
    if (!id) return res.status(400).json({ error: 'Indica o veículo.' });
    const desdeN = Number(req.query.desde);
    const r = await calcularABordo(id, {
      desde: Number.isFinite(desdeN) && desdeN >= 0 ? Math.floor(desdeN) : undefined,
      completo: req.query.completo === '1',
    });
    res.set('Cache-Control', 'no-store');
    if (!r.ok) return res.status(404).json({ error: 'Sem sinal deste autocarro.' });
    return res.json({ ...r.dados, agora: Math.floor(Date.now() / 1000) });
  } catch (err: any) {
    console.error('[API /transit/a-bordo] Erro:', err);
    return res.status(500).json({ error: 'Erro ao obter o percurso do autocarro' });
  }
});

// 4. Debug Stop API & Inspection View (Rule 5)
// /debug/stop/:id lists each departure with feed, trip_id, scheduled time, real-time time, state and reason
app.get('/debug/stop/:id', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const stopId = req.params.id;
    const timeParam = typeof req.query.time === 'string' ? req.query.time : undefined;
    const debugData = await DebugEngine.getDebugStopData(stopId, timeParam);

    if (req.headers.accept && req.headers.accept.includes('text/html')) {
      const html = DebugEngine.renderDebugHtml(debugData);
      return res.type('html').send(html);
    }
    return res.json(debugData);
  } catch (err: any) {
    console.error('[Debug Stop API] Erro:', err);
    return res.status(500).json({ error: 'Erro no diagnóstico da paragem', details: err?.message });
  }
});

// 4b. Debug Nearby Stops API & Inspection View (Requirement 1)
// /debug/nearby?lat=&lon=&r= shows status in /coverage, raw DB stops in radius, stops after merge, sent to UI, and dropped reasons
app.get('/debug/nearby', exigirAdmin, async (req: Request, res: Response) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const r = req.query.r ? Number(req.query.r) : 500;

    if (isNaN(lat) || isNaN(lon)) {
      return res.status(400).json({ error: 'Parâmetros lat e lon são obrigatórios e devem ser numéricos.' });
    }

    const debugData = await DebugEngine.getDebugNearbyData(lat, lon, r);

    if (req.headers.accept && req.headers.accept.includes('text/html')) {
      const html = DebugEngine.renderDebugNearbyHtml(debugData);
      return res.type('html').send(html);
    }
    return res.json(debugData);
  } catch (err: any) {
    console.error('[Debug Nearby API] Erro:', err);
    return res.status(500).json({ error: 'Erro no diagnóstico de paragens próximas', details: err?.message });
  }
});

// ==========================================
// VITE MIDDLEWARE / SPA STATIC HANDLER
// ==========================================
async function startServer() {
  try {
    const distPath = path.resolve(process.cwd(), 'dist');
    const hasBuiltDist = fs.existsSync(path.join(distPath, 'index.html'));
    const isProduction = process.env.NODE_ENV === 'production' || hasBuiltDist;

    // 1. In production / built state, serve SPA static assets immediately (0ms blocking)
    if (isProduction) {
      // Ficheiros com nome único (/assets/…-hash) ficam guardados no telemóvel para sempre;
      // a página e o service worker são sempre confirmados (para as atualizações chegarem logo)
      app.use(express.static(distPath, {
        // A página principal passa pelo servidor (metadados certos para cada endereço)
        index: false,
        setHeaders: (res, ficheiro) => {
          if (ficheiro.includes(`${path.sep}assets${path.sep}`) || ficheiro.includes(`${path.sep}fontes${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          // (os scripts que o service worker importa também: senão a versão nova podia ficar 1 dia presa na cache do browser)
          else if (/(^|[\\/])sw(-[\w-]+)?\.js$/.test(ficheiro) || ficheiro.endsWith('.html') || ficheiro.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
          else res.setHeader('Cache-Control', 'public, max-age=86400');
        },
      }));
      app.get('*', (req: Request, res: Response, next: NextFunction) => {
        if (req.path.startsWith('/api') || req.path === '/health') return next();
        res.setHeader('Cache-Control', 'no-cache');
        try {
          const r = paginaDaApp(distPath, req.path);
          res.status(r.status).setHeader('Content-Type', 'text/html; charset=utf-8');
          res.send(r.html);
        } catch {
          res.sendFile(path.join(distPath, 'index.html'));
        }
      });
      // /api que não existe: JSON 404 (não a página HTML do Express)
      app.all('/api/*', (_req: Request, res: Response) => { res.status(404).json({ error: 'Não encontrado' }); });
    }

    // Pedidos mal formados (JSON inválido, corpo demasiado grande, endereço com erros): resposta curta
    // e sem despejar a pilha de erros no registo (um robô podia enchê-lo com pedidos maus).
    app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
      if (res.headersSent) return next(err);
      const estado = Number(err?.status || err?.statusCode) || 500;
      if (estado >= 400 && estado < 500) {
        res.status(estado).json({ error: estado === 413 ? 'Pedido demasiado grande' : 'Pedido inválido' });
        return;
      }
      console.error('[Erro]', String(err?.message || err).slice(0, 300));
      res.status(500).json({ error: 'Erro interno' });
    });

    // 2. REQUIREMENT 1: O servidor escuta IMEDIATAMENTE em 0.0.0.0 na porta process.env.PORT antes de qualquer importação
    // Em produção só escuta na própria máquina: quem fala com o exterior é o Caddy (https). Assim a porta 3000 nunca fica
    // aberta ao mundo, mesmo que a firewall falhe. PAROU_ESCUTAR=0.0.0.0 repõe o comportamento antigo (ensaios).
    const escutar = process.env.PAROU_ESCUTAR || (process.env.NODE_ENV === 'production' ? '127.0.0.1' : '0.0.0.0');
    const httpServer = app.listen(port, escutar, () => {
      console.log(`[PAROU.PT Server] A escutar imediatamente em http://0.0.0.0:${port}`);

      // Índice dos horários para o planeador (vários transbordos): constrói-se em segundo plano
      // e volta a verificar-se de vez em quando (a base muda quando entram dados novos).
      setTimeout(() => {
        import('./src/server/planeadorIndice').then((m) => {
          m.indicePronto();
          setInterval(() => { try { m.indicePronto(); } catch { /* tenta na próxima */ } }, 10 * 60 * 1000).unref();
        }).catch((e) => console.warn('[Planeador] índice:', e?.message || e));
      }, 45 * 1000).unref();

      // 3. Em modo dev (se dist não existir), anexa middleware do Vite de forma não-bloqueante
      if (!isProduction) {
        import('vite')
          .then(async ({ createServer: createViteServer }) => {
            try {
              const vite = await createViteServer({
                server: { middlewareMode: true, hmr: false, ws: false },
                appType: 'spa',
              });

              app.get('/@vite/client', async (req: Request, res: Response, next: NextFunction) => {
                try {
                  const clientResult = await vite.transformRequest('/@vite/client');
                  if (clientResult && clientResult.code) {
                    const sanitized = clientResult.code
                      .replace(/console\.error\(`\[vite\] failed to connect to websocket[^\`]*`\);?/g, '')
                      .replace(/console\.error\(`\[vite\] failed to connect to websocket \(\$\{e\}\)\. `\);?/g, '')
                      .replace(/console\.debug\("\[vite\] connecting\.\.\."\);?/g, '')
                      .replace(/console\.info\("\[vite\] Direct websocket connection fallback[^\"]*"\);?/g, '');

                    res.setHeader('Content-Type', 'application/javascript');
                    res.setHeader('Cache-Control', 'no-cache');
                    return res.send(sanitized);
                  }
                } catch {}
                next();
              });

              app.use(vite.middlewares);
            } catch (viteErr: any) {
              console.warn('[Vite Middleware] Aviso no arranque do Vite:', viteErr?.message || viteErr);
            }
          })
          .catch(() => {});
      }

      // 4. REQUIREMENT 1, 2, 3: Verificações de base de dados, restauro, descoberta e carregamentos em segundo plano
      setImmediate(async () => {
        try {
          // Polling engine de tempo real (GTFS-RT, Alertas Centrais)
          try {
            startScheduledPolling();
          } catch (pollingErr: any) {
            console.warn('[Polling Engine] Aviso ao iniciar agendador:', pollingErr?.message || pollingErr);
          }

          // Em produção, a única fonte de horários é o parou-dados (dadosProntos.ts).
          // No arranque NÃO chames startBackgroundWorker nem triggerIngestAll, e remove o recarregamento automático de 24h.
          // O worker de importação só corre se for pedido manualmente na /coverage. (Regra 1)
          try {
            seedFeedsIfEmpty();
            console.log('[PAROU.PT Startup] Gestão de base de dados delegada exclusivamente a parou-dados (dadosProntos).');
          } catch (dbErr: any) {
            console.warn('[Database Startup] Aviso na verificação:', dbErr?.message || dbErr);
          }
        } catch (bgErr: any) {
          console.warn('[Background Startup] Aviso nos serviços em segundo plano:', bgErr?.message || bgErr);
        }
      });
    });

    // O Caddy mantém as ligações abertas até 2 minutos; o Node fecha as inativas ao fim de 5 s por
    // omissão e, quando um POST apanha uma ligação a fechar, o utilizador vê um erro 502.
    httpServer.keepAliveTimeout = 125_000;
    httpServer.headersTimeout = 130_000;

    httpServer.on('error', (err: any) => {
      if (err.code === 'EADDRINUSE') {
        console.warn(`[PAROU.PT Server] Porto ${port} já está em utilização por outro processo.`);
      } else {
        console.error('[PAROU.PT Server] Erro no servidor HTTP:', err);
      }
    });

    if (!isProduction) {
      try {
        const { WebSocketServer } = await import('ws');
        const wss = new WebSocketServer({ server: httpServer });
        wss.on('connection', (ws: import('ws').WebSocket) => {
          try {
            ws.send(JSON.stringify({ type: 'connected' }));
          } catch {}
          ws.on('message', (msg: import('ws').RawData) => {
            try {
              const data = JSON.parse(String(msg));
              if (data && data.type === 'ping') {
                ws.send(JSON.stringify({ type: 'pong' }));
              }
            } catch {}
          });
          ws.on('error', () => {});
        });
        wss.on('error', () => {});
      } catch {}
    }
  } catch (fatalErr: any) {
    console.error('[FATAL SERVER START ERROR]:', fatalErr?.message || fatalErr);
  }
}

startServer().catch(err => {
  console.error('[FATAL UNCAUGHT SERVER PROMISE]:', err);
});

iniciarDadosProntos();
iniciarMoradas();
// Atrasos reais dos autocarros (de 5 em 5 min): dão a janela do "pode ainda não ter passado" a cada operador
iniciarMedicaoAtrasos();
iniciarCoberturaGps();
// Horários de cada dia guardados para sempre (viagens por linha) e relatórios de cada período guardados às 05:30
iniciarArquivoHorarios();
iniciarRelatorios();

process.on('uncaughtException', (err: any) => {
  console.error('[PAROU.PT] Erro não tratado (o servidor continua):', err?.message || err);
});
process.on('unhandledRejection', (reason: any) => {
  console.error('[PAROU.PT] Promessa rejeitada (o servidor continua):', reason?.message || reason);
});
