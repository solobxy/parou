import React from 'react';
import { chipLegivel } from '../utils/contraste';
import { corDaLinha } from '../data/coresOperadores';

interface LineChipProps {
  number: string;
  color?: string;
  textColor?: string;
  className?: string;
  operatorId?: string;
  operatorName?: string;
  lineName?: string;
}

/**
 * Line Number Chip: Exactly 32x28px, 4px corners, Plus Jakarta Sans 700.
 * The only place where official line colors appear in the UI.
 */
export const LineChip: React.FC<LineChipProps> = ({
  number,
  color,
  textColor,
  className = '',
  operatorId,
  operatorName,
  lineName,
}) => {
  const corResolvida = (operatorId || operatorName)
    ? corDaLinha({ operatorId, feedId: operatorId, operatorName, lineCode: number, lineName, routeColor: color })
    : color;
  const corPedida = corResolvida ? (corResolvida.startsWith('#') ? corResolvida : `#${corResolvida}`) : '#F4F4F2';
  const legivel = corResolvida ? chipLegivel(corPedida, textColor) : { fundo: corPedida, texto: textColor || '#111111' };
  const bgColor = legivel.fundo;
  const resolvedTextColor = legivel.texto;
  // nomes compridos (CP: «Linha de Marco de Canaveses») sem o «Linha de» e com um máximo de largura: o destino tem de caber
  const curto = String(number || '').replace(/^linha (de |do |da |dos |das )?/i, '');
  const borderStyle = !corResolvida || corResolvida.toLowerCase() === '#ffffff' ? '1px solid #E6E6E3' : 'none';

  return (
    <span
      className={`min-w-[32px] max-w-[7.5rem] h-[28px] px-1.5 rounded-[8px] font-bold text-sm tracking-tight inline-flex items-center justify-center leading-none tabular-nums shrink-0 select-none ${className}`}
      style={{
        backgroundColor: bgColor,
        color: resolvedTextColor,
        border: borderStyle,
      }}
      title={`Linha ${number}`}
    >
      <span className="truncate leading-[1.3]">{curto || number}</span>
    </span>
  );
};
