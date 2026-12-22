// Avaliações da app (1 a 5 estrelas e uma opinião livre), pedidas pelo cartão src/components/CartaoAvaliacao.tsx.
// São anónimas: guarda-se a nota, o texto, a língua, de onde veio (site, app instalada, Android) e a versão cifrada do número
// de visita, só para a mesma pessoa não contar duas vezes. Não se guarda o IP nem a conta. Só a administração as lê.
import type { Express, Request, Response } from 'express';
import crypto from 'crypto';
import { base } from './comunidade/baseDados';
import { dentroDoLimite, ipDe } from './limites';

const ORIGENS = new Set(['android', 'instalada', 'site']);
const LINGUAS = /^[a-z]{2}$/;
const MAX_TEXTO = 800;
/** Uma resposta nova da mesma pessoa em menos de 20 dias corrige a anterior em vez de contar outra vez */
const JANELA_MS = 20 * 24 * 3600_000;

let pronta: unknown = null;
function bd() {
  const b = base();
  if (pronta !== b) {
    b.exec(`CREATE TABLE IF NOT EXISTS avaliacoes (
      id TEXT PRIMARY KEY, pessoa TEXT NOT NULL, criado INTEGER NOT NULL, estrelas INTEGER NOT NULL,
      texto TEXT NOT NULL DEFAULT '', lingua TEXT NOT NULL DEFAULT 'pt', origem TEXT NOT NULL DEFAULT 'site');
      CREATE INDEX IF NOT EXISTS avaliacoes_criado ON avaliacoes(criado);
      CREATE INDEX IF NOT EXISTS avaliacoes_pessoa ON avaliacoes(pessoa, criado);`);
    pronta = b;
  }
  return b;
}

export function guardarAvaliacao(a: { pessoa: string; estrelas: number; texto?: string; lingua?: string; origem?: string }, agora = Date.now()): string {
  const b = bd();
  const texto = String(a.texto || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX_TEXTO);
  const lingua = LINGUAS.test(String(a.lingua)) ? String(a.lingua) : 'pt';
  const origem = ORIGENS.has(String(a.origem)) ? String(a.origem) : 'site';
  const ant = b.prepare('SELECT id FROM avaliacoes WHERE pessoa = ? AND criado > ? ORDER BY criado DESC LIMIT 1').get(a.pessoa, agora - JANELA_MS) as { id: string } | undefined;
  if (ant) {
    // O 1.º pedido leva só as estrelas; o 2.º junta o texto. Um pedido sem texto não apaga o que já lá está.
    b.prepare("UPDATE avaliacoes SET estrelas = ?, texto = CASE WHEN ? = '' THEN texto ELSE ? END WHERE id = ?").run(a.estrelas, texto, texto, ant.id);
    return ant.id;
  }
  const id = crypto.randomUUID();
  b.prepare('INSERT INTO avaliacoes (id, pessoa, criado, estrelas, texto, lingua, origem) VALUES (?,?,?,?,?,?,?)').run(id, a.pessoa, agora, a.estrelas, texto, lingua, origem);
  return id;
}

export function resumoAvaliacoes(agora = Date.now()) {
  const b = bd();
  const conta = (desde: number) => {
    const r = b.prepare('SELECT COUNT(*) AS n, AVG(estrelas) AS m FROM avaliacoes WHERE criado >= ?').get(desde) as { n: number; m: number | null };
    return { total: Number(r.n), media: r.m == null ? null : Math.round(Number(r.m) * 100) / 100 };
  };
  const porEstrela: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of b.prepare('SELECT estrelas AS e, COUNT(*) AS n FROM avaliacoes GROUP BY estrelas').all() as Array<{ e: number; n: number }>) porEstrela[r.e] = Number(r.n);
  return {
    ...conta(0), ultimos30Dias: conta(agora - 30 * 24 * 3600_000), porEstrela,
    comTexto: Number((b.prepare("SELECT COUNT(*) AS n FROM avaliacoes WHERE texto <> ''").get() as { n: number }).n),
    opinioes: b.prepare("SELECT id, criado, estrelas, texto, lingua, origem FROM avaliacoes WHERE texto <> '' ORDER BY criado DESC LIMIT 100").all(),
  };
}

function lerCookieVisita(req: Request): string {
  const m = /(?:^|;\s*)parou_visita=([a-f0-9-]{36})(?:;|$)/.exec(String(req.headers.cookie || ''));
  return m ? m[1] : '';
}

export function registarRotasAvaliacoes(app: Express, opcoes: { eAdmin: (req: Request) => boolean }) {
  app.post('/api/avaliacao', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const sitio = String(req.headers['sec-fetch-site'] || '');
    if (sitio && sitio !== 'same-origin') return res.status(403).json({ erro: 'Pedido de outro site.' });
    const estrelas = Number(req.body?.estrelas);
    if (!Number.isInteger(estrelas) || estrelas < 1 || estrelas > 5) return res.status(400).json({ erro: 'Escolhe de 1 a 5 estrelas.' });
    const ip = ipDe(req);
    // Uma casa ou uma escola partilham o endereço: 12 por hora chega, e trava quem quiser encher a tabela
    if (!dentroDoLimite(`avaliacao:${ip}`, 12, 3600_000) || !dentroDoLimite('avaliacao:todas', 2000, 3600_000)) return res.status(429).json({ erro: 'Demasiados pedidos.' });
    try {
      // Sem cookie, a pessoa é o endereço e o browser nesse dia, cifrados (não se guarda nenhum dos dois)
      const quem = lerCookieVisita(req) || `${ip}|${req.headers['user-agent'] || ''}|${new Date().toISOString().slice(0, 10)}`;
      const pessoa = crypto.createHash('sha256').update('avaliacao\0').update(quem).digest('hex').slice(0, 32);
      guardarAvaliacao({ pessoa, estrelas, texto: typeof req.body?.texto === 'string' ? req.body.texto : '', lingua: req.body?.lingua, origem: req.body?.origem });
      return res.json({ ok: true });
    } catch (e: any) {
      console.error('[Avaliações]', e?.message || e);
      return res.status(500).json({ erro: 'Não deu para guardar.' });
    }
  });
  app.get('/api/avaliacao/resumo', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!opcoes.eAdmin(req)) return res.status(403).json({ erro: 'Só para administração.' });
    try { return res.json(resumoAvaliacoes()); } catch (e: any) { console.error('[Avaliações]', e?.message || e); return res.status(500).json({ erro: 'Erro.' }); }
  });
}
