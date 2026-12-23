// Que janelas de festa já apareceram neste aparelho (a véspera e o dia de Natal contam em separado)
const CHAVE = 'parou_festas_vistas';
const vistas = (): string[] => {
  try { const l = JSON.parse(localStorage.getItem(CHAVE) || '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch { return []; }
};
export const festaJaVista = (vista: string): boolean => vistas().includes(vista);
export function marcarFestaVista(vista: string): void {
  try { localStorage.setItem(CHAVE, JSON.stringify([...vistas().filter((x) => x !== vista), vista].slice(-20))); } catch { /* sem espaço: volta a aparecer */ }
}
