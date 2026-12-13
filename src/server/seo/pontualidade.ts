// Pontualidade por linha para as páginas públicas, a partir dos atrasos medidos (atrasos.db).
//
// O que está guardado: de 5 em 5 minutos o servidor conta, por dia, feed, linha (route_id), hora e minuto de atraso,
// a diferença entre a hora estimada de chegada (tempo real do operador) e o horário. Feeds com histórico por linha:
// cmh (Carris Metropolitana), unirh (UNIR) e tub_braga (TUB). A STCP entra noutro resumo, só por operador
// (/var/lib/parou-pontualidade), sem linha — uma página de linha da STCP só mostra o bloco se um dia estes dados
// passarem a trazer a linha. A UNIR não se publica (relatório pago à TMP): uma flag, desligada.
//
// A horas = atraso entre −1 e +5 min (a mesma convenção dos relatórios). Abaixo de MIN_AMOSTRAS a linha não se mostra.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { DateTime } from 'luxon';
import { DIAS_JANELA, MIN_AMOSTRAS } from '../atrasosMedidos';

const ZONA = 'Europe/Lisbon';

/**
 * Publicar a pontualidade medida da UNIR (TMP). Desligado: esse detalhe vende-se à TMP e não vai para o site.
 * STCP, Carris Metropolitana e TUB ficam de fora desta flag (publicam-se quando há amostras).
 */
export const PUBLICAR_PONTUALIDADE_UNIR = false;

/** Amostras mínimas numa faixa horária para a linha da tabela; a linha inteira usa MIN_AMOSTRAS */
export const MIN_AMOSTRAS_FAIXA = 100;

export function pontualidadePublica(feed: string): boolean {
  const f = String(feed || '');
  if (f === 'unir' || f === 'unirh') return PUBLICAR_PONTUALIDADE_UNIR;
  return true;
}

export interface Balde { linha: string; hora: number; minuto: number; n: number }
export interface Contagem { minuto: number; n: number }

export interface ResumoFaixa {
  id: string;
  amostras: number;
  aHorasPct: number;
  mais5Pct: number;
  medianaMin: number;
  p90Min: number;
}

export interface ResumoPontualidade extends ResumoFaixa {
  faixas: ResumoFaixa[];
}

/** Faixas do dia (hora de Lisboa). `ate` exclusivo; se `ate` < `de`, a faixa passa da meia-noite. */
export const FAIXAS_HORA: Array<{ id: string; de: number; ate: number }> = [
  { id: 'manha', de: 7, ate: 10 },
  { id: 'dia', de: 10, ate: 16 },
  { id: 'tarde', de: 16, ate: 20 },
  { id: 'noite', de: 20, ate: 7 },
];

export function naFaixa(hora: number, de: number, ate: number): boolean {
  return de < ate ? hora >= de && hora < ate : hora >= de || hora < ate;
}

const soma = (linhas: Array<{ n: number }>) => linhas.reduce((a, x) => a + Number(x.n), 0);

/** Percentil de um histograma de minutos inteiros (p = 0.5 mediana, p = 0.9 p90) */
export function percentilMin(h: Contagem[], p: number): number | null {
  const tot = soma(h);
  if (!tot) return null;
  const alvo = p * tot;
  let acc = 0;
  for (const x of [...h].sort((a, b) => a.minuto - b.minuto)) {
    acc += Number(x.n);
    if (acc >= alvo) return x.minuto;
  }
  return null;
}

const arred = (x: number) => Math.round(x * 10) / 10;

function resumir(h: Contagem[], id: string): ResumoFaixa | null {
  const n = soma(h);
  if (!n) return null;
  const aHoras = h.filter((x) => x.minuto >= -1 && x.minuto <= 5).reduce((a, x) => a + Number(x.n), 0);
  const tarde = h.filter((x) => x.minuto >= 6).reduce((a, x) => a + Number(x.n), 0);
  const mediana = percentilMin(h, 0.5);
  const p90 = percentilMin(h, 0.9);
  if (mediana == null || p90 == null) return null;
  return { id, amostras: n, aHorasPct: arred((100 * aHoras) / n), mais5Pct: arred((100 * tarde) / n), medianaMin: mediana, p90Min: p90 };
}

