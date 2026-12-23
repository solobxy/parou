import React from 'react';

/** O traço do símbolo da PAROU (o mesmo do logótipo) */
const P = 'M34 80V25H56L66 35V57H57';

/** A moeda dos pontos: o símbolo da PAROU cunhado, com rebordo. Desenhada (sem imagens), igual em todos os temas. */
export const Moeda: React.FC<{ tamanho?: number; className?: string }> = ({ tamanho = 24, className = '' }) => (
  <svg width={tamanho} height={tamanho} viewBox="0 0 100 100" aria-hidden="true" className={`shrink-0 ${className}`}>
    <circle cx="50" cy="50" r="50" fill="#C9430A" />
    <circle cx="50" cy="48" r="48" fill="#FF6B1A" />
    <circle cx="50" cy="48" r="38.500" fill="none" stroke="#FFB07A" strokeWidth="3" />
    {tamanho >= 40 && <circle cx="50" cy="48" r="43.500" fill="none" stroke="#C9430A" strokeWidth="2.500" strokeDasharray="2.500 4.330" />}
    <g transform="translate(50 48) scale(.66) translate(-49 -52.500)">
      <path d={P} fill="none" stroke="#111111" strokeWidth="11" />
      <circle cx="49" cy="57" r="7" fill="#FFFFFF" />
    </g>
  </svg>
);

const MOEDA_SVG = `<svg width="26" height="26" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#C9430A"/><circle cx="50" cy="48" r="48" fill="#FF6B1A"/><circle cx="50" cy="48" r="38" fill="none" stroke="#FFB07A" stroke-width="4"/><g transform="translate(50 48) scale(.66) translate(-49 -52.500)"><path d="${P}" fill="none" stroke="#111111" stroke-width="12"/><circle cx="49" cy="57" r="7" fill="#FFFFFF"/></g></svg>`;

export const semMovimento = (): boolean => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/**
 * As moedas saltam de um sítio e voam em arco até outro (o contador de pontos). Só mexe em transform e opacity, por isso é o
 * telemóvel que trata delas sem prender a app. Devolve quando chega a primeira, para o número subir nessa altura.
 */
export function voarMoedas(de: HTMLElement | null, para: HTMLElement | null, quantas: number): Promise<void> {
  if (!de || !para || semMovimento() || typeof de.animate !== 'function') return Promise.resolve();
  const a = de.getBoundingClientRect(), b = para.getBoundingClientRect();
  const x0 = a.left + a.width / 2 - 13, y0 = a.top + a.height / 2 - 13, x1 = b.left + b.width / 2 - 13, y1 = b.top + b.height / 2 - 13;
  const camada = document.createElement('div');
  camada.setAttribute('aria-hidden', 'true');
  camada.style.cssText = 'position:fixed;inset:0;z-index:90;pointer-events:none;overflow:hidden';
  document.body.appendChild(camada);
  const n = Math.max(1, Math.min(12, quantas));
  const voos: Promise<unknown>[] = [];
  let primeira: Promise<unknown> = Promise.resolve();
  for (let i = 0; i < n; i++) {
    const m = document.createElement('div');
    m.innerHTML = MOEDA_SVG;
    m.style.cssText = 'position:absolute;left:0;top:0;width:26px;height:26px;will-change:transform,opacity;opacity:0';
    camada.appendChild(m);
    const ang = (i / n) * Math.PI * 2 - Math.PI / 2, r = n === 1 ? 34 : 58 + (i % 3) * 16;
    const ex = x0 + Math.cos(ang) * r, ey = y0 + Math.sin(ang) * r * 0.8;
    const an = m.animate([
      { transform: `translate(${x0}px,${y0}px) scale(.4)`, opacity: 0, easing: 'cubic-bezier(.16,1,.3,1)' },
      { transform: `translate(${ex}px,${ey}px) scale(1.150) rotate(${i % 2 ? 90 : -90}deg)`, opacity: 1, offset: 0.36, easing: 'cubic-bezier(.6,0,.8,.4)' },
      { transform: `translate(${x1}px,${y1}px) scale(.55) rotate(0deg)`, opacity: 1, offset: 0.97 },
      { transform: `translate(${x1}px,${y1}px) scale(.3)`, opacity: 0 },
    ], { duration: 820, delay: i * 45, fill: 'both' });
    const fim = an.finished.catch(() => {});
    if (i === 0) primeira = fim;
    voos.push(fim);
  }
  void Promise.all(voos).then(() => camada.remove());
  // se o separador ficar escondido a meio, as animações param: a camada nunca fica esquecida nem o número por subir
  setTimeout(() => camada.remove(), 4000);
  return Promise.race([primeira, new Promise((ok) => setTimeout(ok, 1200))]).then(() => {});
}
