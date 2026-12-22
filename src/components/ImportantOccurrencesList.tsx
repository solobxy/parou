import React from 'react';
import { ChevronRight, AlertTriangle } from 'lucide-react';
import { Occurrence } from '../types';
import { localDeOcorrencia, separarTitulo } from '../utils/textoOcorrencia';
import { quandoAconteceu } from '../utils/quando';
import { t, tn } from '../i18n';

interface ImportantOccurrencesListProps {
  occurrences: Occurrence[];
  onSelectOccurrence: (occurrence: Occurrence) => void;
  onViewAll: () => void;
}

export const ImportantOccurrencesList: React.FC<ImportantOccurrencesListProps> = ({
  occurrences,
  onSelectOccurrence,
  onViewAll,
}) => {
  return (
    <div className="w-full rounded-[8px] bg-[#FFFFFF] border border-[#E6E6E3] overflow-hidden">
      {/* Header */}
      <div className="p-3.5 bg-[#F4F4F2] border-b border-[#E6E6E3] flex items-center justify-between">
        <h2 className="text-sm font-bold text-[#111111]">
          {t('Ocorrências importantes')}
        </h2>
        <button
          onClick={onViewAll}
          className="text-xs font-semibold text-[#111111] hover:underline cursor-pointer min-h-[32px] flex items-center"
        >
          {t('Ver todas')}
        </button>
      </div>

      {/* List */}
      <div className="divide-y divide-[#E6E6E3]">
        {occurrences.length === 0 ? (
          <div className="p-4 text-center text-xs text-[#5C5C5C]">
            {t('Sem ocorrências importantes no momento.')}
          </div>
        ) : (
          occurrences.map((item) => {
            const isSevere = item.severity === 'Grave';
            const { operador, titulo } = separarTitulo(item.title);

            return (
              <div
                key={item.id}
                onClick={() => onSelectOccurrence(item)}
                className="p-3.5 hover:bg-[#F4F4F2] transition-colors cursor-pointer flex items-center justify-between gap-3 min-h-[44px]"
                role="button"
                tabIndex={0}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    {isSevere && (
                      <AlertTriangle className="w-3.5 h-3.5 mt-[3px] text-[#B42318] stroke-[2] shrink-0" />
                    )}
                    <h3 className="text-sm font-semibold text-[#111111] leading-snug line-clamp-2 break-words min-w-0">
                      {titulo}
                    </h3>
                  </div>
                  <div className="text-xs text-[#5C5C5C] mt-0.5">
                    {[quandoAconteceu(item), localDeOcorrencia(item, t), operador, item.transporte].filter(Boolean).join(' · ')}
                  </div>
                </div>

                <ChevronRight className="shrink-0 w-4 h-4 text-[#5C5C5C] stroke-[2]" aria-hidden="true" />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
