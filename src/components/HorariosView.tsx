import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  Search, 
  MapPin, 
  Clock, 
  AlertTriangle, 
  RefreshCw, 
  X, 
  RotateCcw,
  Star,
  Layers,
  ChevronRight,
  Database,
  LocateFixed,
  History
} from 'lucide-react';
import { registarLinhaVista, linhasPreferidas, registarPesquisa, pesquisasRecentes, esquecerPesquisas, guardarLinhasPerto, linhasPertoGuardadas } from '../utils/historicoLinhas';
import { 
  ApiLineItem,
  fetchLinesNear,
  fetchLinesByIds,
  searchAllLines
} from '../services/transitApi';
import { completarLinhasUnir } from '../services/unirPerto';
import { FilterState } from '../types';
import { LineCard } from './LineCard';
import { LineDetailModal } from './LineDetailModal';
import FonteOperador from './FonteOperador';
import { sortDepartures, parseDepartureTime } from '../utils/transitFormatter';
import { lembrarPosicao, ultimaPosicaoConhecida } from '../hooks/useUserLocation';
import { SeletorCidades, BotaoCidades } from './SeletorCidades';
import { useCidades, lerCidades, listaDeCidades } from '../utils/cidades';
import { addFavorite, removeFavorite, getLocalFavorites, removerFavoritosDaLinha } from '../services/favoritesService';
import { idFavoritoLinha, linhaDoFavorito, sentidosGuardados, alternarSentido, type SentidoDaLinha } from '../utils/linhaFavorita';
import type { FavoriteItem } from '../types/favorites';
import { t, tn } from '../i18n';
import { linhasMaisProcuradas } from '../services/procuras';

interface HorariosViewProps {
  filters?: FilterState;
  onFilterChange?: <K extends keyof FilterState>(key: K, value: FilterState[K]) => void;
  onResetFilters?: () => void;
  matchingReportsCount?: number;
  onViewReports?: () => void;
  onOpenCatalog?: () => void;
}

// Cache ao nível do módulo para manter os últimos dados ao trocar de aba
let lastNearLines: ApiLineItem[] = [];
let lastAllLines: ApiLineItem[] = [];
let lastAllLinesTotal = 0;
let lastAllLinesCidades = '';

// Linha pedida no endereço (?linha=…), lida uma só vez. Com a rede lenta, esta vista monta-se outra vez logo
// a seguir ao arranque: a primeira montagem tirava o parâmetro e a segunda já não abria a linha.
// Vale 30 s, para não voltar a abrir quando a pessoa sai dos Horários e regressa.
let linhaDoEndereco: { id: string | null; lidaEm: number } | null = null;
function lerLinhaDoEndereco(): string | null {
  if (!linhaDoEndereco) {
    let id: string | null = null;
    try {
      id = new URLSearchParams(window.location.search).get('linha');
      if (id) {
        const url = new URL(window.location.href);
        url.searchParams.delete('linha');
        window.history.replaceState(window.history.state, '', url.pathname + url.search);
      }
    } catch {
      id = null;
    }
    linhaDoEndereco = { id: id && id.length < 120 ? id : null, lidaEm: Date.now() };
  }
  return Date.now() - linhaDoEndereco.lidaEm < 30_000 ? linhaDoEndereco.id : null;
}

