import { descricaoInteira } from './texto';
// Títulos e descrições (em português) das páginas de linhas, pensados para quem pesquisa no Google.
//
// O que os dados do Search Console mostraram (out/2026): a maior parte das pesquisas é só o número da linha
// («4562», «4725») ou o número com o operador («4562 carris metropolitana»). Por isso o título começa pelo
// número e pelo percurso (o que a pessoa escreveu fica a negrito no Google), e a descrição mostra logo a
// primeira e a última partida e de quanto em quanto tempo passa, que é o que essa pessoa quer saber.
// Funções puras (sem base de dados), testadas em auditoria/titulos-linhas.mjs.

const MAX_TITULO = 65;
// Para não perder o nome do operador (muitas pesquisas são «4562 carris metropolitana»), aceita um
// pouco mais; o Google corta pela largura e o fim do destino é o que menos falta faz
const MAX_TITULO_COM_OPERADOR = 72;
// O Google mostra ~120 a 160 caracteres, mas lê a descrição toda: o que importa vem primeiro e o resto
// (sábados/domingos, paragens) fica para quem tem ecrã maior. Sem limite oficial (Google Search Central).
// O Google mostra ~155 caracteres: a descrição fica inteira dentro disso (nunca cortada com reticências)
const MAX_DESCRICAO = 155;

export interface ResumoDia { partidas: number[] }

export interface DadosTituloLinha {
  codigo: string; // "4562", "Linha Azul", "Linha de Sintra"
  percurso: string; // "Setúbal (ITS) – Vila Nogueira de Azeitão (Escola) via Palmela (Estação)"
  operador: string; // "Carris Metropolitana"
  modo: string; // "Autocarro", "Metro", "Comboio", "Barco", "Elétrico"
  nParagens: number;
  tempoReal: boolean;
  /** Partidas dos dias úteis no primeiro sentido (segundos desde a meia-noite, por ordem) */
  uteis?: number[];
  sabado?: number[];
  domingo?: number[];
  /**
   * O dia que a página resume em «hoje» (primeira, última, intervalo às horas de ponta).
   * A descrição usa este intervalo — o mesmo número do corpo — e não o dos dias úteis quando o dia é outro.
   */
  resumo?: { primeira: number; ultima: number; total: number; intervalo: number | null; tipo: 'uteis' | 'sabado' | 'domingo' };
  /** Há bloco de atrasos medidos: o título prefere "Linha N Porto: horário e atrasos | PAROU" se couber */
  comAtrasos?: boolean;
  /** Cidade curta desse título ("Porto", "Lisboa", "Braga") */
  cidade?: string;
}

const PALAVRA_MODO: Record<string, string> = { Autocarro: 'autocarro', Metro: 'metro', Comboio: 'comboio', Barco: 'barco', 'Elétrico': 'elétrico' };

/** "4562" e "1M" são códigos; "Linha de Sintra" e "Intercidades" são nomes */
export function eCodigo(codigo: string): boolean {
  return /^\d/.test(codigo) || /^[A-Z0-9]{1,4}$/.test(codigo);
}

function limpar(t: string): string {
  // Sem letras nem números (ex.: "-"): não há percurso
  if (!/[\p{L}\d]/u.test(String(t || ''))) return '';
  // Só os traços com espaços (ou travessões) separam origem e destino; "Lisboa-Rossio" fica como está
  return String(t || '').replace(/\s+/g, ' ').replace(/\s+[-–—]\s+|\s*[–—]\s*/g, ' – ').trim();
}
/** Nome curto do operador para o título: "CP – Comboios de Portugal" -> "CP" */
export function operadorCurto(op: string): string {
  return String(op || '').split(/\s+[–—-]\s+/)[0].trim();
}
/** Como a linha aparece no início do título: "4562", "M44", "Linha A", "Linha de Sintra" */
export function inicioTitulo(codigo: string): string {
  const c = String(codigo || '').trim();
  if (/\d/.test(c)) return c;
  if (/^[A-Za-z]{1,3}$/.test(c)) return `Linha ${c}`;
  return c.replace(/^linha\s+/i, 'Linha ');
}
/** Tira " via …", " pela …", " (pela …)" e " por …" do fim do percurso */
export function semVia(p: string): string {
  return limpar(p).replace(/\s*\((?:via|pela|pelo|por)\b[^)]*\)\s*$/i, '').replace(/\s+(?:via|pela|pelo|por)\s+.*$/i, '').trim();
}
/** Tira o que está entre parênteses: "Setúbal (ITS) – Azeitão (Escola)" -> "Setúbal – Azeitão" */
export function semParenteses(p: string): string {
  return semVia(p).replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}

