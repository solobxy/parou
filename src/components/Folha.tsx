import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { t } from '../i18n';
import { useVoltarFecha } from '../utils/janelas';
import { folhaDesmontaJa, folhaDeveFechar, velocidadeDoArrasto } from '../utils/folhaGesto';

interface FolhaProps {
  aberta: boolean;
  titulo: string;
  onFechar: () => void;
  children: React.ReactNode;
  rodape?: React.ReactNode;
  /** Conteúdo do cabeçalho, quando o título sozinho não chega (ex.: linha + estrela) */
  cabecalho?: React.ReactNode;
  /** "larga" para editores com duas colunas no ecrã grande */
  largura?: 'normal' | 'larga';
  /** Classe de empilhamento; o comprovativo do atraso fica acima dos avisos do mapa */
  zIndexClass?: string;
}

// Folhas abertas por ordem: com uma por cima da outra, Esc e Tab só valem para a de cima
const abertas: object[] = [];
let folhasNoEcra = 0;

export function empilharJanela(eu: object): () => void {
  abertas.push(eu);
  return () => {
    const i = abertas.indexOf(eu);
    if (i >= 0) abertas.splice(i, 1);
  };
}

export function janelaNoTopo(eu: object): boolean {
  return abertas[abertas.length - 1] === eu;
}

function marcarFolha(aberta: boolean) {
  folhasNoEcra += aberta ? 1 : -1;
  if (folhasNoEcra < 0) folhasNoEcra = 0;
  const el = document.documentElement;
  if (folhasNoEcra > 0) el.setAttribute('data-folha-aberta', '1');
  else el.removeAttribute('data-folha-aberta');
}

