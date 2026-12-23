import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, MessageSquare, MoreHorizontal, Pencil, RefreshCw, ShieldCheck } from 'lucide-react';
import { t, LOCALE } from '../i18n';
import { UserProfile, Occurrence } from '../types';
import { Avatar } from './Avatar';
import { AvatarEditor } from './AvatarEditor';
import { exclusivasDe, temTudoAberto } from '../utils/avatarCatalogo';
import { BotaoWhatsApp } from './BotaoWhatsApp';
import { Compositor } from './comunidade/Compositor';
import { MinhasOcorrencias } from './comunidade/MinhasOcorrencias';
import { Discussao } from './comunidade/Discussao';
import { AcoesConteudo, AlvoAcoes } from './comunidade/AcoesConteudo';
import { ImagensPost } from './comunidade/ImagensPost';
import { AutorLinha, EtiquetaTipo, Etiqueta, NotaTraducao, VotoPilula, OPERADORES_COMUNIDADE, textoDeErro } from './comunidade/pecas';
import { listarConversas, votar, Publicacao, TipoConversa, TIPOS_CONVERSA } from '../services/comunidade';
import { postNaMinhaLingua, type Feitas } from '../utils/postNaMinhaLingua';
import { posicaoAtual } from '../utils/posicao';
import { aplicarMetaRota } from '../seo/rotasApp';

interface ComunidadeViewProps {
  currentUser: UserProfile | null;
  onOpenLoginModal: () => void;
  /** Ocorrências reportadas pela pessoa (só com sessão iniciada) */
  minhasOcorrencias?: Occurrence[];
  onAbrirOcorrencia?: (o: Occurrence) => void;
  onNovaOcorrencia?: () => void;
}

type Ordem = 'novas' | 'em-alta' | 'perto';
const ORDENS: Array<{ id: Ordem; nome: string }> = [
  { id: 'novas', nome: 'Novas' },
  { id: 'em-alta', nome: 'Em alta' },
  { id: 'perto', nome: 'Perto de ti' },
];
const PLURAL_TIPO: Record<TipoConversa, string> = { queixa: 'Queixas', pergunta: 'Perguntas', elogio: 'Elogios', conversa: 'Conversas', novidade: 'Novidades', aviso: 'Avisos' };

const ROTA_CONVERSA = /^\/comunidade\/(pub-[a-z0-9]{1,12}-[a-f0-9]{10})\/?$/i;
const idDaRota = (): string | null => {
  try { return window.location.pathname.match(ROTA_CONVERSA)?.[1]?.toLowerCase() || null; } catch { return null; }
};

const REGRAS = [
  'Fala do serviço, não das pessoas. Não descrevas nem fotografes quem lá está.',
  'Sem links, telefones, emails nem outros dados pessoais.',
  'Respeita os outros. Insultos e ódio são apagados.',
  'Os operadores respondem com uma conta oficial, sempre marcada como “Oficial”. Ninguém paga para esconder críticas.',
  'Denuncia o que estiver mal: com 3 denúncias de contas diferentes, fica escondido até ser revisto.',
];

