// Textos das publicações automáticas da Comunidade (avisos importantes). Sem base de dados nem datas aqui,
// para poderem ser testados à parte. Escrevem-se na voz do Criador: diretos, em português de Portugal, sem alarmismo
// e sem inventar nada — só o que a fonte oficial (Proteção Civil, IPMA, operadores) diz, mais dicas de segurança conhecidas.
import { TIPOS_COMUNIDADE, cenaDoTempo, diaCurto, zonaDosLugares, type DadosCartaz } from '../../utils/cartazAviso';
import type { Festa } from '../../utils/festas';

export const MAX_TITULO = 90;
export const MAX_TEXTO = 600;

export interface PostAviso {
  titulo: string;
  texto: string;
  /** Imagem da PAROU (public/avisos/<categoria>.jpg): fica para quem não consegue desenhar a imagem própria */
  imagem: string;
  /** Imagem própria do aviso (zona, tipo, datas), desenhada no telemóvel de quem vê */
  cartaz?: DadosCartaz;
}

const semAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function cortar(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  const corte = texto.slice(0, max - 1);
  const ultimo = Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('\n'));
  return `${(ultimo > max * 0.6 ? corte.slice(0, ultimo + 1) : corte).trimEnd()}${ultimo > max * 0.6 ? '' : '…'}`;
}

