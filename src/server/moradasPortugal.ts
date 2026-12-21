// Moradas e códigos postais de Portugal: abreviaturas, número de porta, CP7, GeoAPI.pt, Photon e Nominatim.
// O índice local já tem as ruas; este módulo trata do que as pessoas escrevem à volta (n.º, 2.º Esq, Av., 4000-442)
// e só vai à rede quando o número de porta ou o código postal pedem um ponto mais preciso.
import { calculateDistanceMeters } from '../data/portugalTransitStopsGeo';
import type { DestinationSuggestion } from '../types/perto';

export interface MoradaAnalisada {
  original: string;
  expandida: string;
  rua: string;
  ruaSemTipo: string;
  numero: string;
  codigoPostal: string;
  localidade: string;
  soCodigoPostal: boolean;
  pareceMorada: boolean;
  comNumero: boolean;
}

const UA = 'PAROU.PT/1.0 (https://parou.pt)';
const BBOX_PT = '-31.6,32.3,-6.1,42.2';

const TIPOS_VIA = [
  'rua', 'avenida', 'travessa', 'praceta', 'largo', 'praca', 'praça', 'estrada', 'alameda',
  'calcada', 'calçada', 'urbanizacao', 'urbanização', 'beco', 'rotunda', 'caminho', 'azinhaga',
  'cais', 'escadas', 'escadinhas', 'vila', 'bairro', 'quinta', 'patio', 'pátio', 'canada', 'canada',
];

const DATAS_RUAS = [
  '25 de Abril', '5 de Outubro', '1º de Maio', '1.º de Maio', '1 de Maio', '1º de Dezembro', '1.º de Dezembro',
  '1 de Dezembro', '31 de Janeiro', '10 de Junho', '15 de Agosto', '24 de Agosto', '28 de Maio',
  '4 de Outubro', '2 de Maio',
];

type FetchLike = typeof fetch;
let fetchFn: FetchLike = (...args) => globalThis.fetch(...args);

class Lru<V> {
  private mapa = new Map<string, V>();
  constructor(private max: number) {}
  get(chave: string): V | undefined {
    const v = this.mapa.get(chave);
    if (v === undefined) return undefined;
    this.mapa.delete(chave);
    this.mapa.set(chave, v);
    return v;
  }
  set(chave: string, valor: V): void {
    if (this.mapa.has(chave)) this.mapa.delete(chave);
    this.mapa.set(chave, valor);
    while (this.mapa.size > this.max) {
      const primeira = this.mapa.keys().next().value;
      if (primeira === undefined) break;
      this.mapa.delete(primeira);
    }
  }
  get size(): number { return this.mapa.size; }
  clear(): void { this.mapa.clear(); }
}

interface EntradaCache<T> { quando: number; ttl: number; dados: T }

const cacheCp = new Lru<EntradaCache<DestinationSuggestion | null>>(5000);
const cacheMoradas = new Lru<EntradaCache<DestinationSuggestion[]>>(4000);
const cacheNominatim = new Lru<EntradaCache<DestinationSuggestion[]>>(4000);

let photonBloqueadoAte = 0;
let nominatimUltimo = 0;
let nominatimFila = 0;
let nominatimEspacoMs = 1050;

