// Escolher a transportadora («só a UNIR»): quem tem o passe de uma empresa, ou prefere o percurso dela, não quer ver só a que chega primeiro.
// Pedido de um passageiro na Comunidade (30/12/2026): Freamunde → Pólo Universitário só mostrava a 111 (Tâmega e Sousa) e nunca a 6613 (UNIR).
import type { Indice } from './planeadorIndice';

export interface OperadorDaViagem { id: string; nome: string }
/** O operador como a app o conhece, a partir do feed das viagens */
export const operadorDoFeed = (feed: string): string => (feed === 'unirh' ? 'unir' : feed === 'cmh' || feed === 'cm' ? 'carris_metropolitana' : feed);
/** «Tâmega e Sousa (Transdev e outros)» → «Tâmega e Sousa» */
export const nomeCurtoOperador = (nome: string): string => nome.replace(/\s*\([^)]*\)\s*$/, '').replace(/^CP\s*[-–]\s*Comboios de Portugal$/i, 'CP').trim() || nome;

/**
 * Operadores com uma ligação direta (sem transbordos) entre estas paragens que ainda parta até `ate`, e a hora da primeira.
 * Percorre só as linhas que passam perto da origem.
 */
export function operadoresDiretos(ix: Indice, origens: Array<{ stop: number; t: number }>, destinos: Iterable<number>, dias: Array<{ desvio: number; ativo: (feed: string) => Set<string> }>, ate: number): Map<string, { dep: number; modo: number }> {
  const alvo = new Set(destinos);
  const out = new Map<string, { dep: number; modo: number }>();
  for (const o of origens) {
    for (let j = ix.psStart[o.stop]; j < ix.psStart[o.stop + 1]; j++) {
      const pd = ix.padroes[ix.psPat[j]], pos = ix.psPos[j], nS = pd.stops.length;
      if (pd.freq) continue;
      let chega = false;
      for (let k = pos + 1; k < nS && !chega; k++) if (alvo.has(pd.stops[k])) chega = true;
      if (!chega) continue;
      const op = operadorDoFeed(pd.feed), atual = out.get(op);
      for (const dia of dias) {
        const ac = dia.ativo(pd.feed);
        for (let i = 0; i < pd.nT; i++) {
          const bruto = pd.dep[i * nS + pos];
          if (dia.desvio > 0 && bruto < 86400) continue;
          const d = bruto - dia.desvio;
          if (d < o.t || d > ate || pd.pick[i * nS + pos] || !ac.has(pd.service[i])) continue;
          const a = out.get(op);
          if (!a || d < a.dep) out.set(op, { dep: d, modo: pd.modo });
          break; // as viagens de um padrão vêm por ordem de partida
        }
      }
      if (atual && !out.get(op)) out.set(op, atual);
    }
  }
  return out;
}
