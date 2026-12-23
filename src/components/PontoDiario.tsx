import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Pencil } from 'lucide-react';
import { t, tn } from '../i18n';
import { Avatar } from './Avatar';
import { JanelaCentro } from './JanelaCentro';
import { Moeda, voarMoedas } from './Moeda';
import { atualizarSessao, resgatarPontoDiario, utilizadorAutenticado } from '../services/conta';
import { estadoDoPonto, formatarContagem, quandoFicaPronto, usePontoDiario } from '../hooks/usePontoDiario';
import { exclusivasDe, temTudoAberto } from '../utils/avatarCatalogo';
import type { UserProfile } from '../types';

// Ponto diário: uma janela pequena, a primeira a aparecer quando se abre a app com sessão iniciada e há um ponto por resgatar.
// Se a pessoa a fechar, não volta nesse dia (em 14 dias foi fechada 211 vezes e resgatado 125): o ponto continua à espera na
// conta, com a marca no avatar do topo. Depois de resgatar, só quando passarem 24 h. Nos dias de festa não aparece: a prenda da
// festa (Celebracao.tsx) dá também o ponto do dia, para não haver duas janelas seguidas.

const AvatarEditor = React.lazy(() => import('./AvatarEditor').then((m) => ({ default: m.AvatarEditor })));

/** Quanto tempo fora da app conta como "abrir a app outra vez" (no telemóvel a app fica em segundo plano em vez de fechar) */
const AUSENCIA_QUE_CONTA_MS = 5 * 60_000;

const CHAVE_FECHADO = 'parou_ponto_fechado';
const diaDeHoje = () => new Date().toLocaleDateString('en-CA');
const fechadoHoje = () => { try { return localStorage.getItem(CHAVE_FECHADO) === diaDeHoje(); } catch { return false; } };

type Fase = 'pronto' | 'a-resgatar' | 'feito';

/** Contador de pontos com o avatar: é para aqui que as moedas voam */
export const ContadorPontos = React.forwardRef<HTMLSpanElement, { user: UserProfile; pontos: number; claro?: boolean }>(({ user, pontos, claro }, ref) => (
  <span className={`inline-flex items-center gap-2 h-11 pl-1 pr-3.5 rounded-full ${claro ? 'bg-white/20' : 'bg-[var(--d6-page)] border border-[var(--d6-hairline-strong)]'}`}>
    <Avatar config={user.avatar} tamanho={36} />
    <span ref={ref} data-teste="contador-pontos" className="inline-flex items-center gap-1.5 text-[17px] font-extrabold tabular-nums leading-none">
      <Moeda tamanho={20} />
      <span key={pontos} className="ponto-mais inline-block">{pontos}</span>
    </span>
  </span>
));
ContadorPontos.displayName = 'ContadorPontos';

