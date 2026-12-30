import React, { useState, useEffect, useRef, useMemo } from 'react';
import FonteOperador from './FonteOperador';
import { Folha } from './Folha';
import {
  Star,
  Clock,
  Radio,
  AlertTriangle,
  RefreshCw,
  ArrowRight,
  ChevronDown,
} from 'lucide-react';
import {
  ApiLineDetail,
  ApiLineItem,
  ApiStopDeparture,
  fetchLineDetail,
  fetchStopDepartures,
} from '../services/transitApi';
import { LineChip } from './LineChip';
import { ParagensDaViagem } from './ParagensDaViagem';
import { HorarioDoDiaPainel, SeletorDias, proximosDias } from './HorarioDoDia';
import { EtiquetaGreve, HoraDeNEmN } from './GreveNoHorario';
import { formatTransitName, sortDepartures, parseDepartureTime, destinoLegivel } from '../utils/transitFormatter';
import { t } from '../i18n';
import { registarProcura } from '../services/procuras';
import { momentoDeValor } from '../services/momentoDeValor';

interface LineDetailModalProps {
  aberta?: boolean;
  lineId: string;
  onClose: () => void;
  userCoords?: { lat: number; lon: number } | null;
  /** Linha inteira (só quando a linha não tem sentidos conhecidos) */
  isFavorite: boolean;
  onToggleFavorite: (lineId: string) => void;
  /** Sentidos guardados desta linha: 'toda' ou os direction_id guardados */
  sentidosGuardados?: 'toda' | Set<number>;
  /** Sentido a mostrar primeiro (direction_id), ex.: ao abrir o favorito «→ Cordoaria» */
  sentidoInicial?: number;
  onToggleSentido?: (
    sentido: number,
    todos: Array<{ direction_id: number; headsign?: string }>,
    meta: Partial<ApiLineItem>,
  ) => void;
}

