// Rotas da comunidade: contas, favoritos na conta, ocorrências e reclamações.
import { lerDocumento, listarDocumentos } from '../documentosPrivados';
import { linguaPedida, traducoesDe } from './traducoes';
import { resumoEstatisticas, resumoDeContas } from '../estatisticas';
import { resumoAvaliacoes } from '../avaliacoes';
import { resumoFiltrosVisita } from '../robos';
import type { Express, Request, Response, NextFunction } from 'express';
import {
  Conta, ErroConta, perfilDaConta, registar, entrar, contaDaSessao, marcarAcesso, listarContasParaAdmin, terminarSessao, apagarConta, confirmarPalavra,
  mudarNome, mudarPalavra, criarPedidoRecuperacao, redefinirPalavra, listarFavoritos, guardarFavoritos, apagarFavorito,
  limparSessoesExpiradas, VALIDADE_SESSAO_MS, mudarAvatar, definirOperador, suspenderConta, contaEAdmin, resgatarPontoDiario, resgatarFesta,
} from './contas';
import {
  listarConversas, obterConversa, criarConversa, responder, votar, denunciar, bloquearAutor, listarBloqueados, desbloquear,
  apagarConteudo, filaDeModeracao, moderar,
} from './discussao';
import {
  versaoConteudo, identificarVotante, listarOcorrencias, obterOcorrencia, criarOcorrencia, votarOcorrencia,
  denunciarOcorrencia, mudarEstadoOcorrencia, apagarOcorrencia, importarOcorrenciasPublicas, listarReclamacoes,
  criarReclamacao, votarReclamacao, denunciarReclamacao, mudarEstadoReclamacao, apagarReclamacao, listarComentarios,
  criarComentario, resolverOcorrenciasPublicasAusentes,
} from './conteudo';
import { iniciarCopiasDeSeguranca } from './baseDados';
import { iniciarNovidadesAutomaticas } from './novidades';
import { iniciarAvisosAutomaticos } from './avisos';
import { emailAtivo, enviarEmail, htmlDoEmail } from './email';
import { dentroDoLimite, ipDe } from '../limites';
import { registarEvento, resumoAdmin as resumoSeguranca, descarregarRegisto } from '../registoSeguranca';
import { relatorioAParte, PERIODOS, type Periodo } from '../relatorios';

const COOKIE = 'parou_sessao';

/** Sem ?limit= devolve 50; um limite explícito fica entre 1 e 400. */
export function limiteOcorrencias(bruto: unknown): number {
  const n = Number(Array.isArray(bruto) ? bruto[0] : bruto);
  if (!Number.isFinite(n) || n <= 0) return 50;
  return Math.min(400, Math.max(1, Math.floor(n)));
}

function lerCookie(req: Request, nome: string): string | null {
  for (const parte of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nome) { try { return decodeURIComponent(v.join('=')); } catch { return null; } }
  }
  return null;
}

function https(req: Request) {
  return req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
}

