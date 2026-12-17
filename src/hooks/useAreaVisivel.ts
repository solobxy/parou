import { useEffect, useState } from 'react';

function lerVisual(): { top: number; h: number } | null {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  return vv ? { top: Math.round(vv.offsetTop), h: Math.round(vv.height) } : null;
}

/** A parte do ecrã que se vê (o teclado do telemóvel tapa o fundo): os ecrãs inteiros ajustam-se a ela */
export function useAreaVisivel() {
  const [v, setV] = useState(lerVisual);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const f = () => setV(lerVisual());
    f();
    vv.addEventListener('resize', f);
    vv.addEventListener('scroll', f);
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); };
  }, []);
  return v;
}
