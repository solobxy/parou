// Procura de viagens (privado, só no servidor): de que zona para que zona as pessoas querem ir, a que hora, e se o
// planeador encontrou transporte. Serve para ver a procura que não é servida (pedidos sem transporte ou muito lentos).
// Agregado: zonas de ~1 km (0,01°), hora cheia, contagens. Nunca guarda o endereço IP, coordenadas exatas nem quem pediu.
// Fica em PAROU_DATA_DIR/procura.db; a inteligência (parou-dados/inteligencia) lê-o de madrugada.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DateTime } from 'luxon';

const PASTA = process.env.PAROU_DATA_DIR || '/tmp/parou-dados';
const ROBO = /bot|crawl|spider|slurp|headless|lighthouse|python|curl|wget|httpclient|scrapy|axios|node-fetch|go-http|java\/|okhttp|playwright|puppeteer/i;

interface Soma { pedidos: number; semTransporte: number; somaMin: number; comMin: number; somaTrocas: number; somaKm: number }
const porGravar = new Map<string, Soma>();
let bd: DatabaseSync | null = null;
let relogio: ReturnType<typeof setInterval> | null = null;

const zona = (lat: number, lon: number) => `${(Math.round(lat * 100) / 100).toFixed(2)},${(Math.round(lon * 100) / 100).toFixed(2)}`;

function km(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

function base(): DatabaseSync {
  if (bd) return bd;
  fs.mkdirSync(PASTA, { recursive: true });
  bd = new DatabaseSync(path.join(PASTA, 'procura.db'));
  bd.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS procura (
      dia TEXT NOT NULL, hora INTEGER NOT NULL, origem TEXT NOT NULL, destino TEXT NOT NULL,
      pedidos INTEGER NOT NULL, sem_transporte INTEGER NOT NULL, soma_min REAL NOT NULL, com_min INTEGER NOT NULL,
      soma_trocas INTEGER NOT NULL, soma_km REAL NOT NULL,
      PRIMARY KEY (dia, hora, origem, destino)
    ) WITHOUT ROWID;
  `);
  return bd;
}

/** Grava o que está em memória (de minuto a minuto; também se pode chamar à mão) */
export function gravarProcura(): void {
  if (!porGravar.size) return;
  const b = base();
  const ins = b.prepare(`INSERT INTO procura VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (dia, hora, origem, destino) DO UPDATE SET pedidos = pedidos + excluded.pedidos,
      sem_transporte = sem_transporte + excluded.sem_transporte, soma_min = soma_min + excluded.soma_min,
      com_min = com_min + excluded.com_min, soma_trocas = soma_trocas + excluded.soma_trocas, soma_km = soma_km + excluded.soma_km`);
  b.exec('BEGIN');
  try {
    for (const [k, s] of porGravar) {
      const [dia, hora, o, d] = k.split('|');
      ins.run(dia, Number(hora), o, d, s.pedidos, s.semTransporte, s.somaMin, s.comMin, s.somaTrocas, s.somaKm);
    }
    b.exec('COMMIT');
    porGravar.clear();
  } catch (e) {
    b.exec('ROLLBACK');
    console.warn('[Procura] não gravei:', (e as Error).message);
  }
}

/** Conta um pedido ao planeador (só pedidos de pessoas; as continuações da UNIR não contam outra vez) */
export function registarProcura(o: { oLat: number; oLon: number; dLat: number; dLon: number; quando: Date; agente?: string;
  rotas: Array<{ totalDurationMinutes?: number; transfersCount?: number; legs?: Array<{ mode?: string }> }>; extras?: number }): void {
  try {
    if (!o.agente || ROBO.test(o.agente)) return;
    if (![o.oLat, o.oLon, o.dLat, o.dLon].every(Number.isFinite)) return;
    const l = DateTime.fromJSDate(o.quando).setZone('Europe/Lisbon');
    const chave = `${l.toFormat('yyyy-MM-dd')}|${l.hour}|${zona(o.oLat, o.oLon)}|${zona(o.dLat, o.dLon)}`;
    const comTransporte = o.rotas.filter((r) => (r.legs || []).some((g) => g.mode && g.mode !== 'WALK'));
    const melhor = comTransporte.reduce<number | null>((m, r) => (r.totalDurationMinutes != null && (m == null || r.totalDurationMinutes < m) ? r.totalDurationMinutes : m), null);
    const trocas = melhor == null ? 0 : (comTransporte.find((r) => r.totalDurationMinutes === melhor)?.transfersCount || 0);
    const s = porGravar.get(chave) || { pedidos: 0, semTransporte: 0, somaMin: 0, comMin: 0, somaTrocas: 0, somaKm: 0 };
    s.pedidos += 1;
    if (melhor == null && !(o.extras && o.extras > 0)) s.semTransporte += 1;
    if (melhor != null) { s.somaMin += melhor; s.comMin += 1; s.somaTrocas += trocas; }
    s.somaKm += km(o.oLat, o.oLon, o.dLat, o.dLon);
    porGravar.set(chave, s);
    if (porGravar.size > 5000) gravarProcura();
    if (!relogio) {
      relogio = setInterval(gravarProcura, 60_000);
      relogio.unref?.();
    }
  } catch (e) {
    console.warn('[Procura] não registei:', (e as Error).message);
  }
}
