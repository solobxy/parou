// Base de dados da comunidade (contas, sessões, favoritos na conta, ocorrências e reclamações).
// Fica num ficheiro SQLite à parte (comunidade.db) na pasta de dados do servidor, separado dos
// horários: os horários são refeitos todos os dias, estes dados nunca podem ser substituídos.
import { copiasASair, esperaAteProximaCopia, INTERVALO_COPIAS } from './copias';
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { Worker } from 'node:worker_threads';

const PASTA = process.env.PAROU_DATA_DIR || '/tmp/parou-dados';
export const FICHEIRO_COMUNIDADE = path.join(PASTA, 'comunidade.db');
const PASTA_COPIAS = path.join(PASTA, 'copias');

let db: DatabaseSync | null = null;

export function base(): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(PASTA, { recursive: true });
  const nova = new DatabaseSync(FICHEIRO_COMUNIDADE);
  nova.exec('PRAGMA journal_mode = WAL;');
  nova.exec('PRAGMA busy_timeout = 5000;');
  nova.exec('PRAGMA synchronous = FULL;'); // contas e reclamações: nunca se perde uma gravação
  nova.exec('PRAGMA foreign_keys = ON;');
  nova.exec(`
    CREATE TABLE IF NOT EXISTS utilizadores (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      palavra_passe TEXT NOT NULL,
      nome TEXT NOT NULL,
      foto TEXT,
      pontos INTEGER NOT NULL DEFAULT 0,
      ocorrencias INTEGER NOT NULL DEFAULT 0,
      criado INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessoes (
      resumo TEXT PRIMARY KEY,
      utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      criada INTEGER NOT NULL,
      expira INTEGER NOT NULL,
      renovada INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessoes_utilizador ON sessoes (utilizador_id);
    CREATE TABLE IF NOT EXISTS pedidos_email (
      resumo TEXT PRIMARY KEY,
      utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      expira INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS favoritos (
      utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      dados TEXT NOT NULL,
      atualizado INTEGER NOT NULL,
      PRIMARY KEY (utilizador_id, id)
    );
    CREATE TABLE IF NOT EXISTS ocorrencias (
      id TEXT PRIMARY KEY,
      dados TEXT NOT NULL,
      momento INTEGER NOT NULL,
      id_externo TEXT,
      autor_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ocorrencias_momento ON ocorrencias (momento DESC);
    CREATE INDEX IF NOT EXISTS idx_ocorrencias_externo ON ocorrencias (id_externo);
    CREATE INDEX IF NOT EXISTS idx_ocorrencias_autor ON ocorrencias (autor_id);
    CREATE TABLE IF NOT EXISTS reclamacoes (
      id TEXT PRIMARY KEY,
      dados TEXT NOT NULL,
      momento INTEGER NOT NULL,
      autor_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_reclamacoes_momento ON reclamacoes (momento DESC);
    CREATE INDEX IF NOT EXISTS idx_reclamacoes_autor ON reclamacoes (autor_id);
    CREATE TABLE IF NOT EXISTS comentarios (
      id TEXT PRIMARY KEY,
      reclamacao_id TEXT NOT NULL REFERENCES reclamacoes(id) ON DELETE CASCADE,
      dados TEXT NOT NULL,
      momento INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_comentarios_reclamacao ON comentarios (reclamacao_id, momento);

    -- Conversas da comunidade: publicações com respostas em cadeia, votos, denúncias e bloqueios.
    -- Quando uma conta é apagada, o conteúdo fica mas sem autor ("Utilizador PAROU").
    CREATE TABLE IF NOT EXISTS publicacoes (
      id TEXT PRIMARY KEY,
      autor_id TEXT REFERENCES utilizadores(id) ON DELETE SET NULL,
      titulo TEXT NOT NULL,
      texto TEXT NOT NULL DEFAULT '',
      tipo TEXT NOT NULL DEFAULT 'conversa',
      operador TEXT,
      linha TEXT,
      concelho TEXT,
      distrito TEXT,
      lat REAL,
      lon REAL,
      criado INTEGER NOT NULL,
      pontos INTEGER NOT NULL DEFAULT 0,
      respostas INTEGER NOT NULL DEFAULT 0,
      denuncias INTEGER NOT NULL DEFAULT 0,
      revisto INTEGER NOT NULL DEFAULT 0,
      estado TEXT NOT NULL DEFAULT 'visivel'
    );
    CREATE INDEX IF NOT EXISTS idx_publicacoes_criado ON publicacoes (criado DESC);
    CREATE INDEX IF NOT EXISTS idx_publicacoes_autor ON publicacoes (autor_id, criado);
    CREATE INDEX IF NOT EXISTS idx_publicacoes_operador ON publicacoes (operador, criado DESC);
    CREATE TABLE IF NOT EXISTS respostas (
      id TEXT PRIMARY KEY,
      publicacao_id TEXT NOT NULL REFERENCES publicacoes(id) ON DELETE CASCADE,
      pai_id TEXT,
      autor_id TEXT REFERENCES utilizadores(id) ON DELETE SET NULL,
      texto TEXT NOT NULL DEFAULT '',
      oficial TEXT,
      criado INTEGER NOT NULL,
      profundidade INTEGER NOT NULL DEFAULT 0,
      pontos INTEGER NOT NULL DEFAULT 0,
      denuncias INTEGER NOT NULL DEFAULT 0,
      revisto INTEGER NOT NULL DEFAULT 0,
      estado TEXT NOT NULL DEFAULT 'visivel'
    );
    CREATE INDEX IF NOT EXISTS idx_respostas_publicacao ON respostas (publicacao_id, criado);
    CREATE INDEX IF NOT EXISTS idx_respostas_autor ON respostas (autor_id, criado);
    CREATE TABLE IF NOT EXISTS votos_comunidade (
      alvo_id TEXT NOT NULL,
      utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      valor INTEGER NOT NULL,
      criado INTEGER NOT NULL,
      PRIMARY KEY (alvo_id, utilizador_id)
    );
    CREATE INDEX IF NOT EXISTS idx_votos_utilizador ON votos_comunidade (utilizador_id);
    CREATE TABLE IF NOT EXISTS denuncias_comunidade (
      alvo_id TEXT NOT NULL,
      utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      motivo TEXT NOT NULL,
      criado INTEGER NOT NULL,
      PRIMARY KEY (alvo_id, utilizador_id)
    );
    CREATE TABLE IF NOT EXISTS bloqueios (
      utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      bloqueado_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      criado INTEGER NOT NULL,
      PRIMARY KEY (utilizador_id, bloqueado_id)
    );
    -- Pontos de reputação ganhos por dia e por motivo (para haver um limite diário e ninguém "fabricar" pontos)
    CREATE TABLE IF NOT EXISTS ganhos_pontos (
      utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
      dia TEXT NOT NULL,
      motivo TEXT NOT NULL,
      pontos INTEGER NOT NULL,
      PRIMARY KEY (utilizador_id, dia, motivo)
    );
    -- Distinções ligadas a uma conta (uma medalha exclusiva e todas as peças do avatar abertas). Só se escrevem no servidor,
    -- nunca pela app; o código é o da peça exclusiva (ver avatarCatalogo: campo "so").
    CREATE TABLE IF NOT EXISTS distincoes (
      utilizador_id TEXT PRIMARY KEY REFERENCES utilizadores(id) ON DELETE CASCADE,
      codigo TEXT NOT NULL
    );
  `);
  migrar(nova);
  db = nova;
  return nova;
}