export const PontoDiario: React.FC<{ user: UserProfile | null; pausado?: boolean }> = ({ user, pausado = false }) => {
  const [aberto, setAberto] = useState(false);
  const [fase, setFase] = useState<Fase>('pronto');
  const [resgatadoAgora, setResgatadoAgora] = useState(false);
  const [erro, setErro] = useState('');
  const [editor, setEditor] = useState(false);
  const [antes, setAntes] = useState<{ nome: string; falta: number } | null>(null);
  const avaliadoPara = useRef<string | null>(null);
  const escondidoDesde = useRef<number | null>(null);
  const abertoRef = useRef(false);
  const pausadoRef = useRef(pausado);
  const moeda = useRef<HTMLSpanElement>(null);
  const contador = useRef<HTMLSpanElement>(null);
  /** Pontos à vista no contador: só sobem quando a moeda lá chega */
  const [aVista, setAVista] = useState(0);
  const ponto = usePontoDiario(user);
  abertoRef.current = aberto;
  pausadoRef.current = pausado;

  const abrir = useCallback((u: UserProfile) => {
    setFase('pronto');
    setResgatadoAgora(false);
    setErro('');
    setAntes(u.proximaPeca ?? null);
    setAVista(u.reputationPoints);
    setAberto(true);
  }, []);
  const fechar = useCallback(() => {
    try { localStorage.setItem(CHAVE_FECHADO, diaDeHoje()); } catch { /* sem espaço: volta a aparecer */ }
    setAberto(false);
  }, []);

  // 1) Ao abrir a app (ou entrar na conta): se há ponto por resgatar, aparece primeiro
  useEffect(() => {
    if (!user) {
      avaliadoPara.current = null;
      setAberto(false);
      setEditor(false);
      return;
    }
    if (avaliadoPara.current === user.userId || !user.resgate) return;
    avaliadoPara.current = user.userId;
    if (!pausadoRef.current && estadoDoPonto(user)?.disponivel && !fechadoHoje()) abrir(user);
  }, [user, abrir]);

  // 2) No telemóvel a app fica em segundo plano em vez de fechar: voltar a ela depois de uns minutos conta como abrir
  const idDoUtilizador = user?.userId;
  useEffect(() => {
    if (!idDoUtilizador) return;
    const aoMudar = () => {
      if (document.hidden) { escondidoDesde.current = Date.now(); return; }
      const desde = escondidoDesde.current;
      escondidoDesde.current = null;
      if (desde === null || Date.now() - desde < AUSENCIA_QUE_CONTA_MS) return;
      void atualizarSessao().then(() => {
        const u = utilizadorAutenticado();
        if (u && !pausadoRef.current && !abertoRef.current && estadoDoPonto(u)?.disponivel && !fechadoHoje()) abrir(u);
      });
    };
    document.addEventListener('visibilitychange', aoMudar);
    return () => document.removeEventListener('visibilitychange', aoMudar);
  }, [idDoUtilizador, abrir]);

  const resgatar = async () => {
    if (fase === 'a-resgatar') return;
    setFase('a-resgatar');
    setErro('');
    try {
      const r = await resgatarPontoDiario();
      if (r.resgatado) await voarMoedas(moeda.current, contador.current, 5);
      setAVista(r.utilizador.reputationPoints);
      setResgatadoAgora(r.resgatado);
      setFase('feito');
    } catch (err: any) {
      setFase('pronto');
      setErro(t(err?.message || 'Não foi possível resgatar agora. Tenta outra vez.'));
    }
  };

  if (!user || !ponto) return null;
  const editorAvatar = (
    <React.Suspense fallback={null}>
      <AvatarEditor
        aberta={editor}
        onFechar={() => setEditor(false)}
        avatar={user.avatar}
        pontos={user.reputationPoints}
        tudoAberto={temTudoAberto(user)}
        exclusivas={exclusivasDe(user)}
        onGuardado={() => setEditor(false)}
      />
    </React.Suspense>
  );

  const pronto = fase !== 'feito' && (fase === 'a-resgatar' || ponto.disponivel);
  const pontos = user.reputationPoints;
  const peca = user.proximaPeca;
  const pct = peca ? Math.max(4, Math.min(100, Math.round((pontos / (pontos + peca.falta)) * 100))) : 0;
  const abriuPeca = !pronto && resgatadoAgora && antes && antes.falta <= 1 ? antes : null;
  const titulo = pronto ? t('O teu ponto de hoje') : resgatadoAgora ? t('Ponto resgatado!') : t('Já resgataste o ponto de hoje');

  return (
    <>
      <JanelaCentro aberta={aberto} onFechar={fechar} tituloId="ponto-diario-titulo" teste="ponto-diario" testeFechar="ponto-diario-fechar" coberta={editor} className="d6-janela p-5 text-center">
        <div className="flex justify-start pr-12"><ContadorPontos ref={contador} user={user} pontos={aVista} /></div>

        <span ref={moeda} className={`mt-2 mx-auto flex w-[116px] h-[116px] items-center justify-center ${pronto ? 'moeda-chega' : 'moeda-roda'}`} key={pronto ? 'p' : 'f'}><Moeda tamanho={116} /></span>

        <h2 id="ponto-diario-titulo" className="mt-3 text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-[var(--d6-ink)]">{titulo}</h2>
        {pronto && <p className="mt-1 text-[15px] leading-snug text-[var(--d6-ink-soft)] text-balance">{t('Resgata 1 ponto para abrires peças novas no teu avatar.')}</p>}

        {(peca || abriuPeca) && (
          <div className="mt-4">
            {peca && (
              <div className="h-2.5 rounded-full bg-[var(--d6-hairline-strong)] overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('Progresso para a próxima peça')}>
                <div className="h-full w-full origin-left rounded-full bg-[#FF6B1A] transition-transform duration-700 ease-out" style={{ transform: `scaleX(${pct / 100})` }} />
              </div>
            )}
            <p className={`text-[13px] text-[var(--d6-ink-soft)] leading-snug ${peca ? 'mt-2' : ''}`}>
              {abriuPeca && <><strong className="text-[var(--d6-ink)]">{t('Desbloqueaste: {nome}!', { nome: t(abriuPeca.nome) })}</strong>{' '}</>}
              {peca && tn(peca.falta, 'Falta {n} pt para: {nome}', 'Faltam {n} pts para: {nome}', { nome: t(peca.nome) })}
            </p>
          </div>
        )}

        {pronto ? (
          <>
            <button
              type="button"
              onClick={() => void resgatar()}
              disabled={fase === 'a-resgatar'}
              aria-busy={fase === 'a-resgatar'}
              data-teste="ponto-diario-resgatar"
              className="d6-botao-ponto mt-4"
            >
              {fase === 'a-resgatar' ? t('A resgatar…') : t('Resgatar +1 ponto')}
            </button>
            <div role="alert" className="min-h-0">{erro && <p className="mt-2 text-[13px] text-[#B42318] leading-snug">{erro}</p>}</div>
            <p className="mt-2.5 text-[12px] text-[var(--d6-muted)] leading-snug">{t('Um ponto por dia: se faltares, não acumula.')}</p>
          </>
        ) : (
          <>
            <p className="mt-3 text-[14px] text-[var(--d6-ink-soft)] leading-snug">
              {t('Próximo ponto daqui a')}{' '}
              <span role="timer" aria-live="off" data-teste="ponto-diario-contagem" className="font-extrabold tabular-nums text-[var(--d6-ink)]">{formatarContagem(ponto.restanteMs)}</span>
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              <button type="button" onClick={() => setEditor(true)} data-teste="ponto-diario-personalizar" className="d6-botao-ponto flex-1">
                <Pencil className="w-4 h-4 stroke-[2.4]" aria-hidden="true" />{t('Personalizar avatar')}
              </button>
              <button type="button" onClick={fechar} className="d6-botao-fechar">{t('Fechar')}</button>
            </div>
          </>
        )}
        <span role="status" aria-live="polite" className="sr-only">{!pronto && resgatadoAgora ? t('Ponto resgatado!') : ''}</span>
      </JanelaCentro>
      {editorAvatar}
    </>
  );
};

