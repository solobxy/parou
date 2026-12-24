// Documentos só para a administração (estudos e rascunhos que ainda não são públicos). O conteúdo é um ficheiro JSON que só
// existe no servidor, feito de blocos (texto, números, gráfico, lista); a app sabe desenhar os blocos, não sabe o que dizem.
// Nada destes documentos vai para o repositório, que é público.
import fs from 'node:fs';
import path from 'node:path';

const pasta = () => path.join(process.env.PAROU_INTELIGENCIA || '/var/lib/parou-inteligencia', 'documentos');
const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

export interface ResumoDocumento { id: string; titulo: string; subtitulo?: string }

export function listarDocumentos(): ResumoDocumento[] {
  let nomes: string[] = [];
  try { nomes = fs.readdirSync(pasta()); } catch { return []; }
  const r: ResumoDocumento[] = [];
  for (const n of nomes.sort()) {
    const id = n.replace(/\.json$/, '');
    if (id === n || !ID.test(id)) continue;
    const d = lerDocumento(id) as { titulo?: unknown; subtitulo?: unknown } | null;
    if (d && typeof d.titulo === 'string') r.push({ id, titulo: d.titulo, ...(typeof d.subtitulo === 'string' ? { subtitulo: d.subtitulo } : {}) });
  }
  return r;
}

/** null quando não existe, o nome não é válido ou o ficheiro está estragado */
export function lerDocumento(id: string): unknown {
  if (!ID.test(id)) return null;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(pasta(), `${id}.json`), 'utf8'));
    return d && typeof d === 'object' && Array.isArray(d.blocos) ? d : null;
  } catch { return null; }
}
