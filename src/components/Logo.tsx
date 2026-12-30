import React from 'react';
import { MARCA_P, MARCA_QUADRADO, MARCA_VISTA } from '../marca';

export interface LogoProps {
  size?: number; // Lado do quadrado em píxeis (predefinição: 34)
  className?: string;
}

/** Logótipo PAROU: só o símbolo (ver src/marca.ts). Igual em todos os temas, como o ícone da app. */
export const Logo: React.FC<LogoProps> = ({ size = 34, className = '' }) => (
  <span className={`inline-flex items-center shrink-0 select-none ${className}`} role="img" aria-label="PAROU">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={MARCA_VISTA} aria-hidden="true" className="shrink-0 block" style={{ width: size, height: size }}>
      <path d={MARCA_QUADRADO} fill="#111111" />
      <path d={MARCA_P} fill="none" stroke="#FFFFFF" strokeWidth="10" />
      <circle cx="49" cy="57" r="6.5" fill="#FF6B1A" stroke="#111111" strokeWidth="3" />
    </svg>
  </span>
);
