import { useEffect, useState } from 'react';

const CONSULTA = '(min-width: 1024px)';

/** Computador (a partir de 1024 px, o «lg» do Tailwind): o telemóvel e o tablet ao alto usam ecrãs inteiros */
export function useEcraLargo(): boolean {
  const [largo, setLargo] = useState(() => {
    try { return window.matchMedia(CONSULTA).matches; } catch { return false; }
  });
  useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia(CONSULTA); } catch { return; }
    const f = () => setLargo(mq.matches);
    f();
    mq.addEventListener?.('change', f);
    return () => mq.removeEventListener?.('change', f);
  }, []);
  return largo;
}
