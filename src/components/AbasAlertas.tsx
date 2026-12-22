// Alertas e Notícias eram dois separadores com o mesmo assunto (greves, trânsito, incêndios) e cada um tinha cerca de 4% das
// visitas do Perto. Agora é um só: «Alertas», em lista ou no mapa.
import React from 'react';
import { List, Map as IconeMapa } from 'lucide-react';
import { t } from '../i18n';

export const AbasAlertas: React.FC<{ ativa: 'lista' | 'mapa'; onMudar: (a: 'lista' | 'mapa') => void }> = ({ ativa, onMudar }) => (
  <div role="group" aria-label={t('Ver os alertas em')} className="shrink-0 inline-grid grid-cols-2 gap-1 p-1 rounded-full bg-[#E6E6E3]" data-teste="abas-alertas">
    {([['lista', 'Lista', List], ['mapa', 'Mapa', IconeMapa]] as const).map(([id, nome, Icone]) => (
      <button
        key={id}
        type="button"
        aria-pressed={ativa === id}
        onClick={() => { if (ativa !== id) onMudar(id); }}
        data-teste={`alertas-${id}`}
        className={`h-10 px-3.5 max-[359px]:px-3 max-[359px]:[&_svg]:hidden rounded-full text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${ativa === id ? 'bg-[#FFFFFF] text-[#111111] shadow-sm' : 'text-[#5C5C5C] hover:text-[#111111]'}`}
      >
        <Icone className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
        {t(nome)}
      </button>
    ))}
  </div>
);
