// Pesquisa de moradas de Portugal (continente, Açores e Madeira): ruas, números de porta e códigos postais, tudo numa base
// própria (moradas.db, feita por parou-dados/moradas/construir.py com o INE, o OpenStreetMap e o GeoNames).
// Responde em milissegundos e não pede nada a serviços de fora. Regra de ouro: ninguém procura a sua morada e fica sem ela.
//
// Como procura: separa o que se escreveu em rua, número, sítio e código postal; experimenta as várias leituras possíveis
// («25 de Abril 5» tem dois números; em «rua do porto 5» o Porto é a rua, em «rua direita porto» é o sítio); junta as ruas que
// servem em cada leitura e ordena-as pelo nome, pelo sítio escrito, por terem mesmo aquele número e pela distância à pessoa.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizarParaPesquisa } from './pesquisaParagens';
import { expandirAbreviaturasPT } from './moradasPortugal';

export interface MoradaEncontrada {
  id: string;
  titulo: string;
  /** Onde fica: «São Pedro da Cova, Gondomar · 4510-222» */
  sitio: string;
  tipo: 'morada' | 'rua' | 'codigo' | 'localidade';
  /** O número pedido existe mesmo nessa rua, nas moradas oficiais */
  portaCerta?: boolean;
  /** É o tipo de via que se escreveu (avenida, rotunda…) */
  mesmoTipo?: boolean;
  lat: number;
  lon: number;
  distancia?: number;
  pontos: number;
  /** 0 a 1: quanto o nome da rua é o que se escreveu */
  texto: number;
  /** O número pedido não está nas listas oficiais e não há vizinhos ao pé: a posição na rua é só aproximada */
  aproximada?: boolean;
  /** A rua, sem número (para juntar com os locais do mapa) */
  rua: string;
}

const PASTA = () => process.env.PAROU_DATA_DIR || '/tmp/parou-dados';
export const FICHEIRO_MORADAS = () => process.env.PAROU_MORADAS_DB || path.join(PASTA(), 'moradas.db');

type Rua = {
  id: number; nome: string; zona: string; freguesia: string; concelho: string; lugar: string; distrito: string;
  lat: number; lon: number; n: number; cp: string; alt: string;
};
type Base = {
  db: DatabaseSync; mtime: number; ficheiro: string;
  ids: any; portas: any; cp: any; cpPerto: any; cpComeco: any; cpZona: any;
  vocab: Map<string, string[]> | null; temPalavra: any;
};
let base: Base | null = null;
let vistoEm = 0;

/** Passa o ficheiro pela memória do sistema (sem prender a app): as primeiras pesquisas depois de um arranque liam-no do disco e
 *  demoravam segundos. Repete-se de meia em meia hora; com ele já em memória custa menos de meio segundo. */
let relogio: ReturnType<typeof setInterval> | null = null;
function aquecer(): void {
  if (process.env.IS_WORKER === 'true' || !base) return;
  fs.createReadStream(base.ficheiro, { highWaterMark: 1 << 20 }).on('error', () => {}).resume();
  if (!relogio) { relogio = setInterval(aquecer, 30 * 60_000); relogio.unref(); }
}

function abrir(): Base | null {
  const agora = Date.now();
  if (agora - vistoEm < 60_000 && (base || vistoEm)) return base;
  vistoEm = agora;
  const f = FICHEIRO_MORADAS();
  let mtime = 0;
  try { mtime = fs.statSync(f).mtimeMs; } catch { return base; }
  if (base && base.mtime === mtime && base.ficheiro === f) return base;
  try {
    const db = new DatabaseSync(f, { readOnly: true });
    db.exec('PRAGMA mmap_size=268435456; PRAGMA cache_size=-8000;');
    const nova: Base = {
      db, mtime, ficheiro: f, vocab: null,
      ids: db.prepare('SELECT rowid AS id FROM ruas_fts WHERE ruas_fts MATCH ? LIMIT ?'),
      portas: db.prepare('SELECT portas FROM ruas WHERE id = ?'),
      cp: db.prepare('SELECT cp, lat, lon, sitio, ruas FROM cps WHERE cp = ?'),
      cpPerto: db.prepare('SELECT cp, lat, lon, sitio, ruas FROM cps WHERE cp BETWEEN ? AND ? ORDER BY abs(CAST(substr(cp, 6) AS INTEGER) - ?) LIMIT 1'),
      cpComeco: db.prepare('SELECT cp, lat, lon, sitio, ruas FROM cps WHERE cp >= ? AND cp < ?'),
      cpZona: db.prepare('SELECT sitio, avg(lat) AS lat, avg(lon) AS lon, count(*) AS n FROM cps WHERE cp BETWEEN ? AND ? GROUP BY sitio ORDER BY n DESC LIMIT 3'),
      temPalavra: db.prepare('SELECT 1 AS x FROM palavras WHERE p >= ? AND p < ? LIMIT 1'),
    };
    base?.db.close();
    base = nova;
    console.log(`[Moradas] base aberta (${f})`);
    aquecer();
  } catch (err) {
    console.warn('[Moradas] não abriu:', (err as Error)?.message);
  }
  return base;
}

/** Há base de moradas? (sem ela a app usa os caminhos antigos) */
export const haMoradas = (): boolean => Boolean(abrir());

/** Uma palavra sem as diferenças de grafia; tem de ser igual a canon() em parou-dados/moradas/construir.py */
export function canon(p: string): string {
  if (p.length < 3 || /\d/.test(p) || /^[ivxlcdm]+$/.test(p)) return p;
  let r = p.replaceAll('ph', 'f').replaceAll('th', 't').replaceAll('y', 'i').replaceAll('ct', 't').replaceAll('pt', 't');
  r = r.replace(/([bcdfglmnprst])\1/g, '$1');
  return r.endsWith('z') ? `${r.slice(0, -1)}s` : r;
}
const fichas = (t: string): string[] => normalizarParaPesquisa(t).split(' ').filter(Boolean).map(canon);