/** Junta baldes (já de uma linha) num resumo. null se não chegar a `minimo` amostras. */
export function resumoDeBaldes(baldes: Array<{ hora?: number; minuto: number; n: number }>, minimo = MIN_AMOSTRAS): ResumoPontualidade | null {
  const juntos = new Map<number, number>();
  for (const b of baldes) juntos.set(b.minuto, (juntos.get(b.minuto) || 0) + Number(b.n));
  const h = [...juntos.entries()].map(([minuto, n]) => ({ minuto, n }));
  const geral = resumir(h, 'tudo');
  if (!geral || geral.amostras < minimo) return null;
  const faixas: ResumoFaixa[] = [];
  for (const f of FAIXAS_HORA) {
    const porMin = new Map<number, number>();
    for (const b of baldes) {
      if (b.hora == null || !naFaixa(b.hora, f.de, f.ate)) continue;
      porMin.set(b.minuto, (porMin.get(b.minuto) || 0) + Number(b.n));
    }
    const r = resumir([...porMin.entries()].map(([minuto, n]) => ({ minuto, n })), f.id);
    if (r && r.amostras >= MIN_AMOSTRAS_FAIXA) faixas.push(r);
  }
  return { ...geral, faixas };
}

/** Feed e route_id da base de horários → feed e chaves de linha na tabela atrasos. null se não se publica. */
export function chavesDaLinha(feedId: string, routeId: string): { feed: string; linhas: string[] } | null {
  if (!pontualidadePublica(feedId)) return null;
  const id = String(routeId || '');
  if (feedId === 'carris_metropolitana' || feedId === 'cmh') {
    const n = id.replace(/^(cmh:|cm:)/, '');
    return { feed: 'cmh', linhas: [`cmh:${n}`, `cm:${n}`, n] };
  }
  if (feedId === 'tub_braga') {
    const n = id.replace(/^tub_braga:/, '');
    return { feed: 'tub_braga', linhas: [id, `tub_braga:${n}`, n] };
  }
  if (feedId === 'stcp') {
    const n = id.replace(/^stcp:/, '');
    return { feed: 'stcp', linhas: [id, `stcp:${n}`, n] };
  }
  return null;
}

/** Hubs públicos. A UNIR não tem hub. Porto e STCP só enchem quando houver amostras por linha. */
export const HUBS_ATRASOS: Array<{ slug: string; feeds: string[] }> = [
  { slug: 'porto', feeds: ['stcp'] },
  { slug: 'stcp', feeds: ['stcp'] },
  { slug: 'lisboa', feeds: ['carris_metropolitana'] },
  { slug: 'carris-metropolitana', feeds: ['carris_metropolitana'] },
  { slug: 'braga', feeds: ['tub_braga'] },
  { slug: 'tub-braga', feeds: ['tub_braga'] },
];

export function cidadeDoFeed(feedId: string): string {
  if (feedId === 'stcp') return 'Porto';
  if (feedId === 'carris_metropolitana' || feedId === 'cmh') return 'Lisboa';
  if (feedId === 'tub_braga') return 'Braga';
  return '';
}

function pastaDados(): string {
  return process.env.PAROU_DATA_DIR || '/tmp/parou-dados';
}

function desde14(agora = DateTime.now().setZone(ZONA)): string {
  return agora.setZone(ZONA).minus({ days: DIAS_JANELA }).toFormat('yyyyMMdd');
}

