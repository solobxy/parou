// Imagem de cada aviso para a Comunidade e para o canal do WhatsApp (1080×1080), desenhada no momento a partir do aviso:
// o assunto em letra grande, uma linha de texto e um motivo feito só com linhas e paragens, como num mapa de rede
// (src/utils/cenas). O texto é escrito por cima na língua de quem vê, por isso as imagens também mudam de língua.
// As funções de cima são puras (testadas sem browser); o desenho usa a Canvas 2D do browser.
import { eCena, paletaDaCena, svgDaCena, type CenaId } from './cenas/cenas';
import type { CentralAlert } from '../types/alerts';
import { categoriaDoAviso, type CategoriaAviso } from './imagemAviso';

export const LADO = 1080;

const semAc = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------------------------------------------------------------------------------------------------------
// Zona
// ---------------------------------------------------------------------------------------------------------
export type Silhueta = 'porto' | 'lisboa' | 'braga' | 'coimbra' | 'norte' | 'centro' | 'alentejo' | 'algarve' | 'acores' | 'madeira' | 'portugal';
export interface ZonaCartaz { nome: string; silhueta: Silhueta }

const Z = (nome: string, silhueta: Silhueta): ZonaCartaz => ({ nome, silhueta });

// Operadores com zona certa (o texto da notícia às vezes engana a região)
const POR_OPERADOR: Array<[RegExp, ZonaCartaz]> = [
  [/\b(metro do porto|stcp|unir|via porto)\b/, Z('PORTO', 'porto')],
  [/\b(carris metropolitana|carris|metro de lisboa|metropolitano de lisboa|mobicascais|transtejo|soflusa|ttsl|fertagus|mts|metro sul do tejo|tcb|transportes colectivos do barreiro|scotturb|barraqueiro)\b/, Z('LISBOA', 'lisboa')],
  [/\btuba\b/, Z('BARCELOS', 'norte')],
  [/\btub\b/, Z('BRAGA', 'braga')],
  [/\bguimabus\b/, Z('GUIMARÃES', 'norte')],
  [/\bmobiave\b/, Z('FAMALICÃO', 'norte')],
  [/\b(smtuc|metro mondego)\b/, Z('COIMBRA', 'coimbra')],
  [/\b(horarios do funchal|sam madeira|rodoeste)\b/, Z('MADEIRA', 'madeira')],
  [/\b(azoresbus|crp|evt|transmacor|utc pico)\b/, Z('AÇORES', 'acores')],
  [/\b(vamus|proximo)\b/, Z('ALGARVE', 'algarve')],
];

// Cidades (município) -> nome e desenho
const CIDADES: Array<[RegExp, ZonaCartaz]> = [
  [/\b(ponta delgada|angra do heroismo|horta|ribeira grande|lagoa \(acores\)|acores|azores)\b/, Z('AÇORES', 'acores')],
  [/\b(funchal|madeira|machico|santa cruz|camara de lobos)\b/, Z('MADEIRA', 'madeira')],
  [/\bbraga\b/, Z('BRAGA', 'braga')],
  [/\bcoimbra\b/, Z('COIMBRA', 'coimbra')],
  [/\bguimaraes\b/, Z('GUIMARÃES', 'norte')],
  [/\bbarcelos\b/, Z('BARCELOS', 'norte')],
  [/\b(vila nova de famalicao|famalicao)\b/, Z('FAMALICÃO', 'norte')],
  [/\bviana do castelo\b/, Z('VIANA DO CASTELO', 'norte')],
  [/\bvila real\b/, Z('VILA REAL', 'norte')],
  [/\bbraganca\b/, Z('BRAGANÇA', 'norte')],
  [/\baveiro\b/, Z('AVEIRO', 'centro')],
  [/\bleiria\b/, Z('LEIRIA', 'centro')],
  [/\bviseu\b/, Z('VISEU', 'centro')],
  [/\bcastelo branco\b/, Z('CASTELO BRANCO', 'centro')],
  [/\bguarda\b/, Z('GUARDA', 'centro')],
  [/\bevora\b/, Z('ÉVORA', 'alentejo')],
  [/\bbeja\b/, Z('BEJA', 'alentejo')],
  [/\bportalegre\b/, Z('PORTALEGRE', 'alentejo')],
  [/\b(faro|portimao|lagos|loule|albufeira|tavira|olhao)\b/, Z('ALGARVE', 'algarve')],
];

const AMP = /\b(porto|matosinhos|maia|vila nova de gaia|gaia|gondomar|valongo|vila do conde|povoa de varzim|trofa|santo tirso|espinho|paredes|santa maria da feira|oliveira de azemeis|sao joao da madeira|arouca|vale de cambra)\b/;
const AML = /\b(lisboa|amadora|odivelas|loures|oeiras|cascais|sintra|almada|seixal|barreiro|moita|montijo|alcochete|palmela|setubal|sesimbra|vila franca de xira|mafra)\b/;

