#!/usr/bin/env node
/**
 * Sentinela de exactidão da PAROU.
 * Só lê https://parou.pt e APIs oficiais públicas. Sem segredos.
 * Falhas de rede nas APIs oficiais, depois de 2 novas tentativas, ficam como aviso.
 */
import fs from 'node:fs';

const PAROU = process.env.PAROU_URL || 'https://parou.pt';
const UA = { 'User-Agent': 'PAROU-Sentinela/1.0 (+https://parou.pt)', Accept: 'application/json, text/plain, */*' };
const OUT = process.env.SENTINELA_OUT || 'sentinela-resultado.json';

const falhas = [];
const avisos = [];
const checks = [];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function agoraLisboa() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Lisbon' }));
}
function horaLisboa() {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', hour12: false }).format(new Date()));
}
function isoLisboa(d = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(d).replace(' ', 'T');
}
function zonaDoPonto(lat, lon) {
  if (lat > 36.5 && lat < 40 && lon > -32 && lon < -24.5) return 'Atlantic/Azores';
  return 'Europe/Lisbon';
}
function localIso(lat, lon, quando = new Date()) {
  const z = zonaDoPonto(lat, lon);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(quando).replace(' ', 'T');
}

async function pedir(url, { oficial = false, timeoutMs = 20_000, tentativas = oficial ? 3 : 2 } = {}) {
  let ultimo = null;
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
      const texto = await r.text();
      let json = null;
      try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
      if (!r.ok) {
        ultimo = { ok: false, status: r.status, json, texto, erro: `HTTP ${r.status}` };
      } else {
        return { ok: true, status: r.status, json, texto };
      }
    } catch (e) {
      ultimo = { ok: false, status: 0, json: null, texto: '', erro: e?.message || String(e) };
    }
    if (i < tentativas - 1) await dormir(700 * (i + 1));
  }
  return ultimo;
}

function registar(id, ok, detalhe, extra = {}) {
  const linha = { id, ok, ...detalhe, ...extra };
  checks.push(linha);
  if (!ok) falhas.push(linha);
  const marca = ok ? 'OK' : 'FALHA';
  console.log(`[${marca}] ${id}: ${detalhe.observado ?? ''} | esperado: ${detalhe.esperado ?? ''}${detalhe.url ? ` | ${detalhe.url}` : ''}`);
}
function avisar(id, detalhe) {
  const linha = { id, ok: true, aviso: true, ...detalhe };
  checks.push(linha);
  avisos.push(linha);
  console.log(`[AVISO] ${id}: ${detalhe.observado ?? ''} | ${detalhe.url ?? ''}`);
}

function dentroTolerancia(obs, esperado) {
  const d = Math.abs(obs - esperado);
  return d <= 15 || (esperado > 0 && d / esperado <= 0.10) || (obs > 0 && d / obs <= 0.10);
}

function contarPorOperador(veiculos) {
  const c = {};
  for (const v of veiculos || []) {
    const op = String(v.operator || v.operador || '');
    c[op] = (c[op] || 0) + 1;
  }
  return c;
}
function contaOp(mapa, nomes) {
  let n = 0;
  for (const [k, v] of Object.entries(mapa)) {
    const kk = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // palavras inteiras: «stcp» não é «cp» (dava 200 comboios inventados e um alarme falso a cada corrida)
    if (nomes.some((n0) => new RegExp(`(^|[^a-z0-9])${n0}([^a-z0-9]|$)`).test(kk) || (n0.length > 3 && kk.includes(n0)))) n += v;
  }
  return n;
}

/** O percurso acaba nesta paragem? A chegada ao términus vem na API oficial, mas não é partida e não tem de aparecer. */
async function acabaAqui(percurso, paragem) {
  if (!percurso) return false;
  const r = await pedir(`https://api.carrismetropolitana.pt/v2/patterns/${encodeURIComponent(String(percurso).replace(/^\[[^\]]+\]/, ''))}`, { oficial: true, timeoutMs: 12_000 });
  const d = r?.json?.data ?? r?.json;
  const caminho = (Array.isArray(d) ? d[0] : d)?.path;
  if (!Array.isArray(caminho) || !caminho.length) return false;
  const ultimo = caminho[caminho.length - 1];
  return String(ultimo?.stop_id ?? ultimo?.stop?.id ?? ultimo) === String(paragem);
}

