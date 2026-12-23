// Títulos dos avisos nas outras línguas da app (inglês, francês, alemão). Os operadores escrevem em português; sem isto,
// quem usa a app em inglês via «Greve dos maquinistas terá impacto ligeiro…» (pedido do Dinis, 27/11/2026).
// Cada título é traduzido uma vez (serviço público MyMemory) e fica guardado em disco; os pedidos vão devagar, em segundo
// plano, e nunca atrasam uma resposta. Com um email de contacto em TRADUCOES_CONTACTO (no servidor) a quota diária é maior.
// Sem tradução ainda, a app mostra um título feito a partir do tipo do aviso (ex.: «Strike»), pelo dicionário da app.
import fs from 'node:fs';
import path from 'node:path';

export type LinguaAviso = 'en' | 'fr' | 'de' | 'es' | 'it' | 'nl' | 'pl';
/** Por esta ordem: as línguas mais usadas na app traduzem-se primeiro (a quota do serviço é diária) */
export const LINGUAS_AVISOS: LinguaAviso[] = ['en', 'es', 'fr', 'de', 'it', 'nl', 'pl'];

const FICHEIRO = path.join(process.env.PAROU_DATA_DIR || '/tmp/parou-dados', 'traducoes-avisos.json');
const MAX_POR_HORA = 400;
const MAX_TAMANHO = 450;
/** O serviço dá 50 000 letras por dia: a fila de fundo (títulos dos avisos) deixa sempre folga para o que alguém está a ver agora */
const LETRAS_FUNDO_DIA = 35_000;
const PAUSA_SEM_QUOTA = 3600_000;

type Tabela = Record<string, Partial<Record<LinguaAviso, string>>>;
let tabela: Tabela = {};
let carregada = false;
let sujo = false;
const fila: Array<{ texto: string; lingua: LinguaAviso; ja?: boolean }> = [];
const naFila = new Set<string>();
let aTrabalhar = false;
let pedidosNaHora: number[] = [];
let pausaAte = 0;
let gasto = { dia: '', letras: 0 };

/** O serviço de traduções já não dá mais por hoje */
export class QuotaGasta extends Error {}

const chave = (texto: string) => texto.replace(/\s+/g, ' ').trim();

function carregar(): void {
  if (carregada) return;
  carregada = true;
  try {
    const j = JSON.parse(fs.readFileSync(FICHEIRO, 'utf8'));
    if (j && typeof j === 'object') tabela = j;
  } catch { /* ainda não há traduções */ }
}

function guardar(): void {
  if (!sujo) return;
  sujo = false;
  try {
    const chaves = Object.keys(tabela);
    if (chaves.length > 5000) for (const k of chaves.slice(0, chaves.length - 4000)) delete tabela[k];
    fs.mkdirSync(path.dirname(FICHEIRO), { recursive: true });
    const tmp = `${FICHEIRO}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(tabela));
    fs.renameSync(tmp, FICHEIRO);
  } catch (e: any) {
    console.warn('[Traduções dos avisos] não deu para guardar:', e?.message || e);
  }
}

async function traduzirMyMemory(texto: string, lingua: LinguaAviso): Promise<string | null> {
  // caixa de contacto do projeto (aumenta a quota diária do serviço); pode trocar-se em TRADUCOES_CONTACTO
  const caixa = process.env.TRADUCOES_CONTACTO || 'dinis@parou.pt';
  const contacto = `&de=${encodeURIComponent(caixa)}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(texto)}&langpair=pt-PT|${lingua}${contacto}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'PAROU.PT/1.0 (+https://parou.pt)' } });
  if (r.status === 429) throw new QuotaGasta('HTTP 429');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j: any = await r.json();
  const t = String(j?.responseData?.translatedText || '').trim();
  // o serviço devolve avisos de quota no lugar da tradução
  if (/USED ALL AVAILABLE FREE TRANSLATIONS/i.test(t)) throw new QuotaGasta('quota do dia');
  if (!t || /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID LANGUAGE/i.test(t) || Number(j?.responseStatus) >= 400) return null;
  return t;
}

const numeros = (s: string): string[] => s.replace(/(\d)[.\u00a0\u202f](?=\d{3}\b)/g, '$1').match(/\d{3,}/g) || [];
/**
 * O tradutor às vezes troca números: a 22/12/2026 «Greve - Atualização - 21-12-2026» veio como «21.12.2023» em alemão e polaco.
 * Os números com três ou mais algarismos (anos, linhas) têm de ser os do original: um só errado corrige-se; mais, fica o original.
 */
export function comNumerosCertos(original: string, traducao: string): string {
  const a = numeros(original), b = numeros(traducao);
  const faltam = [...a], sobram: string[] = [];
  for (const n of b) { const i = faltam.indexOf(n); if (i >= 0) faltam.splice(i, 1); else sobram.push(n); }
  if (!faltam.length && !sobram.length) return traducao;
  if (faltam.length === 1 && sobram.length === 1) return traducao.replace(new RegExp(`(?<!\\d)${sobram[0]}(?!\\d)`), faltam[0]);
  return original;
}