/** Alterações à base de dados que se fazem uma só vez (o número fica guardado em PRAGMA user_version). */
function migrar(b: DatabaseSync) {
  const versao = Number((b.prepare('PRAGMA user_version').get() as any)?.user_version || 0);
  if (versao < 1) {
    // A reputação passa a começar a zero: as contas que já existiam tinham 50 pontos de partida.
    // Antes de mexer, guarda-se uma cópia do ficheiro (se já tinha contas).
    try {
      const n = Number((b.prepare('SELECT COUNT(*) AS n FROM utilizadores').get() as any)?.n || 0);
      if (n > 0) {
        fs.mkdirSync(PASTA_COPIAS, { recursive: true });
        b.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        fs.copyFileSync(FICHEIRO_COMUNIDADE, path.join(PASTA_COPIAS, 'comunidade-antes-da-reputacao-a-zero.db'));
      }
    } catch (err: any) {
      console.warn('[Comunidade] Não foi possível guardar a cópia antes da migração:', err?.message || err);
    }
    b.exec('UPDATE utilizadores SET pontos = MAX(0, pontos - 50)');
    b.exec('PRAGMA user_version = 1');
  }
  if (versao < 2) {
    // Avatar da conta, conta oficial de operador (resposta oficial) e suspensão temporária
    const colunas = (b.prepare('PRAGMA table_info(utilizadores)').all() as Array<{ name: string }>).map((c) => c.name);
    if (!colunas.includes('avatar')) b.exec('ALTER TABLE utilizadores ADD COLUMN avatar TEXT');
    if (!colunas.includes('operador')) b.exec('ALTER TABLE utilizadores ADD COLUMN operador TEXT');
    if (!colunas.includes('suspenso_ate')) b.exec('ALTER TABLE utilizadores ADD COLUMN suspenso_ate INTEGER');
    b.exec('PRAGMA user_version = 2');
  }
  if (versao < 3) {
    // Imagens nas publicações (só as da própria PAROU nas novidades: lista de caminhos em JSON)
    const colunas = (b.prepare('PRAGMA table_info(publicacoes)').all() as Array<{ name: string }>).map((c) => c.name);
    if (!colunas.includes('imagens')) b.exec('ALTER TABLE publicacoes ADD COLUMN imagens TEXT');
    b.exec('PRAGMA user_version = 3');
  }
  if (versao < 4) {
    // Ponto diário: instante (ms) em que a conta resgatou o último ponto (vazio = ainda nunca resgatou)
    const colunas = (b.prepare('PRAGMA table_info(utilizadores)').all() as Array<{ name: string }>).map((c) => c.name);
    if (!colunas.includes('ultimo_resgate')) b.exec('ALTER TABLE utilizadores ADD COLUMN ultimo_resgate INTEGER');
    b.exec('PRAGMA user_version = 4');
  }
  if (versao < 5) {
    // Idioma preferido (o da app no último acesso) e instante do último acesso de cada conta, para a lista de contas do Criador.
    // As contas que já existiam ficam com o último acesso da sessão mais recente (ou a data de criação) e sem idioma até voltarem a abrir a app.
    const colunas = (b.prepare('PRAGMA table_info(utilizadores)').all() as Array<{ name: string }>).map((c) => c.name);
    if (!colunas.includes('idioma')) b.exec('ALTER TABLE utilizadores ADD COLUMN idioma TEXT');
    if (!colunas.includes('ultimo_acesso')) {
      b.exec('ALTER TABLE utilizadores ADD COLUMN ultimo_acesso INTEGER');
      b.exec('UPDATE utilizadores SET ultimo_acesso = COALESCE((SELECT MAX(renovada) FROM sessoes WHERE sessoes.utilizador_id = utilizadores.id), criado)');
    }
    b.exec('PRAGMA user_version = 5');
  }
}

