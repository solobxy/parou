import { useCallback, useEffect, useRef, useState } from 'react';
import { celebracaoDoDia, celebracoesDoAno, diaLisboa, type Celebracao } from '../utils/festas';
import { festaJaVista, marcarFestaVista } from '../utils/festasVistas';
import { haJanelasAbertas } from '../utils/janelas';

/** ?festa=natal (ou ano-novo, pascoa…) mostra a janela de uma festa em qualquer dia, só para a ver: não dá pontos a sério */
function festaDePrevia(): Celebracao | null {
  try {
    const q = new URLSearchParams(window.location.search).get('festa');
    if (!q) return null;
    const ano = Number(diaLisboa().slice(0, 4));
    return [...celebracoesDoAno(ano), ...celebracoesDoAno(ano + 1)].reverse().find((f) => f.vista.startsWith(q) || f.id.startsWith(q)) || null;
  } catch { return null; }
}
const automatico = (): boolean => { try { return navigator.webdriver === true; } catch { return false; } };

/**
 * A festa de hoje (Natal, Ano Novo…), pela data de Lisboa: liga-se e desliga-se sozinha, mesmo com a app aberta de um dia para o
 * outro. A janela abre uma vez, um pouco depois de a app aparecer e nunca por cima de outra janela; o ícone no topo volta a abri-la.
 */
export function useFesta(pausado: boolean) {
  const previa = useRef<Celebracao | null | undefined>(undefined);
  if (previa.current === undefined) previa.current = festaDePrevia();
  const demo = Boolean(previa.current);
  const [festa, setFesta] = useState<Celebracao | null>(() => previa.current || celebracaoDoDia(diaLisboa()));
  const [aberta, setAberta] = useState(false);
  /** Nesta sessão, a janela da festa ainda vai aparecer (ou apareceu): o ponto do dia não abre outra a seguir */
  const [ocupa] = useState(() => demo || Boolean(festa && !festaJaVista(festa.vista) && !automatico()));

  useEffect(() => {
    if (demo) return;
    const ver = () => { if (!document.hidden) setFesta((f) => { const n = celebracaoDoDia(diaLisboa()); return n?.vista === f?.vista ? f : n; }); };
    document.addEventListener('visibilitychange', ver);
    const id = setInterval(ver, 5 * 60_000);
    return () => { document.removeEventListener('visibilitychange', ver); clearInterval(id); };
  }, [demo]);

  useEffect(() => {
    if (!festa || pausado || (!demo && (automatico() || festaJaVista(festa.vista)))) return;
    const id = setInterval(() => {
      if (document.hidden || haJanelasAbertas() || document.querySelector('[role="dialog"]')) return;
      clearInterval(id);
      if (!demo) marcarFestaVista(festa.vista);
      setAberta(true);
    }, 1300);
    return () => clearInterval(id);
  }, [festa, pausado, demo]);

  const abrir = useCallback(() => setAberta(true), []);
  const fechar = useCallback(() => setAberta(false), []);
  return { festa, aberta, abrir, fechar, demo, ocupa };
}
