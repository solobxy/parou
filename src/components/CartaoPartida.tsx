import React from 'react';
import { SeloModoLinha, estiloTintaLinha, codigoLinhaCurto } from './SeloLinha';

/** Cartão de partida Direction 6: fundo pastel da linha, selo circular, ETA na cor da linha. */
export const CartaoPartida: React.FC<{
  modo?: string;
  color?: string;
  lineCode: string;
  destination: React.ReactNode;
  subtitle?: React.ReactNode;
  eta: React.ReactNode;
  etaClassName?: string;
  meta?: React.ReactNode;
  estado?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  role?: string;
  tabIndex?: number;
  ariaLabel?: string;
  dataTeste?: string;
  operatorId?: string;
  operatorName?: string;
  lineName?: string;
}> = ({
  modo,
  color,
  lineCode,
  destination,
  subtitle,
  eta,
  etaClassName = '',
  meta,
  estado,
  trailing,
  className = '',
  onClick,
  onKeyDown,
  role,
  tabIndex,
  ariaLabel,
  dataTeste,
  operatorId,
  operatorName,
  lineName,
}) => {
  const pedido = { operatorId, feedId: operatorId, operatorName, lineCode, lineName, routeColor: color };
  return (
  <div
    data-teste={dataTeste}
    role={role}
    tabIndex={tabIndex}
    onClick={onClick}
    onKeyDown={onKeyDown}
    aria-label={ariaLabel}
    className={`d6-linha-tint d6-press d6-partida ${className}`}
    style={estiloTintaLinha(color, pedido)}
  >
    <SeloModoLinha modo={modo} color={color} operatorId={operatorId} operatorName={operatorName} lineCode={lineCode} lineName={lineName} />
    <div className="d6-partida-meio min-w-0">
      <div className="d6-codigo-linha">{codigoLinhaCurto(lineCode)}</div>
      <div className="d6-partida-destino">{destination}</div>
      {subtitle ? <div className="d6-partida-sub">{subtitle}</div> : null}
    </div>
    <div className="d6-partida-direita">
      <div className={`d6-eta ${etaClassName}`}>{eta}</div>
      {meta ? <div className="d6-partida-hora">{meta}</div> : null}
      {estado}
    </div>
    {trailing}
  </div>
  );
};
