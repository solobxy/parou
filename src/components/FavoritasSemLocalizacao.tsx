import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, RefreshCw, Star } from 'lucide-react';
import { LineChip } from './LineChip';
import { t } from '../i18n';
import { getLocalFavorites } from '../services/favoritesService';
import { getFavoriteStopIds } from '../services/pertoApi';
import { fetchStopDepartures, type ApiStopDeparture } from '../services/transitApi';
import { formatTransitName, sortDepartures, destinoLegivel, parseDepartureTime } from '../utils/transitFormatter';
import { nomeParagemFixada, type ParagemComNome } from '../utils/paragemFixada';
import { EstadoPartida } from './EstadoPartida';

/** Paragem favorita com o que se sabe dela (nome, operador e posição, se foi guardada no Perto) */
export interface ParagemFavorita {
  id: string;
  nome: string;
  operador?: string;
  lat?: number;
  lon?: number;
  modo?: string;
}

/** As paragens favoritas, pela ordem em que foram guardadas (no máximo 6) */
export function paragensFavoritas(max = 6, perto?: ParagemComNome[]): ParagemFavorita[] {
  const ids = Array.from(getFavoriteStopIds()).map((id) => (id.startsWith('stop-') ? id.slice(5) : id));
  const meta = new Map(getLocalFavorites().filter((f) => f.category === 'paragens' || f.type === 'paragem' || f.type === 'estacao')
    .map((f) => [f.id.startsWith('stop-') ? f.id.slice(5) : f.id, f] as const));
  const vistos = new Set<string>();
  const lista: ParagemFavorita[] = [];
  for (const id of ids) {
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const f = meta.get(id);
    lista.push({
      id,
      nome: nomeParagemFixada(id, f?.title, perto),
      operador: f?.operatorName && f.operatorName !== 'Transporte Público' ? f.operatorName : undefined,
      lat: typeof f?.latitude === 'number' ? f.latitude : undefined,
      lon: typeof f?.longitude === 'number' ? f.longitude : undefined,
      modo: f?.transportMode,
    });
    if (lista.length >= max) break;
  }
  return lista;
}

/** Quando a lista de perto chega, troca identificadores em bruto pelo nome real da paragem. */
export function resolverNomesParagensFixadas(lista: ParagemFavorita[], perto: ParagemComNome[]): ParagemFavorita[] {
  return lista.map((p) => ({ ...p, nome: nomeParagemFixada(p.id, p.nome, perto) }));
}

type Estado = { estado: 'a-calcular' } | { estado: 'pronto'; partidas: ApiStopDeparture[] } | { estado: 'erro' };

/**
 * Sem localização, quem tem paragens favoritas vê-as logo, com as próximas partidas: a app serve sem a posição
 * (pedido no Reddit, 30/11/2026). Atualiza de 30 em 30 s enquanto está à vista.
 */
