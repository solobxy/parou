// Descarrega a base de moradas (release «moradas» do parou-dados, refeita todos os meses) para o disco do servidor.
// À parte dos horários: são ~200 MB que mudam pouco e a pesquisa abre-a sozinha quando o ficheiro muda.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { FICHEIRO_MORADAS, haMoradas } from './moradas';

const URL_BASE = process.env.PAROU_MORADAS_URL || 'https://github.com/solobxy/parou-dados/releases/download/moradas';
const DIA_MS = 24 * 3600_000;
let emCurso = false;

export async function atualizarMoradas(): Promise<'igual' | 'nova' | 'erro'> {
  if (emCurso) return 'igual';
  emCurso = true;
  const ficheiro = FICHEIRO_MORADAS(), novo = `${ficheiro}.novo`, marca = `${ficheiro}.sha256`;
  try {
    const res = await fetch(`${URL_BASE}/moradas.json`, { redirect: 'follow', signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`moradas.json: HTTP ${res.status}`);
    const man = await res.json() as { sha256?: string; bytes?: number };
    if (!/^[0-9a-f]{64}$/.test(String(man.sha256)) || !(Number(man.bytes) > 50_000_000)) throw new Error('moradas.json estranho');
    let atual = '';
    try { atual = fs.readFileSync(marca, 'utf8').trim(); } catch { /* primeira vez */ }
    if (atual === man.sha256 && fs.existsSync(ficheiro)) return 'igual';
    const livre = fs.statfsSync(path.dirname(ficheiro));
    if (livre.bavail * livre.bsize < Number(man.bytes) + 1_500_000_000) throw new Error('pouco espaço em disco');
    const corpo = await fetch(`${URL_BASE}/moradas.db.gz`, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60_000) });
    if (!corpo.ok || !corpo.body) throw new Error(`moradas.db.gz: HTTP ${corpo.status}`);
    const soma = crypto.createHash('sha256');
    const medir = new Transform({ transform(p, _e, ok) { soma.update(p); ok(null, p); } });
    await pipeline(Readable.fromWeb(corpo.body as any), zlib.createGunzip(), medir, fs.createWriteStream(novo));
    if (soma.digest('hex') !== man.sha256) throw new Error('o ficheiro chegou estragado');
    fs.renameSync(novo, ficheiro);
    fs.writeFileSync(marca, man.sha256 as string);
    console.log(`[Moradas] base nova (${Math.round(Number(man.bytes) / 1e6)} MB)`);
    return 'nova';
  } catch (err: any) {
    console.warn('[Moradas] não deu para atualizar:', err?.message || err);
    try { fs.rmSync(novo, { force: true }); } catch { /* fica para a próxima */ }
    return 'erro';
  } finally { emCurso = false; }
}

/** Ao arrancar (sem atrasar as primeiras respostas) e depois uma vez por dia; se falhar, tenta de 10 em 10 minutos */
export function iniciarMoradas(): void {
  if (process.env.IS_WORKER === 'true' || process.env.PAROU_MORADAS_DB) return;
  haMoradas(); // abre já o ficheiro que está no disco, para a primeira pessoa não esperar por ele
  const correr = async () => {
    const r = await atualizarMoradas();
    setTimeout(() => { void correr(); }, r === 'erro' && !haMoradas() ? 10 * 60_000 : DIA_MS).unref();
  };
  setTimeout(() => { void correr(); }, 20_000).unref();
}
