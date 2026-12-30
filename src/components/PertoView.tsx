import { chipLegivel } from '../utils/contraste';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import L from 'leaflet';
import { 
  Compass, 
  Search, 
  X, 
  ZoomIn, 
  ZoomOut, 
  Clock, 
  AlertTriangle, 
  Star, 
  ChevronUp, 
  ChevronDown, 
  Bus, 
  Train, 
  Ship, 
  Radio, 
  RefreshCw, 
  Crosshair,
  LocateFixed,
  Maximize2,
  Minimize2,
  CornerDownRight,
  Footprints,
  MapPin,
  MapPinOff,
  TrainFront,
  TrainFrontTunnel,
  TramFront,
  Navigation,
  ArrowLeft,
  ChevronRight,
  Plus,
  RotateCcw,
  History
} from 'lucide-react';
import { useUserLocation, jaDeuLocalizacao, ultimaPosicaoDoAparelho } from '../hooks/useUserLocation';
import FonteOperador from './FonteOperador';
import { SeletorDias, proximosDias, HorarioDoDiaPainel } from './HorarioDoDia';
import { AutocarroNaoPassou, rotuloNaoPassou } from './AutocarroNaoPassou';
import { ComprovativoAtraso, temComprovativo } from './ComprovativoAtraso';
import { AvisosGreve, EtiquetaGreve, HoraDeNEmN, type ResumoGreve } from './GreveNoHorario';
import { estadoDaListaPerto } from '../utils/estadoPerto';

/** Rótulo do tipo de aviso (quando o título ainda não foi traduzido para a língua da app) */
const ROTULO_TIPO_AVISO: Record<string, string> = {
  greve: 'Greve', 'interrupção': 'Interrupção do serviço', 'linha suspensa': 'Linha suspensa', cancelamento: 'Viagens canceladas',
  desvio: 'Desvio', obras: 'Obras', 'alteração de percurso': 'Desvio', 'alteração de horário': 'Novo horário',
  'atraso significativo': 'Atrasos', 'paragem encerrada': 'Paragem fechada', 'reforço de serviço': 'Reforço',
  'novo horário': 'Novo horário',
};
/** Título do aviso na língua da app: o original em português, a tradução do servidor, ou o tipo do aviso */
function tituloDoAviso(a: any): string {
  const pt = tituloDeAviso(String(a?.título || a?.title || ''));
  if (idioma === 'pt') return pt;
  return tituloDeAviso(a?.titulos?.[idioma] || '') || t(ROTULO_TIPO_AVISO[a?.tipo] || 'Aviso');
}

/** Onde a partida acaba de facto: na greve, a última estação que funciona (ex.: Senhora da Hora em vez de Fórum Maia) */
function destinoReal(dep: any, destino: string): string {
  return dep?.greve === 'reduzido' && dep?.greveAte ? formatTransitName(String(dep.greveAte)) : destino;
}
const etiquetaGreve = (dep: any, destino: string) => dep?.greve
  // O espaço separa-a do operador e desaparece quando a etiqueta passa para a linha de baixo
  ? <>{' '}<EtiquetaGreve estado={dep.greve} ate={dep.greveAte} destinoDeSempre={dep.greveAte ? destino : undefined} className="align-middle" /></>
  : null;

/** As 3 partidas do cartão de uma paragem: primeiro as que se realizam (numa greve, as sem serviço vão para o fim) */
/** Com localização, quantas paragens das mais perto aparecem antes das guardadas */
const PERTO_PRIMEIRO = 3;

function partidasDoCartao(deps: any[]): Array<{ primeira: any; seguintes: string[] }> {
  const ordem = sortDepartures(deps);
  const boas = [...ordem.filter((d: any) => d?.greve !== 'sem-servico'), ...ordem.filter((d: any) => d?.greve === 'sem-servico')];
  return agruparPartidas(boas, (d: any) => [d.operatorId || '', d.lineCode || d.route_short_name || '', String(d.destination || d.headsign || '').toLowerCase().trim(), d.greve || '', d.greveCada || ''].join('|')).slice(0, 3);
}
import { agruparPartidas } from '../utils/agruparPartidas';
import { ordenarPerto } from '../utils/ordemPerto';
import { passagensUnir, juntarPartidasUnir, partidasParaMostrar, codigosUnir, viagemUnir, motivosFalhaUnir, type PassagemUnir } from '../services/unirAmp';
import { 
  fetchNearbyTransit, 
  searchDestinations, 
  planTransitRoute,
  caminhoAPe,
  getFavoriteStopIds,
  toggleFavoriteStopId,
  getFavoriteLineIds,
  toggleFavoriteLineId,
  type DadosLinhaFavorita
} from '../services/pertoApi';
import { 
  NearbyStopItem, 
  NearbyVehicleItem, 
  TransitRouteOption, 
  DestinationSuggestion,
} from '../types/perto';
import { CentralAlert } from '../types/alerts';
import { LineChip } from './LineChip';
import { CartaoPartida } from './CartaoPartida';
import { corDaLinha } from '../data/coresOperadores';
import { FavoritasSemLocalizacao, ParagensRapidas, paragensFavoritas, resolverNomesParagensFixadas, type ParagemFavorita } from './FavoritasSemLocalizacao';
import { AvisoPartida, AvisoPartidaParagem } from './AvisoPartida';
import { EstadoPartida, PodeNaoPassar } from './EstadoPartida';
import { AvisoQuadra } from './AvisoQuadra';
import { FrescuraDados } from './FrescuraDados';
import { minutosAtePartida } from '../utils/frescura';
import { pushSuportado } from '../services/notifications';
import { EtiquetaAtraso } from './EtiquetaAtraso';
import { minutosAte } from '../utils/minutos';
import { tituloDeAviso } from '../utils/textoAviso';
import { abertura } from '../utils/abertura';
import { ALTURA_MAPA_MAIOR, useMapaMaior } from '../utils/mapaMaior';
import { AvisoMesmaHora } from './AvisoMesmaHora';
import { InputPesquisa } from './InputPesquisa';
import { ConteudoSugestao } from './SugestaoDestino';
import { DestinosRecentes } from './DestinosRecentes';
import { registarDestino } from '../utils/destinosRecentes';
import { PesquisaEcraInteiro, type EstadoPesquisa } from './PesquisaEcraInteiro';
import { useEcraLargo } from '../hooks/useEcraLargo';
import { OpcaoRota } from './OpcaoRota';
import { usePartilha, usePartilhaPosicao, PartilhaEmCurso } from './PartilhaViagem';
import type { MapaViagem } from './RotaVariosDestinos';
import { linhaVazia, type LinhaEditor } from '../services/rotaVarios';
// Vários destinos e o editor de paragens só carregam quando se abrem (não fazem falta ao abrir o Perto)
const RotaVariosDestinos = React.lazy(() => import('./RotaVariosDestinos').then((m) => ({ default: m.RotaVariosDestinos })));
const EditorParagens = React.lazy(() => import('./EditorParagens').then((m) => ({ default: m.EditorParagens })));
import { MAX_DESTINOS, calcularTroco, novoUid, ordenarOpcoes, textoSemLigacao, type DestinoViagem, type LongeDeParagens } from '../services/rotaVarios';
import { textoMetros, traduzirDistancia } from '../utils/distancia';
import { opcoesComUnir } from '../services/hibridasUnir';
import { registarProcura } from '../services/procuras';
import { anotar } from '../utils/rasto';
import { momentoDeValor } from '../services/momentoDeValor';
import { formatTransitName, sortDepartures, parseDepartureTime, destinoLegivel } from '../utils/transitFormatter';
import { t, tn, LOCALE, idioma } from '../i18n';
import { carregarCelulas, celulasDosLimites, paragensNosLimites, aoChegarCelula, type ParagemLeve, type Limites } from './paragensDoMapa';
import { observarRumo, ligarBussola, rumoAtual } from '../utils/bussola';
import { observarPosicaoSuave, posicaoSuaveAtiva } from '../utils/posicaoSuave';
import { NotaLocalizacao, FolhaLocalizacao } from './PrivacidadeLocalizacao';
import { Folha } from './Folha';
import { desvioSobrepostos, pinosNoRaio, type PontoEcra } from '../utils/desvioParagens';
import { VeiculosNoMapa } from './VeiculosNoMapa';
import { CartaoMetro, MetroNoMapa, type MetroTocado } from './MetroNoMapa';
import { useABordo, PerguntaABordo, PainelABordo, ABordoNoMapa, CartaoAutocarro } from './ABordo';
import type { VeiculoLeve } from '../types/aBordo';
import { chaveDaPartida } from '../utils/chaveLinha';
import { descodificarPolilinha, trocosDoPercurso } from '../utils/caminho';
import { AvisoPrecisaoMapa } from './AvisoPrecisaoMapa';
import { useQualidadeGps } from '../utils/qualidadeGps';
import { zonaSemHorarios, HORARIOS_SIGA } from '../utils/zonasSemHorarios';
import { useSemRede } from '../hooks/useSemRede';

// Pontos de partida para quem ainda não ativou a localização (os nomes portugueses nunca se traduzem)
const PONTOS_PARTIDA: Array<{ nome: string; cidade: string; lat: number; lon: number; tipo: 'comboio' | 'metro' }> = [
  { nome: 'Cais do Sodré', cidade: 'Lisboa', lat: 38.7060, lon: -9.1446, tipo: 'comboio' },
  { nome: 'Marquês de Pombal', cidade: 'Lisboa', lat: 38.7253, lon: -9.1500, tipo: 'metro' },
  { nome: 'Trindade', cidade: 'Porto', lat: 41.1525, lon: -8.6090, tipo: 'metro' },
  { nome: 'Campanhã', cidade: 'Porto', lat: 41.1486, lon: -8.5856, tipo: 'comboio' },
  { nome: 'Coimbra-B', cidade: 'Coimbra', lat: 40.2224, lon: -8.4352, tipo: 'comboio' },
  { nome: 'Braga', cidade: 'Braga', lat: 41.5480, lon: -8.4345, tipo: 'comboio' },
];

interface PertoViewProps {
  onSelectLineInSchedules?: (lineCode: string) => void;
  initialDestination?: { title: string; lat: number; lon: number } | null;
  onClearInitialDestination?: () => void;
  /** Abre os Favoritos (que vivem dentro do Perto) */
  onAbrirFavoritos?: () => void;
  totalFavoritos?: number;
  /** Abre a página de privacidade */
  onAbrirPrivacidade?: () => void;
  /** Abre os Alertas (o aviso no topo do Perto leva lá) */
  onAbrirAlertas?: () => void;
}

// Normalize transport mode
// Símbolo e cor de cada tipo de transporte (mapa e cabeçalho da paragem)
const SVG_BUS = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg>';
const SVG_COMBOIO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/></svg>';
const SVG_BARCO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10.2V14"/><path d="M12 2v3"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M19.4 20A11.6 11.6 0 0 0 21 14l-8.2-3.6a2 2 0 0 0-1.6 0L3 14a11.6 11.6 0 0 0 2.8 7.8"/><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/></svg>';
const SVG_METRO = '<span style="font:800 14px/1 \'Plus Jakarta Sans\', system-ui, sans-serif;color:#fff;letter-spacing:-.02em">M</span>';
/** "A carregar horários… 3/12" → traduz a frase e deixa o contador */
function traduzirCarregamento(msg: string): string {
  const m = /^(A carregar horários…)\s*(.*)$/.exec(msg);
  return m ? `${t(m[1])}${m[2] ? ' ' + m[2] : ''}` : t(msg);
}
/** Etiquetas dos percursos que vêm do servidor ("Direto", "2 transbordos", "A pé") */
function traduzirBadge(label: string): string {
  const m = /^(\d+) transbordos?$/.exec(label);
  return m ? tn(+m[1], '{n} transbordo', '{n} transbordos') : t(label);
}

export const ESTILO_MODO: Record<'Autocarro' | 'Metro' | 'Comboio' | 'Barco', { cor: string; plural: string; simbolo: string }> = {
  Autocarro: { cor: '#111111', plural: 'Autocarros', simbolo: SVG_BUS },
  Metro: { cor: '#D92D20', plural: 'Metros', simbolo: SVG_METRO },
  Comboio: { cor: '#1F7A3A', plural: 'Comboios', simbolo: SVG_COMBOIO },
  Barco: { cor: '#0E7490', plural: 'Barcos', simbolo: SVG_BARCO },
};

export function normalizeTransportMode(modeStr: string = ''): 'Autocarro' | 'Metro' | 'Comboio' | 'Barco' {
  const m = String(modeStr || '').toLowerCase();
  if (m.includes('metro') || m.includes('subway') || m.includes('tram') || m.includes('mst')) return 'Metro';
  if (m.includes('comboio') || m.includes('train') || m.includes('rail') || m.includes('fertagus') || m.includes('cp')) return 'Comboio';
  if (m.includes('barco') || m.includes('ferry') || m.includes('fluvial') || m.includes('navio')) return 'Barco';
  return 'Autocarro';
}

function isValidCoordinate(lat: unknown, lon: unknown): lat is number {
  if (lat === null || lat === undefined || lon === null || lon === undefined) return false;
  const nLat = Number(lat);
  const nLon = Number(lon);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLon) &&
    !isNaN(nLat) &&
    !isNaN(nLon) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLon >= -180 &&
    nLon <= 180
  );
}

// Ícones das paragens partilhados (um por tipo e estado): criar um novo por marcador a cada
// atualização era a maior fatia do trabalho do mapa
const iconesParagem = new Map<string, L.DivIcon>();
function iconeParagem(
  modo: 'Autocarro' | 'Metro' | 'Comboio' | 'Barco',
  selecionada: boolean,
  extra = false,
  rumo?: number,
  nOperadores = 1,
): L.DivIcon {
  const rumoChave = rumo != null && Number.isFinite(rumo) ? String(Math.round(rumo)) : '';
  const chave = `${modo}|${selecionada ? 1 : 0}|${extra ? 1 : 0}|${rumoChave}|${nOperadores > 1 ? nOperadores : 1}`;
  let icone = iconesParagem.get(chave);
  if (!icone) {
    const estilo = ESTILO_MODO[modo] || ESTILO_MODO.Autocarro;
    const tamanho = selecionada ? 34 : 26;
    const chevron = rumoChave
      ? `<span class="parou-pg-rumo" style="transform:rotate(${rumoChave}deg)"></span>`
      : '';
    const ops = nOperadores > 1 ? `<span class="parou-pg-ops">${nOperadores}</span>` : '';
    icone = L.divIcon({
      className: 'custom-stop-marker-icon',
      html: `
        <div class="parou-pg${selecionada ? ' parou-pg-sel' : ''}${extra ? ' parou-pg-extra' : ''}" title="${estilo.plural}" style="width:${tamanho}px;height:${tamanho}px;background:${estilo.cor};border:2px solid #FFFFFF;border-radius:9999px;display:flex;align-items:center;justify-content:center;box-shadow:${selecionada ? '0 0 0 3px var(--cor-destaque,#FF6B1A), 0 4px 10px rgba(0,0,0,0.3)' : '0 2px 6px rgba(0,0,0,0.28)'};cursor:pointer;transition:transform .15s">
          ${estilo.simbolo}${chevron}${ops}
        </div>
      `,
      iconSize: [tamanho, tamanho],
      iconAnchor: [tamanho / 2, tamanho / 2],
    });
    iconesParagem.set(chave, icone);
  }
  return icone;
}

function nOperadoresDe(stop: { operators?: string[]; operatorName?: string; op?: string }): number {
  if (stop.operators && stop.operators.length) return new Set(stop.operators).size;
  return 1;
}

// Paragens por onde se arrasta o mapa (além das que já vêm "perto de ti")
const ZOOM_MIN_EXTRAS = 15;        // mais afastado que isto seria um mar de marcadores
const MAX_EXTRAS_NOVOS = 400;      // marcadores a desenhar de cada vez (primeiro os do ecrã)
const MAX_EXTRAS_TOTAL = 450;      // teto de marcadores extra no mapa
const MARGEM_EXTRAS = 0.5;         // carrega e desenha meio ecrã além de cada lado
const MODO_DO_FILTRO = { autocarro: 'Autocarro', metro: 'Metro', comboio: 'Comboio', barco: 'Barco' } as const;

function limitesDoMapa(map: L.Map, margem: number): Limites {
  const b = map.getBounds().pad(margem);
  return { sul: b.getSouth(), oeste: b.getWest(), norte: b.getNorth(), este: b.getEast() };
}

