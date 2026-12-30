import React, { useState, useMemo, useEffect } from 'react';
import { 
  Star, 
  MapPin, 
  Search, 
  Trash2, 
  Plus, 
  Radio, 
  ChevronRight,
  ArrowLeft
} from 'lucide-react';
import { useFavorites } from '../hooks/useFavorites';
import { FavoriteItem, FavoriteCategory } from '../types/favorites';
import { AdicionarFavorito } from './AdicionarFavorito';
import { LineChip } from './LineChip';
import { InstalarApp } from './InstalarApp';
import { SeletorCidades, BotaoCidades } from './SeletorCidades';
import { useCidades } from '../utils/cidades';
import { formatTransitName, parseDepartureTime } from '../utils/transitFormatter';
import { nomeParagemFixada } from '../utils/paragemFixada';
import { EtiquetaAtraso } from './EtiquetaAtraso';
import { t } from '../i18n';

interface FavoritosViewProps {
  onOpenLoginModal: () => void;
  onNavigateToPertoWithDestination?: (dest: { title: string; lat: number; lon: number }) => void;
  onNavigateToHorariosLine?: (lineCode: string, operatorName?: string) => void;
  onNavigateToMap?: () => void;
  /** Os Favoritos vivem dentro do Perto: este botão volta lá */
  onVoltar?: () => void;
}

