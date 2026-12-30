import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import v8 from 'node:v8';
import { fileURLToPath } from 'node:url';
import type { Indice, Padrao } from './planeadorIndice';

// O índice do planeador demora ~35 s a construir e só depende da base de horários e do código que o faz. Fica guardado em disco:
// depois de uma versão nova da app, lê-se em poucos segundos em vez de deixar os percursos à espera (23/12/2026: nesse
// intervalo os pedidos demoravam 10 a 22 s e alguns voltavam sem percursos).
//
// Ficheiro: blocos [tamanho uint32][v8.serialize]. O primeiro bloco é o cabeçalho (chave e número de blocos). Só se usa se a
// chave for igual; qualquer erro a ler conta como "não há" e constrói-se de novo.

const BLOCO_PADROES = 400;
const pausa = () => new Promise<void>((r) => setImmediate(r));

/** Muda quando muda a base de horários, o código do índice ou a versão do Node. null = não se guarda (bases de teste) */
export function chaveDoIndice(db: any, construidaEm: string | null): string | null {
  if (!construidaEm) return null;
  try {
    const n = db.prepare('SELECT (SELECT MAX(id) FROM stop_times) AS h, (SELECT COUNT(*) FROM trips) AS v, (SELECT COUNT(*) FROM stops) AS p, (SELECT COUNT(*) FROM routes) AS l').get();
    const codigo = crypto.createHash('sha256');
    const aqui = path.dirname(fileURLToPath(import.meta.url));
    for (const f of ['planeadorIndice.ts', 'planeadorIndiceDisco.ts']) codigo.update(fs.readFileSync(path.join(aqui, f)));
    return [construidaEm, n.h, n.v, n.p, n.l, process.version, codigo.digest('hex').slice(0, 16)].join('|');
  } catch { return null; }
}

export async function guardarIndice(ficheiro: string, chave: string, ix: Indice): Promise<void> {
  const { db: _db, viz: _viz, vizS: _vizS, vizTodas: _vizTodas, padroes, ...resto } = ix;
  const novo = `${ficheiro}.novo`;
  const f = await fs.promises.open(novo, 'w');
  try {
    const escrever = async (x: unknown) => {
      const b = v8.serialize(x);
      const t = Buffer.alloc(4);
      t.writeUInt32LE(b.length);
      await f.write(t);
      await f.write(b);
      await pausa();
    };
    const campos = Object.entries(resto);
    const blocos = Math.ceil(padroes.length / BLOCO_PADROES);
    await escrever({ chave, campos: campos.length, blocos, padroes: padroes.length });
    for (const par of campos) await escrever(par);
    for (let i = 0; i < padroes.length; i += BLOCO_PADROES) await escrever(padroes.slice(i, i + BLOCO_PADROES));
  } finally { await f.close(); }
  await fs.promises.rename(novo, ficheiro);
}

export async function lerIndice(ficheiro: string, chave: string, db: unknown): Promise<Indice | null> {
  let f: fs.promises.FileHandle;
  try { f = await fs.promises.open(ficheiro, 'r'); } catch { return null; }
  try {
    const tamanho = Buffer.alloc(4);
    const ler = async (): Promise<any> => {
      if ((await f.read(tamanho, 0, 4, null)).bytesRead !== 4) throw new Error('ficheiro incompleto');
      const b = Buffer.allocUnsafeSlow(tamanho.readUInt32LE());
      let lidos = 0;
      while (lidos < b.length) {
        const { bytesRead } = await f.read(b, lidos, b.length - lidos, null);
        if (!bytesRead) throw new Error('ficheiro incompleto');
        lidos += bytesRead;
      }
      const x = v8.deserialize(b);
      await pausa();
      return x;
    };
    const cab = await ler();
    if (cab?.chave !== chave) return null;
    const ix: any = { db, viz: new Map(), vizS: new Map() };
    for (let i = 0; i < cab.campos; i++) { const [k, v] = await ler(); ix[k] = v; }
    const padroes: Padrao[] = [];
    for (let i = 0; i < cab.blocos; i++) for (const p of await ler()) padroes.push(p);
    if (padroes.length !== cab.padroes) throw new Error('padrões em falta');
    ix.padroes = padroes;
    return ix as Indice;
  } finally { await f.close(); }
}
