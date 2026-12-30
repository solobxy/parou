// Decide, sem base de dados e sem relógio próprio, que avisos graves a Comunidade deve publicar agora.
// Fica à parte de avisos.ts para se poder testar com dados inventados. Regras (pedidas pelo Criador):
//   • incêndios gravíssimos e avisos laranja/vermelhos do IPMA: a qualquer hora, com dicas de segurança;
//   • avisos do IPMA: um único post consolidado por episódio; agravamentos atualizam esse post;
//   • greves (com um lembrete na véspera), interrupções graves, resumo diário das mudanças de horário e percurso, linhas e
//     operadores novos e feriados nacionais: só de dia, com intervalo entre posts e um máximo por dia;
//   • festas e épocas do ano (Natal, Páscoa, 25 de Abril, Santos Populares…, ver src/utils/festas.ts): uma vez por ano,
//     na janela de horas de cada uma, com imagem própria; depois das greves e antes do «Amanhã é feriado».
import type { PostAviso, IncendioGrave } from './avisosTextos';
import { escolherMudancas, postIncendios, postAvisosTempo, postGreve, postFeriado, postFesta, postLembreteGreve, postLinhasNovas, postMudancas, postPerturbacao, zonasDoAvisoTempo } from './avisosTextos';
import type { LinhasNovas } from './linhasNovas';
import type { Festa } from '../../utils/festas';
import { chaveIpmaEstavel, type EstadoTempoEvento, type NivelTempo } from './avisosTempoEstado';

export interface CandidatoLike {
  id: string;
  grupo?: string;
  pausaHoras?: number;
  titulo: string;
  corpo: string;
  distritos: string[];
  urgente: boolean;
  categoria?: string;
  /** Primeiro dia da greve (aaaa-mm-dd) */
  dia?: string;
  /** Imagem própria do aviso (dados para desenhar) */
  cartaz?: import('../../utils/cartazAviso').DadosCartaz;
}

export interface IncidenteLike {
  id: string;
  tipo: string;
  concelho: string;
  local: string;
  distrito: string;
  aAcalmar: boolean;
  importante: boolean;
  meios: { humanos: number; terrestres: number; aereos: number };
}

export interface FeriadoLike {
  data: string;
  nome: string;
  diaSemana: string;
  emDias: number;
}

/** Mudança anunciada por um operador (horário, percurso, paragem fechada…) */
export interface MudancaLike { id: string; operador: string; titulo: string; natal: boolean; inicioMs: number; peso?: number }

export interface EstadoAvisos {
  agoraMs: number;
  /** Dia de amanhã em Lisboa (aaaa-mm-dd), para o lembrete da véspera das greves */
  amanha?: string;
  /** Hora em Lisboa (0–23) */
  hora: number;
  jaPublicados: Set<string>;
  /** Último post de cada grupo (ms) */
  ultimoPorGrupo: Map<string, number>;
  naoUrgentes24h: number;
  ultimoNaoUrgenteMs: number;
  fogos24h: number;
  ultimoFogoMs: number;
  /** Episódio IPMA em curso (persistido). Sem isto, reconstrói-se a partir dos ids já publicados. */
  tempo?: EstadoTempoEvento | null;
  ultimoTempoMs?: number;
  publicacaoTempoId?: string | null;
}

export type TipoProposta = 'fogo' | 'tempo' | 'greve' | 'lembrete' | 'perturbacao' | 'mudancas' | 'linhas' | 'feriado' | 'festa';

export interface SnapshotTempo {
  nivelMax: NivelTempo;
  chaves: string[];
  distritos: string[];
  tipos: string[];
  vermelhos: string[];
  laranjas: string[];
}

export interface Proposta {
  tipo: TipoProposta;
  urgente: boolean;
  /** Tudo o que este post cobre (para não voltar a publicar) */
  ids: Array<{ id: string; grupo: string }>;
  post: PostAviso;
  /** Se existir, actualiza este post em vez de criar outro */
  atualizarPublicacaoId?: string;
  tempoSnapshot?: SnapshotTempo;
}

