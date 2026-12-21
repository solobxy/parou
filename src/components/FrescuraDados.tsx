import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { t } from '../i18n';
import { estadoFrescura } from '../utils/frescura';

/** «Atualizado agora» / «há Xs», a âmbar se passou mais de 2 min, com um toque para atualizar. */
export const FrescuraDados: React.FC<{ quando: number | null; aoAtualizar: () => void; compacto?: boolean }> = ({ quando, aoAtualizar, compacto = false }) => {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const i = window.setInterval(() => setAgora(Date.now()), 5000);
    return () => window.clearInterval(i);
  }, []);
  if (quando == null) return null;
  const f = estadoFrescura(quando, agora);
  const texto = f.texto === 'há {n} s' ? t('há {n} s', { n: f.segundos }) : t(f.texto);
  return (
    <div className={`${compacto ? 'inline-flex' : 'mt-1 flex'} items-center gap-1`} data-teste="frescura-dados">
      <span className={`text-[12px] font-medium ${compacto ? 'hidden' : ''} ${f.stale ? 'text-[#8A4B00]' : 'text-[var(--d6-muted)]'}`}>{texto}</span>
      <button
        type="button"
        onClick={aoAtualizar}
        aria-label={t('Atualizar')}
        title={t('Atualizar')}
        data-teste="frescura-atualizar"
        className={`${compacto ? 'w-7 h-7' : 'w-8 h-8 -my-1'} relative before:absolute before:-inset-2 before:content-[''] rounded-full text-[var(--d6-muted)] flex items-center justify-center cursor-pointer active:bg-[var(--d6-page)]`}
      >
        <RefreshCw className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
      </button>
    </div>
  );
};
