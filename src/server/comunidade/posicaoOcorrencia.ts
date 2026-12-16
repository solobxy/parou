// Onde fica uma ocorrência no mapa (26/11/2026: «há ocorrências fora do sítio, no meio do mar»). Antes o mapa punha cada
// ocorrência no centro do distrito com um desvio ao acaso de 4 a 16 km, e as de Setúbal caíam no mar da Caparica.
// Agora: as coordenadas da fonte (a Proteção Civil dá-as) ou, sem elas, a localidade escrita na ocorrência dentro do concelho,
// ou o próprio concelho (base de locais do país, continente e ilhas). Sem nada disso, a ocorrência não vai para o mapa.
import { getDatabase } from '../db/gtfsDatabase';

export interface PosicaoOcorrencia { lat: number; lon: number; aproximada: boolean }

/** Coordenadas dentro de Portugal (continente, Madeira ou Açores) */
export function dentroDePortugal(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return (lat >= 36.8 && lat <= 42.2 && lon >= -9.6 && lon <= -6.1)
    || (lat >= 32.3 && lat <= 33.2 && lon >= -17.4 && lon <= -16.2)
    || (lat >= 36.8 && lat <= 39.8 && lon >= -31.4 && lon <= -24.9);
}

const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const POVOACOES = ['cidade', 'vila', 'aldeia', 'localidade', 'bairro', 'freguesia', 'lugar'];
const memo = new Map<string, PosicaoOcorrencia | null>();
// O que não se encontra também fica guardado, mas só 30 min (no arranque a base de locais pode ainda não estar pronta).
// Antes não ficava: cada pedido da lista da Comunidade voltava a procurar todas as ocorrências sem sítio (16/12/2026:
// 25% do CPU do servidor e pedidos parados até 2,6 s).
const semSitio = new Map<string, number>();
const SEM_SITIO_MS = 30 * 60_000;

/** Localidade pelo nome (sem acentos nem maiúsculas), de preferência no concelho dado; a mais importante.
 *  Procura pelo índice de texto (locais_fts): "nome = ? COLLATE NOCASE" não tem índice e lia a tabela toda (150–600 ms). */
function localidade(db: any, nome: string, concelho: string): { lat: number; lon: number } | null {
  if (!nome || nome.length < 2) return null;
  const alvo = norm(nome);
  const fts = alvo.split(' ').filter((p) => p.length >= 2).map((p) => `"${p}"*`).join(' ');
  if (!fts) return null;
  let linhas: any[] = [];
  try {
    // o rowid é a ordem de importância: os primeiros são os mais importantes
    linhas = (db.prepare('SELECT nome, cat, sitio, lat, lon, imp FROM locais WHERE id IN (SELECT rowid FROM locais_fts WHERE locais_fts MATCH ? LIMIT 2000)').all(fts) as any[])
      .filter((l) => POVOACOES.includes(l.cat) && norm(l.nome) === alvo).sort((a, b) => b.imp - a.imp);
  } catch { return null; /* sem índice de locais */ }
  const c = norm(concelho);
  const noConcelho = linhas.filter((l) => dentroDePortugal(l.lat, l.lon) && (!c || norm(l.sitio) === c || (!l.sitio && norm(l.nome) === c)));
  const l = noConcelho[0] || (c ? null : linhas.find((x) => dentroDePortugal(x.lat, x.lon)));
  return l ? { lat: Number(l.lat), lon: Number(l.lon) } : null;
}

/** Posição de uma ocorrência guardada (ou null: fica fora do mapa) */
export function posicaoDaOcorrencia(d: any): PosicaoOcorrencia | null {
  const lat = Number(d?.latitude), lon = Number(d?.longitude);
  if (dentroDePortugal(lat, lon)) return { lat, lon, aproximada: !!d?.posicaoAproximada };
  const concelho = String(d?.concelho || '').trim();
  const local = String(d?.locationDetails || '').trim();
  const chave = `${norm(local)}|${norm(concelho)}`;
  if (memo.has(chave)) return memo.get(chave)!;
  const falhou = semSitio.get(chave);
  if (falhou && Date.now() - falhou < SEM_SITIO_MS) return null;
  let db: any;
  try { db = getDatabase(); } catch { return null; }
  let r: PosicaoOcorrencia | null = null;
  // a localidade escrita («Buarcos», «Paço de Arcos»): cada parte separada por vírgulas, da mais concreta para a mais larga
  for (const parte of local.split(/[,;·/]| - /).map((x) => x.trim()).filter(Boolean)) {
    const p = localidade(db, parte, concelho);
    if (p) { r = { ...p, aproximada: true }; break; }
  }
  // senão, o concelho (a sede: cidade ou vila com o mesmo nome)
  if (!r && concelho) {
    const p = localidade(db, concelho, '');
    if (p) r = { ...p, aproximada: true };
  }
  // só se guarda o que se encontrou (no arranque a base de locais pode ainda não estar pronta)
  if (r) { memo.set(chave, r); if (memo.size > 5000) memo.clear(); semSitio.delete(chave); }
  else { semSitio.set(chave, Date.now()); if (semSitio.size > 5000) semSitio.clear(); }
  return r;
}