function dormir(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function semAcentos(texto: string): string {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function palavrasNorm(texto: string): string {
  return semAcentos(texto).replace(/[^a-z0-9]+/g, ' ').trim();
}

function limite(padrao: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${padrao})(?![\\p{L}\\p{N}])`, 'giu');
}

/** Expande tipos de via e títulos portugueses (R. → Rua, Av. → Avenida, Dr. → Doutor…). */
export function expandirAbreviaturasPT(texto: string): string {
  let t = String(texto || '');
  const pares: Array<[RegExp, string]> = [
    [limite('N\\.\\s*Sra\\.?|N\\.ª\\s*Sr\\.ª|Nª\\s*Srª|N\\.\\s*Sr\\.ª'), 'Nossa Senhora'],
    [limite('Calç\\.|Calc\\.'), 'Calçada'],
    [limite('Eng\\.|Engº|Eng°'), 'Engenheiro'],
    [limite('Cmdt\\.'), 'Comandante'],
    [limite('Prof\\.'), 'Professor'],
    [limite('Dra\\.'), 'Doutora'],
    [limite('Arq\\.'), 'Arquiteto'],
    [limite('Gen\\.'), 'General'],
    [limite('Urb\\.'), 'Urbanização'],
    [limite('Estr\\.|Est\\.'), 'Estrada'],
    [limite('Pct\\.|Pct'), 'Praceta'],
    [limite('Pç\\.|Pr\\.'), 'Praça'],
    [limite('Bco\\.'), 'Beco'],
    [limite('Rot\\.'), 'Rotunda'],
    [limite('Cº|C°|Cam\\.'), 'Caminho'],
    [limite('Av\\.|Av'), 'Avenida'],
    [limite('Tv\\.|Tv'), 'Travessa'],
    [limite('Lg\\.|Lg'), 'Largo'],
    [limite('Al\\.'), 'Alameda'],
    [limite('Dr\\.|Dr'), 'Doutor'],
    [limite('Sta\\.'), 'Santa'],
    [limite('Sto\\.'), 'Santo'],
    [limite('R\\.'), 'Rua'],
  ];
  for (const [rx, sub] of pares) t = t.replace(rx, sub);
  t = t.replace(/(?<![\p{L}\p{N}])S\.\s+(?=[\p{L}])/giu, 'São ');
  return t.replace(/\s+/g, ' ').trim();
}

function extrairCodigoPostal(texto: string): { codigo: string; resto: string } {
  const t = String(texto || '');
  const comHifen = t.match(/\b(\d{4})\s*[-‐–]\s*(\d{3})\b/);
  if (comHifen && Number(comHifen[1]) >= 1000) {
    return { codigo: `${comHifen[1]}-${comHifen[2]}`, resto: t.replace(comHifen[0], ' ') };
  }
  const comEspaco = t.match(/\b(\d{4})\s+(\d{3})\b/);
  if (comEspaco && Number(comEspaco[1]) >= 1000 && Number(comEspaco[1]) <= 9999) {
    return { codigo: `${comEspaco[1]}-${comEspaco[2]}`, resto: t.replace(comEspaco[0], ' ') };
  }
  const sete = t.match(/(?:^|[^\d])(\d{7})(?:[^\d]|$)/);
  if (sete) {
    const prefixo = Number(sete[1].slice(0, 4));
    if (prefixo >= 1000 && prefixo <= 9999) {
      return { codigo: `${sete[1].slice(0, 4)}-${sete[1].slice(4)}`, resto: t.replace(sete[1], ' ') };
    }
  }
  return { codigo: '', resto: t };
}

function limparRuido(texto: string): string {
  let t = ` ${texto} `;
  t = t.replace(/\b(?:n\.?\s*º|nº|n\.o|#)\s*/gi, ' ');
  t = t.replace(/\b(?:r\/c|rc|cave|cv|sobreloja|s\/l)\b/gi, ' ');
  t = t.replace(/\b\d+\s*[.ºo°]*\s*(?:esq|dto|dir|frente|ft|tras|trás)\b/gi, ' ');
  t = t.replace(/\b(?:fra[cç][aã]o|fracao|bloco|lote|andar)\s*[a-z0-9]+\b/gi, ' ');
  t = t.replace(/\b\d+\s*[.ºo°]\s*(?:andar|piso)\b/gi, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function protegerDatas(texto: string): { texto: string; marcas: string[] } {
  const marcas: string[] = [];
  let t = texto;
  const ordenadas = [...DATAS_RUAS].sort((a, b) => b.length - a.length);
  for (const data of ordenadas) {
    const rx = new RegExp(data.replace(/[º°.]/g, '[.ºo°]?').replace(/\s+/g, '\\s+'), 'gi');
    t = t.replace(rx, (m) => {
      const i = marcas.length;
      marcas.push(m);
      return ` __DATA${i}__ `;
    });
  }
  return { texto: t.replace(/\s+/g, ' ').trim(), marcas };
}

function reporDatas(texto: string, marcas: string[]): string {
  return texto.replace(/__DATA(\d+)__/g, (_, i) => marcas[Number(i)] || '');
}

function tipoViaNoInicio(rua: string): boolean {
  const p = palavrasNorm(rua).split(' ')[0] || '';
  return TIPOS_VIA.includes(p);
}

function ruaSemTipoDe(rua: string): string {
  const partes = rua.trim().split(/\s+/);
  if (partes.length >= 2 && TIPOS_VIA.includes(palavrasNorm(partes[0]))) return partes.slice(1).join(' ');
  return rua.trim();
}

function pareceTipoMorada(texto: string): boolean {
  return /\b(rua|r\.|avenida|av\.?|travessa|tv\.?|praceta|pct\.?|largo|lg\.?|pra[cç]a|p[cç]\.|pr\.|estrada|estr\.|est\.|alameda|al\.|cal[cç]ada|calc\.|urbaniza[cç][aã]o|urb\.|beco|bco\.|rotunda|rot\.|caminho|cam\.|c[º°])\b/i.test(texto);
}

/**
 * Parte uma morada portuguesa: código postal, localidade, rua, número de porta.
 * Os números de ruas como «25 de Abril» nunca saem como número de porta.
 */
export function analisarMoradaPT(raw: string): MoradaAnalisada {
  const original = String(raw || '').trim().replace(/\s+/g, ' ');
  const { codigo, resto: semCp } = extrairCodigoPostal(original);
  let trabalho = expandirAbreviaturasPT(semCp);
  trabalho = limparRuido(trabalho);

  let localidade = '';
  if (trabalho.includes(',')) {
    const partes = trabalho.split(',').map((p) => p.trim()).filter(Boolean);
    const ultima = partes[partes.length - 1] || '';
    if (ultima && !/\d/.test(ultima) && partes.length >= 2) {
      localidade = ultima;
      trabalho = partes.slice(0, -1).join(', ');
    }
  }

  const protegido = protegerDatas(trabalho);
  let numero = '';
  const intervalo = protegido.texto.match(/\b(\d{1,4}\s*[-‐–]\s*\d{1,4})\b/);
  const simples = [...protegido.texto.matchAll(/\b(\d{1,4}[a-zA-Z]?)\b/g)];
  if (intervalo) numero = intervalo[1].replace(/\s+/g, '');
  else if (simples.length) numero = simples[simples.length - 1][1];

  let ruaBruta = protegido.texto;
  if (numero) {
    const idx = ruaBruta.toLowerCase().lastIndexOf(numero.toLowerCase());
    if (idx >= 0) {
      const depois = ruaBruta.slice(idx + numero.length).replace(/^[\s,]+/, '').trim();
      ruaBruta = ruaBruta.slice(0, idx).trim();
      if (!localidade && depois && !/\d/.test(depois)) localidade = depois;
    }
  }
  ruaBruta = reporDatas(ruaBruta, protegido.marcas).replace(/[,\s]+$/g, '').replace(/\s+/g, ' ').trim();
  const rua = expandirAbreviaturasPT(ruaBruta);
  const ruaSemTipo = ruaSemTipoDe(rua);
  const soCodigoPostal = Boolean(codigo) && !rua;
  const pareceMorada = pareceTipoMorada(original) || pareceTipoMorada(rua) || Boolean(codigo) || (Boolean(numero) && rua.length >= 3);
  const comNumero = Boolean(numero) && pareceMorada;
  const expandida = [rua, numero, localidade].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
    || expandirAbreviaturasPT(semCp).replace(/\s+/g, ' ').trim();

  return {
    original,
    expandida,
    rua,
    ruaSemTipo,
    numero,
    codigoPostal: codigo,
    localidade,
    soCodigoPostal,
    pareceMorada,
    comNumero,
  };
}

function distDe(userLat: number | undefined, userLon: number | undefined, lat: number, lon: number): number | undefined {
  if (!Number.isFinite(userLat) || !Number.isFinite(userLon) || (userLat === 0 && userLon === 0)) return undefined;
  return calculateDistanceMeters(userLat as number, userLon as number, lat, lon);
}

function sitioCombina(localidade: string, ...campos: Array<string | undefined>): boolean {
  if (!localidade) return true;
  const alvo = palavrasNorm(localidade);
  if (!alvo) return true;
  const junto = palavrasNorm(campos.filter(Boolean).join(' '));
  if (!junto) return false;
  return alvo.split(' ').filter((p) => p.length >= 3).every((p) => junto.includes(p));
}

function ttlValido<T>(entrada: EntradaCache<T> | undefined): T | undefined {
  if (!entrada) return undefined;
  if (Date.now() - entrada.quando > entrada.ttl) return undefined;
  return entrada.dados;
}

/**
 * Código postal de 7 dígitos pela GeoAPI.pt. Cache 24 h no 200, 10 min no 404; erros de rede não ficam em cache.
 */
export async function procurarCodigoPostalPT(
  cp7: string,
  userLat?: number,
  userLon?: number,
  limiteMs = 2000,
): Promise<DestinationSuggestion | null> {
  const m = String(cp7 || '').match(/(\d{4})\s*[-‐–]?\s*(\d{3})/);
  if (!m) return null;
  const codigo = `${m[1]}-${m[2]}`;
  const guardado = ttlValido(cacheCp.get(codigo));
  if (guardado !== undefined) {
    if (!guardado) return null;
    const dist = distDe(userLat, userLon, guardado.latitude, guardado.longitude);
    return { ...guardado, distanceFromUserMeters: dist };
  }
  try {
    const res = await fetchFn(`https://json.geoapi.pt/cp/${codigo}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(limiteMs),
    });
    if (res.status === 404) {
      cacheCp.set(codigo, { quando: Date.now(), ttl: 10 * 60_000, dados: null });
      return null;
    }
    if (!res.ok) return null;
    const json: any = await res.json();
    const centro = json?.centro;
    const lat = Array.isArray(centro) ? Number(centro[0]) : Number(centro?.lat);
    const lon = Array.isArray(centro) ? Number(centro[1]) : Number(centro?.lon ?? centro?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const arteria = String(json?.partes?.[0]?.Artéria || json?.partes?.[0]?.Arteria || json?.ruas?.[0] || '').trim();
    const localidade = String(json?.Localidade || '').trim();
    const concelho = String(json?.Concelho || json?.municipio || '').trim();
    const distrito = String(json?.Distrito || '').trim();
    const titulo = arteria || codigo;
    const sitio = [localidade, concelho !== localidade ? concelho : '', distrito !== concelho ? distrito : '', codigo]
      .filter(Boolean)
      .filter((v, i, a) => a.indexOf(v) === i);
    const dist = distDe(userLat, userLon, lat, lon);
    const sug: DestinationSuggestion = {
      id: `cp-${codigo}`,
      title: titulo,
      subtitle: sitio.join(' · ') || 'Portugal',
      latitude: lat,
      longitude: lon,
      type: 'PLACE',
      category: 'morada',
      place: [localidade, concelho].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ') || undefined,
      distanceFromUserMeters: dist,
    };
    cacheCp.set(codigo, { quando: Date.now(), ttl: 24 * 3600_000, dados: { ...sug, distanceFromUserMeters: undefined } });
    return sug;
  } catch {
    return null;
  }
}

