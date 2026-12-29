// Atrasos da CP pelo quadro da estação no sítio público (a mesma API que o cp.pt usa no browser).
// Só atrasos por comboio, nunca posições inventadas. Sem chave própria: as credenciais públicas vêm de fe-config.json.
// Se a CP falhar, as partidas ficam no horário.

import { DateTime } from 'luxon';

const TIMEOUT_MS = 4_500;
const TTL_QUADRO_MS = 20_000;
const TTL_CONFIG_MS = 30 * 60_000;
const ESPERA_APOS_FALHA_MS = 30_000;

interface ConfigCp { travelApiUrl: string; travelApiKey: string; xcck: string; xccs: string }
interface ParagemCp { trainNumber: number; delay?: number; departureTime?: string; arrivalTime?: string }

let config: { quando: number; dados: ConfigCp } | null = null;
const quadros = new Map<string, { quando: number; dados: ParagemCp[]; falha: number }>();

export function codigoEstacaoCp(stopId: string): string | null {
  const m = /(?:^|:)(94)[_-](\d+)$/.exec(String(stopId || ''));
  return m ? `94-${m[2]}` : null;
}

export function numeroComboioCp(tripId: string): string | null {
  const n = /(?:^cp:)?(\d{1,6})_/.exec(String(tripId || ''));
  return n?.[1] || null;
}

async function lerConfig(): Promise<ConfigCp | null> {
  if (config && Date.now() - config.quando < TTL_CONFIG_MS) return config.dados;
  const res = await fetch('https://www.cp.pt/fe-config.json', {
    headers: { 'User-Agent': 'PAROU.PT/2.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json() as any;
  if (!j?.travelApiUrl || !j?.travelApiKey || !j?.xcck || !j?.xccs) throw new Error('config CP incompleta');
  const dados = { travelApiUrl: String(j.travelApiUrl), travelApiKey: String(j.travelApiKey), xcck: String(j.xcck), xccs: String(j.xccs) };
  config = { quando: Date.now(), dados };
  return dados;
}

export async function quadroEstacaoCp(stopId: string, agora = new Date()): Promise<ParagemCp[]> {
  const codigo = codigoEstacaoCp(stopId);
  if (!codigo) return [];
  const dia = DateTime.fromJSDate(agora, { zone: 'Europe/Lisbon' }).toISODate();
  if (!dia) return [];
  const chave = `${codigo}|${dia}`;
  const cached = quadros.get(chave);
  if (cached && Date.now() - cached.quando < TTL_QUADRO_MS) return cached.dados;
  if (cached && Date.now() - cached.falha < ESPERA_APOS_FALHA_MS) return cached.dados;
  try {
    const cfg = await lerConfig();
    if (!cfg) return [];
    const res = await fetch(`${cfg.travelApiUrl}/stations/${codigo}/timetable/${dia}`, {
      headers: {
        'User-Agent': 'PAROU.PT/2.0',
        Accept: 'application/json',
        'x-api-key': cfg.travelApiKey,
        'x-cp-connect-id': cfg.xcck,
        'x-cp-connect-secret': cfg.xccs,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401) config = null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json() as { stationStops?: ParagemCp[] };
    const dados = Array.isArray(j.stationStops) ? j.stationStops : [];
    quadros.set(chave, { quando: Date.now(), dados, falha: 0 });
    if (quadros.size > 80) {
      const primeiro = quadros.keys().next().value;
      if (primeiro) quadros.delete(primeiro);
    }
    return dados;
  } catch (e: any) {
    quadros.set(chave, { quando: cached?.quando || 0, dados: cached?.dados || [], falha: Date.now() });
    console.warn('[CP] Quadro da estação indisponível:', e?.message || e);
    return cached?.dados || [];
  }
}

export function atrasoCpMinutos(quadro: ParagemCp[], tripId: string, scheduledTime: string): number | null {
  const n = numeroComboioCp(tripId);
  if (!n) return null;
  const hora = String(scheduledTime || '').slice(0, 5);
  const cand = quadro.filter((p) => String(p.trainNumber) === n);
  if (!cand.length) return null;
  const bate = cand.find((p) => String(p.departureTime || p.arrivalTime || '').slice(0, 5) === hora) || (cand.length === 1 ? cand[0] : null);
  if (!bate || bate.delay === undefined || bate.delay === null) return null;
  const atraso = Number(bate.delay);
  if (!Number.isFinite(atraso) || Math.abs(atraso) > 180) return null;
  return atraso;
}

export function limparCacheCp(): void {
  config = null;
  quadros.clear();
}