const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'as', 'os', 'em', 'na', 'no', 'nas', 'nos', 'ao', 'aos', 'd', 'com', 'por', 'para', 'sem', 'the', 'of', 'n']);
const TIPOS: Record<string, string> = {
  r: 'rua', rua: 'rua', av: 'avenida', avenida: 'avenida', avda: 'avenida', ave: 'avenida', tv: 'travessa', trav: 'travessa', travessa: 'travessa', pct: 'praceta', praceta: 'praceta', pcta: 'praceta',
  lg: 'largo', lgo: 'largo', largo: 'largo', pc: 'praca', praca: 'praca', pca: 'praca', estr: 'estrada', est: 'estrada', estrada: 'estrada', al: 'alameda', alameda: 'alameda', calc: 'calcada', calcada: 'calcada', cc: 'calcada',
  urb: 'urbanizacao', urbanizacao: 'urbanizacao', beco: 'beco', bco: 'beco', rotunda: 'rotunda', caminho: 'caminho', cam: 'caminho', azinhaga: 'azinhaga', azinh: 'azinhaga', escadas: 'escadas', escadinhas: 'escadinhas', bairro: 'bairro', br: 'bairro', brr: 'bairro',
  quinta: 'quinta', qta: 'quinta', patio: 'patio', canada: 'canada', vereda: 'vereda', viela: 'viela', ladeira: 'ladeira', impasse: 'impasse', loteamento: 'loteamento', lot: 'loteamento', sitio: 'sitio', casal: 'casal', monte: 'monte',
  rampa: 'rampa', quelha: 'quelha', cais: 'cais', lugar: 'lugar', aldeamento: 'aldeamento', passeio: 'passeio', zona: 'zona',
};
/** Tipos que quase só começam nomes de ruas; os outros («quinta», «monte», «casal», «lugar») também são nomes e contam como palavra */
const SO_VIA = new Set(['rua', 'avenida', 'travessa', 'praceta', 'largo', 'praca', 'estrada', 'alameda', 'calcada', 'urbanizacao', 'beco', 'rotunda', 'caminho', 'azinhaga', 'escadas', 'escadinhas', 'canada', 'vereda', 'viela', 'ladeira', 'impasse', 'loteamento', 'rampa', 'quelha', 'bairro']);
const TITULOS = new Set(['dom', 'dona', 'doutor', 'doutora', 'dr', 'dra', 'engenheiro', 'engenheira', 'eng', 'engo', 'professor', 'professora', 'prof', 'profesor', 'profesora', 'arquiteto', 'arq', 'general', 'gen', 'capitao', 'cap', 'coronel', 'cor', 'tenente', 'ten', 'major', 'maj', 'almirante', 'alm', 'marechal', 'mal', 'comandante', 'cmdt', 'comendador', 'com', 'padre', 'pe', 'frei', 'sargento', 'conego', 'presidente', 'pres', 'conselheiro', 'cons', 'infante', 'inf', 'visconde', 'visc', 'conde', 'barao', 'marques', 'duque', 'monsenhor', 'dtor', 'dtora']);
const TROCAS: Record<string, string> = { s: 'sao', sto: 'santo', sta: 'santa', st: 'santo', nsa: 'nosa', nossa: 'nosa', sra: 'senhora', sr: 'senhor', qta: 'quinta', urb: 'urbanizacao', br: 'bairro', gde: 'grande', vn: 'vila', pto: 'porto', lx: 'lisboa', almte: 'almirante' };
const MESES = new Set(['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']);

const EXTENSO: Record<string, number> = { primeiro: 1, um: 1, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quinze: 15, dezaseis: 16, dezasete: 17, dezoito: 18, dezanove: 19, vinte: 20, trinta: 30 };
/** «Primeiro de Dezembro», «vinte e cinco de Abril»: o dia passa a número, para as duas maneiras serem a mesma rua */
function diaEmNumero(ps: string[]): string[] {
  const m = ps.findIndex((p) => MESES.has(p));
  if (m < 1) return ps;
  const antes: number[] = [];
  for (let i = m - 1; i >= 0 && antes.length < 2; i--) { if (EXTENSO[ps[i]]) antes.unshift(i); else if (!VAZIAS.has(ps[i])) break; }
  if (!antes.length) return ps;
  const v = antes.map((i) => EXTENSO[ps[i]]);
  const junto = v.length === 2 && v[0] >= 20 && v[1] < 10;
  const dia = junto ? v[0] + v[1] : v[v.length - 1];
  return [...ps.slice(0, junto ? antes[0] : antes[antes.length - 1]), String(dia), ...ps.slice(antes[antes.length - 1] + 1)];
}

const distM = (aLat: number, aLon: number, bLat: number, bLon: number): number => {
  const dy = (bLat - aLat) * 111_195;
  const dx = (bLon - aLon) * 111_195 * Math.cos((aLat * Math.PI) / 180);
  return Math.sqrt(dx * dx + dy * dy);
};

export interface Lida {
  /** Leituras possíveis, da mais provável para a menos */
  leituras: Array<{ nome: string[]; sitio: string[]; porta: number; letra: string; livre: boolean }>;
  tipo: string;
  cp7: string;
  cp4: string;
  /** Código postal ainda a meio: «4510-2» */
  cpMeio: string;
  /** A pessoa está a escrever uma morada (tem tipo de rua, número ou código postal)? */
  intencao: boolean;
  soCodigo: boolean;
  aEscrever: boolean;
}