/** Cartão do perfil: o botão para resgatar (se o aviso foi fechado sem querer) e a contagem até ao próximo ponto */
export const PontoDiarioCartao: React.FC<{ user: UserProfile }> = ({ user }) => {
  const ponto = usePontoDiario(user);
  const [aResgatar, setAResgatar] = useState(false);
  const [feitoAgora, setFeitoAgora] = useState(false);
  const [erro, setErro] = useState('');
  if (!ponto) return null;

  const resgatar = async () => {
    if (aResgatar) return;
    setAResgatar(true);
    setErro('');
    try {
      const r = await resgatarPontoDiario();
      setFeitoAgora(r.resgatado);
    } catch (err: any) {
      setErro(t(err?.message || 'Não foi possível resgatar agora. Tenta outra vez.'));
    } finally {
      setAResgatar(false);
    }
  };

  return (
    <section aria-label={t('Ponto diário')} data-teste="ponto-diario-cartao" className="mt-3 rounded-[12px] border border-[#E6E6E3] bg-[#F4F4F2] p-3">
      {ponto.disponivel ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Moeda tamanho={40} />
          <span className="flex-1 min-w-[140px] leading-tight">
            <span className="block text-[14px] font-semibold text-[#111111]">{t('Ponto diário')}</span>
            <span className="block text-[12px] text-[#4A4A4A]">{t('Tens 1 ponto por resgatar.')}</span>
          </span>
          <button
            type="button"
            onClick={() => void resgatar()}
            disabled={aResgatar}
            aria-busy={aResgatar}
            data-teste="ponto-diario-resgatar-perfil"
            className="h-11 px-4 rounded-[10px] bg-[#FF6B1A] text-[#111111] text-[14px] font-bold brand-chamfer cursor-pointer disabled:opacity-70 disabled:cursor-wait"
          >
            {aResgatar ? t('A resgatar…') : t('Resgatar +1 ponto')}
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="w-10 h-10 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0"><Check className="w-5 h-5 stroke-[3]" /></span>
            <span className="flex-1 min-w-0 leading-tight">
              <span className="block text-[14px] font-semibold text-[#111111]">{feitoAgora ? t('Ponto resgatado!') : t('Ponto diário')}</span>
              <span className="block text-[12px] text-[#4A4A4A]">{t('Próximo ponto daqui a')}</span>
              <span role="timer" aria-live="off" data-teste="ponto-diario-contagem-perfil" className="block mt-0.5 font-condensada text-[28px] leading-none font-bold tabular-nums text-[#111111]">
                {formatarContagem(ponto.restanteMs)}
              </span>
            </span>
          </div>
          <div className="mt-2.5 h-1.5 rounded-full bg-[#E6E6E3] overflow-hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-[#FF6B1A]" style={{ width: `${Math.round(ponto.decorrido * 100)}%` }} />
          </div>
          <p className="mt-1.5 text-[12px] text-[#5C5C5C] leading-snug">{t('Volta {quando}', { quando: quandoFicaPronto(ponto.proximoEm) })}</p>
        </>
      )}
      <div role="alert">{erro && <p className="mt-2 text-[13px] text-[#B42318] leading-snug">{erro}</p>}</div>
    </section>
  );
};
