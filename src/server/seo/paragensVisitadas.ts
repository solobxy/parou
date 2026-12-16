// Páginas de paragens que se indexam: só as que tiveram visitas reais nos últimos 30 dias.
// Há ~51 000 páginas de paragens quase iguais; as que ninguém visita tiravam confiança ao site no Google.
// A lista vem do painel privado de estatísticas, de madrugada, por servidor/seo/paragens_visitadas.py
// (PAROU_DATA_DIR/paragens-visitadas.json). Conta como visita: ficar 1 s ou mais, tocar em algo, ou chegar
// de outro site (ChatGPT, Google...). As outras ficam abertas a quem lá chega, só com noindex e fora do sitemap.
// Se a lista faltar, estiver velha ou parecer errada, indexa-se tudo como antes (nunca esconde por engano).
import fs from 'node:fs';
import path from 'node:path';

export const FICHEIRO_PARAGENS_VISITADAS = 'paragens-visitadas.json';
const MAX_IDADE_MS = 4 * 24 * 3600 * 1000; // a lista é refeita todas as noites; 4 dias sem ela = algo parou
const MIN_PARAGENS = 200; // abaixo disto a recolha falhou (há ~3 700 paragens visitadas por mês)
const RELER_MS = 10 * 60 * 1000;

type Estado = { conjunto: Set<string> | null; lidoEm: number; mtime: number };
let estado: Estado = { conjunto: null, lidoEm: 0, mtime: -1 };

function ficheiro(): string {
  return path.join(process.env.PAROU_DATA_DIR || '/tmp/parou-dados', FICHEIRO_PARAGENS_VISITADAS);
}

/** Lê e valida o conteúdo; devolve null se não for de confiança. */
export function validarLista(texto: string, agora = Date.now()): Set<string> | null {
  let j: any;
  try { j = JSON.parse(texto); } catch { return null; }
  if (!j || !Array.isArray(j.paragens)) return null;
  const gerado = Date.parse(String(j.gerado || ''));
  if (!Number.isFinite(gerado) || agora - gerado > MAX_IDADE_MS || gerado - agora > 3600 * 1000) return null;
  const s = new Set<string>();
  for (const p of j.paragens) if (typeof p === 'string' && /^[a-z0-9-]+\/[a-z0-9-]+$/.test(p)) s.add(p);
  return s.size >= MIN_PARAGENS ? s : null;
}

function conjunto(): Set<string> | null {
  const agora = Date.now();
  if (agora - estado.lidoEm < RELER_MS && estado.mtime !== -1) return estado.conjunto;
  estado.lidoEm = agora;
  try {
    const st = fs.statSync(ficheiro());
    if (st.mtimeMs !== estado.mtime) {
      estado = { conjunto: validarLista(fs.readFileSync(ficheiro(), 'utf8'), agora), lidoEm: agora, mtime: st.mtimeMs };
    } else if (estado.conjunto && agora - st.mtimeMs > MAX_IDADE_MS) {
      estado.conjunto = null; // o ficheiro não foi refeito: deixa de esconder
    }
  } catch {
    estado = { conjunto: null, lidoEm: agora, mtime: 0 };
  }
  return estado.conjunto;
}

/** true se a página da paragem deve ir para o Google (visitada nos últimos 30 dias, ou sem lista de confiança). */
export function paragemComVisitas(opSlug: string, paragemSlug: string): boolean {
  const s = conjunto();
  return s === null || s.has(`${opSlug}/${paragemSlug}`);
}

/** Só para testes */
export function _reporParagensVisitadas() {
  estado = { conjunto: null, lidoEm: 0, mtime: -1 };
}