const PARAGENS = [
  { id: 'stcp:1AL3', nome: 'Aliados STCP', horas: [6, 24] },
  { id: 'metro_porto:5766', nome: 'Aliados Metro Porto', horas: [6, 25] },
  { id: 'metro_porto:5706', nome: 'Casa da Música Metro Porto', horas: [6, 25] },
  { id: 'unir:vng:565', nome: 'Soares dos Reis UNIR', horas: [6, 24] },
  { id: 'carris:5512', nome: 'Pç. Comércio Carris', horas: [6, 25] },
  { id: 'carris:7825', nome: 'Oriente Carris', horas: [6, 25] },
  { id: 'metro_lisboa:OR', nome: 'Oriente Metro Lisboa', horas: [6, 25] },
  { id: 'metro_lisboa:CS', nome: 'Cais do Sodré Metro Lisboa', horas: [6, 25] },
  { id: 'cm:060453', nome: 'Sete Rios P3 CM Lisboa', horas: [6, 25] },
  { id: 'cm:060454', nome: 'Sete Rios P4 CM Lisboa', horas: [6, 25] },
  { id: 'cm:070029', nome: 'Loures CM Norte', horas: [6, 24] },
  { id: 'cm:160135', nome: 'Setúbal CM Sul', horas: [6, 24] },
  { id: 'cm:171913', nome: 'Sintra CM Oeste', horas: [6, 24] },
  { id: 'cm:050319', nome: 'Cascais CM', horas: [6, 24] },
  { id: 'fertagus:FTStop8', nome: 'Roma-Areeiro Fertagus', horas: [6, 25] },
  { id: 'transtejo_soflusa:5', nome: 'Cais do Sodré Transtejo', horas: [6, 25] },
  { id: 'cp:94_2006', nome: 'Porto Campanhã CP', horas: [5, 25] },
  { id: 'cp:94_31039', nome: 'Lisboa Oriente CP', horas: [5, 25] },
  { id: 'tub_braga:2042', nome: 'Carlos Amarante TUB', horas: [7, 23] },
  { id: 'smtuc:1509', nome: 'Portagem SMTUC', horas: [7, 24] },
  { id: 'horarios_funchal:00023', nome: 'Alfândega Funchal', horas: [6, 24] },
  { id: 'azoresbus:azb_254', nome: 'Ponta Delgada AzoresBus', horas: [7, 23] },
  { id: 'proximo_faro:far_083', nome: 'Faro Próximo', horas: [7, 22] },
  { id: 'cp:94_36004', nome: 'Coimbra-B CP', horas: [6, 24] },
  { id: 'cp:94_29157', nome: 'Braga CP', horas: [6, 24] },
];

const CM_ROTATIVAS = ['060453', '060454', '070029', '160135', '171913', '050319', '030839', '030475', '040137', '061214', '020512', '080210'];

const PLANOS = [
  { nome: 'Porto Aliados → Aeroporto', o: [41.1485, -8.6109], d: [41.2372, -8.6699], dest: 'Aeroporto do Porto' },
  { nome: 'Lisboa Oriente → Cais do Sodré', o: [38.7678, -9.0990], d: [38.7060, -9.1450], dest: 'Cais do Sodré' },
  { nome: 'Rio Tejo Cais → Cacilhas', o: [38.7060, -9.1450], d: [38.6856, -9.1486], dest: 'Cacilhas' },
  { nome: 'CP Campanhã → Oriente', o: [41.1488, -8.5856], d: [38.7678, -9.0990], dest: 'Lisboa Oriente' },
  { nome: 'Coimbra Portagem → Coimbra-B', o: [40.2081, -8.4292], d: [40.2240, -8.4400], dest: 'Coimbra-B' },
  { nome: 'Braga centro → estação', o: [41.5503, -8.4201], d: [41.5475, -8.4344], dest: 'Braga' },
  { nome: 'Faro estação → aeroporto', o: [37.0194, -7.9322], d: [37.0177, -7.9692], dest: 'Aeroporto de Faro' },
  { nome: 'Funchal → aeroporto', o: [32.6480, -16.9080], d: [32.6942, -16.7745], dest: 'Aeroporto da Madeira' },
  { nome: 'Ponta Delgada → aeroporto', o: [37.7412, -25.6756], d: [37.7428, -25.6979], dest: 'Aeroporto de Ponta Delgada' },
  { nome: 'Porto Campanhã → Aliados', o: [41.1488, -8.5856], d: [41.1485, -8.6109], dest: 'Aliados' },
];

function horaNaZona(iso, zona) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function partidaMs(p) {
  if (p.scheduled_time_iso) return Date.parse(p.scheduled_time_iso);
  if (p.dep_epoch_secs) return Number(p.dep_epoch_secs) * 1000;
  return NaN;
}

function circular(p, nomeParagem) {
  const h = String(p.headsign || p.route_long_name || '').toLowerCase();
  const n = String(nomeParagem || '').toLowerCase();
  return /circular/.test(h) || /circular/.test(String(p.route_short_name || '')) || (h && n && h === n && /circular/.test(String(p.route_long_name || '')));
}

