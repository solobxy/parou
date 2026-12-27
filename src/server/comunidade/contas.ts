// Contas com email e palavra-passe, sessões e favoritos guardados na conta.
// As palavras-passe nunca se guardam: só um resumo irreversível (scrypt, com sal único).
// A sessão é um número aleatório num cookie; no servidor guarda-se só o resumo dele.
import { IDIOMAS } from '../../i18n/linguas';
import crypto from 'crypto';
import { base, emTransacao } from './baseDados';
import { nomeReservado, problemaNoTexto } from './textoPublico';
import { celebracaoDoDia, diaLisboa } from '../../utils/festas';
import { avatarOuPadrao, validarAvatar, ConfigAvatar, proximaPeca, CATEGORIAS_AVATAR, exclusivasDe } from '../../utils/avatarCatalogo';

export const VALIDADE_SESSAO_MS = 30 * 24 * 3600_000;
const RENOVAR_APOS_MS = 24 * 3600_000;

export interface Conta {
  id: string;
  email: string;
  nome: string;
  foto: string | null;
  pontos: number;
  ocorrencias: number;
  criado: number;
  avatar: ConfigAvatar;
  operador: string | null; // conta oficial de um operador (as respostas levam "Resposta oficial")
  suspensoAte: number; // 0 = sem suspensão
  ultimoResgate: number; // instante (ms) do último ponto diário resgatado; 0 = nunca
}

/** Tempo entre dois pontos diários: conta a partir do momento em que o último foi resgatado */
export const INTERVALO_PONTO_DIARIO_MS = 24 * 3600_000;

export interface EstadoPontoDiario {
  /** Hora (ms) a partir da qual se pode resgatar o próximo ponto (no passado = já se pode) */
  disponivelEm: number;
  /** Hora do servidor (ms): o telemóvel usa-a para a contagem, para o relógio dele não valer nada */
  agora: number;
}

/** Quando se pode resgatar o próximo ponto. Quem nunca resgatou pode já; ficar dias sem entrar não acumula pontos. */
export function estadoPontoDiario(c: { ultimoResgate: number }, agora = Date.now()): EstadoPontoDiario {
  const ultimo = Number(c.ultimoResgate) || 0;
  // Se o relógio do servidor recuou, nunca se espera mais de 24 h
  const disponivelEm = ultimo > 0 ? Math.min(ultimo + INTERVALO_PONTO_DIARIO_MS, agora + INTERVALO_PONTO_DIARIO_MS) : 0;
  return { disponivelEm, agora };
}

export interface PerfilApp {
  userId: string;
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  reputationPoints: number;
  reportsCount: number;
  badge: string;
  createdAt: number;
  pioneiro: boolean;
  avatar: ConfigAvatar;
  operador?: string;
  proximaPeca: { nome: string; falta: number } | null;
  admin?: boolean;
  distincao?: string; // conta com uma medalha exclusiva e todas as peças abertas (código da peça exclusiva)
  resgate: EstadoPontoDiario; // ponto diário: quando se pode resgatar o próximo
  festa?: { id: string; recebida: boolean }; // só nos dias de festa: a prenda de pontos já foi recebida?
}

/** Medalha "Pioneiro": todas as contas criadas até ao fim de 2026 (31/12 às 23:59, hora de Lisboa; em dezembro Lisboa = UTC). */
export const FIM_PIONEIROS = Date.UTC(2026, 11, 31, 23, 59, 59, 999);
export function contaPioneira(criado: number): boolean {
  return Number.isFinite(criado) && criado <= FIM_PIONEIROS;
}

export function distintivo(pontos: number): string {
  if (pontos >= 500) return 'Embaixador da Mobilidade';
  if (pontos >= 250) return 'Sentinela de Trânsito';
  if (pontos >= 100) return 'Colaborador Ativo';
  return 'Novo Observador';
}

/** Contas de administração: os e-mails vêm de PAROU_ADMIN_EMAILS (separados por vírgulas) no servidor. */
export function contaEAdmin(c: { email: string }): boolean {
  const lista = String(process.env.PAROU_ADMIN_EMAILS || '').toLowerCase().split(',').map((e) => e.trim()).filter(Boolean);
  return lista.length > 0 && lista.includes(String(c.email || '').toLowerCase());
}