function poiSemRua(props: Record<string, unknown>, analise: MoradaAnalisada): boolean {
  if (!analise.pareceMorada || !analise.rua) return false;
  const tipo = String(props.type || '');
  const chave = String(props.osm_key || '');
  const rua = String(props.street || (tipo === 'street' ? props.name : '') || '');
  if (rua || tipo === 'house' || tipo === 'street') return false;
  return ['amenity', 'shop', 'tourism', 'leisure', 'office', 'craft'].includes(chave);
}

function mapearPhoton(features: any[], analise: MoradaAnalisada, userLat?: number, userLon?: number): DestinationSuggestion[] {
  const saida: DestinationSuggestion[] = [];
  const vistos = new Set<string>();
  for (const f of features) {
    const p = f?.properties || {};
    const [lon, lat] = f?.geometry?.coordinates || [];
    if (p.countrycode && p.countrycode !== 'PT') continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (poiSemRua(p, analise)) continue;
    const cidade = String(p.city || p.county || p.locality || p.district || '');
    if (analise.localidade && cidade && !sitioCombina(analise.localidade, cidade, p.county, p.state, p.district, p.locality)) continue;
    const rua = p.street || (p.type === 'street' ? p.name : '');
    let titulo = '';
    if (p.housenumber && rua) titulo = `${rua} ${p.housenumber}`;
    else if (p.name) titulo = p.name;
    else if (rua) titulo = rua;
    if (!titulo) continue;
    if (analise.numero && (p.type === 'street' || p.type === 'house') && !p.housenumber) titulo = `${titulo} ${analise.numero}`;
    const sitio = [p.locality || p.district, p.city || p.county].filter(Boolean)
      .filter((v: string, i: number, a: string[]) => a.indexOf(v) === i && v !== titulo);
    const subtitulo = [...sitio, p.postcode].filter(Boolean).join(' · ') || 'Portugal';
    const unico = `${titulo.toLowerCase()}|${(p.city || p.county || '').toLowerCase()}`;
    if (vistos.has(unico)) continue;
    vistos.add(unico);
    const dist = distDe(userLat, userLon, lat, lon);
    saida.push({
      id: `osm-${p.osm_type || ''}${p.osm_id || saida.length}`,
      title: titulo,
      subtitle: subtitulo,
      latitude: lat,
      longitude: lon,
      type: 'PLACE',
      category: 'morada',
      place: sitio.join(' · ') || undefined,
      distanceFromUserMeters: dist,
    });
    if (saida.length >= 8) break;
  }
  return saida;
}

