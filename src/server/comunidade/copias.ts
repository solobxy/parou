/**
 * Que cópias de segurança ficam no disco do servidor.
 *
 * Cada versão nova da app reinicia o servidor, e cada arranque fazia uma cópia completa: num dia com muitas versões
 * ficavam 20 cópias iguais dos atrasos (100 MB cada). A 30/12/2026 eram 3,9 GB com o disco a 91%.
 */
const HORA = 3600_000;
export const INTERVALO_COPIAS = 6 * HORA;

/** Quanto falta para a próxima cópia, a partir da hora da última (linha «quando=…» do INFO.txt). */
export function esperaAteProximaCopia(info: string | null, agora = Date.now()): number {
  const minimo = 2 * 60_000; // nunca logo ao arrancar, quando a app está mais ocupada
  const t = Date.parse(info?.match(/^quando=(\S+)/m)?.[1] ?? '');
  // sem hora, com hora no futuro (relógio mexido) ou com uma base que falhou: copia já
  if (!Number.isFinite(t) || t > agora || /=ERRO/.test(info!)) return minimo;
  return Math.max(minimo, t + INTERVALO_COPIAS - agora);
}

/**
 * Cópias de uma base que já não fazem falta. Fica sempre a última de cada dia, durante `dias` dias; com `porTurno`, nos
 * dois dias mais recentes fica também a última de cada 6 horas. A mais recente de todas nunca sai.
 */
export function copiasASair(ficheiros: string[], nome: string, dias: number, porTurno: boolean, agora = Date.now()): string[] {
  const re = new RegExp(`^${nome}-(\\d{4}-\\d{2}-\\d{2})(?:T(\\d{2}))?\\.db$`);
  const todas = ficheiros.filter((f) => re.test(f)).sort();
  if (!todas.length) return [];
  const dia = (f: string) => f.match(re)![1];
  const limite = new Date(agora - dias * 24 * HORA).toISOString().slice(0, 10);
  const recentes = new Set([...new Set(todas.map(dia))].slice(-2));
  const ficam = new Map<string, string>();
  for (const f of todas) {
    const d = dia(f);
    if (d < limite) continue;
    ficam.set(d, f);
    if (porTurno && recentes.has(d)) ficam.set(`${d}/${Math.floor(Number(f.match(re)![2] ?? 0) / 6)}`, f);
  }
  const manter = new Set([...ficam.values(), todas[todas.length - 1]]);
  return todas.filter((f) => !manter.has(f));
}