/** Zona que aparece em grande na imagem. */
export function zonaDoAviso(a: Pick<CentralAlert, 'operador'> & { 'região'?: string; 'municípios'?: string[] }): ZonaCartaz {
  const op = semAc(a.operador);
  const regiao = semAc(a['região'] || '');
  const munis = (a['municípios'] || []).map(semAc).filter((m) => m && m !== 'portugal');
  const cp = /\b(cp|comboios de portugal|flixbus|rede expressos)\b/.test(op);
  if (!cp) for (const [re, z] of POR_OPERADOR) if (re.test(op)) return z;
  if (/acores/.test(regiao)) return Z('AÇORES', 'acores');
  if (/madeira/.test(regiao)) return Z('MADEIRA', 'madeira');
  if (/metropolitana do porto/.test(regiao)) return Z('PORTO', 'porto');
  if (/metropolitana de lisboa/.test(regiao)) return Z('LISBOA', 'lisboa');
  if (regiao === 'nacional' || regiao === 'portugal') {
    // nacional mas só com municípios de uma área (ex.: Lisboa e Cascais) -> essa área
    if (munis.length && munis.every((m) => AMP.test(m))) return Z('PORTO', 'porto');
    if (munis.length && munis.every((m) => AML.test(m))) return Z('LISBOA', 'lisboa');
    return Z('PORTUGAL', 'portugal');
  }
  if (munis.length === 1 || (munis.length > 1 && !cp)) {
    for (const [re, z] of CIDADES) if (re.test(munis[0])) return z;
    if (AMP.test(munis[0])) return Z('PORTO', 'porto');
    if (AML.test(munis[0])) return Z('LISBOA', 'lisboa');
  }
  for (const [re, z] of CIDADES) if (re.test(regiao)) return z;
  if (/norte|minho|cavado|douro|tras-os-montes|ave\b|tamega/.test(regiao)) return Z('NORTE', 'norte');
  if (/centro|beira|oeste|dao|leiria|aveiro/.test(regiao)) return Z('CENTRO', 'centro');
  if (/alentejo|lezíria|leziria/.test(regiao)) return Z('ALENTEJO', 'alentejo');
  if (/algarve/.test(regiao)) return Z('ALGARVE', 'algarve');
  if (munis.length > 1) return Z('PORTUGAL', 'portugal');
  return Z('PORTUGAL', 'portugal');
}

// ---------------------------------------------------------------------------------------------------------
// Transporte
// ---------------------------------------------------------------------------------------------------------
export type ModoCartaz = 'metro' | 'autocarro' | 'comboio' | 'barco';

export function modoDoAviso(a: Pick<CentralAlert, 'operador'> & { 'título'?: string; 'descrição'?: string }): ModoCartaz {
  const op = semAc(a.operador);
  if (/\b(metro do porto|metro de lisboa|metropolitano|mts|metro sul do tejo)\b/.test(op)) return 'metro';
  if (/\b(cp|comboios de portugal|fertagus)\b/.test(op)) return 'comboio';
  if (/\b(transtejo|soflusa|ttsl|atlantic ferries|transmacor|atlanticoline|travessias)\b/.test(op)) return 'barco';
  const t = semAc(`${a['título'] || ''}`);
  if (/\b(comboio|comboios|ferrovia|linha do norte|linha de cascais|linha de sintra)\b/.test(t)) return 'comboio';
  if (/\b(barco|barcos|ferry|travessia fluvial|catamara)\b/.test(t)) return 'barco';
  if (/\bmetro\b/.test(t) && !/metro mondego/.test(t)) return 'metro';
  return 'autocarro';
}

// ---------------------------------------------------------------------------------------------------------
// Tipo do aviso: palavra, cor e ícone
// ---------------------------------------------------------------------------------------------------------
export type IconeCartaz = 'megafone' | 'chave' | 'triangulo' | 'relogio' | 'cone' | 'desvio' | 'proibido' | 'calendario'
  | 'mais' | 'estrela' | 'chuva' | 'chama' | 'sismo' | 'info' | 'visto' | 'octogono' | 'raio'
  // festas e épocas do ano (src/utils/festas.ts)
  | 'arvore' | 'festa' | 'ovo' | 'mascara' | 'cravo' | 'martelo' | 'peixe' | 'bandeira' | 'coroa' | 'brilho' | 'edificio' | 'igreja' | 'sol';

export interface TipoCartaz { rotulo: string; cor: string; icone: IconeCartaz }

