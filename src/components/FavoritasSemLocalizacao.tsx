import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, RefreshCw, Star } from 'lucide-react';
import { t } from '../i18n';
import { getLocalFavorites } from '../services/favoritesService';
import { getFavoriteStopIds } from '../services/pertoApi';
import { fetchStopDepartures, type ApiStopDeparture } from '../services/transitApi';
import { formatTransitName, sortDepartures, destinoLegivel, parseDepartureTime } from '../utils/transitFormatter';
import { nomeParagemFixada, type ParagemComNome } from '../utils/paragemFixada';
import { agruparPartidas, intercalar } from '../utils/agruparPartidas';
import { EstadoPartida } from './EstadoPartida';
import { CartaoPartida } from './CartaoPartida';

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
    <div data-teste="favoritas-sem-localizacao" className="d6-grupo">
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="d6-secao">{t('As tuas paragens')}</p>
        <Star className="w-4 h-4 text-[var(--d6-muted)] stroke-[2]" aria-hidden="true" />
      </div>
      {paragens.map((p) => {
        const est = estados[p.id] || { estado: 'a-calcular' as const };
        return (
          <div key={p.id} className="pt-2">
            <button
              type="button"
              data-teste="favorita-sem-localizacao"
              onClick={() => aoAbrir(p)}
              className="w-full flex items-center gap-2 text-left cursor-pointer"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold text-[var(--d6-ink)] leading-tight truncate">{formatTransitName(p.nome)}</span>
                {p.operador && <span className="block text-[13px] text-[var(--d6-muted)] leading-snug truncate">{p.operador}</span>}
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--d6-muted)] shrink-0" aria-hidden="true" />
            </button>
            {est.estado === 'a-calcular' ? (
              <span className="mt-2 flex items-center gap-2 text-[13px] text-[var(--d6-muted)]">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                {t('A carregar partidas…')}
              </span>
            ) : est.estado === 'erro' ? (
              <span className="mt-2 flex items-center gap-2 text-[13px] text-[var(--d6-muted)]">
                {t('Não foi possível obter as partidas.')}
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); setTentativa((n) => n + 1); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setTentativa((n) => n + 1); } }}
                  className="font-semibold text-[var(--d6-ink)] underline underline-offset-2"
                >
                  {t('Tentar outra vez')}
                </span>
              </span>
            ) : est.partidas.length === 0 ? (
              <span className="mt-2 block text-[13px] text-[var(--d6-muted)]">{t('Sem partidas nas próximas horas.')}</span>
            ) : (
              est.partidas.map((d, i) => {
                const parsed = parseDepartureTime(d);
                return (
                  <CartaoPartida
                    key={`${d.line_id}-${d.scheduled_time}-${i}`}
                    dataTeste="partida-favorita"
                    modo={d.mode || p.modo}
                    color={d.color}
                    operatorName={d.operator || p.operador}
                    lineName={d.line_name}
                    lineCode={d.line_code}
                    destination={destinoLegivel(d.destination, d.line_name)}
                    subtitle={d.operator || p.operador}
                    eta={parsed.bigText}
                    meta={parsed.subText || undefined}
                    estado={<EstadoPartida isRealtime={parsed.isRealtime} greve={d.greve?.estado} />}
                    className="cursor-pointer"
                    onClick={() => aoAbrir(p)}
                  />
                );
              })
            )}
          </div>
        );
      })}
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
      fetchStopDepartures(p.id, 9, ac.signal)
        .then((r) => setEstados((e) => ({ ...e, [p.id]: { estado: 'pronto', partidas: sortDepartures(r.departures || []) } })))
        .catch(() => { if (!ac.signal.aborted) setEstados((e) => (e[p.id]?.estado === 'pronto' ? e : { ...e, [p.id]: { estado: 'erro' } })); });
    }
    return () => ac.abort();
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!paragens.length) return null;
  type CartaoRapido = { p: ParagemFavorita; est: Estado; d: ApiStopDeparture | null; seguintes: string[] };
  const cartoes: CartaoRapido[] = intercalar(paragens.map((p): CartaoRapido[] => {
    const est = estados[p.id] || { estado: 'a-calcular' as const };
    if (est.estado !== 'pronto' || est.partidas.length === 0) return [{ p, est, d: null, seguintes: [] }];
    return agruparPartidas(est.partidas, (d) => `${d.line_id || d.line_code}|${String(d.destination || '').toLowerCase().trim()}|${d.greve?.estado || ''}`)
      .map((g) => ({ p, est, d: g.primeira, seguintes: g.seguintes }));
  }), Math.max(4, paragens.length))
    // o que passa primeiro vem primeiro; as paragens sem partidas ficam no fim
    .map((c, i) => ({ c, i, min: c.d ? parseDepartureTime(c.d).minutesDiff : 1e6 }))
    .sort((a, b) => a.min - b.min || a.i - b.i)
    .map((x) => x.c);

  return (
    <div data-teste="paragens-rapidas" className="d6-grupo">
      <div className="flex items-center justify-between gap-2">
        <p className="d6-secao">{t('As tuas paragens')}</p>
        {/* Era só uma estrela, igual à de guardar; com o nome percebe-se que abre os Favoritos */}
        <button
          type="button"
          onClick={aoVerTodos}
          className="h-10 -my-2 -mr-1 px-2 rounded-full inline-flex items-center gap-0.5 text-[14px] font-semibold text-[var(--d6-muted)] cursor-pointer"
        >
          {t('Favoritos')}
          <ChevronRight className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
        </button>
      </div>
      {cartoes.map(({ p, est, d, seguintes }, i) => {
        if (!d) {
          return (
            <button
              key={p.id}
              type="button"
              data-teste="paragem-rapida"
              onClick={() => aoAbrir(p)}
              className="mt-2 w-full min-h-[44px] flex items-center gap-2 text-left cursor-pointer"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold text-[var(--d6-ink)] leading-tight truncate">{formatTransitName(p.nome)}</span>
                <span className="block text-[13px] text-[var(--d6-muted)] leading-snug">
                  {est.estado === 'a-calcular' ? t('A carregar partidas…') : est.estado === 'erro' ? t('Não foi possível obter as partidas.') : t('Sem partidas nas próximas horas.')}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--d6-muted)] shrink-0" aria-hidden="true" />
            </button>
          );
        }
        const parsed = parseDepartureTime(d);
        return (
          <CartaoPartida
            key={`${p.id}-${d.line_id}-${d.scheduled_time}-${i}`}
            dataTeste="paragem-rapida"
            modo={d.mode || p.modo}
            color={d.color}
            operatorName={d.operator || p.operador}
            lineName={d.line_name}
            lineCode={d.line_code}
            destination={destinoLegivel(d.destination, d.line_name) || formatTransitName(p.nome)}
            subtitle={seguintes.length > 0 ? <>{formatTransitName(p.nome)}<span className="max-[359px]:hidden"> · {t('depois às {h}', { h: seguintes[0] })}</span></> : formatTransitName(p.nome)}
            eta={parsed.bigText}
            estado={<EstadoPartida isRealtime={parsed.isRealtime} greve={d.greve?.estado} />}
            className="cursor-pointer"
            onClick={() => aoAbrir(p)}
          />
        );
      })}
      {haMais && aoVerTodos && (
        <button
          type="button"
          data-teste="paragens-rapidas-todas"
          onClick={aoVerTodos}
          className="mt-2 w-full h-10 rounded-full text-[13px] font-semibold text-[var(--d6-ink)] cursor-pointer"
        >
          {t('Ver todos')}
        </button>
      )}
    </div>
  );
};
