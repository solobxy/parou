import React, { useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { BotaoFechar } from './BotaoFechar';
import { idioma, t } from '../i18n';
import { SUPPORT_URL } from '../config/ligacoes';
import { haJanelasAbertas } from '../utils/janelas';
import { Folha } from './Folha';
import { depoisDePedir, DIAS_DE_USO, devePedir, guardarEstado, hojeLisboa, juntarDia, juntarDiasAntigos, lerEstado } from '../utils/pedidoAvaliacao';
import { contarAvaliacao, origemDaVisita } from '../services/estatisticas';

/** A pessoa já teve tempo de ver o que queria … */
const ESPERA_ABERTA_MS = 25_000;
/** … e está parada (sem tocar nem deslizar) */
const ESPERA_PARADA_MS = 4_000;

const NOMES = ['', 'Muito má', 'Má', 'Razoável', 'Boa', 'Muito boa'];

const Estrelas: React.FC<{ valor: number; onEscolher: (n: number) => void; tamanho: string }> = ({ valor, onEscolher, tamanho }) => (
  <div className="flex items-center" role="group" aria-label={t('De 1 a 5 estrelas')}>
    {[1, 2, 3, 4, 5].map((n) => (
      <button
        key={n}
        type="button"
        onClick={() => onEscolher(n)}
        aria-label={t('{n} de 5 estrelas: {nome}', { n, nome: t(NOMES[n]) })}
        aria-pressed={valor === n}
        data-teste={`estrela-${n}`}
        className={`${tamanho} flex items-center justify-center cursor-pointer active:scale-90 transition-transform`}
      >
        <Star className={`w-7 h-7 stroke-[1.75] ${n <= valor ? 'fill-[#FF6B1A] text-[#C2410C]' : 'text-[#5C5C5C]'}`} aria-hidden="true" />
      </button>
    ))}
  </div>
);

function enviar(estrelas: number, texto: string): Promise<boolean> {
  return fetch('/api/avaliacao', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', keepalive: true,
    body: JSON.stringify({ estrelas, texto, lingua: idioma, origem: origemDaVisita() }),
  }).then((r) => r.ok).catch(() => false);
}

/**
 * Pede uma avaliação a quem já usou a PAROU em 3 dias diferentes (regras em utils/pedidoAvaliacao.ts). Aparece um cartão
 * pequeno em baixo, só depois de a pessoa ver o que queria e estar parada, e nunca por cima de outra janela. As estrelas
 * guardam-se logo ao primeiro toque; escrever é opcional. O convite para apoiar só aparece no fim, a quem deu 4 ou 5.
 */
