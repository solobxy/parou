// Linhas e operadores que apareceram de novo nos horários (a base é refeita duas vezes por dia a partir dos ficheiros dos
// operadores): guarda-se o que já se conhece e publica-se o que chega, sem ninguém ter de reparar.
// Cuidado com os enganos dos ficheiros: uma linha só conta como nova quando aparece em dois dias seguidos, e quando um operador
// muda os números todos (desaparecem quase tantas como as que aparecem) não se anuncia nada, só se aprende.
import type { DatabaseSync } from 'node:sqlite';

export interface LinhaNova { numero: string; nome: string }
export interface LinhasNovas { id: string; operador: string; linhas: LinhaNova[]; operadorNovo: boolean }
export interface LinhaDaBase { feed: string; operador: string; numero: string; nome: string }

export function garantirTabelaLinhas(b: DatabaseSync): void {
  b.exec(`CREATE TABLE IF NOT EXISTS linhas_conhecidas (
    feed TEXT NOT NULL, chave TEXT NOT NULL, numero TEXT NOT NULL, nome TEXT NOT NULL, primeiro TEXT NOT NULL, ultimo TEXT NOT NULL, dias INTEGER NOT NULL DEFAULT 1, anunciada INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (feed, chave)
  )`);
}
// A FlixBus muda os números das viagens a cada época e põe autocarros extra nas festas («N1155B: Booster», publicado a 29/12/2026 como
// linha nova): aprende-se, mas não se anuncia. O mesmo para qualquer viagem de reforço.
const SEM_ANUNCIO = new Set(['flixbus_pt']);
const eReforco = (l: Pick<LinhaDaBase, 'nome'>) => /^\s*(?:booster|refor[cç]o|extra)\b/i.test(l.nome);
// Os elétricos do Porto andam há muito: a PAROU é que só os juntou a 30/12/2026. Não são novidade da STCP.
const jaExistia = (feed: string, l: Pick<LinhaDaBase, 'numero'>) => feed === 'stcp' && /^(1|18|22)$/.test(l.numero);
const chaveDe = (l: Pick<LinhaDaBase, 'numero' | 'nome'>) => (l.numero || l.nome).trim().toLowerCase();

/** Junta as linhas de hoje ao que já se conhece e devolve as que são novas. Chamar uma vez por dia (ou mais: o dia só conta uma vez). */
export function aprenderLinhas(b: DatabaseSync, hoje: string, linhas: LinhaDaBase[]): LinhasNovas[] {
  garantirTabelaLinhas(b);
  const primeiraVez = Number((b.prepare('SELECT COUNT(*) AS n FROM linhas_conhecidas').get() as { n: number }).n) === 0;
  const porFeed = new Map<string, LinhaDaBase[]>();
  for (const l of linhas) if (chaveDe(l)) porFeed.set(l.feed, [...(porFeed.get(l.feed) || []), l]);
  const saida: LinhasNovas[] = [];
  const ler = b.prepare('SELECT chave, ultimo, dias, anunciada FROM linhas_conhecidas WHERE feed = ?');
  const por = b.prepare(`INSERT INTO linhas_conhecidas (feed, chave, numero, nome, primeiro, ultimo, dias, anunciada) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(feed, chave) DO UPDATE SET nome = excluded.nome, dias = dias + (CASE WHEN ultimo <> excluded.ultimo THEN 1 ELSE 0 END), ultimo = excluded.ultimo`);
  const marcar = b.prepare('UPDATE linhas_conhecidas SET anunciada = 1 WHERE feed = ? AND chave = ?');
  b.exec('BEGIN');
  try {
    for (const [feed, lista] of porFeed) {
      const antes = new Map((ler.all(feed) as Array<{ chave: string; ultimo: string; dias: number; anunciada: number }>).map((x) => [x.chave, x]));
      const agora = new Map(lista.map((l) => [chaveDe(l), l]));
      for (const [k, l] of agora) por.run(feed, k, l.numero, l.nome, hoje, hoje, primeiraVez ? 1 : 0);
      if (primeiraVez) continue;
      const operadorNovo = ![...antes.values()].some((x) => x.anunciada);
      // já vista num dia anterior e ainda por anunciar: é mesmo nova
      const vistas = [...agora].filter(([k]) => { const x = antes.get(k); return x && !x.anunciada && x.ultimo !== hoje; });
      const calar = vistas.filter(([, l]) => SEM_ANUNCIO.has(feed) || eReforco(l) || jaExistia(feed, l));
      for (const [k] of calar) marcar.run(feed, k);
      const novas = vistas.filter((v) => !calar.includes(v));
      if (!novas.length) continue;
      const perdidas = [...antes].filter(([k, x]) => x.anunciada && !agora.has(k) && x.ultimo >= somarDias(hoje, -10)).length;
      for (const [k] of novas) marcar.run(feed, k);
      if (!operadorNovo && perdidas >= Math.max(1, novas.length * 0.5)) continue; // mudou os nomes às linhas
      saida.push({ id: `${feed}:${hoje}`, operador: novas[0][1].operador, linhas: novas.map(([, l]) => ({ numero: l.numero, nome: l.nome })), operadorNovo });
    }
    b.exec('COMMIT');
  } catch (e) { b.exec('ROLLBACK'); throw e; }
  return saida;
}
function somarDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
}