// Distinções (tabela `distincoes`, escrita só no servidor): pouquíssimas linhas, por isso ficam em memória uns segundos
let cacheDistincoes: { ate: number; mapa: Map<string, string> } | null = null;
export function distincaoDe(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  if (!cacheDistincoes || cacheDistincoes.ate < Date.now()) {
    const mapa = new Map<string, string>();
    try {
      for (const l of base().prepare('SELECT utilizador_id, codigo FROM distincoes').all() as Array<{ utilizador_id: string; codigo: string }>) mapa.set(l.utilizador_id, l.codigo);
    } catch { /* a tabela ainda não existe: ninguém tem distinção */ }
    cacheDistincoes = { ate: Date.now() + 30_000, mapa };
  }
  return cacheDistincoes.mapa.get(id);
}

/** Medalha que a conta leva por defeito (até escolher outra, ou "sem medalha", no editor): a do Criador ou a da sua distinção. */
export function medalhaPorDefeito(c: { id?: string | null; email?: string | null }): string | undefined {
  if (contaEAdmin({ email: String(c.email || '') })) return 'criador';
  const codigo = distincaoDe(c.id);
  return codigo ? CATEGORIAS_AVATAR.find((cat) => cat.id === 'medalha')?.itens.find((i) => i.exclusivo && i.so === codigo)?.id : undefined;
}

/** Peças exclusivas que esta conta pode usar (as do Criador e as da sua distinção). */
export function exclusivasDaConta(c: { id: string; email: string }): string[] {
  return exclusivasDe({ admin: contaEAdmin(c), distincao: distincaoDe(c.id) });
}

export function perfilDaConta(c: Conta): PerfilApp {
  const distincao = distincaoDe(c.id);
  return {
    userId: c.id,
    uid: c.id,
    displayName: c.nome,
    email: c.email,
    ...(c.foto ? { photoURL: c.foto } : {}),
    reputationPoints: c.pontos,
    reportsCount: c.ocorrencias,
    badge: distintivo(c.pontos),
    createdAt: c.criado,
    pioneiro: contaPioneira(c.criado),
    avatar: c.avatar,
    ...(c.operador ? { operador: c.operador } : {}),
    ...(contaEAdmin(c) ? { admin: true } : {}),
    ...(distincao ? { distincao } : {}),
    proximaPeca: contaEAdmin(c) || distincao ? null : proximaPeca(c.pontos),
    resgate: estadoPontoDiario(c),
    ...festaDaConta(c.id),
  };
}

export class ErroConta extends Error {
  constructor(public codigo: string, mensagem: string, public estado = 400) {
    super(mensagem);
  }
}

const resumo = (txt: string) => crypto.createHash('sha256').update(txt).digest('hex');

// ------------------------------- palavras-passe -------------------------------
function scrypt(palavra: string, sal: Buffer, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((ok, falha) => {
    crypto.scrypt(palavra.normalize('NFKC'), sal, 64, { N, r, p, maxmem: 128 * N * r + 1024 * 1024 }, (e, k) => (e ? falha(e) : ok(k)));
  });
}

async function criarResumo(palavra: string): Promise<string> {
  const sal = crypto.randomBytes(16);
  const N = 16384, r = 8, p = 1;
  const k = await scrypt(palavra, sal, N, r, p);
  return `scrypt$${N}$${r}$${p}$${sal.toString('base64')}$${k.toString('base64')}`;
}

async function verificarPalavra(palavra: string, guardado: string): Promise<boolean> {
  const partes = guardado.split('$');
  if (partes.length !== 6 || partes[0] !== 'scrypt') return false;
  const [, N, r, p, sal, esperado] = partes;
  try {
    const k = await scrypt(palavra, Buffer.from(sal, 'base64'), Number(N), Number(r), Number(p));
    const e = Buffer.from(esperado, 'base64');
    return k.length === e.length && crypto.timingSafeEqual(k, e);
  } catch {
    return false;
  }
}

// Resumo falso para gastar o mesmo tempo quando o email não existe (não revela quem tem conta)
let resumoFalso: Promise<string> | null = null;

// ------------------------------- validações -------------------------------
export function emailValido(email: string): boolean {
  return email.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}
