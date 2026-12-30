import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { enderecosNovos } from '../src/server/seo/indexnow';
import { scriptVisita } from '../src/server/seo/scriptVisita';
import { sinalDePessoa } from '../src/server/estatisticas';

test('IndexNow: só anuncia o que ainda não foi anunciado', () => {
  assert.deepEqual(enderecosNovos(['/a', '/b', '/b', '/c'], ['/a']), ['/b', '/c']);
  assert.deepEqual(enderecosNovos(['/a'], ['/a', '/velha']), []);
});

/** Corre o aviso de visita num browser a fingir e devolve quantas visitas o servidor contaria */
function correr(o: { fuso: string; ua: string; gesto?: { tipo: string; deVerdade: boolean; vezes?: number; aosMs?: number }; semResto?: boolean; esperaMs: number }): number {
  let agora = 1_000_000; let envios = 0;
  const ouvintes = new Map<string, (e: any) => void>(); const relogios: Array<{ em: number; f: () => void; vivo: boolean }> = [];
  const guardado = new Map<string, string>();
  const documento = { visibilityState: 'visible', referrer: '', addEventListener: (t: string, f: any) => ouvintes.set(t, f) };
  class Data extends Date { static now() { return agora; } }
  const ctx: any = {
    document: documento, location: { pathname: '/linhas/x' }, navigator: { userAgent: o.ua, maxTouchPoints: 5 }, window: { __estat: o.semResto ? undefined : 1 }, Date: Data,
    localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v) },
    Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: o.fuso }) }) },
    fetch: async (_u: string, x: any) => { if (sinalDePessoa(JSON.parse(x.body)).conta) envios++; }, setTimeout: (f: () => void, ms: number) => { relogios.push({ em: agora + ms, f, vivo: true }); return relogios.length; },
    clearTimeout: (i: number) => { if (relogios[i - 1]) relogios[i - 1].vivo = false; },
  };
  vm.runInNewContext(scriptVisita('pt'), ctx);
  const fim = agora + o.esperaMs;
  if (o.gesto) { agora += o.gesto.aosMs ?? 1500; for (let i = 0; i < (o.gesto.vezes ?? 2); i++) ouvintes.get(o.gesto.tipo)?.({ isTrusted: o.gesto.deVerdade }); }
  while (agora < fim) { agora += 500; for (const r of relogios) if (r.vivo && r.em <= agora) { r.vivo = false; r.f(); } }
  return envios;
}
const TELEMOVEL = 'Mozilla/5.0 (Linux; Android 14; SM-A145R) Mobile Safari/537.36';

test('visita: um robô de telemóvel que abre, espera e fecha sem tocar em nada não conta como pessoa', () => {
  assert.equal(correr({ fuso: 'America/New_York', ua: TELEMOVEL, esperaMs: 60_000 }), 0);
  assert.equal(correr({ fuso: 'Europe/Lisbon', ua: TELEMOVEL, esperaMs: 6_000 }), 0);
  assert.equal(correr({ fuso: 'Asia/Shanghai', ua: TELEMOVEL, gesto: { tipo: 'pointerdown', deVerdade: false }, esperaMs: 6_000 }), 0);
});
test('visita: um só gesto, um gesto antes de a página aparecer, ou 12 s sem carregar o resto da página não provam uma pessoa', () => {
  assert.equal(correr({ fuso: 'America/New_York', ua: TELEMOVEL, gesto: { tipo: 'touchstart', deVerdade: true, vezes: 1 }, esperaMs: 30_000 }), 0);
  assert.equal(correr({ fuso: 'America/New_York', ua: TELEMOVEL, gesto: { tipo: 'touchstart', deVerdade: true, vezes: 9, aosMs: 50 }, esperaMs: 30_000 }), 0);
  assert.equal(correr({ fuso: 'Europe/Lisbon', ua: TELEMOVEL, semResto: true, esperaMs: 60_000 }), 0);
});
test('visita: quem toca, ou lê 12 s em Portugal, conta uma só vez', () => {
  assert.equal(correr({ fuso: 'America/New_York', ua: TELEMOVEL, gesto: { tipo: 'touchstart', deVerdade: true }, esperaMs: 30_000 }), 1);
  assert.equal(correr({ fuso: 'Europe/Lisbon', ua: TELEMOVEL, esperaMs: 13_000 }), 1);
  assert.equal(correr({ fuso: 'Atlantic/Azores', ua: TELEMOVEL, esperaMs: 13_000 }), 1);
});
