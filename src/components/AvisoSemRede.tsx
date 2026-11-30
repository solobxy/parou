import React from 'react';
import { t } from '../i18n';
import { WifiOff, Wifi } from 'lucide-react';
import { quandoGuardado, textoAviso, type EstadoRede } from '../utils/semRede';

/**
 * Aviso discreto quando a app está a usar o que ficou guardado no telemóvel:
 * - sem internet: «Sem rede · horários guardados de hoje, 14:05»;
 * - rede tão fraca que não responde: «Rede fraca · horários guardados de …» (o service worker avisa);
 * - quando a ligação volta, uma confirmação curta.
 * A data vem do service worker (public/sw-offline.js): a da cópia usada ou, sem rede, a dos últimos horários guardados.
 */
export const AvisoSemRede: React.FC = () => {
  const [estado, setEstado] = React.useState<EstadoRede>(() => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'sem-rede' : 'ok'));
  const [guardado, setGuardado] = React.useState<number | null>(null);

  React.useEffect(() => {
    let tempo: ReturnType<typeof setTimeout> | null = null;
    const sw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    const perguntar = () => {
      try { sw?.controller?.postMessage({ tipo: 'parou-quando-guardado' }); } catch {}
    };
    const voltou = () => {
      setEstado((antes) => {
        if (antes === 'ok' || antes === 'voltou') return antes;
        if (tempo) clearTimeout(tempo);
        tempo = setTimeout(() => setEstado((e) => (e === 'voltou' ? 'ok' : e)), 3000);
        return 'voltou';
      });
    };
    const off = () => { setEstado('sem-rede'); perguntar(); };
    const on = () => voltou();
    const mensagem = (e: MessageEvent) => {
      const d = e.data || {};
      if (d.tipo === 'parou-sem-rede' && typeof d.guardado === 'number') {
        setGuardado(d.guardado);
        setEstado(navigator.onLine === false ? 'sem-rede' : 'rede-fraca');
      } else if (d.tipo === 'parou-guardado-ultimo') {
        setGuardado((g) => g ?? (typeof d.guardado === 'number' ? d.guardado : null));
      } else if (d.tipo === 'parou-rede-ok' && navigator.onLine !== false) {
        voltou();
      }
    };
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    sw?.addEventListener('message', mensagem);
    if (navigator.onLine === false) perguntar();
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
      sw?.removeEventListener('message', mensagem);
      if (tempo) clearTimeout(tempo);
    };
  }, []);

  const quando = guardado ? quandoGuardado(guardado, Date.now(), t('hoje'), t('ontem')) : null;
  const txt = textoAviso(estado, quando);
  if (!txt) return null;
  const semLigacao = estado === 'sem-rede' || estado === 'rede-fraca';
  return (
    <div
      role="status"
      aria-live="polite"
      data-aviso-rede={estado}
      className="fixed left-1/2 -translate-x-1/2 z-[45] bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-5 w-max max-w-[calc(100%-32px)]"
    >
      <div className={`flex items-center gap-2 rounded-2xl px-4 py-2 min-h-10 text-[13px] leading-[1.3] font-semibold shadow-lg ${semLigacao ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#1F7A3A] text-[#FFFFFF]'}`}>
        {semLigacao ? <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" /> : <Wifi className="w-4 h-4 shrink-0" aria-hidden="true" />}
        <span>{t(txt.chave, txt.vars)}</span>
      </div>
    </div>
  );
};