export const CartaoAvaliacao: React.FC<{ pausado: boolean }> = ({ pausado }) => {
  const [fase, setFase] = useState<'nada' | 'cartao' | 'texto' | 'fim'>('nada');
  const [estrelas, setEstrelas] = useState(0);
  const [texto, setTexto] = useState('');
  const [aEnviar, setAEnviar] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const pausadoRef = useRef(pausado);
  pausadoRef.current = pausado;

  useEffect(() => {
    const hoje = hojeLisboa();
    const e = juntarDia(lerEstado(), hoje);
    guardarEstado(e);
    let pronto = devePedir(e, hoje);
    // Nem com os dias do servidor daria (fechou duas vezes, ou respondeu há pouco): não se pergunta nada
    if (!pronto && !devePedir({ ...e, dias: Array(DIAS_DE_USO).fill(hoje) }, hoje)) return;
    const inicio = Date.now();
    let perguntou = pronto;
    let toque = Date.now();
    const mexeu = () => { toque = Date.now(); };
    const eventos = ['pointerdown', 'keydown', 'touchmove', 'wheel'] as const;
    eventos.forEach((x) => window.addEventListener(x, mexeu, { passive: true, capture: true }));
    const parar = () => { clearInterval(id); eventos.forEach((x) => window.removeEventListener(x, mexeu, { capture: true } as EventListenerOptions)); };
    const id = setInterval(() => {
      const agora = Date.now();
      if (document.hidden || agora - inicio < ESPERA_ABERTA_MS || agora - toque < ESPERA_PARADA_MS) return;
      if (!perguntou) {
        if (!navigator.onLine) return;
        perguntou = true;
        fetch('/api/avaliacao/dias', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
          if (!j) return;
          const n = juntarDiasAntigos(lerEstado(), j.dias);
          guardarEstado(n);
          pronto = devePedir(n, hoje);
          if (!pronto) parar();
        }).catch(() => undefined);
        return;
      }
      if (!pronto) return;
      if (pausadoRef.current || !navigator.onLine || haJanelasAbertas() || document.documentElement.hasAttribute('data-folha-aberta') || document.querySelector('[role="dialog"]')) return;
      // Só quando há horários à vista: perguntar «está a ajudar-te?» num ecrã com erro ou a carregar não faz sentido
      if (!document.querySelector('.d6-partida, .d6-cartao-linha')) return;
      parar();
      contarAvaliacao('pedido_visto');
      setFase('cartao');
    }, 1000);
    return parar;
  }, []);

  const boa = estrelas >= 4;
  const pedeApoio = boa && Boolean(SUPPORT_URL) && origemDaVisita() !== 'android';
  useEffect(() => { if (fase === 'fim' && pedeApoio) contarAvaliacao('apoio_visto_avaliacao'); }, [fase, pedeApoio]);

  if (fase === 'nada') return null;

  const fechar = () => {
    if (fase === 'cartao') { guardarEstado(depoisDePedir(lerEstado(), hojeLisboa(), false)); contarAvaliacao('pedido_fechado'); }
    setFase('nada');
  };
  const escolher = (n: number) => {
    setEstrelas(n);
    if (fase === 'cartao') guardarEstado(depoisDePedir(lerEstado(), hojeLisboa(), true));
    setFase('texto');
    void enviar(n, '');
  };
  const mandarTexto = async () => {
    setAEnviar(true);
    setFalhou(false);
    const ok = await enviar(estrelas, texto);
    setAEnviar(false);
    if (ok) setFase('fim'); else setFalhou(true);
  };

  if (fase === 'cartao') {
    return (
      <div
        className="fixed left-3 right-3 z-[45] mx-auto max-w-[420px] bottom-[calc(76px+env(safe-area-inset-bottom))] lg:left-auto lg:right-6 lg:bottom-6 rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] shadow-[0_8px_28px_rgba(17,17,17,0.18)] pl-4 pr-1.5 pt-1.5 pb-2"
        role="region"
        aria-label={t('Avaliar a PAROU')}
        data-teste="cartao-avaliacao"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[15px] font-semibold text-[#111111] leading-snug min-w-0">{t('A PAROU está a ajudar-te?')}</p>
          <BotaoFechar onClick={fechar} teste="avaliacao-fechar" />
        </div>
        <div className="-ml-2"><Estrelas valor={0} onEscolher={escolher} tamanho="w-12 h-12" /></div>
      </div>
    );
  }

  return (
    <Folha
      aberta
      titulo={fase === 'fim' ? t('Obrigado!') : t('A tua opinião')}
      onFechar={() => setFase('nada')}
      rodape={fase === 'texto' ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setFase('fim')} className="h-12 px-4 text-[15px] font-semibold text-[#111111] cursor-pointer" data-teste="avaliacao-sem-texto">{t('Não, obrigado')}</button>
          <button type="button" onClick={mandarTexto} disabled={aEnviar || !texto.trim()} data-teste="avaliacao-enviar" className="flex-1 h-12 rounded-full bg-[#FF6B1A] text-[#111111] text-[15px] font-bold cursor-pointer disabled:opacity-50">{aEnviar ? t('A enviar…') : t('Enviar')}</button>
        </div>
      ) : undefined}
    >
      {fase === 'texto' ? (
        <div className="space-y-3" data-teste="avaliacao-texto">
          <div className="-ml-2 flex items-center flex-wrap gap-x-2">
            <Estrelas valor={estrelas} onEscolher={escolher} tamanho="w-11 h-11" />
            <span className="text-[14px] font-semibold text-[#5C5C5C]">{t(NOMES[estrelas])}</span>
          </div>
          <label className="block">
            <span className="block text-[15px] font-semibold text-[#111111]">{boa ? t('O que falta ou o que mudavas?') : t('O que correu mal?')} <span className="font-normal text-[#5C5C5C]">{t('(opcional)')}</span></span>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value.slice(0, 800))}
              rows={4}
              data-teste="avaliacao-caixa"
              placeholder={t('Ex.: a linha que usas, um ecrã confuso, algo que gostavas de ter')}
              className="mt-1.5 w-full rounded-[12px] border border-[#D5D5D0] bg-[#FFFFFF] px-3 py-2.5 text-[16px] leading-snug text-[#111111] placeholder-[#5C5C5C] resize-none"
            />
          </label>
          <p className="text-[13px] text-[#5C5C5C]">{t('É anónimo e só o autor da PAROU lê. Não escrevas dados pessoais.')}</p>
          {falhou && <p role="alert" className="text-[14px] font-semibold text-[#B42318]">{t('Não deu para enviar. Tenta outra vez.')}</p>}
        </div>
      ) : (
        <div className="space-y-4 pb-2" data-teste="avaliacao-fim">
          <p className="text-[15px] leading-relaxed text-[#111111]">{t('A tua opinião ajuda a decidir o que se melhora a seguir.')}</p>
          {pedeApoio && (
            <div className="space-y-2.5">
              <p className="text-[15px] leading-relaxed text-[#111111]">{t('A PAROU é feita por uma pessoa, sem anúncios. Se quiseres, podes ajudar a pagar os servidores.')}</p>
              <a href={SUPPORT_URL} target="_blank" rel="noopener" onClick={() => contarAvaliacao('apoio_toque_avaliacao')} data-teste="avaliacao-apoiar" className="h-12 px-5 rounded-full border border-[#111111] text-[#111111] text-[15px] font-bold inline-flex items-center">{t('☕ Apoiar a Parou')}</a>
            </div>
          )}
          <button type="button" onClick={() => setFase('nada')} className="w-full h-12 rounded-full bg-[#111111] text-[#FFFFFF] text-[15px] font-bold cursor-pointer" data-teste="avaliacao-concluir">{t('Fechar')}</button>
        </div>
      )}
    </Folha>
  );
};

export default CartaoAvaliacao;
