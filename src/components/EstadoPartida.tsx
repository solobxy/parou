import React from 'react';
import { t } from '../i18n';
import { mostraPrevisto } from '../utils/frescura';

/** Micro-etiqueta: «Em direto» com ponto, ou «Previsto» quando só há horário. */
export const EstadoPartida: React.FC<{ isRealtime: boolean; greve?: string }> = ({ isRealtime, greve }) => {
  if (isRealtime) {
    return (
      <span data-teste="estado-tempo-real" className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.04em] text-[#166534]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" aria-hidden="true" />
        {t('Em direto')}
      </span>
    );
  }
  if (!mostraPrevisto(isRealtime, greve)) return null;
  return (
    <span
      data-teste="estado-previsto"
      title={t('Horário oficial — sem sinal GPS em direto')}
      aria-label={t('Horário oficial — sem sinal GPS em direto')}
      className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6B6B6B]"
    >
      {t('Previsto')}
    </span>
  );
};