async function pedirPhoton(analise: MoradaAnalisada, userLat: number | undefined, userLon: number | undefined, limiteMs: number): Promise<{ ok: boolean; dados: DestinationSuggestion[] }> {
  if (Date.now() < photonBloqueadoAte) return { ok: false, dados: [] };
  const q = analise.expandida || analise.rua || analise.original;
  if (q.length < 3) return { ok: true, dados: [] };
  const params = new URLSearchParams({ q, limit: '8', bbox: BBOX_PT });
  if (userLat && userLon) {
    params.set('lat', String(userLat));
    params.set('lon', String(userLon));
  }
  try {
    const res = await fetchFn(`https://photon.komoot.io/api/?${params.toString()}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(limiteMs),
    });
    if (res.status === 403 || res.status === 429 || res.status >= 500) {
      photonBloqueadoAte = Date.now() + 60_000;
      return { ok: false, dados: [] };
    }
    if (!res.ok) return { ok: false, dados: [] };
    const json: any = await res.json();
    const features = Array.isArray(json?.features) ? json.features : [];
    return { ok: true, dados: mapearPhoton(features, analise, userLat, userLon) };
  } catch {
    photonBloqueadoAte = Date.now() + 60_000;
    return { ok: false, dados: [] };
  }
}

function mapearNominatim(rows: any[], analise: MoradaAnalisada, userLat?: number, userLon?: number, preservarNumero = false): DestinationSuggestion[] {
  const saida: DestinationSuggestion[] = [];
  for (const r of rows) {
    const lat = Number(r.lat), lon = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const addr = r.address || {};
    const cidade = String(addr.city || addr.town || addr.village || addr.municipality || addr.county || '');
    if (analise.localidade && cidade && !sitioCombina(analise.localidade, cidade, addr.municipality, addr.county, addr.state, addr.city_district)) continue;
    const rua = String(addr.road || addr.pedestrian || addr.square || r.name || '').trim();
    let titulo = rua || String(r.display_name || '').split(',')[0] || '';
    const porta = String(addr.house_number || '').trim();
    if (porta && rua) titulo = `${rua} ${porta}`;
    else if (preservarNumero && analise.numero && titulo && !titulo.includes(analise.numero)) titulo = `${titulo} ${analise.numero}`;
    if (!titulo) continue;
    const sitio = [addr.suburb || addr.city_district, cidade, addr.postcode].filter(Boolean)
      .filter((v: string, i: number, a: string[]) => a.indexOf(v) === i);
    const dist = distDe(userLat, userLon, lat, lon);
    saida.push({
      id: `nom-${r.osm_type || ''}${r.osm_id || saida.length}`,
      title: titulo,
      subtitle: sitio.join(' · ') || 'Portugal',
      latitude: lat,
      longitude: lon,
      type: 'PLACE',
      category: 'morada',
      place: cidade || undefined,
      distanceFromUserMeters: dist,
    });
  }
  return saida;
}

async function pedirNominatim(params: URLSearchParams, limiteMs: number): Promise<{ ok: boolean; rows: any[] }> {
  if (nominatimFila > 3) return { ok: false, rows: [] };
  nominatimFila++;
  try {
    const espera = Math.max(0, nominatimUltimo + nominatimEspacoMs - Date.now());
    if (espera) await dormir(espera);
    nominatimUltimo = Date.now();
    params.set('countrycodes', 'pt');
    params.set('format', 'jsonv2');
    params.set('addressdetails', '1');
    params.set('limit', '5');
    const res = await fetchFn(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(limiteMs),
    });
    if (!res.ok) return { ok: false, rows: [] };
    const json = await res.json();
    return { ok: true, rows: Array.isArray(json) ? json : [] };
  } catch {
    return { ok: false, rows: [] };
  } finally {
    nominatimFila--;
  }
}

async function geocodificarNominatim(analise: MoradaAnalisada, userLat: number | undefined, userLon: number | undefined, limiteMs: number): Promise<{ ok: boolean; dados: DestinationSuggestion[] }> {
  const chave = `nom|${analise.expandida}|${analise.rua}|${analise.localidade}|${analise.numero}`;
  const guardado = ttlValido(cacheNominatim.get(chave));
  if (guardado) return { ok: true, dados: guardado.map((s) => ({ ...s, distanceFromUserMeters: distDe(userLat, userLon, s.latitude, s.longitude) })) };

  let okAlgum = false;
  let dados: DestinationSuggestion[] = [];

  if (analise.rua && analise.localidade) {
    const p = new URLSearchParams();
    p.set('street', [analise.rua, analise.numero].filter(Boolean).join(' '));
    p.set('city', analise.localidade);
    const r = await pedirNominatim(p, limiteMs);
    if (r.ok) {
      okAlgum = true;
      dados = mapearNominatim(r.rows, analise, userLat, userLon);
    }
  }
  if (!dados.length) {
    const p = new URLSearchParams();
    p.set('q', analise.expandida || analise.original);
    const r = await pedirNominatim(p, limiteMs);
    if (r.ok) {
      okAlgum = true;
      dados = mapearNominatim(r.rows, analise, userLat, userLon);
    } else if (!okAlgum) {
      return { ok: false, dados: [] };
    }
  }
  if (!dados.length && analise.numero && analise.rua) {
    const p = new URLSearchParams();
    p.set('q', [analise.rua, analise.localidade].filter(Boolean).join(', '));
    const r = await pedirNominatim(p, limiteMs);
    if (r.ok) {
      okAlgum = true;
      dados = mapearNominatim(r.rows, analise, userLat, userLon, true);
    }
  }
  if (okAlgum) {
    cacheNominatim.set(chave, { quando: Date.now(), ttl: 24 * 3600_000, dados: dados.map((s) => ({ ...s, distanceFromUserMeters: undefined })) });
  }
  return { ok: okAlgum, dados };
}

async function reforcoPrecisao(analise: MoradaAnalisada, userLat: number | undefined, userLon: number | undefined, limiteMs: number): Promise<DestinationSuggestion[]> {
  const q = analise.expandida || analise.original;
  const geoapify = process.env.GEOAPIFY_API_KEY;
  const arcgis = process.env.ARCGIS_API_KEY;
  try {
    if (geoapify) {
      const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(q)}&filter=countrycode:pt&limit=5&apiKey=${encodeURIComponent(geoapify)}`;
      const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(limiteMs) });
      if (res.ok) {
        const json: any = await res.json();
        const feats = Array.isArray(json?.features) ? json.features : [];
        const saida: DestinationSuggestion[] = [];
        for (const f of feats) {
          const p = f?.properties || {};
          const lat = Number(p.lat ?? f?.geometry?.coordinates?.[1]);
          const lon = Number(p.lon ?? f?.geometry?.coordinates?.[0]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          if (analise.localidade && !sitioCombina(analise.localidade, p.city, p.county, p.state)) continue;
          const rua = String(p.street || p.address_line1 || p.formatted || '').trim();
          const porta = String(p.housenumber || '').trim();
          const titulo = porta && p.street ? `${p.street} ${porta}` : (p.address_line1 || rua);
          if (!titulo) continue;
          saida.push({
            id: `geoapify-${p.place_id || saida.length}`,
            title: titulo,
            subtitle: [p.city, p.postcode].filter(Boolean).join(' · ') || 'Portugal',
            latitude: lat, longitude: lon, type: 'PLACE', category: 'morada',
            distanceFromUserMeters: distDe(userLat, userLon, lat, lon),
          });
        }
        if (saida.length) return saida;
      }
    }
    if (arcgis) {
      const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&countryCode=PRT&maxLocations=5&outFields=*&SingleLine=${encodeURIComponent(q)}&token=${encodeURIComponent(arcgis)}`;
      const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(limiteMs) });
      if (res.ok) {
        const json: any = await res.json();
        const cands = Array.isArray(json?.candidates) ? json.candidates : [];
        const saida: DestinationSuggestion[] = [];
        for (const c of cands) {
          const lat = Number(c?.location?.y), lon = Number(c?.location?.x);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const titulo = String(c.address || '').split(',')[0];
          if (!titulo) continue;
          saida.push({
            id: `arcgis-${saida.length}`,
            title: titulo,
            subtitle: String(c.address || 'Portugal'),
            latitude: lat, longitude: lon, type: 'PLACE', category: 'morada',
            distanceFromUserMeters: distDe(userLat, userLon, lat, lon),
          });
        }
        if (saida.length) return saida;
      }
    }
  } catch { /* o reforço é opcional */ }
  return [];
}

/**
 * Geocodifica uma morada portuguesa. Photon (1 pedido, circuito 60 s) e, se falhar, Nominatim a 1 pedido/s.
 * Só guarda em cache respostas HTTP 200; 403/429/5xx/timeouts nunca envenenam a cache.
 */
export async function geocodificarMoradaPT(
  analise: MoradaAnalisada,
  userLat?: number,
  userLon?: number,
  limiteMs = 2800,
): Promise<DestinationSuggestion[]> {
  const q = (analise.expandida || analise.original || '').trim();
  if (q.length < 3) return [];
  const zona = userLat && userLon ? `${userLat.toFixed(1)},${userLon.toFixed(1)}` : '';
  const chave = `${q.toLowerCase()}|${analise.codigoPostal}|${zona}`;
  const guardado = ttlValido(cacheMoradas.get(chave));
  if (guardado) {
    return guardado.map((s) => ({ ...s, distanceFromUserMeters: distDe(userLat, userLon, s.latitude, s.longitude) }));
  }

  const preciso = await reforcoPrecisao(analise, userLat, userLon, Math.min(limiteMs, 1800));
  if (preciso.length) {
    cacheMoradas.set(chave, { quando: Date.now(), ttl: 6 * 3600_000, dados: preciso.map((s) => ({ ...s, distanceFromUserMeters: undefined })) });
    return preciso;
  }

  const photon = await pedirPhoton(analise, userLat, userLon, limiteMs);
  if (photon.ok && photon.dados.length) {
    cacheMoradas.set(chave, { quando: Date.now(), ttl: 6 * 3600_000, dados: photon.dados.map((s) => ({ ...s, distanceFromUserMeters: undefined })) });
    return photon.dados;
  }

  const nomi = await geocodificarNominatim(analise, userLat, userLon, limiteMs);
  if (nomi.ok && nomi.dados.length) {
    cacheMoradas.set(chave, { quando: Date.now(), ttl: 6 * 3600_000, dados: nomi.dados.map((s) => ({ ...s, distanceFromUserMeters: undefined })) });
    return nomi.dados;
  }
  if (photon.ok && nomi.ok) {
    cacheMoradas.set(chave, { quando: Date.now(), ttl: 2 * 60_000, dados: [] });
    return [];
  }
  return [];
}

/** Para os testes */
export const _teste = {
  limpar: () => {
    cacheCp.clear();
    cacheMoradas.clear();
    cacheNominatim.clear();
    photonBloqueadoAte = 0;
    nominatimUltimo = 0;
    nominatimFila = 0;
    nominatimEspacoMs = 1050;
    fetchFn = (...args) => globalThis.fetch(...args);
  },
  definirFetch: (fn: FetchLike) => { fetchFn = fn; },
  photonBloqueadoAte: () => photonBloqueadoAte,
  cacheMoradasTamanho: () => cacheMoradas.size,
  cacheCpTamanho: () => cacheCp.size,
  definirEspacoNominatim: (ms: number) => { nominatimEspacoMs = ms; },
};
