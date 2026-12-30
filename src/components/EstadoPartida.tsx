import React from 'react';
import { t } from '../i18n';
import { mostraPrevisto } from '../utils/frescura';

/** Micro-etiqueta: «Em direto» em pílula verde, «Sem sinal» se já devia vir a caminho e o operador não o vê, ou «Previsto» quando só há horário. */
export const EstadoPartida: React.FC<{ isRealtime: boolean; greve?: string; semSinal?: boolean }> = ({ isRealtime, greve, semSinal }) => {
  if (isRealtime) {
    return (
      <span data-teste="estado-tempo-real" className="d6-live">
        {t('Em direto')}
      </span>
    );
  }
  if (!mostraPrevisto(isRealtime, greve)) return null;
  if (semSinal) {
    return (
      <span
        data-teste="estado-sem-sinal"
        title={t('O operador não está a receber sinal deste autocarro. Pode não passar.')}
        aria-label={t('O operador não está a receber sinal deste autocarro. Pode não passar.')}
        className="d6-sem-sinal text-[#8A4B00]"
      >
        {t('Sem sinal')}
      </span>
    );
  }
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

/** «Pode não passar», numa linha só sua: a hora do seguinte, por baixo, é o que faz falta e cortava-se. */
export const PodeNaoPassar: React.FC<{ semSinal?: boolean }> = ({ semSinal }) => (semSinal
  ? <span data-teste="pode-nao-passar" className="block truncate text-[12px] leading-snug font-semibold text-[#8A4B00]">{t('Pode não passar')}</span>
  : null);