function pôrCookie(req: Request, res: Response, token: string) {
  res.append('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; Max-Age=${Math.floor(VALIDADE_SESSAO_MS / 1000)}; Path=/; SameSite=Lax; HttpOnly${https(req) ? '; Secure' : ''}`);
}
function tirarCookie(req: Request, res: Response) {
  res.append('Set-Cookie', `${COOKIE}=; Max-Age=0; Path=/; SameSite=Lax; HttpOnly${https(req) ? '; Secure' : ''}`);
}

function contaDoPedido(req: Request, res: Response): Conta | null {
  const token = lerCookie(req, COOKIE);
  const s = contaDaSessao(token);
  if (!s) return null;
  if (s.renovar && token) pôrCookie(req, res, token);
  try { marcarAcesso(s.conta.id, lerCookie(req, 'parou_idioma')); } catch {}
  return s.conta;
}

function erro(res: Response, err: unknown) {
  if (err instanceof ErroConta) {
    if (err.codigo === 'credenciais') registarEvento('entrada_falhada', err.estado);
    else if (err.codigo === 'pedido_invalido') registarEvento('redefinir_falhada', err.estado);
    return res.status(err.estado).json({ erro: err.message, codigo: err.codigo });
  }
  console.error('[Comunidade] Erro:', (err as any)?.message || err);
  return res.status(500).json({ erro: 'Algo correu mal. Tenta outra vez dentro de instantes.', codigo: 'interno' });
}

/** Sem conta, o identificador vem do telemóvel e pode ser inventado: 3 votos ou denúncias por dia na mesma coisa e na mesma ligação (casa, escola ou rede móvel partilhada). */
function repetidoSemConta(tipo: string, conta: Conta | null, req: Request): boolean {
  return !conta && !dentroDoLimite(`anon-${tipo}:${ipDe(req)}:${String(req.params.id).slice(0, 128)}`, 3, 24 * 3600_000);
}

function semLimite(res: Response) {
  return res.status(429).json({ erro: 'Demasiados pedidos. Espera um pouco e tenta outra vez.', codigo: 'limite' });
}

export function registarRotasComunidade(app: Express, opcoes: { eAdmin: (req: Request) => boolean; avisosCanal?: () => Promise<unknown[]> }) {
  const { eAdmin: chaveAdmin, avisosCanal } = opcoes;
  // Administração = quem tem a chave de administração OU entrou com a conta do Criador (PAROU_ADMIN_EMAILS)
  const eAdmin = (req: Request, res: Response): boolean => {
    if (chaveAdmin(req)) return true;
    const conta = contaDoPedido(req, res);
    return !!conta && contaEAdmin(conta);
  };
  // Alguém entrou na conta que manda em tudo: o dono fica a saber na hora, por email, e o que fazer se não foi ele
  const avisarEntradaAdmin = (conta: Conta, req: Request) => {
    if (!contaEAdmin(conta) || !emailAtivo()) return;
    const quando = new Date().toLocaleString('pt-PT', { timeZone: 'Europe/Lisbon', dateStyle: 'short', timeStyle: 'short' });
    const aparelho = String(req.headers['user-agent'] || 'desconhecido').replace(/[^\x20-\x7e]/g, '').slice(0, 160);
    const linhas = [`Alguém entrou na conta do Criador da PAROU a ${quando}.`, `Aparelho: ${aparelho}`];
    const nota = 'Se foste tu, não faças nada. Se não foste, muda já a palavra-passe na app: as outras sessões fecham-se logo.';
    void enviarEmail(conta.email, 'Entrada na conta do Criador da PAROU', `${linhas.join('\n')}\n\n${nota}\n\nPAROU.PT`,
      htmlDoEmail({ previa: linhas[0], titulo: 'Entraram na tua conta', paragrafos: linhas, notas: [nota] }),
    ).catch((e) => console.error('[Conta] Aviso de entrada não saiu:', e?.message || e));
  };
  setInterval(limparSessoesExpiradas, 3600_000).unref?.();
  setTimeout(limparSessoesExpiradas, 30_000).unref?.();
  iniciarCopiasDeSeguranca();
  iniciarNovidadesAutomaticas();
  iniciarAvisosAutomaticos();

  // Tudo isto muda sempre: nunca vai para a cache. E quem escreve tem de vir do próprio site.
  app.use(['/api/conta', '/api/comunidade'], (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const origem = req.headers.origin;
      if (origem) {
        let host = '';
        try { host = new URL(String(origem)).host; } catch {}
        const meu = String(req.headers['x-forwarded-host'] || req.headers.host || '');
        const permitido = host === meu || /(^|\.)parou\.pt$/.test(host) || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
        if (!permitido) { registarEvento('origem_recusada', 403); return res.status(403).json({ erro: 'Pedido de origem não permitida.', codigo: 'origem' }); }
      }
    }
    next();
  });

  // ============================== CONTA ==============================
  app.get('/api/conta/eu', (req, res) => {
    const conta = contaDoPedido(req, res);
    res.json({ utilizador: conta ? perfilDaConta(conta) : null, emailAtivo: emailAtivo() });
  });

  // Campo isco (components/CampoIsco.tsx): um robô encheu o campo escondido. Finge-se que correu bem (para não aprender a
  // contorná-lo), não se guarda nada e fica registado no registo de segurança.
  const eRobo = (req: any, res: any, resposta: unknown, estado = 201): boolean => {
    if (String(req.headers['x-parou-isco'] || '') !== '1') return false;
    registarEvento('isco', estado, req);
    res.status(estado).json(resposta);
    return true;
  };

  app.post('/api/conta/registar', async (req, res) => {
    try {
      if (!dentroDoLimite(`registo:${ipDe(req)}`, 10, 3600_000)) return semLimite(res);
      if (eRobo(req, res, { utilizador: null }, 200)) return;
      const { conta, token } = await registar(req.body?.email, req.body?.palavraPasse, req.body?.nome);
      pôrCookie(req, res, token);
      try { marcarAcesso(conta.id, lerCookie(req, 'parou_idioma')); } catch {}
      res.json({ utilizador: perfilDaConta(conta) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/conta/entrar', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 150);
      if (!dentroDoLimite(`entrar-ip:${ipDe(req)}`, 40, 10 * 60_000) || !dentroDoLimite(`entrar-email:${email}|${ipDe(req)}`, 10, 10 * 60_000) || !dentroDoLimite(`entrar-email-total:${email}`, 100, 3600_000)) return semLimite(res);
      const { conta, token } = await entrar(email, req.body?.palavraPasse);
      avisarEntradaAdmin(conta, req);
      pôrCookie(req, res, token);
      try { marcarAcesso(conta.id, lerCookie(req, 'parou_idioma')); } catch {}
      res.json({ utilizador: perfilDaConta(conta) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/conta/sair', (req, res) => {
    terminarSessao(lerCookie(req, COOKIE));
    tirarCookie(req, res);
    res.json({ ok: true });
  });

  app.put('/api/conta/perfil', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
      if (req.body?.nome !== undefined) mudarNome(conta.id, req.body.nome);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  // Avatar da mascote (as peças têm de existir e a reputação tem de chegar)
  app.put('/api/conta/avatar', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
      if (!dentroDoLimite(`avatar:${conta.id}`, 60, 3600_000)) return semLimite(res);
      res.json({ avatar: mudarAvatar(conta.id, req.body?.avatar) });
    } catch (err) { erro(res, err); }
  });

  // Ponto diário: 1 ponto de reputação a cada 24 h (a hora decide-a o servidor)
  app.post('/api/conta/ponto-diario', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
      if (!dentroDoLimite(`ponto-diario:${conta.id}`, 30, 3600_000)) return semLimite(res);
      const r = resgatarPontoDiario(conta.id);
      res.json({ resgatado: r.resgatado, utilizador: perfilDaConta(r.conta) });
    } catch (err) { erro(res, err); }
  });

  // Prenda das festas: pontos extra, uma vez por festa (a data decide-a o servidor)
  app.post('/api/conta/festa', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
      if (!dentroDoLimite(`festa:${conta.id}`, 30, 3600_000)) return semLimite(res);
      const r = resgatarFesta(conta.id);
      res.json({ dados: r.dados, utilizador: perfilDaConta(r.conta) });
    } catch (err) { erro(res, err); }
  });

  app.put('/api/conta/palavra-passe', async (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
      if (!dentroDoLimite(`mudar-palavra:${conta.id}`, 10, 3600_000)) return semLimite(res);
      if (!(await confirmarPalavra(conta.id, req.body?.atual))) throw new ErroConta('credenciais', 'A palavra-passe atual não está certa.', 401);
      await mudarPalavra(conta.id, req.body?.nova, lerCookie(req, COOKIE) || undefined);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  // Apagar a conta (RGPD): pede a palavra-passe para confirmar
  app.delete('/api/conta', async (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
      if (!dentroDoLimite(`apagar:${conta.id}`, 8, 3600_000)) return semLimite(res);
      if (!(await confirmarPalavra(conta.id, req.body?.palavraPasse))) throw new ErroConta('credenciais', 'A palavra-passe não está certa.', 401);
      apagarConta(conta.id);
      tirarCookie(req, res);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/conta/esqueci', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 150);
      if (!dentroDoLimite(`esqueci-ip:${ipDe(req)}`, 8, 3600_000) || !dentroDoLimite(`esqueci-email:${email}`, 3, 3600_000)) return semLimite(res);
      if (!emailAtivo()) return res.json({ ok: true, enviado: false, motivo: 'O envio de emails ainda não está ativo.' });
      const pedido = criarPedidoRecuperacao(email);
      if (pedido) {
        const base = (process.env.PUBLIC_URL || 'https://parou.pt').replace(/\/$/, '');
        const ligacao = `${base}/?redefinir=${pedido.token}`;
        // Não espera pelo envio: a resposta demorava mais quando a conta existia, e isso dizia quem tem conta
        void enviarEmail(
          pedido.conta.email,
          'Recuperar a palavra-passe da PAROU',
          `Olá ${pedido.conta.nome},\n\nPediste para recuperar a palavra-passe. Abre este link (vale 1 hora):\n${ligacao}\n\nSe não foste tu, ignora este email: a tua conta continua segura.\n\nPAROU.PT`,
          htmlDoEmail({
            previa: 'Escolhe uma nova palavra-passe. O link vale 1 hora.',
            titulo: 'Recuperar a palavra-passe',
            paragrafos: [`Olá ${pedido.conta.nome},`, 'Pediste para recuperar a palavra-passe da tua conta PAROU. Toca no botão para escolheres uma nova.'],
            botao: { texto: 'Clica aqui para alterar a palavra-passe', url: ligacao },
            notas: ['O link vale 1 hora.', 'Se não foste tu, ignora este email: a tua conta continua segura.'],
          }),
        ).catch((e) => console.error('[Conta] Email de recuperação não saiu:', e?.message || e));
      }
      // Responde sempre o mesmo, haja conta ou não (não revela quem tem conta)
      res.json({ ok: true, enviado: true });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/conta/redefinir', async (req, res) => {
    try {
      if (!dentroDoLimite(`redefinir:${ipDe(req)}`, 15, 3600_000)) return semLimite(res);
      const { conta, token } = await redefinirPalavra(req.body?.codigo, req.body?.palavraPasse);
      avisarEntradaAdmin(conta, req);
      pôrCookie(req, res, token);
      res.json({ utilizador: perfilDaConta(conta) });
    } catch (err) { erro(res, err); }
  });

  // ---------- favoritos guardados na conta ----------
  app.get('/api/conta/favoritos', (req, res) => {
    const conta = contaDoPedido(req, res);
    if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
    res.json({ itens: listarFavoritos(conta.id) });
  });
  app.put('/api/conta/favoritos', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
      if (!dentroDoLimite(`favoritos:${conta.id}`, 120, 60_000)) return semLimite(res);
      res.json({ guardados: guardarFavoritos(conta.id, req.body?.itens) });
    } catch (err) { erro(res, err); }
  });
  app.delete('/api/conta/favoritos/:id', (req, res) => {
    const conta = contaDoPedido(req, res);
    if (!conta) return res.status(401).json({ erro: 'Entra na tua conta.', codigo: 'sem_sessao' });
    apagarFavorito(conta.id, String(req.params.id).slice(0, 200));
    res.json({ ok: true });
  });

  // ============================== OCORRÊNCIAS ==============================
  app.get('/api/comunidade/ocorrencias', (req, res) => {
    try {
      const admin = eAdmin(req, res);
      const limite = limiteOcorrencias(req.query.limit);
      const etag = `"o${admin ? 'a' : 'p'}${versaoConteudo()}l${limite}"`;
      if (req.headers['if-none-match'] === etag) return res.status(304).end();
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'no-cache');
      res.json({ ocorrencias: listarOcorrencias(admin, limite), limite });
    } catch (err) { erro(res, err); }
  });

  app.get('/api/comunidade/ocorrencias/:id', (req, res) => {
    try {
      const o = obterOcorrencia(req.params.id, eAdmin(req, res));
      if (!o) return res.status(404).json({ erro: 'Ocorrência não encontrada.', codigo: 'nao_existe' });
      res.json({ ocorrencia: o });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/ocorrencias', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      const ip = ipDe(req);
      if (!dentroDoLimite(`nova-ocorrencia:${ip}`, conta ? 8 : 4, 10 * 60_000) || !dentroDoLimite(`nova-ocorrencia-dia:${ip}`, 40, 24 * 3600_000)) return semLimite(res);
      if (eRobo(req, res, { id: `occ-${Date.now().toString(36)}` })) return;
      res.status(201).json({ id: criarOcorrencia(req.body, conta) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/ocorrencias/:id/voto', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`voto:${ipDe(req)}`, 60, 60_000)) return semLimite(res);
      if (repetidoSemConta('voto', conta, req)) return res.json({ success: false, status: 'already_voted' });
      res.json(votarOcorrencia(req.params.id, req.body?.acao, identificarVotante(conta, req.body?.votante), conta));
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/ocorrencias/:id/denunciar', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`denuncia:${ipDe(req)}`, 30, 3600_000)) return semLimite(res);
      if (repetidoSemConta('denuncia', conta, req)) return res.json({ success: false, status: 'Em análise' });
      res.json(denunciarOcorrencia(req.params.id, identificarVotante(conta, req.body?.denunciante), Boolean(conta)));
    } catch (err) { erro(res, err); }
  });

  app.patch('/api/comunidade/ocorrencias/:id', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      mudarEstadoOcorrencia(req.params.id, req.body?.status, { admin: eAdmin(req, res), contaId: conta?.id }, !!req.body?.zerarDenuncias);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  app.delete('/api/comunidade/ocorrencias/:id', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      apagarOcorrencia(req.params.id, { admin: eAdmin(req, res), contaId: conta?.id });
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  // ============================== RECLAMAÇÕES ==============================
  app.get('/api/comunidade/reclamacoes', (req, res) => {
    try {
      const admin = eAdmin(req, res);
      const etag = `"r${admin ? 'a' : 'p'}${versaoConteudo()}"`;
      if (req.headers['if-none-match'] === etag) return res.status(304).end();
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'no-cache');
      res.json({ reclamacoes: listarReclamacoes(admin) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/reclamacoes', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      const ip = ipDe(req);
      if (!dentroDoLimite(`nova-reclamacao:${ip}`, conta ? 6 : 3, 10 * 60_000) || !dentroDoLimite(`nova-reclamacao-dia:${ip}`, 20, 24 * 3600_000)) return semLimite(res);
      if (eRobo(req, res, { id: `rec-${Date.now().toString(36)}` })) return;
      res.status(201).json({ id: criarReclamacao(req.body, conta) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/reclamacoes/:id/voto', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`voto:${ipDe(req)}`, 60, 60_000)) return semLimite(res);
      if (repetidoSemConta('voto', conta, req)) return res.json({ votado: false });
      res.json({ votado: votarReclamacao(req.params.id, identificarVotante(conta, req.body?.votante)) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/reclamacoes/:id/denunciar', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`denuncia:${ipDe(req)}`, 30, 3600_000)) return semLimite(res);
      if (repetidoSemConta('denuncia', conta, req)) return res.json({ success: false, status: 'Em análise' });
      res.json(denunciarReclamacao(req.params.id, identificarVotante(conta, req.body?.denunciante), Boolean(conta)));
    } catch (err) { erro(res, err); }
  });

  app.patch('/api/comunidade/reclamacoes/:id', (req, res) => {
    try {
      if (!eAdmin(req, res)) return res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' });
      mudarEstadoReclamacao(req.params.id, req.body?.status, !!req.body?.zerarDenuncias);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  app.delete('/api/comunidade/reclamacoes/:id', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      apagarReclamacao(req.params.id, { admin: eAdmin(req, res), contaId: conta?.id });
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  app.get('/api/comunidade/reclamacoes/:id/comentarios', (req, res) => {
    res.json({ comentarios: listarComentarios(req.params.id) });
  });

  app.post('/api/comunidade/reclamacoes/:id/comentarios', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`comentario:${ipDe(req)}`, 10, 10 * 60_000)) return semLimite(res);
      if (eRobo(req, res, { id: `comm-${Date.now().toString(36)}` })) return;
      res.status(201).json({ id: criarComentario(req.params.id, req.body?.texto, req.body?.nome, conta) });
    } catch (err) { erro(res, err); }
  });

  // ============================== CONVERSAS (publicações e respostas) ==============================
  app.get('/api/comunidade/conversas', (req, res) => {
    try {
      if (!dentroDoLimite(`ler-conversas:${ipDe(req)}`, 240, 60_000)) return semLimite(res);
      const lista = listarConversas(contaDoPedido(req, res), eAdmin(req, res), (req.query || {}) as any);
      res.json({ ...lista, ...traducoesDe(linguaPedida(req.query?.lang), lista.itens) });
    } catch (err) { erro(res, err); }
  });

  app.get('/api/comunidade/conversas/:id', (req, res) => {
    try {
      if (!dentroDoLimite(`ler-conversas:${ipDe(req)}`, 240, 60_000)) return semLimite(res);
      const c = obterConversa(contaDoPedido(req, res), eAdmin(req, res), req.params.id);
      if (!c) return res.status(404).json({ erro: 'Publicação não encontrada.', codigo: 'nao_existe' });
      res.json({ ...c, ...traducoesDe(linguaPedida(req.query?.lang), [c.publicacao], c.respostas) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/conversas', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`nova-conversa:${ipDe(req)}`, 12, 10 * 60_000)) return semLimite(res);
      if (eRobo(req, res, { id: `pub-${Date.now().toString(36)}` })) return;
      res.status(201).json({ id: criarConversa(conta, req.body) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/conversas/:id/respostas', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`nova-resposta:${ipDe(req)}`, 40, 10 * 60_000)) return semLimite(res);
      if (eRobo(req, res, { id: `res-${Date.now().toString(36)}` })) return;
      res.status(201).json({ id: responder(conta, req.params.id, req.body?.paiId, req.body?.texto) });
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/votos', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`voto-conversa:${ipDe(req)}`, 120, 60_000)) return semLimite(res);
      res.json(votar(conta, req.body?.alvoId, req.body?.valor));
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/denuncias', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`denuncia-conversa:${ipDe(req)}`, 30, 3600_000)) return semLimite(res);
      res.json(denunciar(conta, req.body?.alvoId, req.body?.motivo));
    } catch (err) { erro(res, err); }
  });

  app.post('/api/comunidade/bloquear', (req, res) => {
    try {
      const conta = contaDoPedido(req, res);
      if (!dentroDoLimite(`bloquear:${ipDe(req)}`, 60, 3600_000)) return semLimite(res);
      bloquearAutor(conta, req.body?.alvoId);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  app.get('/api/comunidade/bloqueados', (req, res) => {
    res.json({ itens: listarBloqueados(contaDoPedido(req, res)) });
  });

  app.delete('/api/comunidade/bloqueados/:ref', (req, res) => {
    try {
      desbloquear(contaDoPedido(req, res), req.params.ref);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  app.delete('/api/comunidade/conteudo/:id', (req, res) => {
    try {
      apagarConteudo(contaDoPedido(req, res), eAdmin(req, res), req.params.id);
      res.json({ ok: true });
    } catch (err) { erro(res, err); }
  });

  // ---------- administração (só com a chave de administração) ----------
  const soAdmin = (req: Request, res: Response): boolean => {
    if (eAdmin(req, res)) return true;
    res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' });
    return false;
  };
  // Avisos que valem um post no canal do WhatsApp (greves, mau tempo grave, incêndios importantes…).
  // Abre com a chave de administração ou com a conta do Criador.
  app.get('/api/comunidade/admin/avisos-canal', async (req, res) => {
    if (!eAdmin(req, res)) return void res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' });
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ itens: avisosCanal ? await avisosCanal() : [] });
    } catch (err) { erro(res, err); }
  });
  // Estatísticas de utilizadores (pessoas que abrem a app + contas criadas). Chave de administração ou conta do Criador.
  // Estrelas e opiniões: aqui (e não só em /api/avaliacao/resumo, que pede a chave do servidor) para quem entra com a conta do Criador
  app.get('/api/comunidade/admin/avaliacoes', (req, res) => {
    try {
      if (!eAdmin(req, res)) return res.status(403).json({ erro: 'Só para administração.' });
      res.json(resumoAvaliacoes());
    } catch (err) { erro(res, err); }
  });

  app.get('/api/comunidade/admin/estatisticas', (req, res) => {
    if (!eAdmin(req, res)) return void res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' });
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ...resumoEstatisticas(), contas: resumoDeContas(), robosFiltradosHoje: resumoFiltrosVisita() });
    } catch (err) { erro(res, err); }
  });
  // Registo de segurança (só totais, rotas e códigos de origem do dia; nunca IPs). Chave de administração ou conta do Criador.
  // Relatórios (dia, semana, mês, trimestre, ano, 2 e 3 anos, desde sempre): atrasos, pontualidade, avisos, greves e viagens
  app.get('/api/comunidade/admin/relatorio', async (req, res) => {
    if (!eAdmin(req, res)) { registarEvento('admin_negado', 403); return void res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' }); }
    try {
      const periodo = String(req.query.periodo || 'semana');
      if (!(periodo in PERIODOS)) return void res.status(400).json({ erro: 'Período desconhecido.', codigo: 'pedido' });
      res.setHeader('Cache-Control', 'no-store');
      res.json(await relatorioAParte(periodo as Periodo));
    } catch { res.status(500).json({ erro: 'Não foi possível fazer o relatório.', codigo: 'interno' }); }
  });

  // Documentos privados (estudos por publicar): só existem no servidor, ver src/server/documentosPrivados.ts
  app.get(['/api/comunidade/admin/documentos', '/api/comunidade/admin/documentos/:id'], (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (!eAdmin(req, res)) { registarEvento('admin_negado', 403); return void res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' }); }
    const { id } = req.params as { id?: string };
    if (!id) return void res.json({ documentos: listarDocumentos() });
    const d = lerDocumento(id);
    if (!d) return void res.status(404).json({ erro: 'Documento não encontrado.', codigo: 'nao_encontrado' });
    res.json(d);
  });

  app.get('/api/comunidade/admin/seguranca', (req, res) => {
    if (!eAdmin(req, res)) { registarEvento('admin_negado', 403); return void res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' }); }
    try {
      descarregarRegisto();
      res.setHeader('Cache-Control', 'no-store');
      res.json(resumoSeguranca());
    } catch { res.status(500).json({ erro: 'Sem registo de segurança neste momento.', codigo: 'interno' }); }
  });
  // Lista de todas as contas (nome, email, datas e idioma) para o Criador. Só administração; nunca vai para a cache.
  app.get('/api/comunidade/admin/contas', (req, res) => {
    if (!eAdmin(req, res)) return void res.status(403).json({ erro: 'Só para administração.', codigo: 'proibido' });
    try {
      res.setHeader('Cache-Control', 'no-store');
      const contas = listarContasParaAdmin();
      res.json({ geradoEm: new Date().toISOString(), total: contas.length, contas });
    } catch (err) { erro(res, err); }
  });
  app.get('/api/comunidade/admin/fila', (req, res) => {
    if (!soAdmin(req, res)) return;
    try { res.json(filaDeModeracao()); } catch (err) { erro(res, err); }
  });
  app.post('/api/comunidade/admin/moderar', (req, res) => {
    if (!soAdmin(req, res)) return;
    try { moderar(req.body?.alvoId, req.body?.acao); res.json({ ok: true }); } catch (err) { erro(res, err); }
  });
  app.post('/api/comunidade/admin/operador', (req, res) => {
    if (!soAdmin(req, res)) return;
    try { res.json({ ok: definirOperador(req.body?.email, req.body?.operador) }); } catch (err) { erro(res, err); }
  });
  app.post('/api/comunidade/admin/suspender', (req, res) => {
    if (!soAdmin(req, res)) return;
    try { res.json({ ok: suspenderConta(req.body?.email, req.body?.dias) }); } catch (err) { erro(res, err); }
  });
}

export { importarOcorrenciasPublicas, resolverOcorrenciasPublicasAusentes };