const TIPOS: Record<CategoriaAviso, TipoCartaz> = {
  greve: { rotulo: 'GREVE', cor: '#F5B70A', icone: 'megafone' },
  incendio: { rotulo: 'INCÊNDIO', cor: '#FF5A2A', icone: 'chama' },
  acidente: { rotulo: 'ACIDENTE', cor: '#FF4D3D', icone: 'triangulo' },
  sismo: { rotulo: 'SISMO', cor: '#FF4D3D', icone: 'sismo' },
  tempo: { rotulo: 'MAU TEMPO', cor: '#5AC8FA', icone: 'chuva' },
  desvio: { rotulo: 'DESVIO', cor: '#FFB020', icone: 'desvio' },
  obras: { rotulo: 'OBRAS', cor: '#FF8A1F', icone: 'cone' },
  interrupcao: { rotulo: 'INTERRUPÇÃO', cor: '#FF4D3D', icone: 'octogono' },
  suspensa: { rotulo: 'SUSPENSO', cor: '#FF4D3D', icone: 'octogono' },
  paragem: { rotulo: 'PARAGEM FECHADA', cor: '#FF6B4A', icone: 'proibido' },
  atraso: { rotulo: 'ATRASOS', cor: '#FF8A1F', icone: 'relogio' },
  horario: { rotulo: 'HORÁRIOS', cor: '#4DA3FF', icone: 'calendario' },
  reforco: { rotulo: 'REFORÇO', cor: '#3DDC84', icone: 'mais' },
  evento: { rotulo: 'EVENTO', cor: '#B98CFF', icone: 'estrela' },
  info: { rotulo: 'AVISO', cor: '#FF6B1A', icone: 'info' },
};

const RE_NORMAL = /\b(normalizad[oa]s?|normalizou|retomad[oa]|retoma a circulacao|retomou|reposta a circulacao|reaberto|reaberta|ja circula|circulacao normal|servico normal)\b/;
const RE_AVARIA = /\b(avaria|avariad[oa]|falha tecnica|problema tecnico|incidente tecnico|falha de energia|falta de energia|catenaria|sinalizacao)\b/;

/** Palavra grande, cor e ícone. O texto manda (avaria, serviço normal) sobre o tipo oficial. */
export function tipoDoCartaz(a: Parameters<typeof categoriaDoAviso>[0] & { status?: string; plenario?: boolean }, categoria?: CategoriaAviso): TipoCartaz {
  const cat = categoria || categoriaDoAviso(a);
  const t = semAc(`${a['título'] || ''} ${(a['descrição'] || '').slice(0, 200)}`);
  if (cat === 'greve' && a.status === 'Cancelado') return { rotulo: 'GREVE DESCONVOCADA', cor: '#3DDC84', icone: 'visto' };
  if (a.plenario) return { rotulo: 'PLENÁRIO', cor: '#F5B70A', icone: 'megafone' };
  if (!categoria || categoria === categoriaDoAviso(a)) {
    if (RE_NORMAL.test(semAc(a['título'] || ''))) return { rotulo: 'SERVIÇO NORMAL', cor: '#3DDC84', icone: 'visto' };
    if (cat !== 'greve' && cat !== 'incendio' && cat !== 'acidente' && RE_AVARIA.test(t)) {
      return /energia|catenaria/.test(t) ? { rotulo: 'AVARIA', cor: '#FF4D3D', icone: 'raio' } : { rotulo: 'AVARIA', cor: '#FF4D3D', icone: 'chave' };
    }
  }
  return TIPOS[cat] || TIPOS.info;
}

// ---------------------------------------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------------------------------------
const DIAS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

function partesLisboa(iso: string): { ano: number; mes: number; dia: number; hora: number; min: number; sem: number } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const sem = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(String(p.weekday));
  return { ano: +p.year, mes: +p.month, dia: +p.day, hora: +p.hour % 24, min: +p.minute, sem };
}

const dd = (n: number) => String(n).padStart(2, '0');

/**
 * «SEX 27/11», «QUA 02/12 ATÉ 14:00», «02/12 → 05/12», «ATÉ SEX 27/11», «EM CURSO».
 * Sempre com o dia escrito (nunca «hoje» ou «amanhã»): a imagem fica no canal e na Comunidade e continua certa nos dias seguintes.
 */