export const FavoritasSemLocalizacao: React.FC<{ paragens: ParagemFavorita[]; aoAbrir: (p: ParagemFavorita) => void }> = ({ paragens, aoAbrir }) => {
  const [estados, setEstados] = useState<Record<string, Estado>>({});
  const [tentativa, setTentativa] = useState(0);
  const chave = useMemo(() => paragens.map((p) => p.id).join('|'), [paragens]);

  useEffect(() => {
    const ac = new AbortController();
    const carregar = () => {
      for (const p of paragens) {
        fetchStopDepartures(p.id, 3, ac.signal)
          .then((r) => setEstados((e) => ({ ...e, [p.id]: { estado: 'pronto', partidas: sortDepartures(r.departures || []).slice(0, 3) } })))
          .catch(() => { if (!ac.signal.aborted) setEstados((e) => (e[p.id]?.estado === 'pronto' ? e : { ...e, [p.id]: { estado: 'erro' } })); });
      }
    };
    carregar();
    const intervalo = window.setInterval(() => { if (document.visibilityState === 'visible') carregar(); }, 30000);
    return () => { ac.abort(); window.clearInterval(intervalo); };
  }, [chave, tentativa]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div data-teste="favoritas-sem-localizacao">
      <p className="px-1 pt-1 pb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--d6-ink-soft)]">{t('As tuas paragens')}</p>
      <div className="d6-card overflow-hidden divide-y divide-[var(--d6-hairline)]">
        {paragens.map((p) => {
          const est = estados[p.id] || { estado: 'a-calcular' as const };
          return (
            <button
              key={p.id}
              type="button"
              data-teste="favorita-sem-localizacao"
              onClick={() => aoAbrir(p)}
              className="w-full px-3.5 py-3 text-left bg-[#FFFFFF] active:bg-[#F4F4F2] hover:bg-[#FAFAF8] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Star className="w-4 h-4 shrink-0 fill-[#111111] text-[#111111] stroke-[2]" aria-hidden="true" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-bold text-[#111111] leading-tight truncate">{formatTransitName(p.nome)}</span>
                  {p.operador && <span className="block text-[12.5px] text-[#5C5C5C] leading-snug truncate">{p.operador}</span>}
                </span>
                <ChevronRight className="w-4 h-4 text-[#9A9A96] shrink-0" aria-hidden="true" />
              </span>
              <span className="mt-2 block space-y-1.5 pl-6">
                {est.estado === 'a-calcular' ? (
                  <span className="flex items-center gap-2 text-[12.5px] text-[#5C5C5C]">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    {t('A carregar partidas…')}
                  </span>
                ) : est.estado === 'erro' ? (
                  <span className="flex items-center gap-2 text-[12.5px] text-[#5C5C5C]">
                    {t('Não foi possível obter as partidas.')}
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); setTentativa((n) => n + 1); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setTentativa((n) => n + 1); } }}
                      className="font-semibold text-[#111111] underline underline-offset-2"
                    >
                      {t('Tentar outra vez')}
                    </span>
                  </span>
                ) : est.partidas.length === 0 ? (
                  <span className="block text-[12.5px] text-[#5C5C5C]">{t('Sem partidas nas próximas horas.')}</span>
                ) : (
                  est.partidas.map((d, i) => (
                    <span key={`${d.line_id}-${d.scheduled_time}-${i}`} data-teste="partida-favorita" className="flex items-center gap-2.5">
                      <LineChip number={d.line_code} color={d.color} />
                      <span className="flex-1 min-w-0 text-[13.5px] text-[#111111] truncate">{destinoLegivel(d.destination, d.line_name)}</span>
                      <span className="text-[13px] font-semibold tabular-nums shrink-0 text-[#111111]">
                        {d.displayText}
                      </span>
                    </span>
                  ))
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Faixa compacta «As tuas paragens»: pede as partidas logo ao abrir, sem esperar pela localização.
 * Não aparece se não houver paragens favoritas.
 */
export const ParagensRapidas: React.FC<{
  paragens: ParagemFavorita[];
  haMais: boolean;
  aoAbrir: (p: ParagemFavorita) => void;
  aoVerTodos?: () => void;
}> = ({ paragens, haMais, aoAbrir, aoVerTodos }) => {
  const [estados, setEstados] = useState<Record<string, Estado>>({});
  const chave = useMemo(() => paragens.map((p) => p.id).join('|'), [paragens]);

  useEffect(() => {
    if (!paragens.length) return;
    const ac = new AbortController();
    for (const p of paragens) {
      fetchStopDepartures(p.id, 2, ac.signal)
        .then((r) => setEstados((e) => ({ ...e, [p.id]: { estado: 'pronto', partidas: sortDepartures(r.departures || []).slice(0, 2) } })))
        .catch(() => { if (!ac.signal.aborted) setEstados((e) => (e[p.id]?.estado === 'pronto' ? e : { ...e, [p.id]: { estado: 'erro' } })); });
    }
    return () => ac.abort();
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!paragens.length) return null;
  return (
    <div data-teste="paragens-rapidas" className="shrink-0 px-3 pt-1 pb-2">
      <p className="px-1 pb-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--d6-ink-soft)]">{t('As tuas paragens')}</p>
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {paragens.map((p) => {
          const est = estados[p.id] || { estado: 'a-calcular' as const };
          return (
            <button
              key={p.id}
              type="button"
              data-teste="paragem-rapida"
              onClick={() => aoAbrir(p)}
              className="d6-card d6-press shrink-0 w-[220px] px-3 py-2.5 text-left cursor-pointer"
            >
              <span className="block text-[14px] font-bold text-[#111111] truncate">{formatTransitName(p.nome)}</span>
              <span className="mt-1.5 block space-y-1">
                {est.estado === 'a-calcular' ? (
                  <span className="text-[12px] text-[#5C5C5C]">{t('A carregar partidas…')}</span>
                ) : est.estado === 'erro' ? (
                  <span className="text-[12px] text-[#5C5C5C]">{t('Não foi possível obter as partidas.')}</span>
                ) : est.partidas.length === 0 ? (
                  <span className="text-[12px] text-[#5C5C5C]">{t('Sem partidas nas próximas horas.')}</span>
                ) : (
                  est.partidas.map((d, i) => {
                    const parsed = parseDepartureTime(d);
                    return (
                      <span key={`${d.line_id}-${d.scheduled_time}-${i}`} className="flex items-center gap-2">
                        <LineChip number={d.line_code} color={d.color} />
                        <span className="flex-1 min-w-0 text-[13px] font-semibold tabular-nums text-[#111111]">{parsed.bigText}</span>
                        <EstadoPartida isRealtime={parsed.isRealtime} greve={d.greve?.estado} />
                      </span>
                    );
                  })
                )}
              </span>
            </button>
          );
        })}
        {haMais && aoVerTodos && (
          <button
            type="button"
            data-teste="paragens-rapidas-todas"
            onClick={aoVerTodos}
            className="shrink-0 min-h-[44px] px-3 rounded-[14px] border border-[#E6E6E3] bg-[#F4F4F2] text-[13px] font-semibold text-[#111111] cursor-pointer"
          >
            {t('Ver todos')}
          </button>
        )}
      </div>
    </div>
  );
};
