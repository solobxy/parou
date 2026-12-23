import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LOCALE, t, temTraducao } from '../i18n';
import { traduzirTexto } from '../utils/traduzirPost';
import { JanelaCentro } from './JanelaCentro';
import { ContadorPontos } from './PontoDiario';
import { Moeda, voarMoedas } from './Moeda';
import { resgatarPrendaDaFesta } from '../services/conta';
import { miolo, paletaDaCena, RECORTES } from '../utils/cenas/cenas';
import type { Celebracao as Festa } from '../utils/festas';
import type { UserProfile } from '../types';

// Janela dos dias de festa (Natal, Ano Novo, Páscoa, 25 de Abril, Santos Populares…). Aparece sozinha uma vez em cada dia com
// mensagem própria e desaparece quando a festa acaba: as datas estão em src/utils/festas.ts e valem para todos os anos.
// O motivo é o mesmo da publicação da Comunidade, desenhado linha a linha. Com conta, traz pontos de prenda.

const naLinguaDaApp = (x: string) => traduzirTexto(x, { t, tem: temTraducao, locale: LOCALE });

/** Ícone redondo da festa (no topo da app): o motivo em ponto pequeno */
export const IconeFesta: React.FC<{ festa: Festa; tamanho?: number }> = ({ festa, tamanho = 32 }) => {
  const html = useMemo(() => miolo({ cena: festa.cena, numero: festa.numero }), [festa.cena, festa.numero]);
  return <svg width={tamanho} height={tamanho} viewBox={RECORTES[festa.cena] || '380 460 640 640'} aria-hidden="true" className="rounded-full" dangerouslySetInnerHTML={{ __html: html }} />;
};

/** Botão no topo da app durante os dias de festa: abre a janela outra vez */
export const BotaoFesta: React.FC<{ festa: Festa; onAbrir?: () => void }> = ({ festa, onAbrir }) => (
  <button type="button" onClick={onAbrir} className="d6-icon-btn icone-festa cursor-pointer max-[349px]:hidden" title={naLinguaDaApp(festa.titulo)} aria-label={naLinguaDaApp(festa.titulo)} data-teste="icone-festa">
    <IconeFesta festa={festa} />
  </button>
);

export const Celebracao: React.FC<{ festa: Festa; aberta: boolean; user: UserProfile | null; onFechar: () => void; onCriarConta: () => void; demo?: boolean }> = ({ festa, aberta, user, onFechar, onCriarConta, demo }) => {
  const k = paletaDaCena(festa.cena);
  const html = useMemo(() => miolo({ cena: festa.cena, numero: festa.numero }), [festa.cena, festa.numero]);
  const [fase, setFase] = useState<'pronto' | 'a-receber' | 'feito'>('pronto');
  const [erro, setErro] = useState('');
  const [aVista, setAVista] = useState(user?.reputationPoints ?? 0);
  const [dados, setDados] = useState(0);
  const botao = useRef<HTMLButtonElement>(null);
  const contador = useRef<HTMLSpanElement>(null);
  const recebida = !demo && user?.festa?.id === festa.id && user.festa.recebida;

  useEffect(() => { if (fase === 'pronto') setAVista(user?.reputationPoints ?? 0); }, [user?.reputationPoints, fase]);
  useEffect(() => { if (aberta) { setErro(''); setFase('pronto'); setDados(0); } }, [aberta]);

  const receber = useCallback(async () => {
    if (fase !== 'pronto') return;
    setFase('a-receber');
    setErro('');
    try {
      const r = demo && user ? { dados: festa.pontos, utilizador: { reputationPoints: user.reputationPoints + festa.pontos } } : await resgatarPrendaDaFesta();
      if (r.dados > 0) await voarMoedas(botao.current, contador.current, r.dados);
      setAVista(r.utilizador.reputationPoints);
      setDados(r.dados);
      setFase('feito');
    } catch (err: any) {
      setFase('pronto');
      setErro(t(err?.message || 'Não foi possível resgatar agora. Tenta outra vez.'));
    }
  }, [fase, demo, user, festa.pontos]);

  const temPrenda = Boolean(user) && !recebida && fase !== 'feito';
  const botaoCls = 'w-full min-h-[52px] px-4 rounded-full text-[16px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-[.97] disabled:cursor-wait';
  const cores = { backgroundColor: k.texto, color: k.fundo };

  return (
    <JanelaCentro aberta={aberta} onFechar={onFechar} tituloId="festa-titulo" teste="celebracao" testeFechar="celebracao-fechar" className="overflow-hidden shadow-2xl" style={{ backgroundColor: k.fundo, color: k.texto }}>
      <div className="px-5 pt-4 pb-5">
        <div className="min-h-[44px] flex items-center pr-12">{user && <ContadorPontos ref={contador} user={user} pontos={aVista} claro />}</div>
        <h2 id="festa-titulo" className="mt-2 text-[clamp(34px,11vw,46px)] font-extrabold leading-[.98] tracking-[-0.045em] text-balance">{naLinguaDaApp(festa.titulo)}</h2>
        <p className="mt-2.5 text-[16px] font-semibold leading-snug text-pretty">{naLinguaDaApp(festa.mensagem)}</p>
      </div>
      {/* o motivo: as linhas desenham-se e as paragens aparecem a seguir */}
      <svg viewBox="0 470 1080 610" aria-hidden="true" className="motivo-desenha block w-full h-auto max-h-[38dvh]" preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: html }} />
      <div className="px-5 pt-4 pb-5" style={{ backgroundColor: k.fundo }}>
        {temPrenda ? (
          <button ref={botao} type="button" onClick={() => void receber()} disabled={fase === 'a-receber'} aria-busy={fase === 'a-receber'} data-teste="celebracao-receber" className={botaoCls} style={cores}>
            <Moeda tamanho={26} />{fase === 'a-receber' ? t('A resgatar…') : t('Receber +{n} pontos', { n: festa.pontos })}
          </button>
        ) : user ? (
          <button type="button" onClick={onFechar} className={botaoCls} style={cores}>
            {dados > 0 && <Moeda tamanho={26} />}{dados > 0 ? t('+{n} pontos. Boa viagem!', { n: dados }) : t('Boa viagem!')}
          </button>
        ) : (
          <>
            <button type="button" onClick={onFechar} className={botaoCls} style={cores}>{t('Boa viagem!')}</button>
            <button type="button" onClick={onCriarConta} data-teste="celebracao-conta" className="mt-1 w-full min-h-[44px] text-[14px] font-bold text-balance underline underline-offset-4 cursor-pointer" style={{ color: k.texto }}>
              {t('Entra na tua conta e recebe {n} pontos', { n: festa.pontos })}
            </button>
          </>
        )}
        <div role="alert">{erro && <p className="mt-2 text-center text-[14px] font-semibold">{erro}</p>}</div>
        <span role="status" aria-live="polite" className="sr-only">{dados > 0 ? t('+{n} pontos. Boa viagem!', { n: dados }) : ''}</span>
      </div>
    </JanelaCentro>
  );
};