export function limparEmail(txt: unknown): string {
  return String(txt || '').trim().toLowerCase();
}
function validarPalavra(p: string) {
  if (p.length < 8) throw new ErroConta('palavra_curta', 'A palavra-passe tem de ter pelo menos 8 caracteres.');
  if (p.length > 200) throw new ErroConta('palavra_longa', 'A palavra-passe é demasiado longa.');
}
function limparNome(txt: unknown, email: string): string {
  const n = String(txt || '').replace(/[\u0000-\u001f<>\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (n) {
    // Ninguém se chama «PAROU», «Moderador» ou «STCP» (só o Criador, que se conhece pelo email), nem usa o nome para pôr ligações
    if (!contaEAdmin({ email }) && (nomeReservado(n) || problemaNoTexto(n))) throw new ErroConta('nome', 'Esse nome não pode ser usado. Escolhe outro.');
    return n;
  }
  const doEmail = email.split('@')[0].slice(0, 100);
  return doEmail && !nomeReservado(doEmail) && !problemaNoTexto(doEmail) ? doEmail : 'Utilizador PAROU';
}

// ------------------------------- contas -------------------------------
export function avatarDaLinha(texto: unknown, medalhaPadrao?: string): ConfigAvatar {
  let bruto: any = null;
  if (typeof texto === 'string' && texto) { try { bruto = JSON.parse(texto); } catch { bruto = null; } }
  const cfg = avatarOuPadrao(bruto);
  // Quem tem uma medalha própria (o Criador, uma distinção) leva-a por defeito, até escolher outra ou "sem medalha" no editor
  if (medalhaPadrao && !(bruto && typeof bruto === 'object' && bruto.medalha !== undefined)) cfg.medalha = medalhaPadrao;
  return cfg;
}

function lerConta(linha: any): Conta | null {
  if (!linha) return null;
  return {
    id: linha.id, email: linha.email, nome: linha.nome, foto: linha.foto || null,
    pontos: Number(linha.pontos), ocorrencias: Number(linha.ocorrencias), criado: Number(linha.criado),
    avatar: avatarDaLinha(linha.avatar, medalhaPorDefeito(linha)), operador: linha.operador || null, suspensoAte: Number(linha.suspenso_ate) || 0,
    ultimoResgate: Number(linha.ultimo_resgate) || 0,
  };
}

export function contaPorId(id: string): Conta | null {
  return lerConta(base().prepare('SELECT id, email, nome, foto, pontos, ocorrencias, criado, avatar, operador, suspenso_ate, ultimo_resgate FROM utilizadores WHERE id = ?').get(id));
}

export async function registar(emailBruto: unknown, palavra: unknown, nome: unknown): Promise<{ conta: Conta; token: string }> {
  const email = limparEmail(emailBruto);
  if (!emailValido(email)) throw new ErroConta('email_invalido', 'Escreve um email válido.');
  // O email não é confirmado no registo: um email de administração nunca se pode registar por aqui (dava logo a administração)
  if (contaEAdmin({ email })) throw new ErroConta('email_existe', 'Já existe uma conta com este email. Entra ou recupera a palavra-passe.', 409);
  const pass = String(palavra || '');
  validarPalavra(pass);
  const resumoPalavra = await criarResumo(pass);
  const id = crypto.randomUUID();
  const agora = Date.now();
  try {
    base().prepare('INSERT INTO utilizadores (id, email, palavra_passe, nome, pontos, ocorrencias, criado) VALUES (?, ?, ?, ?, 0, 0, ?)')
      .run(id, email, resumoPalavra, limparNome(nome, email), agora);
  } catch (err: any) {
    if (/UNIQUE/i.test(String(err?.message))) {
      throw new ErroConta('email_existe', 'Já existe uma conta com este email. Entra ou recupera a palavra-passe.', 409);
    }
    throw err;
  }
  const conta = contaPorId(id)!;
  return { conta, token: criarSessao(id) };
}

export async function entrar(emailBruto: unknown, palavra: unknown): Promise<{ conta: Conta; token: string }> {
  const email = limparEmail(emailBruto);
  const pass = String(palavra || '');
  const linha = base().prepare('SELECT id, palavra_passe FROM utilizadores WHERE email = ?').get(email) as { id: string; palavra_passe: string } | undefined;
  let certo = false;
  if (linha) {
    certo = await verificarPalavra(pass, linha.palavra_passe);
  } else {
    resumoFalso = resumoFalso || criarResumo('palavra-falsa-para-igualar-o-tempo');
    await verificarPalavra(pass, await resumoFalso);
  }
  if (!linha || !certo) throw new ErroConta('credenciais', 'Email ou palavra-passe incorretos.', 401);
  return { conta: contaPorId(linha.id)!, token: criarSessao(linha.id) };
}

export async function confirmarPalavra(id: string, palavra: unknown): Promise<boolean> {
  const linha = base().prepare('SELECT palavra_passe FROM utilizadores WHERE id = ?').get(id) as { palavra_passe: string } | undefined;
  return !!linha && (await verificarPalavra(String(palavra || ''), linha.palavra_passe));
}

export async function mudarPalavra(id: string, nova: unknown, manterSessao?: string) {
  const pass = String(nova || '');
  validarPalavra(pass);
  const r = await criarResumo(pass);
  emTransacao(() => {
    base().prepare('UPDATE utilizadores SET palavra_passe = ? WHERE id = ?').run(r, id);
    // Um link de recuperação pedido antes deixa de valer
    base().prepare('DELETE FROM pedidos_email WHERE utilizador_id = ?').run(id);
    // Todas as outras sessões fecham (quem tinha a palavra antiga fica de fora)
    if (manterSessao) base().prepare('DELETE FROM sessoes WHERE utilizador_id = ? AND resumo <> ?').run(id, resumo(manterSessao));
    else base().prepare('DELETE FROM sessoes WHERE utilizador_id = ?').run(id);
  });
}

export function mudarNome(id: string, nome: unknown) {
  const c = contaPorId(id);
  if (!c || String(nome ?? '').trim() === c.nome) return; // guardar o perfil sem mudar o nome
  base().prepare('UPDATE utilizadores SET nome = ? WHERE id = ?').run(limparNome(nome, c.email), id);
}

/** Apaga a conta e tudo o que é dela. As ocorrências e reclamações públicas ficam, sem o nome. */
export function apagarConta(id: string) {
  emTransacao(() => {
    for (const tabela of ['ocorrencias', 'reclamacoes']) {
      const linhas = base().prepare(`SELECT id, dados FROM ${tabela} WHERE autor_id = ?`).all(id) as Array<{ id: string; dados: string }>;
      for (const l of linhas) {
        let d: any = {};
        try { d = JSON.parse(l.dados); } catch {}
        delete d.authorId;
        d.authorName = 'Utilizador PAROU';
        base().prepare(`UPDATE ${tabela} SET dados = ?, autor_id = NULL WHERE id = ?`).run(JSON.stringify(d), l.id);
      }
    }
    // Comentários nas reclamações: o nome e o identificador ficam só em "dados", por isso também se limpam
    const comentarios = base().prepare(`SELECT id, dados FROM comentarios WHERE json_extract(dados, '$.authorId') = ?`).all(id) as Array<{ id: string; dados: string }>;
    for (const c of comentarios) {
      let d: any = {};
      try { d = JSON.parse(c.dados); } catch {}
      delete d.authorId;
      d.authorName = 'Utilizador PAROU';
      base().prepare('UPDATE comentarios SET dados = ? WHERE id = ?').run(JSON.stringify(d), c.id);
    }
    base().prepare('DELETE FROM utilizadores WHERE id = ?').run(id); // sessões, favoritos e pedidos vão atrás
  });
}

/** Guarda o avatar escolhido (as peças têm de existir e a reputação tem de chegar). */
export function mudarAvatar(id: string, entrada: unknown): ConfigAvatar {
  const c = contaPorId(id);
  if (!c) throw new ErroConta('sem_sessao', 'Entra na tua conta.', 401);
  const exclusivas = exclusivasDaConta(c);
  const r = validarAvatar(entrada, c.pontos, exclusivas.length > 0, exclusivas);
  if (!r.ok) throw new ErroConta('avatar', r.erro, 400);
  base().prepare('UPDATE utilizadores SET avatar = ? WHERE id = ?').run(JSON.stringify(r.config), id);
  return r.config;
}

const diaDeHoje = () => new Date().toISOString().slice(0, 10);

/** Dá pontos por uma ação da comunidade, com um máximo por dia e por motivo. Devolve os pontos dados. */
export function ganharPontos(id: string | undefined | null, motivo: string, pontos: number, maxPorDia: number): number {
  if (!id || pontos <= 0) return 0;
  const dia = diaDeHoje();
  const linha = base().prepare('SELECT pontos FROM ganhos_pontos WHERE utilizador_id = ? AND dia = ? AND motivo = ?').get(id, dia, motivo) as { pontos: number } | undefined;
  const jaTem = linha ? Number(linha.pontos) : 0;
  const dar = Math.max(0, Math.min(pontos, maxPorDia - jaTem));
  if (dar <= 0) return 0;
  base().prepare(`INSERT INTO ganhos_pontos (utilizador_id, dia, motivo, pontos) VALUES (?, ?, ?, ?)
    ON CONFLICT(utilizador_id, dia, motivo) DO UPDATE SET pontos = pontos + excluded.pontos`).run(id, dia, motivo, dar);
  base().prepare('UPDATE utilizadores SET pontos = pontos + ? WHERE id = ?').run(dar, id);
  return dar;
}

/**
 * Ponto diário: 1 ponto, e só se passaram 24 h desde o último resgate (a contagem recomeça de cada resgate).
 * Quem fica dias sem entrar ganha na mesma 1 ponto, não acumula. Uma só instrução SQL decide e grava, por isso
 * dois pedidos ao mesmo tempo (dois separadores, dois telemóveis) nunca dão 2 pontos.
 * Devolve a conta atualizada e se o ponto foi dado agora.
 */
export function resgatarPontoDiario(id: string, agora = Date.now()): { conta: Conta; resgatado: boolean } {
  const r = base().prepare(
    `UPDATE utilizadores SET pontos = pontos + 1, ultimo_resgate = ?
     WHERE id = ? AND (ultimo_resgate IS NULL OR ultimo_resgate <= ? OR ultimo_resgate > ?)`,
  ).run(agora, id, agora - INTERVALO_PONTO_DIARIO_MS, agora + INTERVALO_PONTO_DIARIO_MS);
  const conta = contaPorId(id);
  if (!conta) throw new ErroConta('sem_sessao', 'Entra na tua conta.', 401);
  return { conta, resgatado: Number(r.changes) > 0 };
}

// Prenda das festas (Natal, Ano Novo, Páscoa…, ver src/utils/festas.ts): uma vez por conta e por festa. Fica em ganhos_pontos com
// o dia «festa» (a chave é conta + dia + motivo), por isso a véspera e o próprio dia contam como a mesma prenda.
const motivoFesta = (id: string) => `festa:${id}`;
function festaDaConta(id: string, agora = Date.now()): { festa?: { id: string; recebida: boolean } } {
  const f = celebracaoDoDia(diaLisboa(new Date(agora)));
  if (!f) return {};
  const l = base().prepare("SELECT 1 AS n FROM ganhos_pontos WHERE utilizador_id = ? AND dia = 'festa' AND motivo = ?").get(id, motivoFesta(f.id));
  return { festa: { id: f.id, recebida: Boolean(l) } };
}
/** Dá a prenda de hoje (a data decide-a o servidor) e, se estiver por resgatar, também o ponto do dia. */
export function resgatarFesta(id: string, agora = Date.now()): { conta: Conta; dados: number } {
  const f = celebracaoDoDia(diaLisboa(new Date(agora)));
  if (!f) throw new ErroConta('sem_festa', 'Esta prenda já acabou.', 409);
  let dados = 0;
  emTransacao(() => {
    const r = base().prepare("INSERT OR IGNORE INTO ganhos_pontos (utilizador_id, dia, motivo, pontos) VALUES (?, 'festa', ?, ?)").run(id, motivoFesta(f.id), f.pontos);
    if (Number(r.changes) > 0) { base().prepare('UPDATE utilizadores SET pontos = pontos + ? WHERE id = ?').run(f.pontos, id); dados = f.pontos; }
  });
  const dia = resgatarPontoDiario(id, agora);
  return { conta: dia.conta, dados: dados + (dia.resgatado ? 1 : 0) };
}

/** Administração: marca uma conta como oficial de um operador (ou tira a marca). */
export function definirOperador(emailBruto: unknown, operador: unknown): boolean {
  const email = limparEmail(emailBruto);
  const nomeOp = String(operador ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60);
  const r = base().prepare('UPDATE utilizadores SET operador = ? WHERE email = ?').run(nomeOp || null, email);
  return Number(r.changes) > 0;
}

/** Administração: suspende uma conta (não publica, nem responde, nem vota) durante alguns dias; 0 levanta a suspensão. */
export function suspenderConta(emailBruto: unknown, dias: unknown): boolean {
  const email = limparEmail(emailBruto);
  const n = Math.max(0, Math.min(3650, Math.floor(Number(dias) || 0)));
  const ate = n > 0 ? Date.now() + n * 24 * 3600_000 : 0;
  const r = base().prepare('UPDATE utilizadores SET suspenso_ate = ? WHERE email = ?').run(ate, email);
  return Number(r.changes) > 0;
}

/** Mais uma ocorrência no perfil (os pontos vêm de ganharPontos, com limite por dia) */
export function contarOcorrencia(id: string) {
  base().prepare('UPDATE utilizadores SET ocorrencias = ocorrencias + 1 WHERE id = ?').run(id);
}

export function darPontos(id: string | undefined | null, pontos: number, novaOcorrencia = false) {
  if (!id) return;
  base().prepare('UPDATE utilizadores SET pontos = MAX(0, pontos + ?), ocorrencias = ocorrencias + ? WHERE id = ?')
    .run(pontos, novaOcorrencia ? 1 : 0, id);
}

// ------------------------------- último acesso e idioma -------------------------------
const IDIOMAS_DA_CONTA = new Set<string>(IDIOMAS);
/** Não se regista outra vez o acesso de uma conta antes de passarem estes minutos (poupa escritas) */
const INTERVALO_ACESSO_MS = 5 * 60_000;

/**
 * Regista que a conta acabou de usar a app e em que idioma (o da app, que o telemóvel envia no cookie parou_idioma).
 * Só escreve se passou o intervalo ou se o idioma mudou.
 */
export function marcarAcesso(id: string, idioma?: string | null, agora = Date.now()) {
  const lang = idioma && IDIOMAS_DA_CONTA.has(idioma) ? idioma : null;
  base().prepare(
    `UPDATE utilizadores SET ultimo_acesso = ?, idioma = COALESCE(?, idioma)
     WHERE id = ? AND (ultimo_acesso IS NULL OR ultimo_acesso < ? OR (? IS NOT NULL AND (idioma IS NULL OR idioma != ?)))`,
  ).run(agora, lang, id, agora - INTERVALO_ACESSO_MS, lang, lang);
}

export interface ContaParaAdmin { nome: string; email: string; criado: number; ultimoAcesso: number; idioma: string | null }

/** Todas as contas (da mais recente à mais antiga) para a lista do Criador: só nome, email, datas e idioma */
export function listarContasParaAdmin(limite = 20000): ContaParaAdmin[] {
  const linhas = base().prepare('SELECT nome, email, criado, ultimo_acesso, idioma FROM utilizadores ORDER BY criado DESC LIMIT ?').all(limite) as any[];
  return linhas.map((l) => ({
    nome: String(l.nome || ''),
    email: String(l.email || ''),
    criado: Number(l.criado) || 0,
    ultimoAcesso: Number(l.ultimo_acesso) || Number(l.criado) || 0,
    idioma: IDIOMAS_DA_CONTA.has(String(l.idioma)) ? String(l.idioma) : null,
  }));
}

// ------------------------------- sessões -------------------------------
function criarSessao(utilizadorId: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const agora = Date.now();
  base().prepare('INSERT INTO sessoes (resumo, utilizador_id, criada, expira, renovada) VALUES (?, ?, ?, ?, ?)')
    .run(resumo(token), utilizadorId, agora, agora + VALIDADE_SESSAO_MS, agora);
  return token;
}

/** A conta dona da sessão (e se é altura de renovar o cookie), ou null. */
export function contaDaSessao(token: string | null | undefined): { conta: Conta; renovar: boolean } | null {
  if (!token || token.length < 20 || token.length > 100) return null;
  const r = resumo(token);
  const s = base().prepare('SELECT utilizador_id, expira, renovada FROM sessoes WHERE resumo = ?').get(r) as
    | { utilizador_id: string; expira: number; renovada: number } | undefined;
  if (!s) return null;
  const agora = Date.now();
  if (s.expira < agora) {
    base().prepare('DELETE FROM sessoes WHERE resumo = ?').run(r);
    return null;
  }
  const conta = contaPorId(s.utilizador_id);
  if (!conta) return null;
  let renovar = false;
  if (agora - s.renovada > RENOVAR_APOS_MS) {
    base().prepare('UPDATE sessoes SET expira = ?, renovada = ? WHERE resumo = ?').run(agora + VALIDADE_SESSAO_MS, agora, r);
    renovar = true;
  }
  return { conta, renovar };
}

export function terminarSessao(token: string | null | undefined) {
  if (token) base().prepare('DELETE FROM sessoes WHERE resumo = ?').run(resumo(token));
}

export function limparSessoesExpiradas() {
  try {
    base().prepare('DELETE FROM sessoes WHERE expira < ?').run(Date.now());
    base().prepare('DELETE FROM pedidos_email WHERE expira < ?').run(Date.now());
  } catch {}
}

// ------------------------------- recuperar palavra-passe -------------------------------
/** Cria o pedido de recuperação; devolve o código a enviar por email (ou null se não há conta). */
export function criarPedidoRecuperacao(emailBruto: unknown): { conta: Conta; token: string } | null {
  const email = limparEmail(emailBruto);
  const linha = base().prepare('SELECT id FROM utilizadores WHERE email = ?').get(email) as { id: string } | undefined;
  if (!linha) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  emTransacao(() => {
    base().prepare('DELETE FROM pedidos_email WHERE utilizador_id = ?').run(linha.id);
    base().prepare('INSERT INTO pedidos_email (resumo, utilizador_id, expira) VALUES (?, ?, ?)').run(resumo(token), linha.id, Date.now() + 3600_000);
  });
  return { conta: contaPorId(linha.id)!, token };
}

export async function redefinirPalavra(token: unknown, nova: unknown): Promise<{ conta: Conta; token: string }> {
  const t = String(token || '');
  const r = resumo(t);
  const p = base().prepare('SELECT utilizador_id, expira FROM pedidos_email WHERE resumo = ?').get(r) as { utilizador_id: string; expira: number } | undefined;
  if (!p || p.expira < Date.now()) throw new ErroConta('pedido_invalido', 'Este link já não é válido. Pede outro.', 400);
  await mudarPalavra(p.utilizador_id, nova);
  base().prepare('DELETE FROM pedidos_email WHERE utilizador_id = ?').run(p.utilizador_id);
  return { conta: contaPorId(p.utilizador_id)!, token: criarSessao(p.utilizador_id) };
}

// ------------------------------- favoritos da conta -------------------------------
const MAX_FAVORITOS = 300;
const MAX_FAVORITO_BYTES = 8000;

export function listarFavoritos(id: string): unknown[] {
  const linhas = base().prepare('SELECT dados FROM favoritos WHERE utilizador_id = ?').all(id) as Array<{ dados: string }>;
  const out: unknown[] = [];
  for (const l of linhas) { try { out.push(JSON.parse(l.dados)); } catch {} }
  return out;
}

export function guardarFavoritos(id: string, itens: unknown): number {
  if (!Array.isArray(itens)) return 0;
  let n = 0;
  emTransacao(() => {
    const total = Number((base().prepare('SELECT COUNT(*) AS n FROM favoritos WHERE utilizador_id = ?').get(id) as any).n);
    let restantes = Math.max(0, MAX_FAVORITOS - total);
    for (const it of itens.slice(0, MAX_FAVORITOS)) {
      if (!it || typeof it !== 'object') continue;
      const fid = String((it as any).id || '');
      if (!fid || fid.length > 200) continue;
      const json = JSON.stringify(it);
      if (json.length > MAX_FAVORITO_BYTES) continue;
      const existe = base().prepare('SELECT 1 FROM favoritos WHERE utilizador_id = ? AND id = ?').get(id, fid);
      if (!existe) { if (restantes <= 0) continue; restantes--; }
      const quando = Number((it as any).updatedAt || (it as any).addedAt) || Date.now();
      base().prepare(`INSERT INTO favoritos (utilizador_id, id, dados, atualizado) VALUES (?, ?, ?, ?)
        ON CONFLICT(utilizador_id, id) DO UPDATE SET dados = excluded.dados, atualizado = excluded.atualizado`).run(id, fid, json, quando);
      n++;
    }
  });
  return n;
}

export function apagarFavorito(id: string, favoritoId: string) {
  base().prepare('DELETE FROM favoritos WHERE utilizador_id = ? AND id = ?').run(id, favoritoId);
}