export function quandoCurto(a: Pick<CentralAlert, 'status' | 'start_datetime'> & { end_datetime?: string | null }, _agora: Date = new Date()): string {
  const ini = a.start_datetime ? partesLisboa(a.start_datetime) : null;
  const fim0 = a.end_datetime ? partesLisboa(a.end_datetime) : null;
  // termina às 00:00 = acaba no dia anterior
  const fim = fim0 && fim0.hora === 0 && fim0.min === 0 && a.end_datetime ? partesLisboa(new Date(new Date(a.end_datetime).getTime() - 60000).toISOString()) : fim0;
  const mesmoDia = (x: typeof ini, y: typeof ini) => !!x && !!y && x.ano === y.ano && x.mes === y.mes && x.dia === y.dia;
  const dia = (x: NonNullable<typeof ini>) => `${DIAS[x.sem]} ${dd(x.dia)}/${dd(x.mes)}`;
  const ate = (x: NonNullable<typeof ini>) => (x.hora === 23 && x.min >= 59) ? '' : ` ATÉ ${dd(x.hora)}:${dd(x.min)}`;
  if (a.status === 'Ativo') {
    if (fim && ini && mesmoDia(ini, fim)) return `${dia(fim)}${ate(fim)}`;
    if (fim) return `ATÉ ${dia(fim)}`;
    return 'EM CURSO';
  }
  if (ini && fim && !mesmoDia(ini, fim)) return `${dd(ini.dia)}/${dd(ini.mes)} → ${dd(fim.dia)}/${dd(fim.mes)}`;
  if (ini && fim) return `${dia(ini)}${ate(fim)}`;
  if (ini) return a.status === 'Futuro' ? `A PARTIR DE ${dia(ini)}` : dia(ini);
  return '';
}

/** Linha de destaque: o que funciona numa greve ou as linhas afetadas. */
export function destaqueDoAviso(a: Pick<CentralAlert, 'linhas'> & { servico_na_greve?: CentralAlert['servico_na_greve'] }): { etiqueta: string; texto: string } | null {
  const s = a.servico_na_greve;
  if (s && (s.trocos?.length || s.linhas?.length)) {
    const partes = [
      ...(s.linhas || []).map((l) => `Linha ${l}`),
      ...(s.trocos || []).map(([x, y]) => `${x} ↔ ${y}`),
    ].slice(0, 2);
    return { etiqueta: 'SÓ FUNCIONA', texto: partes.join('\n') };
  }
  const linhas = (a.linhas || []).filter(Boolean);
  if (linhas.length) {
    const mostrar = linhas.slice(0, 8).join(', ') + (linhas.length > 8 ? ` e mais ${linhas.length - 8}` : '');
    return { etiqueta: linhas.length > 1 ? 'LINHAS' : 'LINHA', texto: mostrar };
  }
  return null;
}

/** Nome do operador para a imagem (em maiúsculas, curto). */
export function operadorCurto(op: string): string {
  const o = (op || '').trim();
  if (/^cp$/i.test(o) || /comboios de portugal/i.test(o)) return 'CP';
  return o.replace(/\s*\([^)]*\)\s*/g, ' ').trim().toUpperCase();
}

export interface DadosCartaz {
  /** null: sem transporte desenhado (incêndio, mau tempo, feriado) — fica o ícone do tipo em grande */
  zona: ZonaCartaz; modo: ModoCartaz | null; tipo: TipoCartaz; operador: string; quando: string; titulo: string;
  destaque: { etiqueta: string; texto: string } | null;
  /** Texto da faixa de baixo das imagens antigas (as novas não têm faixa) */
  rodape?: string;
  /** O motivo desenhado (sem isto, escolhe-se pelo ícone e pelo texto) */
  cena?: CenaId;
  /** Assunto em letra grande e a linha por baixo, já com maiúsculas e minúsculas (sem isto: tirados do rótulo e do título) */
  grande?: string;
  linha?: string;
  /** Ano Novo: o ano desenhado como percurso */
  numero?: string;
}

