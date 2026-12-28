// Ocorrências da comunidade (e das fontes públicas) e reclamações/opiniões, no servidor.
// Tudo o que antes o telemóvel escrevia diretamente na base da Google passa a ser validado aqui:
// quem escreve não pode fazer-se passar por outra pessoa, nem inventar votos de outra conta.
import crypto from 'crypto';
import { base, emTransacao } from './baseDados';
import { Conta, ErroConta, contarOcorrencia, ganharPontos, contaPorId } from './contas';
import { nomeReservado, problemaNoTexto } from './textoPublico';
import { calculateConfidence } from '../../utils/confidenceUtils';
import { distritoDaDescricaoANEPC } from '../../utils/distritos';
import { posicaoDaOcorrencia, dentroDePortugal } from './posicaoOcorrencia';
import { caminhoImagemParou } from '../../utils/imagemParou';

/** Nas listas públicas ninguém vê quem votou: mostra-se só um resumo (SHA-256) de cada identificador.
 *  A app calcula o mesmo resumo do próprio id (src/utils/resumo.ts) para saber se já votaste. */
function resumos(lista: unknown): string[] {
  if (!Array.isArray(lista)) return [];
  return lista.map((x) => crypto.createHash('sha256').update(String(x)).digest('hex').slice(0, 16));
}

const TIPOS = ['ACIDENTE', 'ATRASOS', 'AVARIA', 'GREVE', 'OBRAS', 'CORTE', 'SERVICO_PUBLICO'];
const GRAVIDADES = ['Grave', 'Moderada', 'Informação'];
const ESTADOS_OCORRENCIA = ['Ativa', 'Em resolução', 'Resolvida', 'Em análise', 'Ocultada'];
const ESTADOS_RECLAMACAO = ['Pública', 'Respondida', 'Em análise', 'Ocultada'];
const JANELA_OCORRENCIAS_MS = 30 * 24 * 3600_000;
const MAX_LISTA = 400;

// Número que muda a cada gravação: o telemóvel só descarrega a lista se tiver mudado (ETag)
let versao = Date.now();
export const versaoConteudo = () => versao;
const mudou = () => { versao = Math.max(versao + 1, Date.now()); };