function cortarFrase(t: string, max: number): string {
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).replace(/[\s,;:–-]+\S*$/, '')}…`;
}

/** Título da página de uma linha: número e percurso primeiro, depois "horário" e o operador */
export function tituloLinha(d: DadosTituloLinha): string {
  if (d.comAtrasos) {
    const nome = eCodigo(d.codigo) ? `Linha ${d.codigo}` : inicioTitulo(d.codigo);
    const comCidade = d.cidade ? `${nome} ${d.cidade}: horário e atrasos | PAROU` : '';
    const semCidade = `${nome}: horário e atrasos | PAROU`;
    const escolhido = [comCidade, semCidade].find((c) => c && c.length <= MAX_TITULO);
    if (escolhido) return escolhido;
  }
  const base = inicioTitulo(d.codigo);
  const op = operadorCurto(d.operador);
  const percursos = Array.from(new Set([limpar(d.percurso), semVia(d.percurso), semParenteses(d.percurso)])).filter(Boolean);
  // Percurso igual ao nome (ex.: "Linha Azul"): não repete
  const comPercurso = (p: string) => (p && p.toLowerCase() !== base.toLowerCase() ? `${base} ${p}` : base);
  // O operador só não entra se já fizer parte do nome da linha
  const comOp = (t: string) => (t.toLowerCase().includes(op.toLowerCase()) ? t : `${t} ${op}`);
  const candidatos: Array<[string, number]> = [];
  for (const p of percursos.length ? percursos : ['']) {
    candidatos.push([`${comOp(`${comPercurso(p)}: horário`)} | PAROU`, MAX_TITULO]);
    candidatos.push([comOp(`${comPercurso(p)}: horário`), MAX_TITULO]);
  }
  const curto = percursos[percursos.length - 1] || '';
  candidatos.push([comOp(`${comPercurso(curto)}: horário`), MAX_TITULO_COM_OPERADOR]);
  const bom = candidatos.find(([c, max]) => c.length <= max);
  if (bom) return bom[0];
  // Ainda comprido: operador logo a seguir ao número e o percurso no fim (cortado se for preciso)
  return cortarFrase(`${base} ${op}: horário ${curto}`.trim(), MAX_TITULO_COM_OPERADOR);
}

/** "06:35" a partir de segundos (aceita horas depois da meia-noite: 24:05 -> 00:05) */
export function hhmm(s: number): string {
  const x = ((Math.round(s) % 86400) + 86400) % 86400;
  return `${String(Math.floor(x / 3600)).padStart(2, '0')}:${String(Math.floor((x % 3600) / 60)).padStart(2, '0')}`;
}

/**
 * Intervalo típico (mediana) entre partidas das 7h às 10h, em minutos; null se houver menos de 3.
 * Arredonda ao minuto e junta partidas no mesmo minuto: duas viagens a segundos de distância não são um intervalo de 1 min.
 */
export function intervaloPonta(partidas: number[]): number | null {
  const minutos = Array.from(new Set(
    partidas.filter((x) => x >= 7 * 3600 && x < 10 * 3600).map((x) => Math.round(x / 60)),
  )).sort((a, b) => a - b);
  if (minutos.length < 3) return null;
  const gaps = minutos.slice(1).map((x, i) => x - minutos[i]).filter((g) => g > 0).sort((a, b) => a - b);
  if (!gaps.length) return null;
  return Math.max(1, gaps[Math.floor(gaps.length / 2)]);
}

/** Descrição: primeiro as horas (o que a pessoa procura), depois o resto do que a página tem */
export function descricaoLinha(d: DadosTituloLinha): string {
  const palavra = PALAVRA_MODO[d.modo] || 'transporte';
  const nome = /\d/.test(d.codigo) || /^[A-Za-z]{1,3}$/.test(d.codigo) ? `Linha ${d.codigo}` : d.codigo;
  const dias: string[] = [];
  if (d.sabado && d.sabado.length) dias.push('sábados');
  if (d.domingo && d.domingo.length) dias.push('domingos');
  const pedacos = [...(dias.length ? [`horário de ${dias.join(' e ')}`] : []), d.nParagens ? `${d.nParagens} paragens` : 'paragens'];
  const extras = `${pedacos.join(', ')}${d.tempoReal ? ' e tempo real' : ''}`;
  const u = (d.uteis || []).slice().sort((a, b) => a - b);
  // O número «de N em N min» é o mesmo do corpo da página (o intervalo de hoje). Sem serviço hoje, cai nos dias úteis.
  const rotulo: Record<string, string> = { uteis: 'Dias úteis', sabado: 'Sábados', domingo: 'Domingos e feriados' };
  const fonte = d.resumo && d.resumo.total > 0
    ? { rotulo: rotulo[d.resumo.tipo] || 'Dias úteis', primeira: d.resumo.primeira, ultima: d.resumo.ultima, total: d.resumo.total, intervalo: d.resumo.intervalo }
    : u.length
      ? { rotulo: 'Dias úteis', primeira: u[0], ultima: u[u.length - 1], total: u.length, intervalo: intervaloPonta(u) }
      : null;
  const horas = !fonte
    ? ''
    : fonte.total === 1
      ? `${fonte.rotulo}: uma partida, às ${hhmm(fonte.primeira)}.`
      : `${fonte.rotulo}: 1.º ${palavra} às ${hhmm(fonte.primeira)}, último às ${hhmm(fonte.ultima)}`
        + (fonte.intervalo && fonte.intervalo <= 60 ? `, de ${fonte.intervalo} em ${fonte.intervalo} min na hora de ponta` : `, ${fonte.total} partidas por dia`) + '.';
  // Ordem: horas (o que se procura), a linha e o operador, o percurso e o resto (o fim é o que se corta)
  const montar = (percurso: string, comExtras = true) => {
    const p = percurso && percurso.toLowerCase() !== nome.toLowerCase() ? ` (${percurso})` : '';
    const resto = comExtras ? `: ${extras}.` : '.';
    const frase = horas
      ? `${horas} ${nome} · ${d.operador}${p}${resto}`
      : `Horário da ${nome} · ${d.operador}${p}${resto}`;
    return frase.replace(/\s+/g, ' ').trim();
  };
  // Sem parênteses dentro de parênteses: "(Penafiel (Esc.) – Valongo)" fica "(Penafiel – Valongo)".
  // Se não couber, sai primeiro o percurso e depois o resto, mas a frase fica sempre inteira.
  const percurso = /\(/.test(semVia(d.percurso)) ? semParenteses(d.percurso) : semVia(d.percurso);
  const opcoes = [montar(percurso), montar(semParenteses(d.percurso)), montar(''), montar(percurso, false), montar('', false)];
  return opcoes.find((x) => x.length <= MAX_DESCRICAO) || descricaoInteira(opcoes[opcoes.length - 1], MAX_DESCRICAO);
}