let tradutor: (texto: string, lingua: LinguaAviso) => Promise<string | null> = traduzirMyMemory;

/** Para os testes: trocar o serviço de tradução */
export function usarTradutor(f: typeof tradutor): void {
  tradutor = f;
}

/** Os títulos traduzidos que já existem (para juntar ao aviso na resposta) */
export function titulosTraduzidos(texto: string | undefined): Partial<Record<LinguaAviso, string>> | undefined {
  if (!texto) return undefined;
  carregar();
  const t = tabela[chave(texto).slice(0, MAX_TAMANHO)];
  if (!t || !Object.keys(t).length) return undefined;
  return Object.fromEntries(Object.entries(t).map(([l, x]) => [l, comNumerosCertos(texto, x as string)]));
}

/** A tradução guardada de um texto, se já existir */
export function traducaoGuardada(texto: string, lingua: LinguaAviso): string | undefined {
  carregar();
  const t = tabela[chave(texto).slice(0, MAX_TAMANHO)]?.[lingua];
  return t ? comNumerosCertos(texto, t) : undefined;
}

/** Alguém está a ver isto agora, nesta língua: passa à frente da fila (em segundo plano; não espera) */
export function pedirTraducoesJa(textos: string[], lingua: LinguaAviso): void {
  carregar();
  for (const bruto of [...textos].reverse()) {
    const texto = chave(bruto).slice(0, MAX_TAMANHO);
    if (!texto || tabela[texto]?.[lingua]) continue;
    const k = `${lingua}|${texto}`;
    if (naFila.has(k)) { const i = fila.findIndex((f) => f.lingua === lingua && f.texto === texto); if (i >= 0) { const [f] = fila.splice(i, 1); fila.unshift({ ...f, ja: true }); } continue; }
    if (fila.length > 5000) continue;
    naFila.add(k);
    fila.unshift({ texto, lingua, ja: true });
  }
  void trabalhar(400).catch(() => {});
}

/** Põe na fila os textos ainda sem tradução (em segundo plano; não espera) */
export function pedirTraducoes(textos: Array<string | undefined>, esperaMs = 1200): Promise<void> {
  carregar();
  for (const bruto of textos) {
    if (!bruto) continue;
    const texto = chave(bruto).slice(0, MAX_TAMANHO);
    if (!texto) continue;
    for (const lingua of LINGUAS_AVISOS) {
      if (tabela[texto]?.[lingua]) continue;
      const k = `${lingua}|${texto}`;
      if (naFila.has(k)) continue;
      naFila.add(k);
      fila.push({ texto, lingua });
    }
  }
  return trabalhar(esperaMs);
}

async function trabalhar(esperaMs: number): Promise<void> {
  // sem quota: espera uma hora e volta a tentar com um só pedido, em vez de gastar centenas em respostas de erro
  if (aTrabalhar || Date.now() < pausaAte) return;
  aTrabalhar = true;
  let novas = 0;
  try {
    while (fila.length) {
      const agora = Date.now();
      pedidosNaHora = pedidosNaHora.filter((t) => agora - t < 3600_000);
      if (pedidosNaHora.length >= MAX_POR_HORA) break;
      const dia = new Date(agora).toISOString().slice(0, 10);
      if (gasto.dia !== dia) gasto = { dia, letras: 0 };
      // os pedidos de quem está a ver vêm à frente da fila; os outros param quando a parte deles acaba
      if (!fila[0].ja && gasto.letras >= LETRAS_FUNDO_DIA) break;
      const pedido = fila.shift()!;
      const { texto, lingua } = pedido;
      naFila.delete(`${lingua}|${texto}`);
      pedidosNaHora.push(agora);
      gasto.letras += texto.length;
      try {
        const t = await tradutor(texto, lingua);
        if (t) {
          (tabela[texto] ||= {})[lingua] = t;
          sujo = true;
          // a fila pode levar horas (no máximo 60 por hora): guarda de 10 em 10, para um reinício não perder o feito
          if (++novas % 10 === 0) guardar();
        }
      } catch (e) {
        if (e instanceof QuotaGasta) {
          fila.unshift(pedido);
          naFila.add(`${lingua}|${texto}`);
          pausaAte = Date.now() + PAUSA_SEM_QUOTA;
          console.warn(`[Traduções dos avisos] ${e.message}: ${fila.length} por traduzir; volta a tentar daqui a uma hora`);
          break;
        }
        // serviço em baixo: tenta outra vez na próxima leitura dos avisos
      }
      if (esperaMs) await new Promise((r) => setTimeout(r, esperaMs));
    }
  } finally {
    aTrabalhar = false;
    guardar();
  }
}
