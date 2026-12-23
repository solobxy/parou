import React from 'react';
import { X } from 'lucide-react';
import { t } from '../i18n';

/**
 * O X das janelas: um círculo coral, igual em todas e visível em todos os temas (cores em --d6-fechar-*, index.css).
 * A área de toque tem 44 px; o círculo que se vê tem 34.
 */
export const BotaoFechar: React.FC<{ onClick: () => void; className?: string; teste?: string; rotulo?: string }> = ({ onClick, className = '', teste, rotulo }) => (
  <button type="button" onClick={onClick} aria-label={rotulo || t('Fechar')} data-teste={teste} className={`d6-fechar ${className}`}>
    <span><X className="w-[18px] h-[18px] stroke-[2.75]" aria-hidden="true" /></span>
  </button>
);
