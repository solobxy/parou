import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback, startTransition } from 'react';
import { SUPPORT_URL } from './config/ligacoes';
import { ApoioPrevia } from './components/ApoioPrevia';
import { 
  AlertTriangle, 
  MapPin, 
  SlidersHorizontal, 
  Clock, 
  MessageSquare, 
  CheckCircle2, 
  ExternalLink, 
  Train, 
  Bus, 
  Car, 
  ShieldAlert,
  ArrowRight,
  Search
} from 'lucide-react';
import { Header } from './components/Header';
import { Logo } from './components/Logo';
import { TopLoadingBanner } from './components/TopLoadingBanner';
import { AvisoSemRede } from './components/AvisoSemRede';
import { AbasAlertas } from './components/AbasAlertas';
import { ConviteInstalar } from './components/ConviteInstalar';
import { ConviteAvisosLinha } from './components/ConviteAvisosLinha';
import { PontoDiario } from './components/PontoDiario';
import { useFesta } from './hooks/useFesta';
import { aplicarMetaRota } from './seo/rotasApp';
import { fecharJanelas, navegarHistorico } from './utils/janelas';
import { ProtecaoErros } from './components/ProtecaoErros';
import { BEM_VINDO_AO_ABRIR, BEM_VINDO_DEMO_AO_ABRIR } from './utils/bemVindo';
import { PertoView } from './components/PertoView';
import { NotificationToast } from './components/NotificationToast';
import { MobileNav, MobileTab } from './components/MobileNav';
import { BotaoWhatsApp } from './components/BotaoWhatsApp';
import { useFavorites } from './hooks/useFavorites';
import { useOfflineReports } from './hooks/useOfflineReports';

import {
  CIDADES_OPTIONS,
} from './data/mockData';
import { Occurrence, FilterState, UserProfile, Complaint, NotificationPreferences, NotificationLogItem } from './types';
import { 
  matchOccurrence, 
  matchTransitLine, 
  countActiveFilters, 
  DEFAULT_FILTERS 
} from './utils/filterUtils';
import { fetchTransitLines } from './services/transitApi';
import { 
  getStoredNotificationPreferences, 
  dispatchOccurrenceNotification,
  sincronizarPush,
  vigiarLinhasGuardadas,
} from './services/notifications';
import {
  observarSessao, subscribeUserProfile, subscribeReports, subscribeComplaints,
  fetchReportById, createReport, voteOccurrence, updateReport, getVoterId,
} from './services/conta';
import { eAdmin } from './utils/admin';
import { abertura } from './utils/abertura';
import { filaDeModeracao } from './services/comunidade';
import { iniciarCopiaDados } from './services/copiaDados';
import { contarAvaliacao, iniciarContagem } from './services/estatisticas';
import { usePontosMapa } from './hooks/usePontosMapa';
import { eOcorrenciaAtual } from './utils/quando';
import type { PaginaInfo } from './components/PaginaInformativa';
import { carregarComunidade, t } from './i18n';

// Ecrãs pesados ou pouco usados carregam só quando se abrem (a app abre mais depressa)
const UserProfileModal = React.lazy(() => import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal })));
const LoginModal = React.lazy(() => import('./components/LoginModal').then((m) => ({ default: m.LoginModal })));
const ReportModal = React.lazy(() => import('./components/ReportModal').then((m) => ({ default: m.ReportModal })));
const HorariosView = React.lazy(() => import('./components/HorariosView').then((m) => ({ default: m.HorariosView })));
const AlertasView = React.lazy(() => import('./components/AlertasView').then((m) => ({ default: m.AlertasView })));
const PortugalMap = React.lazy(() => import('./components/PortugalMap').then((m) => ({ default: m.PortugalMap })));
const CoverageView = React.lazy(() => import('./components/CoverageView').then((m) => ({ default: m.CoverageView })));
const NationalTransitCatalogView = React.lazy(() => import('./components/NationalTransitCatalogView').then((m) => ({ default: m.NationalTransitCatalogView })));
const ReclamacoesView = React.lazy(() => import('./components/ReclamacoesView').then((m) => ({ default: m.ReclamacoesView })));
const ComunidadeView = React.lazy(() => import('./components/ComunidadeView').then((m) => ({ default: m.ComunidadeView })));
const AdminModerationModal = React.lazy(() => import('./components/AdminModerationModal').then((m) => ({ default: m.AdminModerationModal })));
const PainelWhatsApp = React.lazy(() => import('./components/PainelWhatsApp').then((m) => ({ default: m.PainelWhatsApp })));
const PainelEstatisticas = React.lazy(() => import('./components/PainelEstatisticas').then((m) => ({ default: m.PainelEstatisticas })));
const Celebracao = React.lazy(() => Promise.all([import('./components/Celebracao'), carregarComunidade()]).then(([m]) => ({ default: m.Celebracao })));
const CartaoAvaliacao = React.lazy(() => import('./components/CartaoAvaliacao').then((m) => ({ default: m.CartaoAvaliacao })));
const BemVindo = React.lazy(() => import('./components/BemVindo').then((m) => ({ default: m.BemVindo })));
const OccurrenceDetailModal = React.lazy(() => import('./components/OccurrenceDetailModal').then((m) => ({ default: m.OccurrenceDetailModal })));

// min-h: o rodapé fica abaixo do ecrã enquanto a página chega (saltava em «Privacidade» e «Sobre» no computador)
const FUNDO_PAGINA = (
  <div className="p-4 space-y-3 min-h-[100dvh]" aria-hidden="true">
    <div className="parou-esqueleto h-10 w-2/3" />
    <div className="parou-esqueleto h-24" />
    <div className="parou-esqueleto h-24" />
  </div>
);

// Mais ecrãs que não fazem falta ao abrir a app (o Perto): páginas informativas, ocorrências, favoritos, janelas de filtros e
// avisos. Carregam quando se abrem; cada um traz a sua espera. Tiram ~110 KB (~35 KB pela rede) ao arranque. As janelas só se
// carregam quando abrem (fechadas não mostravam nada: «if (!isOpen) return null»).
function comEspera<P extends object>(carregar: () => Promise<React.ComponentType<P>>, espera: React.ReactNode = null) {
  const Preguicoso = React.lazy(() => carregar().then((c) => ({ default: c })));
  const Componente = (props: P) => <ProtecaoErros><React.Suspense fallback={espera}><Preguicoso {...props} /></React.Suspense></ProtecaoErros>;
  return Componente;
}
function janelaComEspera<P extends { isOpen: boolean }>(carregar: () => Promise<React.ComponentType<P>>) {
  const Preguicoso = React.lazy(() => carregar().then((c) => ({ default: c })));
  const Componente = (props: P) => (props.isOpen ? <ProtecaoErros><React.Suspense fallback={null}><Preguicoso {...props} /></React.Suspense></ProtecaoErros> : null);
  return Componente;
}
const NotFoundView = comEspera(() => import('./components/NotFoundView').then((m) => m.NotFoundView), FUNDO_PAGINA);
const PaginaInformativa = comEspera(() => import('./components/PaginaInformativa').then((m) => m.PaginaInformativa), FUNDO_PAGINA);
const ReportDetailPage = comEspera(() => import('./components/ReportDetailPage').then((m) => m.ReportDetailPage), FUNDO_PAGINA);
const ReportsView = comEspera(() => import('./components/ReportsView').then((m) => m.ReportsView), FUNDO_PAGINA);
const FavoritosView = comEspera(() => import('./components/FavoritosView').then((m) => m.FavoritosView), FUNDO_PAGINA);
const FiltersPanel = comEspera(() => import('./components/FiltersPanel').then((m) => m.FiltersPanel));
const FeaturedOccurrence = comEspera(() => import('./components/FeaturedOccurrence').then((m) => m.FeaturedOccurrence));
const ImportantOccurrencesList = comEspera(() => import('./components/ImportantOccurrencesList').then((m) => m.ImportantOccurrencesList));
const RecentOccurrencesFeed = comEspera(() => import('./components/RecentOccurrencesFeed').then((m) => m.RecentOccurrencesFeed));
const NotificationModal = janelaComEspera(() => import('./components/NotificationModal').then((m) => m.NotificationModal));
const PublicSourcesModal = janelaComEspera(() => import('./components/PublicSourcesModal').then((m) => m.PublicSourcesModal));
const MobileFilterModal = janelaComEspera(() => import('./components/MobileFilterModal').then((m) => m.MobileFilterModal));

const ABAS_POR_CAMINHO: Record<string, 'mapa' | 'reports' | 'perto' | 'horarios' | 'favoritos' | 'catalogo' | 'reclamacoes' | 'comunidade' | 'alertas' | 'coverage'> = {
  '/': 'perto', '/perto': 'perto', '/mapa': 'mapa', '/transportes': 'horarios', '/horarios': 'horarios',
  '/ocorrencias': 'reports', '/reports': 'reports', '/atrasos': 'reports', '/greves': 'reports', '/acidentes': 'reports',
  '/avarias': 'reports', '/cortes': 'reports', '/interrupcoes': 'reports', '/catalogo': 'catalogo', '/favoritos': 'favoritos',
  '/reclamacoes': 'reclamacoes', '/alertas': 'alertas', '/noticias': 'alertas', '/coverage': 'coverage', '/cobertura': 'coverage',
};
function abaDoEndereco(): 'mapa' | 'reports' | 'perto' | 'horarios' | 'favoritos' | 'catalogo' | 'reclamacoes' | 'comunidade' | 'alertas' | 'coverage' {
  if (typeof window === 'undefined') return 'perto';
  const caminho = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (/^\/comunidade(\/pub-[a-z0-9]{1,12}-[a-f0-9]{10})?$/.test(caminho)) return 'comunidade';
  return ABAS_POR_CAMINHO[caminho] || 'perto';
}