const novoId = (prefixo: string) => `${prefixo}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
const txt = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const idValido = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_\-]{1,128}$/.test(id);

/** Uma conta suspensa não publica, não vota nem denuncia em lado nenhum (também aqui, e não só nas conversas) */
function semSuspensao(conta: Conta | null) {
  if (conta && conta.suspensoAte > Date.now()) throw new ErroConta('suspensa', 'A tua conta está suspensa e não pode participar por agora.', 403);
}
/** Ligações, emails, telefones e spam ficam de fora, como nas conversas */
function exigirTextoLimpo(...textos: string[]) {
  const p = problemaNoTexto(...textos);
  if (p === 'dados_pessoais') throw new ErroConta(p, 'Não publiques dados pessoais (emails ou telefones).');
  if (p) throw new ErroConta('spam', 'Conteúdo contém padrões suspeitos ou links não permitidos.');
}
/** Nome escrito por quem não tem conta: nunca um que se faça passar pela PAROU ou por um operador, nem um com ligações */
function nomeAnonimoSeguro(v: unknown, reserva: string): string {
  const n = txt(v, 100).replace(/[<>\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return !n || nomeReservado(n) || problemaNoTexto(n) ? reserva : n;
}

/** Quem vota: a conta (se houver sessão) ou o identificador anónimo do telemóvel. */
export function identificarVotante(conta: Conta | null, votanteAnonimo: unknown): string {
  semSuspensao(conta);
  if (conta) return conta.id;
  const v = String(votanteAnonimo || '');
  // sem sessão não se pode votar em nome de uma conta
  if (/^[A-Za-z0-9_\-]{6,80}$/.test(v) && !(v.length === 36 && contaPorId(v))) return v;
  throw new ErroConta('votante', 'Não foi possível identificar o dispositivo.', 400);
}

// ======================================================================================
// OCORRÊNCIAS
// ======================================================================================
function paraOcorrencia(id: string, d: any) {
  const confirmacoes = typeof d.confirmationsCount === 'number' ? d.confirmationsCount : (d.upvotes || 0);
  const naoConfirmadas = typeof d.unconfirmedCount === 'number' ? d.unconfirmedCount : 0;
  const avaliacao = calculateConfidence({
    confirmationsCount: confirmacoes,
    unconfirmedCount: naoConfirmadas,
    isCommunityVerified: !!d.isCommunityVerified || confirmacoes >= 3,
    sourceName: d.sourceName,
    companyOrService: d.companyOrService,
    status: d.status,
    reportsCount: d.reportsCount,
    updatedAt: d.updatedAt || d.sourceFetchedAt || d.timestamp,
  });
  // posição real no mapa (da fonte, ou da localidade/concelho escritos); sem ela não vai para o mapa
  const pos = posicaoDaOcorrencia(d);
  return {
    id,
    ...(pos ? { latitude: pos.lat, longitude: pos.lon, ...(pos.aproximada ? { posicaoAproximada: true } : {}) } : {}),
    title: d.title || '',
    description: d.description || '',
    type: d.type || 'AVARIA',
    severity: d.severity || 'Moderada',
    district: d.district || 'Lisboa',
    concelho: d.concelho || d.district || '',
    locationDetails: d.locationDetails || '',
    companyOrService: d.companyOrService || '',
    reportedAt: d.reportedAt || 'agora mesmo',
    timestamp: d.timestamp || Date.now(),
    updatedAt: d.updatedAt || d.sourceFetchedAt || d.timestamp || Date.now(),
    commentsCount: typeof d.commentsCount === 'number' ? d.commentsCount : 0,
    imagesCount: typeof d.imagesCount === 'number' ? d.imagesCount : 0,
    status: d.status || 'Ativa',
    verificationStatus: d.verificationStatus || avaliacao.status,
    confidenceScore: typeof d.confidenceScore === 'number' ? d.confidenceScore : avaliacao.score,
    confidenceLevel: d.confidenceLevel || avaliacao.level,
    upvotes: confirmacoes,
    confirmationsCount: confirmacoes,
    unconfirmedCount: naoConfirmadas,
    confirmedBy: resumos(d.confirmedBy),
    unconfirmedBy: resumos(d.unconfirmedBy),
    reportsCount: typeof d.reportsCount === 'number' ? d.reportsCount : 0,
    isCommunityVerified: !!d.isCommunityVerified || confirmacoes >= 3,
    isBreaking: !!d.isBreaking,
    imageUrl: caminhoImagemParou(d.imageUrl) ? d.imageUrl : '',
    authorId: d.authorId || undefined,
    authorName: d.authorName || undefined,
    sourceName: d.sourceName || undefined,
    sourceType: d.sourceType || undefined,
    sourceUrl: d.sourceUrl || undefined,
    sourceFetchedAt: typeof d.sourceFetchedAt === 'number' ? d.sourceFetchedAt : undefined,
    externalId: d.externalId || undefined,
  };
}

function lerOcorrencia(id: string): { d: any; autor: string | null } | null {
  const l = base().prepare('SELECT dados, autor_id FROM ocorrencias WHERE id = ?').get(id) as { dados: string; autor_id: string | null } | undefined;
  if (!l) return null;
  try { return { d: JSON.parse(l.dados), autor: l.autor_id }; } catch { return null; }
}

function gravarOcorrencia(id: string, d: any) {
  base().prepare('UPDATE ocorrencias SET dados = ?, momento = ? WHERE id = ?').run(JSON.stringify(d), Number(d.timestamp) || Date.now(), id);
  mudou();
}

export function listarOcorrencias(comOcultas: boolean, limite = MAX_LISTA) {
  const desde = Date.now() - JANELA_OCORRENCIAS_MS;
  const n = Math.max(1, Math.min(MAX_LISTA, Math.floor(Number(limite)) || MAX_LISTA));
  const linhas = base().prepare('SELECT id, dados FROM ocorrencias WHERE momento >= ? ORDER BY momento DESC LIMIT ?').all(desde, n) as Array<{ id: string; dados: string }>;
  const out: any[] = [];
  for (const l of linhas) {
    try {
      const o = paraOcorrencia(l.id, JSON.parse(l.dados));
      if (!comOcultas && o.status === 'Ocultada') continue;
      out.push(o);
    } catch {}
  }
  return out;
}

export function obterOcorrencia(id: string, comOcultas: boolean) {
  if (!idValido(id)) return null;
  const o = lerOcorrencia(id);
  if (!o) return null;
  const r = paraOcorrencia(id, o.d);
  return !comOcultas && r.status === 'Ocultada' ? null : r;
}

export function criarOcorrencia(entrada: any, autor: Conta | null): string {
  semSuspensao(autor);
  const titulo = txt(entrada?.title, 200);
  const distrito = txt(entrada?.district, 100);
  const tipo = String(entrada?.type || '');
  const gravidade = String(entrada?.severity || '');
  if (!titulo) throw new ErroConta('titulo', 'Falta o título da ocorrência.');
  if (!distrito) throw new ErroConta('distrito', 'Falta o distrito.');
  if (!TIPOS.includes(tipo)) throw new ErroConta('tipo', 'Tipo de ocorrência inválido.');
  if (!GRAVIDADES.includes(gravidade)) throw new ErroConta('gravidade', 'Gravidade inválida.');
  const descricao = txt(entrada?.description, 1000);
  const local = txt(entrada?.locationDetails, 250);
  exigirTextoLimpo(titulo, descricao, local, distrito, txt(entrada?.concelho, 100), txt(entrada?.companyOrService, 100));

  const id = novoId('report');
  const agora = Date.now();
  const d: any = {
    title: titulo,
    description: descricao,
    type: tipo,
    severity: gravidade,
    district: distrito,
    concelho: txt(entrada?.concelho, 100) || distrito,
    locationDetails: local,
    companyOrService: txt(entrada?.companyOrService, 100),
    reportedAt: 'agora mesmo',
    timestamp: agora,
    updatedAt: agora,
    commentsCount: 0,
    imagesCount: 0,
    status: 'Ativa',
    upvotes: 1,
    confirmationsCount: 1,
    unconfirmedCount: 0,
    confirmedBy: autor ? [autor.id] : [],
    unconfirmedBy: [],
    reportsCount: 0,
    reportedBy: [],
    isCommunityVerified: false,
    isBreaking: false,
    imageUrl: '',
  };
  // posição de quem reporta (se a app a mandar): o mapa põe a ocorrência onde ela está
  if (dentroDePortugal(Number(entrada?.latitude), Number(entrada?.longitude))) { d.latitude = Number(entrada.latitude); d.longitude = Number(entrada.longitude); }
  if (autor) { d.authorId = autor.id; d.authorName = autor.nome; }
  const av = calculateConfidence({ ...d, authorId: d.authorId, authorName: d.authorName });
  d.verificationStatus = av.status; d.confidenceScore = av.score; d.confidenceLevel = av.level;

  emTransacao(() => {
    base().prepare('INSERT INTO ocorrencias (id, dados, momento, id_externo, autor_id) VALUES (?, ?, ?, NULL, ?)')
      .run(id, JSON.stringify(d), agora, autor ? autor.id : null);
    // No máximo 3 ocorrências por dia dão pontos (sem limite, bastava criar e apagar para subir na reputação)
    if (autor) { ganharPontos(autor.id, 'ocorrencia', 20, 60); contarOcorrencia(autor.id); }
  });
  mudou();
  return id;
}

export function votarOcorrencia(id: string, acao: unknown, votante: string, contaVotante: Conta | null) {
  if (!idValido(id)) return { success: false, status: 'already_voted' as const };
  if (acao !== 'confirm' && acao !== 'unconfirm') throw new ErroConta('acao', 'Ação inválida.');
  return emTransacao(() => {
    const o = lerOcorrencia(id);
    if (!o) return { success: false, status: 'already_voted' as const };
    const d = o.d;
    const confirmedBy: string[] = Array.isArray(d.confirmedBy) ? [...d.confirmedBy] : [];
    const unconfirmedBy: string[] = Array.isArray(d.unconfirmedBy) ? [...d.unconfirmedBy] : [];
    let confirmacoes = typeof d.confirmationsCount === 'number' ? d.confirmationsCount : (d.upvotes || 0);
    let nao = typeof d.unconfirmedCount === 'number' ? d.unconfirmedCount : 0;
    const jaConfirmou = confirmedBy.includes(votante);
    const jaNegou = unconfirmedBy.includes(votante);

    if (acao === 'confirm') {
      if (jaConfirmou) return { success: false, status: 'already_voted' as const };
      if (jaNegou) { unconfirmedBy.splice(unconfirmedBy.indexOf(votante), 1); nao = Math.max(0, nao - 1); }
      confirmedBy.push(votante);
      confirmacoes += 1;
      // Só votos de quem tem conta dão pontos ao autor, e no máximo 20 por dia (sem conta bastava inventar identificadores)
      if (contaVotante && d.authorId && d.authorId !== contaVotante.id) ganharPontos(d.authorId, 'confirmada', 5, 20);
      if (contaVotante && contaVotante.id !== d.authorId) ganharPontos(contaVotante.id, 'confirmar', 2, 20);
    } else {
      if (jaNegou) return { success: false, status: 'already_voted' as const };
      if (jaConfirmou) { confirmedBy.splice(confirmedBy.indexOf(votante), 1); confirmacoes = Math.max(0, confirmacoes - 1); }
      unconfirmedBy.push(votante);
      nao += 1;
    }
    const verificada = confirmacoes >= 3;
    const av = calculateConfidence({
      confirmationsCount: confirmacoes, unconfirmedCount: nao, isCommunityVerified: verificada,
      sourceName: d.sourceName, companyOrService: d.companyOrService, status: d.status, reportsCount: d.reportsCount,
    });
    Object.assign(d, {
      confirmationsCount: confirmacoes, unconfirmedCount: nao, confirmedBy, unconfirmedBy,
      isCommunityVerified: verificada, upvotes: confirmacoes,
      verificationStatus: av.status, confidenceScore: av.score, confidenceLevel: av.level, updatedAt: Date.now(),
    });
    gravarOcorrencia(id, d);
    return { success: true, status: (acao === 'confirm' ? 'confirmed' : 'unconfirmed') as 'confirmed' | 'unconfirmed' };
  });
}

/**
 * Denúncia de uma ocorrência: 2 denúncias = em análise; escondida só com 4 ou mais, das quais 3 de quem tem conta.
 * As ocorrências de fontes oficiais nunca se escondem por denúncias (só a administração o pode fazer).
 */
export function denunciarOcorrencia(id: string, denunciante: string, comConta = false) {
  if (!idValido(id)) return { success: false, status: 'Ativa' };
  return emTransacao(() => {
    const o = lerOcorrencia(id);
    if (!o) return { success: false, status: 'Ativa' };
    const d = o.d;
    const por: string[] = Array.isArray(d.reportedBy) ? [...d.reportedBy] : [];
    if (por.includes(denunciante)) return { success: false, status: d.status || 'Ativa' };
    por.push(denunciante);
    const n = (typeof d.reportsCount === 'number' ? d.reportsCount : 0) + 1;
    let estado = d.status || 'Ativa';
    const deContas = (Number(d.reportsContas) || 0) + (comConta ? 1 : 0);
    const oficial = Boolean((base().prepare('SELECT id_externo AS x FROM ocorrencias WHERE id = ?').get(id) as { x: string | null } | undefined)?.x);
    if (!oficial) { if (n >= 4 && deContas >= 3) estado = 'Ocultada'; else if (n >= 2 && estado === 'Ativa') estado = 'Em análise'; }
    Object.assign(d, { reportedBy: por, reportsCount: n, reportsContas: deContas, status: estado });
    gravarOcorrencia(id, d);
    return { success: true, status: estado };
  });
}

/** Só o estado pode mudar (o autor ou a administração). */
export function mudarEstadoOcorrencia(id: string, estado: unknown, quem: { admin: boolean; contaId?: string }, zerarDenuncias = false) {
  if (!idValido(id) || !ESTADOS_OCORRENCIA.includes(String(estado))) throw new ErroConta('estado', 'Estado inválido.');
  emTransacao(() => {
    const o = lerOcorrencia(id);
    if (!o) throw new ErroConta('nao_existe', 'Ocorrência não encontrada.', 404);
    const eAutor = !!quem.contaId && o.autor === quem.contaId;
    if (!quem.admin && !eAutor) throw new ErroConta('proibido', 'Sem permissão.', 403);
    // O autor só pode resolver a sua ocorrência; esconder e restaurar é da administração
    if (!quem.admin && !['Ativa', 'Em resolução', 'Resolvida'].includes(String(estado))) throw new ErroConta('proibido', 'Sem permissão.', 403);
    o.d.status = estado;
    o.d.updatedAt = Date.now();
    if (zerarDenuncias && quem.admin) { o.d.reportsCount = 0; o.d.reportsContas = 0; o.d.reportedBy = []; }
    gravarOcorrencia(id, o.d);
  });
}

export function apagarOcorrencia(id: string, quem: { admin: boolean; contaId?: string }) {
  if (!idValido(id)) return;
  emTransacao(() => {
    const o = lerOcorrencia(id);
    if (!o) return;
    if (!quem.admin && !(quem.contaId && o.autor === quem.contaId)) throw new ErroConta('proibido', 'Sem permissão.', 403);
    base().prepare('DELETE FROM ocorrencias WHERE id = ?').run(id);
  });
  mudou();
}

/** Importa as ocorrências das fontes públicas oficiais (feito só pelo servidor, nunca por um telemóvel). */
export function importarOcorrenciasPublicas(lista: any[]): { added: number; updated: number } {
  let added = 0, updated = 0;
  if (!Array.isArray(lista)) return { added, updated };
  emTransacao(() => {
    for (const occ of lista.slice(0, 400)) {
      const titulo = txt(occ?.title, 200);
      if (!titulo) continue;
      const extId = txt(occ?.externalId || occ?.id, 200);
      const existente = (extId
        ? base().prepare('SELECT id, dados FROM ocorrencias WHERE id_externo = ?').get(extId)
        : undefined) as { id: string; dados: string } | undefined;
      const agora = Date.now();
      if (existente) {
        let d: any = {};
        try { d = JSON.parse(existente.dados); } catch {}
        Object.assign(d, {
          status: ESTADOS_OCORRENCIA.includes(occ?.status) ? occ.status : 'Ativa',
          sourceFetchedAt: Number(occ?.sourceFetchedAt) || agora,
          reportedAt: txt(occ?.reportedAt, 100) || 'agora mesmo',
          severity: GRAVIDADES.includes(occ?.severity) ? occ.severity : d.severity,
          // O distrito e o concelho vêm da fonte oficial: corrige o que ficou guardado com um nome errado (Bragança como Braga)
          district: txt(occ?.district, 100) || d.district,
          concelho: txt(occ?.concelho, 100) || d.concelho,
          ...(dentroDePortugal(Number(occ?.latitude), Number(occ?.longitude)) ? { latitude: Number(occ.latitude), longitude: Number(occ.longitude) } : {}),
          verificationStatus: 'Confirmado', confidenceScore: 95, confidenceLevel: 'Alta', updatedAt: agora,
        });
        base().prepare('UPDATE ocorrencias SET dados = ? WHERE id = ?').run(JSON.stringify(d), existente.id);
        updated++;
      } else {
        const id = novoId('pub');
        const gravidade = GRAVIDADES.includes(occ?.severity) ? occ.severity : 'Informação';
        const d = {
          title: titulo,
          description: txt(occ?.description, 1000),
          type: TIPOS.includes(occ?.type) ? occ.type : 'AVARIA',
          severity: gravidade,
          district: txt(occ?.district, 100) || 'Lisboa',
          concelho: txt(occ?.concelho || occ?.district, 100),
          locationDetails: txt(occ?.locationDetails, 250),
          companyOrService: txt(occ?.companyOrService, 100),
          reportedAt: txt(occ?.reportedAt, 100) || 'agora mesmo',
          timestamp: Number(occ?.timestamp) || agora,
          updatedAt: agora,
          commentsCount: 0, imagesCount: 0,
          status: ESTADOS_OCORRENCIA.includes(occ?.status) ? occ.status : 'Ativa',
          verificationStatus: 'Confirmado', confidenceScore: 95, confidenceLevel: 'Alta',
          upvotes: 1, confirmationsCount: 1, unconfirmedCount: 0,
          confirmedBy: ['fonte-oficial'], unconfirmedBy: [], reportsCount: 0, reportedBy: [],
          isCommunityVerified: true, isBreaking: !!occ?.isBreaking || gravidade === 'Grave',
          authorName: txt(occ?.authorName || occ?.sourceName, 100) || 'Fonte Oficial',
          sourceName: txt(occ?.sourceName, 150) || 'Fonte Oficial',
          sourceType: txt(occ?.sourceType, 50) || 'API',
          sourceUrl: txt(occ?.sourceUrl, 500),
          sourceFetchedAt: Number(occ?.sourceFetchedAt) || agora,
          externalId: extId,
          // coordenadas da fonte (a Proteção Civil dá-as): o mapa põe a ocorrência no sítio certo
          ...(dentroDePortugal(Number(occ?.latitude), Number(occ?.longitude)) ? { latitude: Number(occ.latitude), longitude: Number(occ.longitude) } : {}),
        };
        base().prepare('INSERT INTO ocorrencias (id, dados, momento, id_externo, autor_id) VALUES (?, ?, ?, ?, NULL)')
          .run(id, JSON.stringify(d), d.timestamp, extId || null);
        added++;
      }
    }
  });
  if (added || updated) mudou();
  return { added, updated };
}

// ======================================================================================
// RECLAMAÇÕES E OPINIÕES
// ======================================================================================
function paraReclamacao(id: string, d: any) {
  return {
    id,
    title: d.title || '',
    text: d.text || '',
    companyOrService: d.companyOrService || '',
    serviceType: d.serviceType || 'Outro',
    rating: typeof d.rating === 'number' ? d.rating : undefined,
    district: d.district || 'Lisboa',
    concelho: d.concelho || '',
    locationDetails: d.locationDetails || '',
    incidentDate: d.incidentDate || '',
    timestamp: d.timestamp || Date.now(),
    authorId: d.authorId || undefined,
    authorName: d.authorName || 'Utilizador Anónimo',
    status: d.status || 'Pública',
    commentsCount: typeof d.commentsCount === 'number' ? d.commentsCount : 0,
    upvotes: typeof d.upvotes === 'number' ? d.upvotes : 0,
    upvotedBy: resumos(d.upvotedBy),
    reportsCount: typeof d.reportsCount === 'number' ? d.reportsCount : 0,
    reportedBy: resumos(d.reportedBy),
    isOpinion: true,
  };
}

function lerReclamacao(id: string): any | null {
  const l = base().prepare('SELECT dados FROM reclamacoes WHERE id = ?').get(id) as { dados: string } | undefined;
  if (!l) return null;
  try { return JSON.parse(l.dados); } catch { return null; }
}
function gravarReclamacao(id: string, d: any) {
  base().prepare('UPDATE reclamacoes SET dados = ? WHERE id = ?').run(JSON.stringify(d), id);
  mudou();
}

export function listarReclamacoes(comOcultas: boolean) {
  const linhas = base().prepare('SELECT id, dados FROM reclamacoes ORDER BY momento DESC LIMIT 500').all() as Array<{ id: string; dados: string }>;
  const out: any[] = [];
  for (const l of linhas) {
    try {
      const r = paraReclamacao(l.id, JSON.parse(l.dados));
      if (!comOcultas && r.status === 'Ocultada') continue;
      out.push(r);
    } catch {}
  }
  return out;
}

export function criarReclamacao(entrada: any, autor: Conta | null): string {
  semSuspensao(autor);
  const titulo = txt(entrada?.title, 200);
  const texto = txt(entrada?.text, 2000);
  const empresa = txt(entrada?.companyOrService, 100);
  const distrito = txt(entrada?.district, 100);
  if (!titulo || !texto || !empresa || !distrito) throw new ErroConta('campos', 'Faltam campos obrigatórios.');
  exigirTextoLimpo(titulo, texto, empresa, distrito, txt(entrada?.concelho, 100), txt(entrada?.locationDetails, 200), txt(entrada?.serviceType, 50), txt(entrada?.incidentDate, 50));
  const nota = Number(entrada?.rating);
  const id = novoId('comp');
  const agora = Date.now();
  const d: any = {
    title: titulo, text: texto, companyOrService: empresa,
    serviceType: txt(entrada?.serviceType, 50) || 'Outro',
    ...(Number.isFinite(nota) && nota >= 1 && nota <= 5 ? { rating: Math.round(nota) } : {}),
    district: distrito,
    concelho: txt(entrada?.concelho, 100),
    locationDetails: txt(entrada?.locationDetails, 200),
    incidentDate: txt(entrada?.incidentDate, 50),
    timestamp: agora,
    authorName: autor ? autor.nome : nomeAnonimoSeguro(entrada?.authorName, 'Utilizador Anónimo'),
    status: 'Pública', commentsCount: 0, upvotes: 0, upvotedBy: [], reportsCount: 0, reportedBy: [], isOpinion: true,
  };
  if (autor) d.authorId = autor.id;
  base().prepare('INSERT INTO reclamacoes (id, dados, momento, autor_id) VALUES (?, ?, ?, ?)').run(id, JSON.stringify(d), agora, autor ? autor.id : null);
  mudou();
  return id;
}

/** Concordar (ou retirar a concordância) com uma reclamação. */
export function votarReclamacao(id: string, votante: string): boolean {
  if (!idValido(id)) return false;
  return emTransacao(() => {
    const d = lerReclamacao(id);
    if (!d) return false;
    const por: string[] = Array.isArray(d.upvotedBy) ? [...d.upvotedBy] : [];
    let votos = typeof d.upvotes === 'number' ? d.upvotes : 0;
    const ja = por.includes(votante);
    if (ja) { por.splice(por.indexOf(votante), 1); votos = Math.max(0, votos - 1); }
    else { por.push(votante); votos += 1; }
    d.upvotedBy = por; d.upvotes = votos;
    gravarReclamacao(id, d);
    return !ja;
  });
}

export function denunciarReclamacao(id: string, denunciante: string, comConta = false) {
  if (!idValido(id)) return { success: false, status: 'Pública' };
  return emTransacao(() => {
    const d = lerReclamacao(id);
    if (!d) return { success: false, status: 'Pública' };
    const por: string[] = Array.isArray(d.reportedBy) ? [...d.reportedBy] : [];
    if (por.includes(denunciante)) return { success: false, status: d.status || 'Pública' };
    por.push(denunciante);
    const n = (typeof d.reportsCount === 'number' ? d.reportsCount : 0) + 1;
    let estado = d.status || 'Pública';
    const deContas = (Number(d.reportsContas) || 0) + (comConta ? 1 : 0);
    if (n >= 4 && deContas >= 3) estado = 'Ocultada'; else if (n >= 2 && estado === 'Pública') estado = 'Em análise';
    Object.assign(d, { reportedBy: por, reportsCount: n, reportsContas: deContas, status: estado });
    gravarReclamacao(id, d);
    return { success: true, status: estado };
  });
}

export function mudarEstadoReclamacao(id: string, estado: unknown, zerarDenuncias = false) {
  if (!idValido(id) || !ESTADOS_RECLAMACAO.includes(String(estado))) throw new ErroConta('estado', 'Estado inválido.');
  emTransacao(() => {
    const d = lerReclamacao(id);
    if (!d) throw new ErroConta('nao_existe', 'Reclamação não encontrada.', 404);
    d.status = estado;
    if (zerarDenuncias) { d.reportsCount = 0; d.reportsContas = 0; d.reportedBy = []; }
    gravarReclamacao(id, d);
  });
}

export function apagarReclamacao(id: string, quem: { admin: boolean; contaId?: string }) {
  if (!idValido(id)) return;
  emTransacao(() => {
    const l = base().prepare('SELECT autor_id FROM reclamacoes WHERE id = ?').get(id) as { autor_id: string | null } | undefined;
    if (!l) return;
    if (!quem.admin && !(quem.contaId && l.autor_id === quem.contaId)) throw new ErroConta('proibido', 'Sem permissão.', 403);
    base().prepare('DELETE FROM reclamacoes WHERE id = ?').run(id); // os comentários vão atrás
  });
  mudou();
}

export function listarComentarios(reclamacaoId: string) {
  if (!idValido(reclamacaoId)) return [];
  const linhas = base().prepare('SELECT id, dados FROM comentarios WHERE reclamacao_id = ? ORDER BY momento ASC LIMIT 500').all(reclamacaoId) as Array<{ id: string; dados: string }>;
  const out: any[] = [];
  for (const l of linhas) {
    try {
      const d = JSON.parse(l.dados);
      out.push({ id: l.id, complaintId: reclamacaoId, text: d.text || '', authorId: d.authorId || undefined, authorName: d.authorName || 'Comentador', timestamp: d.timestamp || Date.now() });
    } catch {}
  }
  return out;
}

export function criarComentario(reclamacaoId: string, texto: unknown, nomeAnonimo: unknown, autor: Conta | null): string {
  semSuspensao(autor);
  if (!idValido(reclamacaoId)) throw new ErroConta('nao_existe', 'Reclamação não encontrada.', 404);
  const t = txt(texto, 1000);
  if (!t) throw new ErroConta('campos', 'Escreve um comentário.');
  exigirTextoLimpo(t);
  const id = novoId('comm');
  const agora = Date.now();
  emTransacao(() => {
    const d = lerReclamacao(reclamacaoId);
    if (!d) throw new ErroConta('nao_existe', 'Reclamação não encontrada.', 404);
    const dados = { text: t, authorName: autor ? autor.nome : nomeAnonimoSeguro(nomeAnonimo, 'Comentador'), ...(autor ? { authorId: autor.id } : {}), timestamp: agora };
    base().prepare('INSERT INTO comentarios (id, reclamacao_id, dados, momento) VALUES (?, ?, ?, ?)').run(id, reclamacaoId, JSON.stringify(dados), agora);
    d.commentsCount = (typeof d.commentsCount === 'number' ? d.commentsCount : 0) + 1;
    gravarReclamacao(reclamacaoId, d);
  });
  return id;
}

/**
 * Fecha as ocorrências oficiais que a fonte já não mostra (ficam "Resolvida") e limpa as que estão
 * resolvidas há mais de 2 dias. Só mexe nas fontes que responderam bem nesta volta: se uma fonte
 * falhar, as suas ocorrências ficam como estão.
 */
/** Corrige o distrito das ocorrências oficiais já guardadas (antes, «Bragança» ficava como «Braga»); o certo está na descrição. */
export function corrigirDistritosGuardados(): number {
  let corrigidas = 0;
  emTransacao(() => {
    const linhas = base().prepare("SELECT id, dados FROM ocorrencias WHERE id_externo LIKE 'anepc-%' AND autor_id IS NULL").all() as Array<{ id: string; dados: string }>;
    for (const l of linhas) {
      let d: any;
      try { d = JSON.parse(l.dados); } catch { continue; }
      const certo = distritoDaDescricaoANEPC(String(d.description || ''));
      if (!certo || d.district === certo) continue;
      d.district = certo;
      base().prepare('UPDATE ocorrencias SET dados = ? WHERE id = ?').run(JSON.stringify(d), l.id);
      corrigidas++;
    }
  });
  return corrigidas;
}

export function resolverOcorrenciasPublicasAusentes(vistos: string[], fontesOk: string[]): { resolvidas: number; apagadas: number } {
  try { corrigirDistritosGuardados(); } catch { /* a correção nunca pode travar a limpeza */ }
  const presentes = new Set(vistos.filter(Boolean));
  const fontes = new Set(fontesOk);
  let resolvidas = 0, apagadas = 0;
  if (!fontes.size) return { resolvidas, apagadas };
  const agora = Date.now();
  emTransacao(() => {
    const linhas = base().prepare('SELECT id, dados, id_externo FROM ocorrencias WHERE id_externo IS NOT NULL AND autor_id IS NULL').all() as Array<{ id: string; dados: string; id_externo: string }>;
    for (const l of linhas) {
      let d: any;
      try { d = JSON.parse(l.dados); } catch { continue; }
      if (!fontes.has(String(d.sourceName))) continue;
      if (presentes.has(l.id_externo)) continue;
      if (d.status === 'Resolvida') {
        if (agora - (Number(d.updatedAt) || agora) > 2 * 24 * 3600_000) { base().prepare('DELETE FROM ocorrencias WHERE id = ?').run(l.id); apagadas++; }
        continue;
      }
      if (d.status === 'Ocultada') continue; // decisão da administração: não mexer
      d.status = 'Resolvida';
      d.updatedAt = agora;
      base().prepare('UPDATE ocorrencias SET dados = ? WHERE id = ?').run(JSON.stringify(d), l.id);
      resolvidas++;
    }
  });
  if (resolvidas || apagadas) mudou();
  return { resolvidas, apagadas };
}
