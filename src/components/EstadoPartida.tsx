import React from 'react';
import { t } from '../i18n';
import { mostraPrevisto } from '../utils/frescura';

/** Micro-etiqueta: «Em direto» em pílula verde, ou «Previsto» quando só há horário. */
export const EstadoPartida: React.FC<{ isRealtime: boolean; greve?: string }> = ({ isRealtime, greve }) => {
  if (isRealtime) {
    return (
      <span data-teste="estado-tempo-real" className="d6-live text-[#14693A]">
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
      className="d6-previsto"
    >
      {t('Previsto')}
    </span>
  );
};