function juntar(nomes: string[]): string {
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}` : nomes[0] || '';
}

// ------------------------------------------------------------------ incêndios
export interface IncendioGrave {
  concelho: string;
  distrito: string;
  humanos: number;
  terrestres: number;
  aereos: number;
}

const DICAS_INCENDIO =
  'Se estás perto: liga 112 se vires fumo ou chamas e segue sempre as indicações das autoridades. Sai da zona se to pedirem, não tentes combater o fogo e deixa as estradas livres para os meios de socorro. Não vás ver o fogo. Em casa, fecha portas e janelas por causa do fumo.';

export function postIncendios(lista: IncendioGrave[]): PostAviso {
  const ordenados = [...lista].sort((a, b) => b.humanos - a.humanos).slice(0, 3);
  const meios = (i: IncendioGrave) =>
    `${i.humanos} operacionais${i.terrestres ? `, ${i.terrestres} veículos` : ''}${i.aereos ? ` e ${i.aereos} meios aéreos` : ''}`;
  let titulo: string;
  let abertura: string;
  if (ordenados.length === 1) {
    const i = ordenados[0];
    titulo = `Incêndio grave · ${i.concelho}`;
    abertura = `Incêndio com muitos meios no terreno em ${i.concelho}${i.distrito && i.distrito !== i.concelho ? ` (${i.distrito})` : ''}: ${meios(i)} (Proteção Civil / Fogos.pt).`;
  } else {
    titulo = `Incêndios graves · ${juntar(ordenados.map((i) => i.concelho))}`;
    abertura = `Incêndios com muitos meios no terreno (Proteção Civil / Fogos.pt):\n${ordenados.map((i) => `• ${i.concelho}: ${meios(i)}`).join('\n')}`;
  }
  const texto = `${abertura}\n\n${DICAS_INCENDIO}\n\nPartilha com quem esteja na zona. O mapa em direto está na PAROU.`;
  const top = ordenados[0];
  const cartaz: DadosCartaz = {
    // um incêndio: o nome do concelho em grande (é o que interessa a quem lá vive), com o desenho da região do distrito
    zona: ordenados.length === 1 && top.concelho
      ? { nome: top.concelho.toUpperCase().slice(0, 30), silhueta: zonaDosLugares([top.distrito || top.concelho]).silhueta }
      : zonaDosLugares(ordenados.map((i) => i.distrito || i.concelho).filter(Boolean)),
    modo: null, tipo: TIPOS_COMUNIDADE.incendio,
    operador: 'PROTEÇÃO CIVIL', quando: 'EM CURSO', titulo: cortar(titulo, MAX_TITULO).replace(' · ', ' em '), cena: 'incendio', grande: 'Incêndio', linha: ordenados.map((i) => i.concelho).filter(Boolean).join(', ').slice(0, 110),
    destaque: top ? { etiqueta: 'MEIOS NO TERRENO', texto: `${top.humanos} operacionais${top.aereos ? ` · ${top.aereos} meios aéreos` : ''}` } : null,
  };
  return { titulo: cortar(titulo, MAX_TITULO), texto: cortar(texto, MAX_TEXTO), imagem: '/avisos/incendio.jpg', cartaz };
}

// ------------------------------------------------------------------ aviso vermelho (IPMA)
const DICAS_TEMPO: Array<[RegExp, string]> = [
  [/vento/, 'Afasta-te de árvores, andaimes e telhados soltos e recolhe o que possa voar.'],
  [/precipita|chuva/, 'Evita zonas baixas e passagens inundadas, a pé ou de carro, e não estaciones junto a ribeiras.'],
  [/trovoada/, 'Abriga-te dentro de edifícios e afasta-te de árvores isoladas e de zonas abertas.'],
  [/quente|calor/, 'Bebe água com frequência, evita esforços nas horas de mais calor e nunca deixes pessoas ou animais dentro do carro.'],
  [/frio/, 'Agasalha-te bem e cuida de quem é mais vulnerável, em especial idosos e crianças.'],
  [/neve/, 'Evita estradas de montanha; se tiveres mesmo de ir, leva correntes e agasalhos.'],
  [/nevoeiro/, 'Reduz a velocidade, usa as luzes de nevoeiro e aumenta a distância de segurança.'],
  [/agita|maritima/, 'Afasta-te da costa, de molhes e de arribas, e não vás para o mar.'],
];

export function dicasTempo(tipos: string[]): string[] {
  const dicas: string[] = [];
  for (const [re, dica] of DICAS_TEMPO) if (tipos.some((t) => re.test(semAcentos(t))) && !dicas.includes(dica)) dicas.push(dica);
  return dicas;
}

export function postAvisoVermelho(o: { distritos: string[]; tipos: string[]; quando?: string }): PostAviso {
  return postAvisosTempo({ vermelhos: o.distritos, laranjas: [], tipos: o.tipos, quando: o.quando });
}

export type NivelAvisoTempo = 'orange' | 'red';

export interface AvisosTempoPost {
  vermelhos: string[];
  laranjas: string[];
  tipos: string[];
  quando?: string;
  /** Actualização de um post já publicado (agravamento do mesmo episódio) */
  atualizacao?: boolean;
}

/** Nomes das ilhas em globo só entram se não houver já a zona concreta (Funchal, costa norte…). */
export function zonasDoAvisoTempo(distritos: string[]): string[] {
  const unicos = Array.from(new Set(distritos.filter(Boolean)));
  const temMadeira = unicos.some((d) => /madeira|funchal|porto santo/i.test(d) && d !== 'Madeira');
  const temAcores = unicos.some((d) => /açores|acores|ponta delgada|angra|horta|flores/i.test(d) && d !== 'Açores');
  return unicos.filter((d) => !(d === 'Madeira' && temMadeira) && !(d === 'Açores' && temAcores));
}

function listaZonas(nomes: string[]): string {
  if (!nomes.length) return 'Portugal';
  if (nomes.length > 8) return `${nomes.slice(0, 5).join(', ')} e mais ${nomes.length - 5} distritos`;
  return juntar(nomes);
}

function tituloZonas(nomes: string[]): string {
  if (!nomes.length) return 'Portugal';
  if (nomes.length > 3) return `${nomes.slice(0, 3).join(', ')}…`;
  return nomes.join(', ');
}

/** Um único post para todos os avisos laranja e vermelhos do mesmo episódio. */
export function postAvisosTempo(o: AvisosTempoPost): PostAviso {
  const vermelhos = zonasDoAvisoTempo(o.vermelhos);
  const laranjas = zonasDoAvisoTempo(o.laranjas).filter((d) => !vermelhos.includes(d));
  const tipos = Array.from(new Set(o.tipos.filter(Boolean)));
  const tiposTxt = tipos.map((t) => t.toLowerCase()).join(', ');
  const nivelMax: NivelAvisoTempo = vermelhos.length ? 'red' : 'orange';
  const zonasTitulo = vermelhos.length ? vermelhos : laranjas;
  const dicas = dicasTempo(tipos).slice(0, 3).join(' ');
  const quando = o.quando ? ` ${o.quando.charAt(0).toUpperCase()}${o.quando.slice(1)}.` : '';

  let abertura: string;
  if (vermelhos.length && laranjas.length) {
    abertura = `O IPMA tem aviso vermelho, o nível mais grave, para ${listaZonas(vermelhos)}${tiposTxt ? ` (${tiposTxt})` : ''}, e aviso laranja para ${listaZonas(laranjas)}.${quando}`;
  } else if (vermelhos.length) {
    abertura = `O IPMA emitiu aviso vermelho, o nível mais grave, para ${listaZonas(vermelhos)}${tiposTxt ? `: ${tiposTxt}` : ''}.${quando}`;
  } else {
    abertura = `O IPMA emitiu aviso laranja para ${listaZonas(laranjas)}${tiposTxt ? `: ${tiposTxt}` : ''}.${quando}`;
  }

  const texto = [
    o.atualizacao ? `Atualização dos avisos do IPMA. ${abertura}` : abertura,
    `${dicas ? `${dicas} ` : ''}Os transportes podem ter atrasos, supressões ou percursos alterados. Confirma a tua linha na PAROU antes de saíres. Em emergência, liga 112.`,
    'Se puderes, evita deslocações que não sejam precisas. Os avisos em vigor estão nos Alertas.',
  ].join('\n\n');

  const prefixo = o.atualizacao ? 'Atualização · ' : '';
  const tituloBase = nivelMax === 'red' && laranjas.length
    ? `Avisos do IPMA · ${tituloZonas(zonasTitulo)}`
    : nivelMax === 'red'
      ? `Aviso vermelho do IPMA · ${tituloZonas(zonasTitulo)}`
      : `Aviso laranja do IPMA · ${tituloZonas(zonasTitulo)}`;

  const cartaz: DadosCartaz = {
    zona: zonaDosLugares([...vermelhos, ...laranjas]), modo: null,
    tipo: nivelMax === 'red' ? TIPOS_COMUNIDADE.avisoVermelho : TIPOS_COMUNIDADE.avisoLaranja,
    operador: 'IPMA',
    quando: (o.quando || '').toUpperCase().slice(0, 40),
    titulo: tituloZonas(zonasTitulo),
    destaque: null, cena: cenaDoTempo(tipos.join(' ')), grande: nivelMax === 'red' ? 'Aviso vermelho' : 'Aviso laranja',
    linha: [tipos.slice(0, 2).map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()).join(' · '), tituloZonas(zonasTitulo)].filter(Boolean).join('. ').slice(0, 118),
  };
  return { titulo: cortar(`${prefixo}${tituloBase}`, MAX_TITULO), texto: cortar(texto, MAX_TEXTO), imagem: '/avisos/tempo.jpg', cartaz };
}

// ------------------------------------------------------------------ greves
export function postGreve(o: { titulo: string; corpo: string; cartaz?: DadosCartaz }): PostAviso {
  const corpo = o.corpo.replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').replace(/\s·\s([^·]+)$/, ' ($1)');
  const texto = `${corpo}.\n\nSe vais precisar deste transporte, confirma o estado da tua linha na PAROU antes de saíres de casa e vê as alternativas. Os horários e os avisos dos operadores estão na página de greves.`;
  return { titulo: cortar(o.titulo, MAX_TITULO), texto: cortar(texto, MAX_TEXTO), imagem: '/avisos/greve.jpg', ...(o.cartaz ? { cartaz: o.cartaz } : {}) };
}

const PORTUGAL = { nome: 'PORTUGAL', silhueta: 'portugal' as const };

/** Na véspera de uma greve já anunciada há dias: volta a lembrar */
export function postLembreteGreve(o: { operador: string; corpo: string; cartaz?: DadosCartaz }): PostAviso {
  const p = postGreve({ titulo: `Amanhã há greve · ${o.operador}`, corpo: o.corpo, cartaz: o.cartaz });
  return { ...p, ...(p.cartaz ? { cartaz: { ...p.cartaz, grande: 'Amanhã há greve', linha: o.operador, destaque: p.cartaz.destaque } } : {}) };
}

/** Interrupção ou avaria grave de um operador grande, agora ou nas próximas horas */
export function postPerturbacao(o: { titulo: string; corpo: string; cartaz?: DadosCartaz }): PostAviso {
  const corpo = o.corpo.replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').replace(/\s·\s([^·]+)$/, ' ($1)');
  return {
    titulo: cortar(`Serviço com problemas · ${o.titulo}`, MAX_TITULO),
    texto: cortar(`${corpo}.\n\nConfirma a tua linha na PAROU antes de saíres. Vê os pormenores nos Alertas.`, MAX_TEXTO),
    imagem: '/avisos/interrupcao.jpg', ...(o.cartaz ? { cartaz: o.cartaz } : {}),
  };
}

// ------------------------------------------------------------------ mudanças de horários e percursos (resumo do dia)
export interface Mudanca { operador: string; titulo: string }
/** As que cabem na publicação (até 6): primeiro uma de cada operador, depois as que faltarem */
export function escolherMudancas<T extends Mudanca>(lista: T[]): T[] {
  const vistos = new Set<string>();
  const primeiras = lista.filter((m) => !vistos.has(m.operador) && vistos.add(m.operador));
  const escolhidas: T[] = [];
  let usados = 0;
  for (const m of [...primeiras, ...lista.filter((x) => !primeiras.includes(x))]) {
    const n = m.operador.length + m.titulo.length + 5;
    if (escolhidas.length === 6) break;
    if (usados + n > 440) continue;
    escolhidas.push(m); usados += n;
  }
  return escolhidas;
}
export function postMudancas(todas: Mudanca[], natal: boolean): PostAviso {
  const lista = escolherMudancas(todas);
  const linhas = lista.map((m) => `• ${m.operador}: ${m.titulo}`);
  const ops = Array.from(new Set(lista.map((m) => m.operador)));
  const titulo = natal ? 'Natal e Ano Novo: o que muda nos transportes' : 'O que muda nos transportes';
  return {
    titulo, texto: cortar(`${linhas.join('\n')}\n\nConfirma a tua linha na PAROU antes de saíres. Vê os pormenores nos Alertas.`, MAX_TEXTO), imagem: '/avisos/horario.jpg',
    cartaz: { zona: PORTUGAL, modo: null, tipo: { rotulo: 'HORÁRIOS', cor: '#4DA3FF', icone: 'calendario' }, operador: '', quando: '', titulo, destaque: null, cena: natal ? 'vespera' : 'horario', grande: 'O que muda', linha: ops.slice(0, 5).join(', ').slice(0, 110) },
  };
}

// ------------------------------------------------------------------ linhas e operadores novos (comparados com os horários de ontem)
export function postLinhasNovas(o: { operador: string; linhas: Array<{ numero: string; nome: string }>; operadorNovo: boolean }): PostAviso {
  const n = o.linhas.length;
  const mostrar = o.linhas.slice(0, 6).map((l) => `• ${[l.numero, l.nome].filter(Boolean).join(': ')}`.slice(0, 90));
  const titulo = o.operadorNovo ? `Operador novo na PAROU · ${o.operador}` : n === 1 ? `Linha nova · ${o.operador}` : `Linhas novas · ${o.operador}`;
  return {
    titulo: cortar(titulo, MAX_TITULO),
    texto: cortar(`${mostrar.join('\n')}${n > 6 ? `\ne mais ${n - 6}` : ''}\n\nJá podes ver o percurso, as paragens e os horários na PAROU.`, MAX_TEXTO), imagem: '/avisos/info.jpg',
    cartaz: { zona: PORTUGAL, modo: null, tipo: { rotulo: 'LINHA NOVA', cor: '#FF6B1A', icone: 'mais' }, operador: '', quando: '', titulo, destaque: null, cena: 'linha-nova',
      grande: o.operadorNovo ? 'Operador novo' : n === 1 ? 'Linha nova' : 'Linhas novas', linha: `${o.operador}${o.operadorNovo ? '' : `: ${o.linhas.slice(0, 8).map((l) => l.numero || l.nome).join(', ')}`}`.slice(0, 110) },
  };
}

// ------------------------------------------------------------------ feriados
export function postFeriado(o: { nome: string; diaSemana: string; data?: string }): PostAviso {
  const texto = `Amanhã, ${o.diaSemana}, é feriado nacional (${o.nome}).\n\nOs transportes costumam seguir o horário de domingos e feriados, por isso confirma a tua linha na PAROU antes de saíres: os horários seguem os dados oficiais de cada operador. Se houver greves ou alterações, vão aparecer nos Alertas.\n\nBom feriado!`;
  const cartaz: DadosCartaz = {
    zona: { nome: 'PORTUGAL', silhueta: 'portugal' }, modo: null, tipo: TIPOS_COMUNIDADE.feriado, operador: 'FERIADO NACIONAL',
    quando: o.data ? diaCurto(o.data) : '', titulo: o.nome, destaque: null, cena: 'feriado', grande: 'Amanhã é feriado', linha: `${o.nome}. Horário de domingos e feriados.`,
  };
  return { titulo: cortar(`Amanhã é feriado · ${o.nome}`, MAX_TITULO), texto: cortar(texto, MAX_TEXTO), imagem: '/avisos/horario.jpg', cartaz };
}

// ------------------------------------------------------------------ festas e épocas do ano (textos em src/utils/festas.ts)
export function postFesta(f: Pick<Festa, 'titulo' | 'texto' | 'cartaz'>): PostAviso {
  return { titulo: cortar(f.titulo, MAX_TITULO), texto: cortar(f.texto, MAX_TEXTO), imagem: '/avisos/evento.jpg', cartaz: f.cartaz };
}
