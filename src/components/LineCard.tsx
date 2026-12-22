import React from 'react';
import { Star, MapPin } from 'lucide-react';
import { EstadoPartida } from './EstadoPartida';
import { ApiLineItem } from '../services/transitApi';
import { SeloModoLinha, estiloTintaLinha, codigoLinhaCurto } from './SeloLinha';
import { EtiquetaAtraso } from './EtiquetaAtraso';
import { formatTransitName, sortDepartures, parseDepartureTime, destinoGenerico } from '../utils/transitFormatter';
import { t } from '../i18n';
import { EtiquetaGreve, HoraDeNEmN } from './GreveNoHorario';

interface LineCardProps {
  line: ApiLineItem;
  onClick: () => void;
  isFavorite: boolean;
  onToggleFavorite: (e: React.MouseEvent, lineId: string) => void;
  compact?: boolean;
  showExactTimeAsBig?: boolean;
  /** Mostra o operador por baixo (distingue linhas com o mesmo nome, ex.: Linha Azul de Lisboa e do Porto) */
  mostrarOperador?: boolean;
  /** Favorito de um só sentido (direction_id): a linha mostra só esse destino e as partidas dele */
  sentido?: number;
}

export const LineCard: React.FC<LineCardProps> = ({
  line,
  onClick,
  isFavorite,
  onToggleFavorite,
  showExactTimeAsBig = false,
  mostrarOperador = false,
  sentido,
}) => {
  // Título e paragem da partida que aparece à direita (o destino e a paragem dessa partida,
  // não os da linha em geral — senão "Cordoaria" aparecia com a hora do outro sentido)
  // Numa greve, a próxima que se realiza (as sem serviço só se não houver outra)
  const ordenadas = line.departures && line.departures.length > 0 ? sortDepartures(line.departures) : [];
  const proxima = ordenadas.find((d) => d.greve?.estado !== 'sem-servico') || ordenadas[0];
  const destinoProxima = proxima && proxima.state !== 'Sem dados' ? (proxima as any).destination : undefined;
  // "Destino"/"Destino terminal" não diz nada ao passageiro: nesse caso usa-se o nome da linha
  const destinoUtil = destinoProxima && !destinoGenerico(destinoProxima) ? destinoProxima : undefined;
  const destinosUteis = (line.destinations || []).filter(d => !destinoGenerico(d));
  const destinoDeSempre = destinoUtil
    ? formatTransitName(destinoUtil)
    : destinosUteis.length > 0
      ? destinosUteis.map(d => formatTransitName(d)).join(' ⇄ ')
      : formatTransitName(line.name || 'Destino');
  // Greve: a viagem acaba antes (ex.: o C só vai até à Senhora da Hora): mostra-se onde acaba de facto
  const greveProxima = proxima && proxima.state !== 'Sem dados' ? proxima.greve : undefined;
  const rawDest = greveProxima?.estado === 'reduzido' && greveProxima.ate ? formatTransitName(greveProxima.ate) : destinoDeSempre;
  const paragemProxima: string | undefined = (proxima as any)?.stop_name || line.nearest_stop?.name;
  // Atraso da próxima partida, só quando o operador o indica em tempo real
  const atraso = proxima && proxima.state !== 'Sem dados' ? parseDepartureTime(proxima).delayMinutes : null;

  return (
    <div
      onClick={onClick}
      data-linha={line.id}
      data-sentido={sentido}
      className="d6-linha-tint d6-press p-3.5 cursor-pointer flex items-center justify-between gap-3 min-h-[44px] max-[340px]:gap-1.5 max-[340px]:p-3 d6-cartao-linha"
      style={estiloTintaLinha(line.color, { feedId: line.feed_id || line.operator_id, operatorId: line.operator_id, operatorName: line.operator, lineCode: line.code, lineName: line.name, routeColor: line.color })}
    >
      {/* Left: Line Chip + Details */}
      <div className="flex items-center gap-3 max-[340px]:gap-2.5 min-w-0 flex-1">
        <SeloModoLinha modo={line.mode} color={line.color} operatorId={line.operator_id || line.feed_id} operatorName={line.operator} lineCode={line.code} lineName={line.name} />
        
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <span className="d6-codigo-linha min-w-0 max-w-full break-words">{codigoLinhaCurto(line.code)}</span>
            {/* destino que não cabe ao lado do número desce inteiro para baixo dele (antes partia-se: «Matosinh os…») */}
            {/* linhas com o nome do destino (urbanos da CP: «Braga» para Braga) não o repetem */}
            {rawDest.toLowerCase() !== codigoLinhaCurto(line.code).toLowerCase() && (
              <p className="text-[16px] font-bold text-[var(--d6-ink)] max-[340px]:text-[15px] leading-tight line-clamp-2 break-words max-w-full">
                {rawDest}
              </p>
            )}
          </div>
          {greveProxima && (
            <EtiquetaGreve estado={greveProxima.estado} ate={greveProxima.ate} destinoDeSempre={greveProxima.ate ? destinoDeSempre : undefined} className="mt-1" />
          )}
          {(paragemProxima || (mostrarOperador && line.operator) || atraso != null) && (
            <div className="flex items-center gap-1.5 min-w-0 text-xs text-[#5C5C5C] mt-0.5">
              {atraso != null && <EtiquetaAtraso minutos={atraso} />}
              {(paragemProxima || (mostrarOperador && line.operator)) && (
                <span className="line-clamp-2 min-w-0">
                  {[mostrarOperador ? line.operator : '', paragemProxima ? formatTransitName(paragemProxima) : ''].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Next departure or favorite button */}
      <div className="flex items-center gap-3 max-[340px]:gap-0.5 shrink-0">
        {proxima && proxima.greve?.cada ? <HoraDeNEmN cada={proxima.greve.cada} /> : proxima && (() => {
          const nextDep = proxima;
          const greve = nextDep.greve;
          const parsed = parseDepartureTime(nextDep);
          const bigDisplay = showExactTimeAsBig ? (parsed.exactTime || parsed.bigText) : parsed.bigText;

          return (
            <div className="d6-partida-direita">
              <div className="flex items-center gap-1">
                <span 
                  className={`d6-eta ${greve?.estado === 'sem-servico' ? 'text-[#5C5C5C] line-through decoration-2' : showExactTimeAsBig ? 'text-[#111111]' : ''}`}
                >
                  {bigDisplay}
                </span>
              </div>
              {!showExactTimeAsBig && parsed.subText && (
                <span className="d6-partida-hora">
                  {parsed.subText}
                </span>
              )}
              <EstadoPartida isRealtime={parsed.isRealtime} greve={greve?.estado} />
            </div>
          );
        })()}

        <button
          onClick={(e) => onToggleFavorite(e, line.id)}
          className="p-2 -mr-2.5 text-[#5C5C5C] hover:text-[#111111] min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
          title={isFavorite ? t('Remover dos favoritos') : t('Guardar nos favoritos')}
          aria-label={isFavorite ? t('Remover dos favoritos') : t('Guardar nos favoritos')}
          aria-pressed={isFavorite}
        >
          <Star className={`w-4 h-4 stroke-[2] ${isFavorite ? 'fill-[#111111] text-[#111111]' : ''}`} />
        </button>
      </div>
    </div>
  );
};
