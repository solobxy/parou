import React, { useId } from 'react';
import { MARCA_AROU, MARCA_P, MARCA_PROPORCAO, MARCA_VISTA } from '../marca';

export interface LogoProps {
  size?: number; // Altura do P em píxeis (predefinição: 28)
  className?: string;
  showText?: boolean; // false: só o símbolo
}

/**
 * Logótipo PAROU: o P do símbolo é a primeira letra e «arou» tem o mesmo traço (ver src/marca.ts).
 * As letras usam currentColor e o ponto muda com o tema (.logo-ponto).
 */
export const Logo: React.FC<LogoProps> = ({ size = 28, className = '', showText = true }) => {
  const maskId = `parou-corte-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const largura = showText ? size * MARCA_PROPORCAO : size * 0.7;
  return (
    <span className={`inline-flex items-center shrink-0 select-none ${className}`} role="img" aria-label="PAROU">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={showText ? MARCA_VISTA : '29 20 42 60'}
        aria-hidden="true"
        className="shrink-0 block"
        style={{ width: `${largura.toFixed(1)}px`, height: `${size}px` }}
      >
        {/* Em unidades do desenho: com a caixa automática, a máscara cortava a borda esquerda do P */}
        <mask id={maskId} maskUnits="userSpaceOnUse" x="20" y="10" width="240" height="80">
          <rect x="20" y="10" width="240" height="80" fill="#FFFFFF" />
          <circle cx="49" cy="57" r="8" fill="#000000" />
        </mask>
        <g fill="none" stroke="currentColor" strokeWidth="10">
          <path d={MARCA_P} mask={`url(#${maskId})`} />
          {showText && <path d={MARCA_AROU} />}
        </g>
        <circle cx="49" cy="57" r="6.5" fill="#FF6B1A" className="logo-ponto" />
      </svg>
    </span>
  );
};
