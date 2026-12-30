import { useEffect, useRef, type RefObject } from 'react';
import { velocidadeDoArrasto } from './folhaGesto';

/** Quanto do painel fica à vista com o mapa grande: a pega e «Transportes perto» (o painel sobe 16 px por cima do mapa) */
export const PAINEL_A_VISTA = 32;
export const ALTURA_MAPA_MAIOR = `calc(100% - ${PAINEL_A_VISTA}px)`;

/** Um puxão claro muda o mapa: mais de 60 px, ou mais de 18 px depressa */
export function puxaoMuda(deslocamento: number, velocidadePxPorMs: number): boolean {
  return deslocamento > 60 || (deslocamento > 18 && velocidadePxPorMs > 0.4);
}

/** O dedo está a puxar o painel, a deslizar a lista ou a passar para o lado? null enquanto não se percebe. */
export function queGesto(dx: number, dy: number, maior: boolean, listaNoTopo: boolean): 'painel' | 'outro' | null {
  if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return null;
  if (Math.abs(dx) > Math.abs(dy)) return 'outro';
  if (maior) return dy < 0 ? 'painel' : 'outro';
  return dy > 0 && listaNoTopo ? 'painel' : 'outro';
}

/**
 * Telemóvel: puxar o painel «Transportes perto» para baixo mostra o mapa em grande, e para cima volta à lista (pedido no Reddit,
 * 29/12/2026). O mapa segue o dedo; ao largar decide-se pela distância e pela velocidade.
 */
export function useMapaMaior(painel: RefObject<HTMLElement | null>, mapa: RefObject<HTMLElement | null>, ativo: boolean, maior: boolean, mudar: (v: boolean) => void) {
  const estado = useRef({ maior, mudar });
  estado.current = { maior, mudar };
  useEffect(() => {
    const el = painel.current;
    if (!ativo || !el) return;
    let g: { x: number; y: number; t: number; alturaMapa: number; total: number; topo: boolean; tipo: 'painel' | 'outro' | null } | null = null;
    const noTopo = (alvo: EventTarget | null): boolean => {
      for (let n = alvo as HTMLElement | null; n && n !== el; n = n.parentElement) {
        if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n.scrollTop <= 0;
      }
      return true;
    };
    const comecar = (e: TouchEvent) => {
      const m = mapa.current;
      if (e.touches.length !== 1 || !m || !m.parentElement) { g = null; return; }
      const p = e.touches[0];
      g = { x: p.clientX, y: p.clientY, t: performance.now(), alturaMapa: m.offsetHeight, total: m.parentElement.clientHeight, topo: noTopo(e.target), tipo: null };
    };
    const mexer = (e: TouchEvent) => {
      const m = mapa.current;
      if (!g || !m || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
      if (!g.tipo) g.tipo = queGesto(dx, dy, estado.current.maior, g.topo);
      if (g.tipo !== 'painel') return;
      if (e.cancelable) e.preventDefault();
      const h = Math.max(96, Math.min(g.total - PAINEL_A_VISTA, g.alturaMapa + dy));
      m.style.transition = 'none';
      m.style.minHeight = '0';
      m.style.maxHeight = 'none';
      m.style.height = `${Math.round(h)}px`;
    };
    const largar = (e: TouchEvent) => {
      const m = mapa.current, a = g;
      g = null;
      if (!a || a.tipo !== 'painel' || !m) return;
      const era = estado.current.maior;
      const dy = (e.changedTouches[0]?.clientY ?? a.y) - a.y;
      const d = era ? -dy : dy;
      const muda = e.type !== 'touchcancel' && puxaoMuda(d, velocidadeDoArrasto(d, performance.now() - a.t));
      const fica = muda ? !era : era;
      // a altura volta às mãos do React já com a animação ligada
      void m.offsetHeight;
      m.style.transition = '';
      m.style.height = fica ? ALTURA_MAPA_MAIOR : '';
      m.style.minHeight = fica ? '0' : '';
      m.style.maxHeight = fica ? 'none' : '';
      if (muda) estado.current.mudar(!era);
    };
    el.addEventListener('touchstart', comecar, { passive: true });
    el.addEventListener('touchmove', mexer, { passive: false });
    el.addEventListener('touchend', largar);
    el.addEventListener('touchcancel', largar);
    return () => {
      el.removeEventListener('touchstart', comecar);
      el.removeEventListener('touchmove', mexer);
      el.removeEventListener('touchend', largar);
      el.removeEventListener('touchcancel', largar);
    };
  }, [ativo, painel, mapa]);
}
