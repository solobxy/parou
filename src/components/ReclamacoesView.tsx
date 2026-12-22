import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useVoltarFecha } from '../utils/janelas';
import { 
  Plus, 
  Search, 
  ThumbsUp, 
  MessageSquare, 
  MapPin, 
  X,
  ChevronDown,
  ChevronUp,
  Send
} from 'lucide-react';
import { Complaint, ComplaintComment, UserProfile } from '../types';
import { 
  subscribeComplaints, 
  createComplaint, 
  voteComplaint, 
  subscribeComplaintComments,
  addComplaintComment,
  getVoterId,
  checkReportRateLimit,
  recordReportSubmission
} from '../services/conta';
import { CIDADES_OPTIONS } from '../data/mockData';
import { t, LOCALE } from '../i18n';
import { resumoDoVotante } from '../utils/resumo';
import { CampoIsco } from './CampoIsco';

interface ReclamacoesViewProps {
  currentUser?: UserProfile | null;
  onOpenLoginModal?: () => void;
}

const COMMON_OPERATORS = [
  'CP - Comboios de Portugal',
  'Metro de Lisboa',
  'Metro do Porto',
  'Carris',
  'STCP',
  'Fertagus',
  'Carris Metropolitana',
  'Transtejo Soflusa',
  'Outro',
];