/** O que não faz parte da rua nem do número: andar, loja, bloco, lote, telefone… */
function semRuido(t: string): string {
  return ` ${t} `
    .replace(/(?<!\bd[eoa]s?\s)\bportugal\s*$/i, ' ')
    .replace(/\bs\/n\b\.?/gi, ' ')
    .replace(/\bcasa\s*\d+[a-z]?\b/gi, ' ')
    .replace(/(?<![\p{L}\d])(?:lote|lt)\.?\s*(?=\d)/giu, ' ')
    .replace(/\bkm\s*\d+(?:[.,]\d+)?/gi, ' ')
    .replace(/(?<![\p{L}\d])(?:n\.?\s*[ºo°]\.?|n\.|nr\.?|núm(?:ero)?\.?|numero|#|porta)\s*(?=\d)/giu, ' ')
    .replace(/(?<![\p{L}\d])\d{1,2}\s*[.ºªo°]*\s*(?:andar|piso|esq(?:uerdo|uerda)?|dto|dt|dir(?:eito|eita)?|frente|frt|fte|ft|tr[aá]s|trs|posterior|centro)(?![\p{L}])\.?/giu, ' ')
    .replace(/(?<=\d\s*[a-z]?[\s,.ºª°-]*)(?:esq|dto|frt|trs|r\/ch?|rc|r\/chao|cave|scave|sub-?cave|sobreloja|s\/l)(?![\p{L}\d])\.?/giu, ' ')
    // «loja 4», «lj. B», «sala 7.6», «bloco C»: só com o número ou a letra a seguir (há a Rua da Sala e a Rua Fria)
    .replace(/(?<![\p{L}\d])(?:lojas?|lj|sala|sl|frac[cç][aã]o|fra[cç][aã]o|fr|bloco|bl|apt|apartamento|piso|andar)(?![\p{L}])\.?\s*(?:n[ºo.]+\s*)?(?:\d+(?:[.,]\d+)?[a-z]?|[a-z])(?:\s*(?:e|\/|-)\s*\d+)?(?![\p{L}\d])/giu, ' ')
    .replace(/(?<=[\p{L}\d][\s,]+)(?:apartado|caixa postal|cx\.? ?postal|cxp)\.?\s*\d+[a-z]?(?![\p{L}\d])/giu, ' ')
    .replace(/(\d)\s*[ºª°](?!\s*(?:de\s+)?(?:maio|dezembro|janeiro))/gi, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function lerMorada(bruto: string): Lida | null {
  let t = String(bruto || '').normalize('NFC').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').slice(0, 140);
  const aEscrever = !/\s$/.test(bruto);
  let cp7 = '', cp4 = '';
  const meio = t.trim().match(/^([1-9]\d{3})(?:\s?-\s?|\s?)(\d{0,2})$/);
  if (meio) return { leituras: [], tipo: '', cp7: '', cp4: meio[1], cpMeio: `${meio[1]}-${meio[2]}`, intencao: true, soCodigo: true, aEscrever };
  const m7 = [...t.matchAll(/(?<!\d)([1-9]\d{3})\s?-\s?(\d{3})(?!\d)/g)].pop() || t.match(/(?<!\d)([1-9]\d{3}) (\d{3})(?=\s*(?:$|,|\p{L}))/u) || t.match(/(?<![\d])([1-9]\d{3})(\d{3})(?!\d)/);
  if (m7) {
    cp7 = `${m7[1]}-${m7[2]}`; cp4 = m7[1];
    // Depois do código postal vem a terra: fica como último pedaço
    t = `${t.slice(0, m7.index)} , ${t.slice((m7.index as number) + m7[0].length)}`;
  }
  t = t.replace(/\([^)]*\)/g, ' ');
  // «EN 125», «N125», «ER 101-1», «EM 507»
  t = t.replace(/(?<![\p{L}\d])(e\.?n\.?|e\.?r\.?|e\.?m\.?|n)[\s-]?(?=\d{1,4}(?!\d))/giu, (x, k, pos) => {
    const l = k.toLowerCase().replace(/\./g, '');
    if (l === 'n' && (pos > 0 || !/^n\d/i.test(x + t[pos + x.length]))) return x;
    return ({ en: 'Estrada Nacional ', n: 'Estrada Nacional ', er: 'Estrada Regional ', em: 'Estrada Municipal ' } as Record<string, string>)[l];
  });
  t = expandirAbreviaturasPT(semRuido(t).replace(/(\p{L})\.(?=\p{L}{2})/gu, '$1. '));
  t = t.replace(/\b(\d{1,2})\s*[ºo°.]+\s*(?=(?:de\s+)?(?:maio|dezembro|janeiro))/gi, '$1 ');
  // «145-A», «145 A», «12/14», «12-14»: a letra junta-se ao número; dos intervalos fica o primeiro
  // (nas estradas o traço faz parte do nome: «Estrada Nacional 349-3»)
  t = t.replace(/(?<![\p{L}\d-]|(?:nacional|regional|municipal)\s)(\d{1,5})\s*[/-]\s*(\d{1,5})(?![\p{L}\d])/giu, '$1').replace(/(?<![\p{L}\d])(\d{1,5})\s*[-/ ]\s*([a-z])(?:\s*\/\s*[a-z\d]+)?(?=\s*(?:$|,|\s\p{L}{3}))/giu, (x, n, l) => (/^[eao]$/i.test(l) && !/[-/]/.test(x) && !/,|$/.test('') ? x : `${n}${l}`));
  let partes = t.split(/[,;()\n]+/).map((x) => fichas(x)).filter((x) => x.length);
  if (!partes.length) return cp7 ? { leituras: [], tipo: '', cp7, cp4, cpMeio: '', intencao: true, soCodigo: true, aEscrever } : null;
  // A rua é o pedaço que começa pelo tipo («Edifício X, Av. da Liberdade 5, Lisboa»); o que vem antes não é sítio nem nome
  const iVia = partes.findIndex((p) => p.length > 1 && SO_VIA.has(TIPOS[p[0]] || ''));
  let antes: string[][] = [];
  if (iVia > 0) { antes = partes.slice(0, iVia); partes = partes.slice(iVia); }
  // «4510 São Pedro da Cova»
  if (!cp4) {
    const todas = partes.flat();
    if (todas.length === 1 && /^[1-9]\d{3}$/.test(todas[0])) return { leituras: [], tipo: '', cp7: '', cp4: todas[0], cpMeio: '', intencao: true, soCodigo: true, aEscrever };
    const ult = partes[partes.length - 1];
    if (partes.length > 1 && /^[1-9]\d{3}$/.test(ult[0]) && ult.length > 1) { cp4 = ult[0]; ult.shift(); }
  }
  const primeira = diaEmNumero(partes[0]);
  let tipo = '';
  if (TIPOS[primeira[0]] && (primeira.length > 1 || partes.length > 1)) {
    const tp = TIPOS[primeira[0]];
    // «est», «al», «cc», «br», «pc» e «r» só valem como tipo quando vêm primeiro; é o caso
    tipo = tp; primeira.shift();
    if (!SO_VIA.has(tp)) primeira.unshift(canon(tp));
  }
  const troca = (p: string) => (TROCAS[p] ? canon(TROCAS[p]) : p);
  const uteis = (ps: string[]) => ps.map(troca).filter((p) => p && !VAZIAS.has(p) && !TITULOS.has(p));
  const eNum = (p: string) => /^\d{1,5}[a-z]?$/.test(p) || /^\d{1,5}[a-z]{2}$/.test(p);
  const porta = (p: string) => ({ porta: parseInt(p, 10), letra: p.replace(/^\d+/, '').toUpperCase() });

  const leituras: Lida['leituras'] = [];
  const vistas = new Set<string>();
  const juntar = (nome: string[], sitio: string[], num: string, livre: boolean) => {
    let n = uteis(nome); const s = uteis(sitio);
    if (!n.length) n = nome.map(troca).filter((p) => p && !VAZIAS.has(p));
    if (!n.length) n = nome.slice(0, 1); // «Rua A»
    if (!n.length) return;
    const k = `${n.join(' ')}|${s.join(' ')}|${num}`;
    if (vistas.has(k)) return;
    vistas.add(k);
    leituras.push({ nome: n, sitio: s, ...(num ? porta(num) : { porta: 0, letra: '' }), livre });
  };
  const resto = partes.slice(1);
  // Números de porta possíveis: na primeira parte (menos o que é data ou vem logo no início) ou a abrir a segunda
  if (resto.length && eNum(resto[0][0])) {
    const [num, ...depois] = resto[0];
    juntar(primeira, [...depois.filter((p) => !eNum(p)), ...resto.slice(1).flat()], num, false);
  }
  const numeros = primeira.map((p, i) => (eNum(p) ? i : -1)).filter((i) => i >= 0);
  const eData = (i: number) => { const s = primeira.slice(i + 1).filter((x) => x !== 'de')[0]; return MESES.has(s || '') && !/[a-z]/.test(primeira[i]); };
  for (const i of numeros) {
    if (eData(i)) continue;
    const nome = primeira.slice(0, i), depois = primeira.slice(i + 1).filter((p) => !eNum(p));
    if (nome.some((p) => !VAZIAS.has(p)) || (tipo && nome.length === 1)) juntar(nome, [...depois, ...resto.flat().filter((p) => !eNum(p))], primeira[i], false);
  }
  // Tudo é nome (e talvez sítio no fim): «rua 19», «25 de abril», «rua direita gondomar»
  juntar(primeira, resto.flat().filter((p) => !eNum(p)), '', resto.length === 0);
  if (!leituras.length && antes.length) juntar(antes.flat(), [], '', true);
  if (!leituras.length) return cp7 || cp4 ? { leituras: [], tipo, cp7, cp4, cpMeio: '', intencao: true, soCodigo: true, aEscrever } : null;
  const intencao = Boolean((tipo && SO_VIA.has(tipo)) || cp7 || leituras.some((l) => l.porta > 0));
  return { leituras: leituras.slice(0, 5), tipo, cp7, cp4, cpMeio: '', intencao, soCodigo: false, aEscrever };
}

const aspas = (p: string) => `"${p.replace(/"/g, '')}"`;
/** Uma palavra no índice: inteira ou início de palavra (a última pode estar a meio) */
const ft = (p: string, prefixo: boolean) => (prefixo && !/^\d+$/.test(p) ? `${aspas(p)}*` : aspas(p));

const COLUNAS = 'id, nome, zona, freguesia, concelho, lugar, distrito, lat, lon, n, cp, alt';
const cacheNomes = new Map<number, string[]>();

function nomeEmFichas(r: Rua): string[] {
  let f = cacheNomes.get(r.id);
  if (!f) {
    f = diaEmNumero(fichas(r.nome));
    if (cacheNomes.size > 20_000) cacheNomes.clear();
    cacheNomes.set(r.id, f);
  }
  return f;
}

/** Diferença entre duas palavras (letras trocadas, a mais ou a menos), até `max` */
function distancia(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i), ant2: number[] = [];
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let min = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, ant2[j - 2] + 1);
      cur.push(v); if (v < min) min = v;
    }
    if (min > max) return max + 1;
    ant2 = ant; ant = cur;
  }
  return ant[b.length];
}

