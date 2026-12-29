// Horários do Funchal: a TML publica ETA por viagem e paragem. O trip_id do horário é o da TML
// sem o sufixo de calendário (_UNE_044 vs _UNE_046). Só se marca «em direto» quando há uma única
// partida desta paragem com esse prefixo e a ETA ainda é futura.

import { pedirJsonLive } from './pedidoLive';
import { ORGANIZACAO_TML } from './tmlGoHubService';
import { semPrefixoTml } from './posicaoValida';
import { marcarFonteErro, marcarFonteOk } from './estadoFonteLive';

const URL_ETA = `https://go.tmlmobilidade.pt/hub/api/v1/${ORGANIZACAO_TML}/eta`;
const TTL_MS = 12_000;

export interface EtaFunchal {
  trip: string;
  stop: string;
  stopName: string;
  etaEpoch: number;
}

let cache: { quando: number; dados: EtaFunchal[] } = { quando: 0, dados: [] };

export function prefixoViagemHf(tripId: string): string {
  const t = semPrefixoTml(tripId).replace(/^horarios_funchal:/, '');
  return t.replace(/_[A-Z]+_\d+$/, '');
}

export function codigoParagemHf(stopId: string, stopName?: string): string[] {
  const ids = new Set<string>();
  const cru = String(stopId || '').replace(/^horarios_funchal:/, '').trim();
  if (cru) ids.add(cru.replace(/^0+/, '') || cru);
  if (cru) ids.add(cru);
  const m = /\(([^)]+)\)\s*$/.exec(String(stopName || ''));
  if (m) {
    ids.add(m[1]);
    ids.add(m[1].replace(/^0+/, '') || m[1]);
  }
  return [...ids];
}

export async function etasHorariosFunchal(): Promise<EtaFunchal[]> {
  if (Date.now() - cache.quando < TTL_MS) return cache.dados;
  try {
    const corpo = await pedirJsonLive(URL_ETA, { timeoutMs: 6_000, tentativas: 2 }) as { data?: any[] } | any[];
    const lista = Array.isArray(corpo) ? corpo : Array.isArray(corpo?.data) ? corpo.data : [];
    const agora = Date.now();
    const dados: EtaFunchal[] = [];
    for (const e of lista) {
      const trip = String(e?.trip_id || '');
      if (!trip.includes('[REUCE]')) continue;
      const etaMs = Number(e?.eta_at);
      if (!Number.isFinite(etaMs) || etaMs < agora - 90_000 || etaMs > agora + 90 * 60_000) continue;
      dados.push({
        trip: prefixoViagemHf(trip),
        stop: String(e?.stop_id || ''),
        stopName: String(e?.stop_name || ''),
        etaEpoch: Math.round(etaMs / 1000),
      });
    }
    cache = { quando: Date.now(), dados };
    marcarFonteOk('tml_eta_hf', dados.length);
    return dados;
  } catch (e) {
    marcarFonteErro('tml_eta_hf', e);
    return cache.dados;
  }
}

export function etaParaPartida(
  etas: EtaFunchal[],
  dep: { trip_id: string; stop_id: string },
  nomeParagem: string,
  idsParagem: string[],
): EtaFunchal | null {
  const prefixo = prefixoViagemHf(dep.trip_id);
  if (!prefixo) return null;
  const codigos = new Set<string>();
  for (const id of [dep.stop_id, ...idsParagem]) for (const c of codigoParagemHf(id)) codigos.add(c);
  for (const c of codigoParagemHf('', nomeParagem)) codigos.add(c);
  const candidatos = etas.filter((e) => e.trip === prefixo && codigoParagemHf(e.stop, e.stopName).some((c) => codigos.has(c)));
  if (candidatos.length !== 1) return null;
  return candidatos[0];
}