export const LineDetailModal: React.FC<LineDetailModalProps> = ({
  aberta = true,
  lineId,
  onClose,
  userCoords,
  isFavorite,
  onToggleFavorite,
  sentidosGuardados,
  sentidoInicial,
  onToggleSentido,
}) => {
  const [line, setLine] = useState<ApiLineDetail | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeDirectionIdx, setActiveDirectionIdx] = useState<number>(0);
  
  // Selected stop for departures
  // Pela posição na lista: nas linhas circulares a mesma paragem aparece duas vezes
  const [selectedStopIdx, setSelectedStopIdx] = useState<number | null>(null);
  const pedidoPartidas = useRef(0);
  const [selectedStopDepartures, setSelectedStopDepartures] = useState<ApiStopDeparture[] | null>(null);
  const [isLoadingDepartures, setIsLoadingDepartures] = useState<boolean>(false);

  const nearestStopRef = useRef<HTMLDivElement | null>(null);
  // Dia escolhido nas partidas de uma paragem: 0 = hoje (próximas partidas, com tempo real), 1 = amanhã, …
  const dias = useMemo(() => proximosDias(7), []);
  const [diaIdx, setDiaIdx] = useState(0);
  // Partida tocada: por baixo aparecem as paragens dessa viagem
  const [partidaAberta, setPartidaAberta] = useState<number | null>(null);
  useEffect(() => setPartidaAberta(null), [lineId, selectedStopIdx, activeDirectionIdx, diaIdx]);
  // A UNIR não tem viagens na base (o horário vem da paragem): só há o dia de hoje
  const temOutrosDias = true;

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setError(null);
    fetchLineDetail(lineId)
      .then((data) => {
        if (!isMounted) return;
        setLine(data);
        if (sentidoInicial != null) {
          const idx = (data?.directions || []).findIndex((d) => d.direction_id === sentidoInicial);
          if (idx >= 0) setActiveDirectionIdx(idx);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setError(err.message || 'Erro ao carregar detalhe da linha');
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [lineId]);

  // Linhas mais procuradas: conta a abertura (anónima) quando a linha carregou
  useEffect(() => {
    if (line && line.id === lineId) { registarProcura('linha', lineId, [line.code, line.name].filter(Boolean).join(' ')); momentoDeValor('linha'); }
  }, [line, lineId]);

  useEffect(() => {
    if (!isLoading && line && nearestStopRef.current) {
      setTimeout(() => {
        nearestStopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 250);
    }
  }, [isLoading, line, activeDirectionIdx]);

  const handleSelectStop = async (stopId: string, idx: number) => {
    const pedido = ++pedidoPartidas.current;
    if (selectedStopIdx === idx) {
      setSelectedStopIdx(null);
      setSelectedStopDepartures(null);
      return;
    }
    setSelectedStopIdx(idx);
    setSelectedStopDepartures(null);
    setIsLoadingDepartures(true);
    try {
      const res = await fetchStopDepartures(stopId, 5);
      if (pedido === pedidoPartidas.current) setSelectedStopDepartures(res.departures);
    } catch (err) {
      console.warn('Erro ao carregar partidas:', err);
      if (pedido === pedidoPartidas.current) setSelectedStopDepartures([]);
    } finally {
      if (pedido === pedidoPartidas.current) setIsLoadingDepartures(false);
    }
  };

  const activeDirection = line?.directions[activeDirectionIdx] || line?.directions[0];

  // A estrela guarda o sentido que está à vista (cada sentido é um favorito à parte)
  const porSentido = !!(onToggleSentido && sentidosGuardados && line && line.directions.length > 0 && activeDirection);
  const sentidoGuardado = (dirId: number) =>
    sentidosGuardados === 'toda' || (sentidosGuardados instanceof Set && sentidosGuardados.has(dirId));
  const estrelaAcesa = porSentido ? sentidoGuardado(activeDirection!.direction_id) : isFavorite;
  const destinoAtivo = activeDirection?.headsign ? formatTransitName(activeDirection.headsign) : '';
  const rotuloEstrela = porSentido && destinoAtivo
    ? (estrelaAcesa ? t('Tirar «{d}» dos favoritos', { d: destinoAtivo }) : t('Guardar «{d}» nos favoritos', { d: destinoAtivo }))
    : (estrelaAcesa ? t('Remover dos favoritos') : t('Guardar nos favoritos'));
  const tocarEstrela = () => {
    if (porSentido && line && activeDirection) {
      onToggleSentido!(
        activeDirection.direction_id,
        line.directions.map((d) => ({ direction_id: d.direction_id, headsign: d.headsign })),
        { code: line.code, name: line.name, color: line.color, operator: line.operator, operator_id: line.operator_id },
      );
    } else {
      onToggleFavorite(lineId);
    }
  };

  let nearestStopId: string | null = null;
  if (userCoords && activeDirection?.stops && activeDirection.stops.length > 0) {
    let minDist = Infinity;
    activeDirection.stops.forEach((s) => {
      const d = Math.hypot(s.lat - userCoords.lat, s.lon - userCoords.lon);
      if (d < minDist) {
        minDist = d;
        nearestStopId = s.id;
      }
    });
  } else if (line?.nearest_stop?.id) {
    nearestStopId = line.nearest_stop.id;
  }

  return (
    <Folha
      aberta={aberta}
      largura="larga"
      titulo={formatTransitName(line?.name || line?.code || t('Detalhe da linha'))}
      onFechar={onClose}
      cabecalho={(
        <div className="flex items-center gap-3 min-w-0">
          {line && <LineChip number={line.code} color={line.color} operatorId={line.operator_id || line.feed_id} operatorName={line.operator} lineName={line.name} />}
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-[#111111] truncate">
              {formatTransitName(line?.name || line?.code || t('Detalhe da linha'))}
            </h2>
            <p className="text-xs text-[#5C5C5C] truncate">
              {line?.operator} · {line?.mode ? t(line.mode) : ''}
            </p>
          </div>
          <button
            onClick={tocarEstrela}
            data-teste="estrela-linha"
            className="p-2 text-[#5C5C5C] hover:text-[#111111] rounded-[8px] min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
            title={rotuloEstrela}
            aria-label={rotuloEstrela}
            aria-pressed={estrelaAcesa}
          >
            <Star className={`w-5 h-5 stroke-[2] ${estrelaAcesa ? 'fill-[#111111] text-[#111111]' : ''}`} />
          </button>
        </div>
      )}
    >
        {/* Sentido: fixo por baixo do nome (a lista abre já a descer até à paragem mais perto) */}
        {!isLoading && !error && line && line.directions.length > 0 && (
          <div className="sticky top-0 z-10 -mx-4 sm:-mx-5 px-4 sm:px-5 py-3 border-b border-[#E6E6E3] bg-[#FFFFFF]" role="group" aria-label={t('Sentido')}>
            <div className={`grid gap-1.5 ${line.directions.length === 2 ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
              {line.directions.map((dir, idx) => (
                <button
                  key={idx}
                  data-sentido={dir.direction_id}
                  aria-pressed={activeDirectionIdx === idx}
                  onClick={() => {
                    setActiveDirectionIdx(idx);
                    setSelectedStopIdx(null);
                  }}
                  className={`px-3 py-2 rounded-[8px] text-sm font-semibold text-left min-h-[44px] cursor-pointer transition-colors border ${
                    activeDirectionIdx === idx
                      ? 'bg-[#111111] text-[#FFFFFF] border-[#111111]'
                      : 'bg-[#FFFFFF] text-[#111111] border-[#E6E6E3] hover:bg-[#F4F4F2]'
                  }`}
                >
                  <span className="flex items-start gap-1.5 leading-snug">
                    {porSentido && sentidoGuardado(dir.direction_id) ? (
                      <Star className={`w-3.5 h-3.5 mt-[3px] shrink-0 stroke-[2] ${activeDirectionIdx === idx ? 'fill-[#FFFFFF] text-[#FFFFFF]' : 'fill-[#111111] text-[#111111]'}`} aria-label={t('Nos favoritos')} />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 mt-[3px] shrink-0 stroke-[2]" aria-hidden="true" />
                    )}
                    <span className="min-w-0 break-words">
                      {dir.headsign ? formatTransitName(dir.headsign) : t('Sentido {n}', { n: idx + 1 })}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Content */}
        <div className="pt-3 space-y-4">
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center text-[#5C5C5C] space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin text-[#111111]" />
              <p className="text-xs">{t('A carregar paragens…')}</p>
            </div>
          ) : error || !line ? (
            <div className="p-6 rounded-[8px] bg-[#F4F4F2] border border-[#E6E6E3] text-center space-y-2">
              <AlertTriangle className="w-6 h-6 text-[#B42318] mx-auto stroke-[2]" />
              <p className="text-sm font-semibold text-[#111111]">{t('Erro ao carregar linha.')}</p>
            </div>
          ) : (
            <>
              {/* Stops Timeline */}
              <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3]">
                {activeDirection?.stops && activeDirection.stops.length > 0 ? (
                  activeDirection.stops.map((stop, sIdx) => {
                    const isNearest = stop.id === nearestStopId;
                    const isSelected = sIdx === selectedStopIdx;

                    return (
                      <div
                        key={`${stop.id}-${sIdx}`}
                        ref={isNearest ? nearestStopRef : undefined}
                        onClick={() => handleSelectStop(stop.id, sIdx)}
                        data-teste="paragem-da-linha"
                        className={`p-3 transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#F4F4F2]' : 'hover:bg-[#F4F4F2]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-condensada text-[13px] text-[#5C5C5C] w-6 text-right tabular-nums">
                              {sIdx + 1}
                            </span>
                            <span className={`text-sm truncate ${isNearest ? 'font-bold text-[#111111]' : 'text-[#111111]'}`}>
                              {formatTransitName(stop.name)}
                            </span>
                            {isNearest && (
                              <span className="text-[11px] font-bold text-[#C2410C]">
                                {t('Perto de ti')}
                              </span>
                            )}
                          </div>

                          <ChevronDown className={`w-4 h-4 shrink-0 text-[#5C5C5C] stroke-[2.25] transition-transform ${isSelected ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </div>

                        {/* Partidas da paragem: hoje (próximas) ou o horário de outro dia */}
                        {isSelected && (
                          <div className="mt-3 pt-3 border-t border-[#E6E6E3] pl-7 space-y-3 cursor-default" onClick={(e) => e.stopPropagation()}>
                            {temOutrosDias && <SeletorDias dias={dias} escolhido={diaIdx} onEscolher={setDiaIdx} />}
                            {diaIdx > 0 && temOutrosDias ? (
                              <HorarioDoDiaPainel
                                lineId={lineId}
                                stopId={stop.id}
                                sentido={activeDirection?.direction_id ?? 0}
                                data={dias[diaIdx].data}
                                nomeLinha={line?.name}
                              />
                            ) : isLoadingDepartures ? (
                              <div className="py-2 text-xs text-[#5C5C5C] flex items-center gap-2">
                                <RefreshCw className="w-4 h-4 animate-spin text-[#111111]" />
                                <span>{t('A carregar partidas…')}</span>
                              </div>
                            ) : selectedStopDepartures && selectedStopDepartures.length > 0 ? (
                              <div className="space-y-2">
                                {(() => {
                                  const deps = sortDepartures(selectedStopDepartures).slice(0, 6);
                                  const outdatedDeps = deps.filter((d: any) => parseDepartureTime(d).isOutdated);
                                  const opName = line?.operator || (line as any)?.operator_name || t('deste operador');
                                  return (
                                    <>
                                      {outdatedDeps.length > 0 && (
                                        <div className="py-1 px-1.5 bg-[#F4F4F2] text-[12px] text-[#5C5C5C] flex items-center gap-1.5 rounded-[4px] mb-1">
                                          <AlertTriangle className="w-3 h-3 text-[#5C5C5C] stroke-[2] shrink-0" />
                                          <span>{t('Horários {op} podem estar desatualizados', { op: opName })}</span>
                                        </div>
                                      )}
                                      {deps.map((dep, dIdx) => {
                                        const parsed = parseDepartureTime(dep);
                                        return (
                                          <React.Fragment key={dIdx}>
                                          <button
                                            type="button"
                                            aria-expanded={partidaAberta === dIdx}
                                            data-teste="partida-da-linha"
                                            onClick={() => setPartidaAberta((v) => (v === dIdx ? null : dIdx))}
                                            className="w-full text-left cursor-pointer rounded-[8px] flex items-center justify-between text-xs py-1 gap-2 active:bg-[#E6E6E3]"
                                          >
                                            <div className="flex items-center gap-2 min-w-0">
                                              <LineChip number={dep.line_code} color={dep.color} operatorId={line?.operator_id || line?.feed_id} operatorName={dep.operator || line?.operator} lineName={dep.line_name} />
                                              <div className="min-w-0">
                                                <div className="text-[#111111] font-medium truncate">
                                                  {dep.greve?.estado === 'reduzido' && dep.greve.ate ? formatTransitName(dep.greve.ate) : (destinoLegivel(dep.destination, line?.name) || t('Destino'))}
                                                </div>
                                                <div className="text-[12px] text-[#5C5C5C] truncate">
                                                  {formatTransitName(stop.name)}
                                                </div>
                                                {dep.greve && (
                                                  <EtiquetaGreve estado={dep.greve.estado} ate={dep.greve.ate} destinoDeSempre={dep.greve.ate ? (destinoLegivel(dep.destination, line?.name) || undefined) : undefined} className="mt-1" />
                                                )}
                                              </div>
                                            </div>
                                            {dep.greve?.cada ? <HoraDeNEmN cada={dep.greve.cada} className="shrink-0" /> : (
                                            <div className="flex flex-col items-end text-right shrink-0">
                                              <div className="flex items-center gap-1">
                                                {parsed.isRealtime && (
                                                  <Radio 
                                                    className={`w-3 h-3 stroke-[2] ${parsed.textColorClass}`} 
                                                  />
                                                )}
                                                <span 
                                                  className={`font-condensada text-base font-bold tabular-nums leading-none ${dep.greve?.estado === 'sem-servico' ? 'text-[#5C5C5C] line-through decoration-2' : parsed.textColorClass}`}
                                                >
                                                  {parsed.bigText}
                                                </span>
                                              </div>
                                              {parsed.subText && (
                                                <span className="font-condensada text-[13px] text-[#5C5C5C] tabular-nums mt-0.5">
                                                  {parsed.subText}
                                                </span>
                                              )}
                                            </div>
                                            )}
                                          </button>
                                          {partidaAberta === dIdx && (
                                            <ParagensDaViagem lineId={lineId} stopId={stop.id} sentido={activeDirection?.direction_id ?? 0} data={dias[0].data} hora={String(dep.scheduled_time || '').slice(0, 5)} atraso={Math.round(Number(dep.delay_minutes) || 0)} />
                                          )}
                                          </React.Fragment>
                                        );
                                      })}
                                    </>
                                  );
                                })()}
                              </div>
                            ) : (
                              <div className="text-xs text-[#5C5C5C] py-1">
                                {t('Sem partidas previstas.')}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="p-4 text-center text-xs text-[#5C5C5C]" data-teste="linha-sem-viagens">
                    {line.directions.length === 0 ? t('Esta linha não tem viagens nos próximos dias.') : t('Sem paragens nesta direção.')}
                  </div>
                )}
              </div>
              {lineId === 'metro_porto:A' && (
                <p className="mt-3 text-[13px] leading-snug text-[#5C5C5C]" data-teste="linha-a-e-f">
                  {t('Muitos destes metros vêm de Fânzeres (linha F) e seguem até Senhor de Matosinhos: é o mesmo metro. Nas paragens aparecem como F.')}
                </p>
              )}
              <FonteOperador ids={[line?.feed_id, line?.operator_id]} className="mt-3" />
              {/* Página pública da linha: horário completo de dias úteis, sábados e domingos */}
              <a
                href={`/linha/${encodeURIComponent(lineId)}`}
                className="mt-3 flex items-center justify-center h-11 rounded-[10px] bg-[#F4F4F2] text-[13px] font-semibold text-[#111111]"
              >
                {t('Horário completo (dias úteis, sábados e domingos)')}
              </a>
            </>
          )}
        </div>
    </Folha>
  );
};
