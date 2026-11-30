import { useEffect, useState } from 'react';

/**
 * true quando a app está a mostrar o que ficou guardado no telemóvel: sem internet, ou o service worker
 * (public/sw-offline.js) respondeu com uma cópia porque a rede não respondeu a tempo.
 */
export function useSemRede(): boolean {
  const [semRede, setSemRede] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    const off = () => setSemRede(true);
    const on = () => setSemRede(false);
    const msg = (e: MessageEvent) => {
      const d = e.data || {};
      if (d.tipo === 'parou-sem-rede') setSemRede(true);
      else if (d.tipo === 'parou-rede-ok' && navigator.onLine !== false) setSemRede(false);
    };
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    sw?.addEventListener('message', msg);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
      sw?.removeEventListener('message', msg);
    };
  }, []);
  return semRede;
}