const FOCAVEIS = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function reduzirMovimento(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Janela da comunidade: no telemóvel sobe do fundo (ocupa quase todo o ecrã), no tablet e no computador
 * aparece ao centro. Fecha com Esc, toque fora ou no X; o foco fica preso lá dentro e volta ao sítio
 * de onde veio quando fecha.
 */
export const Folha: React.FC<FolhaProps> = ({
  aberta, titulo, onFechar, children, rodape, cabecalho, largura = 'normal', zIndexClass = 'z-[70]',
}) => {
  useVoltarFecha(aberta, onFechar);
  const caixa = useRef<HTMLDivElement>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const aoFechar = useRef(onFechar);
  aoFechar.current = onFechar;
  const [montada, setMontada] = useState(aberta);
  const [aSair, setASair] = useState(false);
  const [desloc, setDesloc] = useState(0);
  const [aArrastar, setAArrastar] = useState(false);
  const arrasto = useRef({ ativo: false, y0: 0, t0: 0, dy: 0 });

  useEffect(() => {
    if (aberta) {
      setMontada(true);
      setASair(false);
      setDesloc(0);
      return;
    }
    if (!montada) return;
    if (folhaDesmontaJa(reduzirMovimento())) {
      setMontada(false);
      setASair(false);
      return;
    }
    setASair(true);
    const seguro = window.setTimeout(() => { setMontada(false); setASair(false); }, 250);
    return () => window.clearTimeout(seguro);
  }, [aberta, montada]);

  useEffect(() => {
    if (!aberta) return;
    const origem = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const eu = {};
    const sair = empilharJanela(eu);
    marcarFolha(true);
    document.body.style.overflow = 'hidden';
    const aoTecla = (e: KeyboardEvent) => {
      if (!janelaNoTopo(eu)) return;
      if (e.key === 'Escape') { e.stopPropagation(); aoFechar.current(); return; }
      if (e.key !== 'Tab' || !caixa.current) return;
      const lista = Array.from(caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)).filter((x) => x.offsetParent !== null);
      if (lista.length === 0) return;
      const primeiro = lista[0], ultimo = lista[lista.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    document.addEventListener('keydown', aoTecla, true);
    const temporizador = setTimeout(() => {
      const alvo = caixa.current?.querySelector<HTMLElement>('[data-foco]');
      (alvo || caixa.current)?.focus({ preventScroll: true });
    }, 40);
    return () => {
      clearTimeout(temporizador);
      sair();
      marcarFolha(false);
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', aoTecla, true);
      try { origem?.focus?.({ preventScroll: true }); } catch {}
    };
  }, [aberta]);

  const comecarArrasto = (e: React.TouchEvent) => {
    if (aSair) return;
    const alvo = e.target as HTMLElement;
    if (alvo.closest('button, a')) return;
    if ((corpo.current?.scrollTop || 0) > 0) return;
    const toque = e.touches[0];
    if (!toque) return;
    arrasto.current = { ativo: true, y0: toque.clientY, t0: Date.now(), dy: 0 };
    setAArrastar(true);
  };
  const moverArrasto = (e: React.TouchEvent) => {
    if (!arrasto.current.ativo) return;
    const toque = e.touches[0];
    if (!toque) return;
    const dy = Math.max(0, toque.clientY - arrasto.current.y0);
    arrasto.current.dy = dy;
    setDesloc(dy);
  };
  const acabarArrasto = (cancelado: boolean) => {
    if (!arrasto.current.ativo) return;
    const deltaY = arrasto.current.dy;
    const velocidade = velocidadeDoArrasto(deltaY, Date.now() - arrasto.current.t0);
    arrasto.current.ativo = false;
    setAArrastar(false);
    if (!cancelado && folhaDeveFechar(deltaY, velocidade)) {
      setDesloc(0);
      aoFechar.current();
      return;
    }
    setDesloc(0);
  };

  if (!montada || typeof document === 'undefined') return null;

  const gesto = {
    onTouchStart: comecarArrasto,
    onTouchMove: moverArrasto,
    onTouchEnd: () => acabarArrasto(false),
    onTouchCancel: () => acabarArrasto(true),
  };

  return createPortal(
    <div
      className={`folha-fundo fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center bg-black/45 sm:backdrop-blur-[2px] sm:p-6 ${aSair ? 'folha-fundo-sai pointer-events-none' : ''}`}
      inert={aSair || undefined}
      onMouseDown={(e) => { if (!aSair && e.target === e.currentTarget) onFechar(); }}
    >
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        tabIndex={-1}
        onAnimationEnd={(e) => {
          if (aSair && e.target === e.currentTarget) { setMontada(false); setASair(false); }
        }}
        style={{
          transform: desloc ? `translateY(${desloc}px)` : undefined,
          transition: aArrastar ? 'none' : desloc === 0 ? 'transform 200ms var(--ease-sheet)' : undefined,
        }}
        className={`${aSair ? 'folha-sai' : 'folha-entra'} w-full ${largura === 'larga' ? 'sm:max-w-3xl' : 'sm:max-w-lg'} max-h-[92dvh] sm:max-h-[88dvh] flex flex-col bg-[#FFFFFF] rounded-t-[20px] sm:rounded-[16px] border border-[#E6E6E3] shadow-2xl outline-none overflow-hidden`}
      >
        <div className="sm:hidden flex justify-center pt-2 touch-none" aria-hidden="true" {...gesto}>
          <span className="block w-10 h-1 rounded-full bg-[#D9D9D6]" />
        </div>
        <header className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-1 sm:pt-3 pb-2 border-b border-[#E6E6E3] touch-none" {...gesto}>
          <div className="min-w-0 flex-1">
            {cabecalho || <h2 className="text-[18px] font-bold text-[#111111] leading-tight">{titulo}</h2>}
          </div>
          <button
            type="button"
            onClick={onFechar}
            aria-label={t('Fechar')}
            className="-mr-2 w-11 h-11 rounded-full flex items-center justify-center text-[#5C5C5C] hover:text-[#111111] hover:bg-[#F4F4F2] cursor-pointer"
          >
            <X className="w-5 h-5 stroke-[2]" />
          </button>
        </header>
        <div
          ref={corpo}
          className={`flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 ${rodape ? 'pb-4' : 'pb-[max(1rem,env(safe-area-inset-bottom))]'}`}
        >
          {children}
        </div>
        {rodape && (
          <footer className="px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[#E6E6E3] bg-[#FFFFFF]">{rodape}</footer>
        )}
      </div>
    </div>,
    document.body,
  );
};