export default function App() {
  // Navigation & View state - abrir sempre inicialmente a aba 'perto' em vez do mapa
  // O separador certo logo na primeira imagem (sem passar pelo "Perto" e saltar): o resto da rota é resolvido antes de pintar
  const [activeNavTab, setActiveNavTab] = useState<'mapa' | 'reports' | 'perto' | 'horarios' | 'favoritos' | 'catalogo' | 'reclamacoes' | 'comunidade' | 'alertas' | 'coverage'>(abaDoEndereco);
  const [activeMobileView, setActiveMobileView] = useState<MobileTab>(() => (abaDoEndereco() === 'coverage' ? 'catalogo' : abaDoEndereco()) as MobileTab);
  // O separador tocado acende logo na barra de baixo; o ecrã novo prepara-se em segundo plano (startTransition), sem
  // prender o toque. Antes, voltar ao Perto refazia o mapa todo antes de responder (336 ms com o CPU de um telemóvel médio).
  const [vistaNaBarra, setVistaNaBarra] = useState<MobileTab>(activeMobileView);
  useEffect(() => { setVistaNaBarra(activeMobileView); }, [activeMobileView]);
  // Ao trocar de separador, o ecrã novo aparece com um fade curto (160 ms, só opacidade: nada muda de sítio nem conta como
  // salto). Sem animação com «reduzir movimento» ligado ou no primeiro desenho.
  const vistaMovelRef = useRef<HTMLDivElement>(null);
  const vistaAnteriorRef = useRef(activeMobileView);
  useLayoutEffect(() => {
    if (vistaAnteriorRef.current === activeMobileView) return;
    vistaAnteriorRef.current = activeMobileView;
    const el = vistaMovelRef.current;
    if (!el || typeof el.animate !== 'function') return;
    try { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch { /* sem matchMedia */ }
    el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 160, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }, [activeMobileView]);
  // Ecrã grande (computador) ou telemóvel: só um dos dois layouts é montado
  const [ecraGrande, setEcraGrande] = useState<boolean>(() => {
    try { return window.matchMedia('(min-width: 1024px)').matches; } catch { return false; }
  });
  useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia('(min-width: 1024px)'); } catch { return; }
    const mudar = () => setEcraGrande(mq.matches);
    mq.addEventListener?.('change', mudar);
    return () => mq.removeEventListener?.('change', mudar);
  }, []);
  // Favoritos: cópia no servidor para nunca se perderem (repõe se o browser os apagar)
  useEffect(() => { iniciarCopiaDados(); }, []);
  // No Perto é a própria vista que diz quando tem as primeiras paragens (PertoView)
  useEffect(() => { abertura(abaDoEndereco() !== 'perto'); }, []);
  // Contagem anónima de utilizadores (explicada na página de Privacidade, com opção de desligar)
  useEffect(() => { iniciarContagem(); }, []);

  const [pertoInitialDestination, setPertoInitialDestination] = useState<{ title: string; lat: number; lon: number } | null>(null);
  const [isNotFound, setIsNotFound] = useState<boolean>(false);
  // Páginas Sobre / Privacidade / Termos
  const [paginaInfo, setPaginaInfo] = useState<PaginaInfo | null>(null);
  const abrirPaginaInfo = useCallback((p: PaginaInfo) => {
    setPaginaInfo(p);
    setIsNotFound(false);
    setSelectedOccurrence(null);
    fecharJanelas();
    try { if (window.location.pathname !== `/${p}`) navegarHistorico({ pagina: p }, `/${p}`); } catch {}
    aplicarMetaRota(`/${p}`);
    window.scrollTo(0, 0);
  }, []);

  // Unified Favorites Hook
  const { favorites, totalCount: favoritesTotalCount } = useFavorites();

  // Real-time synchronization state
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Occurrences state - Zero fake data, strictly real reports from the community or verified feeds
  const [featuredOccurrences, setFeaturedOccurrences] = useState<Occurrence[]>([]);
  const [importantOccurrences, setImportantOccurrences] = useState<Occurrence[]>([]);
  const [recentOccurrences, setRecentOccurrences] = useState<Occurrence[]>([]);

  // IndexedDB Offline Storage & Network State
  const {
    isOffline,
    offlineCount,
    lastOfflineSync,
    saveReportsToCache,
    loadCachedReports,
  } = useOfflineReports();

  // Helper to distribute occurrences into recent, featured, and important lists
  const applyOccurrencesData = (reports: Occurrence[]) => {
    setRecentOccurrences(reports);
    const breaking = reports.filter(r => r.isBreaking || r.severity === 'Grave');
    if (breaking.length > 0) {
      setFeaturedOccurrences(breaking.slice(0, 5));
    } else {
      setFeaturedOccurrences(reports.slice(0, 3));
    }
    setImportantOccurrences(reports.slice(0, 5));
  };

  // Pre-load cached reports from IndexedDB on startup (instant display & offline guarantee)
  useEffect(() => {
    loadCachedReports().then((cached) => {
      if (cached && cached.length > 0) {
        setRecentOccurrences((prev) => {
          if (prev.length === 0) {
            applyOccurrencesData(cached);
            return cached;
          }
          return prev;
        });
      }
    });
  }, [loadCachedReports]);

  // When connection drops to offline, ensure local IndexedDB reports are populated
  useEffect(() => {
    if (isOffline) {
      loadCachedReports().then((cached) => {
        if (cached && cached.length > 0) {
          applyOccurrencesData(cached);
        }
      });
    }
  }, [isOffline, loadCachedReports]);

  // User Profile & Authentication state
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [isUserProfileModalOpen, setIsUserProfileModalOpen] = useState(false);

  // Selection & Modals state
  const [selectedOccurrence, setSelectedOccurrence] = useState<Occurrence | null>(null);

  // Perto no telemóvel: página presa (sem deslizar) para o cabeçalho ficar sempre à vista
  useEffect(() => {
    const prender = !ecraGrande && activeMobileView === 'perto' && !paginaInfo && !isNotFound && !selectedOccurrence;
    document.documentElement.classList.toggle('pagina-fixa', prender);
    if (prender) window.scrollTo(0, 0);
    return () => document.documentElement.classList.remove('pagina-fixa');
  }, [ecraGrande, activeMobileView, paginaInfo, isNotFound, selectedOccurrence]);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  // Link de recuperação da palavra-passe (?redefinir=...) enviado por email
  const [codigoRedefinir, setCodigoRedefinir] = useState<string | null>(null);
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const codigo = url.searchParams.get('redefinir');
      if (!codigo) return;
      setCodigoRedefinir(codigo);
      setIsLoginModalOpen(true);
      url.searchParams.delete('redefinir');
      window.history.replaceState(null, '', url.pathname + (url.search || '') + url.hash);
    } catch {
      // sem URL válido, ignora
    }
  }, []);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);
  // parou.pt/?documento=… abre o painel no documento pedido (o painel só aparece à administração)
  const [isEstatisticasOpen, setIsEstatisticasOpen] = useState(() => new URLSearchParams(window.location.search).has('documento'));
  // Boas-vindas em carrossel: só a quem abre a PAROU pela primeira vez (ver utils/bemVindo.ts); o administrador vê-as quando quiser
  const [bemVindo, setBemVindo] = useState<{ demo: boolean; passo: number } | null>(null);
  const [festaDepoisDasBoasVindas, setFestaDepoisDasBoasVindas] = useState(false);
  useEffect(() => {
    // Demonstração de administração a meio de uma mudança de idioma: continua onde estava
    const passoDemo = BEM_VINDO_DEMO_AO_ABRIR;
    if (passoDemo !== null) {
      const id = setTimeout(() => setBemVindo({ demo: true, passo: passoDemo }), 250);
      return () => clearTimeout(id);
    }
    if (!BEM_VINDO_AO_ABRIR.mostrar) return;
    const passo = BEM_VINDO_AO_ABRIR.passo;
    // Deixa o início aparecer primeiro; ao retomar depois de mudar de idioma abre quase logo
    const id = setTimeout(() => setBemVindo({ demo: false, passo }), passo > 0 ? 250 : 900);
    return () => clearTimeout(id);
  }, []);
  // Natal, Ano Novo, Páscoa…: janela, ícone no topo e pontos de prenda, ligados e desligados pela data (utils/festas.ts)
  const festa = useFesta(Boolean(bemVindo) || (BEM_VINDO_AO_ABRIR.mostrar && !festaDepoisDasBoasVindas));
  const [conversasPorRever, setConversasPorRever] = useState(0);
  const [isPublicSourcesModalOpen, setIsPublicSourcesModalOpen] = useState(false);
  const [complaintsList, setComplaintsList] = useState<Complaint[]>([]);

  // Notifications state
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(getStoredNotificationPreferences());
  const [activeNotificationToast, setActiveNotificationToast] = useState<NotificationLogItem | null>(null);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const knownReportIdsRef = useRef<Set<string>>(new Set());
  const isFirstLoadRef = useRef<boolean>(true);
  const notificationPrefsRef = useRef<NotificationPreferences>(notificationPrefs);

  useEffect(() => {
    notificationPrefsRef.current = notificationPrefs;
  }, [notificationPrefs]);

  // Notificações push: ao abrir a app, confirma ao servidor a subscrição e os distritos
  // (se o servidor perdeu os dados ou mudou de chaves, volta a subscrever sozinho)
  useEffect(() => {
    const t = setTimeout(() => {
      const p = getStoredNotificationPreferences();
      if (p.enabled) void sincronizarPush(p);
    }, 6000);
    // Guardar ou tirar uma linha muda os avisos que chegam (avisos por linha)
    const parar = vigiarLinhasGuardadas();
    return () => { clearTimeout(t); parar(); };
  }, []);

  // Filters state - strictly initialized to 'Todas' (no district pre-selected)
  const [selectedDistrictOnMap, setSelectedDistrictOnMap] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [isMobileFilterModalOpen, setIsMobileFilterModalOpen] = useState(false);

  // No Perto (separador por omissão) não se descarrega a lista da comunidade no arranque (~461 KB).
  // Liga-se ao abrir reports/mapa/reclamações/comunidade/alertas, ou depois do primeiro ecrã (idle) para os avisos.
  const [comunidadeIdle, setComunidadeIdle] = useState(false);
  useEffect(() => {
    let cancelado = false;
    const ligar = () => { if (!cancelado) setComunidadeIdle(true); };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(ligar, { timeout: 2500 });
      return () => { cancelado = true; (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id); };
    }
    const t = window.setTimeout(ligar, 1200);
    return () => { cancelado = true; window.clearTimeout(t); };
  }, []);

  const precisaOcorrencias = comunidadeIdle
    || activeNavTab === 'reports' || activeNavTab === 'mapa' || activeNavTab === 'comunidade' || activeNavTab === 'alertas'
    || activeMobileView === 'reports' || activeMobileView === 'mapa' || activeMobileView === 'comunidade' || activeMobileView === 'alertas'
    || Boolean(selectedOccurrence);
  const precisaReclamacoes = eAdmin() && (
    activeNavTab === 'reclamacoes' || activeMobileView === 'reclamacoes' || isAdminModalOpen
  );
  const precisaLinhas = activeNavTab === 'reports' || activeNavTab === 'horarios' || activeNavTab === 'mapa'
    || activeMobileView === 'reports' || activeMobileView === 'horarios' || activeMobileView === 'mapa' || activeMobileView === 'filtros'
    || isMobileFilterModalOpen;

  // Sincronização em direto com o servidor da PAROU (ocorrências da comunidade)
  useEffect(() => {
    if (!precisaOcorrencias) return;
    // 3. Ocorrências da comunidade: o servidor avisa quando há novidades (de 30 em 30 s, só com o ecrã visível)
    const unsubscribeReports = subscribeReports(
      (liveReports) => {
        if (liveReports && liveReports.length > 0) {
          // Monitor for incoming occurrences to trigger notifications
          if (isFirstLoadRef.current) {
            liveReports.forEach((r) => knownReportIdsRef.current.add(r.id));
            isFirstLoadRef.current = false;
          } else {
            liveReports.forEach(async (report) => {
              if (!knownReportIdsRef.current.has(report.id)) {
                knownReportIdsRef.current.add(report.id);
                const logItem = await dispatchOccurrenceNotification(report, notificationPrefsRef.current);
                if (logItem) {
                  setActiveNotificationToast(logItem);
                  setUnreadNotificationsCount((prev) => prev + 1);
                }
              }
            });
          }

          applyOccurrencesData(liveReports);

          // Persist latest reports into IndexedDB for offline resilience
          saveReportsToCache(liveReports);
        } else {
          // Sem ocorrências do servidor: se estiver sem rede mantém a cópia local
          if (!isOffline) {
            setRecentOccurrences([]);
            setFeaturedOccurrences([]);
            setImportantOccurrences([]);
          }
        }
        setLastUpdated(new Date());
        setIsSyncing(false);
      },
      (err) => {
        console.warn('Sincronização das ocorrências indisponível (a usar a cópia local):', err);
        setIsSyncing(false);
        loadCachedReports().then((cached) => {
          if (cached && cached.length > 0) {
            applyOccurrencesData(cached);
          }
        });
      }
    );
    return () => { unsubscribeReports(); };
  }, [precisaOcorrencias]);

  // 3.1 Reclamações para a moderação (só no modo de administração, e só no separador/janela certos)
  useEffect(() => {
    if (!precisaReclamacoes) return;
    const unsubscribeComplaints = subscribeComplaints(
      (liveComplaints) => {
        setComplaintsList(liveComplaints);
      },
      (err) => {
        console.warn('Sincronização das reclamações indisponível:', err);
      }
    );
    return () => { unsubscribeComplaints(); };
  }, [precisaReclamacoes]);

  // 4. Sessão iniciada e perfil de reputação (pontos e distintivo)
  useEffect(() => {
    let profileUnsub: (() => void) | null = null;
    const authUnsub = observarSessao((utilizador) => {
      if (utilizador) {
        setCurrentUserProfile(utilizador);
        if (profileUnsub) profileUnsub();
        profileUnsub = subscribeUserProfile(utilizador.userId, (updatedProfile) => {
          if (updatedProfile) setCurrentUserProfile(updatedProfile);
        });
      } else {
        if (profileUnsub) { profileUnsub(); profileUnsub = null; }
        setCurrentUserProfile(null);
      }
    });
    return () => {
      authUnsub();
      if (profileUnsub) profileUnsub();
    };
  }, []);

  // Handle filter changes across all 7 dimensions
  const handleFilterChange = useCallback(<K extends keyof FilterState>(key: K, value: FilterState[K]) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'distrito') {
        next.distrito = value as string;
        next.concelho = 'Todos';
        if (value !== 'Todos' && CIDADES_OPTIONS.includes(value as string)) {
          next.cidade = value as string;
        }
        setSelectedDistrictOnMap(value === 'Todos' ? null : (value as string));
      }
      if (key === 'cidade') {
        setSelectedDistrictOnMap(value === 'Todas' ? null : (value as string));
      }
      return next;
    });
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    setSelectedDistrictOnMap(null);
  }, []);

  const handleDistrictSelectFromMap = (districtName: string | null) => {
    setSelectedDistrictOnMap(districtName);
    setFilters((prev) => ({
      ...prev,
      distrito: districtName || 'Todos',
      cidade: districtName || 'Todas',
      concelho: 'Todos',
    }));
  };

  // Filter recent occurrences list with unified 7-dimensional matcher
  const filteredRecentOccurrences = useMemo(() => {
    // Só as atuais (últimas 24 h, não resolvidas)
    const limite = Date.now() - 24 * 3600_000;
    return recentOccurrences.filter((item) =>
      item.status !== 'Resolvida' && item.status !== 'Ocultada' && (item.timestamp || 0) >= limite && matchOccurrence(item, filters),
    );
  }, [recentOccurrences, filters]);

  // Unified occurrences list for the dedicated Reports page
  const allReportsList = useMemo(() => {
    const map = new Map<string, Occurrence>();
    featuredOccurrences.forEach((o) => map.set(o.id, o));
    importantOccurrences.forEach((o) => map.set(o.id, o));
    recentOccurrences.forEach((o) => map.set(o.id, o));
    return Array.from(map.values());
  }, [featuredOccurrences, importantOccurrences, recentOccurrences]);

  // O que se mostra no Mapa e nos contadores: só ocorrências atuais (últimas 24 h e não
  // resolvidas). Uma greve de ontem ou um acidente já resolvido não interessam a ninguém.
  const ocorrenciasAtuais = useMemo(() => {
    const limite = Date.now() - 24 * 3600_000;
    return allReportsList.filter((o) =>
      o && o.status !== 'Resolvida' && o.status !== 'Ocultada' && (o.timestamp || 0) >= limite,
    );
  }, [allReportsList]);

  // Incêndios, avisos e perturbações atuais (com posição) para o Mapa
  const camadasMapa = usePontosMapa(activeNavTab === 'mapa' || activeMobileView === 'mapa');

  // Dynamic real-time district counts computed directly from community reports
  const districtCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    ocorrenciasAtuais.forEach((report) => {
      if (report.district) {
        const key = report.district.trim().toLowerCase();
        counts[key] = (counts[key] || 0) + 1;
      }
    });
    return counts;
  }, [ocorrenciasAtuais]);

  // Real-time automatic statistics counters (só o que está a acontecer agora)
  const pontosMapa = camadasMapa?.pontos || [];
  const totalAlertsCount = ocorrenciasAtuais.length + pontosMapa.length;
  const severeCount = useMemo(
    () => ocorrenciasAtuais.filter((r) => r.severity === 'Grave' || r.type === 'CORTE').length + pontosMapa.filter((p) => p.gravidade === 'Grave').length,
    [ocorrenciasAtuais, pontosMapa],
  );
  const districtsWithAlertsCount = useMemo(() => Object.keys(districtCounts).length, [districtCounts]);
  const verifiedCount = useMemo(() => ocorrenciasAtuais.filter((r) => r.isCommunityVerified).length, [ocorrenciasAtuais]);
  const publicReportsCount = useMemo(() => ocorrenciasAtuais.filter((r) => !!r.sourceName || !!r.sourceType).length + pontosMapa.length, [ocorrenciasAtuais, pontosMapa]);

  // Synchronized counts matching the 7 active filters for both Reports & Transportes
  const matchingReportsCount = useMemo(() => {
    return ocorrenciasAtuais.filter((item) => matchOccurrence(item, filters)).length;
  }, [ocorrenciasAtuais, filters]);

  const [matchingTransitCount, setMatchingTransitCount] = useState<number>(0);

  useEffect(() => {
    if (!precisaLinhas) return;
    fetchTransitLines(filters).then((lines) => {
      setMatchingTransitCount(lines.length);
    }).catch(() => {
      setMatchingTransitCount(0);
    });
  }, [filters, precisaLinhas]);

  // Pending moderation items count (anti-spam and community flags)
  const pendingModerationCount = useMemo(() => {
    const reportsFlagged = allReportsList.filter(
      (r) => (r.reportsCount && r.reportsCount > 0) || r.status === 'Em análise'
    ).length;
    const complaintsFlagged = complaintsList.filter(
      (c) => (c.reportsCount && c.reportsCount > 0) || c.status === 'Em análise'
    ).length;
    return reportsFlagged + complaintsFlagged + conversasPorRever;
  }, [allReportsList, complaintsList, conversasPorRever]);

  // Administração: quantas conversas da Comunidade esperam decisão (atualiza de 3 em 3 minutos)
  const souAdmin = eAdmin() || Boolean(currentUserProfile?.admin);
  useEffect(() => {
    if (!souAdmin) { setConversasPorRever(0); return; }
    let ativo = true;
    const ler = () => {
      filaDeModeracao().then((l) => { if (ativo) setConversasPorRever(l.filter((i) => i.estado !== 'oculta' || i.denuncias > 0).length); }).catch(() => {});
    };
    ler();
    const t = setInterval(ler, 3 * 60_000);
    return () => { ativo = false; clearInterval(t); };
  }, [souAdmin]);

  // User personal reports for profile history
  const userPersonalReports = useMemo(() => {
    if (!currentUserProfile) return [];
    return allReportsList.filter((r) => r.authorId === currentUserProfile.userId);
  }, [allReportsList, currentUserProfile]);

  // Identificador de voto: a conta, ou um id deste telemóvel
  const voterId = useMemo(() => getVoterId(currentUserProfile?.userId), [currentUserProfile]);

  // Related occurrences for the selected report detail page
  const relatedOccurrences = useMemo(() => {
    if (!selectedOccurrence) return [];
    return allReportsList.filter(
      (r) => r.id !== selectedOccurrence.id && (r.district === selectedOccurrence.district || r.type === selectedOccurrence.type)
    );
  }, [allReportsList, selectedOccurrence]);

  // Momento em que o detalhe foi fechado (o endereço ainda pode demorar uns milissegundos a mudar)
  const fechouDetalheEm = useRef(0);
  const selecionadaRef = useRef<Occurrence | null>(null);
  selecionadaRef.current = selectedOccurrence;
  const ocorrenciasRef = useRef<Occurrence[]>([]);
  ocorrenciasRef.current = allReportsList;

  // Deep linking: restore selected report from URL query parameter ?reportId=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reportIdParam = params.get('reportId');
    if (reportIdParam && allReportsList.length > 0 && !selectedOccurrence && Date.now() - fechouDetalheEm.current > 2000) {
      const found = allReportsList.find((r) => r.id === reportIdParam);
      if (found) {
        setSelectedOccurrence(found);
      } else {
        fetchReportById(reportIdParam).then((rep) => {
          if (rep) setSelectedOccurrence(rep);
        });
      }
    }
  }, [allReportsList]);

  // Keep open selected occurrence synchronized with real-time updates
  useEffect(() => {
    if (selectedOccurrence) {
      const updated = allReportsList.find((r) => r.id === selectedOccurrence.id);
      if (updated && (
        updated.confirmationsCount !== selectedOccurrence.confirmationsCount ||
        updated.unconfirmedCount !== selectedOccurrence.unconfirmedCount ||
        updated.status !== selectedOccurrence.status ||
        updated.upvotes !== selectedOccurrence.upvotes
      )) {
        setSelectedOccurrence(updated);
      }
    }
  }, [allReportsList, selectedOccurrence]);

  // Selection handler updating the URL for sharable links
  const abrirDetalhe = (occ: Occurrence, fecharAbertas: boolean) => {
    if (fecharAbertas) fecharJanelas(); // uma janela aberta por cima fecha-se; a ocorrência ocupa o lugar dela
    setSelectedOccurrence(occ);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('reportId', occ.id);
      navegarHistorico({ parouDetalhe: true }, url.toString());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // safe fallback
    }
  };

  const handleSelectOccurrence = (occ: Occurrence) => abrirDetalhe(occ, true);

  // Fecha o detalhe de uma ocorrência. Se ele foi aberto aqui dentro, volta uma entrada atrás no histórico
  // (assim o "voltar" do telemóvel não o reabre); se veio de uma ligação direta, só limpa o endereço.
  const fecharDetalhe = useCallback(() => {
    fechouDetalheEm.current = Date.now();
    setSelectedOccurrence(null);
    try {
      const st = window.history.state as { parouDetalhe?: boolean; parou?: number } | null;
      if (st && st.parouDetalhe && !st.parou) {
        window.history.back();
        return;
      }
      const url = new URL(window.location.href);
      if (url.searchParams.has('reportId')) {
        url.searchParams.delete('reportId');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // safe fallback
    }
  }, []);
  const handleBackFromReportDetail = fecharDetalhe;

  // Handle new report submission
  const handleAddNewReport = async (newReport: Occurrence) => {
    setIsSyncing(true);
    try {
      const newId = await createReport(newReport);
      const savedReport: Occurrence = {
        ...newReport,
        id: newId || newReport.id,
      };
      setLastUpdated(new Date());
      setIsSyncing(false);
      // Show newly created report detail page (a janela de reportar fica aberta a mostrar a confirmação)
      abrirDetalhe(savedReport, false);
    } catch (err) {
      setIsSyncing(false);
      console.error('Error saving report:', err);
      throw err;
    }
  };

  // Handle community confirmation and unconfirmation voting
  const handleVoteOccurrence = async (id: string, action: 'confirm' | 'unconfirm') => {
    setIsSyncing(true);
    try {
      await voteOccurrence(id, action, voterId, currentUserProfile?.userId);
      setLastUpdated(new Date());
      setIsSyncing(false);
    } catch (err) {
      setIsSyncing(false);
      console.error('Error voting on occurrence:', err);
    }
  };

  // Backward compatible upvote confirmation
  const handleConfirmOccurrence = async (id: string) => {
    await handleVoteOccurrence(id, 'confirm');
  };

  // Handle status update
  const handleUpdateReportStatus = async (id: string, newStatus: 'Ativa' | 'Em resolução' | 'Resolvida') => {
    setIsSyncing(true);
    try {
      await updateReport(id, { status: newStatus });
      setLastUpdated(new Date());
      setIsSyncing(false);
    } catch (err) {
      setIsSyncing(false);
      console.error('Error updating report status:', err);
    }
  };

  // Sync tab navigation and update canonical clean URL & Document Title
  const handleTabSelect = useCallback((tab: 'mapa' | 'reports' | 'perto' | 'horarios' | 'favoritos' | 'catalogo' | 'reclamacoes' | 'comunidade' | 'alertas' | 'coverage') => {
    // Ao mudar de separador fecha-se tudo o que estava aberto por cima (janelas e o detalhe de uma ocorrência)
    fecharJanelas();
    fechouDetalheEm.current = Date.now();
    setSelectedOccurrence(null);
    setIsNotFound(false);
    setPaginaInfo(null);
    setActiveNavTab(tab);
    const vista: MobileTab = (tab === 'coverage' ? 'catalogo'
      : (['reports', 'perto', 'horarios', 'favoritos', 'alertas', 'catalogo', 'reclamacoes', 'comunidade'] as string[]).includes(tab) ? tab : 'mapa') as MobileTab;
    setVistaNaBarra(vista);
    startTransition(() => setActiveMobileView(vista));

    const pathMap: Record<string, string> = {
      perto: '/',
      mapa: '/mapa',
      reports: '/ocorrencias',
      horarios: '/transportes',
      favoritos: '/favoritos',
      catalogo: '/catalogo',
      reclamacoes: '/reclamacoes',
      comunidade: '/comunidade',
      alertas: '/alertas',
      coverage: '/cobertura',
    };
    const newPath = pathMap[tab] || '/';
    try {
      if (typeof window !== 'undefined' && (window.location.pathname !== newPath || window.location.search.includes('reportId='))) {
        const estavaNaComunidade = window.location.pathname.startsWith('/comunidade');
        navegarHistorico({ tab }, newPath);
        // Já estava numa conversa da comunidade: avisa a vista para voltar à lista
        if (tab === 'comunidade' && estavaNaComunidade) window.dispatchEvent(new PopStateEvent('popstate'));
      }
    } catch {
      // Cross-origin iframe fallback
    }

    const titlesMap: Record<string, string> = {
      perto: 'Transportes Perto de Mim — Radar em Tempo Real | PAROU',
      mapa: 'PAROU — Transportes, Atrasos, Greves e Ocorrências em Portugal',
      reports: 'Ocorrências e Perturbações em Direto em Portugal | PAROU',
      horarios: 'Transportes em Portugal — Linhas e Horários em Direto | PAROU',
      favoritos: 'Os Meus Favoritos — Transportes e Paragens | PAROU',
      catalogo: 'Catálogo Nacional de Operadores de Transporte | PAROU',
      reclamacoes: 'Portal de Reclamações de Transportes em Portugal | PAROU',
      comunidade: 'Comunidade PAROU — perguntas, queixas e elogios sobre transportes',
      alertas: 'Alertas e notícias — Greves, Tempo, Trânsito e Feriados | PAROU',
      coverage: 'Catálogo de Feeds & Cobertura Nacional de Transportes | PAROU',
    };
    if (titlesMap[tab]) {
      document.title = titlesMap[tab];
    }
    // Título, descrição e canónico iguais aos que o servidor dá para este endereço
    aplicarMetaRota(newPath);
  }, []);

  // Resolve initial route from browser URL for clean indexing and direct navigation
  const resolveRouteFromPath = useCallback(() => {
    if (typeof window === 'undefined') return;
    const pathname = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    setIsNotFound(false);
    setPaginaInfo(null);

    if (pathname === '/' || pathname === '' || pathname === '/perto') {
      setActiveNavTab('perto');
      setActiveMobileView('perto');
      document.title = 'Transportes Perto de Mim — Radar em Tempo Real | PAROU';
    } else if (pathname === '/mapa') {
      setActiveNavTab('mapa');
      setActiveMobileView('mapa');
      document.title = 'PAROU — Transportes, Atrasos, Greves e Ocorrências em Portugal';
    } else if (pathname === '/transportes' || pathname === '/horarios') {
      setActiveNavTab('horarios');
      setActiveMobileView('horarios');
      document.title = 'Transportes em Portugal — Linhas e Horários em Direto | PAROU';
    } else if (pathname === '/ocorrencias' || pathname === '/reports') {
      setActiveNavTab('reports');
      setActiveMobileView('reports');
      document.title = 'Ocorrências e Perturbações em Direto em Portugal | PAROU';
    } else if (pathname === '/atrasos') {
      setActiveNavTab('reports');
      setActiveMobileView('reports');
      handleFilterChange('categoria', 'Atrasos');
      document.title = 'Atrasos de Transportes e Trânsito em Portugal | PAROU';
    } else if (pathname === '/greves') {
      setActiveNavTab('reports');
      setActiveMobileView('reports');
      handleFilterChange('categoria', 'Greve');
      document.title = 'Greves nos Transportes em Portugal — CP, Metro, Carris | PAROU';
    } else if (pathname === '/acidentes') {
      setActiveNavTab('reports');
      setActiveMobileView('reports');
      handleFilterChange('categoria', 'Acidente');
      document.title = 'Acidentes de Trânsito em Portugal — Vias Condicionadas | PAROU';
    } else if (pathname === '/avarias') {
      setActiveNavTab('reports');
      setActiveMobileView('reports');
      handleFilterChange('categoria', 'Avaria');
      document.title = 'Avarias Técnicas nos Transportes em Portugal | PAROU';
    } else if (pathname === '/cortes' || pathname === '/interrupcoes') {
      setActiveNavTab('reports');
      setActiveMobileView('reports');
      handleFilterChange('categoria', 'Corte');
      document.title = 'Cortes de Trânsito e Interrupções em Portugal | PAROU';
    } else if (pathname === '/catalogo') {
      setActiveNavTab('catalogo');
      setActiveMobileView('catalogo');
      document.title = 'Catálogo Nacional de Operadores de Transporte | PAROU';
    } else if (pathname === '/perto') {
      setActiveNavTab('perto');
      setActiveMobileView('perto');
      document.title = 'Transportes Perto de Mim — Radar em Tempo Real | PAROU';
    } else if (pathname === '/favoritos') {
      setActiveNavTab('favoritos');
      setActiveMobileView('favoritos');
      document.title = 'Os Meus Favoritos — Transportes e Paragens | PAROU';
    } else if (pathname === '/reclamacoes') {
      setActiveNavTab('reclamacoes');
      setActiveMobileView('reclamacoes');
      document.title = 'Portal de Reclamações de Transportes em Portugal | PAROU';
    } else if (pathname === '/comunidade' || /^\/comunidade\/pub-[a-z0-9]{1,12}-[a-f0-9]{10}$/.test(pathname)) {
      setActiveNavTab('comunidade');
      setActiveMobileView('comunidade');
      document.title = 'Comunidade PAROU — perguntas, queixas e elogios sobre transportes';
    } else if (pathname === '/alertas') {
      setActiveNavTab('alertas');
      setActiveMobileView('alertas');
      document.title = 'Alertas e notícias — Greves, Tempo, Trânsito e Feriados | PAROU';
    } else if (pathname === '/coverage' || pathname === '/cobertura') {
      setActiveNavTab('coverage');
      setActiveMobileView('catalogo');
      document.title = 'Catálogo de Feeds & Cobertura Nacional de Transportes | PAROU';
    } else if (pathname === '/sobre' || pathname === '/privacidade' || pathname === '/termos' || pathname === '/contactar' || pathname === '/apagar-conta') {
      setPaginaInfo(pathname.slice(1) as PaginaInfo);
      document.title = pathname === '/sobre' ? 'Sobre a PAROU' : pathname === '/privacidade' ? 'Política de privacidade | PAROU' : pathname === '/contactar' ? 'Contactar | PAROU' : pathname === '/apagar-conta' ? 'Apagar a conta PAROU' : 'Termos de utilização | PAROU';
      return;
    } else if (pathname === '/404') {
      setIsNotFound(true);
      document.title = 'Página Não Encontrada (404) | PAROU';
    } else {
      setIsNotFound(true);
      document.title = 'Página Não Encontrada (404) | PAROU';
    }

    aplicarMetaRota(pathname);
  }, [handleFilterChange]);

  // Só resolve a rota no arranque e nos eventos reais de navegação do browser (antes da primeira pintura, para não haver saltos)
  useLayoutEffect(() => {
    resolveRouteFromPath();
    const handlePopState = () => {
      resolveRouteFromPath();
      // O detalhe de uma ocorrência acompanha o endereço (?reportId=…): o "voltar" fecha-o e o "avançar" reabre-o
      const id = new URLSearchParams(window.location.search).get('reportId');
      if (!id) {
        if (selecionadaRef.current) setSelectedOccurrence(null);
      } else if (selecionadaRef.current?.id !== id) {
        const achada = ocorrenciasRef.current.find((r) => r.id === id);
        if (achada) setSelectedOccurrence(achada);
        else fetchReportById(id).then((rep) => { if (rep) setSelectedOccurrence(rep); }).catch(() => {});
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [resolveRouteFromPath]);

  return (
    <div className="app-raiz min-h-dvh bg-[var(--d6-page)] text-[var(--d6-ink)] flex flex-col antialiased w-full max-w-full overflow-x-clip">
      {/* Top Background Loading Banner */}
      <TopLoadingBanner />
      <AvisoSemRede />
      <ConviteInstalar />
      <ConviteAvisosLinha />

      {/* Top Bar Navigation (includes mobile-accessible Reclamações e Favoritos) */}
      <Header
        activeTab={activeNavTab}
        onTabChange={handleTabSelect}
        searchQuery={filters.searchQuery}
        onSearchChange={(q) => handleFilterChange('searchQuery', q)}
        onOpenReportModal={() => setIsReportModalOpen(true)}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
        festa={festa.festa}
        onAbrirFesta={festa.abrir}
        currentUser={currentUserProfile}
        onOpenUserProfileModal={() => setIsUserProfileModalOpen(true)}
        onOpenAdminModal={() => setIsAdminModalOpen(true)}
        onOpenWhatsApp={() => setIsWhatsAppOpen(true)}
        onOpenEstatisticas={() => setIsEstatisticasOpen(true)}
        onOpenBemVindo={() => setBemVindo({ demo: true, passo: 0 })}
        pendingModerationCount={pendingModerationCount}
        onOpenPublicSourcesModal={() => setIsPublicSourcesModalOpen(true)}
        publicReportsCount={publicReportsCount}
        onOpenFiltersModal={() => setIsMobileFilterModalOpen(true)}
        activeFiltersCount={countActiveFilters(filters)}
        favoritesCount={favoritesTotalCount}
        onOpenNotificationModal={() => {
          setIsNotificationModalOpen(true);
          setUnreadNotificationsCount(0);
        }}
        isNotificationActive={notificationPrefs.enabled}
        unreadNotificationsCount={unreadNotificationsCount}
      />

      {/* Main Content Area */}
      <main className={`flex-1 w-full mx-auto overflow-x-clip ${activeNavTab === 'perto' ? 'p-0 max-w-none' : 'max-w-[1600px] px-3 sm:px-6 lg:px-8 py-3 sm:py-6 min-h-[100dvh]'}`}>
        {/* Título da página (só para leitores de ecrã e motores de pesquisa) nos separadores que não têm título visível;
            os restantes (Notícias, Comunidade, Favoritos, Catálogo, Cobertura, Reclamações, páginas informativas e detalhe) já têm o seu h1 */}
        {!isNotFound && !paginaInfo && !selectedOccurrence && (activeNavTab === 'perto' || activeNavTab === 'horarios' || activeNavTab === 'mapa') && <h1 className="sr-only">
          {/* o mesmo h1 que o HTML do servidor tinha (o Google lê a página depois de a app arrancar) */}
          {t(activeNavTab === 'perto' ? 'PAROU — autocarros, metro e comboios em tempo real perto de ti' : activeNavTab === 'horarios' ? 'Horários de autocarros, metro e comboios em Portugal' : 'Alertas nos transportes: greves, mau tempo e perturbações')}
        </h1>}
        {ecraGrande && activeNavTab === 'mapa' && activeMobileView === 'mapa' && !selectedOccurrence && !isNotFound && (
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-[28px] leading-none font-bold tracking-tight text-[var(--d6-ink)]">{t('Alertas')}</h2>
            <AbasAlertas ativa="mapa" onMudar={() => handleTabSelect('alertas')} />
          </div>
        )}

        {isNotFound ? (
          <NotFoundView
            onNavigateHome={() => handleTabSelect('perto')}
            onNavigateTab={handleTabSelect}
          />
        ) : paginaInfo ? (
          <PaginaInformativa pagina={paginaInfo} onVoltar={() => handleTabSelect('perto')} onAbrir={abrirPaginaInfo} />
        ) : selectedOccurrence ? (
          /* Dedicated Report Detail Page with real community data */
          <ReportDetailPage
            occurrence={selectedOccurrence}
            onBack={handleBackFromReportDetail}
            voterId={voterId}
            onVote={handleVoteOccurrence}
            onSelectOccurrence={handleSelectOccurrence}
            relatedOccurrences={relatedOccurrences}
          />
        ) : (
          <>
            {/* Desktop View Routing (só no ecrã grande: assim o Perto, os mapas e os pedidos
                não ficam duplicados escondidos no telemóvel) */}
            {ecraGrande && (
            <div className="hidden lg:block">
          {activeNavTab === 'reports' ? (
            /* Dedicated Reports Page on Desktop */
            <div className="max-w-6xl mx-auto py-2">
              <ReportsView
                occurrences={ocorrenciasAtuais}
                onSelectOccurrence={handleSelectOccurrence}
                onOpenReportModal={() => setIsReportModalOpen(true)}
                lastUpdated={lastUpdated}
                filters={filters}
                onFilterChange={handleFilterChange}
                onResetFilters={handleResetFilters}
                transitCount={matchingTransitCount}
                onViewTransit={() => handleTabSelect('horarios')}
                onViewAlerts={() => handleTabSelect('alertas')}
                onViewNearby={() => handleTabSelect('perto')}
              />
            </div>
          ) : activeNavTab === 'perto' ? (
            <div className="w-full h-[calc(100vh-3.5rem)]">
              <PertoView
                initialDestination={pertoInitialDestination}
                onClearInitialDestination={() => setPertoInitialDestination(null)}
                onSelectLineInSchedules={(lineCode) => {
                  handleFilterChange('linha', lineCode);
                  handleTabSelect('horarios');
                }}
                onAbrirFavoritos={() => handleTabSelect('favoritos')}
                totalFavoritos={favoritesTotalCount}
                onAbrirPrivacidade={() => abrirPaginaInfo('privacidade')}
                onAbrirAlertas={() => handleTabSelect('alertas')}
              />
            </div>
          ) : activeNavTab === 'horarios' ? (
            <div className="max-w-5xl mx-auto py-2">
              <ProtecaoErros><React.Suspense fallback={<div className="p-4 space-y-3"><div className="parou-esqueleto h-10 w-2/3" /><div className="parou-esqueleto h-24" /><div className="parou-esqueleto h-24" /></div>}><HorariosView 
                filters={filters}
                onFilterChange={handleFilterChange}
                onResetFilters={handleResetFilters}
                matchingReportsCount={matchingReportsCount}
                onViewReports={() => handleTabSelect('reports')}
                onOpenCatalog={() => handleTabSelect('catalogo')}
              /></React.Suspense></ProtecaoErros>
            </div>
          ) : activeNavTab === 'favoritos' ? (
            <div className="w-full mx-auto py-2">
              <FavoritosView
                onVoltar={() => handleTabSelect('perto')}
                onOpenLoginModal={() => setIsLoginModalOpen(true)}
                onNavigateToPertoWithDestination={(dest) => {
                  setPertoInitialDestination(dest);
                  handleTabSelect('perto');
                }}
                onNavigateToHorariosLine={(lineCode, opName) => {
                  handleFilterChange('linha', lineCode);
                  if (opName) handleFilterChange('operador', opName);
                  handleTabSelect('horarios');
                }}
                onNavigateToMap={() => handleTabSelect('mapa')}
              />
            </div>
          ) : activeNavTab === 'catalogo' ? (
            <div className="max-w-6xl mx-auto py-2">
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><NationalTransitCatalogView
                onBackToMap={() => handleTabSelect('mapa')}
                onSelectOperatorForReports={(opName) => {
                  handleFilterChange('operador', opName);
                  handleTabSelect('reports');
                }}
              /></React.Suspense></ProtecaoErros>
            </div>
          ) : activeNavTab === 'reclamacoes' ? (
            <div className="max-w-5xl mx-auto py-2">
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><ReclamacoesView
                currentUser={currentUserProfile}
                onOpenLoginModal={() => setIsLoginModalOpen(true)}
              /></React.Suspense></ProtecaoErros>
            </div>
          ) : activeNavTab === 'comunidade' ? (
            <div className="py-2">
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><ComunidadeView
                currentUser={currentUserProfile}
                onOpenLoginModal={() => setIsLoginModalOpen(true)}
                minhasOcorrencias={userPersonalReports}
                onAbrirOcorrencia={handleSelectOccurrence}
                onNovaOcorrencia={() => setIsReportModalOpen(true)}
              /></React.Suspense></ProtecaoErros>
            </div>
          ) : activeNavTab === 'alertas' ? (
            <div className="w-full mx-auto py-2">
              <ProtecaoErros><React.Suspense fallback={<div className="p-4 space-y-3"><div className="parou-esqueleto h-10 w-2/3" /><div className="parou-esqueleto h-24" /><div className="parou-esqueleto h-24" /></div>}><AlertasView
                ocorrenciasComunidade={ocorrenciasAtuais}
                onAbrirOcorrencia={handleSelectOccurrence}
                onVerMapa={() => handleTabSelect('mapa')}
                onAvisosLigados={(p) => setNotificationPrefs(p)}
              /></React.Suspense></ProtecaoErros>
            </div>
          ) : activeNavTab === 'coverage' ? (
            <div className="w-full mx-auto py-2">
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><CoverageView onBackToMap={() => handleTabSelect('mapa')} /></React.Suspense></ProtecaoErros>
            </div>
          ) : (
            /* Standard 3-Column Homepage with dynamic PortugalMap in the center */
            <div className="grid grid-cols-12 gap-5 items-start w-full">
              {/* Left Column: Hero Breaking Alert & Important Occurrences List */}
              <section className="col-span-12 lg:col-span-4 xl:col-span-4 2xl:col-span-3 space-y-5 min-w-0">
                <FeaturedOccurrence
                  occurrences={featuredOccurrences.filter(eOcorrenciaAtual)}
                  onSelectOccurrence={handleSelectOccurrence}
                />

                <ImportantOccurrencesList
                  occurrences={importantOccurrences.filter(eOcorrenciaAtual)}
                  onSelectOccurrence={handleSelectOccurrence}
                  onViewAll={() => handleTabSelect('reports')}
                />
                <BotaoWhatsApp variante="cartao" />
              </section>

              {/* Central Column: Interactive Portugal Map with live counts */}
              <section className="col-span-12 lg:col-span-4 xl:col-span-4 2xl:col-span-5 flex flex-col space-y-5 min-w-0">
                <ProtecaoErros><React.Suspense fallback={<div className="h-[460px] sm:h-[520px] md:h-[580px] w-full rounded-[8px] parou-esqueleto" />}><PortugalMap
                  selectedDistrict={selectedDistrictOnMap}
                  onSelectDistrict={handleDistrictSelectFromMap}
                  districtCounts={districtCounts}
                  occurrences={ocorrenciasAtuais}
                  onSelectOccurrence={handleSelectOccurrence}
                  pontos={pontosMapa}
                  incendiosAtualizado={camadasMapa?.incendiosAtualizado}
                /></React.Suspense></ProtecaoErros>
              </section>

              {/* Right Column: Report CTA, Filters & Recent Occurrences Feed */}
              <section className="col-span-12 lg:col-span-4 xl:col-span-4 2xl:col-span-4 space-y-5 min-w-0">
                {/* Primary Action Button */}
                <button
                  onClick={() => setIsReportModalOpen(true)}
                  className="w-full h-12 rounded-[8px] brand-chamfer bg-[#FF6B1A] hover:brightness-105 active:scale-[0.99] text-[#111111] font-bold text-sm sm:text-base flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <AlertTriangle className="w-4 h-4 stroke-[2]" />
                  <span>{t('Reportar ocorrência')}</span>
                </button>

                {/* Quick Filters Panel */}
                <FiltersPanel
                  filters={filters}
                  onFilterChange={handleFilterChange}
                  onResetFilters={handleResetFilters}
                  reportsCount={matchingReportsCount}
                  transitCount={matchingTransitCount}
                />

                {/* Recent Occurrences Feed */}
                <RecentOccurrencesFeed
                  occurrences={filteredRecentOccurrences}
                  onSelectOccurrence={handleSelectOccurrence}
                  onViewAll={() => handleTabSelect('reports')}
                />
              </section>
            </div>
          )}
        </div>
            )}

        {/* Mobile View with Bottom Tab Navigation (Mapa, Alertas, Perto, Horários, Favoritos) */}
        {!ecraGrande && (
        <div ref={vistaMovelRef} className={`lg:hidden ${activeMobileView === 'perto' ? 'p-0 pb-16' : 'space-y-3.5 pb-28'}`}>
          {/* 1. Tab Mapa */}
          {activeMobileView === 'mapa' && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1">
                <h2 className="text-[28px] leading-none font-bold tracking-tight text-[var(--d6-ink)]">{t('Alertas')}</h2>
                <AbasAlertas ativa="mapa" onMudar={() => handleTabSelect('alertas')} />
              </div>
              <ProtecaoErros><React.Suspense fallback={<div className="h-[460px] sm:h-[520px] md:h-[580px] w-full rounded-[8px] parou-esqueleto" />}><PortugalMap
                selectedDistrict={selectedDistrictOnMap}
                onSelectDistrict={handleDistrictSelectFromMap}
                districtCounts={districtCounts}
                occurrences={ocorrenciasAtuais}
                onSelectOccurrence={handleSelectOccurrence}
                onReport={() => setIsReportModalOpen(true)}
                pontos={pontosMapa}
                incendiosAtualizado={camadasMapa?.incendiosAtualizado}
              /></React.Suspense></ProtecaoErros>

              {selectedDistrictOnMap ? (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-xs font-bold text-[#111111] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 stroke-[2] text-[#111111]" />
                      <span>Ocorrências em {selectedDistrictOnMap} ({filteredRecentOccurrences.length})</span>
                    </h3>
                    <button
                      onClick={() => handleDistrictSelectFromMap(null)}
                      className="text-xs text-[#5C5C5C] hover:text-[#111111] underline cursor-pointer"
                    >
                      {t('Ver todas')}
                    </button>
                  </div>

                  <RecentOccurrencesFeed
                    occurrences={filteredRecentOccurrences}
                    onSelectOccurrence={handleSelectOccurrence}
                    onViewAll={() => handleTabSelect('reports')}
                  />
                </div>
              ) : (
                <>
                  <FeaturedOccurrence
                    occurrences={featuredOccurrences.filter(eOcorrenciaAtual)}
                    onSelectOccurrence={handleSelectOccurrence}
                  />

                  <ImportantOccurrencesList
                    occurrences={importantOccurrences.filter(eOcorrenciaAtual)}
                    onSelectOccurrence={handleSelectOccurrence}
                    onViewAll={() => setActiveMobileView('reports')}
                  />
                </>
              )}
              {!selectedOccurrence && <BotaoWhatsApp variante="cartao" />}
            </div>
          )}

          {/* 2. Tab Reports (Full dedicated Reports page on mobile) */}
          {activeMobileView === 'reports' && (
            <div className="space-y-3.5">
              <ReportsView
                occurrences={ocorrenciasAtuais}
                onSelectOccurrence={handleSelectOccurrence}
                onOpenReportModal={() => setIsReportModalOpen(true)}
                lastUpdated={lastUpdated}
                filters={filters}
                onFilterChange={handleFilterChange}
                onResetFilters={handleResetFilters}
                transitCount={matchingTransitCount}
                onViewTransit={() => setActiveMobileView('horarios')}
                onViewAlerts={() => handleTabSelect('alertas')}
                onViewNearby={() => handleTabSelect('perto')}
              />
            </div>
          )}

          {/* 3. Tab Perto (Substitui botão + na hotbar com radar e transportes locais) */}
          {activeMobileView === 'perto' && (
            <div className="w-full h-[calc(100dvh-3.5rem-1px-4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]">
              <PertoView
                initialDestination={pertoInitialDestination}
                onClearInitialDestination={() => setPertoInitialDestination(null)}
                onSelectLineInSchedules={(lineCode) => {
                  handleFilterChange('linha', lineCode);
                  handleTabSelect('horarios');
                }}
                onAbrirFavoritos={() => handleTabSelect('favoritos')}
                totalFavoritos={favoritesTotalCount}
                onAbrirPrivacidade={() => abrirPaginaInfo('privacidade')}
                onAbrirAlertas={() => handleTabSelect('alertas')}
              />
            </div>
          )}

          {/* 4. Tab Horários */}
          {activeMobileView === 'horarios' && (
            <div className="space-y-3.5 -mx-3 sm:-mx-6">
              <ProtecaoErros><React.Suspense fallback={<div className="p-4 space-y-3"><div className="parou-esqueleto h-10 w-2/3" /><div className="parou-esqueleto h-24" /><div className="parou-esqueleto h-24" /></div>}><HorariosView
                filters={filters}
                onFilterChange={handleFilterChange}
                onResetFilters={handleResetFilters}
                matchingReportsCount={matchingReportsCount}
                onViewReports={() => setActiveMobileView('reports')}
                onOpenCatalog={() => handleTabSelect('catalogo')}
              /></React.Suspense></ProtecaoErros>
            </div>
          )}

          {/* 5. Tab Favoritos (Substitui Filtros na hotbar mobile) */}
          {(activeMobileView === 'favoritos' || activeNavTab === 'favoritos') && (
            <div className="space-y-3.5">
              <FavoritosView
                onVoltar={() => handleTabSelect('perto')}
                onOpenLoginModal={() => setIsLoginModalOpen(true)}
                onNavigateToPertoWithDestination={(dest) => {
                  setPertoInitialDestination(dest);
                  handleTabSelect('perto');
                }}
                onNavigateToHorariosLine={(lineCode, opName) => {
                  handleFilterChange('linha', lineCode);
                  if (opName) handleFilterChange('operador', opName);
                  handleTabSelect('horarios');
                }}
                onNavigateToMap={() => handleTabSelect('mapa')}
              />
            </div>
          )}

          {/* 4. Tab Catálogo Nacional */}
          {((activeMobileView === 'catalogo' && activeNavTab !== 'coverage') || activeNavTab === 'catalogo') && (
            <div className="space-y-3.5">
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><NationalTransitCatalogView
                onBackToMap={() => handleTabSelect('mapa')}
                onSelectOperatorForReports={(opName) => {
                  handleFilterChange('operador', opName);
                  handleTabSelect('reports');
                }}
              /></React.Suspense></ProtecaoErros>
            </div>
          )}

          {/* Tab Alertas (Mobile) */}
          {(activeMobileView === 'alertas' || activeNavTab === 'alertas') && (
            <div className="-mx-3 sm:-mx-6">
              <ProtecaoErros><React.Suspense fallback={<div className="p-4 space-y-3"><div className="parou-esqueleto h-10 w-2/3" /><div className="parou-esqueleto h-24" /><div className="parou-esqueleto h-24" /></div>}><AlertasView
                ocorrenciasComunidade={ocorrenciasAtuais}
                onAbrirOcorrencia={handleSelectOccurrence}
                onVerMapa={() => handleTabSelect('mapa')}
                onAvisosLigados={(p) => setNotificationPrefs(p)}
              /></React.Suspense></ProtecaoErros>
            </div>
          )}

          {/* 5. Tab Filtros */}
          {activeMobileView === 'filtros' && (
            <div className="space-y-3.5">
              <FiltersPanel
                filters={filters}
                onFilterChange={handleFilterChange}
                onResetFilters={handleResetFilters}
                reportsCount={matchingReportsCount}
                transitCount={matchingTransitCount}
              />

              <div className="pt-1">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-[#5C5C5C]">
                    Resultados ({filteredRecentOccurrences.length})
                  </h4>
                  {filters.cidade !== 'Todas' && (
                    <span className="text-xs text-[#111111] font-semibold">
                      Filtrado por: {filters.cidade}
                    </span>
                  )}
                </div>

                <RecentOccurrencesFeed
                  occurrences={filteredRecentOccurrences}
                  onSelectOccurrence={handleSelectOccurrence}
                  onViewAll={() => handleTabSelect('reports')}
                />
              </div>
            </div>
          )}

          {/* 5. View Reclamações (acessível pelo cabeçalho no mobile) */}
          {activeMobileView === 'reclamacoes' && (
            <div className="space-y-3.5">
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><ReclamacoesView
                currentUser={currentUserProfile}
                onOpenLoginModal={() => setIsLoginModalOpen(true)}
              /></React.Suspense></ProtecaoErros>
            </div>
          )}

          {/* 6. Comunidade */}
          {activeMobileView === 'comunidade' && (
            <div>
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><ComunidadeView
                currentUser={currentUserProfile}
                onOpenLoginModal={() => setIsLoginModalOpen(true)}
                minhasOcorrencias={userPersonalReports}
                onAbrirOcorrencia={handleSelectOccurrence}
                onNovaOcorrencia={() => setIsReportModalOpen(true)}
              /></React.Suspense></ProtecaoErros>
            </div>
          )}

          {/* View Cobertura (/coverage) no mobile */}
          {activeNavTab === 'coverage' && (
            <div className="space-y-3.5 pb-10">
              <ProtecaoErros><React.Suspense fallback={FUNDO_PAGINA}><CoverageView onBackToMap={() => handleTabSelect('mapa')} /></React.Suspense></ProtecaoErros>
            </div>
          )}
        </div>
        )}
        </>
      )}
      </main>

      {/* Footer Nacional de Transportes com Link para /coverage */}
      <footer className="w-full border-t border-[var(--d6-hairline)] bg-[var(--d6-page)] mt-auto py-5 pb-24 lg:pb-6 px-4 text-xs text-[var(--d6-ink-soft)]">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-1.5 sm:gap-2 text-center sm:text-left">
            <Logo size={26} />
            <span className="hidden sm:inline" aria-hidden="true">·</span>
            <span>{t('Informação em direto de transportes em Portugal')}</span>
          </div>

          <nav aria-label="PAROU" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 font-medium text-xs">
            {/* Ligações reais (os motores de pesquisa seguem-nas); dentro da app abrem sem recarregar */}
            {([
              ['/', 'Perto', () => handleTabSelect('perto')],
              ['/transportes', 'Horários', () => handleTabSelect('horarios')],
              ['/cidades', 'Cidades', () => { window.location.href = '/cidades'; }],
              ['/linhas', 'Linhas', () => { window.location.href = '/linhas'; }],
              ['/alertas', 'Alertas', () => handleTabSelect('alertas')],
              ['/ocorrencias', 'Ocorrências', () => handleTabSelect('reports')],
              ['/comunidade', 'Comunidade', () => handleTabSelect('comunidade')],
              ['/catalogo', 'Catálogo', () => handleTabSelect('catalogo')],
              ['/sobre', 'Sobre', () => abrirPaginaInfo('sobre')],
              ['/privacidade', 'Privacidade', () => abrirPaginaInfo('privacidade')],
              ['/termos', 'Termos', () => abrirPaginaInfo('termos')],
              ['/apagar-conta', 'Apagar conta', () => abrirPaginaInfo('apagar-conta')],
              ['/contactar', 'Contactar', () => abrirPaginaInfo('contactar')],
            ] as Array<[string, string, () => void]>).map(([href, nome, abrir]) => (
              <a
                key={href}
                href={href}
                onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); abrir(); }}
                className="text-[#5C5C5C] hover:text-[#111111] transition-colors inline-flex items-center min-h-[28px]"
              >
                {t(nome)}
              </a>
            ))}
            <a href="/linhas" className="text-[#5C5C5C] hover:text-[#111111] transition-colors inline-flex items-center min-h-[28px]">{t('Linhas e horários')}</a>
            <a href="/greves" className="text-[#5C5C5C] hover:text-[#111111] transition-colors inline-flex items-center min-h-[28px]">{t('Greves')}</a>
          </nav>
        </div>
        <div className="max-w-[1600px] mx-auto mt-4">
          <nav aria-label={t('Horários por operador')} className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-[13px]">
            <span className="text-[#5C5C5C]">{t('Horários:')}</span>
            {[
              ['carris-metropolitana', 'Carris Metropolitana'], ['metro-de-lisboa', 'Metro de Lisboa'], ['carris', 'Carris'], ['cp', 'CP'],
              ['stcp', 'STCP'], ['metro-do-porto', 'Metro do Porto'], ['fertagus', 'Fertagus'], ['transtejo-soflusa', 'Transtejo e Soflusa'],
              ['mobicascais', 'MobiCascais'], ['metro-sul-do-tejo', 'Metro Sul do Tejo'], ['smtuc', 'SMTUC'], ['metro-mondego', 'Metro Mondego'], ['tub-braga', 'TUB Braga'],
            ].map(([slug, nome]) => (
              <a key={slug} href={`/linhas/${slug}`} className="text-[#5C5C5C] hover:text-[#111111] transition-colors inline-flex items-center justify-center min-h-[28px] min-w-[28px]">{nome}</a>
            ))}
          </nav>
        </div>
        <div className="max-w-[1600px] mx-auto mt-3 text-center sm:text-left text-[13px] text-[#5C5C5C]">
          {t('Gratuita e sem fins lucrativos · Dados dos operadores, IPMA, Fogos.pt/ANEPC · Mapas © OpenStreetMap')}
          {' · '}
          <a href="https://dinissousa.pt" target="_blank" rel="noopener" className="hover:text-[#111111] transition-colors">{t('Feito por dinissousa.pt')}</a>
          {SUPPORT_URL && (<>{' · '}<a href={SUPPORT_URL} target="_blank" rel="noopener" onClick={() => contarAvaliacao('apoio_toque_rodape')} className="hover:text-[#111111] transition-colors">{t('☕ Apoiar a Parou')}</a></>)}
        </div>
      </footer>

      {/* Modals & Dialogs */}
      {/* Apoio: só em pré-visualização (?preview=donate), ver ApoioPrevia.tsx */}
      <ApoioPrevia />
      {/* Ponto diário: o primeiro aviso quando se abre a app com sessão iniciada */}
      <PontoDiario user={currentUserProfile} pausado={festa.ocupa} />
      {festa.festa && <ProtecaoErros><React.Suspense fallback={null}><Celebracao
        festa={festa.festa}
        aberta={festa.aberta}
        demo={festa.demo}
        user={currentUserProfile}
        onFechar={festa.fechar}
        onCriarConta={() => { festa.fechar(); setIsLoginModalOpen(true); }}
      /></React.Suspense></ProtecaoErros>}

      <ProtecaoErros><React.Suspense fallback={null}><ReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        onSubmitReport={handleAddNewReport}
        currentUser={currentUserProfile}
        existingReports={allReportsList}
        onConfirmExisting={(id) => handleVoteOccurrence(id, 'confirm')}
      /></React.Suspense></ProtecaoErros>

      <ProtecaoErros><React.Suspense fallback={null}><LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => { setIsLoginModalOpen(false); setCodigoRedefinir(null); }}
        codigoRedefinir={codigoRedefinir}
      /></React.Suspense></ProtecaoErros>

      {isUserProfileModalOpen && <ProtecaoErros><React.Suspense fallback={null}><UserProfileModal
        isOpen={isUserProfileModalOpen}
        onClose={() => setIsUserProfileModalOpen(false)}
        user={currentUserProfile}
        userReports={userPersonalReports}
        onOpenFavoritos={() => { handleTabSelect('favoritos'); setIsUserProfileModalOpen(false); }}
        totalFavoritos={favoritesTotalCount}
        onOpenWhatsApp={() => { setIsUserProfileModalOpen(false); setIsWhatsAppOpen(true); }}
        onOpenEstatisticas={() => { setIsUserProfileModalOpen(false); setIsEstatisticasOpen(true); }}
        onOpenModeracao={() => { setIsUserProfileModalOpen(false); setIsAdminModalOpen(true); }}
        onOpenBemVindo={() => { setIsUserProfileModalOpen(false); setBemVindo({ demo: true, passo: 0 }); }}
        pendentesModeracao={pendingModerationCount}
      /></React.Suspense></ProtecaoErros>}

      <ProtecaoErros><React.Suspense fallback={null}><PainelWhatsApp aberta={isWhatsAppOpen} onFechar={() => setIsWhatsAppOpen(false)} /></React.Suspense></ProtecaoErros>
      <ProtecaoErros><React.Suspense fallback={null}><PainelEstatisticas aberta={isEstatisticasOpen} onFechar={() => setIsEstatisticasOpen(false)} /></React.Suspense></ProtecaoErros>
      <ProtecaoErros><React.Suspense fallback={null}><CartaoAvaliacao pausado={Boolean(bemVindo)} /></React.Suspense></ProtecaoErros>
      {bemVindo && <ProtecaoErros><React.Suspense fallback={null}><BemVindo
        demo={bemVindo.demo}
        passoInicial={bemVindo.passo}
        temConta={Boolean(currentUserProfile)}
        onFechar={() => { setBemVindo(null); setFestaDepoisDasBoasVindas(true); }}
        onCriarConta={() => setIsLoginModalOpen(true)}
      /></React.Suspense></ProtecaoErros>}

      {isAdminModalOpen && <ProtecaoErros><React.Suspense fallback={null}><AdminModerationModal
        isOpen={isAdminModalOpen}
        onClose={() => setIsAdminModalOpen(false)}
        reports={allReportsList}
        complaints={complaintsList}
        onContagemConversas={setConversasPorRever}
      /></React.Suspense></ProtecaoErros>}

      <NotificationModal
        isOpen={isNotificationModalOpen}
        onClose={() => setIsNotificationModalOpen(false)}
        onPreferencesChange={(newPrefs) => setNotificationPrefs(newPrefs)}
        onViewReport={(reportId) => {
          const occ = allReportsList.find((r) => r.id === reportId);
          if (occ) handleSelectOccurrence(occ);
        }}
        onTestNotification={(item) => setActiveNotificationToast(item)}
        onOpenAlertCenter={() => handleTabSelect('alertas')}
      />

      <NotificationToast
        notification={activeNotificationToast}
        onClose={() => setActiveNotificationToast(null)}
        onViewReport={(reportId) => {
          const occ = allReportsList.find((r) => r.id === reportId);
          if (occ) handleSelectOccurrence(occ);
        }}
      />

      <PublicSourcesModal
        isOpen={isPublicSourcesModalOpen}
        onClose={() => setIsPublicSourcesModalOpen(false)}
        onSelectOccurrence={handleSelectOccurrence}
        allOccurrences={allReportsList}
      />

      {/* Mobile & Tablet Fullscreen Filter Drawer Modal */}
      <MobileFilterModal
        isOpen={isMobileFilterModalOpen}
        onClose={() => setIsMobileFilterModalOpen(false)}
        filters={filters}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        matchingReportsCount={matchingReportsCount}
        matchingTransitCount={matchingTransitCount}
      />

      {/* Mobile Bottom Navigation Bar: MAPA | REPORTS | PERTO | HORÁRIOS | FAVORITOS */}
      <MobileNav
        activeMobileView={paginaInfo || isNotFound ? ('' as any) : vistaNaBarra}
        activeFiltersCount={countActiveFilters(filters)}
        favoritesCount={favoritesTotalCount}
        onMobileViewChange={(tab) => {
          if (tab === 'filtros') {
            setIsMobileFilterModalOpen(true);
          } else {
            handleTabSelect(tab as any);
          }
        }}
        onOpenReportModal={() => setIsReportModalOpen(true)}
        totalAlertsCount={0}
      />
    </div>
  );
}