const ListaRegras: React.FC = () => (
  <ul className="space-y-2.5">
    {REGRAS.map((r) => (
      <li key={r} className="flex gap-2.5 text-[14px] leading-snug text-[#2B2B2B]">
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[#14693A]" aria-hidden="true" />
        <span>{t(r)}</span>
      </li>
    ))}
  </ul>
);

export const ComunidadeView: React.FC<ComunidadeViewProps> = ({ currentUser, onOpenLoginModal, minhasOcorrencias, onAbrirOcorrencia, onNovaOcorrencia }) => {
  const [idAberto, setIdAberto] = useState<string | null>(() => idDaRota());
  const [ordem, setOrdem] = useState<Ordem>('novas');
  const [tipo, setTipo] = useState<TipoConversa | ''>('');
  const [operador, setOperador] = useState('');
  const [itens, setItens] = useState<Publicacao[]>([]);
  // Noutra língua: traduções automáticas que o servidor já tem e as publicações em que a pessoa pediu o original
  const [feitas, setFeitas] = useState<Feitas>({});
  const [originais, setOriginais] = useState<Set<string>>(new Set());
  const novaTentativa = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(novaTentativa.current), []);
  const [proxima, setProxima] = useState<number | null>(null);
  const [estado, setEstado] = useState<'a-carregar' | 'ok' | 'erro' | 'sem-posicao'>('a-carregar');
  const [aCarregarMais, setACarregarMais] = useState(false);
  const [posicao, setPosicao] = useState<{ lat: number; lon: number } | null>(null);
  const [compositor, setCompositor] = useState(false);
  const [editorAvatar, setEditorAvatar] = useState(false);
  const [acoes, setAcoes] = useState<AlvoAcoes | null>(null);
  const [aviso, setAviso] = useState('');
  const pedidoAtual = useRef(0);
  const scrollGuardado = useRef(0);
  const avisoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const mostrarAviso = useCallback((texto: string) => {
    setAviso(texto);
    clearTimeout(avisoTimer.current);
    avisoTimer.current = setTimeout(() => setAviso(''), 5000);
  }, []);
  useEffect(() => () => clearTimeout(avisoTimer.current), []);

  // ---------- endereço: /comunidade e /comunidade/<conversa> ----------
  useEffect(() => {
    const aoMudar = () => setIdAberto(idDaRota());
    window.addEventListener('popstate', aoMudar);
    return () => window.removeEventListener('popstate', aoMudar);
  }, []);

  useEffect(() => { aplicarMetaRota(idAberto ? `/comunidade/${idAberto}` : '/comunidade'); }, [idAberto]);

  const abrir = (id: string) => {
    scrollGuardado.current = window.scrollY;
    try { window.history.pushState({ comunidade: id }, '', `/comunidade/${id}`); } catch {}
    setIdAberto(id);
    window.scrollTo(0, 0);
  };

  const fechar = () => {
    if (window.history.state && window.history.state.comunidade) {
      window.history.back(); // o popstate trata de mostrar a lista
    } else {
      try { window.history.pushState({}, '', '/comunidade'); } catch {}
      setIdAberto(null);
    }
  };

  // Ao voltar à lista, fica no sítio onde estava
  useEffect(() => {
    if (idAberto !== null) return;
    const f = requestAnimationFrame(() => window.scrollTo(0, scrollGuardado.current));
    return () => cancelAnimationFrame(f);
  }, [idAberto]);

  // ---------- lista ----------
  const carregar = useCallback(async (pagina: number, acrescentar: boolean) => {
    const meu = ++pedidoAtual.current;
    clearTimeout(novaTentativa.current);
    if (!acrescentar) setEstado('a-carregar');
    let pos = posicao;
    if (ordem === 'perto' && !pos) {
      try { pos = await posicaoAtual(); if (meu !== pedidoAtual.current) return; setPosicao(pos); }
      catch { if (meu === pedidoAtual.current) { setItens([]); setProxima(null); setEstado('sem-posicao'); } return; }
    }
    try {
      const filtros = {
        ordem: ordem === 'em-alta' ? 'em-alta' as const : 'novas' as const,
        tipo,
        operador,
        pagina,
        ...(ordem === 'perto' && pos ? { lat: pos.lat, lon: pos.lon, raioKm: 15 } : {}),
      };
      const r = await listarConversas(filtros);
      if (meu !== pedidoAtual.current) return;
      setItens((antes) => (acrescentar ? [...antes, ...r.itens.filter((n) => !antes.some((a) => a.id === n.id))] : r.itens));
      setProxima(r.proxima);
      setEstado('ok');
      setFeitas((f) => ({ ...f, ...r.traducoes }));
      // O servidor ainda está a traduzir: volta a perguntar daqui a pouco (no máximo 3 vezes), sem mexer na lista
      const buscarTraducoes = (vezes: number) => {
        novaTentativa.current = setTimeout(async () => {
          if (meu !== pedidoAtual.current) return;
          try {
            const n = await listarConversas(filtros);
            if (meu !== pedidoAtual.current) return;
            setFeitas((f) => ({ ...f, ...n.traducoes }));
            if (n.porTraduzir && vezes > 1) buscarTraducoes(vezes - 1);
          } catch { /* ficam em português */ }
        }, 5000);
      };
      if (r.porTraduzir) buscarTraducoes(3);
    } catch {
      if (meu !== pedidoAtual.current) return;
      setEstado('erro');
    } finally {
      if (meu === pedidoAtual.current) setACarregarMais(false);
    }
  }, [ordem, tipo, operador, posicao]);

  const idUtilizador = currentUser?.userId || '';
  useEffect(() => { void carregar(0, false); }, [ordem, tipo, operador, idUtilizador]); // eslint-disable-line react-hooks/exhaustive-deps

  const mais = () => {
    if (proxima === null || aCarregarMais) return;
    setACarregarMais(true);
    void carregar(proxima, true);
  };

  // ---------- ações ----------
  const publicarNovo = () => (currentUser ? setCompositor(true) : onOpenLoginModal());

  const aoVotar = async (p: Publicacao, valor: -1 | 0 | 1) => {
    if (!currentUser) { onOpenLoginModal(); return; }
    const antes = { pontos: p.pontos, meuVoto: p.meuVoto };
    const aplicar = (v: { pontos: number; meuVoto: number }) => setItens((l) => l.map((x) => (x.id === p.id ? { ...x, ...v } : x)));
    aplicar({ pontos: p.pontos + valor - p.meuVoto, meuVoto: valor });
    try { aplicar(await votar(p.id, valor)); }
    catch (err: any) { aplicar(antes); mostrarAviso(textoDeErro(err)); }
  };

  const aoAlterar = (o: 'denunciado' | 'bloqueado' | 'apagado') => {
    if (o === 'denunciado') mostrarAviso(t('Obrigado. A denúncia foi enviada.'));
    if (o === 'bloqueado') mostrarAviso(t('Utilizador bloqueado.'));
    void carregar(0, false);
  };

  const aoPublicar = (id: string) => {
    setCompositor(false);
    void carregar(0, false);
    abrir(id);
  };

  const distancia = (km?: number) => (km === undefined ? '' : t('a {n} km', { n: km.toLocaleString(LOCALE, { maximumFractionDigits: 1 }) }));

  // ---------- conversa aberta ----------
  const discussao = idAberto && (
    <Discussao
      id={idAberto}
      utilizador={currentUser}
      onEntrar={onOpenLoginModal}
      onVoltar={fechar}
      onDesapareceu={() => { void carregar(0, false); fechar(); }}
      onAlterada={(p) => {
        document.title = `${p.titulo} | ${t('Comunidade PAROU')}`;
        setItens((l) => l.map((x) => (x.id === p.id ? { ...x, pontos: p.pontos, respostas: p.respostas, meuVoto: p.meuVoto } : x)));
      }}
    />
  );

  const pontosAtuais = currentUser?.reputationPoints ?? 0;
  const proximaPeca = currentUser?.proximaPeca;
  const total = proximaPeca ? pontosAtuais + proximaPeca.falta : 0;

  const aside = (
    <aside className="space-y-3 lg:sticky lg:top-[72px] self-start" aria-label={t('Sobre a comunidade')}>
      <section className="hidden lg:block rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] p-4">
        {currentUser ? (
          <>
            <div className="flex items-center gap-3">
              <Avatar config={currentUser.avatar} tamanho={64} />
              <div className="min-w-0 leading-tight">
                <p className="text-[16px] font-bold text-[#111111] truncate">{currentUser.displayName}</p>
                <p className="text-[13px] text-[#5C5C5C] mt-0.5 tabular-nums">{t('{n} pts', { n: pontosAtuais })}</p>
              </div>
            </div>
            {proximaPeca ? (
              <div className="mt-3">
                <div className="h-2 rounded-full bg-[#ECECE8] overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={pontosAtuais} aria-label={t('Progresso para a próxima peça')}>
                  <div className="h-full bg-[#FF6B1A]" style={{ width: `${Math.min(100, Math.round((pontosAtuais / Math.max(1, total)) * 100))}%` }} />
                </div>
                <p className="text-[13px] text-[#4A4A4A] mt-1.5">{t('Faltam {n} pts para: {nome}', { n: proximaPeca.falta, nome: t(proximaPeca.nome) })}</p>
              </div>
            ) : (
              <p className="text-[13px] text-[#4A4A4A] mt-3">{t('Tens todas as peças. Obrigado por ajudares!')}</p>
            )}
            <button type="button" onClick={() => setEditorAvatar(true)} className="mt-3 w-full h-11 rounded-[10px] bg-[#F4F4F2] border border-[#E6E6E3] text-[15px] font-semibold text-[#111111] inline-flex items-center justify-center gap-2 cursor-pointer hover:bg-[#ECECE8]">
              <Pencil className="w-4 h-4 stroke-[2]" aria-hidden="true" />{t('Personalizar avatar')}
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <Avatar tamanho={64} />
              <p className="text-[15px] text-[#2B2B2B] leading-snug">{t('Cria uma conta para publicar, responder e personalizar o teu avatar.')}</p>
            </div>
            <button type="button" onClick={onOpenLoginModal} className="mt-3 w-full h-11 rounded-[10px] bg-[#FF6B1A] text-[#111111] text-[15px] font-bold brand-chamfer cursor-pointer">{t('Entrar ou criar conta')}</button>
          </>
        )}
      </section>

      <section className="hidden lg:block rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] p-4">
        <h2 className="text-[15px] font-bold text-[#111111] mb-3">{t('Regras da comunidade')}</h2>
        <ListaRegras />
      </section>

      <BotaoWhatsApp variante="cartao" />
    </aside>
  );

  return (
    <div data-teste="comunidade-vista" className="max-w-[1080px] mx-auto">
      {/* O feed fica montado (escondido) enquanto se lê uma conversa, para voltar ao mesmo sítio */}
      <div className={idAberto ? 'max-w-[680px] mx-auto' : 'hidden'}>{discussao}</div>

      <div className={idAberto ? 'hidden' : 'lg:grid lg:grid-cols-[minmax(0,680px)_320px] lg:gap-6 lg:justify-center'}>
        <div className="min-w-0 space-y-3">
          <header className="px-0.5 pt-1">
            <h1 className="text-[26px] sm:text-[30px] leading-tight font-bold text-[#111111] font-condensada tracking-tight">{t('Comunidade')}</h1>
            <p className="text-[15px] text-[#4A4A4A] mt-0.5">{t('Perguntas, queixas e elogios sobre os transportes. Sem anúncios.')}</p>
          </header>

          {/* Escrever */}
          <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] p-2.5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => (currentUser ? setEditorAvatar(true) : onOpenLoginModal())}
              aria-label={currentUser ? t('Personalizar avatar') : t('Entrar ou criar conta')}
              className="lg:pointer-events-none w-11 h-11 shrink-0 rounded-full flex items-center justify-center cursor-pointer"
              data-teste="abrir-avatar"
            >
              <Avatar config={currentUser?.avatar} tamanho={40} />
            </button>
            <button
              type="button"
              onClick={publicarNovo}
              data-teste="abrir-compositor"
              className="flex-1 min-w-0 h-11 px-4 rounded-full bg-[#F4F4F2] border border-[#E6E6E3] text-left text-[15px] text-[#4A4A4A] truncate cursor-pointer hover:border-[#C9C9C4]"
            >
              {t('Escreve algo à comunidade…')}
            </button>
          </div>

          {/* Só aparece a quem reportou alguma coisa; reportar faz-se nos Alertas, junto do mapa */}
          {currentUser && minhasOcorrencias && minhasOcorrencias.length > 0 && onAbrirOcorrencia && onNovaOcorrencia && (
            <MinhasOcorrencias ocorrencias={minhasOcorrencias} onAbrir={onAbrirOcorrencia} onNova={onNovaOcorrencia} />
          )}

          {/* Filtros */}
          <div className="space-y-2">
            {/* No telemóvel numa linha só, a deslizar (antes ocupavam três linhas antes de se ver qualquer publicação) */}
            <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-3 px-3 sm:mx-0 sm:px-0 sm:flex-wrap sm:overflow-visible" role="group" aria-label={t('Tipo de publicação')}>
              {/* A ordem na mesma fila dos tipos (antes eram duas filas de botões antes da primeira publicação) */}
              <label className="sr-only" htmlFor="ordem-comunidade">{t('Ordenar')}</label>
              <span className="relative shrink-0 inline-flex items-center">
              <select
                id="ordem-comunidade"
                data-teste="ordem-comunidade"
                value={ordem}
                onChange={(e) => setOrdem(e.target.value as typeof ordem)}
                className="appearance-none h-11 sm:h-10 pl-3.5 pr-8 rounded-full text-[14px] font-bold border border-[#D5D5D0] bg-[#FFFFFF] text-[#111111] cursor-pointer"
              >
                {ORDENS.map((o) => <option key={o.id} value={o.id}>{t(o.nome)}</option>)}
              </select>
              <ChevronDown className="absolute right-3 w-4 h-4 stroke-[2.25] text-[#5C5C5C] pointer-events-none" aria-hidden="true" />
              </span>
              {(['', ...TIPOS_CONVERSA] as Array<TipoConversa | ''>).map((x) => (
                <button
                  key={x || 'todas'}
                  type="button"
                  aria-pressed={tipo === x}
                  onClick={() => setTipo(x)}
                  className={`shrink-0 h-11 sm:h-10 px-3.5 rounded-full text-[14px] font-semibold border cursor-pointer ${tipo === x ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#D5D5D0] text-[#2B2B2B] hover:border-[#111111]'}`}
                >
                  {x ? t(PLURAL_TIPO[x]) : t('Todas')}
                </button>
              ))}
              <label className="sr-only" htmlFor="filtro-operador">{t('Operador')}</label>
              <select
                id="filtro-operador"
                value={operador}
                onChange={(e) => setOperador(e.target.value)}
                className="shrink-0 h-11 sm:h-10 px-3 rounded-full text-[14px] font-semibold border border-[#8A8A86] bg-[#FFFFFF] text-[#2B2B2B] max-w-[220px] sm:max-w-full cursor-pointer"
              >
                <option value="">{t('Todos os operadores')}</option>
                {OPERADORES_COMUNIDADE.map((o) => <option key={o} value={o}>{t(o)}</option>)}
              </select>
            </div>
          </div>

          {aviso && <p role="status" className="text-[14px] font-semibold text-[#111111] bg-[#FFFFFF] border border-[#E6E6E3] rounded-[10px] p-2.5">{aviso}</p>}

          {/* Publicações */}
          <div aria-live="polite" aria-busy={estado === 'a-carregar'}>
            {estado === 'a-carregar' && (
              <ul className="space-y-3" aria-label={t('A carregar…')}>
                {[0, 1, 2].map((i) => (
                  <li key={i} className="rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] p-4 animate-pulse">
                    <div className="flex gap-3 items-center"><div className="w-10 h-10 rounded-full bg-[#ECECE8]" /><div className="space-y-2 flex-1"><div className="h-3.5 w-1/3 rounded bg-[#ECECE8]" /><div className="h-3 w-1/5 rounded bg-[#F1F1EE]" /></div></div>
                    <div className="h-5 w-4/5 rounded bg-[#ECECE8] mt-4" /><div className="h-3.5 w-full rounded bg-[#F1F1EE] mt-3" /><div className="h-3.5 w-3/5 rounded bg-[#F1F1EE] mt-2" />
                  </li>
                ))}
              </ul>
            )}

            {estado === 'erro' && (
              <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] p-6 text-center" role="alert">
                <p className="text-[16px] font-bold text-[#111111]">{t('Não foi possível carregar a comunidade.')}</p>
                <p className="text-[14px] text-[#4A4A4A] mt-1">{t('Verifica a ligação e tenta outra vez.')}</p>
                <button type="button" onClick={() => void carregar(0, false)} className="mt-4 h-11 px-4 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[15px] font-bold inline-flex items-center gap-2 cursor-pointer">
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />{t('Tentar outra vez')}
                </button>
              </div>
            )}

            {estado === 'sem-posicao' && (
              <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] p-6 text-center">
                <p className="text-[16px] font-bold text-[#111111]">{t('Precisamos da tua localização')}</p>
                <p className="text-[14px] text-[#4A4A4A] mt-1">{t('Para ver o que se passa à tua volta, permite a localização no browser. Só usamos a tua zona aproximada.')}</p>
                <div className="mt-4 flex justify-center gap-2">
                  <button type="button" onClick={() => void carregar(0, false)} className="h-11 px-4 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[15px] font-bold cursor-pointer">{t('Tentar outra vez')}</button>
                  <button type="button" onClick={() => setOrdem('novas')} className="h-11 px-4 rounded-[10px] bg-[#F4F4F2] border border-[#E6E6E3] text-[15px] font-semibold text-[#111111] cursor-pointer">{t('Ver as novas')}</button>
                </div>
              </div>
            )}

            {estado === 'ok' && itens.length === 0 && (
              <div className="rounded-[16px] border border-dashed border-[#D5D5D0] bg-[#FFFFFF] p-7 text-center" data-teste="comunidade-vazia">
                <p className="text-[17px] font-bold text-[#111111]">{ordem === 'perto' ? t('Ainda não há nada por perto') : t('Ainda não há publicações aqui')}</p>
                <p className="text-[15px] text-[#4A4A4A] mt-1">{t('Sê o primeiro a escrever. Uma pergunta, uma queixa ou um elogio ajudam quem anda no mesmo transporte.')}</p>
                <button type="button" onClick={publicarNovo} className="mt-4 h-12 px-5 rounded-[10px] bg-[#FF6B1A] text-[#111111] text-[15px] font-bold brand-chamfer cursor-pointer">{t('Escrever a primeira')}</button>
              </div>
            )}

            {estado === 'ok' && itens.length > 0 && (
              <ul className="space-y-3">
                {itens.map((p) => {
                  const original = originais.has(p.id);
                  const v = postNaMinhaLingua(p, feitas, original);
                  return (
                  <li key={p.id}>
                    <article
                      data-teste="cartao-publicacao"
                      onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, select, input')) abrir(p.id); }}
                      className="d6-card p-4 hover:border-[var(--d6-hairline-strong)] cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <AutorLinha autor={p.autor} momento={p.criado} />
                        <button
                          type="button"
                          aria-label={t('Mais opções')}
                          onClick={() => setAcoes({ id: p.id, meu: p.meu, denunciei: p.denunciei, ligacao: `${window.location.origin}/comunidade/${p.id}`, podeBloquear: !p.autor.apagada })}
                          className="-mr-2 -mt-1 h-11 w-11 shrink-0 rounded-full flex items-center justify-center text-[#4A4A4A] hover:bg-[#F4F4F2] cursor-pointer"
                        >
                          <MoreHorizontal className="w-5 h-5" />
                        </button>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <EtiquetaTipo tipo={p.tipo} />
                        {p.estado === 'oculta' && <Etiqueta>{t('À espera de revisão')}</Etiqueta>}
                        {p.operador && <Etiqueta>{t(p.operador)}</Etiqueta>}
                        {p.linha && <Etiqueta>{t('Linha {n}', { n: p.linha })}</Etiqueta>}
                        {p.distanciaKm !== undefined && <Etiqueta>{distancia(p.distanciaKm)}</Etiqueta>}
                      </div>

                      <h2 className="mt-2 text-[18px] leading-[1.25] font-bold text-[#111111] break-words [overflow-wrap:anywhere]">
                        <a
                          href={`/comunidade/${p.id}`}
                          onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); abrir(p.id); }}
                          className="hover:underline"
                        >
                          {v.titulo}
                        </a>
                      </h2>
                      {v.texto && <p className="mt-1.5 text-[15px] leading-[1.5] text-[#2B2B2B] line-clamp-3 whitespace-pre-line break-words [overflow-wrap:anywhere]">{v.texto.replace(/\n+/g, '\n')}</p>}
                      {v.automatica && <NotaTraducao original={original} aoMudar={() => setOriginais((s) => { const n = new Set(s); if (!n.delete(p.id)) n.add(p.id); return n; })} />}
                      <ImagensPost imagens={p.imagens} alt={v.titulo} cartaz={p.cartaz} textos={v.imagem} />

                      <div className="mt-3 flex items-center gap-3">
                        <VotoPilula pontos={p.pontos} meuVoto={p.meuVoto} desativado={p.meu} aoVotar={(valor) => aoVotar(p, valor)} />
                        <button
                          type="button"
                          onClick={() => abrir(p.id)}
                          className="h-11 px-3 -ml-1 whitespace-nowrap rounded-full inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#4A4A4A] hover:bg-[#F4F4F2] cursor-pointer"
                        >
                          <MessageSquare className="w-4 h-4 stroke-[2.2]" aria-hidden="true" />
                          {p.respostas === 1 ? t('1 resposta') : t('{n} respostas', { n: p.respostas })}
                        </button>
                      </div>
                    </article>
                  </li>
                  );
                })}
              </ul>
            )}

            {estado === 'ok' && proxima !== null && (
              <div className="pt-3 flex justify-center">
                <button type="button" onClick={mais} disabled={aCarregarMais} className="h-12 px-6 rounded-[10px] bg-[#FFFFFF] border border-[#D5D5D0] text-[15px] font-bold text-[#111111] cursor-pointer hover:border-[#111111] disabled:opacity-50">
                  {aCarregarMais ? t('A carregar…') : t('Ver mais')}
                </button>
              </div>
            )}
          </div>

          {/* Regras no telemóvel e tablet (no computador ficam ao lado) */}
          <details className="lg:hidden rounded-[16px] bg-[#FFFFFF] border border-[#E6E6E3] p-4">
            <summary className="text-[15px] font-bold text-[#111111] cursor-pointer min-h-[28px]">{t('Regras da comunidade')}</summary>
            <div className="mt-3"><ListaRegras /></div>
          </details>
          <div className="lg:hidden"><BotaoWhatsApp variante="cartao" /></div>
        </div>

        <div className="hidden lg:block">{aside}</div>
      </div>

      <Compositor aberta={compositor} onFechar={() => setCompositor(false)} onPublicado={aoPublicar} />
      {currentUser && (
        <AvatarEditor
          aberta={editorAvatar}
          onFechar={() => setEditorAvatar(false)}
          avatar={currentUser.avatar}
          pontos={pontosAtuais}
          tudoAberto={temTudoAberto(currentUser)}
          exclusivas={exclusivasDe(currentUser)}
          onGuardado={() => setEditorAvatar(false)}
        />
      )}
      <AcoesConteudo alvo={acoes} onFechar={() => setAcoes(null)} onMudou={aoAlterar} temSessao={!!currentUser} onPedirLogin={onOpenLoginModal} />
    </div>
  );
};

