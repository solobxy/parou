import React from 'react';
import { Clock } from 'lucide-react';
import { t } from '../i18n';
import { quadraAgora } from '../utils/quadra';

/** Aviso das vésperas (Natal e Ano Novo): as últimas partidas são mais cedo. Aparece e desaparece sozinho. */
export const AvisoQuadra: React.FC<{ className?: string }> = ({ className = '' }) => {
  const quadra = quadraAgora();
  if (!quadra) return null;
  return (
    <div role="status" data-teste="aviso-quadra" className={`flex items-start gap-2.5 rounded-[14px] bg-[#FFF4E0] px-3.5 py-3 text-[14px] leading-snug text-[#111111] ${className}`}>
      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B00] stroke-[2.25]" aria-hidden="true" />
      <span>
        <b className="font-semibold">{quadra === 'natal' ? t('Horários de Natal.') : t('Horários de Ano Novo.')}</b>{' '}
        {t('Muitos transportes acabam mais cedo na véspera e começam mais tarde no feriado. Confirma a última partida com o operador.')}
      </span>
    </div>
  );
};