export function dadosDoCartaz(a: CentralAlert, categoria?: CategoriaAviso, agora: Date = new Date()): DadosCartaz {
  return {
    zona: zonaDoAviso(a),
    modo: modoDoAviso(a),
    tipo: tipoDoCartaz(a, categoria),
    operador: operadorCurto(a.operador),
    quando: quandoCurto(a, agora),
    titulo: (a['título'] || '').replace(/\s+/g, ' ').replace(/\*/g, '').trim(),
    destaque: destaqueDoAviso(a),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Que motivo e que textos leva a imagem (puro)
// ---------------------------------------------------------------------------------------------------------
const CENA_DO_ICONE: Record<IconeCartaz, CenaId> = {
  megafone: 'greve', chave: 'interrupcao', triangulo: 'acidente', relogio: 'atraso', cone: 'obras', desvio: 'desvio', proibido: 'paragem', calendario: 'horario',
  mais: 'reforco', estrela: 'evento', chuva: 'chuva', chama: 'incendio', sismo: 'sismo', info: 'info', visto: 'normal', octogono: 'interrupcao', raio: 'interrupcao',
  arvore: 'natal', festa: 'passagem', ovo: 'pascoa', mascara: 'carnaval', cravo: 'abril', martelo: 'joao', peixe: 'antonio', bandeira: 'portugal', coroa: 'reis', brilho: 'santos',
  edificio: 'republica', igreja: 'feriado', sol: 'agosto',
};
/** Mau tempo: o fenómeno manda (chuva, vento, calor, neve, mar, trovoada, nevoeiro) */
export function cenaDoTempo(texto: string): CenaId {
  const n = semAc(texto);
  if (/agita|maritima|ondula/.test(n)) return 'mar';
  if (/trovoada/.test(n)) return 'trovoada';
  if (/neve|frio/.test(n)) return 'frio';
  if (/quente|calor/.test(n)) return 'calor';
  if (/nevoeiro/.test(n)) return 'nevoeiro';
  if (/chuva|precipita/.test(n)) return 'chuva';
  return /vento|rajada/.test(n) ? 'vento' : 'chuva';
}
export function cenaDoCartaz(d: DadosCartaz): CenaId {
  if (d.cena) return d.cena;
  const { rotulo, icone } = d.tipo;
  const tit = semAc(d.titulo);
  if (icone === 'chuva') return cenaDoTempo(`${d.destaque?.texto || ''} ${d.titulo}`);
  // publicações guardadas antes de haver motivos: a festa tira-se do título
  if (/restauracao/.test(tit)) return 'restauracao';
  if (/imaculada/.test(tit)) return 'conceicao';
  if (rotulo === 'FERIADO') return 'feriado';
  return CENA_DO_ICONE[icone] || 'info';
}
/** «GREVE DESCONVOCADA» -> «Greve desconvocada» */
const frase = (x: string) => (x === x.toUpperCase() ? x.charAt(0) + x.slice(1).toLowerCase() : x);
/** «SEX 27/11 ATÉ 14:00» -> «sex 27/11 até 14:00» */
const DATAS: Array<[RegExp, string]> = [[/\bDOM\b/g, 'dom'], [/\bSEG\b/g, 'seg'], [/\bTER\b/g, 'ter'], [/\bQUA\b/g, 'qua'], [/\bQUI\b/g, 'qui'], [/\bSEX\b/g, 'sex'], [/\bSÁB\b/g, 'sáb']];
export interface TextosCartaz { grande: string; quando: string; dono: string; linha: string; destaque: { etiqueta: string; texto: string } | null }
/** Os textos da imagem, em português. Quem desenha traduz cada um (ver traduzirPost.ts). */
export function textosDoCartaz(d: DadosCartaz): TextosCartaz {
  const zona = d.zona.nome;
  const feriado = /^FERIADO/.test(d.tipo.rotulo);
  const grande = d.grande || (feriado && d.titulo && d.titulo.length <= 30 ? d.titulo : frase(d.tipo.rotulo));
  let quando = d.quando;
  for (const [re, x] of DATAS) quando = quando.replace(re, x);
  quando = quando.replace(/^A PARTIR DE/, 'a partir de').replace(/\bATÉ\b/g, 'até').replace(/^EM CURSO$/, 'em curso').replace(/\bÀS\b/g, 'às').replace(/\bDAS\b/g, 'das');
  if (/[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]{3}/.test(quando)) quando = quando.toLowerCase();
  // o dono do aviso (operador) e a zona, se o operador não a disser já
  const op = d.grande ? '' : d.operador;
  const semZona = !zona || zona === 'PORTUGAL' || semAc(op).includes(semAc(zona));
  const dono = d.grande ? '' : [op === op.toUpperCase() && op.length > 5 ? nomeBonito(op) : op, semZona ? '' : nomeBonito(zona)].filter(Boolean).join(' · ');
  let linha = d.linha ?? d.titulo;
  if (semAc(linha) === semAc(grande)) linha = '';
  return { grande, quando, dono, linha, destaque: d.destaque && { etiqueta: frase(d.destaque.etiqueta), texto: d.destaque.texto } };
}
/** A linha é uma lista de nomes (operadores, concelhos, números de linha): não se traduz */
export const linhaDeNomes = (d: DadosCartaz): boolean => d.cena === 'incendio' || d.cena === 'linha-nova' || /^(O que muda|Amanhã há greve)$/.test(d.grande || '');

const PEQUENAS = new Set(['DE', 'DO', 'DA', 'DOS', 'DAS', 'E']);
/** «METRO DO PORTO» -> «Metro do Porto» (as siglas STCP, CP, TUB, SMTUC, IPMA ficam) */
function nomeBonito(x: string): string {
  return x.split(' ').map((w, i) => (i && PEQUENAS.has(w) ? w.toLowerCase() : /^[A-Z]{2,5}$/.test(w) && !/[AEIOU].*[AEIOU]/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
}

// ---------------------------------------------------------------------------------------------------------
// Desenho
// ---------------------------------------------------------------------------------------------------------
type Ctx = CanvasRenderingContext2D;

function quebrar(ctx: Ctx, texto: string, largura: number, max: number): string[] {
  const palavras = texto.split(/\s+/).filter(Boolean);
  const linhas: string[] = [];
  let atual = '';
  for (let i = 0; i < palavras.length; i++) {
    const tentativa = atual ? `${atual} ${palavras[i]}` : palavras[i];
    if (ctx.measureText(tentativa).width <= largura || !atual) {
      atual = tentativa;
    } else {
      linhas.push(atual);
      atual = palavras[i];
      if (linhas.length === max) {
        // não coube: a última linha acaba em reticências
        let ult = linhas[max - 1];
        while (ctx.measureText(`${ult}…`).width > largura && ult.includes(' ')) ult = ult.slice(0, ult.lastIndexOf(' '));
        linhas[max - 1] = `${ult.replace(/[,;:.\s]+$/, '')}…`;
        return linhas;
      }
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

const LETRA = '"Plus Jakarta Sans", Arial, sans-serif';
function comEspaco(ctx: Ctx, espacamento: string) {
  try { (ctx as unknown as { letterSpacing: string }).letterSpacing = espacamento; } catch { /* browsers antigos */ }
}

/** O motivo como imagem (SVG), para pôr no canvas */
export function carregarMotivo(d: DadosCartaz): Promise<HTMLImageElement> {
  const svg = svgDaCena({ cena: cenaDoCartaz(d), numero: d.numero });
  return new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => falha(new Error('motivo'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/** Desenha a imagem do aviso num canvas 1080×1080: o motivo e, por cima, os textos já na língua de quem vê. */
export function desenharCartaz(ctx: Ctx, d: DadosCartaz, motivo: CanvasImageSource, x: TextosCartaz = textosDoCartaz(d)): void {
  const M = 64, W = LADO, L = W - 2 * M;
  const k = paletaDaCena(cenaDoCartaz(d));
  ctx.save();
  ctx.drawImage(motivo, 0, 0, W, W);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = k.texto;

  // marca (o símbolo da PAROU) à esquerda, dia à direita
  ctx.save();
  ctx.translate(M - 14, 46);
  ctx.scale(0.62, 0.62);
  ctx.strokeStyle = k.texto; ctx.lineWidth = 10; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
  ctx.stroke(new Path2D('M34 80V25H56L66 35V57H57'));
  ctx.fillStyle = k.fundo === '#FF6B1A' ? '#FFFFFF' : '#FF6B1A';
  ctx.beginPath(); ctx.arc(49, 57, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.font = `800 32px ${LETRA}`; comEspaco(ctx, '-0.6px');
  ctx.fillText('parou.pt', M + 44, 92);
  if (x.quando) {
    ctx.font = `700 34px ${LETRA}`; comEspaco(ctx, '-0.4px');
    ctx.textAlign = 'right';
    ctx.fillText(quebrar(ctx, x.quando, L - 230, 1)[0] || '', W - M, 92);
    ctx.textAlign = 'left';
  }

  // assunto: uma linha enorme se couber; senão duas mais pequenas
  let tam = 172;
  const medir = (n: number) => { ctx.font = `800 ${n}px ${LETRA}`; comEspaco(ctx, `${-n * 0.045}px`); return ctx.measureText(x.grande).width; };
  const emDuas = (): string[] => {
    const w = x.grande.split(' ');
    let melhor = [x.grande], larg = Infinity;
    for (let i = 1; i < w.length; i++) { const p = [w.slice(0, i).join(' '), w.slice(i).join(' ')], m = Math.max(...p.map((l) => ctx.measureText(l).width)); if (m < larg) { larg = m; melhor = p; } }
    return melhor;
  };
  while (medir(tam) > L && tam > 118) tam -= 4;
  let linhas = [x.grande];
  if (medir(tam) > L) { tam = 116; medir(tam); linhas = emDuas(); while (linhas.some((l) => ctx.measureText(l).width > L) && tam > 64) { tam -= 4; medir(tam); } }
  let y = 148 + tam * 0.76;
  linhas.forEach((l, i) => ctx.fillText(l, M - tam * 0.05, y + i * tam * 0.98));
  y += (linhas.length - 1) * tam * 0.98 + 22;

  const escrever = (texto: string, peso: number, corpo: number, max: number) => {
    if (!texto) return;
    ctx.font = `${peso} ${corpo}px ${LETRA}`; comEspaco(ctx, `${-corpo * 0.018}px`);
    for (const l of quebrar(ctx, texto, L, max)) { y += corpo * 1.26; ctx.fillText(l, M, y); }
  };
  escrever(x.dono, 800, 42, 1);
  // o motivo começa por volta dos 520: os textos ficam sempre acima
  const livres = Math.max(1, Math.floor((506 - y - (x.destaque ? 58 : 0)) / 50));
  escrever(x.linha, 600, 40, Math.min(x.destaque ? 2 : 3, livres));
  if (x.destaque && y < 470) escrever(`${x.destaque.etiqueta ? `${x.destaque.etiqueta}: ` : ''}${x.destaque.texto.replace(/\n/g, ', ')}`, 800, 36, y < 420 ? 2 : 1);
  ctx.restore();
}

/** Gera a imagem (JPEG) de um aviso, já com as letras da marca carregadas. */
async function carregarLetras(): Promise<void> {
  try {
    await Promise.all([
      ...[600, 700, 800].map((p) => document.fonts.load(`${p} 40px "Plus Jakarta Sans"`)),
    ]);
  } catch { /* segue com as letras de recurso */ }
}

export async function gerarCartaz(a: CentralAlert, categoria?: CategoriaAviso): Promise<Blob> {
  return gerarCartazDeDados(dadosDoCartaz(a, categoria));
}

/** Nome do ficheiro da imagem (ex.: aviso-porto-greve.jpg). */
export function nomeDoCartaz(d: Pick<DadosCartaz, 'zona' | 'tipo'>): string {
  const s = (x: string) => semAc(x).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `aviso-${s(d.zona.nome)}-${s(d.tipo.rotulo)}.jpg`;
}

// ---------------------------------------------------------------------------------------------------------
// Comunidade: zona por nomes de lugares (concelhos, distritos do IPMA) e validação do que vem da base de dados
// ---------------------------------------------------------------------------------------------------------
const DISTRITOS: Array<[RegExp, ZonaCartaz]> = [
  [/porto/, Z('PORTO', 'porto')], [/lisboa/, Z('LISBOA', 'lisboa')], [/setubal/, Z('SETÚBAL', 'lisboa')],
  [/braga/, Z('BRAGA', 'braga')], [/coimbra/, Z('COIMBRA', 'coimbra')],
  [/viana do castelo/, Z('VIANA DO CASTELO', 'norte')], [/vila real/, Z('VILA REAL', 'norte')], [/braganca/, Z('BRAGANÇA', 'norte')],
  [/aveiro/, Z('AVEIRO', 'centro')], [/viseu/, Z('VISEU', 'centro')], [/guarda/, Z('GUARDA', 'centro')],
  [/castelo branco/, Z('CASTELO BRANCO', 'centro')], [/leiria/, Z('LEIRIA', 'centro')], [/santarem/, Z('SANTARÉM', 'alentejo')],
  [/portalegre/, Z('PORTALEGRE', 'alentejo')], [/evora/, Z('ÉVORA', 'alentejo')], [/beja/, Z('BEJA', 'alentejo')],
  [/faro/, Z('ALGARVE', 'algarve')], [/(madeira|funchal|porto santo)/, Z('MADEIRA', 'madeira')],
  [/(acores|ponta delgada|angra|horta|flores|corvo|graciosa|pico|faial|terceira|sao miguel|santa maria|sao jorge)/, Z('AÇORES', 'acores')],
];
const REGIAO_DA_SILHUETA: Partial<Record<Silhueta, string>> = { porto: 'NORTE', braga: 'NORTE', norte: 'NORTE', coimbra: 'CENTRO', centro: 'CENTRO', alentejo: 'ALENTEJO', algarve: 'ALGARVE', acores: 'AÇORES', madeira: 'MADEIRA', lisboa: 'LISBOA' };
const SILHUETA_DA_REGIAO: Record<string, Silhueta> = { NORTE: 'norte', CENTRO: 'centro', ALENTEJO: 'alentejo', ALGARVE: 'algarve', 'AÇORES': 'acores', MADEIRA: 'madeira', LISBOA: 'lisboa' };

/** Zona a partir de nomes de lugares: um só sítio -> esse; vários na mesma região -> a região; senão PORTUGAL. */
export function zonaDosLugares(lugares: string[]): ZonaCartaz {
  const zonas: ZonaCartaz[] = [];
  for (const l of lugares) {
    const n = semAc(l);
    const z = CIDADES.find(([re]) => re.test(n))?.[1] || DISTRITOS.find(([re]) => re.test(n))?.[1]
      || (AMP.test(n) ? Z('PORTO', 'porto') : AML.test(n) ? Z('LISBOA', 'lisboa') : null);
    if (z) zonas.push(z);
  }
  if (!zonas.length) return Z('PORTUGAL', 'portugal');
  if (zonas.every((z) => z.nome === zonas[0].nome)) return zonas[0];
  const regioes = zonas.map((z) => REGIAO_DA_SILHUETA[z.silhueta] || 'PORTUGAL');
  if (regioes.every((r) => r === regioes[0]) && SILHUETA_DA_REGIAO[regioes[0]]) return Z(regioes[0], SILHUETA_DA_REGIAO[regioes[0]]);
  return Z('PORTUGAL', 'portugal');
}

export const TIPOS_COMUNIDADE = {
  incendio: TIPOS.incendio,
  avisoVermelho: { rotulo: 'AVISO VERMELHO', cor: '#FF4D3D', icone: 'chuva' } as TipoCartaz,
  avisoLaranja: { rotulo: 'AVISO LARANJA', cor: '#FF8A1F', icone: 'chuva' } as TipoCartaz,
  feriado: { rotulo: 'FERIADO', cor: '#4DA3FF', icone: 'calendario' } as TipoCartaz,
};

/** Dia por extenso curto a partir de AAAA-MM-DD (ex.: «SEG 08/12»). */
export function diaCurto(data: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data || '');
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  return `${DIAS[d.getUTCDay()]} ${m[3]}/${m[2]}`;
}

const SILHUETAS_VALIDAS = new Set<string>(['porto', 'lisboa', 'braga', 'coimbra', 'norte', 'centro', 'alentejo', 'algarve', 'acores', 'madeira', 'portugal']);
const MODOS_VALIDOS = new Set<string>(['metro', 'autocarro', 'comboio', 'barco']);
const ICONES_VALIDOS = new Set<string>(Object.keys(CENA_DO_ICONE));
const txt = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').slice(0, max) : '');

/** O que vem guardado numa publicação (ou de fora) só passa se tiver a forma certa; senão null. */
export function cartazValido(x: unknown): DadosCartaz | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, any>;
  const nome = txt(o.zona?.nome, 30).trim();
  const silhueta = String(o.zona?.silhueta || '');
  const rotulo = txt(o.tipo?.rotulo, 24).trim();
  const cor = String(o.tipo?.cor || '');
  const icone = String(o.tipo?.icone || '');
  if (!nome || !SILHUETAS_VALIDAS.has(silhueta) || !rotulo || !/^#[0-9A-Fa-f]{6}$/.test(cor) || !ICONES_VALIDOS.has(icone)) return null;
  const modo = o.modo == null ? null : MODOS_VALIDOS.has(String(o.modo)) ? (o.modo as ModoCartaz) : null;
  const destaque = o.destaque && typeof o.destaque === 'object' && txt(o.destaque.texto, 160).trim()
    ? { etiqueta: txt(o.destaque.etiqueta, 30).trim(), texto: txt(o.destaque.texto, 160).replace(/ {2,}/g, ' ').trim() } : null;
  // o \n do destaque (um troço por linha) foi trocado por espaço acima: repõe-se a partir do original
  if (destaque && typeof o.destaque.texto === 'string' && o.destaque.texto.includes('\n')) {
    destaque.texto = o.destaque.texto.split('\n').slice(0, 2).map((p: string) => txt(p, 80).trim()).join('\n');
  }
  return {
    zona: { nome, silhueta: silhueta as Silhueta }, modo, tipo: { rotulo, cor, icone: icone as IconeCartaz },
    operador: txt(o.operador, 40).trim(), quando: txt(o.quando, 40).trim(), titulo: txt(o.titulo, 160).trim(), destaque,
    ...(txt(o.rodape, 40).trim() ? { rodape: txt(o.rodape, 40).trim() } : {}),
    ...(eCena(o.cena) ? { cena: o.cena } : {}),
    ...(txt(o.grande, 60).trim() ? { grande: txt(o.grande, 60).trim() } : {}),
    ...(typeof o.linha === 'string' ? { linha: txt(o.linha, 120).trim() } : {}),
    ...(/^\d{4}$/.test(String(o.numero || '')) ? { numero: String(o.numero) } : {}),
  };
}

/** Gera a imagem (JPEG) a partir de dados já prontos (publicações da Comunidade), com os textos já traduzidos se vierem. */
export async function gerarCartazDeDados(d: DadosCartaz, textos?: TextosCartaz): Promise<Blob> {
  const [motivo] = await Promise.all([carregarMotivo(d), carregarLetras()]);
  const canvas = document.createElement('canvas');
  canvas.width = LADO;
  canvas.height = LADO;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  desenharCartaz(ctx, d, motivo, textos);
  return await new Promise<Blob>((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error('imagem'))), 'image/jpeg', 0.92));
}
