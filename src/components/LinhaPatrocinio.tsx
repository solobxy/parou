// Uma linha no fim das partidas da paragem aberta: «Patrocinado», nome, uma frase, chevron e um X.
// Só aparece com um patrocinador ativo dentro do raio (ver utils/patrocinio.ts e data/patrocinios.ts).
// Sem animação. O logótipo é do próprio site; se faltar ou falhar, fica um ícone.
import React, { useEffect, useState } from 'react';
import { ChevronRight, Store, X } from 'lucide-react';
import { t } from '../i18n';
import { PATROCINIOS } from '../data/patrocinios';
import { marcarEvento } from '../services/momentoDeValor';
import {
  CHAVE_MEMORIA, CHAVE_SESSAO, NOME_MAX, SUBLINHA_MAX,
  escolherPatrocinio, cortarTexto, dentroDoRaio, lerMemoriaPatrocinio, logoLocal,
  memoriaAposDispensa, memoriaAposImpressao, patrocinadorOculto, silencioAtivo,
  type MemoriaPatrocinio,
} from '../utils/patrocinio';
import type { Patrocinador } from '../data/patrocinios';

const SEL_CONVITE = '[data-teste="convite-instalar"], [data-teste="convite-avisos-linha"]';

/** A impressão já contada nesta abertura do painel (sobrevive ao efeito a correr duas vezes). */
let emCurso: { paragemId: string; p: Patrocinador } | null = null;

function conviteNoEcra(): boolean {
  try { return document.querySelector(SEL_CONVITE) !== null; } catch { return false; }
}

function useConviteNoEcra(): boolean {
  const [visivel, setVisivel] = useState(() => typeof document !== 'undefined' && conviteNoEcra());
  useEffect(() => {
    const atualizar = () => {
      const agora = conviteNoEcra();
      setVisivel((v) => (v === agora ? v : agora));
    };
    atualizar();
    const raiz = document.querySelector('.app-raiz') || document.body;
    const obs = new MutationObserver(atualizar);
    obs.observe(raiz, { childList: true });
    return () => obs.disconnect();
  }, []);
  return visivel;
}

function lerMemoria(agora: number): MemoriaPatrocinio {
  try { return lerMemoriaPatrocinio(localStorage.getItem(CHAVE_MEMORIA), agora); }
  catch { return lerMemoriaPatrocinio(null, agora); }
}
function gravarMemoria(m: MemoriaPatrocinio) {
  try { localStorage.setItem(CHAVE_MEMORIA, JSON.stringify(m)); } catch { /* aparelho sem armazenamento */ }
}
function sessaoVista(): boolean {
  try { return sessionStorage.getItem(CHAVE_SESSAO) === '1'; } catch { return false; }
}
function marcarSessao() {
  try { sessionStorage.setItem(CHAVE_SESSAO, '1'); } catch { /* vale só até fechar, se der */ }
}

/** Totais do dia no servidor (só id e tipo) e o evento que o painel já usa. Sem IP e sem identificador. */
function contar(id: string, tipo: 'impressao' | 'clique' | 'dispensa') {
  marcarEvento('patrocinio', `${tipo}:${id}`);
  try {
    if ((navigator as Navigator & { webdriver?: boolean }).webdriver) return;
    void fetch('/api/estatisticas/patrocinio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, tipo }),
      credentials: 'same-origin',
      keepalive: true,
    });
  } catch { /* sem rede: a linha não depende disto */ }
}

export const LinhaPatrocinio: React.FC<{
  lat: number;
  lon: number;
  paragemId: string;
  /** false em greve, a bordo, a planear, noutra hora, a carregar ou com o percurso aberto */
  permitido: boolean;
}> = ({ lat, lon, paragemId, permitido }) => {
  const convite = useConviteNoEcra();
  const [atual, setAtual] = useState<Patrocinador | null>(null);
  const [logoFalhou, setLogoFalhou] = useState(false);

  useEffect(() => { setLogoFalhou(false); }, [atual?.id]);

  useEffect(() => {
    if (!permitido || convite || conviteNoEcra()) {
      setAtual(null);
      return;
    }
    const agora = Date.now();
    const mem = lerMemoria(agora);
    if (emCurso && emCurso.paragemId === paragemId) {
      const p = emCurso.p;
      const ainda = dentroDoRaio(p, lat, lon) && !patrocinadorOculto(mem, p.id, agora) && !silencioAtivo(mem, agora);
      setAtual(ainda ? p : null);
      return;
    }
    if (sessaoVista()) {
      setAtual(null);
      return;
    }
    const p = escolherPatrocinio({ lista: PATROCINIOS, lat, lon, memoria: mem, vistoNestaSessao: false, agora });
    if (!p) { setAtual(null); return; }
    emCurso = { paragemId, p };
    marcarSessao();
    gravarMemoria(memoriaAposImpressao(mem, agora));
    contar(p.id, 'impressao');
    setAtual(p);
  }, [permitido, convite, lat, lon, paragemId]);

  if (!atual) return null;
  const nome = cortarTexto(atual.name, NOME_MAX);
  const sub = cortarTexto(atual.subline, SUBLINHA_MAX);
  const logo = logoFalhou ? null : logoLocal(atual.logo);

  const ocultar = () => {
    const agora = Date.now();
    gravarMemoria(memoriaAposDispensa(lerMemoria(agora), atual.id, agora));
    contar(atual.id, 'dispensa');
    if (emCurso?.p.id === atual.id) emCurso = null;
    setAtual(null);
  };

  return (
    <div className="relative flex items-center gap-0.5 bg-[#FFFFFF]" data-teste="patrocinio">
      <a
        href={atual.url}
        target="_blank"
        rel="noopener noreferrer sponsored"
        onClick={() => contar(atual.id, 'clique')}
        data-teste="patrocinio-liga"
        className="min-w-0 flex-1 py-2.5 flex items-center justify-between gap-2 rounded-[8px] active:bg-[#F4F4F2]"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-7 rounded-[4px] bg-[#F4F4F2] flex items-center justify-center shrink-0 overflow-hidden" aria-hidden="true">
            {logo
              ? <img src={logo} alt="" className="w-full h-full object-contain" onError={() => setLogoFalhou(true)} />
              : <Store className="w-4 h-4 text-[#6B6B6B] stroke-[2]" />}
          </span>
          <span className="min-w-0">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6B6B6B] leading-none">{t('Patrocinado')}</span>
            <span className="block text-[15px] font-medium text-[#111111] truncate mt-0.5">{nome}</span>
            {sub && <span className="block text-xs text-[#6B6B6B] truncate">{sub}</span>}
          </span>
        </span>
        <ChevronRight className="w-4 h-4 text-[#6B6B6B] stroke-[2] shrink-0" aria-hidden="true" />
      </a>
      <button
        type="button"
        onClick={ocultar}
        aria-label={t('Ocultar patrocínio')}
        data-teste="patrocinio-fechar"
        className="shrink-0 w-10 h-10 rounded-full text-[#6B6B6B] flex items-center justify-center cursor-pointer active:bg-[#F4F4F2]"
      >
        <X className="w-4 h-4 stroke-[2]" aria-hidden="true" />
      </button>
    </div>
  );
};
