import React from 'react';
import { t } from '../i18n';
import { mostraPrevisto } from '../utils/frescura';

/** Micro-etiqueta: «Em direto» com o ponto verde, ou «Previsto» quando só há horário. */
export const EstadoPartida: React.FC<{ isRealtime: boolean; greve?: string }> = ({ isRealtime, greve }) => {
  if (isRealtime) {
    return (
      <span data-teste="estado-tempo-real" className="inline-flex items-center gap-1 rounded-full bg-[#F4F4F2] px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#14693A]">
        <span className="parou-live-dot" aria-hidden="true" />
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