/** Executa várias gravações como uma só: ou ficam todas, ou nenhuma. */
export function emTransacao<T>(f: () => T): T {
  const b = base();
  b.exec('BEGIN IMMEDIATE');
  try {
    const r = f();
    b.exec('COMMIT');
    return r;
  } catch (err) {
    try { b.exec('ROLLBACK'); } catch {}
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------
// Cópias de segurança: de 6 em 6 horas, uma cópia completa e consistente de cada base de dados
// de pessoas (contas e comunidade, cópia dos favoritos de cada telemóvel, subscrições de avisos).
// Nos últimos 2 dias guarda-se uma de cada 6 horas e, para trás, a última de cada dia até ao número de dias de cada base
// (copias.ts). Reiniciar a app (uma versão nova) não faz outra cópia se a última tiver menos de 6 horas.
// A pasta copias/ultima tem sempre o conjunto mais recente, já verificado: é essa que o GitHub
// vai buscar todas as noites (cifrada) para existir também fora do servidor.
// ---------------------------------------------------------------------------------------------
const BASES_A_COPIAR = [
  { nome: 'comunidade', dias: 30, porTurno: true, ficheiro: FICHEIRO_COMUNIDADE },
  { nome: 'utilizadores', dias: 30, porTurno: true, ficheiro: path.join(PASTA, 'utilizadores.db') },
  { nome: 'push', dias: 30, porTurno: true, ficheiro: path.join(PASTA, 'push.db') },
  // arquivo de avisos, greves e notícias e atrasos medidos: só crescem (cada cópia tem tudo o que as anteriores tinham), por
  // isso basta a última de cada um dos últimos 3 dias aqui; o GitHub guarda as dos últimos 14 dias (copia-privada.yml em parou-dados)
  { nome: 'historico', dias: 2, porTurno: false, ficheiro: path.join(PASTA, 'historico.db') },
  { nome: 'atrasos', dias: 2, porTurno: false, ficheiro: path.join(PASTA, 'atrasos.db') },
];

// A cópia corre numa linha à parte (worker): com as bases a crescer durante anos, copiar e conferir demora segundos e não pode
// parar a app enquanto isso.
const COPIAR = `
const { workerData, parentPort } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const { ficheiro, destino } = workerData;
const temporario = destino + '.novo';
try { fs.rmSync(temporario, { force: true }); } catch {}
const b = new DatabaseSync(ficheiro);
try { b.exec('PRAGMA busy_timeout = 5000;'); b.exec("VACUUM INTO '" + temporario.replace(/'/g, "''") + "'"); } finally { try { b.close(); } catch {} }
// Confirma que a cópia abre e está íntegra antes de a aceitar
const t = new DatabaseSync(temporario);
let r; try { r = t.prepare('PRAGMA integrity_check').get().integrity_check; } finally { t.close(); }
if (r !== 'ok') throw new Error('cópia com problemas: ' + r);
fs.renameSync(temporario, destino);
parentPort.postMessage('ok');
`;
async function copiarBase(ficheiro: string, destino: string): Promise<boolean> {
  if (!fs.existsSync(ficheiro)) return false;
  await new Promise<void>((ok, falha) => {
    const w = new Worker(COPIAR, { eval: true, execArgv: ['--no-warnings'], workerData: { ficheiro, destino } });
    const limite = setTimeout(() => { void w.terminate(); falha(new Error('a cópia demorou mais de 10 minutos')); }, 10 * 60_000);
    w.once('message', () => { clearTimeout(limite); ok(); });
    w.once('error', (e) => { clearTimeout(limite); falha(e); });
    w.once('exit', (c) => { clearTimeout(limite); falha(new Error(`a cópia acabou sem responder (${c})`)); });
  });
  return true;
}

function limparCopiasAntigas(nome: string, dias: number, porTurno: boolean) {
  const todos = fs.readdirSync(PASTA_COPIAS);
  // cópias que ficaram a meio (disco cheio, servidor desligado): só uma corre de cada vez e esta já acabou
  const aMeio = todos.filter((f) => f.startsWith(`${nome}-`) && f.endsWith('.db.novo'));
  for (const f of [...copiasASair(todos, nome, dias, porTurno), ...aMeio]) {
    try { fs.rmSync(path.join(PASTA_COPIAS, f), { force: true }); } catch {}
  }
}

let aCopiar = false;
export async function fazerCopia(): Promise<void> {
  if (aCopiar) return;
  aCopiar = true;
  try {
    fs.mkdirSync(path.join(PASTA_COPIAS, 'ultima'), { recursive: true });
    const agora = new Date();
    const carimbo = agora.toISOString().slice(0, 13); // 2026-10-11T01
    const resumo: string[] = [`quando=${agora.toISOString()}`];
    for (const b of BASES_A_COPIAR) {
      try {
        const destino = path.join(PASTA_COPIAS, `${b.nome}-${carimbo}.db`);
        if (!(await copiarBase(b.ficheiro, destino))) { resumo.push(`${b.nome}=sem_ficheiro`); continue; }
        fs.copyFileSync(destino, path.join(PASTA_COPIAS, 'ultima', `${b.nome}.db.novo`));
        fs.renameSync(path.join(PASTA_COPIAS, 'ultima', `${b.nome}.db.novo`), path.join(PASTA_COPIAS, 'ultima', `${b.nome}.db`));
        resumo.push(`${b.nome}=ok(${fs.statSync(destino).size}b)`);
        limparCopiasAntigas(b.nome, b.dias, b.porTurno);
      } catch (err: any) {
        resumo.push(`${b.nome}=ERRO`);
        console.warn(`[Cópias] Erro na cópia de ${b.nome}:`, err?.message || err);
      }
    }
    fs.writeFileSync(path.join(PASTA_COPIAS, 'ultima', 'INFO.txt'), resumo.join('\n') + '\n');
    console.log(`[Cópias] ${resumo.join(' ')}`);
  } catch (err: any) {
    console.warn('[Cópias] Erro ao fazer a cópia de segurança:', err?.message || err);
  } finally { aCopiar = false; }
}

export function iniciarCopiasDeSeguranca() {
  let info: string | null = null;
  try { info = fs.readFileSync(path.join(PASTA_COPIAS, 'ultima', 'INFO.txt'), 'utf8'); } catch {}
  setTimeout(() => {
    void fazerCopia();
    setInterval(() => void fazerCopia(), INTERVALO_COPIAS).unref?.();
  }, esperaAteProximaCopia(info)).unref?.();
}