function parecidas(b: Base, p: string): string[] {
  if (p.length < 4 || /\d/.test(p)) return [];
  if (!b.vocab) {
    const v = new Map<string, string[]>();
    for (const r of b.db.prepare('SELECT p FROM palavras WHERE n >= 2 ORDER BY n DESC').all() as Array<{ p: string }>) {
      const k = String(r.p.length); const l = v.get(k); if (l) l.push(r.p); else v.set(k, [r.p]);
    }
    b.vocab = v;
  }
  const max = p.length >= 8 ? 2 : 1;
  const saida: Array<{ w: string; d: number }> = [];
  for (let c = p.length - max; c <= p.length + max; c++) {
    for (const w of b.vocab.get(String(c)) || []) {
      const d = distancia(p, w, max);
      if (d > 0 && d <= max) saida.push({ w, d: d + (w[0] === p[0] ? 0 : 0.5) });
    }
  }
  return saida.sort((x, y) => x.d - y.d).slice(0, 5).map((x) => x.w);
}

type Porta = { n: number; letra: string; lat: number; lon: number; cp: string };
function lerPortas(b: Base, r: Rua): Porta[] {
  const linha = b.portas.get(r.id) as { portas: Uint8Array | null } | undefined;
  if (!linha?.portas) return [];
  const buf = Buffer.from(linha.portas.buffer, linha.portas.byteOffset, linha.portas.byteLength);
  const out: Porta[] = [];
  for (let i = 0; i + 16 <= buf.length; i += 16) {
    const cp = buf.readUInt32LE(i + 12);
    out.push({
      n: buf.readUInt16LE(i), letra: buf.toString('latin1', i + 2, i + 4).trim(),
      lat: r.lat + buf.readInt32LE(i + 4) / 1e6, lon: r.lon + buf.readInt32LE(i + 8) / 1e6,
      cp: cp ? `${String(cp).slice(0, 4)}-${String(cp).slice(4)}` : '',
    });
  }
  return out;
}