/** Baldes dos últimos DIAS_JANELA dias de um feed. Vazio se a base não existir ou não abrir (disco cheio, etc.). */
export function lerBaldes(feed: string, agora = DateTime.now().setZone(ZONA)): Balde[] {
  if (!pontualidadePublica(feed)) return [];
  const ficheiro = path.join(pastaDados(), 'atrasos.db');
  if (!fs.existsSync(ficheiro)) return [];
  let b: DatabaseSync | null = null;
  try {
    b = new DatabaseSync(ficheiro, { readOnly: true });
    return b.prepare(
      'SELECT linha, hora, minuto, SUM(n) AS n FROM atrasos WHERE feed = ? AND dia >= ? GROUP BY linha, hora, minuto',
    ).all(feed, desde14(agora)) as unknown as Balde[];
  } catch {
    return [];
  } finally {
    try { b?.close(); } catch { /* já fechada */ }
  }
}

const cacheBaldes = new Map<string, { dia: string; v: Balde[] }>();

function baldesDoDia(feed: string, agora = DateTime.now().setZone(ZONA)): Balde[] {
  const dia = agora.setZone(ZONA).toISODate() || '';
  const c = cacheBaldes.get(feed);
  if (c && c.dia === dia) return c.v;
  const v = lerBaldes(feed, agora);
  cacheBaldes.set(feed, { dia, v });
  return v;
}

/** Escolhe a primeira chave que tenha amostras (não soma aliases: seriam as mesmas passagens duas vezes). */
export function baldesDaLinha(baldes: Balde[], chaves: string[]): Balde[] {
  for (const k of chaves) {
    const parte = baldes.filter((b) => b.linha === k);
    if (parte.length) return parte;
  }
  return [];
}

export interface LinhaParaPontualidade {
  feedId: string;
  routeId: string;
  codigo: string;
  nome: string;
  slugOperador: string;
  slugLinha: string;
}

export interface LinhaComPontualidade extends LinhaParaPontualidade {
  resumo: ResumoPontualidade;
}

/** Pontualidade de uma linha, ou null (sem amostras, abaixo do limiar, ou feed que não se publica). */
export function pontualidadeDaLinha(linha: Pick<LinhaParaPontualidade, 'feedId' | 'routeId'>, agora = DateTime.now().setZone(ZONA)): ResumoPontualidade | null {
  const ch = chavesDaLinha(linha.feedId, linha.routeId);
  if (!ch) return null;
  return resumoDeBaldes(baldesDaLinha(baldesDoDia(ch.feed, agora), ch.linhas));
}

/**
 * Linhas com amostras suficientes, da mais atrasada para a mais pontual (maior % com mais de 5 min).
 * A UNIR nunca entra, mesmo que a base a tenha.
 */
export function rankingPontualidade(linhas: LinhaParaPontualidade[], agora = DateTime.now().setZone(ZONA)): LinhaComPontualidade[] {
  const porFeed = new Map<string, Map<string, Balde[]>>();
  const grupo = (feed: string) => {
    let m = porFeed.get(feed);
    if (m) return m;
    m = new Map();
    for (const b of baldesDoDia(feed, agora)) {
      const l = m.get(b.linha) || [];
      l.push(b);
      m.set(b.linha, l);
    }
    porFeed.set(feed, m);
    return m;
  };
  const out: LinhaComPontualidade[] = [];
  for (const l of linhas) {
    const ch = chavesDaLinha(l.feedId, l.routeId);
    if (!ch) continue;
    const mapa = grupo(ch.feed);
    let baldes: Balde[] = [];
    for (const k of ch.linhas) {
      const parte = mapa.get(k);
      if (parte?.length) { baldes = parte; break; }
    }
    const resumo = resumoDeBaldes(baldes);
    if (resumo) out.push({ ...l, resumo });
  }
  out.sort((a, b) => b.resumo.mais5Pct - a.resumo.mais5Pct || b.resumo.amostras - a.resumo.amostras || a.codigo.localeCompare(b.codigo, 'pt', { numeric: true }));
  return out;
}

export function limparCachePontualidade(): void {
  cacheBaldes.clear();
}
