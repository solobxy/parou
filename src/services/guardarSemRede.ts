// Para usar sem rede: com rede, de vez em quando, a app pede as próximas partidas das paragens favoritas (até 40 de cada).
// O service worker (public/sw-offline.js) guarda estas respostas; sem rede, a paragem mostra as partidas que ainda
// faltam, contadas a partir da hora do horário. Corre só com a app à vista, com o telemóvel parado e sem poupança de dados.

import { getFavoriteStopIds } from './pertoApi';

const CHAVE = 'parou_guardado_sem_rede';
const CADA_MS = 3 * 3600_000; // no máximo de 3 em 3 horas
const MAX_PARAGENS = 8;
const PARTIDAS = 40;

/** Quais paragens guardar agora (vazio = ainda não é altura). Pura, para os testes. */
export function paragensAGuardar(favoritas: string[], ultimaVez: number, agora: number, poupancaDados: boolean): string[] {
  if (poupancaDados) return [];
  if (ultimaVez && agora - ultimaVez < CADA_MS && agora >= ultimaVez) return [];
  return favoritas.filter(Boolean).slice(0, MAX_PARAGENS);
}

export function urlPartidasGuardar(stopId: string): string {
  return `/api/stops/${encodeURIComponent(stopId)}/departures?n=${PARTIDAS}`;
}

let aCorrer = false;

async function guardarAgora(): Promise<void> {
  if (aCorrer || typeof navigator === 'undefined' || navigator.onLine === false) return;
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
  if (document.visibilityState !== 'visible') return;
  let ultima = 0;
  try { ultima = Number(localStorage.getItem(CHAVE) || 0) || 0; } catch {}
  const poupanca = Boolean((navigator as any).connection?.saveData);
  const ids = paragensAGuardar(Array.from(getFavoriteStopIds()), ultima, Date.now(), poupanca);
  if (ids.length === 0) return;
  aCorrer = true;
  try {
    let algum = false;
    // uma de cada vez, para não competir com o que a pessoa está a ver
    for (const id of ids) {
      if (document.visibilityState !== 'visible') break;
      try {
        const r = await fetch(urlPartidasGuardar(id), { signal: AbortSignal.timeout(15000) });
        if (r.ok) { await r.arrayBuffer(); algum = true; }
      } catch {}
    }
    if (algum) { try { localStorage.setItem(CHAVE, String(Date.now())); } catch {} }
  } finally {
    aCorrer = false;
  }
}

let iniciado = false;
/** Arranca 20 s depois de a app abrir (nunca no arranque) e volta a tentar quando a pessoa regressa à app. */
export function iniciarGuardarSemRede(): void {
  if (iniciado || typeof window === 'undefined') return;
  iniciado = true;
  const correr = () => {
    const ric = (window as any).requestIdleCallback as ((f: () => void, o?: { timeout: number }) => void) | undefined;
    if (ric) ric(() => { guardarAgora(); }, { timeout: 5000 });
    else guardarAgora();
  };
  setTimeout(correr, 20_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') setTimeout(correr, 20_000);
  });
  window.addEventListener('online', () => setTimeout(correr, 5_000));
}
