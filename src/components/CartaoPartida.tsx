import React from 'react';
import { SeloModoLinha, estiloTintaLinha, codigoLinhaCurto } from './SeloLinha';

const igual = (s: string) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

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
  const codigo = codigoLinhaCurto(lineCode);
  // Comboios sem número: a linha chama-se como o destino e lia-se «Aveiro Aveiro». Aparece uma vez só.
  const soDestino = typeof destination === 'string' && igual(destination) === igual(codigo);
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
      {/* Número e destino na mesma linha: cabem mais partidas no ecrã. Um destino comprido passa para a linha de baixo */}
      <div className="d6-partida-destino"><span className={`d6-codigo-linha ${soDestino ? 'd6-codigo-nome' : ''}`}>{codigo}</span>{soDestino ? null : <> {destination}</>}</div>
      {subtitle ? <div className="d6-partida-sub">{subtitle}</div> : null}
    </div>
    <div className="d6-partida-direita">
      <div className={`d6-eta ${etaClassName}`}>{eta}</div>
      {meta || estado ? <div className="d6-partida-estado">{meta ? <span className="d6-partida-hora">{meta}</span> : null}{estado}</div> : null}
    </div>
    {trailing}
  </div>
  );
};