/** A porta pedida: a própria, a do mesmo número com outra letra, ou a posição entre as vizinhas do mesmo lado da rua */
type Achada = { lat: number; lon: number; cp: string; como: 'certa' | 'letra' | 'lado' | 'perto' | 'longe' };
function acharPortas(ps: Porta[], n: number, letra: string): Achada[] {
  if (!ps.length) return [];
  const iguais = ps.filter((p) => p.n === n);
  if (iguais.length) {
    const certas = iguais.filter((p) => p.letra === letra), sem = iguais.filter((p) => !p.letra);
    const l = certas.length ? certas : sem.length ? sem : iguais.slice(0, 1);
    return l.slice(0, 4).map((c) => ({ ...c, como: c.letra === letra ? 'certa' : 'letra' }));
  }
  const lado = ps.filter((p) => p.n % 2 === n % 2);
  const l = lado.length >= 2 ? lado : ps;
  let a: Porta | null = null, d: Porta | null = null;
  for (const p of l) {
    if (p.n < n && (!a || p.n > a.n)) a = p;
    if (p.n > n && (!d || p.n < d.n)) d = p;
  }
  if (a && d && distM(a.lat, a.lon, d.lat, d.lon) < 800) {
    const f = (n - a.n) / (d.n - a.n);
    return [{ lat: a.lat + (d.lat - a.lat) * f, lon: a.lon + (d.lon - a.lon) * f, cp: f < 0.5 ? a.cp : d.cp, como: distM(a.lat, a.lon, d.lat, d.lon) < 150 ? 'lado' : 'perto' }];
  }
  // As vizinhas não concordam (às vezes uma está mal marcada na lista): entre as 5 mais perto no número, a que fica mais no meio das outras
  if (a && d) {
    const perto = [...l].sort((x, y) => Math.abs(x.n - n) - Math.abs(y.n - n)).slice(0, 5);
    const soma = (x: Porta) => perto.map((y) => distM(x.lat, x.lon, y.lat, y.lon)).sort((i, j) => i - j).slice(0, 4).reduce((i, j) => i + j, 0);
    const m = perto.reduce((x, y) => (soma(y) < soma(x) ? y : x));
    return [{ ...m, como: Math.abs(m.n - n) <= 40 && soma(m) < 450 ? 'lado' : 'perto' }];
  }
  const p = (a || d) as Porta;
  const dif = Math.abs(p.n - n);
  return [{ ...p, como: dif <= 12 ? 'lado' : dif <= Math.max(20, p.n * 0.15) ? 'perto' : 'longe' }];
}

const proximidade = (m: number | undefined): number => (m === undefined ? 0 : 0.55 * Math.exp(-m / 2500) + 0.35 * Math.exp(-m / 40_000) + 0.1 * Math.exp(-m / 150_000));

type Cand = { r: Rua; pontos: number; texto: number; porta: number; letra: string; dist?: number };

/** Quanto a rua corresponde às palavras do nome (0 a 1) */
function valorNome(nome: string[], r: Rua, ultimaAMeio: boolean): number {
  const avaliar = (todas: string[]): number => {
    // só a primeira palavra é o tipo («Rua da Calçada», «Rua do Largo»)
    let ps = todas.filter((p, i) => !VAZIAS.has(p) && !(i === 0 && todas.length > 1 && SO_VIA.has(p)));
    if (!ps.length) ps = todas.slice(todas.length > 1 ? 1 : 0); // «Rua A»
    const contam = ps.filter((p) => !TITULOS.has(p)).length || 1;
    let soma = 0, usadas = 0, pos = -1, ordem = true;
    for (let i = 0; i < nome.length; i++) {
      const w = nome[i];
      let k = ps.indexOf(w), v = 1;
      if (k < 0) { k = ps.findIndex((p) => p.startsWith(w)); v = i === nome.length - 1 && ultimaAMeio ? 0.93 : 0.7; }
      if (k < 0) { soma += 0.25; continue; }
      if (k < pos) ordem = false;
      pos = k; soma += v; usadas++;
    }
    const cobre = soma / nome.length;
    const sobra = Math.max(0, contam - usadas);
    return cobre * (1 - Math.min(0.48, 0.18 * sobra)) * (ordem ? 1 : 0.93);
  };
  let v = avaliar(nomeEmFichas(r));
  if (r.alt) for (const a of r.alt.split('|')) v = Math.max(v, 0.9 * avaliar(fichas(a)));
  return v;
}

function valorSitio(sitio: string[], r: Rua): number {
  if (!sitio.length) return 0;
  const campos: Array<[string, number]> = [[r.zona, 1], [r.freguesia, 0.95], [r.concelho, 0.95], [r.lugar, 0.85], [r.distrito, 0.6]];
  // «Porto» é o Porto antes de Porto de Mós: conta quanto do nome da terra se escreveu
  const fs2 = campos.map(([t, v]) => {
    const f = fichas(t).filter((p) => !VAZIAS.has(p));
    const cobre = f.length ? f.filter((p) => sitio.some((w) => p === w || (w.length >= 3 && p.startsWith(w)))).length / f.length : 0;
    return [f, v * (0.3 + 0.7 * cobre)] as const;
  });
  let soma = 0;
  for (const w of sitio) {
    let m = 0;
    for (const [f, v] of fs2) for (const p of f) if (p === w) m = Math.max(m, v); else if (p.startsWith(w)) m = Math.max(m, v * 0.9);
    soma += m;
  }
  return soma / sitio.length;
}

