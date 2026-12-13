// «Autocarro não passou?»: os passageiros avisam que um autocarro não chegou a uma paragem.
// Só se escreve (POST). Não há nenhuma rota para ler estes avisos: dados de atrasos e fiabilidade nunca são públicos.
import type { Express, Request, Response } from 'express';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { dentroDoLimite, ipDe } from './limites';

const FICHEIRO = path.join(process.env.PAROU_DATA_DIR || '/tmp/parou-dados', 'autocarros-em-falta.db');
// O endereço só serve para o limite por minuto, em memória, e fica baralhado com um sal aleatório que muda a cada arranque
const SAL = crypto.randomBytes(16);
let db: DatabaseSync | null = null;
function base(): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(path.dirname(FICHEIRO), { recursive: true });
  db = new DatabaseSync(FICHEIRO);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`CREATE TABLE IF NOT EXISTS autocarros_em_falta (
    id INTEGER PRIMARY KEY AUTOINCREMENT, stop_id TEXT NOT NULL, line TEXT, scheduled_time TEXT, note TEXT, created_at TEXT NOT NULL)`);
  return db;
}
const texto = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');

export function registarRotasAutocarroEmFalta(app: Express) {
  app.post('/api/report-missing', (req: Request, res: Response) => {
    const chave = 'falta:' + crypto.createHmac('sha256', SAL).update(ipDe(req)).digest('hex').slice(0, 16);
    if (!dentroDoLimite(chave, 5, 60_000)) return res.status(429).json({ ok: false, erro: 'Demasiados avisos. Tenta daqui a pouco.' });
    const b = req.body || {};
    const stop_id = texto(b.stop_id, 120);
    if (!stop_id) return res.status(400).json({ ok: false, erro: 'Falta a paragem.' });
    base().prepare('INSERT INTO autocarros_em_falta (stop_id, line, scheduled_time, note, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(stop_id, texto(b.line, 40) || null, texto(b.scheduled_time, 40) || null, texto(b.note, 200) || null, new Date().toISOString());
    res.status(201).json({ ok: true });
  });
}