async function saude() {
  const healthUrl = `${PAROU}/api/health`;
  const h = await pedir(healthUrl, { timeoutMs: 12_000 });
  registar('saude.health', Boolean(h?.ok && h.json?.status === 'ok'), {
    url: healthUrl,
    observado: h?.ok ? JSON.stringify(h.json) : (h?.erro || `HTTP ${h?.status}`),
    esperado: 'HTTP 200 e status=ok',
  });

  const loadUrl = `${PAROU}/api/transit/loading-status`;
  const l = await pedir(loadUrl, { timeoutMs: 12_000 });
  const st = l?.json || {};
  const built = st.dataset_built_at ? Date.parse(st.dataset_built_at) : NaN;
  const idadeH = Number.isFinite(built) ? (Date.now() - built) / 3_600_000 : Infinity;
  const carregados = Number(st.loadedOperators);
  const total = Number(st.totalOperators);
  const emFaltaStatus = Array.isArray(st.unloadedOperators) ? st.unloadedOperators : [];
  let emFalta = emFaltaStatus;
  if (!emFalta.length && carregados < total) {
    const manifesto = await pedir('https://github.com/solobxy/parou-dados/releases/download/dados/manifest.json', { oficial: true, timeoutMs: 20_000 });
    const feeds = manifesto?.json?.feeds || [];
    emFalta = feeds
      .filter((f) => String(f.status || 'OK').toUpperCase() !== 'OK')
      .map((f) => ({ id: f.id, operador: f.operator_name || f.id, estado: f.status, motivo: f.last_error || f.status }));
    if (!manifesto?.ok) {
      avisar('saude.manifesto', { url: 'https://github.com/solobxy/parou-dados/releases/download/dados/manifest.json', observado: manifesto?.erro || `HTTP ${manifesto?.status}`, esperado: 'manifesto para saber que operador faltou' });
    }
  }
  const vazio = (o) => /sem dados|ficheiro vazio|ficheiro sem paragens|upstream source is empty|no data|sem paragens/i.test(`${o.estado || ''} ${o.motivo || ''} ${o.status || ''}`);
  const falhasCarga = emFalta.filter((o) => !vazio(o));
  const avisosCarga = emFalta.filter((o) => vazio(o));
  for (const o of avisosCarga) {
    avisar(`saude.operador.${o.id}`, {
      url: loadUrl,
      observado: `${o.id} ${o.operador || ''}: ${o.motivo || o.estado}`,
      esperado: 'operador com fonte vazia conta como aviso, não como falha',
    });
  }
  const emFaltaN = Math.max(0, total - carregados);
  const cargaOk = Boolean(l?.ok && st.isLoading === false && total > 0 && falhasCarga.length === 0 && (emFaltaN === 0 || avisosCarga.length >= emFaltaN));
  registar('saude.operadores', cargaOk, {
    url: loadUrl,
    observado: `isLoading=${st.isLoading} loaded=${carregados}/${total} message=${st.message || ''} emFalta=${emFalta.map((o) => `${o.id}:${o.estado || o.motivo || ''}`).join(',') || 'nenhum'}`,
    esperado: 'todos os operadores com dados carregados; fonte vazia/SEM DADOS é aviso',
  });
  registar('saude.dataset', Boolean(l?.ok && Number.isFinite(idadeH) && idadeH < 36), {
    url: loadUrl,
    observado: `built_at=${st.dataset_built_at || 'em falta'} idade=${Number.isFinite(idadeH) ? idadeH.toFixed(1) : '?'} h`,
    esperado: 'dataset built_at com menos de 36 h',
  });

  const srcUrl = `${PAROU}/api/transit/sources`;
  const s = await pedir(srcUrl, { timeoutMs: 20_000 });
  const fontes = s?.json?.sources || [];
  const expirados = fontes.filter((f) => /expir/i.test(String(f.status || f.sync_status || '')));
  if (!s?.ok) {
    registar('saude.feeds', false, { url: srcUrl, observado: s?.erro || `HTTP ${s?.status}`, esperado: 'lista de fontes' });
    return;
  }
  if (!expirados.length) {
    registar('saude.feeds', true, { url: srcUrl, observado: `expired_count=${s.json?.totals?.expired_count ?? 0}`, esperado: 'nenhum feed expirado, ou ponte a funcionar' });
    return;
  }
  // feed expirado: a ponte tem de continuar a dar partidas numa paragem desse operador
  let ponteOk = true;
  const detalhes = [];
  for (const f of expirados.slice(0, 4)) {
    const q = encodeURIComponent(String(f.operator || f.operador || f.id || '').split(' ')[0] || '');
    const stops = await pedir(`${PAROU}/api/transit/stops?q=${q}`, { timeoutMs: 15_000 });
    const stop = (stops?.json?.stops || [])[0];
    if (!stop) { ponteOk = false; detalhes.push(`${f.id}: sem paragem para testar a ponte`); continue; }
    const dep = await pedir(`${PAROU}/api/transit/stop/${encodeURIComponent(stop.id)}?linhas=1`, { timeoutMs: 15_000 });
    const n = (dep?.json?.departures || []).length;
    detalhes.push(`${f.id} ${stop.id} partidas=${n}`);
    if (!dep?.ok || n < 1) ponteOk = false;
  }
  registar('saude.feeds', ponteOk, {
    url: srcUrl,
    observado: detalhes.join('; ') || expirados.map((f) => f.id).join(','),
    esperado: 'feed expirado só se a ponte ainda devolver partidas',
  });
}

