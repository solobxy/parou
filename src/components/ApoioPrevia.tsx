import React, { useEffect, useState } from 'react';
import { SUPPORT_URL, DONATION_IBAN, DONATION_TITULAR } from '../config/ligacoes';
import { t } from '../i18n';

/** Janela de apoio (café no Ko-fi ou transferência). SÓ aparece em modo de pré-visualização: ?preview=donate.
 *  Nenhum visitante normal a vê e não há nada automático nem temporizado.
 *  FUTURO: quando se decidir mostrar a janela aos utilizadores (por exemplo, a regra dos sete dias),
 *  a condição automática entra aqui, em modoPrevia(), e nunca antes de o Dinis aprovar. */
// Lido já quando o código carrega, antes de qualquer efeito da app poder mexer no endereço.
const PEDIDO_INICIAL = typeof window !== 'undefined' ? { search: window.location.search, hash: window.location.hash } : { search: '', hash: '' };

/** Pré-visualização pedida por ?preview=donate, ?doar ou #doar (no endereço atual ou no de abertura). */
function modoPrevia(): boolean {
  try {
    for (const { search, hash } of [PEDIDO_INICIAL, { search: window.location.search, hash: window.location.hash }]) {
      const q = new URLSearchParams(search);
      if (q.get('preview') === 'donate' || q.has('doar')) return true;
      if (/^#doar\b/i.test(hash)) return true;
    }
  } catch { /* sem URL válido */ }
  return false;
}

export const ApoioPrevia: React.FC = () => {
  const [aberta, setAberta] = useState(modoPrevia);
  const [aba, setAba] = useState<'cafe' | 'transferencia'>('cafe');
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    if (!aberta) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberta(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberta]);
  if (!aberta) return null;
  const copiar = async () => {
    try { await navigator.clipboard.writeText(DONATION_IBAN.replace(/\s+/g, '')); setCopiado(true); setTimeout(() => setCopiado(false), 2500); } catch { /* sem acesso à área de transferência */ }
  };
  const abaCls = (a: boolean) => `flex-1 min-h-[44px] rounded-full text-[14px] font-semibold cursor-pointer ${a ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#111111]'}`;
  return (
    <div className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-[#000000]/40 p-3 pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))]"
      onClick={() => setAberta(false)} data-teste="apoio-previa">
      <div role="dialog" aria-modal="true" aria-label={t('Apoiar a Parou')} onClick={(e) => e.stopPropagation()}
        className="w-[calc(100%-24px)] max-w-[420px] max-h-[90vh] overflow-y-auto overflow-x-hidden overscroll-contain rounded-[20px] bg-[#FFFFFF] text-[#111111] shadow-xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[17px] font-semibold truncate">{t('Apoiar a Parou')}</h2>
          <button type="button" onClick={() => setAberta(false)} aria-label={t('Fechar')}
            className="shrink-0 w-11 h-11 -mr-2 rounded-full bg-[#F4F4F2] active:bg-[#E6E6E3] flex items-center justify-center text-[18px] cursor-pointer">✕</button>
        </div>
        <div role="tablist" className="mt-3 flex gap-1 p-1 rounded-full bg-[#F4F4F2]">
          <button type="button" role="tab" aria-selected={aba === 'cafe'} onClick={() => setAba('cafe')} className={abaCls(aba === 'cafe')}>{t('Café')}</button>
          <button type="button" role="tab" aria-selected={aba === 'transferencia'} onClick={() => setAba('transferencia')} className={abaCls(aba === 'transferencia')}>{t('Transferência')}</button>
        </div>
        {aba === 'cafe' ? (
          <div className="mt-4 space-y-3">
            <p className="text-[14px] text-[#5C5C5C]">{t('Obrigado por usares a Parou. Um café ajuda a manter a app gratuita.')}</p>
            {SUPPORT_URL && (
              <a href={SUPPORT_URL} target="_blank" rel="noopener" className="w-full min-h-[44px] rounded-full bg-[#111111] text-[#FFFFFF] text-[14px] font-semibold flex items-center justify-center">
                {t('☕ Oferecer um café')}
              </a>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {DONATION_IBAN ? (
              <>
                {/* O próprio IBAN é o botão de copiar (copia sem espaços); o titular fica por baixo */}
                <button type="button" onClick={copiar} aria-label={t('Copiar IBAN')}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-[14px] bg-[#F4F4F2] active:bg-[#E6E6E3] text-[#111111] flex items-center justify-between gap-3 cursor-pointer text-left">
                  <span className="text-[15px] font-semibold tabular-nums break-words">{DONATION_IBAN}</span>
                  <span className="shrink-0 text-[13px] font-semibold text-[#5C5C5C]">{copiado ? t('Copiado') : t('Copiar IBAN')}</span>
                </button>
                {DONATION_TITULAR && <p className="text-[13px] text-[#5C5C5C]">{t('Titular')}: <span className="font-semibold text-[#111111] break-words">{DONATION_TITULAR}</span></p>}
              </>
            ) : (
              <p className="text-[14px] text-[#5C5C5C]">{t('IBAN em breve')}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
