import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useVoltarFecha } from '../utils/janelas';
import { semMovimento } from './Moeda';
import { BotaoFechar } from './BotaoFechar';

const FOCAVEIS = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Janela curta ao centro (ponto do dia, festas). O fundo escurece e desfoca, para se perceber que é uma janela por cima da
 * app; fecha com o X, com um toque fora, com Esc e com o gesto de voltar. O foco fica lá dentro e volta ao sítio no fim.
 */
export const JanelaCentro: React.FC<{
  aberta: boolean;
  onFechar: () => void;
  tituloId: string;
  teste: string;
  testeFechar?: string;
  className?: string;
  style?: React.CSSProperties;
  /** Há outra janela por cima (editor do avatar): as teclas são dela */
  coberta?: boolean;
  children: React.ReactNode;
}> = ({ aberta, onFechar, tituloId, teste, testeFechar, className = '', style, coberta, children }) => {
  const [montada, setMontada] = useState(aberta);
  const [aSair, setASair] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const fecharRef = useRef(onFechar); fecharRef.current = onFechar;
  const cobertaRef = useRef(coberta); cobertaRef.current = coberta;
  const fechar = useCallback(() => fecharRef.current(), []);
  useVoltarFecha(aberta, fechar);

  useEffect(() => {
    if (aberta) { setMontada(true); setASair(false); return; }
    if (!montada) return;
    if (semMovimento()) { setMontada(false); return; }
    setASair(true);
    const id = setTimeout(() => { setMontada(false); setASair(false); }, 190);
    return () => clearTimeout(id);
  }, [aberta, montada]);

  useEffect(() => {
    if (!aberta || !montada) return;
    const origem = document.activeElement as HTMLElement | null;
    const aoTecla = (e: KeyboardEvent) => {
      if (cobertaRef.current || !caixa.current) return;
      if (e.key === 'Escape') { e.stopPropagation(); fechar(); return; }
      if (e.key !== 'Tab') return;
      const lista = Array.from(caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)).filter((x) => x.offsetParent !== null);
      if (!lista.length) return;
      const primeiro = lista[0], ultimo = lista[lista.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    document.addEventListener('keydown', aoTecla, true);
    const id = setTimeout(() => (caixa.current?.querySelector<HTMLElement>('[data-foco]') || caixa.current)?.focus({ preventScroll: true }), 40);
    return () => {
      clearTimeout(id);
      document.removeEventListener('keydown', aoTecla, true);
      try { origem?.focus?.({ preventScroll: true }); } catch { /* já não existe */ }
    };
  }, [aberta, montada, fechar]);

  if (!montada || typeof document === 'undefined') return null;
  return createPortal(
    <div
      className={`janela-fundo ${aSair ? 'janela-fundo-sai pointer-events-none' : ''} fixed inset-0 z-[65] flex items-center justify-center px-4 py-[max(1rem,env(safe-area-inset-top))]`}
      data-teste={teste}
      inert={aSair || undefined}
      onMouseDown={(e) => { if (e.target === e.currentTarget) fechar(); }}
    >
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        style={style}
        className={`${aSair ? 'janela-sai' : 'janela-entra'} relative w-full max-w-[380px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[28px] outline-none ${className}`}
      >
        {children}
        <BotaoFechar onClick={fechar} teste={testeFechar} className="absolute right-1.5 top-1.5 z-10" />
      </div>
    </div>,
    document.body,
  );
};