export const HorariosView: React.FC<HorariosViewProps> = ({ 
  filters: propFilters,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedMode, setSelectedMode] = useState<string>('Todos');

  // GPS & "Perto de mim"
  const [userCoords, setUserCoords] = useState<{ lat: number; lon: number } | null>(() => {
    const p = ultimaPosicaoConhecida();
    return p ? { lat: p.latitude, lon: p.longitude } : null;
  });
  const [nearLines, setNearLines] = useState<ApiLineItem[]>(lastNearLines);
  const [isNearLoading, setIsNearLoading] = useState<boolean>(false);
  // Já chegou (ou falhou) a primeira resposta das linhas perto? Até lá reserva-se o espaço, para a lista não saltar
  const [nearPronto, setNearPronto] = useState<boolean>(lastNearLines.length > 0);
  // Com posição já conhecida e sem cache, só se mostra o resto da página quando chegam as linhas perto (ou passados 2,5 s), para nada saltar
  const [aguardarPerto, setAguardarPerto] = useState<boolean>(() => lastNearLines.length === 0 && !!ultimaPosicaoConhecida());
  useEffect(() => {
    if (!aguardarPerto) return;
    const id = setTimeout(() => setAguardarPerto(false), 2500);
    return () => clearTimeout(id);
  }, [aguardarPerto]);
  // A posição pode chegar depois do 1.º desenho (o telemóvel ainda a perguntar ou o GPS a afinar). Nesse momento esconde-se
  // «Todas as linhas» até chegarem as linhas perto: a secção «Perto de ti» crescia por cima e empurrava a lista
  // (CLS 0,21 no /transportes nos telemóveis, medido a 16/12/2026). Remover o que está em baixo não conta como salto.
  const tinhaPosicaoRef = useRef(false);
  useEffect(() => {
    if (!userCoords) { tinhaPosicaoRef.current = false; return; }
    if (tinhaPosicaoRef.current) return;
    tinhaPosicaoRef.current = true;
    if (!nearPronto) setAguardarPerto(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userCoords]);

  // Favorites
  const [favoriteLineIds, setFavoriteLineIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('parou_favorite_line_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  // Favoritos repostos a partir da cópia no servidor (o browser tinha-os apagado)
  useEffect(() => {
    const reler = () => {
      try {
        const raw = localStorage.getItem('parou_favorite_line_ids');
        setFavoriteLineIds(raw ? JSON.parse(raw) : []);
      } catch {}
    };
    window.addEventListener('parou_dados_repostos', reler);
    return () => window.removeEventListener('parou_dados_repostos', reler);
  }, []);
  const [favoriteLines, setFavoriteLines] = useState<ApiLineItem[]>([]);
  useEffect(() => {
    for (const l of [...nearLines, ...allLines, ...favoriteLines]) linhasConhecidasRef.current.set(l.id, l);
  });
  const [isFavLoading, setIsFavLoading] = useState<boolean>(false);

  // All lines
  // "As minhas cidades": os Horários mostram só as linhas que passam nelas (vazio = todo o país).
  // "ampliar" deixa procurar em todo o país só desta vez, sem mexer na escolha.
  const [cidades, mudarCidades] = useCidades();
  const [ampliar, setAmpliar] = useState(false);
  const [seletorAberto, setSeletorAberto] = useState(false);
  const cidadesEfetivas = ampliar ? [] : cidades;
  const cidadesChave = cidadesEfetivas.join(',');
  const cidadesRef = useRef<string[]>(cidadesEfetivas);
  cidadesRef.current = cidadesEfetivas;
  // As linhas guardadas do módulo só servem se eram das mesmas cidades
  const [cacheServe] = useState<boolean>(() => lastAllLines.length > 0 && lastAllLinesCidades === lerCidades().join(','));
  const [allLines, setAllLines] = useState<ApiLineItem[]>(cacheServe ? lastAllLines : []);
  const [allLinesTotal, setAllLinesTotal] = useState<number>(cacheServe ? lastAllLinesTotal : 0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  // A carregar desde o início (quando ainda não há linhas guardadas), para não piscar "Sem linhas…" antes do primeiro pedido
  // Um só estado para a lista de todas as linhas: antes era só «a carregar sim/não» e uma falha de rede acabava em
  // «Ainda não temos linhas de …» (ou na lista da pesquisa anterior), como se não houvesse linhas
  const [estadoTodas, setEstadoTodas] = useState<'a-carregar' | 'pronto' | 'erro'>(cacheServe ? 'pronto' : 'a-carregar');
  const isAllLinesLoading = estadoTodas === 'a-carregar';

  // DB Loading status ("A carregar horários… 12/29")
  const [isDbLoading, setIsDbLoading] = useState<boolean>(false);
  const [dbLoadingMessage, setDbLoadingMessage] = useState<string>('A carregar horários…');

  // Request concurrency guards e retry backoff (Regra 5)
  const isNearFetchingRef = useRef<boolean>(false);
  // Pedido das "todas as linhas": o mais recente ganha (mudar de cidades ou de pesquisa cancela o anterior)
  const pedidoTodasRef = useRef<number>(0);
  const abortarTodasRef = useRef<AbortController | null>(null);
  const retryAttemptRef = useRef<number>(0);

  // Line Detail Modal (abre logo se o endereço trouxer ?linha=…, ex.: vindo da página pública da linha)
  const [selectedLineId, setSelectedLineId] = useState<string | null>(() => lerLinhaDoEndereco());
  const [linhaDaFolha, setLinhaDaFolha] = useState<string | null>(selectedLineId);
  useEffect(() => { if (selectedLineId) setLinhaDaFolha(selectedLineId); }, [selectedLineId]);

  // Quando uma linha é tirada (ou posta) no separador Favoritos, a estrela daqui acompanha
  const linhasNosFavoritos = () => new Set(getLocalFavorites().map((f) => linhaDoFavorito(f.id)?.routeId).filter((id): id is string => !!id));
  // Os favoritos em si (para saber que sentidos de cada linha estão guardados)
  const [favoritosLocais, setFavoritosLocais] = useState<FavoriteItem[]>(() => getLocalFavorites());
  const linhasNosFavoritosRef = useRef<Set<string>>(linhasNosFavoritos());
  useEffect(() => {
    const aoMudar = () => {
      setFavoritosLocais(getLocalFavorites());
      const agora = linhasNosFavoritos();
      const antes = linhasNosFavoritosRef.current;
      const removidas = [...antes].filter((id) => !agora.has(id));
      const adicionadas = [...agora].filter((id) => !antes.has(id));
      linhasNosFavoritosRef.current = agora;
      if (removidas.length === 0 && adicionadas.length === 0) return;
      // Parte do que está guardado agora (pode ter sido reposto da cópia no servidor),
      // nunca do estado antigo da página — senão perdiam-se linhas favoritas
      let guardadas: string[] = [];
      try {
        const v = JSON.parse(localStorage.getItem('parou_favorite_line_ids') || '[]');
        if (Array.isArray(v)) guardadas = v;
      } catch {}
      const conj = new Set(guardadas);
      removidas.forEach((id) => conj.delete(id));
      adicionadas.forEach((id) => conj.add(id));
      const next = Array.from(conj);
      try { localStorage.setItem('parou_favorite_line_ids', JSON.stringify(next)); } catch {}
      setFavoriteLineIds(next);
    };
    window.addEventListener('parou_favorites_updated', aoMudar);
    return () => window.removeEventListener('parou_favorites_updated', aoMudar);
  }, []);

  // Linhas conhecidas (para a estrela também pôr a linha no separador Favoritos)
  const linhasConhecidasRef = useRef<Map<string, ApiLineItem>>(new Map());
  const toggleFavoriteLine = useCallback((lineId: string) => {
    let agoraFavorita = false;
    setFavoriteLineIds((prevEstado) => {
      // O que está guardado manda (pode ter sido reposto entretanto)
      let prev = prevEstado;
      try {
        const v = JSON.parse(localStorage.getItem('parou_favorite_line_ids') || 'null');
        if (Array.isArray(v)) prev = v;
      } catch {}
      const exists = prev.includes(lineId);
      agoraFavorita = !exists;
      const next = exists ? prev.filter((id) => id !== lineId) : [...prev, lineId];
      try {
        localStorage.setItem('parou_favorite_line_ids', JSON.stringify(next));
      } catch {}
      return next;
    });
    // Mesma lista que o separador Favoritos (antes eram duas listas separadas)
    setTimeout(() => {
      const linha = linhasConhecidasRef.current.get(lineId);
      if (agoraFavorita) {
        addFavorite({
          id: `line-${lineId}`,
          type: 'linha',
          category: 'transportes',
          title: linha?.name || linha?.code || lineId,
          subtitle: linha?.operator,
          lineCode: linha?.code,
          lineName: linha?.name,
          lineColor: linha?.color,
          operatorId: linha?.operator_id,
          operatorName: linha?.operator,
        } as any).catch(() => {});
      } else {
        // A estrela das listas é a da linha: tira a linha inteira e os sentidos guardados
        removerFavoritosDaLinha(lineId).catch(() => {});
      }
    }, 0);
  }, []);

  // Estrela de um sentido (no detalhe da linha): «801 → Cordoaria» e «801 → S. Pedro da Cova» são favoritos separados
  const toggleSentido = useCallback((lineId: string, sentido: number, todos: SentidoDaLinha[], meta?: Partial<ApiLineItem>) => {
    const favs = getLocalFavorites();
    const { tirar, juntar } = alternarSentido(favs, lineId, sentido, todos.map((d) => d.direction_id));
    const linha = { ...(linhasConhecidasRef.current.get(lineId) || {}), ...(meta || {}) } as Partial<ApiLineItem>;
    // Primeiro junta e só depois tira: a linha nunca sai da lista dos Horários a meio da troca
    for (const d of juntar) {
      const destino = todos.find((x) => x.direction_id === d)?.headsign || undefined;
      addFavorite({
        id: idFavoritoLinha(lineId, d),
        type: 'linha',
        category: 'transportes',
        title: destino || linha.name || linha.code || lineId,
        subtitle: linha.operator,
        lineCode: linha.code,
        lineName: linha.name,
        lineColor: linha.color,
        operatorId: linha.operator_id,
        operatorName: linha.operator,
        sentido: d,
        destino,
      } as any).catch(() => {});
    }
    for (const id of tirar) removeFavorite(id).catch(() => {});
  }, []);

  // Posição: usa logo a última conhecida (do Perto ou de outra visita) e depois atualiza
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        lembrarPosicao({
          latitude: lat, longitude: lon, accuracy: Math.round(pos.coords.accuracy || 10),
          heading: null, speed: null, timestamp: pos.timestamp || Date.now(), source: 'gps_high', isManual: false,
        });
        // Só troca se mudou mais de ~100 m (evita pedir tudo outra vez por nada)
        setUserCoords((atual) =>
          atual && Math.abs(atual.lat - lat) < 0.001 && Math.abs(atual.lon - lon) < 0.001 ? atual : { lat, lon },
        );
      },
      () => {},
      { timeout: 8000, enableHighAccuracy: true, maximumAge: 30000 }
    );
  }, []);

  // Fetch near lines com timeout de 15s e sem sobreposição de pedidos (Regra 5)
  const loadNearLines = useCallback(async () => {
    if (!userCoords || isNearFetchingRef.current) return;
    isNearFetchingRef.current = true;
    setIsNearLoading(true);
    try {
      const res = await fetchLinesNear(userCoords.lat, userCoords.lon, 800, AbortSignal.timeout(15000));
      if (res.isLoading) {
        setIsDbLoading(true);
        if (res.message) setDbLoadingMessage(res.message);
      } else {
        setIsDbLoading(false);
        retryAttemptRef.current = 0;
        if (res.lines) {
          // Linhas da UNIR (horários na AMP): mostra já as outras e completa estas logo a seguir
          const comUnir = res.lines.some((l: ApiLineItem) => l.horario_externo);
          if (comUnir) {
            const jaCompletas = res.lines.filter((l: ApiLineItem) => !l.horario_externo);
            // Só na primeira vez: nas atualizações a cada 30 s a UNIR mantém-se no ecrã até chegarem os dados novos
            if (!lastNearLines.some((l) => l.horario_externo)) {
              lastNearLines = jaCompletas;
              setNearLines(jaCompletas);
            }
            const completas = await completarLinhasUnir(res.lines).catch(() => jaCompletas);
            lastNearLines = completas;
            setNearLines(completas);
            guardarLinhasPerto(completas.map((l: ApiLineItem) => l.id));
          } else {
            lastNearLines = res.lines;
            setNearLines(res.lines);
            guardarLinhasPerto(res.lines.map((l: ApiLineItem) => l.id));
          }
        }
      }
    } catch {
    } finally {
      setIsNearLoading(false);
      setNearPronto(true);
      setAguardarPerto(false);
      isNearFetchingRef.current = false;
    }
  }, [userCoords]);

  useEffect(() => {
    loadNearLines();
    // Atualiza a cada 30 s para o tempo real (STCP, Carris Metropolitana, TUB) não ficar parado
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') loadNearLines();
    }, 30000);
    return () => clearInterval(t);
  }, [loadNearLines]);

  // Load all lines com timeout de 15s; o pedido mais recente ganha e os antigos são cancelados (Regra 5)
  const loadAllLines = useCallback(async (q?: string, mode?: string, page = 1) => {
    const meu = ++pedidoTodasRef.current;
    abortarTodasRef.current?.abort();
    const ctrl = new AbortController();
    abortarTodasRef.current = ctrl;
    const limite = setTimeout(() => ctrl.abort(), 15000);
    const cidadesPedidas = cidadesRef.current;
    setEstadoTodas('a-carregar');
    let falhou = false;
    try {
      const res = await searchAllLines(q, mode, page, ctrl.signal, cidadesPedidas);
      if (meu !== pedidoTodasRef.current) return;
      if (res.isLoading) {
        setIsDbLoading(true);
        if (res.message) setDbLoadingMessage(res.message);
      } else {
        setIsDbLoading(false);
        retryAttemptRef.current = 0;
        if (res.lines) {
          lastAllLines = res.lines;
          lastAllLinesTotal = res.total || 0;
          lastAllLinesCidades = cidadesPedidas.join(',');
          setAllLines(res.lines);
          setAllLinesTotal(res.total || 0);
          setCurrentPage(res.page || page);
          setTotalPages(res.total_pages || 1);
        }
      }
    } catch {
      falhou = true;
    } finally {
      clearTimeout(limite);
      if (meu === pedidoTodasRef.current) setEstadoTodas(falhou ? 'erro' : 'pronto');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cidadesChave]);

  // Mudou a escolha das cidades: volta à primeira página e à escolha (sem "todo o país" temporário)
  const primeiraCidadesRef = useRef(true);
  useEffect(() => {
    if (primeiraCidadesRef.current) { primeiraCidadesRef.current = false; return; }
    setAmpliar(false);
    setCurrentPage(1);
  }, [cidades.join(',')]);

  // Retries com backoff: espera 5 s, depois 10 s e depois 20 s (Regra 5)
  useEffect(() => {
    if (!isDbLoading) {
      retryAttemptRef.current = 0;
      return;
    }
    const RETRY_DELAYS = [5000, 10000, 20000];
    const delay = RETRY_DELAYS[Math.min(retryAttemptRef.current, RETRY_DELAYS.length - 1)];
    const timer = setTimeout(() => {
      retryAttemptRef.current++;
      loadNearLines();
      loadAllLines(searchQuery, selectedMode, currentPage);
    }, delay);

    return () => clearTimeout(timer);
  }, [isDbLoading, loadNearLines, loadAllLines, searchQuery, selectedMode, currentPage]);

  // Ordenar todas as partidas pela mais próxima primeiro (menor tempo até à partida)
  const sortedNearLines = useMemo(() => {
    if (!nearLines || nearLines.length === 0) return [];
    return [...nearLines].sort((a, b) => {
      const nextDepA = sortDepartures(a.departures || [])[0];
      const nextDepB = sortDepartures(b.departures || [])[0];
      const minA = nextDepA ? parseDepartureTime(nextDepA).minutesDiff : 9999;
      const minB = nextDepB ? parseDepartureTime(nextDepB).minutesDiff : 9999;
      if (minA !== minB) return minA - minB;
      const distA = a.nearest_stop?.distance_meters ?? 9999;
      const distB = b.nearest_stop?.distance_meters ?? 9999;
      if (distA !== distB) return distA - distB;
      return (a.code || '').localeCompare(b.code || '', undefined, { numeric: true });
    });
  }, [nearLines]);

  // Partidas dos próximos 90 minutos
  const upcomingNearLines = useMemo(() => {
    return sortedNearLines.filter((line) => {
      const nextDep = sortDepartures(line.departures || [])[0];
      if (!nextDep) return false;
      const min = parseDepartureTime(nextDep).minutesDiff;
      return min <= 90;
    });
  }, [sortedNearLines]);

  // Linhas com próxima partida mais tarde (> 90 min, ex.: noturnas 7M, 8M)
  const laterNearLines = useMemo(() => {
    return sortedNearLines.filter((line) => {
      const nextDep = sortDepartures(line.departures || [])[0];
      if (!nextDep) return true;
      const min = parseDepartureTime(nextDep).minutesDiff;
      return min > 90;
    });
  }, [sortedNearLines]);

  // Aviso discreto por operador uma só vez no topo do grupo
  const outdatedNoticePertoDeSi = useMemo(() => {
    const outdatedOps = new Set<string>();
    sortedNearLines.forEach((line) => {
      const deps = line.departures || [];
      const hasOutdated = deps.some((d) => parseDepartureTime(d).isOutdated) || Boolean(line.aviso_horario);
      if (hasOutdated) {
        outdatedOps.add(line.operator || (line as any).agency_name || 'STCP');
      }
    });
    if (outdatedOps.size === 0) return null;
    return Array.from(outdatedOps).join(' e ');
  }, [sortedNearLines]);

  // Fetch favorite lines
  useEffect(() => {
    if (favoriteLineIds.length > 0) {
      setIsFavLoading(true);
      fetchLinesByIds(favoriteLineIds)
        .then((lines) => setFavoriteLines(lines))
        .catch(() => {})
        .finally(() => setIsFavLoading(false));
    } else {
      setFavoriteLines([]);
    }
  }, [favoriteLineIds]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadAllLines(searchQuery, selectedMode, currentPage);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedMode, currentPage, loadAllLines]);

  // Abrir uma linha: fica nas "tuas linhas" e, se veio de uma pesquisa, guarda a pesquisa
  // Sentido a mostrar primeiro no detalhe (quando se abre um favorito de um só sentido)
  const [sentidoAberto, setSentidoAberto] = useState<number | undefined>(undefined);
  const abrirLinha = useCallback((id: string, sentido?: number) => {
    registarLinhaVista(id);
    if (searchQuery.trim().length >= 2) registarPesquisa(searchQuery);
    setSentidoAberto(sentido);
    setSelectedLineId(id);
  }, [searchQuery]);

  // Favoritas: uma linha por favorito. A linha inteira fica como estava; cada sentido guardado é uma linha própria,
  // com o destino desse sentido e as partidas dele (quando a linha passa perto de ti)
  const linhasFavoritasMostradas = useMemo(() => {
    const perto = new Map(nearLines.map((l) => [l.id, l] as const));
    const out: Array<{ chave: string; line: ApiLineItem; sentido?: number }> = [];
    for (const line of favoriteLines) {
      const guardados = sentidosGuardados(favoritosLocais, line.id);
      if (guardados === 'toda' || guardados.size === 0) {
        out.push({ chave: line.id, line });
        continue;
      }
      const daqui = perto.get(line.id);
      for (const s of Array.from(guardados).sort((a, b) => a - b)) {
        const fav = favoritosLocais.find((f) => f.id === idFavoritoLinha(line.id, s));
        const partidas = (daqui?.departures || []).filter((d) => (d.direction_id ?? 0) === s);
        const destino = fav?.destino || partidas[0]?.destination;
        out.push({
          chave: idFavoritoLinha(line.id, s),
          sentido: s,
          line: {
            ...line,
            destinations: destino ? [destino] : line.destinations,
            departures: partidas,
            nearest_stop: partidas.length ? daqui?.nearest_stop : undefined,
          },
        });
      }
    }
    return out;
  }, [favoriteLines, favoritosLocais, nearLines]);

  // As tuas linhas (mais vistas / recentes) e as que estavam perto da última vez
  const [tuasLinhas, setTuasLinhas] = useState<ApiLineItem[]>([]);
  const [linhasUltimaVez, setLinhasUltimaVez] = useState<ApiLineItem[]>([]);
  const [pesquisas, setPesquisas] = useState<string[]>(() => pesquisasRecentes());
  useEffect(() => {
    const ids = linhasPreferidas(8).filter((id) => !favoriteLineIds.includes(id));
    if (!ids.length) { setTuasLinhas([]); return; }
    let cancelado = false;
    fetchLinesByIds(ids)
      .then((lines) => {
        if (cancelado) return;
        const ordem = new Map(ids.map((id, i) => [id, i]));
        setTuasLinhas([...lines].sort((a, b) => (ordem.get(a.id) ?? 99) - (ordem.get(b.id) ?? 99)));
      })
      .catch(() => {});
    return () => { cancelado = true; };
  }, [favoriteLineIds, selectedLineId]);
  useEffect(() => {
    if (userCoords) { setLinhasUltimaVez([]); return; }
    const guardadas = linhasPertoGuardadas();
    if (!guardadas) return;
    let cancelado = false;
    fetchLinesByIds(guardadas.ids).then((lines) => { if (!cancelado) setLinhasUltimaVez(lines); }).catch(() => {});
    return () => { cancelado = true; };
  }, [userCoords]);
  useEffect(() => { if (!selectedLineId) setPesquisas(pesquisasRecentes()); }, [selectedLineId]);

  // Ativar a localização aqui mesmo (sem ir ao Perto)
  const [aLocalizar, setALocalizar] = useState(false);
  const [erroLocalizacao, setErroLocalizacao] = useState('');
  const ativarLocalizacao = () => {
    if (!('geolocation' in navigator)) { setErroLocalizacao(t('Este browser não dá a localização.')); return; }
    setALocalizar(true);
    setErroLocalizacao('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setALocalizar(false);
        const c = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy, heading: null, speed: null, timestamp: Date.now(), isManual: false, source: 'gps_high' as const };
        try { localStorage.setItem('parou_localizacao_ok', '1'); } catch {}
        lembrarPosicao(c);
        setUserCoords({ lat: c.latitude, lon: c.longitude });
      },
      (err) => {
        setALocalizar(false);
        setErroLocalizacao(err.code === 1 ? t('Permite a localização nas definições do browser.') : t('Não foi possível obter a tua posição.'));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60_000 },
    );
  };

  const aPesquisar = searchQuery.trim().length > 0;

  // Quem é novo (sem favoritos, sem linhas abertas, sem pesquisas): as linhas mais procuradas na PAROU
  const eNovo = favoriteLineIds.length === 0 && tuasLinhas.length === 0 && pesquisas.length === 0 && linhasPreferidas(1).length === 0;
  const [maisProcuradas, setMaisProcuradas] = useState<ApiLineItem[]>([]);
  // Enquanto chegam, o lugar fica reservado (6 linhas-esqueleto): sem isto a secção aparecia por cima de tudo depois de
  // carregar e empurrava a página ~480 px para baixo (CLS 0,264 no separador Horários, medido a 10/11/2026).
  const [maisProcuradasPronto, setMaisProcuradasPronto] = useState(false);
  // Quantas linhas vieram da última vez: o esqueleto reserva só essas (com 0, nenhuma), para não sobrar um buraco que fecha
  const [esqueletoMaisProcuradas] = useState(() => { try { const n = Number(localStorage.getItem('parou_mais_procuradas_n')); return Number.isFinite(n) && localStorage.getItem('parou_mais_procuradas_n') !== null ? Math.max(0, Math.min(6, n)) : 6; } catch { return 6; } });
  // A estrela destas linhas também guarda o operador e o código (avisos da linha, separador Favoritos)
  useEffect(() => { for (const l of maisProcuradas) linhasConhecidasRef.current.set(l.id, l); }, [maisProcuradas]);
  const chaveCidades = cidadesEfetivas.join(',');
  useEffect(() => {
    if (!eNovo) { setMaisProcuradas([]); setMaisProcuradasPronto(true); return; }
    let cancelado = false;
    setMaisProcuradasPronto(false);
    linhasMaisProcuradas(cidadesEfetivas)
      .then((ids) => (ids.length ? fetchLinesByIds(ids).then((lines) => {
        const ordem = new Map(ids.map((id, i) => [id, i]));
        return [...lines].sort((a, b) => (ordem.get(a.id) ?? 99) - (ordem.get(b.id) ?? 99));
      }) : []))
      .then((lines) => { if (!cancelado) { setMaisProcuradas(lines.slice(0, 6)); try { localStorage.setItem('parou_mais_procuradas_n', String(Math.min(6, lines.length))); } catch { /* sem armazenamento */ } } })
      .catch(() => {})
      .finally(() => { if (!cancelado) setMaisProcuradasPronto(true); });
    return () => { cancelado = true; };
  }, [eNovo, chaveCidades]);
  const idsMostrados = new Set<string>([...(userCoords ? nearLines.map((l) => l.id) : []), ...favoriteLines.map((l) => l.id)]);
  const tuasLinhasVisiveis = tuasLinhas.filter((l) => !idsMostrados.has(l.id)).slice(0, 6);

  const MODES_LIST = [
    { label: 'Todos', value: 'Todos' },
    { label: 'Metro', value: 'Metro' },
    { label: 'Comboio', value: 'Comboio' },
    { label: 'Autocarro', value: 'Autocarro' },
    { label: 'Barco', value: 'Barco' },
  ];

  return (
    <div className="pagina-raiz flex-1 flex flex-col bg-[#FFFFFF] min-h-screen">
      {/* Top Search & Filter Bar */}
      <div className="border-b border-[#E6E6E3] bg-[#FFFFFF] p-4 sm:p-6 space-y-3">
        <div className="max-w-4xl mx-auto space-y-3">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#5C5C5C] absolute left-3 top-1/2 -translate-y-1/2 stroke-[2]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={t('Pesquisar número de linha ou destino...')}
              className="w-full pl-9 pr-9 py-2.5 bg-[#F4F4F2] border border-[#8A8A86] rounded-[8px] text-[15px] text-[#111111] placeholder-[#5C5C5C] focus:outline-none focus:border-[#111111] min-h-[44px]"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C5C5C] hover:text-[#111111] p-1 cursor-pointer"
              >
                <X className="w-4 h-4 stroke-[2]" />
              </button>
            )}
          </div>

          {/* Mode Selector Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {MODES_LIST.map((mode) => {
              const isActive = selectedMode === mode.value;
              return (
                <button
                  key={mode.value}
                  onClick={() => {
                    setSelectedMode(mode.value);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-[8px] text-xs font-semibold whitespace-nowrap min-h-[36px] transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#111111] text-[#FFFFFF]'
                      : 'bg-[#F4F4F2] text-[#5C5C5C] hover:text-[#111111]'
                  }`}
                >
                  {t(mode.label)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="max-w-4xl mx-auto w-full p-4 sm:p-6 space-y-6 flex-1">
        {/* Mais procuradas na PAROU (só para quem ainda não tem as suas linhas) */}
        {!aPesquisar && eNovo && !maisProcuradasPronto && esqueletoMaisProcuradas > 0 && (
          <section className="space-y-2" data-teste="mais-procuradas-a-carregar" aria-hidden="true">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[#111111]">{t('Mais procuradas')}</h2>
              <span className="text-xs text-[#5C5C5C]">{t('Na PAROU, últimos 30 dias')}</span>
            </div>
            <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
              {Array.from({ length: esqueletoMaisProcuradas }, (_, i) => <div key={i} className="h-[73px] parou-esqueleto rounded-none" />)}
            </div>
          </section>
        )}
        {!aPesquisar && eNovo && maisProcuradasPronto && maisProcuradas.length > 0 && (
          <section className="space-y-2" data-teste="mais-procuradas">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[#111111]">{t('Mais procuradas')}</h2>
              <span className="text-xs text-[#5C5C5C]">{t('Na PAROU, últimos 30 dias')}</span>
            </div>
            <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
              {maisProcuradas.map((line) => (
                <LineCard
                  key={line.id}
                  line={line}
                  onClick={() => abrirLinha(line.id)}
                  isFavorite={favoriteLineIds.includes(line.id)}
                  onToggleFavorite={(e, id) => { e.stopPropagation(); toggleFavoriteLine(id); }}
                  mostrarOperador
                />
              ))}
            </div>
          </section>
        )}

        {/* Pesquisas recentes (só com a pesquisa vazia) */}
        {!aPesquisar && pesquisas.length > 0 && (
          <section className="space-y-2" data-teste="pesquisas-recentes">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-[#5C5C5C] flex items-center gap-1.5">
                <History className="w-4 h-4" aria-hidden="true" /> {t('Pesquisas recentes')}
              </h2>
              <button
                onClick={() => { esquecerPesquisas(); setPesquisas([]); }}
                className="text-[12px] font-semibold text-[#5C5C5C] min-h-[36px] px-1 cursor-pointer"
              >
                {t('Limpar')}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pesquisas.map((q) => (
                <button
                  key={q}
                  onClick={() => { setSearchQuery(q); setCurrentPage(1); }}
                  className="h-9 px-3 rounded-full bg-[#F4F4F2] text-[13px] font-semibold text-[#111111] cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Favoritos */}
        {!aPesquisar && linhasFavoritasMostradas.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[#111111]">
                {t('Favoritas')}
              </h2>
              <span className="font-condensada text-[13px] font-bold text-[#5C5C5C] tabular-nums">
                {linhasFavoritasMostradas.length}
              </span>
            </div>

            <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
              {linhasFavoritasMostradas.map(({ chave, line, sentido }) => (
                <LineCard
                  key={chave}
                  line={line}
                  sentido={sentido}
                  onClick={() => abrirLinha(line.id, sentido)}
                  isFavorite={true}
                  onToggleFavorite={(e, id) => {
                    e.stopPropagation();
                    if (sentido == null) toggleFavoriteLine(id);
                    else toggleSentido(id, sentido, [{ direction_id: sentido, headsign: line.destinations?.[0] }]);
                  }}
                />
              ))}
            </div>
          </section>
        )}

        {/* Sem localização: convite para ativar + as linhas que estavam perto da última vez */}
        {!aPesquisar && !userCoords && (
          <section className="rounded-[14px] border border-[#E6E6E3] p-4 flex items-start gap-3" data-teste="horarios-sem-localizacao">
            <div className="w-10 h-10 rounded-full bg-[#F4F4F2] flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5 text-[#111111]" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold text-[#111111] leading-snug">{t('Vê primeiro as linhas perto de ti')}</div>
              <p className="text-[13px] text-[#5C5C5C] mt-0.5 leading-snug">{t('Com a localização ligada, mostramos as próximas partidas das linhas à tua volta.')}</p>
              {erroLocalizacao && <p className="text-[12.5px] text-[#B42318] mt-1.5">{erroLocalizacao}</p>}
              <button
                onClick={ativarLocalizacao}
                disabled={aLocalizar}
                className="mt-2.5 h-10 px-3.5 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {aLocalizar ? <RefreshCw className="w-4 h-4 animate-spin" /> : <LocateFixed className="w-4 h-4" />}
                {aLocalizar ? t('A localizar…') : t('Ativar localização')}
              </button>
            </div>
          </section>
        )}
        {!aPesquisar && !userCoords && linhasUltimaVez.length > 0 && (
          <section className="space-y-2" data-teste="linhas-ultima-vez">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[#111111]">{t('Perto da última vez')}</h2>
              <span className="font-condensada text-[13px] font-bold text-[#5C5C5C] tabular-nums">{linhasUltimaVez.length}</span>
            </div>
            <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
              {linhasUltimaVez.map((line) => (
                <LineCard
                  key={line.id}
                  line={line}
                  onClick={() => abrirLinha(line.id)}
                  isFavorite={favoriteLineIds.includes(line.id)}
                  onToggleFavorite={(e, id) => { e.stopPropagation(); toggleFavoriteLine(id); }}
                  mostrarOperador
                />
              ))}
            </div>
          </section>
        )}

        {/* Perto de si */}
        {!aPesquisar && userCoords && (sortedNearLines.length > 0 || isDbLoading || !nearPronto) && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[#111111]">
                {t('Perto de ti')}
              </h2>
              {sortedNearLines.length > 0 && (
                <span className="font-condensada text-[13px] font-bold text-[#5C5C5C] tabular-nums">
                  {tn(upcomingNearLines.length, '{n} próxima', '{n} próximas')}
                </span>
              )}
            </div>

            {/* Aviso discreto por operador uma só vez no topo do grupo */}
            {outdatedNoticePertoDeSi && (
              <div className="px-3 py-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[8px] text-xs text-[#5C5C5C] flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-[#5C5C5C] stroke-[2] shrink-0" />
                <span>{t('Horários {op} podem estar desatualizados', { op: outdatedNoticePertoDeSi })}</span>
              </div>
            )}

            {/* A carregar durante importação ou próximas partidas (dos próximos 90 minutos) */}
            {!nearPronto && sortedNearLines.length === 0 && !isDbLoading ? (
              <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden" aria-hidden="true">
                {[0, 1, 2].map((i) => <div key={i} className="h-[76px] parou-esqueleto rounded-none" />)}
              </div>
            ) : isDbLoading && sortedNearLines.length === 0 ? (
              <div className="p-4 border border-[#E6E6E3] rounded-[8px] text-xs text-[#5C5C5C] flex items-center justify-center gap-2 bg-[#FFFFFF]">
                <RefreshCw className="w-4 h-4 animate-spin text-[#111111] stroke-[2]" />
                <span>{dbLoadingMessage || 'A carregar horários…'}</span>
              </div>
            ) : upcomingNearLines.length > 0 ? (
              <>
              <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
                {upcomingNearLines.map((line) => (
                  <LineCard
                    key={line.id}
                    line={line}
                    onClick={() => abrirLinha(line.id)}
                    isFavorite={favoriteLineIds.includes(line.id)}
                    onToggleFavorite={(e, id) => {
                      e.stopPropagation();
                      toggleFavoriteLine(id);
                    }}
                  />
                ))}
              </div>
              <FonteOperador ids={[...upcomingNearLines, ...laterNearLines].map((l) => l.feed_id || l.operator_id)} />
              </>
            ) : (
              <div className="p-4 border border-[#E6E6E3] rounded-[8px] text-xs text-[#5C5C5C] text-center bg-[#FFFFFF]">
                {t('Sem partidas previstas nos próximos 90 minutos.')}
              </div>
            )}

            {/* Grupo Mais tarde (> 90 min, ex.: linhas noturnas 7M, 8M) com hora em grande */}
            {laterNearLines.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-sm font-semibold text-[#5C5C5C] uppercase tracking-wide font-condensada">
                    {t('Mais tarde')}
                  </h3>
                  <span className="text-xs text-[#5C5C5C]">
                    {t('Horário previsto')}
                  </span>
                </div>

                <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
                  {laterNearLines.map((line) => (
                    <LineCard
                      key={line.id}
                      line={line}
                      onClick={() => abrirLinha(line.id)}
                      isFavorite={favoriteLineIds.includes(line.id)}
                      onToggleFavorite={(e, id) => {
                        e.stopPropagation();
                        toggleFavoriteLine(id);
                      }}
                      showExactTimeAsBig={true}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* As tuas linhas: as que mais abres (as mais recentes pesam mais) */}
        {!aPesquisar && !aguardarPerto && tuasLinhasVisiveis.length > 0 && (
          <section className="space-y-2" data-teste="tuas-linhas">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-semibold text-[#111111]">{t('As tuas linhas')}</h2>
              <span className="text-xs text-[#5C5C5C]">{t('Mais vistas')}</span>
            </div>
            <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
              {tuasLinhasVisiveis.map((line) => (
                <LineCard
                  key={line.id}
                  line={line}
                  onClick={() => abrirLinha(line.id)}
                  isFavorite={favoriteLineIds.includes(line.id)}
                  onToggleFavorite={(e, id) => { e.stopPropagation(); toggleFavoriteLine(id); }}
                  mostrarOperador
                />
              ))}
            </div>
          </section>
        )}

        {/* Todas as Linhas */}
        {!aguardarPerto && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="shrink-0 flex items-baseline gap-2 text-[18px] font-semibold text-[#111111]">
              {aPesquisar ? t('Resultados') : t('Todas as linhas')}
              {allLinesTotal > 0 && (
                <span className="font-condensada text-[13px] font-bold text-[#5C5C5C] tabular-nums">
                  {allLinesTotal}
                </span>
              )}
            </h2>
            <BotaoCidades escolhidas={cidades} onAbrir={() => setSeletorAberto(true)} className="min-w-0 shrink" />
          </div>
          {cidades.length > 0 && ampliar && (
            <p className="text-[12.5px] text-[#5C5C5C] flex flex-wrap items-center gap-x-2" data-teste="aviso-todo-o-pais">
              <span>{t('A mostrar as linhas de todo o país.')}</span>
              <button type="button" onClick={() => setAmpliar(false)} className="min-h-[36px] font-semibold text-[#111111] underline underline-offset-2 cursor-pointer">
                {t('Voltar às minhas cidades')}
              </button>
            </p>
          )}

          {isDbLoading || isAllLinesLoading ? (
            <div className="p-8 text-center text-xs text-[#5C5C5C] flex items-center justify-center gap-2 border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF]">
              <RefreshCw className="w-5 h-5 animate-spin text-[#111111]" />
              <span>{dbLoadingMessage || 'A carregar horários…'}</span>
            </div>
          ) : estadoTodas === 'erro' ? (
            <div className="p-6 text-center text-sm text-[#5C5C5C] border border-[#E6E6E3] rounded-[8px]" data-teste="linhas-erro" role="alert">
              <p className="font-semibold text-[#111111]">{t('Não foi possível carregar as linhas.')}</p>
              <p className="mt-1 text-[13px]">{t('Verifica a ligação e tenta outra vez.')}</p>
              <button
                type="button"
                onClick={() => loadAllLines(searchQuery, selectedMode, currentPage)}
                data-teste="linhas-tentar"
                className="mt-3 mx-auto flex items-center justify-center min-h-[44px] px-4 rounded-[10px] bg-[#111111] text-[13.5px] font-semibold text-[#FFFFFF] cursor-pointer"
              >
                {t('Tentar outra vez')}
              </button>
            </div>
          ) : allLines.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5C5C5C] border border-[#E6E6E3] rounded-[8px]" data-teste="sem-linhas">
              {cidadesEfetivas.length > 0
                ? (aPesquisar || selectedMode !== 'Todos'
                  ? t('Nenhuma linha em {cidades} para esta pesquisa.', { cidades: listaDeCidades(cidadesEfetivas, t('e')) })
                  : t('Ainda não temos linhas de {cidades}.', { cidades: listaDeCidades(cidadesEfetivas, t('e')) }))
                : t('Sem linhas para os filtros indicados.')}
              {cidadesEfetivas.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAmpliar(true)}
                  data-teste="procurar-todo-o-pais"
                  className="mt-3 mx-auto flex items-center justify-center min-h-[44px] px-4 rounded-[10px] bg-[#F4F4F2] text-[13.5px] font-semibold text-[#111111] cursor-pointer"
                >
                  {t('Procurar em todo o país')}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="border border-[#E6E6E3] rounded-[8px] bg-[#FFFFFF] divide-y divide-[#E6E6E3] overflow-hidden">
                {allLines.map((line) => (
                  <LineCard
                    key={line.id}
                    mostrarOperador
                    line={line}
                    onClick={() => abrirLinha(line.id)}
                    isFavorite={favoriteLineIds.includes(line.id)}
                    onToggleFavorite={(e, id) => {
                      e.stopPropagation();
                      toggleFavoriteLine(id);
                    }}
                  />
                ))}
              </div>

              {aPesquisar && cidadesEfetivas.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAmpliar(true)}
                  data-teste="procurar-todo-o-pais"
                  className="w-full min-h-[44px] text-[13px] font-semibold text-[#5C5C5C] underline underline-offset-2 cursor-pointer"
                >
                  {t('Não encontras a linha? Procurar em todo o país')}
                </button>
              )}

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 text-xs">
                  <button
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-[8px] bg-[#F4F4F2] hover:bg-[#E6E6E3] disabled:opacity-60 font-semibold cursor-pointer min-h-[36px]"
                  >
                    {t('Anterior')}
                  </button>

                  <span className="font-condensada text-[13px] text-[#5C5C5C] tabular-nums">
                    {t('Página {a} de {b}', { a: currentPage, b: totalPages })}
                  </span>

                  <button
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 rounded-[8px] bg-[#F4F4F2] hover:bg-[#E6E6E3] disabled:opacity-60 font-semibold cursor-pointer min-h-[36px]"
                  >
                    {t('Seguinte')}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
        )}
      </div>

      <SeletorCidades aberto={seletorAberto} onFechar={() => setSeletorAberto(false)} escolhidas={cidades} onMudar={mudarCidades} />

      {/* Line Detail Modal */}
      {linhaDaFolha && (
        <LineDetailModal
          aberta={Boolean(selectedLineId)}
          lineId={linhaDaFolha}
          onClose={() => { if (linhaDoEndereco) linhaDoEndereco.id = null; setSelectedLineId(null); }}
          userCoords={userCoords}
          isFavorite={favoriteLineIds.includes(linhaDaFolha)}
          onToggleFavorite={(id) => toggleFavoriteLine(id)}
          sentidosGuardados={sentidosGuardados(favoritosLocais, linhaDaFolha)}
          sentidoInicial={sentidoAberto}
          onToggleSentido={(sentido, todos, meta) => toggleSentido(linhaDaFolha, sentido, todos, meta)}
        />
      )}
    </div>
  );
};