async function tempoReal() {
  const parouUrl = `${PAROU}/api/transit/vehicles`;
  const cmUrl = 'https://api.carrismetropolitana.pt/v2/vehicles';
  const fiwareUrl = 'https://broker.fiware.urbanplatform.portodigital.pt/v2/entities?type=Vehicle&limit=1000';
  const [parou, cm, fiware] = await Promise.all([
    pedir(parouUrl, { timeoutMs: 15_000 }),
    pedir(cmUrl, { oficial: true, timeoutMs: 15_000 }),
    pedir(fiwareUrl, { oficial: true, timeoutMs: 20_000 }),
  ]);
  const veiculos = parou?.json?.vehicles || [];
  const porOp = contarPorOperador(veiculos);
  if (!parou?.ok) {
    registar('live.parou.vehicles', false, { url: parouUrl, observado: parou?.erro || `HTTP ${parou?.status}`, esperado: 'lista de veículos' });
  }

  if (!cm?.ok || !Array.isArray(cm.json)) {
    avisar('live.cm.oficial', { url: cmUrl, observado: cm?.erro || `HTTP ${cm?.status}`, esperado: 'lista oficial CM (aviso se a API falhar)' });
  } else {
    const obs = contaOp(porOp, ['carris metropolitana']);
    const esp = cm.json.length;
    registar('live.cm.contagem', dentroTolerancia(obs, esp), {
      url: `${parouUrl} vs ${cmUrl}`,
      observado: `Parou=${obs}`,
      esperado: `oficial=${esp} (±10% ou ±15)`,
    });
  }

  if (!fiware?.ok || !Array.isArray(fiware.json)) {
    avisar('live.stcp.oficial', { url: fiwareUrl, observado: fiware?.erro || `HTTP ${fiware?.status}`, esperado: 'lista FIWARE STCP (aviso se a API falhar)' });
  } else {
    const obs = contaOp(porOp, ['stcp']);
    const esp = fiware.json.length;
    registar('live.stcp.contagem', dentroTolerancia(obs, esp), {
      url: `${parouUrl} vs ${fiwareUrl}`,
      observado: `Parou=${obs}`,
      esperado: `FIWARE=${esp} (±10% ou ±15)`,
    });
  }

  const tmlUrl = 'https://go.tmlmobilidade.pt/hub/api/v1/Y4FLB/vehicles/positions';
  const smtucUrl = 'https://api.planner.agit.pt/v1/datasets/smtuc/realtime/vehicles';
  const azbUrl = 'https://azb.elevensystems.pt/api/locations?passengerInfo=true';
  const mcbUrl = 'https://mcb.elevensystems.pt/api/locations?passengerInfo=true';
  const [tml, smtuc, azb, mcb] = await Promise.all([
    pedir(tmlUrl, { oficial: true, timeoutMs: 15_000 }),
    pedir(smtucUrl, { oficial: true, timeoutMs: 15_000 }),
    pedir(azbUrl, { oficial: true, timeoutMs: 12_000 }),
    pedir(mcbUrl, { oficial: true, timeoutMs: 12_000 }),
  ]);
  const tmlLista = Array.isArray(tml?.json?.data) ? tml.json.data : Array.isArray(tml?.json) ? tml.json : [];
  const agoraS = Date.now() / 1000;
  const frescoTml = (ag) => tmlLista.filter((v) => {
    if (v.agency_id !== ag) return false;
    const ms = Number(v.created_at || v.received_at || 0);
    const t = ms > 1e11 ? ms / 1000 : ms;
    return t && agoraS - t <= 180 && v.latitude && v.longitude;
  }).length;

  const fontesNovas = [
    ['metro_lisboa', ['metro de lisboa'], frescoTml('IA2N9'), tmlUrl, tml?.ok],
    ['mobicascais', ['mobicascais'], frescoTml('HF16N'), tmlUrl, tml?.ok],
    ['fertagus', ['fertagus'], frescoTml('7NTB1'), tmlUrl, tml?.ok],
    ['transtejo', ['transtejo'], frescoTml('LTP61'), tmlUrl, tml?.ok],
    ['horarios_funchal', ['funchal'], frescoTml('REUCE'), tmlUrl, tml?.ok],
    ['cam', ['cam'], frescoTml('GFQYB'), tmlUrl, tml?.ok],
    ['siga', ['siga'], frescoTml('4R614'), tmlUrl, tml?.ok],
    ['smtuc', ['smtuc'], Array.isArray(smtuc?.json?.data) ? smtuc.json.data.length : 0, smtucUrl, smtuc?.ok],
    ['azoresbus', ['azores'], Array.isArray(azb?.json) ? azb.json.length : 0, azbUrl, azb?.ok],
    ['mobicab', ['mobicab'], Array.isArray(mcb?.json) ? mcb.json.length : 0, mcbUrl, mcb?.ok],
  ];
  for (const [id, chaves, oficialN, url, oficialOk] of fontesNovas) {
    if (!oficialOk) {
      avisar(`live.${id}.oficial`, { url, observado: 'API oficial falhou', esperado: 'lista oficial (aviso se a API falhar)' });
      continue;
    }
    const obs = contaOp(porOp, chaves);
    if (oficialN === 0) {
      checks.push({ id: `live.${id}.contagem`, ok: true, observado: `Parou=${obs} oficial=0`, esperado: 'sem veículos oficiais neste momento' });
      console.log(`[OK] live.${id}.contagem: oficial=0 Parou=${obs}`);
      continue;
    }
    if (obs === 0) {
      const fontes = parou?.json?.live_sources || [];
      const fonte = fontes.find((s) => String(s.id || '').includes(id === 'horarios_funchal' ? 'tml' : id === 'azoresbus' ? 'azb' : id === 'mobicab' ? 'mcb' : id));
      const sucesso = fonte?.ultimo_sucesso ? Date.parse(fonte.ultimo_sucesso) : 0;
      const idadeMin = sucesso ? (Date.now() - sucesso) / 60000 : Infinity;
      // Fonte que recusa o nosso servidor (403): é uma decisão dela, não uma avaria da Parou; a app mostra o horário
      if (/\b403\b/.test(String(fonte?.ultimo_erro || ''))) {
        avisar(`live.${id}.recusado`, { url, observado: `a fonte recusa o servidor da Parou (403); oficial=${oficialN}`, esperado: 'autorização do operador; até lá, horário previsto' });
        continue;
      }
      registar(`live.${id}.zero`, false, {
        url: `${parouUrl} vs ${url}`,
        observado: `Parou=0 oficial=${oficialN} último sucesso há ${Number.isFinite(idadeMin) ? idadeMin.toFixed(1) : 'nunca'} min erro=${fonte?.ultimo_erro || '—'}`,
        esperado: 'se a fonte oficial tem veículos, o Parou não pode ficar a 0 mais de 15 min',
      });
      continue;
    }
    registar(`live.${id}.contagem`, dentroTolerancia(obs, oficialN), {
      url: `${parouUrl} vs ${url}`,
      observado: `Parou=${obs}`,
      esperado: `oficial=${oficialN} (±10% ou ±15)`,
    });
  }

  const cpUrl = `${PAROU}/api/transit/stop/cp:94_31039?linhas=1`;
  const cpStop = await pedir(cpUrl, { timeoutMs: 15_000 });
  if (!cpStop?.ok) {
    avisar('live.cp.quadro', { url: cpUrl, observado: cpStop?.erro || `HTTP ${cpStop?.status}`, esperado: 'partidas CP' });
  } else {
    const deps = cpStop.json?.departures || [];
    const comAtraso = deps.filter((d) => d.is_realtime).length;
    checks.push({
      id: 'live.cp.quadro',
      ok: true,
      observado: `${deps.length} partidas, ${comAtraso} com atraso CP (posições CP no mapa: ${contaOp(porOp, ['cp'])})`,
      esperado: 'atrasos só quando o quadro casa; zero posições CP inventadas',
    });
    if (contaOp(porOp, ['cp']) > 0) {
      registar('live.cp.sem_posicoes_inventadas', false, {
        url: parouUrl,
        observado: `${contaOp(porOp, ['cp'])} veículos CP no mapa`,
        esperado: '0 posições CP (a TML não publica GPS da CP)',
      });
    } else {
      checks.push({ id: 'live.cp.sem_posicoes_inventadas', ok: true, observado: '0 veículos CP no mapa', esperado: 'sem posições inventadas' });
    }
    console.log(`[OK] live.cp.quadro: ${deps.length} partidas, ${comAtraso} em direto`);
  }

  const h = horaLisboa();
  if (h >= 7 && h < 21) {
    for (const [nome, chaves] of [
      ['CM', ['carris metropolitana']],
      ['Carris', ['carris']],
      ['STCP', ['stcp']],
      ['UNIR', ['unir']],
      ['TUB', ['tub']],
      ['MetroLisboa', ['metro de lisboa']],
      ['MobiCascais', ['mobicascais']],
      ['Funchal', ['funchal']],
    ]) {
      let n = 0;
      for (const [k, v] of Object.entries(porOp)) {
        const kk = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (nome === 'Carris') {
          if (kk === 'carris' || (kk.includes('carris') && !kk.includes('metropolitana'))) n += v;
        } else if (chaves.some((c) => kk.includes(c))) n += v;
      }
      registar(`live.${nome}.dia`, n > 0, {
        url: parouUrl,
        observado: `${n} veículos às ${h}h Lisboa`,
        esperado: `${nome} com mais de 0 veículos entre as 07:00 e as 21:00`,
      });
    }
  } else {
    checks.push({ id: 'live.operadores.dia', ok: true, observado: `fora das 07–21 (agora ${h}h Lisboa)`, esperado: 'só se verifica de dia' });
    console.log(`[OK] live.operadores.dia: fora das 07–21 (${h}h Lisboa)`);
  }

  // 8 paragens CM rotativas
  const slot = Math.floor(Date.now() / (30 * 60_000));
  const ids = [];
  for (let i = 0; i < 8; i++) ids.push(CM_ROTATIVAS[(slot + i) % CM_ROTATIVAS.length]);
  for (const id of ids) {
    const ofUrl = `https://api.carrismetropolitana.pt/v2/arrivals/by_stop/${id}`;
    const pUrl = `${PAROU}/api/transit/stop/cm:${id}?linhas=1`;
    const [oficial, parouStop] = await Promise.all([
      pedir(ofUrl, { oficial: true, timeoutMs: 12_000 }),
      pedir(pUrl, { timeoutMs: 15_000 }),
    ]);
    if (!oficial?.ok || !Array.isArray(oficial.json)) {
      avisar(`live.cm.chegadas.${id}`, { url: ofUrl, observado: oficial?.erro || `HTTP ${oficial?.status}`, esperado: 'chegadas oficiais (aviso se a API falhar)' });
      continue;
    }
    if (!parouStop?.ok) {
      registar(`live.cm.chegadas.${id}`, false, { url: pUrl, observado: parouStop?.erro || `HTTP ${parouStop?.status}`, esperado: 'partidas Parou' });
      continue;
    }
    const nome = parouStop.json?.stop?.name || '';
    const agora = Date.now();
    const limite = agora + 60 * 60_000;
    const ultimoPorLinha = new Map();
    for (const a of oficial.json) {
      const linha = String(a.line_id || a.route_id || '').replace(/^\[[^\]]+\]/, '');
      const sched = Number(a.scheduled_arrival_unix || 0) * 1000;
      if (!linha || !sched) continue;
      ultimoPorLinha.set(linha, Math.max(ultimoPorLinha.get(linha) || 0, sched));
    }
    const oficiais = oficial.json.filter((a) => {
      const t = Number(a.estimated_arrival_unix || a.scheduled_arrival_unix || 0) * 1000;
      const sched = Number(a.scheduled_arrival_unix || 0) * 1000;
      if (!t || t > limite) return false;
      // corrida: um autocarro à hora de agora (±3 min) pode já ter saído da Parou entre os dois pedidos
      if (Math.abs(t - agora) <= 3 * 60_000 || (sched && Math.abs(sched - agora) <= 3 * 60_000)) return false;
      if (t < agora - 60_000) return false;
      // depois da última hora marcada da linha nesta paragem, e sem estimativa ainda futura, já não é partida
      const linha = String(a.line_id || a.route_id || '').replace(/^\[[^\]]+\]/, '');
      const ultimo = ultimoPorLinha.get(linha) || 0;
      if (sched && ultimo && sched > ultimo) return false;
      if (sched && ultimo && agora > ultimo + 3 * 60_000 && !(Number(a.estimated_arrival_unix) * 1000 > agora)) return false;
      const head = String(a.headsign || '');
      if (nome && head && head.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()) return false;
      return true;
    });
    const parouDeps = parouStop.json?.departures || [];
    const emFalta = [];
    for (const a of oficiais) {
      const t = Number(a.estimated_arrival_unix || a.scheduled_arrival_unix) * 1000;
      const linha = String(a.line_id || a.route_id || '').replace(/^\[[^\]]+\]/, '');
      const bate = parouDeps.some((p) => {
        const pt = partidaMs(p);
        if (!Number.isFinite(pt) || Math.abs(pt - t) > 2 * 60_000) return false;
        const pl = String(p.route_short_name || p.route_id || '').replace(/^cm:/, '');
        return !linha || pl.includes(linha) || linha.includes(pl);
      });
      if (!bate) emFalta.push(`${linha} ${new Date(t).toISOString()} ${a.headsign || ''}`);
    }
    // ?linhas=1 só traz a próxima de cada linha: se a oficial ainda não está nessa janela curta, não falhar por isso
    // quando a Parou tem pelo menos a próxima dessa linha a ±2 min da primeira oficial dessa linha.
    const porLinha = new Map();
    for (const a of oficiais) {
      const linha = String(a.line_id || '').replace(/^\[[^\]]+\]/, '');
      if (!porLinha.has(linha)) porLinha.set(linha, a);
    }
    const emFaltaLinha = [];
    for (const [linha, a] of porLinha) {
      const temposOf = [a.estimated_arrival_unix, a.scheduled_arrival_unix].map((x) => Number(x) * 1000).filter((x) => Number.isFinite(x) && x > 0);
      const bate = parouDeps.some((p) => {
        const temposP = [partidaMs(p), p.realtime_epoch_secs ? Number(p.realtime_epoch_secs) * 1000 : NaN, p.scheduled_time_iso ? Date.parse(p.scheduled_time_iso) : NaN].filter((x) => Number.isFinite(x));
        if (!temposP.some((pt) => temposOf.some((t) => Math.abs(pt - t) <= 2 * 60_000))) return false;
        const pl = String(p.route_short_name || p.route_id || '').replace(/^cm:/, '');
        return pl.includes(linha) || linha.includes(pl);
      });
      if (!bate && !(await acabaAqui(a.pattern_id, id))) emFaltaLinha.push(`${linha} ${new Date(temposOf[0] || 0).toISOString()}`);
    }
    registar(`live.cm.chegadas.${id}`, emFaltaLinha.length === 0, {
      url: `${pUrl} vs ${ofUrl}`,
      observado: emFaltaLinha.length ? `em falta: ${emFaltaLinha.slice(0, 6).join('; ')}` : `${porLinha.size} linhas oficiais na próxima hora cobertas`,
      esperado: 'cada autocarro oficial nos próximos 60 min aparece na Parou ±2 min (excepto términus)',
    });
    await dormir(150);
  }
}