export function procurarMoradas(consulta: string, lat?: number, lon?: number, max = 8): { itens: MoradaEncontrada[]; intencao: boolean; lida: Lida | null } {
  const b = abrir();
  if (!b) return { itens: [], intencao: false, lida: null };
  const lida = lerMorada(consulta);
  if (!lida) return { itens: [], intencao: false, lida };
  const comLocal = Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0);
  const uLat = lat as number, uLon = lon as number;
  const itens: MoradaEncontrada[] = [];

  // 1. Código postal: o de 7 dígitos aparece sempre; se não existir na lista, a zona dos 4 primeiros
  type Cp = { cp: string; lat: number; lon: number; sitio: string; ruas: string };
  const cpCerto = lida.cp7 ? (b.cp.get(lida.cp7) as Cp | undefined) : undefined;
  // Código que não vem nas listas (novo, ou só de uma empresa): o vizinho mais perto, que costuma ser a rua ao lado
  const cpRow = cpCerto || (lida.cp7 ? (b.cpPerto.get(`${lida.cp4}-000`, `${lida.cp4}-999`, Number(lida.cp7.slice(5))) as Cp | undefined) : undefined);
  const itemCp = (pontos: number): MoradaEncontrada => ({
    id: `cp-${lida.cp7}`, titulo: lida.cp7, sitio: [cpCerto && cpRow!.ruas.split('|')[0], cpRow!.sitio].filter(Boolean).join(', '),
    tipo: 'codigo', lat: cpRow!.lat, lon: cpRow!.lon, pontos, texto: 1, rua: '', ...(cpCerto ? {} : { aproximada: true }),
  });
  if (lida.cp7 && (lida.soCodigo || !lida.leituras.length)) {
    if (cpRow) itens.push(itemCp(6));
  }
  if (lida.soCodigo && !itens.length && lida.cp4) {
    for (const z of b.cpZona.all(`${lida.cp4}-000`, `${lida.cp4}-999`) as any[]) {
      itens.push({ id: `cp-${lida.cp4}-${z.sitio}`, titulo: lida.cp4, sitio: z.sitio, tipo: 'codigo', lat: z.lat, lon: z.lon, pontos: 5 + z.n / 1e4, texto: 1, rua: '', aproximada: Boolean(lida.cp7) });
    }
  }
  // A escrever o código: os que começam assim, os mais perto primeiro
  if (lida.cpMeio) {
    if (/-\d/.test(lida.cpMeio)) itens.length = 0;
    const l = (b.cpComeco.all(lida.cpMeio, `${lida.cpMeio}~`) as Cp[]).filter((c) => c.ruas);
    if (comLocal) l.sort((x, y) => distM(uLat, uLon, x.lat, x.lon) - distM(uLat, uLon, y.lat, y.lon));
    for (const c of l.slice(0, max - Math.min(itens.length, 3))) itens.push({ id: `cp-${c.cp}`, titulo: c.cp, sitio: [c.ruas.split('|')[0], c.sitio].filter(Boolean).join(', '), tipo: 'codigo', lat: c.lat, lon: c.lon, pontos: 4 - itens.length * 0.01, texto: 1, rua: '' });
  }
  if (lida.soCodigo) {
    if (comLocal) for (const i of itens) i.distancia = distM(uLat, uLon, i.lat, i.lon);
    return { itens: itens.slice(0, max), intencao: true, lida };
  }

  // 2. Ruas
  const cands = new Map<number, Cand>();
  const zonas: string[] = [];
  if (comLocal) {
    const cy = Math.floor(uLat * 10), cx = Math.floor(-uLon * 10);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) zonas.push(aspas(`zq${cy + dy}y${cx + dx}`));
  }
  // (o ponto só serve de alvo se vier das moradas oficiais: os do GeoNames são aproximados)
  const alvo = cpCerto?.ruas ? { lat: cpCerto.lat, lon: cpCerto.lon } : null;

  // Texto muito estranho não pode prender o servidor: passado o tempo, deixam-se as tentativas extra (erros de escrita, palavras a
  // mais). As leituras principais fazem-se sempre: se o disco estiver lento, é melhor esperar do que responder com outra rua.
  const fim = performance.now() + 70;
  let extras = false;
  const correr = (match: string, limite: number): Rua[] => {
    if (extras && performance.now() > fim && (cands.size > 0 || performance.now() > fim + 60)) return [];
    try {
      const ids = b.ids.all(match, limite) as Array<{ id: number }>;
      if (!ids.length) return [];
      return b.db.prepare(`SELECT ${COLUNAS} FROM ruas WHERE id IN (${ids.map((x) => x.id).join(',')})`).all() as unknown as Rua[];
    } catch { return []; }
  };
  let vila: { lat: number; lon: number } | null = null;
  const avaliar = (rs: Rua[], nome: string[], sitio: string[], porta: number, letra: string, desconto: number, centro?: { lat: number; lon: number } | null) => {
    for (const r of rs) {
      const texto = valorNome(nome, r, lida.aEscrever && !sitio.length && !porta) * (1 - desconto);
      const nf = nomeEmFichas(r);
      let p = 1.1 * texto;
      if (texto >= 0.985) p += 0.15; // o nome é mesmo esse
      if (lida.tipo) { const t0 = nf[0]; p += t0 === canon(lida.tipo) ? 0.2 : !SO_VIA.has(lida.tipo) ? -0.05 : -0.3; }
      const vs = valorSitio(sitio, r);
      if (sitio.length) p += 0.55 * vs;
      const dist = comLocal ? distM(uLat, uLon, r.lat, r.lon) : undefined;
      p += proximidade(dist) * (sitio.length || lida.cp4 ? 0.45 : 1);
      p += 0.035 * Math.log10(1 + r.n);
      if (vila) p += 0.14 * Math.exp(-distM(vila.lat, vila.lon, r.lat, r.lon) / 2500);
      if (centro) p += 0.5 * Math.exp(-distM(centro.lat, centro.lon, r.lat, r.lon) / 1500) + 0.2 * Math.exp(-distM(centro.lat, centro.lon, r.lat, r.lon) / 6000);
      if (lida.cp4 && r.cp) p += r.cp === lida.cp7 ? 0.6 : r.cp.startsWith(lida.cp4) ? 0.35 : 0;
      if (alvo) p += 0.8 * Math.exp(-distM(alvo.lat, alvo.lon, r.lat, r.lon) / 800);
      const velho = cands.get(r.id);
      if (!velho || p > velho.pontos || (porta > 0 && !velho.porta && p > velho.pontos - 0.35)) cands.set(r.id, { r, pontos: p, texto, porta, letra, dist });
    }
  };
  const montar = (nome: string[], sitio: string[], aMeio: boolean, extra = ''): string => {
    const n = nome.map((p, i) => ft(p, p.length >= 3 || (aMeio && !sitio.length && i === nome.length - 1))).join(' ');
    const s = sitio.map((p) => ft(p, p.length >= 3 || aMeio)).join(' ');
    return [`nome : (${n})`, s && `sitio : (${s})`, extra].filter(Boolean).join(' AND ');
  };
  const perto = zonas.length ? `sitio : (${zonas.join(' OR ')})` : '';
  const procurar = (nome: string[], sitio: string[], porta: number, letra: string, desconto: number) => {
    const aMeio = lida.aEscrever && !porta;
    avaliar(correr(montar(nome, sitio, aMeio), sitio.length ? 400 : 250), nome, sitio, porta, letra, desconto);
    if (perto) avaliar(correr(montar(nome, sitio, aMeio, perto), 400), nome, sitio, porta, letra, desconto);
    if (lida.cp4) avaliar(correr(montar(nome, sitio, aMeio, `sitio : ${aspas(`cp${lida.cp4}`)}`), 100), nome, sitio, porta, letra, desconto);
  };
  const melhor = () => { let m = 0; for (const c of cands.values()) if (c.texto > m) m = c.texto; return m; };

  // Quem escreve «Sintra» quer primeiro a vila, e só depois as outras terras do concelho
  const terraDe = (sitio: string[]): Array<{ lat: number; lon: number; chave: string; nome: string; concelho: string }> => {
    for (let k = 0; k < sitio.length; k++) {
      for (const troço of [sitio.slice(0, sitio.length - k), sitio.slice(k)]) {
        // as terras guardam o nome inteiro, com «de» e «da»
        const linhas = b.db.prepare('SELECT lat, lon, nome, concelho, chave, peso FROM lugares WHERE chave >= ? AND chave < ? ORDER BY peso DESC LIMIT 60').all(troço[0], `${troço[0]}~`) as any[];
        const iguais = linhas.filter((x) => { const f = String(x.chave).split(' ').filter((p) => !VAZIAS.has(p)); return f.length === troço.length && f.every((p, i) => p === troço[i]); });
        if (iguais.length) {
          // há várias terras com o mesmo nome: a que está perto da pessoa vem primeiro
          // (ou a do código postal escrito: «9700 Feteira» é a da Terceira e não a do Faial)
          const z = !alvo && lida.cp4 ? (b.cpZona.all(`${lida.cp4}-000`, `${lida.cp4}-999`) as any[])[0] : null;
          const ref = alvo || z || (comLocal ? { lat: uLat, lon: uLon } : null);
          if (ref) iguais.sort((x, y) => distM(ref.lat, ref.lon, x.lat, x.lon) - 30 * Math.min(x.peso, 3000) - distM(ref.lat, ref.lon, y.lat, y.lon) + 30 * Math.min(y.peso, 3000));
          return iguais.slice(0, 4);
        }
      }
    }
    return [];
  };

  for (const l of lida.leituras) {
    vila = l.sitio.length ? terraDe(l.sitio)[0] || null : null;
    procurar(l.nome, l.sitio, l.porta, l.letra, 0);
    // Sem vírgula nem número a separar, as últimas palavras podem ser a terra: «rua direita gondomar»
    if (l.livre) {
      for (let k = l.nome.length - 1; k >= 1; k--) {
        const s = l.nome.slice(k);
        if (s.every((p) => /^\d/.test(p))) continue;
        procurar(l.nome.slice(0, k), [...s, ...l.sitio], l.porta, l.letra, 0);
      }
    } else if (!l.sitio.length && l.nome.length >= 2) {
      // «rua direita gondomar 5»
      for (let k = l.nome.length - 1; k >= 1; k--) procurar(l.nome.slice(0, k), l.nome.slice(k), l.porta, l.letra, 0.02);
    }
  }

  vila = null;
  // 3. A terra escrita não é a que está na rua: procura-se a terra no mapa e as ruas com esse nome à volta dela
  const bemServido = () => {
    for (const c of cands.values()) if (c.texto >= 0.8) return true;
    return false;
  };
  if (!bemServido()) {
    for (const l of lida.leituras) {
      if (!l.sitio.length) continue;
      const terras = terraDe(l.sitio);
      for (const c of terras) {
        const cy = Math.floor(c.lat * 10), cx = Math.floor(-c.lon * 10), z: string[] = [];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) z.push(aspas(`zq${cy + dy}y${cx + dx}`));
        avaliar(correr(montar(l.nome, [], false, `sitio : (${z.join(' OR ')})`), 400), l.nome, l.sitio, l.porta, l.letra, 0, c);
      }
      procurar(l.nome, [], l.porta, l.letra, 0);
    }
  }
  extras = true;
  // 4. Erros de escrita: cada palavra que não existe (ou não deu nada) troca-se pelas parecidas
  if (melhor() < 0.62) {
    for (const l of lida.leituras.slice(0, 3)) {
      const todas = [...l.nome, ...l.sitio];
      if (todas.length > 9 || performance.now() > fim) break;
      const alternativas = todas.map((p) => {
        const existe = Boolean(b.temPalavra.get(p, `${p}~`));
        const par = parecidas(b, p);
        return existe ? [p, ...par.slice(0, 2)] : par.length ? par : [p];
      });
      // uma combinação de cada vez, a contar com poucas trocas
      const combos: string[][] = [todas.map((_, i) => alternativas[i][0])];
      for (let i = 0; i < todas.length; i++) for (const a of alternativas[i].slice(1)) { const c = combos[0].slice(); c[i] = a; combos.push(c); }
      for (const c of combos.slice(0, 14)) {
        const nome = c.slice(0, l.nome.length), sitio = c.slice(l.nome.length);
        procurar(nome, sitio, l.porta, l.letra, 0.12);
        if (l.livre) for (let k = nome.length - 1; k >= 1; k--) procurar(nome.slice(0, k), nome.slice(k), l.porta, l.letra, 0.12);
        if (melhor() >= 0.8) break;
      }
    }
  }
  // 5. Uma palavra a mais no nome («Rua Professor Doutor Carlos Torre da Assunção Silva»)
  if (melhor() < 0.55) {
    for (const l of lida.leituras.slice(0, 2)) {
      if (l.nome.length < 2) continue;
      for (let i = 0; i < l.nome.length; i++) procurar(l.nome.filter((_, j) => j !== i), l.sitio, l.porta, l.letra, 0.25);
      if (melhor() < 0.4 && l.sitio.length) for (let i = 0; i < l.nome.length; i++) procurar(l.nome.filter((_, j) => j !== i), [], l.porta, l.letra, 0.35);
    }
  }

  // 6. As melhores: vê-se se têm mesmo aquele número de porta
  const ordenados = [...cands.values()].sort((x, y) => y.pontos - x.pontos).slice(0, lida.leituras.some((l) => l.porta) ? 40 : 24);
  const feitos: Array<MoradaEncontrada & { r: Rua; cp: string }> = [];
  for (const c of ordenados) {
    const { r } = c;
    const achadas: Array<Achada | null> = c.porta ? acharPortas(lerPortas(b, r), c.porta, c.letra) : [null];
    if (!achadas.length) achadas.push(null);
    achadas.forEach((p, i) => {
      let { pontos } = c;
      let pos = p ? { lat: p.lat, lon: p.lon } : { lat: r.lat, lon: r.lon };
      let cp = p?.cp || '';
      let aproximada = false, certa = false;
      if (c.porta) {
        if (p) {
          certa = p.como === 'certa' || p.como === 'letra';
          pontos += p.como === 'certa' ? 0.42 : p.como === 'letra' ? 0.36 : p.como === 'lado' ? 0.3 : p.como === 'perto' ? 0.22 : 0;
          if (lida.cp7 && p.cp === lida.cp7) pontos += 0.4;
        }
        aproximada = !p || p.como === 'perto' || p.como === 'longe';
      }
      // Sem a porta na lista (ou sem número), o código postal que se escreveu diz em que troço da rua é
      if (lida.cp7 && (!c.porta || aproximada)) {
        const troco = lerPortas(b, r).filter((x) => x.cp === lida.cp7);
        const meio = troco[troco.length >> 1];
        if (meio && (!c.porta || !p || p.cp !== lida.cp7)) { pos = { lat: meio.lat, lon: meio.lon }; cp = lida.cp7; }
        else if (!troco.length && alvo && distM(alvo.lat, alvo.lon, pos.lat, pos.lon) < 1200) { pos = { ...alvo }; cp = lida.cp7; }
      }
      const distancia = comLocal ? distM(uLat, uLon, pos.lat, pos.lon) : undefined;
      // ruas compridas: conta a distância à porta e não ao meio da rua
      if (distancia !== undefined && c.dist !== undefined) pontos += (proximidade(distancia) - proximidade(c.dist)) * 0.5;
      feitos.push({
        id: `rua-${r.id}${c.porta ? `-${c.porta}${c.letra}` : ''}${i ? `-${i}` : ''}`,
        titulo: c.porta ? `${r.nome} ${c.porta}${c.letra}` : r.nome,
        sitio: '', tipo: c.porta ? 'morada' : 'rua', lat: pos.lat, lon: pos.lon, pontos: pontos - i * 0.01, texto: c.texto,
        ...(aproximada ? { aproximada: true } : {}), ...(certa ? { portaCerta: true } : {}), ...(lida.tipo && nomeEmFichas(r)[0] === canon(lida.tipo) ? { mesmoTipo: true } : {}), rua: r.nome, r, cp, distancia,
      });
    });
  }
  feitos.sort((x, y) => y.pontos - x.pontos);
  const topo = feitos[0]?.pontos ?? 0;
  const finais: typeof feitos = [];
  for (const f of feitos) {
    if (f.pontos < topo - 1.1 || f.texto < 0.3) continue;
    const nf = nomeEmFichas(f.r).filter((p) => !VAZIAS.has(p) && !TITULOS.has(p)).join(' ');
    // o mesmo nome a menos de 250 m é a mesma rua
    if (finais.some((g) => distM(g.lat, g.lon, f.lat, f.lon) < 250 && nomeEmFichas(g.r).filter((p) => !VAZIAS.has(p) && !TITULOS.has(p)).join(' ') === nf)) continue;
    // «Rua X Prédio Santa Fé»: é a mesma Rua X com um nome a mais na lista oficial
    if (f.r.n <= 3 && finais.some((g) => distM(g.lat, g.lon, f.lat, f.lon) < 1500 && normalizarParaPesquisa(f.rua).startsWith(`${normalizarParaPesquisa(g.rua)} `))) continue;
    finais.push(f);
    if (finais.length >= max) break;
  }
  // 7. Onde fica cada uma. Quando duas ficavam iguais no ecrã, junta-se a freguesia, o lugar e o código postal até se distinguirem
  const partesDe = (f: (typeof finais)[number], nivel: number): string => {
    const { r } = f;
    const terra = [r.zona];
    const juntar = (x: string) => { if (x && !terra.some((y) => igual(x, y)) && !igual(x, r.concelho)) terra.unshift(x); };
    if (nivel === 1 || nivel === 3) juntar(r.lugar);
    if ((nivel === 2 || nivel === 3) && !r.freguesia.includes(',')) juntar(r.freguesia);
    if (!terra.some((x) => igual(x, r.concelho))) terra.push(r.concelho);
    const cp = f.cp || (nivel >= 3 || f.tipo === 'morada' ? r.cp : '');
    return [terra.join(', '), cp].filter(Boolean).join(' · ');
  };
  const niveis = finais.map(() => 0);
  for (let volta = 0; volta < 3; volta++) {
    const chaves = finais.map((f, i) => `${normalizarParaPesquisa(f.titulo)}|${partesDe(f, niveis[i]).split(' · ')[0]}`);
    finais.forEach((f, i) => { if (chaves.some((c, j) => j !== i && c === chaves[i] && finais[j].r.id !== f.r.id)) niveis[i]++; });
  }
  const vistos = new Set<string>();
  finais.forEach((f, i) => {
    f.sitio = partesDe(f, niveis[i]);
    const k = `${f.titulo}|${f.sitio}`;
    if (vistos.has(k)) return; // iguais em tudo o que se pode mostrar: fica a melhor
    vistos.add(k);
    const { r: _r, cp: _cp, ...limpo } = f;
    itens.push(limpo);
  });

  // 8. O código postal não engana: se a rua que se achou fica longe dele, o ponto do código vem primeiro
  if (cpRow && (!itens.length || itens[0].texto < 0.5 || distM(cpRow.lat, cpRow.lon, itens[0].lat, itens[0].lon) > 3000)) itens.unshift(itemCp(topo + 0.5));
  // 9. Não há essa rua nessa terra: a terra que se escreveu vem primeiro, e depois as ruas com esse nome noutros sítios
  const comSitio = lida.leituras.find((l) => l.sitio.length);
  const naTerra = finais[0] && comSitio ? valorSitio(comSitio.sitio, finais[0].r) > 0.3 || itens[0].pontos > 6 : true;
  if (!itens.length || (!naTerra && !lida.cp7)) {
    for (const l of comSitio ? [comSitio] : lida.leituras) {
      const terras = terraDe(l.sitio.length ? l.sitio : l.nome).slice(0, itens.length ? 1 : 4);
      const novos: MoradaEncontrada[] = [];
      for (const t of terras) {
        if (!novos.some((i) => i.titulo === t.nome && i.sitio === (igual(t.concelho, t.nome) ? '' : t.concelho))) novos.push({ id: `terra-${t.nome}-${t.concelho}`, titulo: t.nome, sitio: igual(t.concelho, t.nome) ? '' : t.concelho, tipo: 'localidade', lat: t.lat, lon: t.lon, pontos: Math.max(0.5, topo + 0.1), texto: 0.5, rua: '' });
      }
      if (novos.length) { itens.unshift(...novos); break; }
    }
  }
  return { itens: itens.slice(0, max), intencao: lida.intencao, lida };
}

/** Nome de rua para comparar com outro («R. Dr. X» = «Rua Doutor X») */
export const chaveRua = (nome: string): string => diaEmNumero(fichas(expandirAbreviaturasPT(nome))).filter((p) => !VAZIAS.has(p) && !TITULOS.has(p)).join(' ');

const igual = (a: string, b: string): boolean => normalizarParaPesquisa(a) === normalizarParaPesquisa(b);

/** Para os testes: fechar e voltar a ler o ficheiro */
export const _teste = { acharPortas, fechar: () => { base?.db.close(); base = null; vistoEm = 0; cacheNomes.clear(); } };
