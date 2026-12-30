/**
 * Contagem de visitas: pessoas sem cookie, rajadas de robôs e visitas normais com cookie / app.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'parou-crawler-'));
process.env.PAROU_DATA_DIR = tmp;

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36';

describe('estatisticas: visitas sem cookie e filtros de robôs', () => {
  let servidor: import('node:http').Server;
  let porto = 0;
  let resumoEstatisticas: typeof import('../src/server/estatisticas.ts').resumoEstatisticas;
  let limparVisitasSemCookieParaTestes: typeof import('../src/server/estatisticas.ts').limparVisitasSemCookieParaTestes;
  let resumoFiltrosVisita: typeof import('../src/server/robos.ts').resumoFiltrosVisita;
  let carregarRobos: typeof import('../src/server/robos.ts').carregarRobos;

  before(async () => {
    const estat = await import('../src/server/estatisticas.ts');
    const robos = await import('../src/server/robos.ts');
    resumoEstatisticas = estat.resumoEstatisticas;
    limparVisitasSemCookieParaTestes = estat.limparVisitasSemCookieParaTestes;
    resumoFiltrosVisita = robos.resumoFiltrosVisita;
    carregarRobos = robos.carregarRobos;
    carregarRobos(path.join(tmp, 'robos.json'));

    const app = express();
    app.use(express.json());
    estat.registarRotasEstatisticas(app, { eAdmin: () => true });
    servidor = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = servidor.address();
    porto = typeof addr === 'object' && addr ? addr.port : 0;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => servidor.close((err) => err ? reject(err) : resolve()));
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* pasta temporária */ }
  });

  beforeEach(() => {
    limparVisitasSemCookieParaTestes();
  });

  async function visita(corpo: Record<string, unknown>, cabecalhos: Record<string, string> = {}) {
    const r = await fetch(`http://127.0.0.1:${porto}/api/estatisticas/visita`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': UA,
        'X-Forwarded-For': '203.0.113.10',
        ...cabecalhos,
      },
      // por omissão a página traz a prova de uma pessoa (dois gestos passado 1 s), como o aviso das páginas públicas
      body: JSON.stringify(corpo.e === 'pagina' && !('k' in corpo) ? { ...corpo, k: 'gesto', n: 3, ms: 1500, l: true } : corpo),
    });
    assert.equal(r.status, 204);
    return r;
  }

  function cookieDa(r: Response): string {
    const bruto = r.headers.getSetCookie?.() || [];
    const linha = bruto.find((c) => c.startsWith('parou_visita=')) || r.headers.get('set-cookie') || '';
    const m = /parou_visita=([^;]+)/.exec(linha);
    return m ? decodeURIComponent(m[1]) : '';
  }

  it('pessoa real sem cookie conta uma vez por dia, mesmo nas páginas 2 a 5', async () => {
    const antes = resumoEstatisticas().hoje.pessoas;
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/linhas/stcp/200' }, { 'X-Forwarded-For': '203.0.113.21' });
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/paragens/stcp/aliados' }, { 'X-Forwarded-For': '203.0.113.21' });
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/cidade/porto' }, { 'X-Forwarded-For': '203.0.113.21' });
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/greves' }, { 'X-Forwarded-For': '203.0.113.21' });
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/aeroporto/porto' }, { 'X-Forwarded-For': '203.0.113.21' });
    const depois = resumoEstatisticas().hoje.pessoas;
    assert.equal(depois, antes + 1, 'sem cookie deve contar 1 pessoa, não 5');
  });

  it('29/12/2026: página aberta sem sinal de pessoa não conta, e fica somada à parte', async () => {
    const antes = resumoEstatisticas();
    const de = (n: number) => ({ 'X-Forwarded-For': `203.0.113.${n}` });
    await visita({ o: 'site', i: 'en', e: 'pagina', p: '/en/linhas/a', k: null }, de(31)); // código antigo, sem prova
    await visita({ o: 'site', i: 'en', e: 'pagina', p: '/en/linhas/b', k: 'tempo', l: false }, de(32)); // correu o código mas não foi buscar o resto
    await visita({ o: 'site', i: 'en', e: 'pagina', p: '/en/linhas/c', k: 'gesto', n: 1, ms: 3000, l: true }, de(33)); // um só evento
    await visita({ o: 'site', i: 'en', e: 'pagina', p: '/en/linhas/d', k: 'gesto', n: 4, ms: 80, l: true }, de(34)); // gesto antes de a página aparecer
    const meio = resumoEstatisticas();
    assert.equal(meio.hoje.pessoas, antes.hoje.pessoas);
    assert.equal(meio.foraDaConta.hoje, antes.foraDaConta.hoje + 4);
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/linhas/a', k: 'tempo', l: true }, de(35));
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/linhas/b', k: 'gesto', n: 2, ms: 900 }, de(36));
    assert.equal(resumoEstatisticas().hoje.pessoas, antes.hoje.pessoas + 2, 'quem lê 12 s e quem toca contam');
  });

  it('rajada sem cookie (>12 páginas públicas num minuto) passa a cookieless_burst e fica nos robôs', async () => {
    const antesPessoas = resumoEstatisticas().hoje.pessoas;
    const antesFiltro = resumoFiltrosVisita().cookieless_burst;
    const ip = { 'X-Forwarded-For': '203.0.113.77' };
    for (let i = 1; i <= 13; i++) {
      await visita({ o: 'site', i: 'pt', e: 'pagina', p: `/paragens/stcp/p${i}` }, ip);
    }
    assert.equal(resumoFiltrosVisita().cookieless_burst, antesFiltro + 1);
    // A primeira página pode ter contado 1 pessoa; a partir da rajada não sobe mais
    assert.ok(resumoEstatisticas().hoje.pessoas <= antesPessoas + 1);
    const ainda = resumoEstatisticas().hoje.pessoas;
    await visita({ o: 'site', i: 'pt', e: 'pagina', p: '/paragens/stcp/p99' }, ip);
    assert.equal(resumoEstatisticas().hoje.pessoas, ainda);
  });

  it('visita com cookie e visita da app continuam a contar normalmente', async () => {
    const antes = resumoEstatisticas().hoje.pessoas;
    const primeira = await visita({ o: 'site', i: 'pt', e: 'app' }, { 'X-Forwarded-For': '203.0.113.30' });
    const cookie = cookieDa(primeira);
    assert.match(cookie, /^[a-f0-9-]{36}$/);
    assert.equal(resumoEstatisticas().hoje.pessoas, antes + 1);

    await visita({ o: 'instalada', i: 'pt', e: 'app' }, { 'X-Forwarded-For': '203.0.113.31', Cookie: `parou_visita=${cookie}` });
    // Mesma pessoa (cookie): não aumenta o número de pessoas do dia
    assert.equal(resumoEstatisticas().hoje.pessoas, antes + 1);

    await visita({ o: 'android', i: 'pt', e: 'app' }, { 'X-Forwarded-For': '203.0.113.32' });
    assert.equal(resumoEstatisticas().hoje.pessoas, antes + 2);
  });

  it('pedido com motivo webdriver não conta pessoa e fica nos robôs', async () => {
    const antes = resumoEstatisticas().hoje.pessoas;
    const antesFiltro = resumoFiltrosVisita().webdriver;
    await visita({ o: 'site', i: 'pt', e: 'pagina', r: 'webdriver', p: '/linhas/stcp/200' }, { 'X-Forwarded-For': '203.0.113.40' });
    assert.equal(resumoEstatisticas().hoje.pessoas, antes);
    assert.equal(resumoFiltrosVisita().webdriver, antesFiltro + 1);
  });
});
