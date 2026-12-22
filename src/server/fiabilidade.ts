// O que acontece mesmo com cada linha a cada hora, medido pela PAROU nas últimas 4 semanas (ranking.py, no servidor), junto aos troços
// do planeador: «em 10 passagens desta linha a esta hora, 4 atrasam mais de 5 minutos», e o aviso quando um transbordo tem pouca
// folga e o transporte anterior atrasa muitas vezes. Nenhuma outra app em Portugal o diz, porque ninguém mede.
//
// À vista de todos desde 22/12/2026 (decisão do Dinis). PAROU_FIABILIDADE=admin no servidor volta a mostrá-lo só à administração.
// Também se diz quando a linha passa muitas vezes ANTES da hora: quem confia no horário perde-a, e «quase nunca atrasa» enganava.
// Os ficheiros completos nunca saem do servidor.
import fs from 'node:fs';
import path from 'node:path';
import { DateTime } from 'luxon';
import { feriadoNacional } from './horarioDoDia';

const FICHEIRO = path.join(process.env.PAROU_INTELIGENCIA || '/var/lib/parou-inteligencia', 'ranking', 'fiabilidade.json');
export interface Fiabilidade { /** passagens medidas */ n: number; aHoras: number; atrasado: number; /** em 1 de cada 10 passagens o atraso é maior do que isto (min) */ p90: number }
type Tabela = Record<string, [number, number, number, number]>;

let tabela: Tabela = {};
let lidoEm = 0;
let mtime = 0;
function ler(): Tabela {
  const agora = Date.now();
  if (agora - lidoEm < 10 * 60_000) return tabela;
  lidoEm = agora;
  try {
    const m = fs.statSync(FICHEIRO).mtimeMs;
    if (m !== mtime) { tabela = JSON.parse(fs.readFileSync(FICHEIRO, 'utf8')).linhas || {}; mtime = m; }
  } catch { tabela = {}; mtime = 0; }
  return tabela;
}
/** Para os testes */
export function usarTabela(t: Tabela): void { tabela = t; lidoEm = Date.now() + 1e12; }

const OPERADOR: Record<string, string> = { cmh: 'carris_metropolitana', cm: 'carris_metropolitana', unirh: 'unir', unir: 'unir', tub_braga: 'tub_braga', stcp: 'stcp', carris: 'carris' };
/** m 6–10 h · d 10–16 h · t 16–20 h · n o resto */
export const bandaDaHora = (h: number): string => (h >= 6 && h < 10 ? 'm' : h >= 10 && h < 16 ? 'd' : h >= 16 && h < 20 ? 't' : 'n');

export function fiabilidadeDe(tripId: string | undefined, linha: string | undefined, hora: string | undefined, fimDeSemana: boolean): Fiabilidade | null {
  const op = OPERADOR[String(tripId || '').split(':')[0]];
  const h = Number(String(hora || '').slice(0, 2));
  if (!op || !linha || !Number.isFinite(h)) return null;
  const r = ler()[`${op}|${linha}|${fimDeSemana ? 'f' : 'u'}${bandaDaHora(h)}`];
  return r ? { n: r[0], aHoras: r[1], atrasado: r[2], p90: r[3] } : null;
}

const minutos = (s?: string): number | null => { const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

interface Troco { mode: string; tripId?: string; lineCode?: string; departureTime?: string; arrivalTime?: string; durationMinutes?: number }
/** Junta a fiabilidade a cópias dos percursos (o resultado do planeador fica em memória e é partilhado: não se mexe nele) */
export function comFiabilidade<R extends { legs?: Troco[] }>(rotas: R[], quando: Date): R[] {
  const dia = DateTime.fromJSDate(quando, { zone: 'Europe/Lisbon' });
  const fds = dia.weekday > 5 || feriadoNacional(dia); // nos feriados anda o horário de domingo (ranking.py separa da mesma maneira)
  return rotas.map((rota) => {
    if (!Array.isArray(rota.legs)) return rota;
    let anterior: { chega: number; atrasado: number } | null = null;
    let aPe = 0;
    const legs = rota.legs.map((leg) => {
      if (leg.mode !== 'TRANSIT') { aPe += leg.durationMinutes || 0; return leg; }
      const f = fiabilidadeDe(leg.tripId, leg.lineCode, leg.departureTime, fds);
      const parte = minutos(leg.departureTime), chega = minutos(leg.arrivalTime);
      let folga: number | undefined;
      if (anterior && parte !== null) {
        const x = (parte - anterior.chega + 1440) % 1440 - aPe;
        // Só avisa com 5 min de folga ou menos e quando pelo menos 1 em cada 4 passagens do anterior atrasa mais de 5 min
        if (x >= 0 && x <= 5 && anterior.atrasado >= 25) folga = x;
      }
      anterior = f && chega !== null ? { chega, atrasado: f.atrasado } : null;
      aPe = 0;
      return f || folga !== undefined ? { ...leg, ...(f ? { fiabilidade: { atrasado: f.atrasado, adiantado: Math.max(0, Math.round(100 - f.aHoras - f.atrasado)), p90: f.p90, n: f.n } } : {}), ...(folga !== undefined ? { folgaCurta: folga } : {}) } : leg;
    });
    return { ...rota, legs };
  });
}