export const LIMITES = {
  /** Meios mínimos para um incêndio ser "gravíssimo" */
  FOGO_OPERACIONAIS: 300,
  FOGO_OPERACIONAIS_COM_AEREOS: 200,
  FOGO_AEREOS: 2,
  FOGO_INTERVALO_MS: 90 * 60_000,
  FOGO_MAX_24H: 4,
  NAO_URGENTE_INTERVALO_MS: 45 * 60_000,
  NAO_URGENTE_MAX_24H: 6,
  DIA_INICIO: 8,
  DIA_FIM: 23,
  /** Resumo das mudanças de horário e percurso: uma vez por dia, ao fim da tarde */
  MUDANCAS_DE: 17,
  MUDANCAS_ATE: 22,
  MUDANCAS_INTERVALO_MS: 20 * 3600_000,
  FERIADO_DE: 16,
  FERIADO_ATE: 22,
  /** Sem avisos laranja/vermelhos durante este tempo, o episódio dá-se por terminado */
  TEMPO_FIM_EPISODIO_MS: 6 * 3600_000,
  /** Novo post de um episódio novo: espera se o anterior ainda é recente */
  TEMPO_COOLDOWN_MS: 6 * 3600_000,
  /** Sem post activo para actualizar, no máximo um post de agravamento após este intervalo */
  TEMPO_UPDATE_COOLDOWN_MS: 3 * 3600_000,
};

const HORA = 3600_000;

/** Distritos com muita gente nos transportes: um aviso vermelho novo aqui é agravamento. */
export const DISTRITOS_MAIORES = new Set([
  'Lisboa', 'Porto', 'Setúbal', 'Braga', 'Faro', 'Coimbra', 'Aveiro', 'Funchal', 'Ponta Delgada',
  'Madeira (costa sul)', 'Madeira (costa norte)', 'Açores (grupo oriental)',
]);

export function incendioGravissimo(i: IncidenteLike): boolean {
  if (i.tipo !== 'incendio' || i.aAcalmar || !i.distrito) return false;
  const m = i.meios;
  return m.humanos >= LIMITES.FOGO_OPERACIONAIS || (i.importante && m.humanos >= LIMITES.FOGO_OPERACIONAIS_COM_AEREOS && m.aereos >= LIMITES.FOGO_AEREOS);
}

interface AvisoTempoCandidato {
  chave: string;
  nivel: NivelTempo;
  distritos: string[];
  tipos: string[];
  quando?: string;
  idOriginal: string;
  grupo: string;
}

export function avisoTempoDeCandidato(c: CandidatoLike): AvisoTempoCandidato | null {
  if (!c.id.startsWith('ipma:')) return null;
  const chaveGrupo = chaveIpmaEstavel(c.grupo || '') || chaveIpmaEstavel(c.id);
  let nivel: NivelTempo | null = chaveGrupo?.endsWith(':red') ? 'red' : chaveGrupo?.endsWith(':orange') ? 'orange' : null;
  if (!nivel) {
    if (c.urgente || /vermelho/i.test(c.titulo)) nivel = 'red';
    else if (/laranja/i.test(c.titulo)) nivel = 'orange';
  }
  if (!nivel) return null;
  const area = (chaveGrupo || '').split(':')[1] || c.distritos[0] || 'PT';
  const [tiposTxt, ...resto] = String(c.corpo || '').split(' · ');
  return {
    chave: `ipma:${area}:${nivel}`,
    nivel,
    distritos: zonasDoAvisoTempo(c.distritos),
    tipos: (tiposTxt || '').split(', ').map((t) => t.trim()).filter(Boolean),
    quando: resto.join(' · ') || undefined,
    idOriginal: c.id,
    grupo: c.grupo || `ipma:${area}:${nivel}`,
  };
}

export function snapshotDosAvisos(avisos: AvisoTempoCandidato[]): SnapshotTempo | null {
  if (!avisos.length) return null;
  const vermelhos = zonasDoAvisoTempo(avisos.filter((a) => a.nivel === 'red').flatMap((a) => a.distritos));
  const laranjas = zonasDoAvisoTempo(avisos.filter((a) => a.nivel === 'orange').flatMap((a) => a.distritos)).filter((d) => !vermelhos.includes(d));
  return {
    nivelMax: vermelhos.length ? 'red' : 'orange',
    chaves: Array.from(new Set(avisos.map((a) => a.chave))).sort(),
    distritos: Array.from(new Set([...vermelhos, ...laranjas])),
    tipos: Array.from(new Set(avisos.flatMap((a) => a.tipos))).sort(),
    vermelhos,
    laranjas,
  };
}

