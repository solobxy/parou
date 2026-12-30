import { getDatabase, registerCacheClearCallback } from './db/gtfsDatabase';
import { quadroEstacaoCp } from './cpAtrasos';

// Atrasos dos comboios para o planeador. O 3/5 de 30/12/2026: os trajetos com a CP saíam sempre com a hora do horário, mesmo com
// o comboio 20 minutos atrasado, enquanto a paragem já mostrava o atraso. A fonte é a mesma das paragens (o quadro de cada estação
// em cp.pt). Pede-se o das estações perto da partida e da chegada, e o das grandes estações, por onde passam quase todos os comboios.

const GRANDES = ['94_2006', '94_31039', '94_36004', '94_34009']; // Porto-Campanhã, Lisboa-Oriente, Coimbra-B, Entroncamento
const VALIDADE_MS = 3 * 60_000;
const TTL_GRANDES_MS = 60_000;
const RAIO_KM = 3;

interface Quadro { quando: number; atrasos: Map<string, number> }
const quadros = new Map<string, Quadro>();
const emCurso = new Map<string, Promise<void>>();
let versao = 0;
export const versaoComboios = () => versao;

let estacoes: Array<{ id: string; lat: number; lon: number }> | null = null;
registerCacheClearCallback(() => { estacoes = null; });

/** As estações da CP mais perto de um ponto (código «94_2006»), até 3 km */
export function estacoesPerto(lat: number, lon: number, quantas = 2): string[] {
  if (!estacoes) {
    try {
      estacoes = (getDatabase().prepare("SELECT stop_id AS id, stop_lat AS lat, stop_lon AS lon FROM stops WHERE feed_id = 'cp'").all() as Array<{ id: string; lat: number; lon: number }>)
        .map((s) => ({ id: s.id.replace(/^cp:/, ''), lat: Number(s.lat), lon: Number(s.lon) })).filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
    } catch { return []; }
  }
  const cos = Math.cos((lat * Math.PI) / 180);
  return estacoes.map((s) => ({ id: s.id, d: Math.hypot((s.lat - lat) * 111.2, (s.lon - lon) * 111.2 * cos) }))
    .filter((s) => s.d <= RAIO_KM).sort((a, b) => a.d - b.d).slice(0, quantas).map((s) => s.id);
}

/** Guarda o que o quadro de uma estação diz: comboio → atraso em segundos (só os comboios de que a CP dá o atraso) */
export function guardarQuadro(estacao: string, paragens: Array<{ trainNumber: number; delay?: number | null }>, quando = Date.now()): void {
  const atrasos = new Map<string, number>();
  for (const p of paragens) {
    const m = Number(p.delay);
    if (p.delay === undefined || p.delay === null || !Number.isFinite(m) || Math.abs(m) > 180) continue;
    atrasos.set(String(p.trainNumber), Math.max(0, Math.round(m * 60))); // um comboio não sai antes da hora
  }
  quadros.set(estacao, { quando, atrasos });
  if (quadros.size > 120) quadros.delete(quadros.keys().next().value!);
  versao++;
}

async function pedir(estacao: string): Promise<void> {
  const ja = emCurso.get(estacao);
  if (ja) return ja;
  const p = quadroEstacaoCp(`cp:${estacao}`).then((q) => { if (q.length) guardarQuadro(estacao, q); }).catch(() => undefined).finally(() => { emCurso.delete(estacao); });
  emCurso.set(estacao, p);
  return p;
}

/** Atualiza os quadros precisos para uma viagem. As grandes estações vão por trás (não se espera por elas depois da primeira vez). */
export async function atualizarComboios(perto: string[]): Promise<void> {
  if (!perto.length) return;
  const agora = Date.now();
  const espera: Promise<void>[] = [];
  for (const e of new Set(perto)) if (agora - (quadros.get(e)?.quando || 0) > 20_000) espera.push(pedir(e));
  for (const e of GRANDES) {
    const q = quadros.get(e);
    if (agora - (q?.quando || 0) <= TTL_GRANDES_MS) continue;
    const p = pedir(e);
    if (!q || agora - q.quando > VALIDADE_MS) espera.push(p);
  }
  await Promise.all(espera);
}

/** comboio → estação → atraso (s), só com quadros recentes */
export function atrasosDosComboios(agora = Date.now()): Map<string, Map<string, number>> {
  const m = new Map<string, Map<string, number>>();
  for (const [e, q] of quadros) {
    if (agora - q.quando > VALIDADE_MS) continue;
    for (const [n, s] of q.atrasos) {
      if (!m.has(n)) m.set(n, new Map());
      m.get(n)!.set(e, s);
    }
  }
  return m;
}

/**
 * Atraso em cada paragem de um comboio. Numa estação com quadro vale o dela; daí para a frente mantém-se até à próxima com quadro.
 * Antes da primeira com quadro não se sabe (`desde`): fica a hora do horário, para ninguém chegar tarde por causa de um palpite.
 * As horas nunca andam para trás. null = nenhuma das paragens tem quadro.
 */
export function atrasosDoComboio(paragens: string[], partidas: number[], porEstacao: Map<string, number>): { atrasos: Int32Array; desde: number } | null {
  const atrasos = new Int32Array(paragens.length);
  let desde = -1, atual = 0, anterior = -Infinity;
  for (let i = 0; i < paragens.length; i++) {
    const s = porEstacao.get(paragens[i].replace(/^cp:/, ''));
    if (s !== undefined) { atual = s; if (desde < 0) desde = i; }
    if (desde < 0) continue;
    if (partidas[i] + atual < anterior) atual = anterior - partidas[i];
    atrasos[i] = atual;
    anterior = partidas[i] + atual;
  }
  return desde < 0 ? null : { atrasos, desde };
}

export function limparComboios(): void { quadros.clear(); emCurso.clear(); estacoes = null; versao++; }