export const ReclamacoesView: React.FC<ReclamacoesViewProps> = ({
  currentUser,
}) => {
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  useVoltarFecha(isModalOpen, () => setIsModalOpen(false));
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [activeComments, setActiveComments] = useState<Record<string, ComplaintComment[]>>({});
  const [submittingComment, setSubmittingComment] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterOperator, setFilterOperator] = useState('Todos');

  // Form State
  const [formTitle, setFormTitle] = useState('');
  const [formText, setFormText] = useState('');
  const [formCompany, setFormCompany] = useState(COMMON_OPERATORS[0]);
  const [formDistrict, setFormDistrict] = useState('Lisboa');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const unsubscribe = subscribeComplaints((list) => {
      setComplaints(list);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const voterId = useMemo(() => getVoterId(currentUser?.userId), [currentUser?.userId]);
  const meuResumo = useMemo(() => resumoDoVotante(voterId), [voterId]);
  // Comentários abertos: cada um acompanha-se até ser fechado (ou a página sair)
  const parar = useRef<Record<string, () => void>>({});
  useEffect(() => () => { Object.values(parar.current).forEach((f) => f()); parar.current = {}; }, []);

  const handleVote = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await voteComplaint(id, voterId);
  };

  const handleToggleComments = (id: string) => {
    if (expandedCommentsId === id) {
      setExpandedCommentsId(null);
      parar.current[id]?.();
      delete parar.current[id];
    } else {
      if (expandedCommentsId) {
        parar.current[expandedCommentsId]?.();
        delete parar.current[expandedCommentsId];
      }
      setExpandedCommentsId(id);
      parar.current[id] = subscribeComplaintComments(id, (comments) => {
        setActiveComments((prev) => ({ ...prev, [id]: comments }));
      });
    }
  };

  const handleAddComment = async (e: React.FormEvent, complaintId: string) => {
    e.preventDefault();
    const text = (commentInputs[complaintId] || '').trim();
    if (!text) return;

    setSubmittingComment(complaintId);
    try {
      await addComplaintComment(
        complaintId,
        text,
        currentUser?.displayName || t('Anónimo'),
        currentUser?.uid || 'anonimo'
      );
      setCommentInputs((prev) => ({ ...prev, [complaintId]: '' }));
    } finally {
      setSubmittingComment(null);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formText.trim()) {
      setFormError('Preencha o título e a descrição.');
      return;
    }

    const limite = checkReportRateLimit();
    if (!limite.allowed) {
      setFormError(t('Aguarda {s} s antes de submeter outra vez.', { s: limite.remainingSeconds }));
      return;
    }

    setFormSubmitting(true);
    setFormError('');

    try {
      await createComplaint({
        title: formTitle.trim(),
        text: formText.trim(),
        companyOrService: formCompany,
        company: formCompany,
        serviceType: 'Transportes',
        district: formDistrict,
        concelho: formDistrict,
        authorName: currentUser?.displayName || t('Anónimo'),
        authorId: currentUser?.uid || 'anonimo',
        timestamp: Date.now(),
      });

      recordReportSubmission();
      setIsModalOpen(false);
      setFormTitle('');
      setFormText('');
    } catch (err: any) {
      setFormError(err.message || 'Erro ao submeter reclamação.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const filtered = useMemo(() => {
    return complaints.filter((c) => {
      const companyName = c.company || c.companyOrService || '';
      if (filterOperator !== 'Todos' && companyName !== filterOperator) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          c.title.toLowerCase().includes(q) ||
          c.text.toLowerCase().includes(q) ||
          companyName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [complaints, filterOperator, searchQuery]);

  return (
    <div className="space-y-4 max-w-4xl mx-auto py-2 px-3 sm:px-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E6E6E3] pb-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111111]">
            {t('Reclamações')}
          </h1>
          <p className="text-xs text-[#5C5C5C] mt-0.5">
            {t('Partilha e consulta experiências com os operadores.')}
          </p>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="flex items-center justify-center gap-1.5 px-4 py-2 bg-[#FF6B1A] text-[#111111] font-bold text-xs rounded-[8px] brand-chamfer min-h-[44px] cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>{t('Nova reclamação')}</span>
        </button>
      </div>

      {/* Search and Filters */}
      <div className="p-3 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] space-y-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5C5C5C] stroke-[2]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('Assunto ou operador')}
            aria-label={t('Assunto ou operador')}
            className="w-full pl-9 pr-3 py-2 bg-[#FFFFFF] border border-[#E6E6E3] rounded-[8px] text-sm text-[#111111] placeholder-[#5C5C5C] focus:outline-none focus:border-[#111111] min-h-[44px]"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {['Todos', ...COMMON_OPERATORS].map((op) => (
            <button
              key={op}
              onClick={() => setFilterOperator(op)}
              className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold whitespace-nowrap min-h-[36px] transition-colors cursor-pointer ${
                filterOperator === op
                  ? 'bg-[#111111] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] text-[#5C5C5C] hover:text-[#111111] border border-[#E6E6E3]'
              }`}
            >
              {t(op)}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#5C5C5C]">
            {t('A carregar reclamações...')}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5C5C5C]">
            {t('Sem reclamações registadas.')}
          </div>
        ) : (
          filtered.map((item) => {
            const isExpanded = expandedCommentsId === item.id;
            const comments = activeComments[item.id] || [];
            const hasVoted = item.upvotedBy?.includes(meuResumo);

            return (
              <div key={item.id} className="p-4 hover:bg-[#F4F4F2]/50 transition-colors">
                <div className="space-y-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs leading-snug text-[#5C5C5C]">
                      <strong className="text-[#111111]">{t(item.company || item.companyOrService || "")}</strong>
                      {[item.district, new Date(item.timestamp).toLocaleDateString(LOCALE)].filter(Boolean).map((x) => ` · ${x}`).join('')}
                    </div>

                    <h3 className="text-base font-semibold text-[#111111] leading-snug break-words">
                      {item.title}
                    </h3>

                    <p className="text-sm text-[#5C5C5C] leading-relaxed break-words">
                      {item.text}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      aria-label={t('Concordo ({n})', { n: item.upvotes || 0 })}
                      aria-pressed={Boolean(hasVoted)}
                      onClick={(e) => handleVote(e, item.id)}
                      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] text-xs font-semibold min-h-[44px] min-w-[52px] justify-center transition-colors cursor-pointer ${
                        hasVoted
                          ? 'bg-[#111111] text-[#FFFFFF]'
                          : 'bg-[#F4F4F2] hover:bg-[#E6E6E3] text-[#111111]'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5 stroke-[2]" />
                      <span className="font-condensada tabular-nums">{item.upvotes || 0}</span>
                    </button>

                    <button
                      aria-label={t('Comentários ({n})', { n: item.commentsCount || 0 })}
                      aria-expanded={isExpanded}
                      onClick={() => handleToggleComments(item.id)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-[#F4F4F2] hover:bg-[#E6E6E3] text-[#111111] text-xs font-semibold min-h-[44px] min-w-[52px] justify-center cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 stroke-[2]" />
                      <span className="font-condensada tabular-nums">{item.commentsCount || 0}</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Expanded Comments */}
                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-[#E6E6E3] space-y-2.5 pl-2">
                    {comments.length > 0 && (
                      <div className="space-y-1.5 divide-y divide-[#E6E6E3]">
                        {comments.map((com) => (
                          <div key={com.id} className="pt-1.5 text-xs">
                            <div className="flex items-center flex-wrap gap-x-2 text-[#5C5C5C]">
                              <strong className="text-[#111111]">{t(com.authorName)}</strong>
                              <span className="font-condensada tabular-nums">
                                {new Date(com.timestamp).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-[#111111] mt-0.5 leading-relaxed whitespace-pre-line break-words">{com.text}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* New comment input */}
                    <form onSubmit={(e) => handleAddComment(e, item.id)} className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={commentInputs[item.id] || ''}
                        onChange={(e) => setCommentInputs({ ...commentInputs, [item.id]: e.target.value })}
                        placeholder={t('Escrever comentário...')}
                        className="flex-1 min-w-0 px-3 py-1.5 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[6px] text-xs text-[#111111] min-h-[36px]"
                      />
                      <button
                        type="submit"
                        disabled={submittingComment === item.id}
                        className="p-2 bg-[#111111] text-[#FFFFFF] rounded-[6px] cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
                        aria-label={t('Enviar')}
                      >
                        <Send className="w-3.5 h-3.5 stroke-[2]" />
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* New Complaint Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-[#FFFFFF] border border-[#E6E6E3] rounded-[8px] max-w-lg w-full max-h-[calc(100dvh-24px)] overflow-y-auto overscroll-contain p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E6E6E3] pb-2">
              <h2 className="text-base font-bold text-[#111111]">{t('Nova reclamação')}</h2>
              <button
                onClick={() => setIsModalOpen(false)}
                aria-label={t('Fechar')}
                className="w-11 h-11 -my-2 -mr-2 rounded-full flex items-center justify-center cursor-pointer text-[#5C5C5C] hover:text-[#111111]"
              >
                <X className="w-5 h-5 stroke-[2]" />
              </button>
            </div>

            {formError && <p role="alert" className="text-xs text-[#B42318]">{t(formError)}</p>}

            <form onSubmit={handleSubmitComplaint} className="space-y-3 text-xs">
              <CampoIsco />
              <div>
                <label className="block text-[#5C5C5C] font-semibold mb-1">{t('Operador')}</label>
                <select aria-label={t('Operador')}
                  value={formCompany}
                  onChange={(e) => setFormCompany(e.target.value)}
                  className="w-full p-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-[#111111] min-h-[44px]"
                >
                  {COMMON_OPERATORS.map((op) => (
                    <option key={op} value={op}>{t(op)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[#5C5C5C] font-semibold mb-1">{t('Título')}</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={t('Ex: Supressão de comboio sem aviso')}
                  className="w-full p-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-sm text-[#111111] min-h-[44px]"
                />
              </div>

              <div>
                <label className="block text-[#5C5C5C] font-semibold mb-1">{t('Descrição')}</label>
                <textarea
                  rows={4}
                  required
                  value={formText}
                  onChange={(e) => setFormText(e.target.value)}
                  placeholder={t('Explique o que aconteceu...')}
                  className="w-full p-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-sm text-[#111111] min-h-[80px]"
                />
              </div>

              <div>
                <label className="block text-[#5C5C5C] font-semibold mb-1">{t('Distrito')}</label>
                <select aria-label={t('Distrito')}
                  value={formDistrict}
                  onChange={(e) => setFormDistrict(e.target.value)}
                  className="w-full p-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-[#111111] min-h-[44px]"
                >
                  {CIDADES_OPTIONS.filter((c) => c !== 'Todas').map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="w-full py-2.5 bg-[#FF6B1A] text-[#111111] font-bold text-sm rounded-[8px] brand-chamfer min-h-[44px] cursor-pointer"
                >
                  {formSubmitting ? t('A submeter...') : t('Submeter reclamação')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