export const FavoritosView: React.FC<FavoritosViewProps> = ({
  onNavigateToPertoWithDestination,
  onNavigateToHorariosLine,
  onVoltar,
}) => {
  const {
    filteredFavorites,
    countsByCategory,
    activeCategory,
    setActiveCategory,
    removeFavorite,
    addFavorite,
    liveStatuses,
  } = useFavorites();

  const [cidades, mudarCidades] = useCidades();
  const [seletorAberto, setSeletorAberto] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [aAdicionar, setAAdicionar] = useState(false);
  const [removido, setRemovido] = useState<FavoriteItem | null>(null);
  useEffect(() => {
    if (!removido) return;
    const x = setTimeout(() => setRemovido(null), 8000);
    return () => clearTimeout(x);
  }, [removido]);

  const displayedFavorites = useMemo(() => {
    let list = filteredFavorites;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (f) =>
          f.title.toLowerCase().includes(q) ||
          f.subtitle?.toLowerCase().includes(q) ||
          f.operatorName?.toLowerCase().includes(q) ||
          f.lineCode?.toLowerCase().includes(q) ||
          f.locality?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [filteredFavorites, searchQuery]);

  const handleItemClick = (item: FavoriteItem) => {
    if (item.category === 'paragens' && item.latitude && item.longitude && onNavigateToPertoWithDestination) {
      onNavigateToPertoWithDestination({
        title: item.title,
        lat: item.latitude,
        lon: item.longitude,
      });
      return;
    }

    if (item.lineCode && onNavigateToHorariosLine) {
      onNavigateToHorariosLine(item.lineCode, item.operatorName);
      return;
    }
  };

  return (
    <div className="pagina-raiz space-y-4 max-w-4xl mx-auto py-2 px-1 sm:px-0">
      {onVoltar && (
        <button
          type="button"
          onClick={onVoltar}
          data-teste="voltar-ao-perto"
          className="-ml-1 inline-flex items-center gap-1.5 h-11 px-2 rounded-[10px] text-[14px] font-semibold text-[#111111] hover:bg-[#F4F4F2] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 stroke-[2.4]" aria-hidden="true" />
          {t('Perto')}
        </button>
      )}
      {/* Header */}
      <div className="flex flex-row items-center justify-between gap-3 ">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-[#111111]">
            {t('Favoritos')}
          </h1>
          <p className="text-[14px] text-[#5C5C5C] mt-1">
            {t('As tuas paragens e linhas guardadas.')}
          </p>
        </div>

        <button
          onClick={() => setAAdicionar((v) => !v)}
          aria-expanded={aAdicionar}
          className="shrink-0 flex items-center gap-1.5 px-4 py-2 bg-[#FF6B1A] text-[#111111] font-bold text-xs rounded-[8px] brand-chamfer min-h-[44px] cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>{t('Adicionar')}</span>
        </button>
      </div>

      {aAdicionar && <AdicionarFavorito onFechar={() => setAAdicionar(false)} />}

      {/* Separadores: só quando há muita coisa guardada (com meia dúzia vê-se tudo de uma vez) */}
      {(countsByCategory['todos'] || 0) > 6 && <div className="flex items-center gap-1 border-b border-[#E6E6E3] pb-1 overflow-x-auto">
        {(['todos', 'paragens', 'transportes', 'locais'] as (FavoriteCategory | 'todos')[]).map((cat) => {
          const isActive = activeCategory === cat;
          const count = countsByCategory[cat] || 0;
          const label = t(cat === 'todos' ? 'Todos' : cat === 'paragens' ? 'Paragens' : cat === 'transportes' ? 'Linhas' : 'Locais');
          return (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold whitespace-nowrap min-h-[36px] transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#111111] text-[#FFFFFF]'
                  : 'text-[#5C5C5C] hover:text-[#111111]'
              }`}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>}

      {/* Lista */}
      <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
        {displayedFavorites.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Star className="w-8 h-8 mx-auto text-[#5C5C5C] stroke-[1.75]" aria-hidden="true" />
            {(countsByCategory['todos'] || 0) === 0 ? (
              <>
                <div className="mt-3 text-[15px] font-semibold text-[#111111]">{t('Ainda não guardaste nada')}</div>
                <p className="mt-1 text-sm text-[#5C5C5C] max-w-[30ch] mx-auto">
                  {t('Toca na estrela de uma paragem ou linha e ela fica aqui, sempre à mão.')}
                </p>
              </>
            ) : (
              <p className="mt-3 text-sm text-[#5C5C5C]">{t('Nada guardado neste separador.')}</p>
            )}
          </div>
        ) : (
          displayedFavorites.map((item) => {
            const live = liveStatuses.get(item.id);

            return (
              <div
                key={item.id}
                onClick={() => handleItemClick(item)}
                className="p-3.5 hover:bg-[#F4F4F2] transition-colors cursor-pointer flex items-center justify-between gap-3 min-h-[44px]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.lineCode ? (
                    <LineChip number={item.lineCode} color={item.lineColor} operatorId={item.operatorId} operatorName={item.operatorName} lineName={item.lineName} />
                  ) : (
                    <div className="w-8 h-7 rounded-[4px] bg-[#F4F4F2] border border-[#E6E6E3] flex items-center justify-center shrink-0">
                      <MapPin className="w-4 h-4 text-[#111111] stroke-[2]" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111111] truncate">
                      {formatTransitName(item.category === 'paragens' || item.type === 'paragem' || item.type === 'estacao' ? nomeParagemFixada(item.id, item.title) : item.title)}
                    </p>
                    <p className="text-xs text-[#5C5C5C] mt-0.5 truncate">
                      {[formatTransitName(item.operatorName || item.locality || item.subtitle), live?.stopName ? formatTransitName(live.stopName) : ''].filter(Boolean).join(' · ')}
                    </p>
                    {(() => {
                      // Só com atraso indicado pelo operador em tempo real (nunca se adivinha)
                      const atraso = live?.nextDeparture ? parseDepartureTime(live.nextDeparture).delayMinutes : null;
                      return atraso != null ? <EtiquetaAtraso minutos={atraso} className="mt-1" /> : null;
                    })()}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {live && live.nextDepartureTime && (() => {
                    const parsed = parseDepartureTime(live.nextDeparture || {
                      time: live.nextDepartureTime,
                      isRealtime: live.isRealtime,
                    });
                    return (
                      <div className="flex flex-col items-end text-right">
                        <div className="flex items-center gap-1">
                          {parsed.isRealtime && (
                            <Radio 
                              className={`w-3.5 h-3.5 stroke-[2] ${parsed.textColorClass}`} 
                            />
                          )}
                          <span 
                            className={`font-condensada text-base font-bold tabular-nums leading-none ${parsed.textColorClass}`}
                          >
                            {parsed.bigText}
                          </span>
                        </div>
                        {(parsed.exactTime === parsed.bigText ? parsed.subText : parsed.exactTime) && (
                          <span className="font-condensada text-[13px] text-[#5C5C5C] tabular-nums mt-0.5">
                            {parsed.exactTime === parsed.bigText ? parsed.subText : parsed.exactTime}
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeFavorite(item.id);
                      setRemovido(item);
                    }}
                    className="p-2 text-[#5C5C5C] hover:text-[#B42318] cursor-pointer min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center"
                    title={t('Remover')}
                    aria-label={t('Remover {x} dos favoritos', { x: item.title })}
                  >
                    <Trash2 className="w-4 h-4 stroke-[2]" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {removido && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-[12px] bg-[#111111] text-[#FFFFFF] pl-4 pr-2 py-1 text-[14px]" data-teste="favorito-removido">
          <span className="min-w-0 truncate">{t('{x} saiu dos favoritos.', { x: formatTransitName(removido.title) })}</span>
          <button type="button" onClick={() => { void addFavorite(removido); setRemovido(null); }} className="shrink-0 h-10 px-3 font-bold underline underline-offset-2 cursor-pointer">{t('Anular')}</button>
        </div>
      )}

      {/* As minhas cidades: os Horários passam a mostrar só as linhas delas */}
      <div className="flex flex-col items-start gap-1" data-teste="cidades-favoritos">
        <BotaoCidades escolhidas={cidades} onAbrir={() => setSeletorAberto(true)} />
        <p className="text-[13px] text-[#5C5C5C] leading-snug">
          {cidades.length > 0
            ? t('Nos Horários só vês as linhas que passam nestas cidades.')
            : t('Escolhe as cidades onde viajas e os Horários mostram só as linhas delas.')}
        </p>
      </div>
      <SeletorCidades aberto={seletorAberto} onFechar={() => setSeletorAberto(false)} escolhidas={cidades} onMudar={mudarCidades} />

      {/* Instalar no ecrã principal (só aparece quando faz sentido) */}
      <InstalarApp />
    </div>
  );
};