function mesmoConjunto(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

/** Mudança de timestamps ou de texto de janela não conta: só distrito, nível e fenómeno. */
export function conteudoTempoIgual(a: SnapshotTempo, b: Pick<EstadoTempoEvento, 'chaves' | 'tipos' | 'nivelMax' | 'distritos'>): boolean {
  if (a.nivelMax !== b.nivelMax || !mesmoConjunto(a.chaves, b.chaves)) return false;
  // Estado recuperado de ids antigos ainda não tem fenómenos nem distritos: as chaves chegam.
  if (!b.tipos.length && !b.distritos.length) return true;
  return mesmoConjunto(a.tipos, b.tipos);
}

export function agravamentoMaterial(atual: SnapshotTempo, anterior: Pick<EstadoTempoEvento, 'chaves' | 'nivelMax' | 'distritos' | 'tipos'>): boolean {
  if (anterior.nivelMax !== 'red' && atual.nivelMax === 'red') return true;
  const chavesAntes = new Set(anterior.chaves);
  const vermelhosNovos = atual.chaves.filter((c) => c.endsWith(':red') && !chavesAntes.has(c));
  if (vermelhosNovos.length) return true;
  const distritosAntes = new Set(anterior.distritos);
  if (anterior.distritos.length && atual.vermelhos.some((d) => DISTRITOS_MAIORES.has(d) && !distritosAntes.has(d))) return true;
  const tiposAntes = new Set(anterior.tipos.map((t) => t.toLowerCase()));
  if (anterior.tipos.length && atual.nivelMax === 'red' && atual.tipos.some((t) => !tiposAntes.has(t.toLowerCase()))) return true;
  return false;
}

function idsDoSnapshot(avisos: AvisoTempoCandidato[]): Array<{ id: string; grupo: string }> {
  const ids: Array<{ id: string; grupo: string }> = [{ id: 'tempo:evento', grupo: 'tempo' }];
  const vistos = new Set<string>(['tempo:evento']);
  for (const a of avisos) {
    if (!vistos.has(a.chave)) { ids.push({ id: a.chave, grupo: 'tempo' }); vistos.add(a.chave); }
    if (!vistos.has(a.idOriginal)) { ids.push({ id: a.idOriginal, grupo: a.grupo }); vistos.add(a.idOriginal); }
  }
  return ids;
}

function quandoComum(avisos: AvisoTempoCandidato[]): string | undefined {
  const q = new Set(avisos.map((a) => a.quando).filter(Boolean) as string[]);
  return q.size === 1 ? Array.from(q)[0] : undefined;
}

function estadoTempoDe(s: EstadoAvisos): EstadoTempoEvento | null {
  if (s.tempo) return s.tempo;
  const chaves = new Set<string>();
  for (const id of s.jaPublicados) {
    const c = chaveIpmaEstavel(id);
    if (c) chaves.add(c);
  }
  const ultimo = s.ultimoTempoMs || s.ultimoPorGrupo.get('tempo') || 0;
  if (!chaves.size && !ultimo) return null;
  return {
    publicacaoId: s.publicacaoTempoId || null,
    ultimoMs: ultimo,
    nivelMax: [...chaves].some((c) => c.endsWith(':red')) ? 'red' : chaves.size ? 'orange' : null,
    chaves: [...chaves],
    distritos: [],
    tipos: [],
    ativo: ultimo > 0 && s.agoraMs - ultimo < 24 * HORA,
  };
}

function propostaTempo(
  avisos: AvisoTempoCandidato[],
  snap: SnapshotTempo,
  atualizacao: boolean,
  publicacaoId?: string | null,
): Proposta {
  return {
    tipo: 'tempo',
    urgente: snap.nivelMax === 'red',
    ids: idsDoSnapshot(avisos),
    atualizarPublicacaoId: publicacaoId || undefined,
    tempoSnapshot: snap,
    post: postAvisosTempo({
      vermelhos: snap.vermelhos,
      laranjas: snap.laranjas,
      tipos: snap.tipos,
      quando: quandoComum(avisos),
      atualizacao,
    }),
  };
}

export function decidirAvisos(
  e: { candidatos: CandidatoLike[]; incidentes: IncidenteLike[]; feriados: FeriadoLike[]; festas?: Festa[]; mudancas?: MudancaLike[]; linhasNovas?: LinhasNovas[] },
  s: EstadoAvisos,
): Proposta[] {
  const propostas: Proposta[] = [];
  const novo = (c: CandidatoLike) => {
    if (s.jaPublicados.has(c.id)) return false;
    const ultimo = c.grupo ? s.ultimoPorGrupo.get(c.grupo) : undefined;
    return !(ultimo && s.agoraMs - ultimo < (c.pausaHoras || 0) * HORA);
  };
  const grupoDe = (c: CandidatoLike) => c.grupo || c.id;

  // 1. Incêndios gravíssimos (a qualquer hora, com um intervalo e um máximo por dia)
  const graves = e.incidentes.filter((i) => incendioGravissimo(i) && !s.jaPublicados.has(`fogo:${i.id}`));
  if (graves.length && s.agoraMs - s.ultimoFogoMs >= LIMITES.FOGO_INTERVALO_MS && s.fogos24h < LIMITES.FOGO_MAX_24H) {
    const top = [...graves].sort((a, b) => b.meios.humanos - a.meios.humanos).slice(0, 3);
    const lista: IncendioGrave[] = top.map((i) => ({
      concelho: i.concelho || i.local, distrito: i.distrito, humanos: i.meios.humanos, terrestres: i.meios.terrestres, aereos: i.meios.aereos,
    }));
    propostas.push({ tipo: 'fogo', urgente: true, ids: top.map((i) => ({ id: `fogo:${i.id}`, grupo: 'fogo' })), post: postIncendios(lista) });
  }

  // 2. Avisos laranja e vermelhos do IPMA: um post por episódio, sem repetir timestamps
  const avisosTempo = e.candidatos.map(avisoTempoDeCandidato).filter((a): a is AvisoTempoCandidato => Boolean(a));
  const snap = snapshotDosAvisos(avisosTempo);
  const anterior = estadoTempoDe(s);
  if (snap) {
    const episodioAberto = Boolean(anterior && (anterior.ativo || (anterior.ultimoMs > 0 && s.agoraMs - anterior.ultimoMs < LIMITES.TEMPO_FIM_EPISODIO_MS)));
    const postActivo = anterior?.publicacaoId || s.publicacaoTempoId || null;
    if (!anterior || !episodioAberto) {
      const emCooldown = Boolean(anterior && anterior.ultimoMs > 0 && s.agoraMs - anterior.ultimoMs < LIMITES.TEMPO_COOLDOWN_MS);
      if (!emCooldown) propostas.push(propostaTempo(avisosTempo, snap, false));
      else if (anterior && postActivo && !conteudoTempoIgual(snap, anterior)) propostas.push(propostaTempo(avisosTempo, snap, true, postActivo));
    } else if (!conteudoTempoIgual(snap, anterior)) {
      const grave = agravamentoMaterial(snap, anterior);
      if (postActivo) {
        propostas.push(propostaTempo(avisosTempo, snap, grave, postActivo));
      } else if (grave && s.agoraMs - (anterior.ultimoMs || 0) >= LIMITES.TEMPO_UPDATE_COOLDOWN_MS) {
        propostas.push(propostaTempo(avisosTempo, snap, true));
      }
      // Sem post para actualizar e sem agravamento (ou ainda em cooldown): não se cria outro post.
    }
  }

  // 3. Greves e feriados: só de dia, um por passagem, com intervalo e máximo por dia
  const podeNaoUrgente = s.naoUrgentes24h < LIMITES.NAO_URGENTE_MAX_24H && s.agoraMs - s.ultimoNaoUrgenteMs >= LIMITES.NAO_URGENTE_INTERVALO_MS;
  if (podeNaoUrgente) {
    const dia = s.hora >= LIMITES.DIA_INICIO && s.hora < LIMITES.DIA_FIM;
    // a mesma greve chega primeiro pelas notícias e depois pelo operador, com outro id: vale o operador e o dia em que começa
    const chaveGreve = (c: CandidatoLike) => (c.dia ? `greve-dia:${grupoDe(c)}:${c.dia}` : '');
    const greves = e.candidatos.filter((c) => c.id.startsWith('oficial:') && c.categoria === 'greve');
    const greve = dia ? greves.find((c) => novo(c) && !(chaveGreve(c) && s.jaPublicados.has(chaveGreve(c)))) : undefined;
    // lembrete na véspera, se a publicação da greve já tem mais de um dia e meio
    const lembrete = !greve && s.amanha && s.hora >= 17 && s.hora < 22
      ? greves.find((c) => c.dia === s.amanha && !s.jaPublicados.has(`lembrete:${chaveGreve(c)}`) && s.agoraMs - (s.ultimoPorGrupo.get(grupoDe(c)) || s.agoraMs) > 36 * HORA) : undefined;
    const problema = !greve && dia ? e.candidatos.find((c) => c.id.startsWith('oficial:') && c.categoria !== 'greve' && novo(c)) : undefined;
    const festa = greve || problema ? undefined : (e.festas || []).find((f) => s.hora >= f.janela[0] && s.hora < f.janela[1] && !s.jaPublicados.has(`festa:${f.id}`));
    const mudancasNovas = (e.mudancas || []).filter((m) => !s.jaPublicados.has(`mud:${m.id}`));
    const paraMostrar = mudancasNovas.filter((m) => m.inicioMs - s.agoraMs < 14 * 24 * HORA && s.agoraMs - m.inicioMs < 4 * 24 * HORA);
    const natal = paraMostrar.some((m) => m.natal);
    const haMudancas = s.hora >= LIMITES.MUDANCAS_DE && s.hora < LIMITES.MUDANCAS_ATE && paraMostrar.length >= 2 && (natal || paraMostrar.length >= 4 || paraMostrar.some((m) => (m.peso ?? 5) >= 5))
      && s.agoraMs - (s.ultimoPorGrupo.get('mudancas') || 0) >= LIMITES.MUDANCAS_INTERVALO_MS;
    const linhas = dia && s.hora >= 10 ? (e.linhasNovas || []).find((l) => !s.jaPublicados.has(`linhas:${l.id}`)) : undefined;
    const base = (c: CandidatoLike) => ({ titulo: c.titulo, corpo: c.corpo, cartaz: c.cartaz });
    if (greve) {
      propostas.push({ tipo: 'greve', urgente: false, ids: [{ id: greve.id, grupo: grupoDe(greve) }, ...(chaveGreve(greve) ? [{ id: chaveGreve(greve), grupo: grupoDe(greve) }] : [])], post: postGreve(base(greve)) });
    } else if (problema) {
      propostas.push({ tipo: 'perturbacao', urgente: false, ids: [{ id: problema.id, grupo: grupoDe(problema) }], post: postPerturbacao(base(problema)) });
    } else if (festa) {
      propostas.push({
        tipo: 'festa', urgente: false,
        ids: [{ id: `festa:${festa.id}`, grupo: 'festa' }, ...(festa.cobreFeriado ? [{ id: `feriado:${festa.cobreFeriado}`, grupo: 'feriado' }] : [])],
        post: postFesta(festa),
      });
    } else if (lembrete) {
      propostas.push({ tipo: 'lembrete', urgente: false, ids: [{ id: `lembrete:${chaveGreve(lembrete)}`, grupo: 'lembrete' }], post: postLembreteGreve({ operador: lembrete.titulo.replace(/^Greve · /, ''), corpo: lembrete.corpo, cartaz: lembrete.cartaz }) });
    } else if (haMudancas) {
      // as de Natal e Ano Novo primeiro. Ficam marcadas as que saíram, as antigas e as pequenas; as importantes que não couberam
      // saem no dia seguinte e as que só começam daqui a mais de 14 dias esperam pela sua vez
      const ordem = [...paraMostrar].sort((x, y) => Number(y.natal) - Number(x.natal));
      const saem = new Set(escolherMudancas(ordem).map((m) => m.id));
      propostas.push({ tipo: 'mudancas', urgente: false, ids: mudancasNovas.filter((m) => saem.has(m.id) || (paraMostrar.includes(m) ? !m.natal && (m.peso ?? 5) < 5 : m.inicioMs < s.agoraMs)).map((m) => ({ id: `mud:${m.id}`, grupo: 'mudancas' })), post: postMudancas(ordem, natal) });
    } else if (linhas) {
      propostas.push({ tipo: 'linhas', urgente: false, ids: [{ id: `linhas:${linhas.id}`, grupo: 'linhas' }], post: postLinhasNovas(linhas) });
    } else if (s.hora >= LIMITES.FERIADO_DE && s.hora < LIMITES.FERIADO_ATE) {
      const f = e.feriados.find((x) => x.emDias === 1 && x.diaSemana !== 'sábado' && x.diaSemana !== 'domingo' && !s.jaPublicados.has(`feriado:${x.data}`));
      if (f) propostas.push({ tipo: 'feriado', urgente: false, ids: [{ id: `feriado:${f.data}`, grupo: 'feriado' }], post: postFeriado({ nome: f.nome, diaSemana: f.diaSemana, data: f.data }) });
    }
  }
  return propostas;
}

/** Aplica o resultado de uma decisão ao estado em memória (testes e persistência). */
export function estadoTempoAposDecisao(
  anterior: EstadoTempoEvento | null | undefined,
  propostas: Proposta[],
  agoraMs: number,
  publicacaoId: string | null,
  aindaHaAvisos: boolean,
): EstadoTempoEvento {
  const p = propostas.find((x) => x.tipo === 'tempo' && x.tempoSnapshot);
  if (p?.tempoSnapshot) {
    return {
      publicacaoId: p.atualizarPublicacaoId || publicacaoId,
      ultimoMs: p.atualizarPublicacaoId ? (anterior?.ultimoMs || agoraMs) : agoraMs,
      nivelMax: p.tempoSnapshot.nivelMax,
      chaves: p.tempoSnapshot.chaves,
      distritos: p.tempoSnapshot.distritos,
      tipos: p.tempoSnapshot.tipos,
      ativo: true,
    };
  }
  if (!aindaHaAvisos && anterior) return { ...anterior, ativo: false };
  if (anterior) return { ...anterior, ativo: aindaHaAvisos || anterior.ativo };
  return { publicacaoId: null, ultimoMs: 0, nivelMax: null, chaves: [], distritos: [], tipos: [], ativo: false };
}

// ---------------------------------------------------------------------------------
// Greves que afinal não existem: um post tirado de uma notícia sai sozinho se a greve deixar de estar nos avisos antes de chegar.
// Porquê: a 30/12/2026 uma data mal lida publicou «Greve · CP (sábado, 9 de janeiro)»; o aviso foi corrigido e o post ficava.
// ---------------------------------------------------------------------------------
export interface PostDeGreve { publicacaoId: string; ids: string[] }
export interface GreveLike { id: string; operador: string; inicio: string; fim?: string | null; status?: string }
const PREFIXO_NOTICIA = 'oficial:noticia-greve-';
const slug = (s: string) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Posts de greves tiradas de notícias, ainda por chegar, que já nenhum aviso confirma (`hoje` = aaaa-mm-dd em Lisboa) */
export function postsDeGreveSemGreve(posts: PostDeGreve[], greves: GreveLike[], hoje: string): string[] {
  const vivas = greves.filter((g) => g.status !== 'Cancelado');
  return posts.filter((p) => {
    const deNoticia = p.ids.filter((i) => i.startsWith(PREFIXO_NOTICIA));
    // um post com uma greve oficial, ou de um dia que já chegou, não se mexe
    if (!deNoticia.length || p.ids.some((i) => i.startsWith('oficial:') && !i.startsWith(PREFIXO_NOTICIA))) return false;
    return deNoticia.every((i) => {
      const m = /^(.+)-(\d{4}-\d{2}-\d{2})$/.exec(i.slice(PREFIXO_NOTICIA.length));
      if (!m || m[2] <= hoje) return false;
      return !vivas.some((g) => `oficial:${g.id}` === i
        || (slug(g.operador) === m[1] && g.inicio.slice(0, 10) <= m[2] && String(g.fim || g.inicio).slice(0, 10) >= m[2]));
    });
  }).map((p) => p.publicacaoId);
}