/** Distância ao utilizador no formato do servidor; vazia se ainda não há posição */
function distanciaParaItem(de: { latitude: number; longitude: number } | null | undefined, lat: number, lon: number) {
  if (!de) return { distanceMeters: 0, formattedDistance: '', walkingMinutes: 0 };
  const m = Math.round(metrosEntre(de, { latitude: lat, longitude: lon }));
  if (!Number.isFinite(m)) return { distanceMeters: 0, formattedDistance: '', walkingMinutes: 0 };
  return {
    distanceMeters: m,
    formattedDistance: m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`,
    walkingMinutes: Math.max(1, Math.round(m / 80)),
  };
}

/** Paragem "leve" (só nome, sítio e modo) como cartão; as partidas chegam logo a seguir pelo painel */
function itemDeParagemLeve(p: ParagemLeve, de: { latitude: number; longitude: number } | null | undefined): NearbyStopItem {
  return {
    id: p.id,
    name: p.nome,
    operatorId: '',
    operatorName: p.op,
    transportMode: p.modo,
    latitude: p.lat,
    longitude: p.lon,
    locality: '',
    district: '',
    ...distanciaParaItem(de, p.lat, p.lon),
    lines: [],
    nextDepartures: [],
    activeAlerts: [],
    ...(p.unir?.length ? { unirIds: p.unir } : {}),
    ...(p.operators?.length ? { operators: p.operators } : {}),
    ...(typeof p.bearingDeg === 'number' ? { bearingDeg: p.bearingDeg } : {}),
  };
}

/** Distância viva ao utilizador, no mesmo formato do servidor ("120 m", "1,4 km") */
function distanciaViva(de: { latitude: number; longitude: number } | null | undefined, stop: NearbyStopItem): { texto: string; minutos: number } | null {
  if (!de) return null;
  const m = Math.round(metrosEntre(de, stop));
  if (!Number.isFinite(m)) return null;
  return {
    texto: m >= 1000 ? `${new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(m / 1000)} km` : textoMetros(m),
    minutos: Math.max(1, Math.round(m / 80)),
  };
}

/** Texto preto ou branco, conforme a cor de fundo (para o número da linha no mapa) */
function corTextoSobre(fundo?: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(fundo || '').trim());
  if (!m) return '#FFFFFF';
  const n = parseInt(m[1], 16);
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L_ = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L_ > 0.4 ? '#111111' : '#FFFFFF';
}

function escaparHtmlMapa(t: string): string {
  return String(t || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

/** Desenha no mapa os troços de uma opção de viagem: a pé a tracejado, transporte a laranja com as paragens e o número da linha */
/** Etiquetas fixas do percurso que se tapam umas às outras: fica a primeira (embarque antes de chegada), as outras
 *  escondem-se até haver espaço (volta a ver depois de cada zoom ou deslocação). Tocar no ponto mostra-a na mesma. */
function desobstruirEtiquetas(map: L.Map) {
  const m = map as L.Map & { __desobstruir?: boolean };
  if (m.__desobstruir) { requestAnimationFrame(() => verEtiquetas(map)); return; }
  m.__desobstruir = true;
  let pendente = 0;
  const agendar = () => { cancelAnimationFrame(pendente); pendente = requestAnimationFrame(() => verEtiquetas(map)); };
  map.on('zoomend moveend layeradd', agendar);
  agendar();
}
function verEtiquetas(map: L.Map) {
  let caixas: DOMRect[] = [];
  try {
    const els = Array.from(map.getContainer().querySelectorAll<HTMLElement>('.leaflet-tooltip.parou-rota-tip'));
    for (const el of els) el.style.visibility = '';
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const tapa = caixas.some((c) => r.left < c.right + 2 && r.right > c.left - 2 && r.top < c.bottom + 2 && r.bottom > c.top - 2);
      if (tapa) el.style.visibility = 'hidden'; else caixas.push(r);
    }
  } catch { caixas = []; }
}

function desenharPercurso(grupo: L.LayerGroup, legs: TransitRouteOption['legs'], limites: L.LatLngTuple[], etiquetas: boolean) {
  const nomeTip = (nome: string, extra?: string) =>
    `<span style="font:600 13px/1.2 'Plus Jakarta Sans',system-ui,sans-serif">${escaparHtmlMapa(formatTransitName(nome))}${extra ? `<span style="font-weight:600;opacity:.92"> · ${escaparHtmlMapa(extra)}</span>` : ''}</span>`;

  legs.forEach((leg) => {
    const pts = (leg.pontos || []).filter((p) => isValidCoordinate(p.lat, p.lon));
    if (pts.length < 2) return;
    // Troço de transporte com desenho da estrada (ou do carril): segue-o; sem desenho, as paragens unidas em linha reta
    const estrada = leg.mode !== 'WALK' && leg.caminho ? descodificarPolilinha(leg.caminho).filter((p) => isValidCoordinate(p.lat, p.lon)) : [];
    const linha: L.LatLngTuple[] = estrada.length >= 2 ? estrada.map((p) => [p.lat, p.lon]) : pts.map((p) => [p.lat, p.lon]);
    linha.forEach((p) => limites.push(p));

    if (leg.mode === 'WALK') {
      const fundo = L.polyline(linha, { color: '#FFFFFF', weight: 8, opacity: 0.9, lineCap: 'round', interactive: false }).addTo(grupo);
      const pontos = L.polyline(linha, { color: '#111111', weight: 4, opacity: 0.85, dashArray: '1 9', lineCap: 'round', interactive: false }).addTo(grupo);
      // O servidor já manda o caminho pelas ruas (passeios, escadas, praças) nos pontos do troço; só um troço com 2 pontos
      // (resposta antiga, ou sem rede na zona) é que se pede à parte, e quando chega passa a segui-lo
      if (pts.length > 2) return;
      const a = pts[0], b = pts[pts.length - 1];
      void caminhoAPe(a.lat, a.lon, b.lat, b.lon).then((codificado) => {
        if (!codificado || !grupo.hasLayer(pontos)) return; // a opção mudou entretanto
        const ruas = descodificarPolilinha(codificado).filter((p) => isValidCoordinate(p.lat, p.lon)).map((p) => [p.lat, p.lon] as L.LatLngTuple);
        if (ruas.length < 2) return;
        fundo.setLatLngs(ruas);
        pontos.setLatLngs(ruas);
      });
      return;
    }

    // Troço de transporte: linha laranja com contorno branco
    L.polyline(linha, { color: '#FFFFFF', weight: 11, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(grupo);
    L.polyline(linha, { color: '#FF6B1A', weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(grupo);

    // Paragens intermédias
    pts.slice(1, -1).forEach((p) => {
      L.circleMarker([p.lat, p.lon], { radius: 3.5, color: '#FF6B1A', weight: 2, fillColor: '#FFFFFF', fillOpacity: 1, interactive: !!p.nome })
        .bindTooltip(nomeTip(p.nome || ''), { direction: 'top', offset: [0, -4], className: 'parou-rota-tip' })
        .addTo(grupo);
    });

    // Embarque e desembarque
    const primeiro = pts[0];
    const ultimo = pts[pts.length - 1];
    L.circleMarker([primeiro.lat, primeiro.lon], { radius: 8, color: '#111111', weight: 3, fillColor: '#FFFFFF', fillOpacity: 1 })
      .bindTooltip(nomeTip(leg.fromStopName || primeiro.nome || '', leg.departureTime), { permanent: etiquetas, direction: 'top', offset: [0, -8], className: 'parou-rota-tip' })
      .addTo(grupo);
    L.circleMarker([ultimo.lat, ultimo.lon], { radius: 8, color: '#111111', weight: 3, fillColor: '#FFFFFF', fillOpacity: 1 })
      .bindTooltip(nomeTip(leg.toStopName || ultimo.nome || '', leg.arrivalTime), { permanent: etiquetas, direction: 'bottom', offset: [0, 8], className: 'parou-rota-tip' })
      .addTo(grupo);

    // Número da linha a meio do percurso
    const meio = linha[Math.floor(linha.length / 2)];
    // as mesmas cores do chip da lista (5,5:1): antes, branco sobre o azul claro do metro (3:1)
    const { fundo, texto: textoChip } = chipLegivel(corDaLinha({ operatorName: leg.operatorName, routeColor: leg.lineColor, lineCode: leg.lineCode, lineName: leg.lineName }));
    L.marker(meio, {
      interactive: false,
      zIndexOffset: 500,
      icon: L.divIcon({
        className: 'parou-rota-linha',
        html: `<div style="display:inline-flex;align-items:center;justify-content:center;min-width:34px;height:22px;padding:0 6px;border-radius:5px;background:${fundo};color:${textoChip};border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,.35);font:700 13px/1 'Plus Jakarta Sans',Inter,sans-serif;white-space:nowrap">${escaparHtmlMapa(leg.lineCode || '')}</div>`,
        iconSize: [40, 22],
        iconAnchor: [20, 11],
      }),
    }).addTo(grupo);
  });
}

function safeFlyTo(map: L.Map | null, lat: number, lon: number, zoom?: number) {
  if (!map) return;
  if (!isValidCoordinate(lat, lon)) return;
  try {
    const curZoom = map.getZoom();
    const targetZoom = Number.isFinite(zoom) ? zoom! : curZoom;
    const distancia = map.getCenter().distanceTo([lat, lon]);
    // Já está ali: não mexe (o GPS manda posições a cada segundo)
    if (distancia < 15 && Math.abs(curZoom - targetZoom) < 0.01) return;
    // Pequenos ajustes deslizam; só os saltos grandes fazem o "voo"
    if (distancia < 2000) map.setView([lat, lon], targetZoom, { animate: true });
    else map.flyTo([lat, lon], targetZoom, { duration: 0.8 });
  } catch (err) {
    console.warn('[PertoView] safeFlyTo error:', err);
  }
}

// "Sentido Cordoaria · Hosp. S. João" (só vem quando há paragens com o mesmo nome)
/**
 * Partidas a mostrar na paragem: a próxima de cada linha (e sentido) — senão as linhas pouco
 * frequentes, como as da UNIR, nunca apareciam — mais as partidas seguintes até um limite.
 */
/** Campo da hora (24 h). `aoConfirmar` corre quando a hora é confirmada no seletor do telemóvel (evento «change» nativo:
 *  no Android ao tocar em «Definir», no iPhone em «Concluído»); serve para fechar o painel e deixar a lista à vista. No
 *  computador não corre (escrever a hora dá um «change» a cada número). */
const CampoHora: React.FC<{ valor: string; aoMudar: (v: string) => void; aoConfirmar?: () => void; rotulo: string; teste: string }> = ({ valor, aoMudar, aoConfirmar, rotulo, teste }) => {
  const ref = useRef<HTMLInputElement | null>(null);
  const confirmarRef = useRef(aoConfirmar);
  confirmarRef.current = aoConfirmar;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tatil = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (!tatil) return;
    const confirmar = () => { if (/^\d{2}:\d{2}$/.test(el.value)) confirmarRef.current?.(); };
    el.addEventListener('change', confirmar);
    return () => el.removeEventListener('change', confirmar);
  }, []);
  return (
    <input
      ref={ref}
      type="time"
      step={300}
      value={valor}
      onChange={(e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) aoMudar(e.target.value); }}
      aria-label={rotulo}
      data-teste={teste}
      className="font-condensada text-[18px] font-bold tabular-nums text-[#111111] bg-transparent outline-none min-w-[4.5rem] w-[7.25rem] cursor-pointer"
    />
  );
};

/** Dia e hora de Lisboa ("2026-11-27", "22:00") como instante (o browser pode estar noutro fuso) */
function instanteLisboa(data: string, hora: string, zona = 'Europe/Lisbon'): Date {
  const comoUtc = Date.parse(`${data}T${hora}:00Z`);
  const lx = new Date(comoUtc).toLocaleString('sv-SE', { timeZone: zona }).replace(' ', 'T');
  const desvio = Date.parse(`${lx}Z`) - comoUtc;
  return new Date(comoUtc - desvio);
}

/** Hora de agora + 5 min, arredondada aos 5 min ("19:25"), em Lisboa */
/** Açores: uma hora a menos (as horas que a pessoa escreve e vê são as de lá) */
const zonaDoLugar = (lon?: number): string => (typeof lon === 'number' && lon < -20 ? 'Atlantic/Azores' : 'Europe/Lisbon');

function horaDaquiA5Min(zona = 'Europe/Lisbon'): string {
  const d = new Date(Date.now() + 5 * 60_000);
  const [h, m] = d.toLocaleTimeString('en-GB', { timeZone: zona, hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number);
  return `${String(h).padStart(2, '0')}:${String(Math.floor(m / 5) * 5).padStart(2, '0')}`;
}

function escolherPartidas(ordenadas: any[], seguintes = 12): any[] {
  const vistas = new Set<string>();
  let extra = 0;
  return ordenadas.filter((d) => {
    const chave = `${d.lineCode || d.route_short_name || ''}|${String(d.destination || d.headsign || '').toLowerCase()}`;
    if (!vistas.has(chave)) { vistas.add(chave); return true; }
    if (extra < seguintes) { extra += 1; return true; }
    return false;
  });
}

/** Distância em metros entre dois pontos (suficiente para paragens que ficam no mesmo sítio) */
function metrosEntre(a: { latitude?: number | string; longitude?: number | string }, b: { latitude?: number | string; longitude?: number | string }): number {
  const la = Number(a.latitude), lo = Number(a.longitude), lb = Number(b.latitude), lp = Number(b.longitude);
  if (![la, lo, lb, lp].every(Number.isFinite)) return Infinity;
  const dy = (lb - la) * 111_320;
  const dx = (lp - lo) * 111_320 * Math.cos((la * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

function textoSentido(stop: NearbyStopItem): string {
  if (!stop.direction) return '';
  if (stop.arrivalsOnly) return stop.direction;
  return t('Sentido {d}', { d: stop.direction.split(' · ').map((d) => formatTransitName(d)).join(' · ') });
}

// Cache ao nível do módulo para manter os últimos dados ao trocar de aba
let lastNearbyStops: NearbyStopItem[] = [];
let lastNearbyVehicles: NearbyVehicleItem[] = [];
let lastNearbyAlerts: CentralAlert[] = [];
let ultimoRaioUsado = 0;
let ultimoFiltro: 'todos' | 'autocarro' | 'metro' | 'comboio' | 'barco' | 'favoritos' = 'todos';
// Vista do mapa e se segue o utilizador: ao voltar ao Perto fica tudo como estava
let ultimaVistaMapa: { lat: number; lon: number; zoom: number; t: number } | null = null;
let ultimoSeguir = true;

/** Rótulo do botão de uma partida (leitores de ecrã), na língua da app; «Linha de Braga» não fica «linha Linha de Braga» */
const rotuloPercurso = (codigo: string, destino: string): string =>
  /^linha\b/i.test(codigo) ? t('Ver o percurso da {l} para {d}', { l: codigo, d: destino }) : t('Ver o percurso da linha {l} para {d}', { l: codigo, d: destino });

/** Paragem aberta sem partidas: fica no registo do aparelho, para quem der uma nota baixa (utils/rasto.ts) */
const AnotarSemPartidas: React.FC<{ nome: string; rede: string }> = ({ nome, rede }) => { useEffect(() => { anotar('sem_partidas', `${nome} (${rede})`); }, [nome, rede]); return null; };

export const PertoView: React.FC<PertoViewProps> = ({
  initialDestination,
  onClearInitialDestination,
  onAbrirFavoritos,
  totalFavoritos = 0,
  onAbrirPrivacidade,
  onAbrirAlertas,
}) => {
  const { coords: userCoords, status: gpsStatus, activateLocation, setManualLocation, stopLocation, motivoBloqueio, semAvisoSistema, semSinalGps, afinarPosicao } = useUserLocation();
  // Janela "A tua localização" (o que se faz com ela e como a apagar)
  const [dialogoLocalizacao, setDialogoLocalizacao] = useState<boolean>(false);
  const botaoFavoritos = onAbrirFavoritos ? (
    <button
      type="button"
      onClick={onAbrirFavoritos}
      data-teste="abrir-favoritos"
      aria-label={totalFavoritos > 0 ? `${t('Favoritos')} (${totalFavoritos})` : t('Favoritos')}
      className="shrink-0 inline-flex items-center justify-center gap-1.5 h-10 min-w-[44px] px-3 rounded-full bg-[#F4F4F2] hover:bg-[#E6E6E3] border border-[#E6E6E3] text-[13px] font-bold text-[#111111] cursor-pointer"
    >
      <Star className="w-4 h-4 stroke-[2.2]" aria-hidden="true" />
      <span className="hidden min-[400px]:inline lg:inline">{t('Favoritos')}</span>
      {totalFavoritos > 0 && <span className="font-condensada text-[14px] tabular-nums text-[#5C5C5C]">{totalFavoritos}</span>}
    </button>
  ) : null;
  // Passos para desbloquear (aparecem quando "Ativar localização" não chega)
  const [ajudaLocalizacao, setAjudaLocalizacao] = useState<boolean>(false);
  const eIphone = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent || '');
  // App da Play (TWA): as versões sem «delegação da localização» nunca mostram o pedido de autorização e o GPS fica sem
  // resposta (registos de 26–27/11/2026: «android | permissão prompt», só erros de tempo). No Chrome a mesma página funciona.
  const naAppPlay = typeof document !== 'undefined' && String(document.referrer || '').startsWith('android-app://');
  const [permGeo, setPermGeo] = useState<string>('');
  useEffect(() => { if (gpsStatus === 'active') setAjudaLocalizacao(false); }, [gpsStatus]);
  // No fim das boas-vindas («Finalizar»): pede a localização no mesmo toque, se ainda não está ligada
  const gpsStatusRef = useRef(gpsStatus);
  gpsStatusRef.current = gpsStatus;
  useEffect(() => {
    const pedir = () => { if (gpsStatusRef.current === 'idle') activateLocation(true); };
    window.addEventListener('parou:pedir-localizacao', pedir);
    return () => window.removeEventListener('parou:pedir-localizacao', pedir);
  }, [activateLocation]);
  // Só na app da Play: que autorização o Chrome diz ter (para mostrar «Abrir no Chrome» quando a app não recebe a posição)
  useEffect(() => {
    if (!naAppPlay || gpsStatus === 'active' || typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let vivo = true;
    navigator.permissions.query({ name: 'geolocation' as PermissionName }).then((r) => { if (vivo) setPermGeo(r.state); }).catch(() => {});
    return () => { vivo = false; };
  }, [naAppPlay, gpsStatus]);
  // O Perto só mostra paragens quando há uma posição (GPS ou local escolhido)
  const localizacaoPronta = Boolean(userCoords) && gpsStatus === 'active';
  // Quem já deu a localização noutra visita: o mapa abre logo no tamanho final. Antes abria a 52% e encolhia para 42%
  // com animação quando chegava a posição, e a lista por baixo saltava 4 vezes (CLS medido a 16/12/2026).
  const [localizacaoJaDada] = useState(() => jaDeuLocalizacao());
  // Sem localização (16/12/2026, Dinis: «sem localização não deixa procurar percursos nem locais, e o mapa devia mostrar a
  // última posição do telemóvel»): a pesquisa «Para onde vais?» fica à vista; o percurso parte da última posição conhecida
  // (ou, se não houver, pergunta de onde partes). O mapa mostra essa última posição com a idade.
  const [ultimaPosAparelho] = useState(() => ultimaPosicaoDoAparelho());
  const destinoPendenteRef = useRef<DestinationSuggestion | null>(null);
  const pesquisaDestinoSemLocRef = useRef(false);
  // sem rede, as partidas vêm do que ficou guardado: nada de «Ao vivo»
  const semRede = useSemRede();
  // Partilhar a viagem: a partilha em curso e o envio da posição (só enquanto a app está aberta)
  const partilhaViagem = usePartilha();
  usePartilhaPosicao(userCoords, partilhaViagem);
  // «A bordo»: deteta (ou a pessoa diz) que vai num autocarro e acompanha-o. Só com GPS real (não com um local escolhido à mão)
  const aBordo = useABordo(userCoords, localizacaoPronta && !userCoords?.isManual);
  const [busTocado, setBusTocado] = useState<{ v: VeiculoLeve; agora: number } | null>(null);
  const [metroTocado, setMetroTocado] = useState<MetroTocado | null>(null);
  const aBordoNoMapa = aBordo.fase === 'a-bordo' && aBordo.paragens.length > 1;
  // O painel de baixo tem um só tamanho (27/11/2026: «há pessoas menos tecnológicas que não vão saber estender/diminuir
  // o tamanho dessa aba»): sem pega, sem arrastar e sem o botão de aumentar o mapa
  const mapaElRef = useRef<HTMLElement | null>(null);
  const painelRef = useRef<HTMLElement | null>(null);
  const [pesquisarLocal, setPesquisarLocal] = useState<boolean>(false);
  const [pedidoLento, setPedidoLento] = useState<boolean>(false);
  // Aviso no mapa quando a posição está pouco precisa ou sem sinal (ver utils/qualidadeGps.ts)
  const qualidadeGps = useQualidadeGps(gpsStatus === 'active' && Boolean(userCoords) && !userCoords?.isManual);
  const [aAfinarGps, setAAfinarGps] = useState<boolean>(false);
  const tentarOutraVezGps = () => {
    if (aAfinarGps) return;
    setAAfinarGps(true);
    afinarPosicao().catch(() => {}).finally(() => setAAfinarGps(false));
  };
  // Coordenadas arredondadas (~100 m): evita pedir paragens a cada atualização do GPS
  const chaveCoords = userCoords ? `${userCoords.latitude.toFixed(3)},${userCoords.longitude.toFixed(3)}` : '';
  const coordsRef = useRef(userCoords);
  coordsRef.current = userCoords;

  // Vindo da página pública de uma paragem (/?local=lat,lon&nome=…&paragem=id): centra ali e abre-a
  const paragemPendenteRef = useRef<{ id: string; lat: number; lon: number } | null>(null);
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const local = q.get('local');
      if (!local) return;
      const [lat, lon] = local.split(',').map(Number);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      const nome = (q.get('nome') || '').slice(0, 80);
      const paragem = q.get('paragem');
      if (paragem) paragemPendenteRef.current = { id: paragem, lat, lon };
      setManualLocation(lat, lon, nome || 'Paragem escolhida');
      const url = new URL(window.location.href);
      ['local', 'nome', 'paragem'].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [stops, setStops] = useState<NearbyStopItem[]>(lastNearbyStops);
  const [vehicles, setVehicles] = useState<NearbyVehicleItem[]>(lastNearbyVehicles);
  const [contextualAlerts, setContextualAlerts] = useState<CentralAlert[]>(lastNearbyAlerts);
  const [isLoadingNearby, setIsLoadingNearby] = useState<boolean>(lastNearbyStops.length === 0);
  const [isDbLoading, setIsDbLoading] = useState<boolean>(false);
  const [falhouCarregar, setFalhouCarregar] = useState<boolean>(false);
  // Abertura animada: sai quando há paragens para mostrar, quando falhou, ou logo se não houver localização a caminho
  const semLocalizacaoACaminho = !userCoords && gpsStatus !== 'requesting' && !localizacaoJaDada;
  useEffect(() => { abertura(stops.length > 0 || falhouCarregar || isDbLoading || semLocalizacaoACaminho); }, [stops.length, falhouCarregar, isDbLoading, semLocalizacaoACaminho]);
  const [dbLoadingMessage, setDbLoadingMessage] = useState<string>('A carregar horários…');
  const [selectedRadius, setSelectedRadius] = useState<number>(1000);
  const [raioUsado, setRaioUsado] = useState<number>(ultimoRaioUsado);
  const [activeFilterTab, setActiveFilterTab] = useState<'todos' | 'autocarro' | 'metro' | 'comboio' | 'barco' | 'favoritos'>(ultimoFiltro);
  const [selectedStop, setSelectedStop] = useState<NearbyStopItem | null>(null);
  // Partidas pedidas à parte quando a paragem escolhida não as trouxe na lista do "Perto"
  const [partidasExtra, setPartidasExtra] = useState<{ id: string; deps: any[]; aCarregar: boolean; modo?: string; greves?: ResumoGreve[]; tempoRealIndisponivel?: boolean; jaPassaram?: string[] } | null>(null);
  // Ver as partidas a outra hora (26/11/2026: «saio do trabalho às 22:00, como vejo as partidas dessa hora ou a última?»).
  // null = agora (em direto); 'hora' = a partir de um dia e hora; 'ultimas' = a última partida de cada linha nesse dia.
  const [horaVer, setHoraVer] = useState<{ modo: 'hora'; data: string; hora: string } | { modo: 'ultimas'; data: string } | null>(null);
  const [seletorHora, setSeletorHora] = useState(false);
  const [tentativaHora, setTentativaHora] = useState(0);
  // Percurso aberto: «Horário do dia nesta paragem» (índice do dia; null = fechado)
  const [horarioLinhaDia, setHorarioLinhaDia] = useState<number | null>(null);
  // Rotas a outra hora: «sair às» (null = agora)
  const [partidaRota, setPartidaRota] = useState<{ data: string; hora: string } | null>(null);
  const [seletorPartida, setSeletorPartida] = useState(false);
  const partidaRotaRef = useRef(partidaRota);
  partidaRotaRef.current = partidaRota;
  // Escolher a transportadora (30/12/2026, pedido na Comunidade): os operadores que servem esta viagem e o escolhido
  const [operadoresRota, setOperadoresRota] = useState<Array<{ id: string; nome: string }>>([]);
  const [operadorRota, setOperadorRota] = useState<{ id: string; nome: string } | null>(null);
  const [seletorOperador, setSeletorOperador] = useState(false);
  const operadorRotaRef = useRef(operadorRota);
  operadorRotaRef.current = operadorRota;
  /** Destino para que a lista e a escolha valem: noutro destino volta-se a «todos» */
  const destinoDosOperadoresRef = useRef('');
  const chaveHoraVer = horaVer ? (horaVer.modo === 'hora' ? `h|${horaVer.data}|${horaVer.hora}` : `u|${horaVer.data}`) : 'agora';
  // Ver as partidas de uma paragem é um momento de valor (o convite para instalar pode aparecer a seguir)
  const paragemComPartidas = partidasExtra && !partidasExtra.aCarregar && partidasExtra.deps.length > 0 ? partidasExtra.id : null;
  useEffect(() => { if (paragemComPartidas) momentoDeValor('paragem'); }, [paragemComPartidas]);
  const [favoriteStopIds, setFavoriteStopIds] = useState<Set<string>>(new Set());
  // UNIR: horário do dia pedido à AMP pelo telemóvel (por paragem da lista)
  const [unirPorParagem, setUnirPorParagem] = useState<Record<string, { t: number; ok: boolean; aCarregar: boolean; passagens: PassagemUnir[] }>>({});
  const unirPedidosRef = useRef<Set<string>>(new Set());
  const [tiqueUnir, setTiqueUnir] = useState(0);

  // Search & Navigation
  const [destinationQuery, setDestinationQuery] = useState<string>('');
  const [suggestions, setSuggestions] = useState<DestinationSuggestion[]>([]);
  const [searchFocused, setSearchFocused] = useState<boolean>(false);
  // Estado da pesquisa de locais (para o ecrã inteiro do telemóvel dizer «A procurar…», «Não encontrámos» ou o erro)
  const [estadoPesquisa, setEstadoPesquisa] = useState<EstadoPesquisa>('pronto');
  const [pesquisaNonce, setPesquisaNonce] = useState(0);
  const ecraLargo = useEcraLargo();
  const [selectedDestination, setSelectedDestination] = useState<DestinationSuggestion | null>(null);
  const [calculatedRoutes, setCalculatedRoutes] = useState<TransitRouteOption[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<TransitRouteOption | null>(null);
  // Opção de viagem aberta (passo a passo e avisos): nenhuma até a pessoa tocar numa
  const [rotaAbertaId, setRotaAbertaId] = useState<string | null>(null);
  // Abrir uma opção de viagem é um momento de valor (o convite para instalar pode aparecer a seguir)
  useEffect(() => { if (rotaAbertaId) momentoDeValor('rota'); }, [rotaAbertaId]);
  // Um só estado para o pedido de percursos: antes eram dois interruptores e uma falha de rede acabava como «Sem ligações
  // encontradas» (a dizer que não há transportes, quando o que falhou foi o pedido)
  const [estadoRotas, setEstadoRotas] = useState<'parado' | 'a-calcular' | 'pronto' | 'erro'>('parado');
  const isCalculatingRoutes = estadoRotas === 'a-calcular';
  const rotasCalculadas = estadoRotas === 'pronto' || estadoRotas === 'erro';
  const [longeRota, setLongeRota] = useState<LongeDeParagens | undefined>(undefined);
  const pedidoRotasRef = useRef(0);
  const partidaRotasRef = useRef(Date.now());
  // Vários destinos (até 5): a lista vive aqui e o ecrã da viagem (RotaVariosDestinos) calcula os troços
  const [destinosViagem, setDestinosViagem] = useState<DestinoViagem[]>([]);
  const [viagemSemente, setViagemSemente] = useState<{ opcoes: TransitRouteOption[]; escolhida: number; partida: number } | null>(null);
  const [mapaViagem, setMapaViagem] = useState<MapaViagem | null>(null);
  const viagemLayerRef = useRef<L.LayerGroup | null>(null);
  const emViagem = destinosViagem.length > 0;
  // Ecrã "Adicionar paragens" (o "+" ao lado da pesquisa): escrever as paragens e pôr por ordem
  const [editor, setEditor] = useState<{ linhas: LinhaEditor[]; ativa: number } | null>(null);
  const tituloEscolhidoRef = useRef('');

  // Map & Controls
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  // O mapa como estado: os componentes que desenham por cima (autocarros, A bordo) só arrancam quando ele existe
  const [mapaLeaflet, setMapaLeaflet] = useState<L.Map | null>(null);
  // O cartão «Estou a bordo» fecha ao tocar no mapa (fora dos autocarros)
  useEffect(() => {
    if (!mapaLeaflet || !busTocado) return;
    const fechar = () => setBusTocado(null);
    mapaLeaflet.on('click', fechar);
    return () => { mapaLeaflet.off('click', fechar); };
  }, [mapaLeaflet, busTocado]);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const pintarRumoRef = useRef<((graus: number | null) => void) | null>(null);
  // Posição suave (a 60 fotogramas por segundo): círculo de precisão, rumo da viagem e se o mapa segue o ponto
  const haloRef = useRef<L.Circle | null>(null);
  const haloForteRef = useRef<boolean>(false);
  const rumoViagemRef = useRef<number | null>(null);
  const emVeiculoRef = useRef(false);
  const seguirRef = useRef<boolean>(true);
  const rotaLayerRef = useRef<L.LayerGroup | null>(null);
  const linhaLayerRef = useRef<L.LayerGroup | null>(null);
  const pedidoLinhaRef = useRef(0);
  const [linhaAberta, setLinhaAberta] = useState<{
    linha: string; cor?: string; destino: string; estado: 'a-carregar' | 'ok' | 'erro';
    /** Identificador da linha (o da lista de linhas) e dados para a guardar nos favoritos */
    id?: string; dados?: DadosLinhaFavorita;
    /** Viagem e paragem de onde se abriu (para o horário do dia nesta paragem) */
    viagem?: string; paragemId?: string; sentido?: number;
    percurso?: { paragens: Array<{ id: string; nome: string; lat: number; lon: number; hora?: string }>; indice: number; caminho?: string; cortes?: Array<number | null> };
  } | null>(null);
  // Folha da linha aberta: o convite para instalar a app (fixo em baixo) escondia o horário do dia e as partidas do comprovativo
  useEffect(() => {
    const el = document.documentElement;
    if (linhaAberta) el.setAttribute('data-folha-aberta', '1'); else el.removeAttribute('data-folha-aberta');
    return () => el.removeAttribute('data-folha-aberta');
  }, [linhaAberta]);
  // O percurso (de uma linha aberta ou do autocarro em que vais) ocupa o mapa: as outras paragens saem
  // Ecrã próprio da rota: com um destino escolhido a lista de paragens dá lugar às opções de viagem
  const emRota = emViagem || (Boolean(selectedDestination) && (calculatedRoutes.length > 0 || isCalculatingRoutes || rotasCalculadas));
  const linhaNoMapa = Boolean(linhaAberta?.percurso) || aBordoNoMapa;
  const stopsMarkersRef = useRef<Map<string, { marker: L.Marker; modo: string; sel: boolean; lat: number; lon: number }>>(new Map());
  const paragensPorIdRef = useRef<Map<string, NearbyStopItem>>(new Map());
  const gpsAncorasRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const aplicarDesvioRef = useRef<() => void>(() => {});
  const mapaToqueRef = useRef<(ev: L.LeafletMouseEvent) => void>(() => {});
  const ignorarVoltarRef = useRef(false);
  const [escolhaNoMapa, setEscolhaNoMapa] = useState<NearbyStopItem[] | null>(null);
  // Paragens de outras zonas do mapa (as que se vão descobrindo ao arrastar); separadas das de perto de ti,
  // que nunca são tocadas por este mecanismo
  const extrasMarkersRef = useRef<Map<string, { marker: L.Marker; modo: string; sel: boolean; lat: number; lon: number }>>(new Map());
  const extrasPorIdRef = useRef<Map<string, ParagemLeve>>(new Map());
  const filaExtrasRef = useRef<ParagemLeve[]>([]);
  const desenhandoExtrasRef = useRef(false);
  const contextoExtrasRef = useRef<{ vista: Limites; centro: { lat: number; lng: number }; cosLat: number; selecionadaId?: string } | null>(null);
  const sincronizarExtrasRef = useRef<() => void>(() => {});
  const carregarExtrasRef = useRef<() => void>(() => {});
  const abrirParagemLeveRef = useRef<(p: ParagemLeve) => void>(() => {});
  // Paragens mais procuradas: conta a abertura (anónima) de paragens de transportes (não de sítios do mapa)
  useEffect(() => {
    if (selectedStop && !/^(gplace-|osm-)/.test(selectedStop.id)) registarProcura('paragem', selectedStop.id, selectedStop.name);
  }, [selectedStop?.id]);
  const enriquecerRef = useRef(0);
  // Outras paragens no mesmo sítio da paragem aberta que veio do mapa (para trocar de poste sem voltar)
  const [grupoExtra, setGrupoExtra] = useState<NearbyStopItem[]>([]);
  // Passados 30 s fora do Perto volta a seguir o utilizador (pode já estar noutro sítio)
  const [followMode, setFollowMode] = useState<boolean>(
    () => ultimoSeguir || !ultimaVistaMapa || Date.now() - ultimaVistaMapa.t > 30_000,
  );
  // Se já há posição ao abrir, o mapa nasce centrado nela (não precisa de "voar" até lá)
  const hasCenteredInitiallyRef = useRef<boolean>(Boolean(userCoords));
  const isFetchingNearbyRef = useRef<boolean>(false);
  const retryAttemptRef = useRef<number>(0);

  const [favoriteLineIds, setFavoriteLineIds] = useState<Set<string>>(() => getFavoriteLineIds());
  // Sem localização: as paragens favoritas aparecem logo, com as próximas partidas, e o convite fica pequeno
  const [favoritasSemLoc, setFavoritasSemLoc] = useState<ParagemFavorita[]>(() => paragensFavoritas(6, lastNearbyStops));
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [lastStopFetchedAt, setLastStopFetchedAt] = useState<number | null>(null);
  const [atualizacaoParagem, setAtualizacaoParagem] = useState(0);
  const [conviteCompleto, setConviteCompleto] = useState(false);
  useEffect(() => {
    setFavoriteStopIds(getFavoriteStopIds());
    setFavoriteLineIds(getFavoriteLineIds());
    // Também quando os favoritos mudam noutro sítio ou são repostos da cópia no servidor
    const reler = () => { setFavoriteStopIds(getFavoriteStopIds()); setFavoriteLineIds(getFavoriteLineIds()); setFavoritasSemLoc(paragensFavoritas(6, lastNearbyStops)); };
    window.addEventListener('parou_favorites_updated', reler);
    window.addEventListener('parou_dados_repostos', reler);
    return () => {
      window.removeEventListener('parou_favorites_updated', reler);
      window.removeEventListener('parou_dados_repostos', reler);
    };
  }, []);

  // Estrela de favorito: o mesmo favorito vale com ou sem o prefixo "stop-" no identificador
  const paragemEFavorita = (stop: NearbyStopItem): boolean => {
    const limpo = stop.id.startsWith('stop-') ? stop.id.slice(5) : stop.id;
    // Só conta a lista viva: o campo isFavorite da paragem é uma fotografia de quando as paragens foram pedidas
    return favoriteStopIds.has(stop.id) || favoriteStopIds.has(limpo) || favoriteStopIds.has(`stop-${limpo}`);
  };
  const alternarParagemFavorita = (stop: NearbyStopItem) => {
    toggleFavoriteStopId(stop.id, {
      name: formatTransitName(stop.name),
      operatorId: stop.operatorId,
      operatorName: stop.operatorName,
      locality: stop.locality,
      district: stop.district,
      latitude: Number(stop.latitude),
      longitude: Number(stop.longitude),
      transportMode: stop.transportMode,
    });
    // Ler depois de gravar: o aviso de "favoritos mudaram" chega antes de a lista de paragens ficar atualizada
    setFavoriteStopIds(getFavoriteStopIds());
  };
  // Mesma estrela para paragens e linhas (mesmo tamanho, textos e estilo das estrelas dos Horários)
  const estrelaFavorito = (guardada: boolean, nome: string, aoAlternar: () => void, extra: string, teste: string) => {
    const rotulo = guardada ? t('Remover dos favoritos') : t('Guardar nos favoritos');
    return (
      <button
        type="button"
        data-teste={teste}
        onClick={(e) => { e.stopPropagation(); aoAlternar(); }}
        className={`relative shrink-0 w-10 h-10 flex items-center justify-center rounded-full text-[#5C5C5C] hover:text-[#111111] active:bg-[#F4F4F2] cursor-pointer after:content-[''] after:absolute after:-inset-1.5 ${extra}`}
        title={rotulo}
        aria-label={`${rotulo}: ${nome}`}
        aria-pressed={guardada}
      >
        <Star className={`w-5 h-5 stroke-[2] ${guardada ? 'fill-[#111111] text-[#111111]' : ''}`} />
      </button>
    );
  };
  const botaoFavorito = (stop: NearbyStopItem, extra: string) =>
    estrelaFavorito(paragemEFavorita(stop), formatTransitName(stop.name), () => alternarParagemFavorita(stop), extra, 'favorito-paragem');
  // Linha aberta (percurso): só quando se sabe o identificador da linha (as de outros operadores sem ele não têm estrela)
  const alternarLinhaFavorita = (id: string, dados?: DadosLinhaFavorita) => {
    toggleFavoriteLineId(id, dados);
    setFavoriteLineIds(getFavoriteLineIds());
  };

  useEffect(() => { ultimoSeguir = followMode; }, [followMode]);
  seguirRef.current = followMode;
  useEffect(() => { ultimoFiltro = activeFilterTab; }, [activeFilterTab]);

  const repetirPedidoRef = useRef<boolean>(false);
  const primeiraFalhouRef = useRef<boolean>(false);
  const loadNearbyData = useCallback(async () => {
    // Sem posição não há "perto": a página mostra o convite para ativar a localização
    if (!coordsRef.current) {
      setIsLoadingNearby(false);
      return;
    }
    const lat = coordsRef.current.latitude;
    const lon = coordsRef.current.longitude;
    if (!isValidCoordinate(lat, lon)) return;
    if (isFetchingNearbyRef.current) {
      // Já há um pedido a decorrer (ex.: posição antiga): repete quando acabar
      repetirPedidoRef.current = true;
      return;
    }
    isFetchingNearbyRef.current = true;
    if (lastNearbyStops.length === 0) setIsLoadingNearby(true);

    try {
      const data = await fetchNearbyTransit(lat, lon, selectedRadius, AbortSignal.timeout(15000));
      if (data.isLoading) {
        setIsDbLoading(true);
        const msg = data.message || (data.loadedOperators ? `A carregar horários… ${data.loadedOperators}/${data.totalOperators}` : 'A carregar horários…');
        setDbLoadingMessage(msg);
      } else {
        setIsDbLoading(false);
        setFalhouCarregar(false);
        primeiraFalhouRef.current = false;
        retryAttemptRef.current = 0;
        if (data.stops) {
          lastNearbyStops = data.stops;
          setStops(data.stops);
          setFavoritasSemLoc((atual) => resolverNomesParagensFixadas(atual, data.stops));
          const pendente = paragemPendenteRef.current;
          if (pendente) {
            const alvo = data.stops.find((st: NearbyStopItem) => st.id === pendente.id)
              || data.stops.find((st: NearbyStopItem) => Math.abs(st.latitude - pendente.lat) < 0.0006 && Math.abs(st.longitude - pendente.lon) < 0.0006);
            if (alvo) {
              paragemPendenteRef.current = null;
              setTimeout(() => setSelectedStop(alvo), 0);
            }
          }
        }
        if (typeof data.radiusMeters === 'number' && data.radiusMeters > 0) {
          ultimoRaioUsado = data.radiusMeters;
          setRaioUsado(data.radiusMeters);
        }
        if (data.vehicles) {
          lastNearbyVehicles = data.vehicles;
          setVehicles(data.vehicles);
        }
        if (data.alerts) {
          lastNearbyAlerts = data.alerts;
          setContextualAlerts(data.alerts);
        }
        setLastFetchedAt(Date.now());
      }
    } catch (err) {
      console.warn('[PertoView] Erro ao carregar paragens:', err);
      if (lastNearbyStops.length === 0) { setFalhouCarregar(true); primeiraFalhouRef.current = true; }
    } finally {
      setIsLoadingNearby(false);
      isFetchingNearbyRef.current = false;
      if (repetirPedidoRef.current) {
        repetirPedidoRef.current = false;
        setTimeout(() => loadNearbyDataRef.current?.(), 0);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveCoords, selectedRadius]);
  const loadNearbyDataRef = useRef(loadNearbyData);
  loadNearbyDataRef.current = loadNearbyData;

  // Quando a internet volta, atualiza logo
  useEffect(() => {
    const voltou = () => { setFalhouCarregar(false); loadNearbyDataRef.current?.(); };
    window.addEventListener('online', voltou);
    return () => window.removeEventListener('online', voltou);
  }, []);

  // Pedido de localização que demora: ao fim de 12 s mostra "Tentar outra vez"
  useEffect(() => {
    if (gpsStatus !== 'requesting') {
      setPedidoLento(false);
      return;
    }
    const t = setTimeout(() => setPedidoLento(true), 12000);
    return () => clearTimeout(t);
  }, [gpsStatus]);

  // Polling e retry backoff: 5 s, depois 10 s, depois 20 s (Regra 5, 30s atualização automática)
  useEffect(() => {
    loadNearbyData();
    let timer: NodeJS.Timeout;

    const scheduleNext = () => {
      const RETRY_DELAYS = [5000, 10000, 20000];
      // Sem nada no ecrã (servidor a reiniciar, rede que falhou) tenta-se outra vez depressa, não só daqui a 20 s
      const delay = isDbLoading || primeiraFalhouRef.current
        ? RETRY_DELAYS[Math.min(retryAttemptRef.current++, RETRY_DELAYS.length - 1)]
        : 20000;
      timer = setTimeout(async () => {
        await loadNearbyData();
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => clearTimeout(timer);
  }, [loadNearbyData, isDbLoading]);

  // Handle Initial Destination from Favorites or Navigation
  useEffect(() => {
    if (initialDestination) {
      const destSuggestion: DestinationSuggestion = {
        id: 'initial-dest',
        title: initialDestination.title,
        subtitle: 'Destino selecionado',
        latitude: initialDestination.lat,
        longitude: initialDestination.lon,
        type: 'PLACE',
      };
      setSelectedDestination(destSuggestion);
      setDestinationQuery(initialDestination.title);
      calculateRoutesToDestination(initialDestination.lat, initialDestination.lon, initialDestination.title);
      if (onClearInitialDestination) onClearInitialDestination();
    }
  }, [initialDestination]);

  // Destination Search
  // A posição entra por referência: antes cada atualização do GPS (de segundo a segundo) recomeçava a pesquisa e deitava
  // fora a resposta que vinha a caminho, por isso as sugestões demoravam muito a aparecer ou nem apareciam.
  const coordsPesquisaRef = useRef<{ latitude: number; longitude: number } | null>(null);
  coordsPesquisaRef.current = userCoords ? { latitude: userCoords.latitude, longitude: userCoords.longitude } : null;
  useEffect(() => {
    if (!destinationQuery.trim() || destinationQuery.length < 2) {
      setSuggestions([]);
      setEstadoPesquisa('pronto');
      return;
    }
    // O texto é o do destino que acabou de ser escolhido: não reabre a lista de sugestões
    if (destinationQuery === tituloEscolhidoRef.current) {
      setSuggestions([]);
      setEstadoPesquisa('pronto');
      return;
    }
    tituloEscolhidoRef.current = '';

    // Só conta a resposta da última pesquisa (as antigas são canceladas e não baralham a lista)
    const controlo = new AbortController();
    // InputPesquisa já espera 90 ms depois da última letra; aqui pede-se logo, para a lista não atrasar outra vez
    (async () => {
      // Só se envia a localização quando a pessoa a tem (ou a escolheu): com ela, os locais vêm por ordem de distância;
      // sem ela, vêm os que melhor correspondem ao que escreveu (e não os "mais perto de Lisboa", que ninguém pediu)
      try {
        const c = coordsPesquisaRef.current;
        const results = await searchDestinations(destinationQuery, c?.latitude, c?.longitude, controlo.signal);
        if (!controlo.signal.aborted) { setSuggestions(results); setEstadoPesquisa('pronto'); }
      } catch {
        if (!controlo.signal.aborted) { setSuggestions([]); setEstadoPesquisa('erro'); }
      }
    })();
    setEstadoPesquisa('a-procurar');

    return () => { controlo.abort(); };
  }, [destinationQuery, pesquisaNonce]);

  const calculateRoutesToDestination = async (destLat: number, destLon: number, destName = 'Destino') => {
    const lat = userCoords?.latitude ?? 38.7253;
    const lon = userCoords?.longitude ?? -9.1500;
    setEstadoRotas('a-calcular');
    setCalculatedRoutes([]);
    setSelectedRoute(null);
    setRotaAbertaId(null);
    setLongeRota(undefined);
    setDestinosViagem([]);
    setMapaViagem(null);
    const escolhida = partidaRotaRef.current;
    const quando = escolhida ? instanteLisboa(escolhida.data, escolhida.hora, zonaDoLugar(userCoords?.longitude)) : undefined;
    // longe de agora não há dados em direto (UNIR pela AMP): só o horário oficial
    const longeDeAgora = Boolean(quando && Math.abs(quando.getTime() - Date.now()) > 30 * 60_000);
    partidaRotasRef.current = quando ? Math.max(quando.getTime(), Date.now()) : Date.now();
    const pedido = ++pedidoRotasRef.current;
    const chaveDestino = `${destLat.toFixed(5)},${destLon.toFixed(5)}`;
    if (destinoDosOperadoresRef.current !== chaveDestino) {
      destinoDosOperadoresRef.current = chaveDestino;
      operadorRotaRef.current = null;
      setOperadorRota(null); setOperadoresRota([]); setSeletorOperador(false);
    }
    const operador = operadorRotaRef.current?.id;

    const ordenar = ordenarOpcoes;
    // Só é erro se não chegou nenhuma opção: uma falha depois de as mostrar (ex.: na UNIR) não as esconde
    let comOpcoes = false;
    let falhou = false;

    try {
      const res = await planTransitRoute(lat, lon, destLat, destLon, destName, quando, { nivel: 0, ...(operador ? { operador } : {}) });
      if (pedido !== pedidoRotasRef.current) return;
      if (!operador) setOperadoresRota(res.operadores || []);
      let routes = ordenar(res.routes || []);
      setLongeRota(res.longe);
      setCalculatedRoutes(routes);
      comOpcoes = routes.length > 0;
      if (routes.length > 0) setSelectedRoute(routes[0]);
      // UNIR: o telemóvel pede à AMP a hora de cada ligação direta encontrada, e junta a rede normal com a UNIR
      const candidatos = longeDeAgora ? [] : (res.unir || []).slice(0, 4);
      const partidaMs = partidaRotasRef.current;
      const temCombinacoes = !!(res.hibridas?.length || res.pontes?.length || res.duplas?.length || res.cadeias?.length || res.ligacoes?.length);
      if (candidatos.length || temCombinacoes) {
        const validar = () => pedido === pedidoRotasRef.current;
        const [diretas, combinadas] = await Promise.all([
          Promise.all(candidatos.map((c) => viagemUnir(c, destName, res.originCoords, res.destCoords).catch(() => null))),
          opcoesComUnir(
            res, destName, partidaMs,
            (ponto, quandoMs) => calcularTroco(ponto, { lat: destLat, lon: destLon }, destName, quandoMs, validar, 1),
            validar,
          ).catch(() => [] as TransitRouteOption[]),
        ]);
        if (pedido !== pedidoRotasRef.current) return;
        const extra = [...(diretas.filter(Boolean) as TransitRouteOption[]), ...combinadas];
        if (extra.length) {
          routes = ordenar([...routes, ...extra]);
          setCalculatedRoutes(routes);
          setSelectedRoute(routes[0]);
          comOpcoes = true;
        }
        const motivos = motivosFalhaUnir();
        if (!extra.length && motivos.length) {
          // Só linhas e códigos de paragens, nada que identifique quem pesquisou
          try {
            fetch('/api/diagnostico-unir', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ versao: 5, tipo: 'planeador', quando: new Date().toISOString(), motivos }),
            }).catch(() => {});
          } catch {}
        }
      }
    } catch (err) {
      console.warn('[PertoView] Erro ao calcular rotas:', err);
      falhou = !comOpcoes;
    } finally {
      if (pedido === pedidoRotasRef.current) setEstadoRotas(falhou ? 'erro' : 'pronto');
    }
  };

  // Mudou a hora de partida ou o operador com um destino escolhido: volta a calcular
  const chavePartida = `${partidaRota ? `${partidaRota.data}|${partidaRota.hora}` : 'agora'}|${operadorRota?.id || ''}`;
  const chavePartidaAnteriorRef = useRef(chavePartida);
  useEffect(() => {
    if (chavePartidaAnteriorRef.current === chavePartida) return;
    chavePartidaAnteriorRef.current = chavePartida;
    if (selectedDestination && destinosViagem.length === 0) {
      calculateRoutesToDestination(selectedDestination.latitude, selectedDestination.longitude, selectedDestination.title);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chavePartida]);

  // «Sair agora» / «Sair amanhã às 22:00»: botão por cima das opções; ao tocar abre os dias e a hora
  const seletorPartidaRota = (() => {
    const dias = proximosDias(7);
    const idxDia = partidaRota ? Math.max(0, dias.findIndex((d) => d.data === partidaRota.data)) : 0;
    const rotulo = seletorPartida ? t('Escolher dia e hora')
      : partidaRota ? t('Sair {dia}, {hora}', { dia: (dias[idxDia]?.rotulo || '').toLowerCase(), hora: partidaRota.hora })
      : t('Sair agora');
    const cheio = Boolean(partidaRota) && !seletorPartida;
    return (
      <div className="pb-1" data-teste="partida-rota">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setSeletorPartida((v) => !v); setSeletorOperador(false); }}
            aria-expanded={seletorPartida}
            aria-label={partidaRota && !seletorPartida ? `${t('Escolher dia e hora')}: ${rotulo}` : t('Escolher dia e hora')}
            data-teste="botao-partida"
            className={`h-10 pl-3 pr-2.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer min-w-0 ${
              cheio ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F2] text-[#111111] active:bg-[#E6E6E3]'
            }`}
          >
            <Clock className="w-4 h-4 stroke-[2.25] shrink-0" aria-hidden="true" />
            <span className="truncate">{rotulo}</span>
            <ChevronDown className={`w-4 h-4 stroke-[2.25] shrink-0 transition-transform duration-200 motion-reduce:transition-none ${seletorPartida ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {partidaRota && (
            <button
              type="button"
              onClick={() => { setPartidaRota(null); setSeletorPartida(false); }}
              aria-label={t('Voltar a agora')}
              data-teste="partida-agora"
              className="h-10 px-2.5 rounded-full text-[13px] font-semibold text-[#111111] flex items-center gap-1.5 cursor-pointer active:bg-[#F4F4F2] shrink-0 underline underline-offset-4 decoration-[#E6E6E3]"
            >
              <RotateCcw className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
              {t('Agora')}
            </button>
          )}
          {(operadoresRota.length > 1 || operadorRota) && (
            <button
              type="button"
              onClick={() => { setSeletorOperador((v) => !v); setSeletorPartida(false); }}
              aria-expanded={seletorOperador}
              aria-label={`${t('Escolher operador')}: ${operadorRota ? operadorRota.nome : t('Todos os operadores')}`}
              data-teste="botao-operador"
              className={`h-10 pl-3 pr-2.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer min-w-0 max-w-full ${
                operadorRota ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F2] text-[#111111] active:bg-[#E6E6E3]'
              }`}
            >
              <span className="truncate">{operadorRota ? operadorRota.nome : t('Todos os operadores')}</span>
              <ChevronDown className={`w-4 h-4 stroke-[2.25] shrink-0 transition-transform duration-200 motion-reduce:transition-none ${seletorOperador ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          )}
        </div>
        {seletorOperador && (
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t('Escolher operador')} data-teste="seletor-operador">
            {[null, ...operadoresRota].map((o) => {
              const ativo = (operadorRota?.id || '') === (o?.id || '');
              return (
                <button
                  key={o?.id || 'todos'}
                  type="button"
                  aria-pressed={ativo}
                  onClick={() => { setOperadorRota(o); setSeletorOperador(false); }}
                  className={`h-10 px-3.5 rounded-full text-[13px] font-semibold cursor-pointer border ${ativo ? 'bg-[#111111] text-[#FFFFFF] border-[#111111]' : 'bg-[#FFFFFF] text-[#111111] border-[#E6E6E3] active:bg-[#F4F4F2]'}`}
                >
                  {o ? o.nome : t('Todos')}
                </button>
              );
            })}
          </div>
        )}
        {seletorPartida && (
          <div className="mt-2 space-y-2" data-teste="seletor-partida">
            <div className="[mask-image:linear-gradient(to_right,#000_85%,transparent)] lg:[mask-image:none] lg:[&>div]:flex-wrap">
              <SeletorDias
                dias={dias}
                escolhido={idxDia}
                onEscolher={(i) => setPartidaRota((h) => ({ data: dias[i].data, hora: h?.hora || horaDaquiA5Min(zonaDoLugar(userCoords?.longitude)) }))}
              />
            </div>
            <label className="h-10 w-fit pl-3 pr-2 rounded-[10px] border border-[#E6E6E3] bg-[#FFFFFF] flex items-center gap-2 cursor-pointer">
              <span className="text-[13px] font-medium text-[#5C5C5C] whitespace-nowrap">{t('Sair às')}</span>
              <CampoHora
                valor={partidaRota?.hora || horaDaquiA5Min(zonaDoLugar(userCoords?.longitude))}
                aoMudar={(v) => setPartidaRota((h) => ({ data: h?.data || dias[0].data, hora: v }))}
                aoConfirmar={() => setSeletorPartida(false)}
                rotulo={t('Hora de partida')}
                teste="hora-partida"
              />
            </label>
          </div>
        )}
      </div>
    );
  })();

  // Telemóvel: tocar na pesquisa abre-a em ecrã inteiro. Com um destino já escolhido, volta a mostrar as sugestões
  // para o texto que lá está (antes ficava a lista vazia até se mudar uma letra)
  // Computador: com a caixa vazia e o cursor lá dentro, abre as pesquisas recentes
  const [pesquisaPcAberta, setPesquisaPcAberta] = useState(false);
  const abrirPesquisa = () => {
    if (destinationQuery && destinationQuery === tituloEscolhidoRef.current) {
      tituloEscolhidoRef.current = '';
      setPesquisaNonce((n) => n + 1);
    }
    setSearchFocused(true);
  };
  const handleSelectDestination = (sug: DestinationSuggestion) => {
    registarDestino(sug);
    setPesquisaPcAberta(false);
    // Sem localização, na pesquisa «Para onde vais?»: guarda o destino e pergunta de onde se parte
    if (!localizacaoPronta && !pesquisarLocal && pesquisaDestinoSemLocRef.current) {
      pesquisaDestinoSemLocRef.current = false;
      destinoPendenteRef.current = sug;
      setDestinationQuery('');
      setSuggestions([]);
      setSearchFocused(false);
      // não se parte sozinho da última posição: pergunta de onde (a última posição é uma das opções)
      setPesquisarLocal(true); setConviteCompleto(true);
      return;
    }
    // Sem GPS (ou a escolher um local): o local escolhido passa a ser o ponto de partida
    if (!localizacaoPronta || pesquisarLocal) {
      setManualLocation(sug.latitude, sug.longitude, sug.title);
      setDestinationQuery('');
      setSuggestions([]);
      setSearchFocused(false);
      setPesquisarLocal(false);
      setFollowMode(true);
      return;
    }
    planearAte(sug);
  };
  const planearAte = (sug: DestinationSuggestion) => {
    setSelectedDestination(sug);
    tituloEscolhidoRef.current = sug.title;
    setDestinationQuery(sug.title);
    setSuggestions([]);
    setSearchFocused(false);
    calculateRoutesToDestination(sug.latitude, sug.longitude, sug.title);
  };
  // Destino escolhido sem localização: assim que há um ponto de partida (a última posição, o local escolhido ou uma estação
  // da lista), calcula até ao destino. Direto ao cálculo: o estado «a escolher um local» ainda pode estar ligado neste render
  // e usava o destino como ponto de partida (auditoria de 16/12/2026)
  useEffect(() => {
    const d = destinoPendenteRef.current;
    if (!d || !localizacaoPronta || !userCoords) return;
    destinoPendenteRef.current = null;
    setPesquisarLocal(false);
    planearAte(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localizacaoPronta, userCoords]);

  const linhaDoDestino = (d: DestinationSuggestion, uid = novoUid(), permanencia = 0): LinhaEditor => (
    { chave: novoUid(), uid, texto: d.title, dest: d, permanencia }
  );

  /** Abre o ecrã "Adicionar paragens" com o que já há (a viagem, o destino escolhido ou o que se escreveu na pesquisa) */
  const abrirEditor = () => {
    let linhas: LinhaEditor[];
    let ativa: number;
    if (emViagem) {
      linhas = destinosViagem.map((d) => linhaDoDestino(d.dest, d.uid, d.permanencia));
      if (linhas.length < MAX_DESTINOS) linhas.push(linhaVazia());
      ativa = linhas.length < MAX_DESTINOS || destinosViagem.length < MAX_DESTINOS ? linhas.length - 1 : -1;
    } else if (selectedDestination) {
      linhas = [linhaDoDestino(selectedDestination), linhaVazia()];
      ativa = 1;
    } else {
      linhas = [linhaVazia(destinationQuery.trim())];
      ativa = 0;
    }
    setSuggestions([]);
    setSearchFocused(false);
    setEditor({ linhas, ativa });
  };

  /** "Ver rotas": uma paragem segue pelo caminho de sempre; duas ou mais abrem a viagem com vários destinos */
  const aplicarEditor = (linhas: LinhaEditor[]) => {
    setEditor(null);
    const lista = linhas.filter((l) => l.dest).slice(0, MAX_DESTINOS);
    if (lista.length === 0) return;
    setSuggestions([]);
    setSearchFocused(false);
    if (lista.length === 1) {
      const d = lista[0].dest as DestinationSuggestion;
      tituloEscolhidoRef.current = d.title;
      setSelectedDestination(d);
      setDestinationQuery(d.title);
      calculateRoutesToDestination(d.latitude, d.longitude, d.title);
      return;
    }
    // Aproveita o percurso já calculado do 1.º destino, se for recente (senão calcula-se de novo, com as horas de agora)
    const recente = Date.now() - partidaRotasRef.current < 3 * 60_000;
    const mesmoPrimeiro = !emViagem && selectedDestination?.id === lista[0].dest?.id && selectedDestination?.latitude === lista[0].dest?.latitude;
    if (mesmoPrimeiro && calculatedRoutes.length && recente) {
      setViagemSemente({ opcoes: calculatedRoutes, escolhida: Math.max(0, calculatedRoutes.findIndex((r) => r.id === selectedRoute?.id)), partida: partidaRotasRef.current });
    } else {
      setViagemSemente(null);
    }
    pedidoRotasRef.current++;
    tituloEscolhidoRef.current = '';
    setEstadoRotas('parado');
    setCalculatedRoutes([]);
    setSelectedRoute(null);
    setRotaAbertaId(null);
    setSelectedDestination(lista[0].dest);
    setDestinationQuery('');
    setDestinosViagem(lista.map((l) => ({ uid: l.uid, dest: l.dest as DestinationSuggestion, permanencia: l.permanencia })));
  };

  const handleClearDestination = () => {
    pedidoRotasRef.current++;
    setPartidaRota(null);
    setSeletorPartida(false);
    tituloEscolhidoRef.current = '';
    setEditor(null);
    setDestinosViagem([]);
    setViagemSemente(null);
    setMapaViagem(null);
    setSelectedDestination(null);
    setDestinationQuery('');
    setCalculatedRoutes([]);
    setSelectedRoute(null);
    setRotaAbertaId(null);
    setEstadoRotas('parado');
  };

  // Paragem aberta: pede ao servidor a próxima partida de CADA linha (a lista "perto" só traz 5
  // partidas por paragem e as linhas menos frequentes ficavam de fora) e atualiza de 30 em 30 s
  // Fechar a paragem volta a «agora»
  useEffect(() => { if (!selectedStop) { setHoraVer(null); setSeletorHora(false); } }, [selectedStop]);
  useEffect(() => {
    if (!selectedStop || !horaVer) return;
    const id = selectedStop.id;
    const modo = chaveHoraVer;
    let cancelado = false;
    const carregar = () => {
      setPartidasExtra({ id, deps: [], aCarregar: true, modo });
      const url = horaVer.modo === 'hora'
        ? `/api/transit/stop/${encodeURIComponent(id)}?linhas=1&time=${encodeURIComponent(`${horaVer.data}T${horaVer.hora}`)}`
        : `/api/transit/stop/${encodeURIComponent(id)}?ultimas=1&data=${encodeURIComponent(horaVer.data)}`;
      fetch(url, { signal: AbortSignal.timeout(15000) })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((data) => {
          if (cancelado) return;
          const lista: any[] = horaVer.modo === 'hora' ? (data?.departures || []) : (data?.partidas || []);
          const agoraS = Date.now() / 1000;
          const deps = lista.map((d: any) => ({
            lineCode: d.route_short_name || d.route_id,
            lineName: d.route_long_name || d.route_short_name || '',
            lineColor: corDaLinha({ feedId: d.feed_id, operatorName: d.operator_name, routeColor: d.route_color, lineCode: d.route_short_name || d.route_id, lineName: d.route_long_name }),
            destination: d.headsign || 'Terminal',
            operatorName: d.operator_name,
            operatorId: d.feed_id,
            tripId: d.trip_id,
            routeId: d.route_id,
            stopId: d.stop_id,
            scheduledTime: d.scheduled_time,
            // hora fixa: mostra-se a hora do horário (nada de «daqui a X min»)
            horaFixa: true,
            epoch: Number(d.dep_epoch_secs) || 0,
            jaPassou: (Number(d.dep_epoch_secs) || 0) < agoraS,
            ...(d.greve?.estado ? { greve: d.greve.estado, ...(d.greve.ate ? { greveAte: d.greve.ate } : {}), ...(d.greve.cada ? { greveCada: d.greve.cada } : {}) } : {}),
          }));
          // a partir de uma hora: por hora; últimas: o servidor já manda as que faltam primeiro e as que já partiram no fim
          if (horaVer.modo === 'hora') deps.sort((x: any, y: any) => x.epoch - y.epoch);
          setPartidasExtra({ id, deps, aCarregar: false, modo, greves: Array.isArray(data?.greves) ? data.greves : undefined });
        })
        .catch(() => { if (!cancelado) setPartidasExtra({ id, deps: [], aCarregar: false, modo: `erro|${modo}` }); });
    };
    carregar();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStop?.id, chaveHoraVer, tentativaHora]);
  useEffect(() => {
    if (!selectedStop || horaVer) return;
    const id = selectedStop.id;
    let cancelado = false;
    const carregar = (silencioso: boolean) => {
      if (!silencioso) setPartidasExtra((atual) => ({ id, deps: atual?.id === id && !atual.modo ? atual.deps : [], aCarregar: true }));
      fetch(`/api/transit/stop/${encodeURIComponent(id)}?linhas=1`, { signal: AbortSignal.timeout(15000) })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelado) return;
          const agora = Math.floor(Date.now() / 1000);
          const deps = (data?.departures || []).map((d: any) => ({
            lineCode: d.route_short_name || d.route_id,
            lineName: d.route_long_name || d.route_short_name || '',
            lineColor: corDaLinha({ feedId: d.feed_id, operatorName: d.operator_name, routeColor: d.route_color, lineCode: d.route_short_name || d.route_id, lineName: d.route_long_name }),
            destination: d.headsign || 'Terminal',
            operatorName: d.operator_name,
            operatorId: d.feed_id,
            tripId: d.trip_id,
            routeId: d.route_id,
            stopId: d.stop_id,
            departureTime: d.display_text,
            displayText: d.display_text,
            scheduledTime: d.scheduled_time,
            expectedTime: d.is_realtime && d.realtime_time ? d.realtime_time : undefined,
            etaMinutes: minutosAte((d.realtime_epoch_secs || d.dep_epoch_secs) - agora, d.state === 'TEMPO REAL'),
            departureMinutes: minutosAte((d.realtime_epoch_secs || d.dep_epoch_secs) - agora, d.state === 'TEMPO REAL'),
            countdown_minutes: minutosAte((d.realtime_epoch_secs || d.dep_epoch_secs) - agora, d.state === 'TEMPO REAL'),
            isRealtime: d.state === 'TEMPO REAL',
            state: d.state,
            statusDescription: d.state_reason || d.state,
            ...(d.is_realtime && typeof d.delay_seconds === 'number' ? { delaySeconds: d.delay_seconds } : {}),
            ...(d.ainda_na_origem ? { aindaNaOrigem: true } : {}),
            ...(d.sem_sinal ? { semSinal: true } : {}),
            ...(d.mesma_hora_que ? { mesmaHoraQue: d.mesma_hora_que } : {}),
            ...(d.greve?.estado ? { greve: d.greve.estado, ...(d.greve.ate ? { greveAte: d.greve.ate } : {}), ...(d.greve.cada ? { greveCada: d.greve.cada } : {}) } : {}),
          }));
          setPartidasExtra({ id, deps, aCarregar: false, greves: Array.isArray(data?.greves) ? data.greves : undefined, tempoRealIndisponivel: Boolean(data?.tempo_real_indisponivel), jaPassaram: Array.isArray(data?.ja_passaram) ? data.ja_passaram : [] });
          setLastStopFetchedAt(Date.now());
        })
        .catch(() => { if (!cancelado) setPartidasExtra((atual) => ({ id, deps: atual?.id === id ? atual.deps : [], aCarregar: false })); });
    };
    carregar(false);
    // De 15 em 15 s: a STCP atualiza de 10 em 10 s e a paragem aberta é onde se decide se vale a pena correr
    const t = setInterval(() => { if (document.hidden) return; carregar(true); }, 15_000);
    return () => { cancelado = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStop?.id, Boolean(horaVer), atualizacaoParagem]);

  // A paragem aberta ocupa o lugar da lista. O "voltar" do telemóvel (gesto ou botão)
  // fecha-a em vez de sair da app: abre-se com uma entrada no histórico.
  const historicoParagemRef = useRef<boolean>(false);
  useEffect(() => {
    if (!selectedStop) return;
    if (!historicoParagemRef.current) {
      try {
        window.history.pushState({ ...(window.history.state || {}), parouParagem: true }, '');
        historicoParagemRef.current = true;
      } catch {}
    }
    const aoVoltar = () => {
      if (ignorarVoltarRef.current) return;
      historicoParagemRef.current = false;
      setSelectedStop(null);
    };
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, [selectedStop?.id]);

  const fecharParagem = () => {
    setSelectedStop(null);
    if (historicoParagemRef.current) {
      historicoParagemRef.current = false;
      try { window.history.back(); } catch {}
    }
  };
  // Escolher um destino (pesquisa, viagem, ligação) com uma paragem aberta: a paragem fecha e aparecem as opções de viagem
  useEffect(() => {
    if (selectedDestination && selectedStop) fecharParagem();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDestination]);

  const handleRecenterClick = () => {
    setFollowMode(true);
    void ligarBussola(); // no iPhone pede licença à primeira vez (tem de vir de um toque)
    // Sem GPS ativo: pede a localização ao browser (o mapa centra-se quando ela chegar)
    if (gpsStatus !== 'active' || !userCoords || userCoords.isManual) {
      activateLocation(true);
      return;
    }
    safeFlyTo(mapRef.current, userCoords.latitude, userCoords.longitude, 16);
  };

  // Inicializar Mapa Leaflet com Mosaicos Raster OpenStreetMap
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    // Volta à vista onde o utilizador deixou o mapa; senão centra na posição dele
    const vista = !followMode && ultimaVistaMapa ? ultimaVistaMapa : null;
    const lat = vista?.lat ?? userCoords?.latitude ?? 38.7253;
    const lon = vista?.lon ?? userCoords?.longitude ?? -9.1500;
    const zoomInicial = vista?.zoom ?? (userCoords ? 16 : 15);

    const map = L.map(mapContainerRef.current, {
      center: [lat, lon],
      zoom: zoomInicial,
      maxZoom: 19,
      zoomControl: false,
      attributionControl: false,
      // Menos trabalho por gesto: sem animar a escala de cada marcador no zoom
      markerZoomAnimation: false,
    });

    // Mosaicos raster do OpenStreetMap
    const tatil = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
      // No telemóvel: menos mosaicos à volta e só quando o gesto pára (menos pedidos OSM e menos bateria)
      updateWhenIdle: tatil,
      updateWhenZooming: false,
      keepBuffer: tatil ? 1 : 3,
    }).addTo(map);

    // O filtro dos mosaicos (cinzento neutro; mais escuro ou quente nos outros temas) vem do CSS: .leaflet-tile-pane em index.css e temas.css

    // Atribuição oficial
    L.control.attribution({
      prefix: false,
      position: 'bottomright',
    }).addTo(map);

    // Menos ícones com o mapa afastado: as paragens viram pontos (ver .parou-pg em index.css)
    const ajustarEscala = () => {
      const z = map.getZoom();
      const c = map.getContainer();
      c.classList.toggle('mapa-longe', z <= 15);
      c.classList.toggle('mapa-medio', z <= 16);
    };
    ajustarEscala();
    map.on('zoomend', ajustarEscala);
    map.on('zoomend', () => aplicarDesvioRef.current());
    map.on('moveend', () => aplicarDesvioRef.current());
    map.on('click', (ev) => mapaToqueRef.current(ev));

    map.on('dragstart', () => setFollowMode(false));
    map.on('moveend', () => {
      const c = map.getCenter();
      ultimaVistaMapa = { lat: c.lat, lon: c.lng, zoom: map.getZoom(), t: Date.now() };
    });
    mapRef.current = map;
    setMapaLeaflet(map);

    // ResizeObserver para manter o mapa atualizado
    let ro: ResizeObserver | null = null;
    if (mapContainerRef.current) {
      ro = new ResizeObserver(() => {
        map.invalidateSize();
      });
      ro.observe(mapContainerRef.current);
    }

    return () => {
      if (ro) {
        ro.disconnect();
      }
      // Conta o tempo a partir do momento em que se sai do Perto
      if (ultimaVistaMapa) ultimaVistaMapa = { ...ultimaVistaMapa, t: Date.now() };
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      haloRef.current?.remove();
      haloRef.current = null;
      stopsMarkersRef.current.forEach((m) => m.marker.remove());
      stopsMarkersRef.current.clear();
      filaExtrasRef.current = [];
      extrasMarkersRef.current.forEach((m) => m.marker.remove());
      extrasMarkersRef.current.clear();
      map.remove();
      mapRef.current = null;
      setMapaLeaflet(null);
    };
  }, []);

  // Recenter map on user location
  useEffect(() => {
    if (!mapRef.current || !userCoords) return;
    if (!isValidCoordinate(userCoords.latitude, userCoords.longitude)) return;

    // Com GPS, o mapa segue o ponto suave a cada fotograma (mais abaixo); aqui fica só o primeiro enquadramento
    // e o local escolhido à mão
    if ((followMode && userCoords.isManual) || !hasCenteredInitiallyRef.current) {
      safeFlyTo(mapRef.current, userCoords.latitude, userCoords.longitude, 16);
      hasCenteredInitiallyRef.current = true;
    }
  }, [userCoords, followMode]);

  // Render User Location
  useEffect(() => {
    if (!mapRef.current || !userCoords) return;
    const { latitude, longitude } = userCoords;
    if (!isValidCoordinate(latitude, longitude)) return;

    if (userMarkerRef.current) {
      // Com o GPS a ser seguido, quem mexe no ponto é a posição suave; aqui só o local escolhido à mão (ou ainda sem GPS)
      if (userCoords.isManual || !posicaoSuaveAtiva()) userMarkerRef.current.setLatLng([latitude, longitude]);
      if (userCoords.isManual && haloRef.current) { haloRef.current.remove(); haloRef.current = null; }
    } else {
      const userIcon = L.divIcon({
        className: 'custom-user-marker-icon',
        html: `
          <div class="relative flex items-center justify-center" style="width:24px;height:24px">
            <svg data-cone viewBox="-50 -50 100 100" width="100" height="100" aria-hidden="true"
              style="position:absolute;left:50%;top:50%;margin:-50px 0 0 -50px;pointer-events:none;opacity:0;transition:opacity .25s;will-change:transform">
              <defs><radialGradient id="cone-parou" cx="0" cy="0" r="46" gradientUnits="userSpaceOnUse">
                <stop offset="0" style="stop-color:var(--cor-destaque,#FF6B1A)" stop-opacity=".6"/><stop offset="1" style="stop-color:var(--cor-destaque,#FF6B1A)" stop-opacity="0"/>
              </radialGradient></defs>
              <path d="M0 0 L-26.4 -37.7 A46 46 0 0 1 26.4 -37.7 Z" fill="url(#cone-parou)"/>
            </svg>
            <div class="w-6 h-6 rounded-full bg-[#FF6B1A]/20 animate-ping absolute"></div>
            <div style="background-color: var(--cor-destaque,#FF6B1A); border: 2.5px solid #FFFFFF; box-shadow: 0 2px 6px rgba(0,0,0,0.3);" class="w-5 h-5 rounded-full flex items-center justify-center z-10">
              <div style="background-color: #111111;" class="w-1.5 h-1.5 rounded-full"></div>
            </div>
          </div>
        `,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      userMarkerRef.current = L.marker([latitude, longitude], { icon: userIcon, interactive: false, keyboard: false })
        .addTo(mapRef.current);
      pintarRumoRef.current?.(rumoAtual());
    }
  }, [userCoords]);

  // Cone de direção (para onde o telemóvel aponta), pela bússola do aparelho
  useEffect(() => {
    const pintar = (bussola: number | null) => {
      const cone = userMarkerRef.current?.getElement()?.querySelector<SVGElement>('[data-cone]');
      if (!cone) return;
      // De carro ou autocarro manda o rumo da viagem (o telemóvel pode apontar para qualquer lado); a pé ou parado manda
      // a bússola, porque é para onde a pessoa está virada (a pé, o rumo do GPS é sobretudo ruído). Sem bússola, o rumo
      // da viagem é melhor do que nada.
      const graus = (emVeiculoRef.current && rumoViagemRef.current !== null) ? rumoViagemRef.current : (bussola ?? rumoViagemRef.current);
      if (graus === null) { cone.style.opacity = '0'; return; }
      cone.style.opacity = '1';
      cone.style.transform = `rotate(${graus.toFixed(1)}deg)`;
    };
    pintarRumoRef.current = pintar;
    const parar = observarRumo(pintar);
    return () => { parar(); pintarRumoRef.current = null; };
  }, []);

  // Ponto da posição a deslizar: o filtro dá a posição estimada para agora, a cada fotograma, e o mapa segue-a
  useEffect(() => {
    let ultimoHalo = 0;
    let ultimoPan = 0;
    const parar = observarPosicaoSuave((q) => {
      const map = mapRef.current;
      const marcador = userMarkerRef.current;
      if (!map || !marcador || coordsRef.current?.isManual) return;
      if (!isValidCoordinate(q.lat, q.lon)) return;
      marcador.setLatLng([q.lat, q.lon]);

      // Em veículo a partir de 4,5 m/s (16 km/h); volta a pé abaixo de 3 m/s (sem saltar de um para o outro)
      const vel = q.velocidade ?? 0;
      const emVeiculo = emVeiculoRef.current ? vel >= 3 : vel >= 4.5;
      if (rumoViagemRef.current !== q.rumo || emVeiculoRef.current !== emVeiculo) {
        rumoViagemRef.current = q.rumo;
        emVeiculoRef.current = emVeiculo;
        pintarRumoRef.current?.(rumoAtual());
      }

      const agora = performance.now();
      // Círculo de precisão (só quando a incerteza se vê; com histerese para não piscar)
      if (agora - ultimoHalo >= 100) {
        ultimoHalo = agora;
        if (q.precisao >= 12) {
          // Com a posição fraca (≥ 100 m) o círculo ganha um contorno tracejado, para se ver até onde vai a dúvida
          const fraca = q.precisao >= 100;
          if (!haloRef.current) {
            haloRef.current = L.circle([q.lat, q.lon], { className: 'parou-halo-precisao', radius: q.precisao, stroke: fraca, color: '#FF6B1A', weight: 1.5, opacity: 0.55, dashArray: '5 5', fillColor: '#FF6B1A', fillOpacity: 0.13, interactive: false }).addTo(map);
            haloForteRef.current = fraca;
          } else {
            haloRef.current.setLatLng([q.lat, q.lon]);
            haloRef.current.setRadius(q.precisao);
            if (haloForteRef.current !== fraca && (fraca || q.precisao < 70)) {
              haloRef.current.setStyle({ stroke: fraca });
              haloForteRef.current = fraca;
            }
          }
        } else if (q.precisao < 8 && haloRef.current) {
          haloRef.current.remove();
          haloRef.current = null;
        }
      }

      // O mapa segue o ponto em passos de 1 px (sem animações a competir: voos, zoom)
      if (seguirRef.current && agora - ultimoPan >= 40) {
        try {
          const ocupado = Boolean((map as any)._animatingZoom || (map as any)._panAnim?._inProgress);
          if (!ocupado) {
            const centro = map.getSize().divideBy(2);
            const alvo = map.latLngToContainerPoint([q.lat, q.lon]);
            const dx = alvo.x - centro.x;
            const dy = alvo.y - centro.y;
            if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
              map.panBy([dx, dy], { animate: false });
              ultimoPan = agora;
            }
          }
        } catch {}
      }
    });
    return () => { parar(); };
  }, []);

  // Qualquer partida com linha e paragem (ou UNIR) abre o percurso, tenha ou não tempo real
  const podeAbrirLinha = (dep: any): boolean =>
    Boolean(dep?.tripId || (dep?.routeId && dep?.stopId) || (dep?.operatorId === 'unir' && dep?.unirLinha && dep?.unirParagem));

  // Tocar numa partida: mostra no mapa o percurso da linha e as suas paragens
  const abrirLinha = (dep: any) => {
    const pedido = ++pedidoLinhaRef.current;
    const linha = String(dep.lineCode || dep.route_short_name || '');
    // Identificador da linha na lista de linhas (Horários): o da partida; nas da UNIR (AMP) é "unir:<código>"
    const eUnir = dep.operatorId === 'unir' && Boolean(dep.unirLinha);
    const idLinha = dep.routeId ? String(dep.routeId) : (eUnir ? `unir:${dep.unirLinha}` : undefined);
    // As partidas da UNIR não trazem o nome da linha: vem da lista de linhas da paragem
    const nomeDaLinha = dep.lineName || dep.route_long_name
      || (selectedStop?.lines || []).find((l) => String(l.code) === linha)?.name || undefined;
    const base = {
      linha,
      cor: dep.lineColor as string | undefined,
      destino: destinoLegivel(dep.destination || dep.headsign, dep.lineName || dep.route_long_name),
      id: idLinha,
      dados: { name: nomeDaLinha, code: linha, color: dep.lineColor, operatorId: dep.operatorId, operatorName: eUnir ? 'UNIR' : dep.operatorName } as DadosLinhaFavorita,
      viagem: dep.tripId ? String(dep.tripId) : undefined,
      paragemId: dep.stopId ? String(dep.stopId) : (eUnir && dep.unirParagem ? `unir:${dep.unirParagem}` : undefined),
      sentido: eUnir ? Number(dep.unirSentido) || 0 : 0,
    };
    let url = '';
    if (dep.tripId) {
      url = `/api/transit/percurso?trip=${encodeURIComponent(dep.tripId)}${dep.stopId ? `&stop=${encodeURIComponent(dep.stopId)}` : ''}${dep.routeId ? `&rota=${encodeURIComponent(dep.routeId)}&dest=${encodeURIComponent(dep.destination || dep.headsign || '')}` : ''}`;
    } else if (dep.operatorId === 'unir' && dep.unirLinha && dep.unirParagem) {
      url = `/api/transit/percurso?route=${encodeURIComponent(`unir:${dep.unirLinha}`)}&stop=${encodeURIComponent(`unir:${dep.unirParagem}`)}&sentido=${encodeURIComponent(dep.unirSentido || '')}&destino=${encodeURIComponent(dep.destination || '')}${dep.scheduledTime ? `&hora=${encodeURIComponent(dep.scheduledTime)}` : ''}`;
    } else if (dep.routeId && dep.stopId) {
      // Sem viagem identificada: o servidor usa uma viagem da mesma linha que acabe neste destino
      url = `/api/transit/percurso?rota=${encodeURIComponent(dep.routeId)}&stop=${encodeURIComponent(dep.stopId)}&dest=${encodeURIComponent(dep.destination || dep.headsign || '')}`;
    }
    if (!url) { setLinhaAberta({ ...base, estado: 'erro' }); return; }
    setLinhaAberta({ ...base, estado: 'a-carregar' });
    fetch(url, { signal: AbortSignal.timeout(15000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (pedido !== pedidoLinhaRef.current) return;
        if (!p?.paragens?.length) { setLinhaAberta({ ...base, estado: 'erro' }); return; }
        setLinhaAberta({
          linha: base.linha || p.linha || '',
          cor: base.cor || p.cor,
          destino: base.destino || formatTransitName(p.destino || ''),
          // Se a partida não trazia o identificador da linha, vem com o percurso
          id: base.id || (p.rota ? String(p.rota) : undefined),
          dados: { ...base.dados, name: base.dados.name || (p.nome ? String(p.nome) : undefined) },
          viagem: base.viagem || (p.viagem ? String(p.viagem) : undefined),
          sentido: base.sentido,
          paragemId: base.paragemId,
          estado: 'ok',
          percurso: {
            paragens: p.paragens,
            indice: Number.isFinite(p.indice) ? p.indice : -1,
            ...(typeof p.caminho === 'string' && Array.isArray(p.cortes) ? { caminho: p.caminho, cortes: p.cortes } : {}),
          },
        });
      })
      .catch(() => { if (pedido === pedidoLinhaRef.current) setLinhaAberta({ ...base, estado: 'erro' }); });
  };
  // Outra linha (ou nenhuma): o horário do dia fecha
  useEffect(() => { setHorarioLinhaDia(null); }, [linhaAberta?.viagem, linhaAberta?.id]);
  const fecharLinha = () => {
    pedidoLinhaRef.current++;
    setLinhaAberta(null);
    // Volta a centrar na paragem (as outras paragens reaparecem à volta)
    const lat = Number(selectedStop?.latitude);
    const lon = Number(selectedStop?.longitude);
    if (selectedStop && isValidCoordinate(lat, lon)) safeFlyTo(mapRef.current, lat, lon, 16.5);
  };
  // Mudar de paragem fecha o percurso aberto (a não ser que se tenha tocado numa partida do cartão dessa paragem:
  // aí abre-se logo o percurso dessa linha)
  const linhaPendenteRef = useRef<{ stopId: string; dep: any } | null>(null);
  useEffect(() => {
    pedidoLinhaRef.current++;
    setLinhaAberta(null);
    const pendente = linhaPendenteRef.current;
    linhaPendenteRef.current = null;
    if (pendente && pendente.stopId === selectedStop?.id) abrirLinha(pendente.dep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStop?.id]);
  // Tocar numa partida de um cartão da lista: abre a paragem e, nela, o percurso da linha
  const abrirLinhaDoCartao = (stop: NearbyStopItem, dep: any) => {
    if (selectedStop?.id === stop.id) { abrirLinha(dep); return; }
    linhaPendenteRef.current = { stopId: stop.id, dep };
    setSelectedStop(stop);
  };

  // Percurso da linha desenhado no mapa: o que falta percorrer a laranja, o que já passou esbatido
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    linhaLayerRef.current?.remove();
    linhaLayerRef.current = null;
    const percurso = linhaAberta?.percurso;
    if (!percurso) return;
    const pts = percurso.paragens.filter((p) => isValidCoordinate(p.lat, p.lon));
    if (pts.length < 2) return;
    const indice = percurso.indice >= 0 && percurso.indice < pts.length ? percurso.indice : 0;
    const todos: L.LatLngTuple[] = pts.map((p) => [p.lat, p.lon]);
    // Pela estrada (desenho do horário) entre as paragens; sem desenho, as paragens unidas em linha reta
    const igual = pts.length === percurso.paragens.length;
    const trocos = trocosDoPercurso(pts, indice, igual ? percurso.caminho : undefined, igual ? percurso.cortes : undefined);
    const passado: L.LatLngTuple[] = trocos.passado.map((p) => [p.lat, p.lon]);
    const restante: L.LatLngTuple[] = trocos.restante.map((p) => [p.lat, p.lon]);
    const grupo = L.layerGroup();
    const nomeTip = (nome: string, extra?: string) =>
      `<span style="font:600 13px/1.2 'Plus Jakarta Sans',system-ui,sans-serif">${escaparHtmlMapa(formatTransitName(nome))}${extra ? `<span style="font-weight:600;opacity:.92"> · ${escaparHtmlMapa(extra)}</span>` : ''}</span>`;

    if (indice > 0) {
      L.polyline(passado, { color: '#FFFFFF', weight: 9, opacity: 0.9, lineCap: 'round', interactive: false }).addTo(grupo);
      L.polyline(passado, { color: '#FF6B1A', weight: 5, opacity: 0.35, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(grupo);
    }
    L.polyline(restante, { color: '#FFFFFF', weight: 11, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(grupo);
    L.polyline(restante, { color: '#FF6B1A', weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(grupo);

    pts.forEach((p, i) => {
      if (i === indice || i === pts.length - 1) return;
      const passou = i < indice;
      L.circleMarker([p.lat, p.lon], { radius: 3.5, color: '#FF6B1A', weight: 2, opacity: passou ? 0.5 : 1, fillColor: '#FFFFFF', fillOpacity: 1 })
        .bindTooltip(nomeTip(p.nome, p.hora), { direction: 'top', offset: [0, -4], className: 'parou-rota-tip' })
        .addTo(grupo);
    });
    // Onde estou
    const aqui = pts[indice];
    const marcaAqui = L.circleMarker([aqui.lat, aqui.lon], { radius: 9, color: '#111111', weight: 3, fillColor: '#FF6B1A', fillOpacity: 1 })
      .bindTooltip(nomeTip(aqui.nome, aqui.hora), { permanent: true, direction: 'top', offset: [0, -9], className: 'parou-rota-tip' })
      .addTo(grupo);
    // Fim da linha
    const fim = pts[pts.length - 1];
    if (pts.length - 1 !== indice) {
      L.marker([fim.lat, fim.lon], {
        zIndexOffset: 900,
        icon: L.divIcon({
          className: 'parou-rota-destino',
          html: '<div style="width:26px;height:26px;border-radius:9999px;background:#111111;border:3px solid #FFFFFF;box-shadow:0 0 0 3px var(--cor-destaque,#FF6B1A),0 4px 10px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22V4"/><path d="M5 4h13l-2.5 4.5L18 13H5"/></svg></div>',
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      }).bindTooltip(nomeTip(fim.nome, fim.hora), { permanent: true, direction: 'bottom', offset: [0, 12], className: 'parou-rota-tip' }).addTo(grupo);
    }

    grupo.addTo(map);
    // Com a linha pequena no ecrã, a etiqueta do fim tapava a de «aqui»: esconde-se esta (a lista já diz «Estás aqui»)
    const acertarEtiquetas = () => {
      const el = marcaAqui.getTooltip()?.getElement();
      if (!el || !grupo.getLayers().length || !map.hasLayer(grupo)) return;
      const a = map.latLngToContainerPoint([aqui.lat, aqui.lon]), b = map.latLngToContainerPoint([fim.lat, fim.lon]);
      const tapa = pts.length - 1 !== indice && Math.abs(a.x - b.x) < 210 && a.y - b.y > -20 && a.y - b.y < 74;
      el.style.visibility = tapa ? 'hidden' : '';
    };
    map.on('zoomend moveend', acertarEtiquetas);
    grupo.on('remove', () => { map.off('zoomend moveend', acertarEtiquetas); });
    setTimeout(acertarEtiquetas, 0);
    linhaLayerRef.current = grupo;
    setFollowMode(false);
    try {
      map.fitBounds(L.latLngBounds(restante.length > 1 ? restante : todos), { paddingTopLeft: [72, 76], paddingBottomRight: [72, 40], maxZoom: 16, animate: true });
    } catch (err) {
      console.warn('[PertoView] fitBounds da linha:', err);
    }
  }, [linhaAberta?.percurso]);

  // Ao ir a bordo, fecham-se a paragem e a linha que estavam abertas (o painel «A bordo» ocupa o seu lugar)
  useEffect(() => {
    if (aBordo.fase !== 'a-bordo') return;
    pedidoLinhaRef.current++;
    setLinhaAberta(null);
    setSelectedStop(null);
    setFollowMode(false);
  }, [aBordo.fase]);

  // Autocarros em direto no mapa: por defeito TODOS os que estão no ecrã do mapa, de qualquer operador e linha; o mapa acompanha-te
  // quando o arrastas ou afastas (ver VeiculosNoMapa). Só com o percurso de uma linha aberto, ou a bordo, aparecem só os dessa linha.
  // (Antes só se pedia as linhas das 6 paragens mais perto, e em sítios como Campanhã, com metro e comboio ao lado, quase não se via nenhum.)
  const { linhasVeiculos, caixaVeiculos, todosVeiculos } = useMemo(() => {
    if (aBordo.fase === 'a-bordo') return { linhasVeiculos: aBordo.chaveLinha ? [aBordo.chaveLinha] : [], caixaVeiculos: undefined, todosVeiculos: false };
    if (linhaAberta) {
      const chaves = new Set<string>();
      const k = chaveDaPartida({ routeId: linhaAberta.id, operatorId: linhaAberta.dados?.operatorId, operatorName: linhaAberta.dados?.operatorName, lineCode: linhaAberta.linha });
      if (k) chaves.add(k);
      const pts = (linhaAberta.percurso?.paragens || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      if (pts.length > 1) {
        const lats = pts.map((p) => p.lat), lons = pts.map((p) => p.lon);
        const sul = Math.min(...lats) - 0.01, norte = Math.max(...lats) + 0.01, oeste = Math.min(...lons) - 0.01, leste = Math.max(...lons) + 0.01;
        if (norte - sul <= 0.28 && leste - oeste <= 0.28) return { linhasVeiculos: [...chaves], caixaVeiculos: { sul, norte, oeste, leste }, todosVeiculos: false };
      }
      return { linhasVeiculos: [...chaves], caixaVeiculos: undefined, todosVeiculos: false };
    }
    return { linhasVeiculos: [] as string[], caixaVeiculos: undefined, todosVeiculos: true };
  }, [aBordo.fase, aBordo.chaveLinha, linhaAberta]);

  // 8007 (16/12/2026): com uma linha aberta e nenhum autocarro dela a enviar a posição, o mapa ficava só vazio. Agora diz porquê
  // (o operador não está a mandar a posição desses autocarros) e que os horários previstos continuam a valer.
  const [veiculosDaLinha, setVeiculosDaLinha] = useState<number | null>(null);
  const chaveLinhasVeiculos = linhasVeiculos.join(',');
  useEffect(() => { setVeiculosDaLinha(null); }, [chaveLinhasVeiculos]);
  const linhaComDireto = !todosVeiculos && aBordo.fase !== 'a-bordo' && linhasVeiculos.length > 0 && linhasVeiculos.every((c) => /^(stcp|cm|tub|unir|carris|ml|mobi|ttsl|fertagus|siga|cam|hf|smtuc|azb|mcb|tcb|mts|scotturb):/.test(c));
  const semPosicaoDaLinha = linhaComDireto && veiculosDaLinha === 0;

  // Ao abrir o percurso, a lista fica na paragem onde estou
  const paragemAquiRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (linhaAberta?.estado !== 'ok') return;
    // Desliza só a lista do percurso (scrollIntoView também deslizava o ecrã inteiro e o mapa
    // ficava meio escondido debaixo do cabeçalho)
    const t = setTimeout(() => {
      const li = paragemAquiRef.current;
      const lista = li?.closest('.overflow-y-auto') as HTMLElement | null;
      if (!li || !lista) return;
      const rLi = li.getBoundingClientRect();
      const rLista = lista.getBoundingClientRect();
      const alvo = lista.scrollTop + (rLi.top - rLista.top) - lista.clientHeight / 2 + rLi.height / 2;
      lista.scrollTo({ top: Math.max(0, alvo), behavior: 'smooth' });
    }, 80);
    return () => clearTimeout(t);
  }, [linhaAberta?.estado, linhaAberta?.percurso]);

  // Rota escolhida desenhada no mapa: linha laranja com as paragens, troços a pé a tracejado
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    rotaLayerRef.current?.remove();
    rotaLayerRef.current = null;
    if (!selectedRoute) return;

    const grupo = L.layerGroup();
    const limites: L.LatLngTuple[] = [];
    desenharPercurso(grupo, selectedRoute.legs, limites, true);
    desobstruirEtiquetas(map);

    // Destino
    if (selectedDestination && isValidCoordinate(selectedDestination.latitude, selectedDestination.longitude)) {
      limites.push([selectedDestination.latitude, selectedDestination.longitude]);
      L.marker([selectedDestination.latitude, selectedDestination.longitude], {
        zIndexOffset: 900,
        title: selectedDestination.title,
        icon: L.divIcon({
          className: 'parou-rota-destino',
          html: '<div style="width:28px;height:28px;border-radius:9999px;background:#111111;border:3px solid #FFFFFF;box-shadow:0 0 0 3px var(--cor-destaque,#FF6B1A),0 4px 10px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22V4"/><path d="M5 4h13l-2.5 4.5L18 13H5"/></svg></div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      }).addTo(grupo);
    }

    grupo.addTo(map);
    rotaLayerRef.current = grupo;

    if (limites.length > 1) {
      setFollowMode(false);
      try {
        map.fitBounds(L.latLngBounds(limites), { paddingTopLeft: [72, 76], paddingBottomRight: [72, 36], maxZoom: 16, animate: true });
      } catch (err) {
        console.warn('[PertoView] fitBounds da rota:', err);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoute?.id]);

  // Viagem com vários destinos no mapa: a opção escolhida de cada troço e os destinos numerados
  const mapaViagemRef = useRef<MapaViagem | null>(null);
  mapaViagemRef.current = mapaViagem;
  const chaveMapaViagem = mapaViagem
    ? `${mapaViagem.destinos.map((d) => d.uid).join(',')}|${mapaViagem.rotas.map((r) => (r ? `${r.id}@${r.departureTime}` : '-')).join(',')}|${mapaViagem.foco ?? 'todos'}`
    : '';
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    viagemLayerRef.current?.remove();
    viagemLayerRef.current = null;
    const mv = mapaViagemRef.current;
    if (!mv) return;

    const grupo = L.layerGroup();
    const todos: L.LatLngTuple[] = [];
    const doFoco: L.LatLngTuple[] = [];
    const unicoTroco = mv.destinos.length === 1;
    mv.rotas.forEach((rota, i) => {
      if (!rota) return;
      const lim: L.LatLngTuple[] = [];
      // Etiquetas com as horas só no troço em foco (ou quando há um só): com cinco troços ficava tudo coberto
      desenharPercurso(grupo, rota.legs, lim, mv.foco === i || (mv.foco === null && unicoTroco));
      lim.forEach((p) => todos.push(p));
      if (mv.foco === i) lim.forEach((p) => doFoco.push(p));
    });
    desobstruirEtiquetas(map);

    mv.destinos.forEach((d, i) => {
      const { latitude, longitude, title } = d.dest;
      if (!isValidCoordinate(latitude, longitude)) return;
      todos.push([latitude, longitude]);
      if (mv.foco === i || mv.foco === i + 1) doFoco.push([latitude, longitude]);
      L.marker([latitude, longitude], {
        zIndexOffset: 900 + i,
        title,
        icon: L.divIcon({
          className: 'parou-rota-destino',
          html: `<div style="width:28px;height:28px;border-radius:9999px;background:#111111;border:3px solid #FFFFFF;box-shadow:0 0 0 3px var(--cor-destaque,#FF6B1A),0 4px 10px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font:700 14px/1 'Plus Jakarta Sans',Inter,sans-serif">${i + 1}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      })
        .bindTooltip(`<span style="font:600 13px/1.2 'Plus Jakarta Sans',system-ui,sans-serif">${escaparHtmlMapa(title)}</span>`, { direction: 'top', offset: [0, -14], className: 'parou-rota-tip' })
        .addTo(grupo);
    });

    grupo.addTo(map);
    viagemLayerRef.current = grupo;

    const limites = mv.foco !== null && doFoco.length > 1 ? doFoco : todos;
    if (limites.length > 1) {
      setFollowMode(false);
      try {
        map.fitBounds(L.latLngBounds(limites), { paddingTopLeft: [72, 76], paddingBottomRight: [72, 36], maxZoom: 16, animate: true });
      } catch (err) {
        console.warn('[PertoView] fitBounds da viagem:', err);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveMapaViagem]);

  // Filter Stops
  const filteredStops = useMemo(() => {
    return stops.filter((stop) => {
      const mode = normalizeTransportMode(stop.transportMode);
      if (activeFilterTab === 'todos') return true;
      if (activeFilterTab === 'metro') return mode === 'Metro';
      if (activeFilterTab === 'comboio') return mode === 'Comboio';
      if (activeFilterTab === 'autocarro') return mode === 'Autocarro';
      if (activeFilterTab === 'barco') return mode === 'Barco';
      // A lista viva manda: o isFavorite da paragem só reflete o momento em que foi pedida (e a estrela muda isto)
      if (activeFilterTab === 'favoritos') return favoriteStopIds.has(stop.id);
      return true;
    });
  }, [stops, activeFilterTab, favoriteStopIds]);

  // Só se desenham as paragens mais próximas; as restantes aparecem a pedido (cada cartão tem muitas partidas)
  const [maxParagens, setMaxParagens] = useState(24);
  useEffect(() => { setMaxParagens(24); }, [activeFilterTab]);

  // UNIR: pede à AMP as partidas das paragens UNIR mais próximas e da paragem aberta
  const unirPorParagemRef = useRef(unirPorParagem);
  unirPorParagemRef.current = unirPorParagem;
  const pedirUnir = useCallback((stop: NearbyStopItem) => {
    const codigos = codigosUnir(stop as any);
    if (!codigos.length) return;
    const atual = unirPorParagemRef.current[stop.id];
    if (unirPedidosRef.current.has(stop.id)) return;
    if (atual && !atual.aCarregar && Date.now() - atual.t < (atual.ok ? 5 * 60_000 : 60_000)) return;
    unirPedidosRef.current.add(stop.id);
    setUnirPorParagem((m) => ({ ...m, [stop.id]: { t: Date.now(), ok: atual?.ok ?? true, aCarregar: true, passagens: atual?.passagens || [] } }));
    passagensUnir(codigos)
      .then((r) => setUnirPorParagem((m) => ({ ...m, [stop.id]: { t: Date.now(), ok: r.ok, aCarregar: false, passagens: r.passagens } })))
      .catch(() => setUnirPorParagem((m) => ({ ...m, [stop.id]: { t: Date.now(), ok: false, aCarregar: false, passagens: [] } })))
      .finally(() => unirPedidosRef.current.delete(stop.id));
  }, []);
  useEffect(() => {
    filteredStops.slice(0, 6).forEach((st) => pedirUnir(st));
  }, [filteredStops, pedirUnir]);
  useEffect(() => {
    if (selectedStop) pedirUnir(selectedStop);
  }, [selectedStop?.id, pedirUnir]);
  const temUnir = Object.keys(unirPorParagem).length > 0;
  useEffect(() => {
    if (!temUnir) return;
    const t = setInterval(() => { if (document.hidden) return; setTiqueUnir((n) => n + 1); }, 30_000);
    return () => clearInterval(t);
  }, [temUnir]);
  const partidasUnirDe = (stop: NearbyStopItem | null, todas = false): any[] => {
    if (!stop) return [];
    const e = unirPorParagem[stop.id];
    if (!e?.passagens.length) return [];
    const cores = new Map<string, string>((stop.lines || []).map((l) => [String(l.code), l.color]));
    return partidasParaMostrar(e.passagens, cores, todas ? Infinity : 40);
  };

  // Primeiro a paragem onde se está, depois as mais perto; à mesma distância a pé, a que tem algo mais cedo (utils/ordemPerto)
  const paragensPorOrdem = useMemo(() => {
    const proxima = (stop: NearbyStopItem): number => {
      const deps = juntarPartidasUnir(stop.nextDepartures || [], partidasUnirDe(stop), stop.jaPassaram);
      let melhor = Infinity;
      for (const d of deps) {
        if ((d as any).greve === 'sem-servico') continue;
        const m = parseDepartureTime(d).minutesDiff;
        if (m < 999 && m < melhor) melhor = Math.max(0, m);
      }
      return melhor;
    };
    return ordenarPerto(filteredStops, (s) => Number(s.distanceMeters) || 0, proxima);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredStops, unirPorParagem, tiqueUnir]);
  const paragensVisiveis = useMemo(() => paragensPorOrdem.slice(0, maxParagens), [paragensPorOrdem, maxParagens]);
  // «Ao vivo» só quando alguma partida à vista vem mesmo do tempo real (Faro e Funchal só têm horário)
  const haTempoReal = useMemo(() => paragensVisiveis.some((st: any) => (st.nextDepartures || []).some((d: any) =>
    d?.isRealtime || d?.is_realtime || d?.state === 'Tempo Real' || d?.state === 'REALTIME' || d?.state === 'TEMPO REAL')), [paragensVisiveis]);

  const pontosDosPinos = (map: L.Map, renderizados = false): PontoEcra[] => {
    const pontos: PontoEcra[] = [];
    const por = (m: { marker: L.Marker; lat: number; lon: number }, id: string) => {
      const ll = renderizados ? m.marker.getLatLng() : L.latLng(m.lat, m.lon);
      const pt = map.latLngToContainerPoint(ll);
      pontos.push({ id, x: pt.x, y: pt.y, lat: m.lat, lon: m.lon });
    };
    stopsMarkersRef.current.forEach((m, id) => por(m, id));
    extrasMarkersRef.current.forEach((m, id) => {
      if (stopsMarkersRef.current.has(id)) return;
      por(m, id);
    });
    return pontos;
  };

  const paragemPorIdNoMapa = (id: string): NearbyStopItem | null => {
    const perto = paragensPorIdRef.current.get(id);
    if (perto) return perto;
    const extra = extrasPorIdRef.current.get(id);
    if (extra) return itemDeParagemLeve(extra, coordsRef.current);
    return null;
  };

  aplicarDesvioRef.current = () => {
    const map = mapRef.current;
    if (!map) return;
    const zoom = map.getZoom();
    const pontos = pontosDosPinos(map, false);
    const desvios = desvioSobrepostos(pontos, zoom);
    const ancoras = gpsAncorasRef.current;
    const vivos = new Set<string>();

    const aplicar = (id: string, marker: L.Marker, lat: number, lon: number) => {
      const d = desvios.get(id);
      vivos.add(id);
      if (!d || (d.dx === 0 && d.dy === 0)) {
        marker.setLatLng([lat, lon]);
        const velha = ancoras.get(id);
        if (velha) { velha.remove(); ancoras.delete(id); }
        return;
      }
      const origem = map.latLngToContainerPoint([lat, lon]);
      const destino = map.containerPointToLatLng([origem.x + d.dx, origem.y + d.dy]);
      marker.setLatLng(destino);
      if (d.metros > 4) {
        let ancora = ancoras.get(id);
        if (!ancora) {
          ancora = L.circleMarker([lat, lon], {
            radius: 1.5,
            color: '#111111',
            weight: 1,
            fillColor: '#111111',
            fillOpacity: 1,
            interactive: false,
            className: 'parou-pg-gps',
          }).addTo(map);
          ancoras.set(id, ancora);
        } else {
          ancora.setLatLng([lat, lon]);
        }
      } else {
        const velha = ancoras.get(id);
        if (velha) { velha.remove(); ancoras.delete(id); }
      }
    };

    stopsMarkersRef.current.forEach((m, id) => aplicar(id, m.marker, m.lat, m.lon));
    extrasMarkersRef.current.forEach((m, id) => aplicar(id, m.marker, m.lat, m.lon));
    ancoras.forEach((a, id) => {
      if (!vivos.has(id)) { a.remove(); ancoras.delete(id); }
    });
  };

  const escolherPinoNoToque = (map: L.Map, x: number, y: number, fallback: NearbyStopItem) => {
    const pontos = pontosDosPinos(map, true);
    const perto = pinosNoRaio(pontos, x, y, 22);
    if (perto.length < 2) {
      setSelectedStop(fallback);
      setFollowMode(false);
      safeFlyTo(map, fallback.latitude, fallback.longitude, 16.5);
      return;
    }
    const itens: NearbyStopItem[] = [];
    for (const p of perto) {
      const st = paragemPorIdNoMapa(p.id);
      if (st) itens.push(st);
      else itens.push({
        id: p.id,
        name: p.id,
        operatorId: '',
        operatorName: '',
        transportMode: 'Autocarro',
        latitude: p.lat,
        longitude: p.lon,
        locality: '',
        district: '',
        distanceMeters: 0,
        formattedDistance: '',
        walkingMinutes: 0,
        lines: [],
        nextDepartures: [],
        activeAlerts: [],
      });
    }
    setEscolhaNoMapa(itens);
  };

  mapaToqueRef.current = (ev) => {
    const map = mapRef.current;
    if (!map || linhaNoMapa) return;
    const ponto = ev.originalEvent
      ? map.mouseEventToContainerPoint(ev.originalEvent as MouseEvent)
      : ev.containerPoint;
    const perto = pinosNoRaio(pontosDosPinos(map, true), ponto.x, ponto.y, 22);
    if (perto.length < 2) return;
    const itens = perto.map((p) => paragemPorIdNoMapa(p.id)).filter((s): s is NearbyStopItem => Boolean(s));
    if (itens.length >= 2) setEscolhaNoMapa(itens);
  };

  // Render Stops on Map — só se mexe no que mudou (novo, saiu, mudou de estado), não em todos
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const marcadores = stopsMarkersRef.current;

    // Com o percurso de uma linha aberto, o mapa mostra só esse percurso (sem as outras paragens)
    if (linhaNoMapa) {
      marcadores.forEach((m) => m.marker.remove());
      marcadores.clear();
      return;
    }

    const selecionadaId = selectedStop?.id;
    const porId = new Map<string, NearbyStopItem>();
    filteredStops.forEach((stop) => {
      // Com uma viagem aberta só fica a paragem escolhida: as outras tapavam o trajeto (22/12/2026)
      if (emRota && stop.id !== selecionadaId) return;
      if (isValidCoordinate(Number(stop.latitude), Number(stop.longitude))) porId.set(stop.id, stop);
    });
    paragensPorIdRef.current = porId;

    // Saíram da lista
    marcadores.forEach((m, id) => {
      if (!porId.has(id)) { m.marker.remove(); marcadores.delete(id); }
    });

    porId.forEach((stop, id) => {
      const lat = Number(stop.latitude);
      const lon = Number(stop.longitude);
      const modo = normalizeTransportMode(stop.transportMode);
      const sel = selecionadaId === id;
      const atual = marcadores.get(id);
      const icone = iconeParagem(modo, sel, false, stop.bearingDeg, nOperadoresDe(stop));
      if (atual) {
        if (atual.lat !== lat || atual.lon !== lon) { atual.marker.setLatLng([lat, lon]); atual.lat = lat; atual.lon = lon; }
        atual.marker.setIcon(icone);
        atual.marker.setZIndexOffset(sel ? 1000 : 0);
        atual.modo = modo; atual.sel = sel;
        return;
      }
      const estilo = ESTILO_MODO[modo] || ESTILO_MODO.Autocarro;
      const marker = L.marker([lat, lon], { icon: icone, zIndexOffset: sel ? 1000 : 0, title: `${estilo.plural} – ${formatTransitName(stop.name)}` }).addTo(map);
      marker.on('click', (ev) => {
        if (ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
        const mapa = mapRef.current;
        const maisRecente = paragensPorIdRef.current.get(id) || stop;
        if (!mapa) {
          setSelectedStop(maisRecente);
          return;
        }
        const ponto = ev.originalEvent
          ? mapa.mouseEventToContainerPoint(ev.originalEvent)
          : (ev.containerPoint || mapa.latLngToContainerPoint(ev.latlng));
        escolherPinoNoToque(mapa, ponto.x, ponto.y, maisRecente);
      });
      marcadores.set(id, { marker, modo, sel, lat, lon });
    });
    aplicarDesvioRef.current();
  }, [filteredStops, selectedStop?.id, linhaNoMapa, emRota]);

  // Mapa em grande no telemóvel: puxar o painel para baixo (ou o botão no mapa). Abrir uma paragem ou uma rota traz o painel de volta
  const [mapaMaiorPedido, setMapaMaiorPedido] = useState(false);
  const conviteAberto = !localizacaoPronta && (conviteCompleto || pesquisarLocal || ajudaLocalizacao || (gpsStatus === 'requesting' && !localizacaoJaDada));
  const podeMapaMaior = !ecraLargo && !conviteAberto;
  const mapaMaior = mapaMaiorPedido && podeMapaMaior;
  useEffect(() => { setMapaMaiorPedido(false); }, [selectedStop?.id, emRota]);
  useMapaMaior(painelRef, mapaElRef, podeMapaMaior, mapaMaior, setMapaMaiorPedido);

  // Ajusta o mapa quando muda de altura
  useEffect(() => {
    const timer = setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 320);
    return () => clearTimeout(timer);
  }, [Boolean(linhaAberta), localizacaoPronta, conviteCompleto, pesquisarLocal, ajudaLocalizacao, mapaMaior]);

  // Avisos no topo: até dois, os mais próximos no tempo (26/11/2026: com a greve da CP a decorrer, a do Metro do Porto do dia
  // seguinte, com o serviço a acabar mais cedo nessa noite, ficava escondida porque só se mostrava o primeiro da lista).
  // Conta o que está a decorrer e o que começa nas próximas 36 h (a véspera com serviço reduzido também conta).
  const avisosTopo = useMemo(() => {
    const agora = Date.now();
    const inicioEfetivo = (a: CentralAlert) => {
      const ini = Date.parse(a.start_datetime);
      const vesp = a.vespera_desde ? Date.parse(a.vespera_desde) : NaN;
      return Number.isFinite(vesp) && vesp < ini ? vesp : ini;
    };
    return contextualAlerts
      .filter((a) => {
        if (a.status === 'Cancelado' || a.status === 'Terminado') return false;
        if (a.status === 'Ativo') return true;
        const ini = inicioEfetivo(a);
        return Number.isFinite(ini) && ini - agora < 36 * 3600_000;
      })
      // primeiro o que mudou há menos tempo ou muda mais cedo (a véspera que começou agora antes da greve que já vai no 4.º dia)
      .map((a, i) => ({ a, i, dist: Math.abs((inicioEfetivo(a) || 0) - agora) }))
      .sort((x, y) => x.dist - y.dist || x.i - y.i)
      .slice(0, 2)
      .map((x) => x.a)
      // o segundo só ocupa uma linha se for uma greve: duas obras noutras ruas tapavam uma partida (ficam nos Alertas)
      .filter((a, i) => i === 0 || a.tipo === 'greve');
  }, [contextualAlerts]);
  /** O que se diz à direita de cada aviso: «Greve» a decorrer, ou quando começa («Hoje 22h», «Amanhã», «Sex») */
  const quandoAviso = (a: CentralAlert): string => {
    const agora = Date.now();
    const dia = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
    const hora = (ms: number) => Number(new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', hour12: false }));
    const ini = Date.parse(a.start_datetime);
    const vesp = a.vespera_desde ? Date.parse(a.vespera_desde) : NaN;
    const tipo = a.tipo === 'greve' ? t('Greve') : (a.severity ? t(a.severity) : '');
    if (a.status === 'Ativo' || !Number.isFinite(ini) || ini <= agora) return tipo;
    // véspera com serviço reduzido (ex.: o metro acaba mais cedo na noite antes da greve)
    if (Number.isFinite(vesp) && vesp < ini) {
      if (vesp <= agora) return t('Hoje');
      if (dia(vesp) === dia(agora)) return `${t('Hoje')} ${hora(vesp)}h`;
    }
    if (dia(ini) === dia(agora)) return `${t('Hoje')} ${hora(ini)}h`;
    if (dia(ini) === dia(agora + 86_400_000)) return t('Amanhã');
    return new Date(ini).toLocaleDateString(LOCALE, { timeZone: 'Europe/Lisbon', weekday: 'short' }).replace('.', '');
  };

  const raio = raioUsado || selectedRadius;
  const raioTexto = raio >= 1000 ? `${(raio / 1000).toLocaleString(LOCALE)} km` : textoMetros(raio);
  const estadoLista = estadoDaListaPerto({ paragens: filteredStops.length, recebidas: stops.length, aCarregar: isLoadingNearby, falhou: falhouCarregar });
  const subtitulo = !localizacaoPronta
    ? (gpsStatus === 'requesting' ? t('A obter a tua localização…') : favoritasSemLoc.length > 0 ? t('Sem localização · as tuas paragens') : t('Sem localização · toca numa paragem no mapa'))
    : isDbLoading && filteredStops.length === 0
      ? traduzirCarregamento(dbLoadingMessage || 'A carregar horários…')
      : semRede && filteredStops.length === 0
        ? t('Sem rede · nenhuma paragem guardada aqui')
      : userCoords?.isManual
        ? t('Perto de {local}', { local: userCoords.locationLabel || t('local escolhido') })
      : estadoLista !== 'contagem'
        ? t(estadoLista === 'falhou' ? 'Não foi possível carregar os transportes.' : 'A procurar paragens próximas…')
        : `${tn(filteredStops.length, '{n} paragem até {d}', '{n} paragens até {d}', { d: raioTexto })}${
            userCoords && userCoords.accuracy > 150 ? t(' · a afinar a posição…') : ''
          }`;

  const iconeModo = (modo: string) => {
    const m = normalizeTransportMode(modo);
    if (m === 'Metro') return TrainFrontTunnel;
    if (m === 'Comboio') return TrainFront;
    if (modo === 'Elétrico') return TramFront;
    if (m === 'Barco') return Ship;
    return Bus;
  };


  // ── Paragens por onde se arrasta o mapa ──
  // Ao mexer no mapa carregam-se as paragens das zonas por onde se passa (células de ≈1 km, guardadas
  // em memória) e desenham-se por cima, sem tocar nas paragens de perto de ti. Só com zoom aproximado,
  // só com o mapa livre (não com a rota ou o percurso de uma linha) e com um teto de marcadores.
  // Também sem localização: o mapa é para explorar (tocar numa paragem abre as partidas)
  const extrasAtivos = !linhaNoMapa && !emRota;

  sincronizarExtrasRef.current = () => {
    const map = mapRef.current;
    if (!map) return;
    const marcadores = extrasMarkersRef.current;
    const selecionadaId = selectedStop?.id;

    const removerTodos = (poupar?: string) => {
      filaExtrasRef.current = [];
      marcadores.forEach((m, id) => {
        if (id === poupar) return;
        m.marker.remove();
        marcadores.delete(id);
      });
    };
    if (!extrasAtivos) { removerTodos(); return; }
    if (map.getZoom() < ZOOM_MIN_EXTRAS) { removerTodos(selecionadaId); return; }

    const vista = limitesDoMapa(map, 0);
    const margem = limitesDoMapa(map, MARGEM_EXTRAS);
    const guardar = limitesDoMapa(map, MARGEM_EXTRAS * 2);
    const centro = map.getCenter();
    const cosLat = Math.cos((centro.lat * Math.PI) / 180);
    const distCentro = (p: { lat: number; lon: number }) => {
      const dy = p.lat - centro.lat;
      const dx = (p.lon - centro.lng) * cosLat;
      return dx * dx + dy * dy;
    };
    const dentro = (p: { lat: number; lon: number }, l: Limites) => p.lat >= l.sul && p.lat <= l.norte && p.lon >= l.oeste && p.lon <= l.este;

    // O que já vem "perto de ti" não se repete; o resto respeita o mesmo filtro (modo ou favoritos)
    const jaPerto = new Set<string>();
    stops.forEach((st) => jaPerto.add(st.id));
    const modoFiltro = activeFilterTab in MODO_DO_FILTRO ? MODO_DO_FILTRO[activeFilterTab as keyof typeof MODO_DO_FILTRO] : null;
    const passa = (p: ParagemLeve) => {
      if (jaPerto.has(p.id)) return false;
      if (activeFilterTab === 'todos') return true;
      if (activeFilterTab === 'favoritos') return favoriteStopIds.has(p.id);
      return p.modo === modoFiltro;
    };
    const candidatas = paragensNosLimites(guardar).filter(passa);
    const permitidas = new Set<string>();
    candidatas.forEach((p) => permitidas.add(p.id));

    // Saem as que ficaram longe, foram filtradas ou passaram a ser de perto de ti (a aberta fica sempre)
    marcadores.forEach((m, id) => {
      if (id !== selecionadaId && !permitidas.has(id)) { m.marker.remove(); marcadores.delete(id); }
    });

    // A aberta destaca-se; as outras voltam ao normal
    marcadores.forEach((m, id) => {
      const sel = id === selecionadaId;
      if (m.sel !== sel) {
        m.marker.setIcon(iconeParagem(normalizeTransportMode(m.modo), sel, true));
        m.marker.setZIndexOffset(sel ? 1000 : 0);
        m.sel = sel;
      }
    });

    // As do ecrã primeiro, depois as da margem, sempre das mais centrais para as mais afastadas
    filaExtrasRef.current = candidatas
      .filter((p) => !marcadores.has(p.id) && dentro(p, margem))
      .map((p) => ({ p, ecra: dentro(p, vista) ? 0 : 1, d: distCentro(p) }))
      .sort((a, b) => a.ecra - b.ecra || a.d - b.d)
      .slice(0, MAX_EXTRAS_NOVOS)
      .map((x) => x.p);
    contextoExtrasRef.current = { vista, centro: { lat: centro.lat, lng: centro.lng }, cosLat, selecionadaId };

    // Desenha aos poucos (uns 40 por imagem) para o arrastar não encravar. Um só ciclo de desenho de
    // cada vez: uma sincronização nova só troca a lista do que falta desenhar (sem recomeçar)
    if (filaExtrasRef.current.length === 0 || desenhandoExtrasRef.current) return;
    desenhandoExtrasRef.current = true;
    const passo = () => {
      const mapa = mapRef.current;
      const fila = filaExtrasRef.current;
      if (!mapa || mapa !== map || fila.length === 0) { desenhandoExtrasRef.current = false; return; }
      const ctx = contextoExtrasRef.current;
      if (!ctx) { desenhandoExtrasRef.current = false; return; }
      const dist = (lat: number, lon: number) => {
        const dy = lat - ctx.centro.lat;
        const dx = (lon - ctx.centro.lng) * ctx.cosLat;
        return dx * dx + dy * dy;
      };
      const prioridade = (lat: number, lon: number) => (dentro({ lat, lon }, ctx.vista) ? 0 : 1);
      let piores: Array<{ id: string; pr: number; d: number }> | null = null;
      let feitas = 0;
      while (fila.length > 0 && feitas < 40) {
        const p = fila.shift()!;
        if (marcadores.has(p.id)) continue;
        // No teto, cada nova só entra se trocar por uma pior (fora do ecrã ou mais afastada do centro)
        if (marcadores.size >= MAX_EXTRAS_TOTAL) {
          if (!piores) {
            piores = [];
            marcadores.forEach((m, id) => { if (id !== ctx.selecionadaId) piores!.push({ id, pr: prioridade(m.lat, m.lon), d: dist(m.lat, m.lon) }); });
            piores.sort((x, y) => x.pr - y.pr || x.d - y.d); // a pior fica no fim
          }
          const pior = piores[piores.length - 1];
          const pr = prioridade(p.lat, p.lon);
          if (!pior || pior.pr < pr || (pior.pr === pr && pior.d <= dist(p.lat, p.lon))) { fila.length = 0; break; }
          piores.pop();
          marcadores.get(pior.id)?.marker.remove();
          marcadores.delete(pior.id);
        }
        const sel = p.id === ctx.selecionadaId;
        const estilo = ESTILO_MODO[p.modo] || ESTILO_MODO.Autocarro;
        const marker = L.marker([p.lat, p.lon], {
          icon: iconeParagem(p.modo, sel, true, p.bearingDeg, nOperadoresDe(p)),
          zIndexOffset: sel ? 1000 : 0,
          keyboard: false,
          title: `${estilo.plural} – ${formatTransitName(p.nome)}`,
        }).addTo(map);
        marker.on('click', (ev) => {
          if (ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
          const mapa = mapRef.current;
          if (mapa) {
            const ponto = ev.originalEvent
              ? mapa.mouseEventToContainerPoint(ev.originalEvent)
              : (ev.containerPoint || mapa.latLngToContainerPoint(ev.latlng));
            if (pinosNoRaio(pontosDosPinos(mapa, true), ponto.x, ponto.y, 22).length >= 2) {
              escolherPinoNoToque(mapa, ponto.x, ponto.y, itemDeParagemLeve(p, coordsRef.current));
              return;
            }
          }
          abrirParagemLeveRef.current(p);
        });
        extrasPorIdRef.current.set(p.id, p);
        marcadores.set(p.id, { marker, modo: p.modo, sel, lat: p.lat, lon: p.lon });
        feitas++;
      }
      if (fila.length > 0) requestAnimationFrame(passo);
      else {
        desenhandoExtrasRef.current = false;
        aplicarDesvioRef.current();
      }
    };
    requestAnimationFrame(passo);
  };

  carregarExtrasRef.current = () => {
    const map = mapRef.current;
    if (!map || !extrasAtivos || map.getZoom() < ZOOM_MIN_EXTRAS) return;
    carregarCelulas(celulasDosLimites(limitesDoMapa(map, MARGEM_EXTRAS))).catch(() => {});
  };

  // Toque numa paragem de outra zona: abre já com o que se sabe e completa (linhas, sentido, outras
  // paragens no mesmo sítio) com um pedido pequeno àquele ponto; as partidas vêm do painel, como sempre
  abrirParagemLeveRef.current = (p: ParagemLeve) => {
    const item = itemDeParagemLeve(p, coordsRef.current);
    const pedido = ++enriquecerRef.current;
    setGrupoExtra([]);
    setSelectedStop(item);
    setFollowMode(false);
    safeFlyTo(mapRef.current, p.lat, p.lon, 16.5);
    fetchNearbyTransit(p.lat, p.lon, 60, AbortSignal.timeout(15000))
      .then((data) => {
        if (pedido !== enriquecerRef.current || data.isLoading) return;
        const lista = data.stops || [];
        const alvo = lista.find((st) => st.id === p.id);
        if (!alvo) return;
        const de = coordsRef.current;
        const comDistancia = (st: NearbyStopItem): NearbyStopItem => ({ ...st, ...distanciaParaItem(de, st.latitude, st.longitude) });
        setGrupoExtra(lista.filter((st) => st.id !== alvo.id && metrosEntre(st, alvo) <= 30).map(comDistancia));
        setSelectedStop((atual) => (atual && atual.id === p.id ? comDistancia(alvo) : atual));
      })
      .catch(() => {});
  };

  // Sem localização e sem vista guardada: o mapa mostra as paragens favoritas (em vez de Lisboa por omissão)
  const centrouFavoritasRef = useRef(false);
  useEffect(() => {
    if (localizacaoPronta || userCoords || centrouFavoritasRef.current) return;
    // Primeiro a última posição do telemóvel (mesmo com uma vista guardada: é o que a pessoa espera ver)
    if (ultimaPosAparelho) {
      let n = 0;
      const id = window.setInterval(() => {
        const m = mapRef.current;
        if (!m && ++n < 20) return;
        window.clearInterval(id);
        if (!m || centrouFavoritasRef.current) return;
        centrouFavoritasRef.current = true;
        m.setView([ultimaPosAparelho.lat, ultimaPosAparelho.lon], 16, { animate: false });
      }, 250);
      return () => window.clearInterval(id);
    }
    if (ultimaVistaMapa) return;
    const pts = favoritasSemLoc.filter((p) => typeof p.lat === 'number' && typeof p.lon === 'number') as Array<ParagemFavorita & { lat: number; lon: number }>;
    if (!pts.length) return;
    let n = 0;
    const id = window.setInterval(() => {
      const m = mapRef.current;
      if (!m && ++n < 20) return;
      window.clearInterval(id);
      if (!m || centrouFavoritasRef.current) return;
      centrouFavoritasRef.current = true;
      if (pts.length === 1) m.setView([pts[0].lat, pts[0].lon], 16, { animate: false });
      else m.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lon] as [number, number])), { padding: [40, 40], maxZoom: 16, animate: false });
    }, 250);
    return () => window.clearInterval(id);
  }, [favoritasSemLoc, localizacaoPronta, userCoords]);

  // Sem localização: a última posição conhecida do telemóvel, a cinzento, com a idade (desaparece quando há posição)
  useEffect(() => {
    const m = mapaLeaflet;
    if (!m || localizacaoPronta || !ultimaPosAparelho) return;
    const min = Math.max(0, Math.round((Date.now() - ultimaPosAparelho.timestamp) / 60_000));
    const idade = min < 60 ? t('há {n} min', { n: min }) : min < 48 * 60 ? t('há {n} h', { n: Math.round(min / 60) }) : t('há {n} dias', { n: Math.round(min / 1440) });
    const marcador = L.marker([ultimaPosAparelho.lat, ultimaPosAparelho.lon], {
      icon: L.divIcon({
        className: '',
        html: '<div data-teste="ultima-posicao" style="width:18px;height:18px;border-radius:9999px;background:#6B6B6B;border:3px solid #FFFFFF;box-shadow:0 0 0 6px rgba(107,107,107,0.18),0 2px 6px rgba(0,0,0,0.3)"></div>',
        iconSize: [18, 18], iconAnchor: [9, 9],
      }),
      interactive: true, keyboard: false, zIndexOffset: 500,
      title: `${t('Última posição conhecida')} · ${idade}`,
    }).addTo(m);
    marcador.bindTooltip(`${t('Última posição conhecida')} · ${idade}`, { direction: 'top', offset: [0, -10] });
    return () => { marcador.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapaLeaflet, localizacaoPronta]);

  // Paragem favorita aberta sem localização: abre o painel da paragem como um toque no mapa
  const abrirFavoritaSemLoc = (p: ParagemFavorita) => {
    const abrir = (lat: number, lon: number, nome: string) => abrirParagemLeveRef.current({
      id: p.id, nome, lat, lon, modo: (['Autocarro', 'Metro', 'Comboio', 'Barco'].includes(p.modo || '') ? p.modo : 'Autocarro') as ParagemLeve['modo'], op: p.operador || '',
    });
    if (typeof p.lat === 'number' && typeof p.lon === 'number') { abrir(p.lat, p.lon, p.nome); return; }
    // favorita guardada sem posição: pede-a à paragem
    fetch(`/api/transit/stop/${encodeURIComponent(p.id)}`, { signal: AbortSignal.timeout(15000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { const st = j?.stop; if (st && isValidCoordinate(st.lat, st.lon)) abrir(st.lat, st.lon, st.name || p.nome); })
      .catch(() => {});
  };

  // Mexer no mapa: carrega e desenha (no máximo 4 vezes por segundo) e, ao parar, de imediato
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let ultimo = 0;
    const executar = () => {
      timer = null;
      ultimo = Date.now();
      carregarExtrasRef.current();
      sincronizarExtrasRef.current();
    };
    const agendar = (imediato: boolean) => {
      if (timer !== null) {
        if (!imediato) return;
        clearTimeout(timer);
      }
      timer = setTimeout(executar, imediato ? 0 : Math.max(0, 250 - (Date.now() - ultimo)));
    };
    const aoMover = () => agendar(false);
    const aoParar = () => agendar(true);
    map.on('move', aoMover);
    map.on('moveend', aoParar);
    map.on('zoomend', aoParar);
    const deixarDeOuvir = aoChegarCelula(() => agendar(false));
    agendar(true);
    return () => {
      map.off('move', aoMover);
      map.off('moveend', aoParar);
      map.off('zoomend', aoParar);
      deixarDeOuvir();
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  // Mudou o que condiciona as paragens extra (lista de perto, filtro, favoritos, paragem aberta, mapa livre):
  // redesenha de imediato com o que já está em memória...
  useEffect(() => {
    sincronizarExtrasRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops, activeFilterTab, favoriteStopIds, selectedStop?.id, extrasAtivos]);
  // ...e pede o que falta daqui a pouco: ao abrir, o mapa ainda está a "voar" até à tua posição e não vale a pena
  // carregar a zona por onde ele passa (ao chegar, o fim do movimento pede a certa)
  useEffect(() => {
    const espera = setTimeout(() => carregarExtrasRef.current(), 400);
    return () => clearTimeout(espera);
  }, [activeFilterTab, extrasAtivos]);

  useEffect(() => { if (!selectedStop) { enriquecerRef.current++; setGrupoExtra([]); } }, [selectedStop]);

  // Lista de sugestões (pesquisa de destino ou de local)
  const listaSugestoes = (compacta: boolean) => (
    <div className={`bg-[#FFFFFF] border border-[#E6E6E3] rounded-[12px] shadow-lg divide-y divide-[#E6E6E3] overflow-y-auto ${compacta ? 'max-h-48' : 'max-h-80'}`}>
      {suggestions.map((sug, sIdx) => (
        <button
          key={`sug-${sug.id}-${sIdx}`}
          onClick={() => handleSelectDestination(sug)}
          className="w-full text-left px-3 py-2.5 hover:bg-[#F4F4F2] active:bg-[#F4F4F2] transition-colors flex items-center gap-2.5 cursor-pointer min-h-[44px]"
        >
          <ConteudoSugestao s={sug} />
        </button>
      ))}
    </div>
  );

  // Estado da localização em palavras curtas, para o aviso pequeno por cima do mapa
  const semSinalAgora = gpsStatus === 'unavailable' || (gpsStatus === 'requesting' && pedidoLento);
  // a pedir a localização há pouco tempo (o telemóvel está a perguntar): aí o convite completo explica o que se passa
  const aPedirLocalizacao = gpsStatus === 'requesting' && !pedidoLento;
  const estadoCurto = semSinalAgora && semSinalGps
    ? t('Sem sinal de GPS')
    : (gpsStatus === 'denied' && motivoBloqueio === 'sistema') || semSinalAgora
      ? t('Localização desligada')
      : t('Sem localização');
  // App da Play que não recebe a localização: isto não se resolve a tentar outra vez, por isso o cartão com
  // «Abrir no Chrome» abre sozinho (uma vez); «Voltar ao mapa» fecha-o
  const problemaAppPlay = (gpsStatus === 'denied' || semSinalAgora) && naAppPlay && permGeo === 'prompt';
  const mostrouAppPlayRef = useRef(false);
  useEffect(() => {
    if (problemaAppPlay && !mostrouAppPlayRef.current) { mostrouAppPlayRef.current = true; setConviteCompleto(true); }
  }, [problemaAppPlay]);

  // Convite completo para ativar a localização (por cima do mapa, depois de tocar em «Ativar»)
  // Partir da última posição do telemóvel (na pergunta «De onde partes?»)
  const botaoUltimaPosicao = ultimaPosAparelho ? (
            <button
              type="button"
              data-teste="partir-ultima-posicao"
              onClick={() => setManualLocation(ultimaPosAparelho.lat, ultimaPosAparelho.lon, t('Última posição conhecida'))}
              className="mt-2 w-full min-h-[44px] px-3 rounded-[10px] bg-[#F4F4F2] active:bg-[#E6E6E3] flex items-center gap-2.5 text-left cursor-pointer"
            >
              <History className="w-4 h-4 shrink-0 text-[#5C5C5C] stroke-[2.25]" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-[#111111] truncate">{t('Última posição conhecida')}</span>
                <span className="block text-[12px] text-[#5C5C5C] truncate">{(() => { const min = Math.max(0, Math.round((Date.now() - ultimaPosAparelho.timestamp) / 60_000)); return min < 60 ? t('há {n} min', { n: min }) : min < 48 * 60 ? t('há {n} h', { n: Math.round(min / 60) }) : t('há {n} dias', { n: Math.round(min / 1440) }); })()}</span>
              </span>
            </button>
  ) : null;

  const conviteLocalizacao = () => {
    if (pesquisarLocal) {
      // no telemóvel, a procura do local é o ecrã inteiro (PesquisaEcraInteiro)
      if (!ecraLargo) return null;
      return (
        <div className="w-full max-w-[360px] rounded-[18px] bg-[#FFFFFF] border border-[#E6E6E3] shadow-[0_16px_40px_rgba(17,17,17,0.18)] p-3.5 text-left">
          <div className="flex items-center justify-between mb-2">
            <span className="min-w-0 text-[13px] font-bold text-[#111111]">
              {destinoPendenteRef.current ? t('De onde partes?') : t('Procurar um local')}
              {destinoPendenteRef.current && <span className="block truncate text-[12px] font-medium text-[#5C5C5C]" data-teste="destino-pendente">{t('Para {d}', { d: destinoPendenteRef.current.title })}</span>}
            </span>
            <button
              onClick={() => { destinoPendenteRef.current = null; setPesquisarLocal(false); setDestinationQuery(''); }}
              className="text-[12px] font-semibold text-[#5C5C5C] cursor-pointer px-1 py-1"
            >
              {t('Voltar')}
            </button>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5C5C5C] stroke-[2] pointer-events-none" />
            <InputPesquisa
              autoFocus
              valor={destinationQuery}
              onTexto={setDestinationQuery}
              placeholder={t('Rua, localidade ou paragem')}
              className="w-full pl-9 pr-3 h-11 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[10px] text-[14px] text-[#111111] placeholder-[#5C5C5C] focus:outline-none focus:border-[#111111]"
            />
          </div>
          {destinoPendenteRef.current && suggestions.length === 0 && botaoUltimaPosicao}
          {suggestions.length > 0 && <div className="mt-2">{listaSugestoes(true)}</div>}
          {!destinationQuery.trim() && <div className="mt-2 max-h-56 overflow-y-auto empty:hidden"><DestinosRecentes fora={destinoPendenteRef.current} onEscolher={handleSelectDestination} /></div>}
        </div>
      );
    }

    const aPedir = gpsStatus === 'requesting' && !pedidoLento;
    const bloqueada = gpsStatus === 'denied';
    const semSinal = gpsStatus === 'unavailable' || (gpsStatus === 'requesting' && pedidoLento);
    const telemovelDesligado = bloqueada && motivoBloqueio === 'sistema';
    const recusou = bloqueada && motivoBloqueio === 'recusado';
    // Android: o Chrome não mostrou o aviso «Ligar a localização?» (está na pausa depois de uma recusa)
    const semAvisoAndroid = telemovelDesligado && semAvisoSistema && !eIphone;

    // Sem localização: três opções — pedir outra vez, tentar outra vez (depois de ligar a
    // localização ou mudar as definições) e escolher um local à mão
    if ((bloqueada || semSinal) && naAppPlay && permGeo === 'prompt') {
      return (
        <div className="w-full max-w-[340px] rounded-[18px] bg-[#FFFFFF] border border-[#E6E6E3] shadow-[0_16px_40px_rgba(17,17,17,0.18)] px-4 pt-4 pb-2 text-center" data-teste="app-play-sem-localizacao">
          <div className="flex items-center gap-3 text-left">
            <span className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-[#F4F4F2] text-[#111111]">
              <MapPinOff className="w-5 h-5 stroke-[2.25]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold text-[#111111] leading-tight">{t('Esta versão da app não recebe a localização')}</h2>
              <p className="mt-0.5 text-[13px] text-[#5C5C5C] leading-snug">{t('Abre a PAROU no Chrome: lá a localização funciona. A versão nova da app na Play Store já resolve isto.')}</p>
            </div>
          </div>
          <a
            href="intent://parou.pt/#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fparou.pt%2F;end"
            data-teste="abrir-no-chrome"
            className="mt-3.5 w-full h-11 rounded-[12px] brand-chamfer bg-[#FF6B1A] text-[#111111] font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <Navigation className="w-[18px] h-[18px] stroke-[2.25]" />
            {t('Abrir no Chrome')}
          </a>
          <a
            href="https://play.google.com/store/apps/details?id=pt.parou.app"
            className="mt-2 w-full h-10 rounded-[12px] border border-[#E6E6E3] bg-[#FFFFFF] text-[#111111] font-semibold text-[14px] flex items-center justify-center gap-2 active:bg-[#F4F4F2] transition-colors"
          >
            {t('Atualizar na Play Store')}
          </a>
          <div className="mt-1 flex items-center justify-center divide-x divide-[#E6E6E3]">
            <button onClick={() => activateLocation(true)} className="h-10 px-3 text-[13px] font-medium text-[#5C5C5C] cursor-pointer">{t('Tentar outra vez')}</button>
            <button onClick={() => { setPesquisarLocal(true); setDestinationQuery(''); }} className="h-10 px-3 text-[13px] font-semibold text-[#111111] cursor-pointer">{t('Escolher um local')}</button>
          </div>
        </div>
      );
    }
    if (bloqueada || semSinal) {
      // ligada e autorizada, mas sem posição do telemóvel (no metro, num túnel, dentro de um edifício): não é «desligada»
      const gpsSemSinal = semSinal && semSinalGps && !bloqueada;
      const desligada = !gpsSemSinal && (telemovelDesligado || semSinal);
      const titulo = gpsSemSinal ? 'Sem sinal de GPS' : desligada ? 'Liga a localização' : recusou ? 'Localização não autorizada' : 'Localização bloqueada';
      const texto = gpsSemSinal
        ? 'O telemóvel não está a dar a posição (no metro, num túnel ou dentro de um edifício). A PAROU continua a tentar sozinha.'
        : semAvisoAndroid
        ? 'O Chrome não mostrou o aviso do Android para a ligar: faz uma pausa depois de alguém o recusar.'
        : desligada
        ? 'A localização do telemóvel parece estar desligada. Liga-a e a PAROU continua sozinha.'
        : recusou
          ? 'Toca em Ativar localização e escolhe Permitir quando o telemóvel perguntar.'
          : 'O browser não está a deixar a PAROU usar a localização.';
      const passos: string[] = gpsSemSinal
        ? (eIphone
            ? ['Chega-te a uma janela ou sai do túnel: a posição volta sozinha.', 'Confirma em Definições › Privacidade › Serviços de localização › Safari: «Durante a utilização» e «Localização exata».', 'Ou escolhe um local para ver o que passa perto.']
            // dentro de casa o GPS sozinho pode nunca dar a posição; com a precisão da Google (Wi-Fi e rede) dá em segundos
            : ['Nas definições do telemóvel, em Localização, liga «Precisão da localização Google» (usa o Wi-Fi e a rede: funciona dentro de casa).', 'Confirma que o Chrome pode usar a localização exata: Definições › Aplicações › Chrome › Autorizações › Localização.', 'Ou escolhe um local para ver o que passa perto.'])
        : semAvisoAndroid
        ? ['Desliza o dedo de cima para baixo e liga a Localização.', 'Para o aviso voltar: toca no ícone ao lado do endereço, repõe as permissões e toca outra vez em Ativar localização.']
        : desligada
        ? (eIphone
            ? ['Abre Definições › Privacidade e segurança › Serviços de localização e liga-os.', 'Na mesma lista, em Safari, escolhe «Durante a utilização».', 'Volta aqui: a PAROU tenta outra vez sozinha.']
            : ['Desliza o dedo de cima para baixo e liga a Localização.', 'A poupança de bateria também a pode desligar.', 'Se mesmo assim não der: ⓘ ao lado do endereço › Permissões › Localização › Permitir.'])
        : (eIphone
            ? ['No Safari, toca em «aA» (ou ⋯) ao lado do endereço › Definições do site.', 'Em Localização, escolhe «Permitir».', 'Confirma também Definições › Privacidade › Serviços de localização.']
            : ['Toca no ⓘ ou no cadeado ao lado do endereço.', 'Abre Permissões › Localização e escolhe «Permitir».', 'Confirma também que a Localização do telemóvel está ligada.']);
      return (
        <div className="w-full max-w-[340px] rounded-[18px] bg-[#FFFFFF] border border-[#E6E6E3] shadow-[0_16px_40px_rgba(17,17,17,0.18)] px-4 pt-4 pb-2 text-center">
          <div className="flex items-center gap-3 text-left">
            <span className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-[#F4F4F2] text-[#111111]">
              <MapPinOff className="w-5 h-5 stroke-[2.25]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold text-[#111111] leading-tight">{t(titulo)}</h2>
              <p className="mt-0.5 text-[13px] text-[#5C5C5C] leading-snug">{t(texto)}</p>
            </div>
          </div>

          {gpsSemSinal ? (
            // a localização já está ligada: a ação é só tentar outra vez (a app também tenta sozinha de 20 em 20 s)
            <button
              onClick={() => activateLocation(true)}
              data-teste="tentar-localizacao"
              className="mt-3.5 w-full h-11 rounded-[12px] brand-chamfer bg-[#FF6B1A] text-[#111111] font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
            >
              <RefreshCw className="w-[18px] h-[18px] stroke-[2.25]" />
              {t('Tentar outra vez')}
            </button>
          ) : (<>
          <button
            onClick={() => {
              activateLocation(true);
              // Se o telemóvel não chegar a perguntar, mostra como resolver
              setTimeout(() => setAjudaLocalizacao(true), 1200);
            }}
            data-teste="ativar-localizacao"
            className="mt-3.5 w-full h-11 rounded-[12px] brand-chamfer bg-[#FF6B1A] text-[#111111] font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
          >
            <Navigation className="w-[18px] h-[18px] stroke-[2.25]" />
            {t('Ativar localização')}
          </button>
          <button
            onClick={() => activateLocation(true)}
            data-teste="tentar-localizacao"
            className="mt-2 w-full h-10 rounded-[12px] border border-[#E6E6E3] bg-[#FFFFFF] text-[#111111] font-semibold text-[14px] flex items-center justify-center gap-2 active:bg-[#F4F4F2] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 stroke-[2.25]" />
            {t('Tentar outra vez')}
          </button>
          </>)}

          {(ajudaLocalizacao || semAvisoAndroid) && (
            <ol data-teste={semAvisoAndroid ? 'sem-aviso-android' : undefined} className="mt-2.5 text-left text-[13px] text-[#111111] leading-snug space-y-1 bg-[#F4F4F2] rounded-[12px] p-3 list-decimal pl-7">
              {passos.map((p) => <li key={p}>{t(p)}</li>)}
            </ol>
          )}

          <div className="mt-1 flex items-center justify-center divide-x divide-[#E6E6E3]">
            {!ajudaLocalizacao && !semAvisoAndroid && (
              <button
                onClick={() => setAjudaLocalizacao(true)}
                className="h-10 px-3 text-[13px] font-medium text-[#5C5C5C] cursor-pointer"
              >
                {t('Como resolver?')}
              </button>
            )}
            <button
              onClick={() => { setPesquisarLocal(true); setDestinationQuery(''); }}
              className="h-10 px-3 text-[13px] font-semibold text-[#111111] cursor-pointer"
            >
              {t('Escolher um local')}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full max-w-[340px] rounded-[18px] bg-[#FFFFFF] border border-[#E6E6E3] shadow-[0_16px_40px_rgba(17,17,17,0.18)] px-5 pt-5 pb-4 text-center">
        <div className="relative mx-auto w-14 h-14 flex items-center justify-center">
          {!bloqueada && !semSinal && <span className="absolute inset-0 rounded-full bg-[#FF6B1A]/25 animate-ping" />}
          <span className={`relative w-14 h-14 rounded-full flex items-center justify-center ${bloqueada || semSinal ? 'bg-[#F4F4F2] text-[#111111]' : 'bg-[#FF6B1A] text-[#111111]'}`}>
            {aPedir ? (
              <RefreshCw className="w-6 h-6 stroke-[2.25] animate-spin" />
            ) : bloqueada || semSinal ? (
              <MapPinOff className="w-6 h-6 stroke-[2.25]" />
            ) : (
              <Navigation className="w-6 h-6 stroke-[2.25]" />
            )}
          </span>
        </div>
        <h2 className="mt-3 text-[18px] font-bold text-[#111111] leading-tight">
          {t(aPedir ? 'A localizar…' : bloqueada ? 'Localização bloqueada' : semSinal ? 'Sem sinal de GPS' : 'Vê o que passa perto de ti')}
        </h2>
        <p className="mt-1.5 text-[13px] text-[#5C5C5C] leading-snug">
          {t(aPedir
            ? 'Se o telemóvel perguntar, toca em Permitir.'
            : bloqueada
              ? 'Toca no cadeado (ou no ⓘ) ao lado do endereço, permite a Localização e volta a tentar.'
              : semSinal
                ? 'Não conseguimos obter a tua posição. Confirma que a localização do telemóvel está ligada.'
                : 'Ativa a localização para veres as paragens à tua volta e quando chega o próximo autocarro, metro ou comboio, em tempo real.')}
        </p>
        {!bloqueada && !semSinal && (
          <NotaLocalizacao onAbrir={() => setDialogoLocalizacao(true)} className="mt-2.5 -mb-1" centrada />
        )}
        {!aPedir && (
          <button
            onClick={() => activateLocation(true)}
            data-teste="ativar-localizacao"
            className="mt-4 w-full h-12 rounded-[12px] brand-chamfer bg-[#FF6B1A] text-[#111111] font-bold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
          >
            <LocateFixed className="w-[18px] h-[18px] stroke-[2.25]" />
            {t(bloqueada || semSinal ? 'Tentar outra vez' : 'Ativar localização')}
          </button>
        )}
        <button
          onClick={() => { setPesquisarLocal(true); setDestinationQuery(''); }}
          className="mt-2 w-full h-10 text-[13px] font-semibold text-[#111111] underline-offset-2 hover:underline cursor-pointer"
        >
          {t('Ou escolhe um local')}
        </button>
      </div>
    );
  };

  const asTuasParagens = (lista: ParagemFavorita[]) => (!selectedStop && activeFilterTab === 'todos' && lista.length > 0 ? (
    <ParagensRapidas
      paragens={lista.slice(0, 4)}
      haMais={paragensFavoritas(20).length > 4}
      aoAbrir={abrirFavoritaSemLoc}
      aoVerTodos={onAbrirFavoritos}
    />
  ) : null);

  return (
    <div
      className="relative flex flex-col lg:flex-row [@media(max-height:480px)_and_(min-width:560px)]:max-lg:flex-row w-full h-full bg-[var(--d6-page)] overflow-hidden"
      // O ecrã do Perto nunca desliza como um todo (só as listas lá dentro)
      onScroll={(e) => { const el = e.currentTarget; if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; } }}
    >
      {/* Painel: Transportes perto */}
      <aside ref={painelRef} className="d6-sheet relative z-10 -mt-4 lg:mt-0 lg:!rounded-none [@media(max-height:480px)_and_(min-width:560px)]:max-lg:!mt-0 [@media(max-height:480px)_and_(min-width:560px)]:max-lg:!rounded-none [@media(max-height:480px)_and_(min-width:560px)]:max-lg:h-full [@media(max-height:480px)_and_(min-width:560px)]:max-lg:min-w-0 flex-1 min-h-0 lg:flex-none lg:w-[460px] lg:h-full flex flex-col lg:rounded-none lg:shadow-none lg:border-r lg:border-[var(--d6-hairline)]">
        {/* Pega: puxa-se para baixo para ver o mapa em grande e para cima para voltar (utils/mapaMaior.ts); tocar também muda */}
        {podeMapaMaior && (
          <button
            type="button"
            data-teste="pega-painel"
            onClick={() => setMapaMaiorPedido((v) => !v)}
            aria-expanded={!mapaMaior}
            aria-label={mapaMaior ? t('Mapa mais pequeno') : t('Mapa maior')}
            className="lg:hidden [@media(max-height:480px)_and_(min-width:560px)]:hidden absolute z-30 top-0 left-1/2 -translate-x-1/2 w-28 h-[18px] flex justify-center cursor-pointer"
          >
            <span className="d6-grabber !mt-[5px] !h-[4px] !w-9" />
          </button>
        )}
        {/* Cabeçalho (telemóvel): na rota, seta para voltar aos transportes perto */}
        {emRota && (selectedDestination || emViagem) && (
          <div className="lg:hidden shrink-0 px-4 pt-2 pb-2.5">
            <div className="mt-2 flex items-center gap-3">
              <button
                onClick={handleClearDestination}
                className="shrink-0 w-10 h-10 -ml-1 rounded-full bg-[#F4F4F2] active:bg-[#E6E6E3] text-[#111111] flex items-center justify-center cursor-pointer"
                aria-label={t('Voltar aos transportes perto')}
              >
                <ArrowLeft className="w-5 h-5 stroke-[2.25]" />
              </button>
              <div className="min-w-0 flex-1">
                <h2 className="font-condensada text-[22px] leading-none font-bold text-[#111111]">{t('Como chegar')}</h2>
                {userCoords?.isManual && destinosViagem.length <= 1 && selectedDestination ? (
                  // partida escolhida à mão (sem GPS): diz de onde e deixa mudar
                  <button
                    type="button"
                    data-teste="mudar-partida"
                    onClick={() => { destinoPendenteRef.current = selectedDestination; setDestinationQuery(''); setPesquisarLocal(true); setConviteCompleto(true); }}
                    className="mt-1 max-w-full flex items-center gap-1 text-left text-[12px] text-[#5C5C5C] cursor-pointer"
                  >
                    <span className="truncate">{t('De {o} a {d}', { o: userCoords.locationLabel === t('Última posição conhecida') ? t('última posição conhecida') : (userCoords.locationLabel || t('local escolhido')), d: selectedDestination.title })}</span>
                    <span className="shrink-0 font-semibold text-[#111111] underline">{t('Mudar')}</span>
                  </button>
                ) : (
                <p className="text-[12px] text-[#5C5C5C] mt-1 truncate">
                  {destinosViagem.length > 1 ? tn(destinosViagem.length, '{n} paragem', '{n} paragens') : t('a {d}', { d: (destinosViagem[0]?.dest ?? selectedDestination)?.title || '' })}
                </p>
                )}
              </div>
              {(emViagem || calculatedRoutes.length > 0) && (
                <button
                  onClick={abrirEditor}
                  data-teste="juntar-paragem-cabecalho"
                  className="shrink-0 w-11 h-11 rounded-full border border-[#E6E6E3] bg-[#FFFFFF] text-[#111111] flex items-center justify-center cursor-pointer active:bg-[#F4F4F2]"
                  aria-label={t('Adicionar paragens à rota')}
                  title={t('Adicionar paragens à rota')}
                >
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                </button>
              )}
            </div>
          </div>
        )}
        {/* Cabeçalho (telemóvel) */}
        <div className={`${emRota ? 'hidden ' : ''}lg:hidden shrink-0 px-4 pt-2.5 pb-1.5`}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="d6-titulo d6-titulo-linha !text-[18px]">
                {t('Transportes perto')}
              </h2>
              <p className="sr-only">{subtitulo}</p>
            </div>
            <div className="shrink-0 flex items-center gap-1.5">
              <FrescuraDados compacto quando={lastFetchedAt} aoAtualizar={() => loadNearbyDataRef.current?.()} />
              {localizacaoPronta && (userCoords?.isManual ? (
                <button
                  onClick={() => activateLocation(true)}
                  className="shrink-0 h-8 px-3 rounded-full bg-[var(--d6-pill)] text-[var(--d6-pill-text)] text-[12px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <LocateFixed className="w-3.5 h-3.5 stroke-[2.25]" /> {t('Usar GPS')}
                </button>
              ) : (
                <span className="shrink-0 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--d6-muted)]" data-estado-rede={semRede ? 'guardado' : haTempoReal ? 'ao-vivo' : 'horario'}>
                  <span className={`w-2 h-2 rounded-full ${semRede || !haTempoReal ? 'bg-[#94A3B8]' : 'bg-[#229A52]'}`} aria-hidden="true" />
                  {semRede ? t('Guardado') : haTempoReal ? t('Ao vivo') : t('Horário')}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Desktop Header: Brand / Search / Radar Context */}
        <div className="hidden lg:flex flex-col p-4 border-b border-[#E6E6E3] bg-[#FFFFFF] gap-3">
          <div className="flex items-center justify-between">
            {/* O logótipo já está no topo: aqui o título do painel, como no telemóvel */}
            <div>
              <h2 className="d6-titulo d6-titulo-linha !text-[20px]">{t('Transportes perto')}</h2>
              <FrescuraDados quando={lastFetchedAt} aoAtualizar={() => loadNearbyDataRef.current?.()} />
            </div>
            <div className="flex items-center gap-3">
              {botaoFavoritos}
              {/* Sem localização já o diz o aviso por cima do mapa, com o botão para a ligar */}
              <div className={`flex items-center gap-1.5 ${gpsStatus === 'active' || gpsStatus === 'requesting' ? '' : 'hidden'}`}>
              <span className={`w-2 h-2 rounded-full ${gpsStatus === 'active' ? 'bg-[#16A34A]' : 'bg-[#6B6B6B]'}`} />
              <span className="text-xs text-[#5C5C5C] font-medium">
                {t(gpsStatus === 'active' ? (userCoords?.isManual ? 'Local escolhido' : 'GPS ativo') : gpsStatus === 'requesting' ? 'A localizar…' : 'Localização desligada')}
              </span>
            </div>
            </div>
          </div>

          {/* Search Box */}
          <div className={`relative flex items-center gap-2 ${emViagem ? 'hidden' : ''}`}>
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5C5C5C] stroke-[2]" />
              <InputPesquisa
                valor={destinationQuery}
                onTexto={setDestinationQuery}
                onLimpar={handleClearDestination}
                onFocus={() => setPesquisaPcAberta(true)}
                onBlur={() => setPesquisaPcAberta(false)}
                placeholder={localizacaoPronta ? t('Para onde vais?') : t('Procurar um local')}
                className="w-full pl-9 pr-8 py-2 bg-[#F4F4F2] border border-[#E6E6E3] rounded-[10px] text-sm text-[#111111] placeholder-[#5C5C5C] focus:outline-none focus:border-[#111111] min-h-[44px]"
                classeLimpar="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C5C5C] hover:text-[#111111] p-1 cursor-pointer"
                rotuloLimpar={t('Limpar pesquisa')}
              />
            </div>
            {localizacaoPronta && !pesquisarLocal && !emRota && (
              <button
                type="button"
                onClick={abrirEditor}
                data-teste="juntar-paragem-pc"
                className="shrink-0 w-11 h-11 rounded-full bg-[#F4F4F2] border border-[#E6E6E3] text-[#111111] flex items-center justify-center cursor-pointer hover:bg-[#E6E6E3]"
                aria-label={t('Adicionar paragens à rota')}
                title={t('Adicionar paragens à rota')}
              >
                <Plus className="w-5 h-5 stroke-[2.5]" />
              </button>
            )}
            {suggestions.length > 0 && !pesquisarLocal && (
              <div className="absolute left-0 right-0 top-full mt-1 z-50">{listaSugestoes(false)}</div>
            )}
            {pesquisaPcAberta && !destinationQuery.trim() && !pesquisarLocal && (
              <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-[#FFFFFF] border border-[#E6E6E3] rounded-[12px] shadow-lg max-h-80 overflow-y-auto empty:hidden">
                <DestinosRecentes aqui={coordsPesquisaRef.current} onEscolher={handleSelectDestination} />
              </div>
            )}
          </div>
        </div>

        {/* Avisos no topo (greves e perturbações graves à volta): até dois, cada um abre os Alertas */}
        {!emRota && avisosTopo.length > 0 && localizacaoPronta && (
          <div className="shrink-0 mx-3 mb-1.5 lg:mx-0 lg:mb-0 [@media(max-height:480px)_and_(min-width:560px)]:[&>button+button]:hidden bg-[#FFF7ED] border border-[#FFEDD5] lg:border-x-0 lg:border-t-0 rounded-[10px] lg:rounded-none overflow-hidden divide-y divide-[#FFEDD5]">
            {avisosTopo.map((aviso) => (
              <button
                key={aviso.id}
                type="button"
                onClick={() => onAbrirAlertas?.()}
                data-teste="aviso-perto"
                className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between text-left text-xs text-[#9A3412] cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#C2410C] shrink-0 stroke-[2]" aria-hidden="true" />
                  {/* o operador à frente: em 320 px o título corta-se e era o nome do operador que desaparecia */}
                  <span className="truncate">
                    {aviso.operador && !new RegExp(`^\\W*${aviso.operador.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(aviso.título || '') && (
                      <span className="font-bold">{aviso.operador} · </span>
                    )}
                    <span className="font-semibold">{tituloDoAviso(aviso)}</span>
                  </span>
                </span>
                <span data-teste="aviso-perto-quando" className="font-condensada text-[13px] font-bold text-[#C2410C] uppercase tracking-wide shrink-0 ml-2">
                  {quandoAviso(aviso)}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Filtros por modo */}
        {!emRota && (
        <div className="flex items-center px-3 lg:px-4 pb-1.5 lg:py-2 lg:border-b lg:border-[#E6E6E3] gap-1.5 overflow-x-auto shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(['todos', 'autocarro', 'metro', 'comboio', 'barco', 'favoritos'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveFilterTab(tab)}
              className={`d6-pill shrink-0 h-10 !px-3.5 text-[14px] font-semibold capitalize whitespace-nowrap cursor-pointer ${
                tab === 'favoritos' ? 'max-[420px]:hidden' : ''
              } ${
                activeFilterTab === tab ? 'd6-pill-ativa' : ''
              }`}
            >
              {tab === 'autocarro' ? <Bus className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" /> : tab === 'metro' ? <TrainFrontTunnel className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" /> : tab === 'comboio' ? <TrainFront className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" /> : tab === 'barco' ? <Ship className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" /> : tab === 'favoritos' ? <Star className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" /> : null}
              {tab === 'todos' ? t('Todos') : tab === 'favoritos' ? t('Favoritas') : t(tab)}
            </button>
          ))}
        </div>
        )}
        {!emRota && <div className="shrink-0 px-4 pb-2.5 empty:hidden"><AvisoQuadra /></div>}

        {/* «Sair agora»: num sítio fixo por cima das opções (a calcular, sem resultados ou com opções), para o campo da hora
            não ser recriado quando a lista volta a calcular (perdia a confirmação da hora) */}
        {emRota && !emViagem && selectedDestination && (
          <div className="shrink-0 px-4 pt-2 lg:hidden">{seletorPartidaRota}</div>
        )}

        {/* Percursos: a calcular / sem resultados */}
        {emRota && !emViagem && selectedDestination && calculatedRoutes.length === 0 && (
          <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-6">
            <div className="hidden lg:flex items-center gap-2.5 pb-3">
              <button onClick={handleClearDestination} className="shrink-0 w-9 h-9 rounded-full bg-[#F4F4F2] active:bg-[#E6E6E3] text-[#111111] flex items-center justify-center cursor-pointer" aria-label={t('Voltar aos transportes perto')}>
                <ArrowLeft className="w-4.5 h-4.5 stroke-[2.25]" />
              </button>
              <span className="font-semibold text-[15px] text-[#111111] truncate">{t('Como chegar')} {t('a {d}', { d: selectedDestination.title })}</span>
            </div>
            {/* no computador, por baixo do título (no telemóvel está num sítio fixo, acima) */}
            <div className="hidden lg:block pb-2">{seletorPartidaRota}</div>
            {isCalculatingRoutes ? (
              <div className="rounded-[14px] border border-[#E6E6E3] p-4 flex items-center gap-3 text-[14px] text-[#5C5C5C]">
                <RefreshCw className="w-4 h-4 animate-spin text-[#111111] stroke-[2] shrink-0" />
                <span>{partidaRota
                  ? t('A calcular percursos para sair {dia} às {hora}…', { dia: (proximosDias(7).find((d) => d.data === partidaRota.data)?.rotulo || partidaRota.data).toLowerCase(), hora: partidaRota.hora })
                  : t('A calcular percursos com os horários de hoje…')}</span>
              </div>
            ) : estadoRotas === 'erro' ? (
              <div className="rounded-[14px] bg-[#F4F4F2] p-4" data-teste="rotas-erro" role="alert">
                <p className="text-[14px] font-semibold text-[#111111]">{t('Não foi possível calcular este percurso.')}</p>
                <p className="text-[13px] text-[#5C5C5C] mt-1 leading-snug">{t('Verifica a ligação e tenta outra vez.')}</p>
                <button
                  type="button"
                  onClick={() => calculateRoutesToDestination(selectedDestination.latitude, selectedDestination.longitude, selectedDestination.title)}
                  className="mt-3 h-10 px-4 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[14px] font-semibold cursor-pointer"
                  data-teste="rotas-tentar"
                >
                  {t('Tentar outra vez')}
                </button>
              </div>
            ) : (
              <div className="rounded-[14px] bg-[#F4F4F2] p-4">
                <p className="text-[14px] font-semibold text-[#111111]">{operadorRota ? t('Sem viagens da {o} a esta hora.', { o: operadorRota.nome }) : t('Sem ligações encontradas')}</p>
                {operadorRota ? (
                  <button type="button" onClick={() => setOperadorRota(null)} data-teste="ver-todos-operadores" className="mt-3 mr-2 h-10 px-4 rounded-[10px] bg-[#FFFFFF] border border-[#E6E6E3] text-[#111111] text-[14px] font-semibold cursor-pointer">
                    {t('Ver todos os operadores')}
                  </button>
                ) : (
                <p className="text-[13px] text-[#5C5C5C] mt-1 leading-snug">
                  {textoSemLigacao(longeRota)}
                </p>
                )}
                <button onClick={handleClearDestination} className="mt-3 h-10 px-4 rounded-[10px] bg-[#111111] text-[#FFFFFF] text-[14px] font-semibold cursor-pointer">
                  {t('Voltar aos transportes perto')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Vários destinos: um troço por destino, cada um com as suas opções */}
        {emViagem && (
          <React.Suspense fallback={<div className="p-4 space-y-3" aria-hidden="true"><div className="parou-esqueleto h-24" /><div className="parou-esqueleto h-24" /></div>}><RotaVariosDestinos
            origem={{ lat: userCoords?.latitude ?? 38.7253, lon: userCoords?.longitude ?? -9.1500 }}
            origemNome={userCoords?.isManual ? userCoords.locationLabel : undefined}
            destinos={destinosViagem}
            onMudar={setDestinosViagem}
            onSair={handleClearDestination}
            onMapa={setMapaViagem}
            onAdicionar={abrirEditor}
            inicial={viagemSemente}
          /></React.Suspense>
        )}

        {partilhaViagem && <PartilhaEmCurso partilha={partilhaViagem} />}

        {/* Route Planning Result Panel (if destination active) */}
        {emRota && !emViagem && selectedDestination && calculatedRoutes.length > 0 && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-1 pb-6 space-y-3">
            <div className="hidden lg:flex items-center gap-2.5 px-1 pb-1">
              <button onClick={handleClearDestination} className="shrink-0 w-9 h-9 rounded-full bg-[#F4F4F2] active:bg-[#E6E6E3] text-[#111111] flex items-center justify-center cursor-pointer" aria-label={t('Voltar aos transportes perto')}>
                <ArrowLeft className="w-4.5 h-4.5 stroke-[2.25]" />
              </button>
              <span className="font-semibold text-[15px] text-[#111111] truncate min-w-0 flex-1">{t('Como chegar')} {t('a {d}', { d: selectedDestination.title })}</span>
              <button
                onClick={abrirEditor}
                data-teste="juntar-paragem-cabecalho-pc"
                className="shrink-0 w-9 h-9 rounded-full border border-[#E6E6E3] bg-[#FFFFFF] text-[#111111] flex items-center justify-center cursor-pointer hover:bg-[#F4F4F2]"
                aria-label={t('Adicionar paragens à rota')}
                title={t('Adicionar paragens à rota')}
              >
                <Plus className="w-4.5 h-4.5 stroke-[2.5]" />
              </button>
            </div>

            <div className="hidden lg:block px-1">{seletorPartidaRota}</div>
            <div className="space-y-2">
              {calculatedRoutes.map((route) => (
                <OpcaoRota
                  key={route.id}
                  route={route}
                  selecionada={selectedRoute?.id === route.id}
                  detalhes={rotaAbertaId === route.id}
                  destinoNome={selectedDestination.title}
                  partilha={{ destino: { nome: selectedDestination.title, lat: selectedDestination.latitude, lon: selectedDestination.longitude }, posicao: userCoords, ativa: partilhaViagem }}
                  onSelecionar={() => { setSelectedRoute(route); setRotaAbertaId((aberta) => (aberta === route.id ? null : route.id)); }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Lista de paragens */}
        {!emRota && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-0 pb-4 lg:px-3 lg:pt-3 space-y-1 lg:space-y-2">
          {/* Com localização as guardadas vêm depois das paragens mais perto (em cima do metro, o primeiro é o metro) */}
          {!localizacaoPronta && !(gpsStatus === 'requesting' && localizacaoJaDada) && asTuasParagens(favoritasSemLoc)}
          {localizacaoPronta && filteredStops.length === 0 && asTuasParagens(favoritasSemLoc)}
          {!localizacaoPronta && gpsStatus !== 'requesting' ? (
            // Sem localização: primeiro as paragens favoritas com as próximas partidas; depois pontos de partida reais
            <>
            {favoritasSemLoc.length > 0 && activeFilterTab !== 'todos' && (() => {
              // Os filtros também servem sem localização: escolhem entre as paragens guardadas (e as do mapa)
              const doModo = activeFilterTab === 'favoritos' ? favoritasSemLoc : favoritasSemLoc.filter((p) => normalizeTransportMode(p.modo || '').toLowerCase() === activeFilterTab);
              return doModo.length > 0
                ? <FavoritasSemLocalizacao paragens={doModo} aoAbrir={abrirFavoritaSemLoc} />
                : <p className="px-1 py-3 text-[14px] text-[var(--d6-muted)]" data-teste="sem-favoritas-do-modo">{t('Nenhuma das tuas paragens guardadas é deste tipo.')}</p>;
            })()}
            <div data-teste="pontos-partida" className={favoritasSemLoc.length > 0 ? 'pt-3' : undefined}>
              <p className="px-1 pt-1 pb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#5C5C5C]">{t('Ou começa por uma estação')}</p>
              <div className="rounded-[14px] border border-[#E6E6E3] divide-y divide-[#E6E6E3] overflow-hidden">
                {PONTOS_PARTIDA.map((p) => (
                  <button
                    key={p.nome}
                    type="button"
                    onClick={() => { setPesquisarLocal(false); setManualLocation(p.lat, p.lon, p.nome); setFollowMode(true); }}
                    className="w-full flex items-center gap-3 px-3.5 py-3 text-left bg-[#FFFFFF] active:bg-[#F4F4F2] hover:bg-[#FAFAF8] transition-colors cursor-pointer"
                  >
                    <span className="w-9 h-9 shrink-0 rounded-[10px] bg-[#F4F4F2] text-[#111111] flex items-center justify-center">
                      {p.tipo === 'metro' ? <TrainFrontTunnel className="w-[18px] h-[18px] stroke-[2]" /> : <TrainFront className="w-[18px] h-[18px] stroke-[2]" />}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-bold text-[#111111] leading-tight truncate">{p.nome}</span>
                      <span className="block text-[13px] text-[#5C5C5C] leading-snug">{p.cidade}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#9A9A96] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
            </>
          ) : !localizacaoPronta ? (
            <>
            <div className="space-y-2" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-[14px] border border-[#E6E6E3] p-3.5" style={{ opacity: 1 - i * 0.28 }}>
                  <div className="flex items-center justify-between gap-3">
                    <div className={`h-4 w-1/2 rounded bg-[#F4F4F2] ${gpsStatus === 'requesting' ? 'animate-pulse' : ''}`} />
                    <div className={`h-5 w-12 rounded-full bg-[#F4F4F2] ${gpsStatus === 'requesting' ? 'animate-pulse' : ''}`} />
                  </div>
                  <div className="mt-3 flex items-center gap-2.5">
                    <div className="h-7 w-9 rounded-[4px] bg-[#F4F4F2]" />
                    <div className="h-3.5 flex-1 rounded bg-[#F4F4F2]" />
                    <div className="h-6 w-12 rounded bg-[#F4F4F2]" />
                  </div>
                </div>
              ))}
            </div>
            {localizacaoJaDada && asTuasParagens(favoritasSemLoc)}
            </>
          ) : isDbLoading && filteredStops.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5C5C5C] flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#111111] stroke-[2]" />
              <span>{traduzirCarregamento(dbLoadingMessage || 'A carregar horários…')}</span>
            </div>
          ) : isLoadingNearby && filteredStops.length === 0 ? (
            <div role="status" aria-label={t('A procurar paragens próximas…')} className="pt-1">
              {[0, 1, 2].map((i) => (
                <div key={i} aria-hidden="true" style={{ opacity: 1 - i * 0.3 }}>
                  <div className="flex items-center gap-3 px-1 py-2"><div className="parou-esqueleto h-4 w-2/5 rounded-full" /><div className="parou-esqueleto h-5 w-16 rounded-full ml-auto" /></div>
                  <div className="parou-esqueleto h-[64px] rounded-[16px] mb-2" />
                </div>
              ))}
            </div>
          ) : filteredStops.length > 0 ? (
            <>
            {paragensVisiveis.map((stop, ordemStop) => {
              const isSelected = selectedStop?.id === stop.id;
              const stopDeps = juntarPartidasUnir(stop.nextDepartures || [], partidasUnirDe(stop), stop.jaPassaram);
              const IconeModo = iconeModo(stop.transportMode);

              // Detetar aviso de desatualizado uma única vez por grupo/operador
              const outdatedDeps = stopDeps.filter((d: any) => parseDepartureTime(d).isOutdated);
              const outdatedOps = Array.from(new Set(
                outdatedDeps.map((d: any) => d.agency_name || d.operator || d.operatorName || '').filter(Boolean)
              ));
              const outdatedNotice = outdatedOps.length > 0
                ? outdatedOps.join(' e ')
                : (outdatedDeps.length > 0 ? (stop.operatorName || 'STCP') : null);

              return (
                <React.Fragment key={stop.id}>
                <div
                  data-teste="paragem-perto"
                  className={`d6-grupo cursor-pointer ${
                    isSelected ? 'ring-2 ring-[var(--d6-pill)]' : ''
                  }`}
                  onClick={() => {
                    setSelectedStop(stop);
                    const lat = Number(stop.latitude);
                    const lon = Number(stop.longitude);
                    if (isValidCoordinate(lat, lon)) {
                      setFollowMode(false);
                      safeFlyTo(mapRef.current, lat, lon, 16.5);
                    }
                  }}
                >
                  {/* Cabeçalho da paragem */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <IconeModo className="w-4 h-4 text-[#5C5C5C] stroke-[2] shrink-0" />
                      <div className="min-w-0">
                        <h2 className="text-[16px] font-semibold text-[var(--d6-ink)] leading-snug truncate">
                          {formatTransitName(stop.name)}
                        </h2>
                        {stop.direction && (
                          <div className={`text-[13px] leading-tight truncate mt-0.5 ${stop.arrivalsOnly ? 'text-[var(--d6-muted)]' : 'text-[var(--d6-ink-soft)] font-medium'}`}>
                            {textoSentido(stop)}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-0.5">
                      <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[var(--d6-page)] text-[13px] font-semibold text-[var(--d6-ink)] tabular-nums">
                        <Footprints className="w-3 h-3 stroke-[2.25] text-[var(--d6-muted)]" />
                        {distanciaViva(userCoords, stop)?.texto ?? traduzirDistancia(stop.formattedDistance)}
                      </span>
                      {/* Estrela no canto direito: alvo de toque de 40 px, mas ocupa pouco espaço (margens negativas) */}
                      {botaoFavorito(stop, '-my-2 -mr-2')}
                    </div>
                  </div>

                  {/* Partidas */}
                  {stopDeps.length > 0 ? (
                    <div className="mt-0.5 lg:mt-2">
                      {outdatedNotice && (
                        <div className="py-1 px-1 mb-1 bg-[#F4F4F2] rounded-[6px] text-[12px] text-[#5C5C5C] flex items-center gap-1.5">
                          <AlertTriangle className="w-3 h-3 text-[#5C5C5C] stroke-[2] shrink-0" />
                          <span>Horários {outdatedNotice} podem estar desatualizados</span>
                        </div>
                      )}

                      {partidasDoCartao(stopDeps).map(({ primeira: dep, seguintes }, dIdx) => {
                        const parsed = parseDepartureTime(dep);
                        const lineCode = dep.lineCode || dep.route_short_name || stop.lines?.[0]?.code || '—';
                        const lineColor = dep.lineColor || stop.lines?.[0]?.color;
                        const destination = destinoLegivel(dep.destination || dep.headsign, dep.lineName || dep.route_long_name || stop.lines?.[0]?.name) || 'Destino';

                        const podeAbrir = podeAbrirLinha(dep);
                        const abrir = () => abrirLinhaDoCartao(stop, dep);

                        return (
                          <div
                            key={dIdx}
                            data-teste="partida-perto"
                            role={podeAbrir ? 'button' : undefined}
                            tabIndex={podeAbrir ? 0 : undefined}
                            onClick={podeAbrir ? (e) => { e.stopPropagation(); abrir(); } : undefined}
                            onKeyDown={podeAbrir ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); abrir(); } } : undefined}
                            aria-label={podeAbrir ? rotuloPercurso(lineCode, destination) : undefined}
                            className={podeAbrir ? 'cursor-pointer' : ''}
                          >
                            <CartaoPartida
                              modo={stop.transportMode}
                              color={lineColor}
                              operatorId={dep.operatorId || stop.operatorId}
                              operatorName={dep.operatorName || stop.operatorName}
                              lineName={dep.lineName}
                              lineCode={lineCode}
                              destination={destinoReal(dep, destination)}
                              subtitle={(
                                <>
                                  <PodeNaoPassar semSinal={!dep.greve && Boolean(dep.semSinal)} />
                                  {parsed.delayMinutes != null && <EtiquetaAtraso discreto minutos={parsed.delayMinutes} horario={dep.scheduledTime} aindaNaOrigem={Boolean(dep.aindaNaOrigem || dep.ainda_na_origem)} />}
                                  {parsed.delayMinutes != null && (seguintes.length > 0 || dep.operatorName || stop.operatorName) ? ' · ' : ''}
                                  {seguintes.length > 0 ? <>{t('depois às {h}', { h: seguintes[0] })}{seguintes[1] && parsed.delayMinutes == null ? <span className="max-[374px]:hidden">, {seguintes[1]}</span> : null}</> : dep.operatorName || stop.operatorName || ''}
                                  {etiquetaGreve(dep, destination)}
                                  {!dep.greve && <AvisoMesmaHora linha={dep.mesmaHoraQue} />}
                                </>
                              )}
                              eta={dep.greveCada ? <HoraDeNEmN cada={dep.greveCada} /> : parsed.bigText}
                              etaClassName={dep.greve === 'sem-servico' ? 'text-[var(--d6-muted)] line-through decoration-2' : ''}
                              meta={!dep.greveCada && parsed.subText ? parsed.subText : undefined}
                              estado={!dep.greveCada ? <EstadoPartida isRealtime={parsed.isRealtime} greve={dep.greve} semSinal={Boolean(dep.semSinal)} /> : undefined}
                            />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-[13px] text-[#5C5C5C] pt-2">
                      {stop.arrivalsOnly ? t('Daqui não parte nenhum autocarro. Para apanhar, usa a outra paragem com o mesmo nome.') : t('Toca para ver as próximas partidas.')}
                    </div>
                  )}
                </div>
                {ordemStop === Math.min(PERTO_PRIMEIRO, paragensVisiveis.length) - 1
                  && asTuasParagens(favoritasSemLoc.filter((f) => !paragensVisiveis.slice(0, PERTO_PRIMEIRO).some((s) => s.id === f.id)))}
                </React.Fragment>
              );
            })}
            {filteredStops.length > paragensVisiveis.length && (
              <button
                onClick={() => setMaxParagens((n) => n + 24)}
                className="w-full h-11 rounded-[12px] border border-[#E6E6E3] bg-[#FFFFFF] text-[14px] font-semibold text-[#111111] active:bg-[#F4F4F2] cursor-pointer"
              >
                {t('Mostrar mais paragens')} ({filteredStops.length - paragensVisiveis.length})
              </button>
            )}
            {localizacaoPronta && !userCoords?.isManual && (
              <NotaLocalizacao onAbrir={() => setDialogoLocalizacao(true)} className="px-1" />
            )}
            </>
          ) : (
            falhouCarregar && !isDbLoading ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#111111] font-semibold">{t('Não foi possível carregar os transportes.')}</p>
                <p className="text-[13px] text-[#5C5C5C]">{t('Verifica a ligação à internet e tenta outra vez.')}</p>
                <button
                  onClick={() => { setFalhouCarregar(false); loadNearbyDataRef.current?.(); }}
                  className="h-10 px-4 rounded-[12px] bg-[#111111] text-[#FFFFFF] text-[14px] font-semibold cursor-pointer"
                >
                  {t('Tentar outra vez')}
                </button>
              </div>
            ) : (
            !isDbLoading && stops.length === 0 && zonaSemHorarios(userCoords?.latitude, userCoords?.longitude) ? (
              <SemHorariosNaZona zona={zonaSemHorarios(userCoords?.latitude, userCoords?.longitude)!} />
            ) : (
            <div className="p-8 text-center text-sm text-[#5C5C5C]">
              {isDbLoading ? traduzirCarregamento(dbLoadingMessage || 'A carregar horários…') : t('Sem paragens nesta área.')}
            </div>
            )
            )
          )}
        </div>
        )}

        {/* Detalhe da paragem escolhida */}
        {selectedStop && (
          <div className="painel-paragem d6-sheet absolute inset-0 z-20 flex flex-col lg:rounded-none">
            <div className={`shrink-0 px-3 pt-1 border-b border-[var(--d6-hairline)] ${linhaAberta ? 'pb-1 max-lg:border-b-0' : 'pb-1'}`}>
              <div className={`flex items-start gap-2 ${linhaAberta ? 'max-lg:hidden' : ''}`}>
                <button
                  onClick={fecharParagem}
                  className="relative shrink-0 w-10 h-10 -ml-0.5 rounded-full bg-[var(--d6-page)] text-[var(--d6-ink)] flex items-center justify-center cursor-pointer after:content-[''] after:absolute after:-inset-1.5"
                  aria-label={t('Voltar aos transportes perto')}
                >
                  <ArrowLeft className="w-5 h-5 stroke-[2.25]" />
                </button>
                <div className="min-w-0 flex-1 pt-0.5">
                  {(() => {
                    const estilo = ESTILO_MODO[normalizeTransportMode(selectedStop.transportMode)] || ESTILO_MODO.Autocarro;
                    return (
                      <h2 className="flex items-start gap-2 font-bold text-[17px] text-[var(--d6-ink)] leading-tight min-w-0">
                        <span
                          className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center [&_svg]:w-[13px] [&_svg]:h-[13px] [&_span]:!text-[12px]"
                          style={{ background: estilo.cor }}
                          aria-hidden="true"
                          dangerouslySetInnerHTML={{ __html: estilo.simbolo }}
                        />
                        {/* o ícone já diz o transporte: o nome da paragem fica com a largura toda e até duas linhas */}
                        <span className="min-w-0 line-clamp-2 break-words pt-[2px]"><span className="sr-only">{t(estilo.plural)}, </span>{formatTransitName(selectedStop.name)}</span>
                      </h2>
                    );
                  })()}
                  {selectedStop.direction && (
                    <div className="text-[13px] font-medium text-[var(--d6-ink-soft)] mt-0.5 truncate">
                      {textoSentido(selectedStop)}
                    </div>
                  )}
                  <div className="text-xs text-[var(--d6-ink-soft)] mt-0.5 flex items-center gap-1.5 min-w-0 flex-nowrap">
                    <span className="truncate">
                      {[
                        selectedStop.operatorName || normalizeTransportMode(selectedStop.transportMode),
                        distanciaViva(userCoords, selectedStop)?.texto ?? traduzirDistancia(selectedStop.formattedDistance),
                        (distanciaViva(userCoords, selectedStop)?.minutos ?? selectedStop.walkingMinutes)
                          ? t('{n} min a pé', { n: distanciaViva(userCoords, selectedStop)?.minutos ?? selectedStop.walkingMinutes })
                          : '',
                      ].filter(Boolean).join(' · ')}
                    </span>
                    <FrescuraDados compacto quando={lastStopFetchedAt || lastFetchedAt} aoAtualizar={() => setAtualizacaoParagem((n) => n + 1)} />
                  </div>
                </div>
                {botaoFavorito(selectedStop, '-mr-1')}
              </div>
            </div>
            {/* Percurso da linha escolhida (também desenhado no mapa) */}
            {linhaAberta && (
              <div className="flex-1 min-h-0 flex flex-col" data-teste="percurso-linha">
                <div className="shrink-0 px-4 py-2.5 flex items-center gap-2.5 border-b border-[#E6E6E3]">
                  <button
                    onClick={fecharLinha}
                    className="shrink-0 h-9 pl-2 pr-3 rounded-full bg-[#F4F4F2] active:bg-[#E6E6E3] text-[13px] font-semibold text-[#111111] flex items-center gap-1 cursor-pointer"
                    aria-label={t('Voltar às partidas da paragem')}
                  >
                    <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
                    {/* Em ecrãs estreitos fica só a seta (o espaço faz falta ao destino e à estrela) */}
                    <span className="max-[379px]:hidden">{t('Partidas')}</span>
                  </button>
                  <LineChip number={linhaAberta.linha || '—'} color={linhaAberta.cor} operatorName={linhaAberta.dados?.operatorName} operatorId={linhaAberta.dados?.operatorId} lineName={linhaAberta.dados?.name} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold text-[#111111] truncate">{linhaAberta.destino || 'Percurso'}</div>
                    {linhaAberta.estado === 'ok' && linhaAberta.percurso && (() => {
                      const { paragens, indice } = linhaAberta.percurso;
                      const faltam = indice >= 0 ? paragens.length - 1 - indice : paragens.length;
                      return (
                        <div className="text-xs text-[#5C5C5C]">
                          {faltam > 0 ? tn(faltam, '{n} paragem até ao fim', '{n} paragens até ao fim') : t('Fim de linha')}
                        </div>
                      );
                    })()}
                  </div>
                  {linhaAberta.id && estrelaFavorito(
                    favoriteLineIds.has(linhaAberta.id),
                    `${linhaAberta.linha || ''} ${linhaAberta.destino || ''}`.trim(),
                    () => alternarLinhaFavorita(linhaAberta.id!, linhaAberta.dados),
                    '-mx-1',
                    'favorito-linha',
                  )}
                </div>
                {/* Horário do dia nesta paragem: todas as partidas desta linha (e sentido) até à última, noutro dia também */}
                {linhaAberta.id && linhaAberta.paragemId && (
                  <div className="shrink-0 px-4 pt-2 pb-1">
                    <button
                      type="button"
                      onClick={() => setHorarioLinhaDia((v) => (v === null ? 0 : null))}
                      aria-expanded={horarioLinhaDia !== null}
                      data-teste="horario-linha-paragem"
                      className={`h-10 pl-3 pr-2.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                        horarioLinhaDia !== null ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F2] text-[#111111] active:bg-[#E6E6E3]'
                      }`}
                    >
                      <Clock className="w-4 h-4 stroke-[2.25] shrink-0" aria-hidden="true" />
                      {horarioLinhaDia !== null ? t('Ver o percurso') : t('Horário do dia nesta paragem')}
                    </button>
                  </div>
                )}
                {horarioLinhaDia !== null && linhaAberta.id && linhaAberta.paragemId ? (
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 pt-1 space-y-3" data-teste="horario-linha-dia">
                    <div className="[mask-image:linear-gradient(to_right,#000_85%,transparent)] lg:[mask-image:none] lg:[&>div]:flex-wrap">
                      <SeletorDias dias={proximosDias(7)} escolhido={horarioLinhaDia} onEscolher={setHorarioLinhaDia} />
                    </div>
                    <HorarioDoDiaPainel
                      lineId={linhaAberta.id}
                      stopId={linhaAberta.paragemId}
                      sentido={linhaAberta.sentido || 0}
                      viagem={linhaAberta.viagem}
                      data={proximosDias(7)[horarioLinhaDia]?.data || proximosDias(7)[0].data}
                      nomeLinha={linhaAberta.dados?.name || linhaAberta.linha}
                    />
                  </div>
                ) : (
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
                  {linhaAberta.estado === 'a-carregar' && (
                    <div className="py-4 text-sm text-[#5C5C5C]">{t('A carregar percurso…')}</div>
                  )}
                  {linhaAberta.estado === 'erro' && (
                    <div className="py-4 text-sm text-[#5C5C5C]">{t('Percurso indisponível para esta linha.')}</div>
                  )}
                  {linhaAberta.estado === 'ok' && linhaAberta.percurso && (
                    <ol className="py-2">
                      {linhaAberta.percurso.paragens.map((p, i, todas) => {
                        const indice = linhaAberta.percurso!.indice;
                        const aqui = i === indice;
                        const passou = indice >= 0 && i < indice;
                        const primeira = i === 0;
                        const ultima = i === todas.length - 1;
                        return (
                          <li key={`${p.id}-${i}`} ref={aqui ? paragemAquiRef : undefined}>
                            <button
                              onClick={() => safeFlyTo(mapRef.current, p.lat, p.lon, 16.5)}
                              className="w-full flex items-stretch gap-3 text-left cursor-pointer active:bg-[#F4F4F2] rounded-[8px]"
                            >
                              <span className="relative w-5 shrink-0 flex justify-center" aria-hidden="true">
                                <span
                                  className={`absolute left-1/2 -translate-x-1/2 w-[4px] ${primeira ? 'top-1/2' : 'top-0'} ${ultima ? 'bottom-1/2' : 'bottom-0'} ${passou ? 'bg-[#FF6B1A]/35' : 'bg-[#FF6B1A]'}`}
                                />
                                <span
                                  className={`relative self-center rounded-full border-2 ${
                                    aqui ? 'w-4 h-4 bg-[#FF6B1A] border-[#111111]'
                                    : ultima ? 'w-4 h-4 bg-[#111111] border-[#FF6B1A]'
                                    : `w-2.5 h-2.5 bg-[#FFFFFF] ${passou ? 'border-[#FF6B1A]/50' : 'border-[#FF6B1A]'}`
                                  }`}
                                />
                              </span>
                              <span className="min-w-0 flex-1 py-2.5 flex items-center justify-between gap-2">
                                <span className="min-w-0">
                                  <span className={`block truncate text-[14px] ${aqui ? 'font-bold text-[#111111]' : passou ? 'font-medium text-[#5C5C5C]' : 'font-medium text-[#111111]'}`}>
                                    {formatTransitName(p.nome)}
                                  </span>
                                  {aqui && <span className="block text-xs font-bold text-[#C2410C]">{t('Estás aqui')}</span>}
                                  {!aqui && ultima && <span className="block text-[12px] font-semibold text-[#5C5C5C]">{t('Fim de linha')}</span>}
                                </span>
                                {p.hora && (
                                  <span className={`shrink-0 font-condensada text-[15px] font-semibold tabular-nums ${passou ? 'text-[#5C5C5C]' : 'text-[#111111]'}`}>
                                    {p.hora}
                                  </span>
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {linhaAberta.estado === 'ok' && linhaAberta.percurso && !linhaAberta.percurso.paragens.some((p) => p.hora) && (
                    <p className="pb-2 text-[12px] text-[#5C5C5C]">{t('Mostra as paragens por ordem; as horas de passagem não estão disponíveis para esta linha.')}</p>
                  )}
                </div>
                )}
                {linhaAberta.paragemId && (
                  <div className="shrink-0 px-4 pb-[calc(12px+env(safe-area-inset-bottom))]" data-teste="rodape-linha">
                    {linhaAberta.id && temComprovativo(linhaAberta.id) && <ComprovativoAtraso lineId={linhaAberta.id} stopId={linhaAberta.paragemId} viagem={linhaAberta.viagem} />}
                    <AutocarroNaoPassou stopId={linhaAberta.paragemId} linha={linhaAberta.linha} rotulo={rotuloNaoPassou(linhaAberta.id, linhaAberta.linha)} />
                  </div>
                )}
              </div>
            )}

            {!linhaAberta && (
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-24" data-teste="folha-paragem-scroll">
              <div className="px-3 pt-1">
              {/* Outras paragens no mesmo sítio (ex.: STCP e UNIR no mesmo poste): trocar sem voltar à lista */}
              {(() => {
                const comExtra = [...filteredStops];
                [...grupoExtra, selectedStop].forEach((g) => { if (!comExtra.some((f) => f.id === g.id)) comExtra.push(g); });
                const grupo = comExtra
                  .filter((s) => s.id === selectedStop.id || metrosEntre(s, selectedStop) <= 30)
                  .sort((x, y) => String(x.operatorName || '').localeCompare(String(y.operatorName || '')) || String(x.id).localeCompare(String(y.id)));
                if (grupo.length < 2 || linhaAberta) return null;
                // Etiqueta de cada poste. Se dois ficam iguais (mesmo operador e sem sentido), distingue-os
                // pela distância e, em último caso, por um número, para nunca haver dois botões "STCP" iguais.
                const baseEtiqueta = (s: typeof grupo[number]) => {
                  const sentido = s.direction && !s.arrivalsOnly ? ` · ${formatTransitName(s.direction.split(' · ')[0])}` : '';
                  return `${s.operatorName || 'Paragem'}${sentido}`;
                };
                const contagem = new Map<string, number>();
                grupo.forEach((s) => contagem.set(baseEtiqueta(s), (contagem.get(baseEtiqueta(s)) || 0) + 1));
                const vistas = new Map<string, number>();
                const etiquetas = new Map<string, string>();
                grupo.forEach((s) => {
                  const b = baseEtiqueta(s);
                  if ((contagem.get(b) || 0) < 2) { etiquetas.set(s.id, b); return; }
                  const n = (vistas.get(b) || 0) + 1;
                  vistas.set(b, n);
                  etiquetas.set(s.id, `${b} · ${t('poste')} ${n}`);
                });
                return (
                  <div className="mt-1 -mx-3 px-3 flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-teste="paragens-mesmo-sitio">
                    {grupo.map((s) => {
                      const ativa = s.id === selectedStop.id;
                      return (
                        <button
                          key={s.id}
                          onClick={() => { if (!ativa) setSelectedStop(s); }}
                          aria-pressed={ativa}
                          className={`d6-pill shrink-0 max-w-[230px] h-8 px-3 text-[13px] font-semibold truncate cursor-pointer ${
                            ativa ? 'd6-pill-ativa' : ''
                          }`}
                        >
                          {etiquetas.get(s.id)}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
              </div>

            {/* Ver a outra hora: botão discreto no cabeçalho; ao tocar abre por baixo os dias e dois modos («A partir das» uma
                hora, ou a última de cada linha). Fecha sozinho depois de escolher. */}
            {!selectedStop.arrivalsOnly && (() => {
              const dias = proximosDias(7);
              const idxDia = horaVer ? Math.max(0, dias.findIndex((d) => d.data === horaVer.data)) : 0;
              const rotuloDia = dias[idxDia]?.rotulo || '';
              const rotulo = seletorHora ? t('Escolher dia e hora')
                : !horaVer ? t('Agora')
                : horaVer.modo === 'hora' ? `${rotuloDia}, ${horaVer.hora}`
                : `${t('Últimas')} · ${rotuloDia}`;
              const horaAgora = () => {
                const d = new Date(Date.now() + 5 * 60_000);
                const [h, m] = d.toLocaleTimeString('en-GB', { timeZone: zonaDoLugar(selectedStop.longitude), hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number);
                const arred = Math.floor(m / 5) * 5;
                return `${String(h).padStart(2, '0')}:${String(arred).padStart(2, '0')}`;
              };
              const horaAtual = horaVer?.modo === 'hora' ? horaVer.hora : horaAgora();
              const modoUltimas = horaVer?.modo === 'ultimas';
              const cheio = Boolean(horaVer) && !seletorHora;
              return (
                <div className="px-3 py-1" data-teste="escolher-hora">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSeletorHora((v) => !v)}
                      aria-expanded={seletorHora}
                      aria-label={horaVer && !seletorHora ? `${t('Escolher dia e hora')}: ${rotulo}` : t('Escolher dia e hora')}
                      data-teste="botao-hora"
                      className={`h-10 pl-3 pr-2.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer min-w-0 ${
                        cheio ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F2] text-[#111111] active:bg-[#E6E6E3]'
                      }`}
                    >
                      <Clock className="w-4 h-4 stroke-[2.25] shrink-0" aria-hidden="true" />
                      <span className="truncate">{rotulo}</span>
                      <ChevronDown className={`w-4 h-4 stroke-[2.25] shrink-0 transition-transform duration-200 motion-reduce:transition-none ${seletorHora ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {horaVer && (
                      <button
                        type="button"
                        onClick={() => { setHoraVer(null); setSeletorHora(false); }}
                        aria-label={t('Voltar a agora')}
                        data-teste="voltar-agora"
                        className="h-10 px-2.5 rounded-full text-[13px] font-semibold text-[#111111] flex items-center gap-1.5 cursor-pointer active:bg-[#F4F4F2] shrink-0 underline underline-offset-4 decoration-[#E6E6E3]"
                      >
                        <RotateCcw className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
                        {t('Agora')}
                      </button>
                    )}
                  </div>
                  {seletorHora && (
                    <div className="mt-2 space-y-2" data-teste="seletor-hora">
                      {/* dias: esbatido na ponta direita (há mais para o lado); no computador passam para a linha de baixo */}
                      <div className="[mask-image:linear-gradient(to_right,#000_85%,transparent)] lg:[mask-image:none] lg:[&>div]:flex-wrap">
                        <SeletorDias
                          dias={dias}
                          escolhido={idxDia}
                          onEscolher={(i) => setHoraVer((h) => (h?.modo === 'ultimas'
                            ? { modo: 'ultimas', data: dias[i].data }
                            : { modo: 'hora', data: dias[i].data, hora: h?.modo === 'hora' ? h.hora : horaAgora() }))}
                        />
                      </div>
                      {/* dois modos lado a lado: a partir de uma hora, ou a última de cada linha */}
                      <div role="group" aria-label={t('O que ver')} className="flex items-stretch gap-1.5">
                        {modoUltimas ? (
                          <button
                            type="button"
                            onClick={() => setHoraVer((h) => ({ modo: 'hora', data: h?.data || dias[0].data, hora: horaAgora() }))}
                            aria-pressed={false}
                            data-teste="modo-a-partir"
                            className="h-10 px-3 rounded-[10px] border border-[#E6E6E3] bg-[#FFFFFF] text-[13px] font-semibold text-[#111111] whitespace-nowrap cursor-pointer active:bg-[#F4F4F2]"
                          >
                            {t('A partir das')}…
                          </button>
                        ) : (
                          <label className="h-10 pl-3 pr-2 rounded-[10px] border border-[#E6E6E3] bg-[#FFFFFF] flex items-center gap-2 min-w-0 cursor-pointer">
                            {/* em ecrãs estreitos fica só a hora (o rótulo continua para o leitor de ecrã) */}
                            <span className="text-[13px] font-medium text-[#5C5C5C] whitespace-nowrap max-[359px]:sr-only">{t('A partir das')}</span>
                            <CampoHora
                              valor={horaAtual}
                              aoMudar={(v) => setHoraVer((h) => ({ modo: 'hora', data: h?.data || dias[0].data, hora: v }))}
                              aoConfirmar={() => setSeletorHora(false)}
                              rotulo={t('Hora')}
                              teste="hora-escolhida"
                            />
                          </label>
                        )}
                        <button
                          type="button"
                          onClick={() => { setHoraVer((h) => ({ modo: 'ultimas', data: h?.data || dias[0].data })); setSeletorHora(false); }}
                          aria-pressed={modoUltimas}
                          data-teste="ultima-partida"
                          className={`h-10 px-3 rounded-[10px] border text-[13px] font-semibold whitespace-nowrap cursor-pointer ${
                            modoUltimas ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E6E6E3] text-[#111111] active:bg-[#F4F4F2]'
                          }`}
                        >
                          {t('Última de cada linha')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
            {/* Partidas da paragem */}
            <div className="px-3 pb-3">
              {(() => {
                if (horaVer) {
                  const ex = partidasExtra?.id === selectedStop.id ? partidasExtra : null;
                  const falhou = ex?.modo === `erro|${chaveHoraVer}`;
                  const aCarregar = !falhou && (!ex || ex.modo !== chaveHoraVer || ex.aCarregar);
                  if (aCarregar) {
                    return (
                      <div role="status" aria-live="polite" className="divide-y divide-[#E6E6E3]" data-teste="partidas-a-carregar">
                        <span className="sr-only">{t('A carregar partidas…')}</span>
                        {[0, 1, 2, 3].map((i) => (
                          <div key={i} className="py-3 flex items-center justify-between gap-3" aria-hidden="true">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <span className="parou-esqueleto w-8 h-7 shrink-0" />
                              <span className="parou-esqueleto h-4 flex-1 max-w-[190px]" />
                            </div>
                            <span className="parou-esqueleto h-6 w-12 shrink-0" />
                          </div>
                        ))}
                      </div>
                    );
                  }
                  if (falhou) {
                    return (
                      <div className="py-4 text-sm text-[#5C5C5C]" data-teste="partidas-hora-erro">
                        <p>{t('Não foi possível obter as partidas.')}</p>
                        <button
                          type="button"
                          onClick={() => setTentativaHora((n) => n + 1)}
                          className="mt-2 h-10 px-3 rounded-full bg-[#F4F4F2] active:bg-[#E6E6E3] text-[13px] font-semibold text-[#111111] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
                          {t('Tentar outra vez')}
                        </button>
                      </div>
                    );
                  }
                  const lista = horaVer.modo === 'hora' ? escolherPartidas(ex!.deps) : ex!.deps;
                  if (lista.length === 0) {
                    return (
                      <div className="py-4 text-sm text-[#5C5C5C]" data-teste="partidas-hora-vazio">
                        {t(horaVer.modo === 'hora' ? 'Sem partidas a essa hora.' : 'Sem partidas nesse dia.')}
                      </div>
                    );
                  }
                  const diaEscolhido = horaVer.data;
                  const diaDe = (epoch: number) => new Date(epoch * 1000).toLocaleDateString('sv-SE', { timeZone: zonaDoLugar(selectedStop.longitude) });
                  return (
                    <>
                      <p className="pt-2.5 pb-1 text-xs text-[#5C5C5C]" data-teste="contexto-hora">
                        {horaVer.modo === 'ultimas'
                          ? t('Última partida de cada linha, pelo horário oficial.')
                          : t('Horário oficial · {dia}, a partir das {hora}', { dia: proximosDias(7).find((d) => d.data === horaVer.data)?.rotulo || horaVer.data, hora: horaVer.hora })}
                      </p>
                      <AvisosGreve greves={ex!.greves} className="pt-1 pb-2.5" />
                      {lista.map((dep: any, dIdx: number) => {
                        const destination = destinoLegivel(dep.destination, dep.lineName) || 'Destino';
                        const podeAbrir = podeAbrirLinha(dep);
                        const outroDia = diaDe(dep.epoch) !== diaEscolhido;
                        return (
                          <div
                            key={`${dep.tripId}-${dIdx}`}
                            role={podeAbrir ? 'button' : undefined}
                            tabIndex={podeAbrir ? 0 : undefined}
                            onClick={podeAbrir ? () => abrirLinha(dep) : undefined}
                            onKeyDown={podeAbrir ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirLinha(dep); } } : undefined}
                            aria-label={podeAbrir ? rotuloPercurso(dep.lineCode || '', destination) : undefined}
                            data-teste="partida-hora"
                            className={podeAbrir ? 'cursor-pointer' : ''}
                          >
                            <CartaoPartida
                              modo={selectedStop.transportMode}
                              color={dep.lineColor}
                              operatorId={dep.operatorId || selectedStop.operatorId}
                              operatorName={dep.operatorName || selectedStop.operatorName}
                              lineName={dep.lineName}
                              lineCode={dep.lineCode || '—'}
                              destination={destinoReal(dep, destination)}
                              subtitle={(
                                <>
                                  {dep.operatorName || ''}
                                  {etiquetaGreve(dep, destination)}
                                </>
                              )}
                              eta={dep.greveCada ? <HoraDeNEmN cada={dep.greveCada} /> : dep.scheduledTime}
                              etaClassName={dep.jaPassou || dep.greve === 'sem-servico' ? 'text-[var(--d6-muted)]' : ''}
                              meta={(outroDia || dep.jaPassou) ? (dep.jaPassou ? t('já passou') : t('dia seguinte')) : undefined}
                            />
                          </div>
                        );
                      })}
                      <FonteOperador ids={[selectedStop.operatorId, ...lista.map((d: any) => d.operatorId)]} className="pt-2.5" />
                    </>
                  );
                }
                const proprias = selectedStop.nextDepartures || [];
                const extra = partidasExtra?.id === selectedStop.id && !partidasExtra.modo ? partidasExtra : null;
                const unir = codigosUnir(selectedStop as any).length ? unirPorParagem[selectedStop.id] : undefined;
                const deps = juntarPartidasUnir((extra && extra.deps.length > 0) ? extra.deps : proprias, partidasUnirDe(selectedStop, true), extra?.jaPassaram || selectedStop.jaPassaram);
                const sorted = escolherPartidas(sortDepartures(deps));
                if (sorted.length === 0) {
                  const aCarregarUnir = Boolean(unir?.aCarregar) || (codigosUnir(selectedStop as any).length > 0 && !unir);
                  const aCarregarPartidas = !selectedStop.arrivalsOnly && Boolean(extra?.aCarregar || aCarregarUnir || (!extra && proprias.length === 0 && !unir));
                  if (aCarregarPartidas) {
                    // Esqueleto com a forma das partidas: a lista parece já a chegar, em vez de uma frase solta
                    return (
                      <div role="status" aria-live="polite" className="divide-y divide-[#E6E6E3]" data-teste="partidas-a-carregar">
                        <span className="sr-only">{t('A carregar partidas…')}</span>
                        {[0, 1, 2, 3].map((i) => (
                          <div key={i} className="py-3 flex items-center justify-between gap-3" aria-hidden="true">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <span className="parou-esqueleto w-8 h-7 shrink-0" />
                              <span className="parou-esqueleto h-4 flex-1 max-w-[190px]" />
                            </div>
                            <span className="parou-esqueleto h-6 w-12 shrink-0" />
                          </div>
                        ))}
                      </div>
                    );
                  }
                  return (
                    <div className="py-4 text-sm text-[#5C5C5C]">
                      {!selectedStop.arrivalsOnly && <AnotarSemPartidas key={selectedStop.id} nome={selectedStop.name} rede={unir && !unir.ok ? 'UNIR sem resposta da AMP' : selectedStop.id.split(':')[0].replace(/_/g, ' ')} />}
                      {selectedStop.arrivalsOnly
                        ? t('Fim de linha: daqui não parte nenhum autocarro. Para apanhar, usa a outra paragem com o mesmo nome.')
                        : unir && !unir.ok ? t('Não foi possível obter agora os horários da UNIR (vêm da AMP). Tenta outra vez daqui a pouco.')
                        : t('Sem partidas nas próximas horas.')}
                    </div>
                  );
                }
                const outdatedDeps = sorted.filter((d: any) => parseDepartureTime(d).isOutdated);
                const outdatedOps = Array.from(new Set(
                  outdatedDeps.map((d: any) => d.agency_name || d.operator || d.operatorName || '').filter(Boolean)
                ));
                const outdatedNotice = outdatedOps.length > 0
                  ? outdatedOps.join(' e ')
                  : (outdatedDeps.length > 0 ? (selectedStop.operatorName || 'STCP') : null);

                return (
                  <>
                    <AvisosGreve greves={extra?.greves} className="pt-3 pb-2.5" />
                    {(extra?.tempoRealIndisponivel || (selectedStop as any).tempo_real_indisponivel) && (
                      <div role="status" data-teste="tempo-real-indisponivel" className="py-1.5 px-2 mt-2 mb-1 bg-[#FFF6E5] rounded-[8px] text-[13px] text-[#111111] flex items-start gap-1.5">
                        <AlertTriangle className="w-4 h-4 mt-0.5 text-[#8A4B00] stroke-[2] shrink-0" aria-hidden="true" />
                        <span>{t('Tempo real indisponível. A mostrar o horário oficial.')}</span>
                      </div>
                    )}
                    {outdatedNotice && (
                      <div className="py-1 px-1 mt-2 bg-[#F4F4F2] rounded-[6px] text-[12px] text-[#5C5C5C] flex items-center gap-1.5">
                        <AlertTriangle className="w-3 h-3 text-[#5C5C5C] stroke-[2] shrink-0" />
                        <span>Horários {outdatedNotice} podem estar desatualizados</span>
                      </div>
                    )}
                    {sorted.map((dep: any, dIdx: number) => {
                      const parsed = parseDepartureTime(dep);
                      const destination = destinoLegivel(dep.destination || dep.headsign, dep.lineName || dep.route_long_name) || 'Destino';
                      const podeAbrir = podeAbrirLinha(dep);
                      return (
                        <div
                          key={dIdx}
                          role={podeAbrir ? 'button' : undefined}
                          tabIndex={podeAbrir ? 0 : undefined}
                          onClick={podeAbrir ? () => abrirLinha(dep) : undefined}
                          onKeyDown={podeAbrir ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirLinha(dep); } } : undefined}
                          aria-label={podeAbrir ? rotuloPercurso(dep.lineCode || '', destination) : undefined}
                          className={podeAbrir ? 'cursor-pointer' : ''}
                        >
                          <CartaoPartida
                            modo={selectedStop.transportMode}
                            color={dep.lineColor}
                            operatorId={dep.operatorId || selectedStop.operatorId}
                            operatorName={dep.operatorName || selectedStop.operatorName}
                            lineName={dep.lineName}
                            lineCode={dep.lineCode || dep.route_short_name || '—'}
                            destination={destinoReal(dep, destination)}
                            subtitle={(
                              <>
                                <PodeNaoPassar semSinal={!dep.greve && Boolean(dep.semSinal)} />
                                {parsed.delayMinutes != null && <EtiquetaAtraso discreto minutos={parsed.delayMinutes} horario={dep.scheduledTime} aindaNaOrigem={Boolean(dep.aindaNaOrigem || dep.ainda_na_origem)} />}
                                {parsed.delayMinutes != null && dep.operatorName ? ' · ' : ''}
                                {dep.operatorName || ''}
                                {etiquetaGreve(dep, destination)}
                                {!dep.greve && <AvisoMesmaHora linha={dep.mesmaHoraQue} />}
                              </>
                            )}
                            eta={dep.greveCada ? <HoraDeNEmN cada={dep.greveCada} /> : parsed.bigText}
                            etaClassName={dep.greve === 'sem-servico' ? 'text-[var(--d6-muted)] line-through decoration-2' : ''}
                            meta={!dep.greveCada && parsed.subText ? parsed.subText : undefined}
                            estado={!dep.greveCada ? <EstadoPartida isRealtime={parsed.isRealtime} greve={dep.greve} semSinal={Boolean(dep.semSinal)} /> : undefined}
                            trailing={pushSuportado() && dep.greve !== 'sem-servico' && (minutosAtePartida(dep) ?? parsed.minutesDiff) > 5 ? (
                              <AvisoPartidaParagem
                                stopId={selectedStop.id}
                                stopName={selectedStop.name}
                                lineCode={dep.lineCode || dep.route_short_name || ''}
                                destination={destination}
                                departureTimeHHMM={String(dep.scheduledTime || parsed.exactTime || '').slice(0, 5)}
                                tripId={dep.tripId}
                              />
                            ) : undefined}
                          />
                        </div>
                      );
                    })}
                    <FonteOperador ids={[selectedStop.operatorId, ...sorted.map((d: any) => d.operatorId)]} className="pt-2.5" />
                  </>
                );
              })()}
            </div>
            <div className="px-4 pb-3"><AutocarroNaoPassou stopId={selectedStop.id} /></div>
            </div>
            )}
          </div>
        )}
        {/* A bordo: ocupa o painel enquanto vais num autocarro */}
        <PainelABordo controlo={aBordo} aoVerNoMapa={(lat, lon) => safeFlyTo(mapRef.current, lat, lon, 16.5)} />
      </aside>

      {/* Autocarros em direto e percurso do autocarro em que vais (desenham-se no mapa) */}
      {!emRota && (
        <VeiculosNoMapa
          mapa={mapaLeaflet}
          linhas={linhasVeiculos}
          caixa={caixaVeiculos}
          todos={todosVeiculos}
          meu={aBordo.alvo?.id ?? null}
          aoTocar={(v, agora) => { setMetroTocado(null); setBusTocado({ v, agora }); }}
          aoReceber={(n) => setVeiculosDaLinha(n)}
        />
      )}
      {!emRota && (
        <MetroNoMapa
          mapa={mapaLeaflet}
          linha={todosVeiculos ? null : linhaAberta?.id?.startsWith('metro_porto:') ? String(linhaAberta.linha || '') : ''}
          aoTocar={(m) => { if (m) setBusTocado(null); setMetroTocado(m); }}
        />
      )}
      <ABordoNoMapa mapa={mapaLeaflet} controlo={aBordo} />

      {/* Mapa */}
      <section
        aria-label={t('Mapa')}
        ref={mapaElRef}
        style={mapaMaior ? { height: ALTURA_MAPA_MAIOR, minHeight: 0, maxHeight: 'none' } : undefined}
        className={`perto-mapa relative order-first lg:order-none w-full shrink-0 lg:shrink lg:flex-1 lg:h-full lg:max-h-none bg-[var(--d6-page)] overflow-hidden select-none transition-[height] duration-300 [@media(max-height:480px)_and_(min-width:560px)]:max-lg:!w-[46%] [@media(max-height:480px)_and_(min-width:560px)]:max-lg:!h-full [@media(max-height:480px)_and_(min-width:560px)]:max-lg:!min-h-0 [@media(max-height:480px)_and_(min-width:560px)]:max-lg:!max-h-none ${
          selectedStop || emRota
            ? 'h-[24dvh] min-h-[132px] max-h-[28dvh] [@media(max-height:700px)]:max-lg:h-[15dvh] [@media(max-height:700px)]:max-lg:min-h-[96px] [@media(max-height:700px)]:max-lg:max-h-[17dvh]'
            // Convite grande da localização aberto por cima do mapa: precisa de espaço
            : !localizacaoPronta && ajudaLocalizacao
            ? 'h-[84%]'
            : !localizacaoPronta && (conviteCompleto || pesquisarLocal)
            ? 'h-[62%] min-h-[340px]'
            : !localizacaoPronta && aPedirLocalizacao && !localizacaoJaDada
            ? 'h-[52%] min-h-[320px] max-h-[460px]'
            // O mesmo tamanho com e sem localização: o que se vem ver são as partidas (22/12/2026: sem localização o mapa ocupava
            // mais de metade do ecrã e só cabia uma)
            : 'h-[33%] min-h-[200px] max-h-[320px] sm:max-h-[420px] [@media(max-height:780px)]:max-lg:h-[27%] [@media(max-height:780px)]:max-lg:min-h-[160px]'
        }`}
      >
        {/* Linha aberta sem nenhum autocarro a enviar a posição (por cima do mapa: não empurra nada) */}
        {semPosicaoDaLinha && (
          <div role="status" data-teste="linha-sem-posicao" className="absolute bottom-7 left-3 right-3 z-[650] mx-auto max-w-[360px] rounded-[12px] bg-[#FFFFFF] border border-[#E6E6E3] shadow-[0_4px_14px_rgba(17,17,17,0.12)] px-3 py-2 text-[13px] leading-snug text-[#111111] flex items-start gap-2">
            <Radio className="w-4 h-4 mt-0.5 shrink-0 text-[#5C5C5C]" aria-hidden="true" />
            <span>{t('Nenhum autocarro desta linha está a enviar a posição agora. Os horários previstos continuam a valer.')}</span>
          </div>
        )}
        {/* Sem localização: a pesquisa continua à vista (o percurso parte da última posição conhecida ou do local que escolheres) */}
        {!localizacaoPronta && !conviteCompleto && !pesquisarLocal && !aPedirLocalizacao && !emViagem && (
          <div className="lg:hidden absolute top-3 left-3 right-3 z-[26]" data-teste="pesquisa-sem-localizacao">
            <div className="d6-mapa-pill relative flex items-center">
              <Search className="absolute left-3 w-4 h-4 text-[#5C5C5C] stroke-[2] pointer-events-none" />
              <InputPesquisa
                valor={destinationQuery}
                onTexto={(v) => { pesquisaDestinoSemLocRef.current = true; setDestinationQuery(v); }}
                onLimpar={() => { setDestinationQuery(''); setSuggestions([]); }}
                onFocus={() => { pesquisaDestinoSemLocRef.current = true; abrirPesquisa(); }}
                placeholder={t('Para onde vais?')}
                className="w-full pl-9 pr-8 bg-transparent text-[14px] text-[#111111] placeholder-[#5C5C5C] focus:outline-none h-11"
                classeLimpar="absolute right-2 text-[#5C5C5C] hover:text-[#111111] p-1.5 cursor-pointer"
                rotuloLimpar={t('Limpar pesquisa')}
              />
            </div>
          </div>
        )}
        {/* Pesquisa por cima do mapa (telemóvel), com o "+" para juntar paragens à rota */}
        {localizacaoPronta && !emViagem && (
          <div className="lg:hidden absolute top-3 left-3 right-3 z-20">
            <div className="flex items-center gap-2">
              <div className="d6-mapa-pill relative flex-1 min-w-0 flex items-center">
                <Search className="absolute left-3 w-4 h-4 text-[#5C5C5C] stroke-[2] pointer-events-none" />
                <InputPesquisa
                  valor={destinationQuery}
                  onTexto={setDestinationQuery}
                  onLimpar={handleClearDestination}
                  onFocus={abrirPesquisa}
                  placeholder={t('Para onde vais?')}
                  className="w-full pl-9 pr-8 bg-transparent text-[14px] text-[#111111] placeholder-[#5C5C5C] focus:outline-none h-11"
                  classeLimpar="absolute right-2 text-[#5C5C5C] hover:text-[#111111] p-1.5 cursor-pointer"
                  rotuloLimpar={t('Limpar pesquisa')}
                />
              </div>
              {/* Com a viagem aberta, o «+» está no cabeçalho «Como chegar» (eram dois iguais no mesmo ecrã) */}
              {!emRota && <button
                type="button"
                onClick={abrirEditor}
                data-teste="juntar-paragem"
                className="d6-mapa-pill shrink-0 w-11 h-11 rounded-full text-[var(--d6-ink)] flex items-center justify-center cursor-pointer active:scale-95 transition-transform duration-150"
                aria-label={t('Adicionar paragens à rota')}
                title={t('Adicionar paragens à rota')}
              >
                <Plus className="w-5 h-5 stroke-[2.5]" />
              </button>}
              <button
                type="button"
                onClick={handleRecenterClick}
                data-teste="gps-pilula"
                className="d6-mapa-pill shrink-0 h-11 px-3 max-[349px]:w-11 max-[349px]:px-0 inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[var(--d6-ink)] cursor-pointer active:scale-95 transition-transform duration-150"
                title={t('Centrar na minha posição')}
                aria-label={t('Centrar na minha posição')}
              >
                <span className={`w-2 h-2 rounded-full max-[349px]:hidden ${gpsStatus === 'active' ? 'bg-[#2563EB]' : 'bg-[#94A3B8]'}`} aria-hidden="true" />
                <LocateFixed className="w-4 h-4 stroke-[2.2] min-[350px]:hidden" aria-hidden="true" />
                <span className="max-[349px]:hidden">{t(gpsStatus === 'active' ? (userCoords?.isManual ? 'Local' : 'GPS') : gpsStatus === 'requesting' ? 'A localizar…' : 'GPS')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Mapa Leaflet, nítido e para mexer também sem localização. Fica num invólucro: a className do
            contentor do Leaflet não pode mudar depois de criado (o React apagaria as classes "leaflet-*"). */}
        <div data-teste="mapa-involucro" className="absolute inset-0 z-0">
          <div 
            ref={mapContainerRef} 
            className="absolute inset-0 w-full h-full"
          />
        </div>

        {podeMapaMaior && (
          <button
            type="button"
            data-teste="mapa-maior"
            onClick={() => setMapaMaiorPedido((v) => !v)}
            aria-pressed={mapaMaior}
            aria-label={mapaMaior ? t('Mapa mais pequeno') : t('Mapa maior')}
            className="lg:hidden [@media(max-height:480px)_and_(min-width:560px)]:hidden d6-mapa-pill absolute left-3 bottom-[26px] z-20 w-10 h-10 rounded-full flex items-center justify-center text-[var(--d6-ink)] cursor-pointer active:scale-95 transition-transform duration-150"
          >
            {mapaMaior ? <Minimize2 className="w-[17px] h-[17px] stroke-[2.25]" /> : <Maximize2 className="w-[17px] h-[17px] stroke-[2.25]" />}
          </button>
        )}

        {/* Controlos do mapa (sem localização: só o zoom, por baixo do aviso) */}
        {(localizacaoPronta || (!conviteCompleto && !pesquisarLocal && !aPedirLocalizacao)) && (
          <div className={`absolute right-3 z-20 flex flex-col gap-2 ${localizacaoPronta ? 'top-[68px] lg:top-3' : 'top-[116px] lg:top-[68px]'}`}>
            {localizacaoPronta && (
            <button
              onClick={handleRecenterClick}
              className={`hidden lg:flex d6-mapa-pill w-11 h-11 rounded-full items-center justify-center cursor-pointer transition-transform duration-150 active:scale-95 ${
                followMode ? 'bg-[#FF6B1A] text-[#111111]' : 'text-[var(--d6-ink)]'
              }`}
              title={t('Centrar na minha posição')}
              aria-label={t('Centrar na minha posição')}
            >
              <LocateFixed className="w-[18px] h-[18px] stroke-[2.25]" />
            </button>
            )}
            <div className="hidden sm:flex [@media(max-height:480px)_and_(min-width:560px)]:hidden flex-col bg-[#FFFFFF] rounded-[12px] shadow-[0_4px_14px_rgba(17,17,17,0.12)] overflow-hidden">
              <button
                onClick={() => mapRef.current?.zoomIn()}
                className="w-11 h-11 hover:bg-[#F4F4F2] text-[#111111] flex items-center justify-center cursor-pointer border-b border-[#E6E6E3]"
                title={t('Aproximar mapa')}
                aria-label={t('Aproximar mapa')}
              >
                <ZoomIn className="w-4 h-4 stroke-[2]" />
              </button>
              <button
                onClick={() => mapRef.current?.zoomOut()}
                className="w-11 h-11 hover:bg-[#F4F4F2] text-[#111111] flex items-center justify-center cursor-pointer"
                title={t('Afastar mapa')}
                aria-label={t('Afastar mapa')}
              >
                <ZoomOut className="w-4 h-4 stroke-[2]" />
              </button>
            </div>
          </div>
        )}

        {/* «Estás no autocarro 801?» */}
        <PerguntaABordo controlo={aBordo} />

        {/* Tocaste num autocarro no mapa: «Estou a bordo» */}
        {busTocado && aBordo.fase === 'livre' && (
          <CartaoAutocarro
            veiculo={busTocado.v}
            agoraS={busTocado.agora}
            aoConfirmar={() => { aBordo.confirmar(busTocado.v, 'manual'); setBusTocado(null); }}
            aoFechar={() => setBusTocado(null)}
          />
        )}

        {metroTocado && aBordo.fase === 'livre' && <CartaoMetro metro={metroTocado} aoFechar={() => setMetroTocado(null)} />}

        {/* Aviso de precisão da posição (só quando está fraca ou sem sinal) */}
        {localizacaoPronta && !userCoords?.isManual && (
          <AvisoPrecisaoMapa mapaBaixo={Boolean(selectedStop || emRota)} nivel={qualidadeGps.nivel} precisao={qualidadeGps.precisao} aTentar={aAfinarGps} onTentar={tentarOutraVezGps} />
        )}

        {/* Sem localização: só um aviso pequeno; o mapa continua nítido e para explorar, e a lista tem as favoritas */}
        {!localizacaoPronta && !conviteCompleto && !pesquisarLocal && !aPedirLocalizacao && (
          <div data-teste="convite-localizacao-pequeno" className={`absolute top-[64px] lg:top-3 left-3 right-3 z-[25] flex justify-center pointer-events-none ${searchFocused && suggestions.length > 0 ? 'hidden lg:flex' : ''}`}>
            {/* O aviso inteiro é o botão: muita gente tocava no texto e nada acontecia */}
            <button
              type="button"
              data-teste="ativar-localizacao-pequeno"
              onClick={() => { activateLocation(true); setConviteCompleto(true); }}
              className="pointer-events-auto max-w-full flex items-center gap-2 rounded-full bg-[#FFFFFF] border border-[#E6E6E3] shadow-[0_6px_20px_rgba(17,17,17,0.14)] pl-3 pr-1 py-1 cursor-pointer active:scale-[0.98] transition-transform"
            >
              <MapPinOff className="w-4 h-4 shrink-0 text-[#5C5C5C] stroke-[2.25]" aria-hidden="true" />
              <span className="text-[13px] text-[#111111] truncate">{estadoCurto}</span>
              <span className="h-9 px-3 rounded-full bg-[#111111] text-[#FFFFFF] text-[13px] font-semibold shrink-0 inline-flex items-center">
                {t('Ativar')}
              </span>
            </button>
          </div>
        )}

        {/* Convite completo para ativar a localização: depois de tocar em «Ativar», a pedir, ou a procurar um local */}
        {(!localizacaoPronta || (pesquisarLocal && userCoords?.isManual)) && (conviteCompleto || pesquisarLocal || aPedirLocalizacao) && (
          <div className="absolute inset-0 z-[25] bg-[#FFFFFF]/35 flex flex-col items-center px-4 pb-8 pt-3 overflow-y-auto overscroll-contain">
            {/* my-auto: ao centro quando cabe; se não couber (passos de ajuda), desliza */}
            <div className="my-auto w-full flex flex-col items-center">
              {conviteLocalizacao()}
              {conviteCompleto && !pesquisarLocal && !aPedirLocalizacao && (
                <button
                  type="button"
                  data-teste="voltar-favoritas"
                  onClick={() => setConviteCompleto(false)}
                  className="mt-2 h-10 px-4 rounded-full bg-[#FFFFFF] border border-[#E6E6E3] text-[13px] font-semibold text-[#111111] cursor-pointer"
                >
                  {favoritasSemLoc.length > 0 ? t('Ver as minhas paragens') : t('Voltar ao mapa')}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Telemóvel: a pesquisa de locais em ecrã inteiro (por cima do mapa a lista ficava espremida e cortada) */}
      {!ecraLargo && !editor && (() => {
        const escolherPartida = pesquisarLocal && (!localizacaoPronta || Boolean(userCoords?.isManual));
        if (escolherPartida) {
          const pendente = destinoPendenteRef.current;
          return (
            <PesquisaEcraInteiro
              valor={destinationQuery}
              onTexto={setDestinationQuery}
              onLimpar={() => { setDestinationQuery(''); setSuggestions([]); }}
              onFechar={() => { destinoPendenteRef.current = null; setPesquisarLocal(false); setDestinationQuery(''); }}
              onEscolher={handleSelectDestination}
              onTentarOutraVez={() => setPesquisaNonce((n) => n + 1)}
              sugestoes={suggestions}
              estado={estadoPesquisa}
              placeholder={t('Rua, localidade ou paragem')}
              titulo={pendente ? t('De onde partes?') : t('Procurar um local')}
              subtitulo={pendente ? t('Para {d}', { d: pendente.title }) : undefined}
              extra={pendente && suggestions.length === 0 && destinationQuery.trim().length < 2 ? botaoUltimaPosicao : undefined}
              aqui={coordsPesquisaRef.current}
              fora={pendente}
            />
          );
        }
        if (!searchFocused || emViagem || pesquisarLocal) return null;
        return (
          <PesquisaEcraInteiro
            valor={destinationQuery}
            onTexto={(v) => { if (!localizacaoPronta) pesquisaDestinoSemLocRef.current = true; setDestinationQuery(v); }}
            onLimpar={() => { setDestinationQuery(''); setSuggestions([]); }}
            onFechar={() => setSearchFocused(false)}
            onEscolher={handleSelectDestination}
            onTentarOutraVez={() => setPesquisaNonce((n) => n + 1)}
            sugestoes={suggestions}
            estado={estadoPesquisa}
            placeholder={t('Para onde vais?')}
            aqui={coordsPesquisaRef.current}
          />
        );
      })()}

      {editor && (
        <React.Suspense fallback={null}><EditorParagens
          origem={{ lat: userCoords?.latitude ?? 38.7253, lon: userCoords?.longitude ?? -9.1500 }}
          origemNome={userCoords?.isManual ? userCoords.locationLabel : undefined}
          linhas={editor.linhas}
          ativaInicial={editor.ativa}
          onFechar={() => setEditor(null)}
          onConfirmar={aplicarEditor}
        /></React.Suspense>
      )}

      <FolhaLocalizacao
        aberta={dialogoLocalizacao}
        onFechar={() => setDialogoLocalizacao(false)}
        ativa={gpsStatus === 'active' && Boolean(userCoords) && !userCoords?.isManual}
        onDesligar={() => { stopLocation(); setSelectedStop(null); }}
        onPrivacidade={onAbrirPrivacidade}
      />

      <Folha
        aberta={Boolean(escolhaNoMapa && escolhaNoMapa.length)}
        titulo={t('Qual paragem?')}
        onFechar={() => setEscolhaNoMapa(null)}
      >
        <p className="px-1 pb-2 text-[13px] text-[#5C5C5C]">{t('Várias paragens neste sítio')}</p>
        <div className="d6-card overflow-hidden divide-y divide-[var(--d6-hairline)]">
          {(escolhaNoMapa || []).map((st) => {
            const eta = st.nextDepartures?.[0];
            const ops = (st.operators && st.operators.length ? st.operators : [st.operatorName]).filter(Boolean);
            return (
              <button
                key={st.id}
                type="button"
                data-teste="escolher-paragem-mapa"
                onClick={() => {
                  // A folha, ao fechar, recua no histórico; esse "voltar" não pode fechar a paragem acabada de escolher
                  ignorarVoltarRef.current = true;
                  window.setTimeout(() => { ignorarVoltarRef.current = false; }, 900);
                  setEscolhaNoMapa(null);
                  setSelectedStop(st);
                  setFollowMode(false);
                  safeFlyTo(mapRef.current, Number(st.latitude), Number(st.longitude), 16.5);
                }}
                className="w-full min-h-[44px] px-3 py-2.5 text-left bg-[#FFFFFF] active:bg-[#F4F4F2] cursor-pointer"
              >
                <span className="block text-[15px] font-bold text-[#111111]">{formatTransitName(st.name)}</span>
                <span className="mt-0.5 block text-[12px] text-[#5C5C5C]">
                  {[st.direction, ops.join(' · '), eta ? (eta.departureTime || `${eta.etaMinutes} min`) : '']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            );
          })}
        </div>
      </Folha>
    </div>
  );
};

/** Madeira e Açores sem paragens por perto: explica porquê, em vez de parecer avaria */
const SemHorariosNaZona: React.FC<{ zona: 'madeira' | 'acores' }> = ({ zona }) => (
  <div className="px-6 py-8 text-center space-y-2.5">
    <p className="text-[15px] font-semibold text-[#111111]">
      {t('Sem paragens com horários perto daqui')}
    </p>
    <p className="text-[13px] leading-relaxed text-[#5C5C5C] max-w-sm mx-auto">
      {zona === 'madeira'
        ? t('Na Madeira, a PAROU tem os autocarros dos Horários do Funchal, da SIGA Rodoeste e da CAM. Perto deste sítio não há paragens com horários.')
        : t('Nos Açores, a PAROU tem os autocarros de São Miguel, Terceira, Faial, Pico, São Jorge, Santa Maria e Flores. A Graciosa ainda não publica os horários e no Corvo não há autocarros regulares.')}
    </p>
    {zona === 'madeira' && (
      <a
        href={HORARIOS_SIGA}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center justify-center h-10 px-4 rounded-[12px] bg-[#111111] text-[#FFFFFF] text-[14px] font-semibold"
      >
        {t('Ver os horários oficiais da SIGA')}
      </a>
    )}
  </div>
);