async function horarios() {
  const h = horaLisboa();
  for (const p of PARAGENS) {
    const url = `${PAROU}/api/transit/stop/${encodeURIComponent(p.id)}?linhas=1`;
    const r = await pedir(url, { timeoutMs: 15_000 });
    if (!r?.ok) {
      registar(`horario.${p.id}`, false, { url, observado: r?.erro || `HTTP ${r?.status}`, esperado: 'partidas' });
      continue;
    }
    const deps = r.json?.departures || [];
    const nome = r.json?.stop?.name || p.nome;
    const zona = p.id.startsWith('azores') ? 'Atlantic/Azores' : 'Europe/Lisbon';
    const horaLocal = Number(new Intl.DateTimeFormat('en-GB', { timeZone: zona, hour: '2-digit', hour12: false }).format(new Date()));
    const emServico = horaLocal >= p.horas[0] && horaLocal < Math.min(p.horas[1], 24);
    const problemas = [];
    if (emServico && deps.length < 1) problemas.push('sem partidas em horário de serviço');
    const agora = Date.now();
    const vistos = new Set();
    for (const d of deps) {
      const t = partidaMs(d);
      if (Number.isFinite(t) && t < agora - 90_000) problemas.push(`partida no passado ${d.scheduled_time} ${d.headsign || ''}`);
      const chave = `${d.route_short_name || d.route_id}|${d.scheduled_time_iso || d.scheduled_time}|${d.headsign || ''}`;
      if (vistos.has(chave)) problemas.push(`duplicado ${chave}`);
      vistos.add(chave);
      const head = String(d.headsign || '').trim();
      if (head && nome && head.localeCompare(nome, 'pt', { sensitivity: 'accent' }) === 0 && !circular(d, nome)) {
        problemas.push(`destino igual ao nome da paragem (${head})`);
      }
    }
    registar(`horario.${p.id}`, problemas.length === 0, {
      url,
      observado: problemas.length ? problemas.slice(0, 4).join('; ') : `${deps.length} partidas, ${emServico ? 'em serviço' : 'fora de horas'}`,
      esperado: 'partidas em serviço; sem passados, duplicados, nem destino igual à paragem (salvo circular)',
    });
    await dormir(80);
  }
}

