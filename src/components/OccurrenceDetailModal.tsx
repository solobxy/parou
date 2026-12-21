import React, { useRef, useState } from 'react';
import { 
  MapPin, 
  AlertTriangle,
  ThumbsUp,
  Share2
} from 'lucide-react';
import { Folha } from './Folha';
import { Occurrence } from '../types';
import { quandoAconteceu } from '../utils/quando';
import { resumoDoVotante } from '../utils/resumo';
import { t } from '../i18n';
import { rotuloTipoOcorrencia } from '../utils/rotulos';

interface OccurrenceDetailModalProps {
  occurrence: Occurrence | null;
  onClose: () => void;
  voterId?: string;
  onVote?: (id: string, action: 'confirm' | 'unconfirm') => void;
  onUpdateStatus?: (id: string, newStatus: 'Ativa' | 'Em resolução' | 'Resolvida') => void;
}

export const OccurrenceDetailModal: React.FC<OccurrenceDetailModalProps> = ({
  occurrence,
  onClose,
  voterId,
  onVote,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState<string | null>(null);
  const ultima = useRef(occurrence);
  if (occurrence) ultima.current = occurrence;
  const vista = occurrence || ultima.current;

  if (!vista) return null;

  const confirmations = vista.confirmationsCount !== undefined ? vista.confirmationsCount : (vista.upvotes || 0);
  const hasConfirmed = voterId && vista.confirmedBy ? vista.confirmedBy.includes(resumoDoVotante(voterId)) : false;
  const isSevere = vista.severity === 'Grave';

  const handleVote = (action: 'confirm' | 'unconfirm') => {
    if (action === 'confirm' && hasConfirmed) {
      setVoteFeedback(t('Já confirmaste esta ocorrência.'));
      setTimeout(() => setVoteFeedback(null), 2000);
      return;
    }

    if (onVote) {
      onVote(vista.id, action);
      setVoteFeedback(action === 'confirm' ? t('Confirmado.') : t('Voto registado.'));
      setTimeout(() => setVoteFeedback(null), 2000);
    }
  };

  const handleShare = async () => {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // iOS Safari pode recusar a permissão: não mostrar "Copiado" nem deixar a rejeição sem tratamento
    }
  };

  return (
    <Folha
      aberta={Boolean(occurrence)}
      titulo={vista.title}
      onFechar={onClose}
      cabecalho={(
        <div className="flex items-center gap-2 min-w-0">
          {isSevere && <AlertTriangle className="w-4 h-4 text-[#B42318] stroke-[2] shrink-0" />}
          <span className="text-xs font-semibold text-[#5C5C5C] uppercase truncate">
            {rotuloTipoOcorrencia(vista.type, vista.companyOrService)} · {t(vista.severity)}
          </span>
        </div>
      )}
    >
        {vista.imageUrl && (
          <div className="h-48 w-full -mx-4 sm:-mx-5 border-b border-[#E6E6E3] overflow-hidden">
            <img
              src={vista.imageUrl}
              alt={vista.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="pt-3 space-y-3">
          <h2 className="text-[18px] font-semibold text-[#111111] leading-snug">
            {vista.title}
          </h2>

          <p className="text-sm text-[#5C5C5C] leading-relaxed whitespace-pre-line">
            {vista.description}
          </p>

          <div className="pt-2 border-t border-[#E6E6E3] space-y-1.5 text-xs text-[#5C5C5C]">
            <div className="flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#111111] stroke-[2] shrink-0" />
              <span>{vista.locationDetails || `${t(vista.concelho)}, ${t(vista.district)}`}</span>
            </div>
            {vista.transporte && (
              <div>
                <span>{t('Transporte:')} <strong>{vista.transporte}</strong></span>
              </div>
            )}
            <div>
              <span>{t('Publicado:')} <strong className="font-condensada tabular-nums">{quandoAconteceu(vista)}</strong></span>
            </div>
          </div>

          {voteFeedback && (
            <div className="p-2 text-xs bg-[#F4F4F2] text-[#111111] rounded-[6px]">
              {voteFeedback}
            </div>
          )}

          {/* Action Footer */}
          <div className="pt-3 border-t border-[#E6E6E3] flex items-center justify-between gap-2">
            <button
              onClick={() => handleVote('confirm')}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-[8px] text-xs font-semibold min-h-[44px] transition-colors cursor-pointer ${
                hasConfirmed
                  ? 'bg-[#111111] text-[#FFFFFF]'
                  : 'bg-[#F4F4F2] hover:bg-[#E6E6E3] text-[#111111]'
              }`}
            >
              <ThumbsUp className="w-4 h-4 stroke-[2]" />
              <span>{t('Confirmar ({n})', { n: confirmations })}</span>
            </button>

            <button
              onClick={handleShare}
              className="flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#F4F4F2] hover:bg-[#E6E6E3] text-[#111111] text-xs font-semibold min-h-[44px] cursor-pointer"
            >
              <Share2 className="w-4 h-4 stroke-[2]" />
              <span>{copiedLink ? t('Copiado') : t('Partilhar')}</span>
            </button>
          </div>
        </div>
    </Folha>
  );
};