function minutos(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

async function planos() {
  let i = 0;
  for (const p of PLANOS) {
    if (i++) await dormir(3200); // ~20/min
    const zona = zonaDoPonto(p.o[0], p.o[1]);
    const amanha = new Date(Date.now() + 24 * 3600_000);
    const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(amanha);
    const quandoLocal = `${dia}T08:30`;
    const url = `${PAROU}/api/transit/plan-route?originLat=${p.o[0]}&originLon=${p.o[1]}&destLat=${p.d[0]}&destLon=${p.d[1]}&destName=${encodeURIComponent(p.dest)}&quando=${encodeURIComponent(quandoLocal)}`;
    const r = await pedir(url, { timeoutMs: 25_000 });
    if (r?.status === 429) {
      await dormir(35_000);
    }
    const resp = r?.status === 429 ? await pedir(url, { timeoutMs: 25_000 }) : r;
    if (!resp?.ok) {
      registar(`plano.${p.nome}`, false, { url, observado: resp?.erro || `HTTP ${resp?.status}`, esperado: 'pelo menos 1 percurso' });
      continue;
    }
    const rotas = [...(resp.json?.routes || []), ...(resp.json?.hibridas || []), ...(resp.json?.ligacoes || [])];
    const pedidoMin = minutos(quandoLocal.slice(11, 16));
    const boas = rotas.filter((rt) => {
      const dep = minutos(rt.departureTime);
      if (dep == null || pedidoMin == null) return false;
      // partida no próprio dia à hora pedida ou depois; se passar da meia-noite, departure < pedido e ainda serve
      return dep + 1 >= pedidoMin || (pedidoMin > 22 * 60 && dep < 4 * 60);
    });
    registar(`plano.${p.nome}`, boas.length >= 1, {
      url,
      observado: `${rotas.length} rotas, ${boas.length} a partir de ${quandoLocal} (${zona}); primeira=${rotas[0]?.departureTime || '—'}`,
      esperado: '≥1 rota com partida à hora local pedida ou depois',
    });
  }
}

function operadorNoTitulo(titulo) {
  const t = String(titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\bcarris metropolitana\b/.test(t)) return 'Carris Metropolitana';
  if (/\bmetro(?:politano)? de lisboa\b/.test(t)) return 'Metro de Lisboa';
  if (/\bmetro do porto\b/.test(t)) return 'Metro do Porto';
  if (/\bmetro sul\b|\bmts\b/.test(t)) return 'Metro Sul do Tejo';
  if (/\bstcp\b/.test(t)) return 'STCP';
  if (/\bfertagus\b/.test(t)) return 'Fertagus';
  if (/\btranstejo\b|\bsoflusa\b/.test(t)) return 'Transtejo Soflusa';
  if (/\bcomboios de portugal\b|\bcp\b/.test(t)) return 'CP';
  if (/\bcarris\b/.test(t)) return 'Carris';
  return null;
}
function normOp(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function alertas() {
  const url = `${PAROU}/api/central-alerts`;
  const r = await pedir(url, { timeoutMs: 20_000 });
  if (!r?.ok) {
    registar('alertas.api', false, { url, observado: r?.erro || `HTTP ${r?.status}`, esperado: 'lista de alertas' });
    return;
  }
  const lista = r.json?.alerts || [];
  const hoje = isoLisboa().slice(0, 10);

  const grevesTrocadas = [];
  for (const a of lista) {
    if (a.tipo !== 'greve') continue;
    const nomeado = operadorNoTitulo(a.título || a.titulo);
    if (nomeado && normOp(a.operador) && !normOp(a.operador).includes(normOp(nomeado).split(' ')[0]) && normOp(nomeado) !== normOp(a.operador)) {
      // Carris vs Carris Metropolitana
      if (!(normOp(nomeado) === 'carris' && normOp(a.operador).includes('carris metropolitana'))) {
        grevesTrocadas.push(`${a.operador} ≠ título «${a.título}»`);
      }
    }
  }
  registar('alertas.greve.operador', grevesTrocadas.length === 0, {
    url,
    observado: grevesTrocadas.slice(0, 6).join(' | ') || 'nenhuma greve com operador diferente do título',
    esperado: 'nenhuma greve cujo operador diferir do operador nomeado no título',
  });

  const decisoesHoje = [];
  for (const a of lista) {
    const titulo = String(a.título || a.titulo || '');
    const t = titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!/decisao de servicos minimos/.test(t)) continue;
    const publicado = String(a.published_datetime || '').slice(0, 10);
    const inicio = String(a.start_datetime || '').slice(0, 10);
    const activoHoje = a.status === 'Ativo' || (inicio === hoje);
    if (publicado === hoje && activoHoje && inicio !== hoje) {
      decisoesHoje.push(`${a.operador}: ${titulo} publicado ${publicado} início ${inicio} status ${a.status}`);
    }
  }
  registar('alertas.decisao.minimos', decisoesHoje.length === 0, {
    url,
    observado: decisoesHoje.join(' | ') || 'nenhuma decisão de serviços mínimos activa hoje só por ter sido publicada hoje',
    esperado: 'decisão publicada hoje não marca greve hoje, salvo se a greve for hoje',
  });

  const fontes = r.json?.fontes_em_falha || [];
  const fontesMa = [];
  for (const f of fontes) {
    const desde = Date.parse(f.emFalhaDesde || f.desde || '');
    const horas = Number.isFinite(desde) ? (Date.now() - desde) / 3_600_000 : 0;
    if (horas >= 6) fontesMa.push(`${f.fonte || f.source} há ${horas.toFixed(1)} h`);
  }
  registar('alertas.fontes', fontesMa.length === 0, {
    url,
    observado: fontes.length ? JSON.stringify(fontes) : 'fontes_em_falha vazia',
    esperado: 'fontes_em_falha vazia, ou a mesma fonte só falha há menos de 6 h',
  });

  const vistos = new Map();
  const dups = [];
  for (const a of lista) {
    const chave = `${a.operador}|${a.título || a.titulo}|${a.start_datetime}|${a.end_datetime || ''}|${a.source_url || ''}`;
    if (vistos.has(chave)) dups.push(chave);
    else vistos.set(chave, true);
  }
  registar('alertas.duplicados', dups.length === 0, {
    url,
    observado: dups.length ? dups.slice(0, 5).join(' | ') : `${lista.length} alertas sem duplicados exactos`,
    esperado: 'sem alertas exactamente duplicados',
  });
}

async function main() {
  const t0 = Date.now();
  console.log(`Sentinela PAROU ${isoLisboa()} → ${PAROU}`);
  await saude();
  await tempoReal();
  await horarios();
  await planos();
  await alertas();
  const resultado = {
    quando: new Date().toISOString(),
    quando_lisboa: isoLisboa(),
    parou: PAROU,
    duracao_ms: Date.now() - t0,
    ok: falhas.length === 0,
    falhas,
    avisos,
    checks,
  };
  fs.writeFileSync(OUT, JSON.stringify(resultado, null, 2));
  console.log(`\nResumo: ${checks.length} verificações, ${falhas.length} falhas, ${avisos.length} avisos, ${resultado.duracao_ms} ms`);
  console.log(`Escrito ${OUT}`);
  if (falhas.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
