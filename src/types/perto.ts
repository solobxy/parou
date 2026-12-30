import { TransportMode } from './index';
import { CentralAlert } from './alerts';

export interface NextDeparture {
  lineCode: string;
  lineName: string;
  lineColor: string;
  destination: string;
  operatorName: string;
  operatorId: string;
  /** Viagem, linha e paragem da partida (para abrir o percurso da linha) */
  tripId?: string;
  routeId?: string;
  stopId?: string;
  transportMode: TransportMode;
  departureTime: string; // e.g. "14:32" or "Em 4 min"
  etaMinutes: number;
  isRealtime: boolean; // true = Realtime feed; false = Programado
  statusDescription: string; // "Em circulação ao vivo", "No horário programado", "+4 min de atraso"
  vehicleId?: string;
  aviso_horario?: string;
  /** No horário oficial tem a mesma hora que esta linha, no mesmo sentido (só passa um metro): ver marcarMesmaHora */
  mesmaHoraQue?: string;
  dep_epoch_secs?: number;
  realtime_epoch_secs?: number;
  aindaNaOrigem?: boolean;
  /** Devia vir a caminho e o operador não o tem em direto: pode não passar */
  semSinal?: boolean;
}

export interface NearbyStopItem {
  id: string;
  name: string;
  operatorId: string;
  operatorName: string;
  /** Operadores distintos neste poste (STCP + UNIR, etc.) */
  operators?: string[];
  /** Rumo de viagem (0–360°), quando o servidor o conhece */
  bearingDeg?: number;
  transportMode: 'Metro' | 'Comboio' | 'Autocarro' | 'Barco' | 'Elétrico';
  latitude: number;
  longitude: number;
  locality: string;
  district: string;
  distanceMeters: number;
  formattedDistance: string; // "120 m" or "1.4 km"
  walkingMinutes: number;
  lines: Array<{
    code: string;
    name: string;
    color: string;
    destination: string;
    frequencyMinutes?: number;
  }>;
  nextDepartures: NextDeparture[];
  activeAlerts: CentralAlert[];
  /** Sentido (destinos) quando há várias paragens com o mesmo nome */
  direction?: string;
  /** Fim de linha: só chegam veículos, nada parte daqui */
  arrivalsOnly?: boolean;
  isFavorite?: boolean;
  wheelchairAccessible?: boolean;
  /** Códigos UNIR da AMP (ex. "vng:255"): as partidas são pedidas à AMP pelo telemóvel */
  unirIds?: string[];
  status_notice?: string;
  has_realtime?: boolean;
  tempo_real_indisponivel?: boolean;
  /** Autocarros que já passaram antes da hora («linha|HH:MM|paragem») */
  jaPassaram?: string[];
}

export interface NearbyVehicleItem {
  id: string;
  vehicleId: string;
  agencyId: string;
  agencyName: string;
  lineCode: string;
  lineName?: string;
  lineColor?: string;
  destination?: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  formattedDistance: string;
  bearing?: number;
  speed?: number; // km/h
  currentStatus: string;
  statusLabel: string;
  stopName?: string;
  etaDescription: string; // "Chegada em 3 min" or "ETA indisponível"
  hasLiveEta: boolean;
  lastUpdated: string;
  isRealtime: true;
}

export interface RouteLeg {
  mode: 'WALK' | 'TRANSIT';
  instruction: string;
  transportMode?: 'Metro' | 'Comboio' | 'Autocarro' | 'Barco' | 'Elétrico';
  lineCode?: string;
  /** Nome inteiro da linha, só quando o do quadradinho foi encurtado («Verde» → «Rápida Verde») */
  lineCodeFull?: string;
  lineName?: string;
  /** Id da linha, para abrir o horário completo */
  lineId?: string;
  lineColor?: string;
  operatorName?: string;
  fromStopName?: string;
  toStopName?: string;
  stopsCount?: number;
  durationMinutes: number;
  distanceMeters?: number;
  isRealtime?: boolean;
  /** Só com tempo real: minutos de atraso (negativo = adiantado) da viagem à partida, segundo o operador */
  atrasoMinutos?: number;
  /** Já devia vir a caminho e o operador não o vê: pode não passar */
  semSinal?: boolean;
  departureTime?: string;
  arrivalTime?: string;
  /** Para desenhar no mapa: paragens do percurso (embarque → desembarque) ou os dois extremos do troço a pé */
  pontos?: PontoRota[];
  /** Troço de transporte: o desenho da estrada (ou do carril) entre o embarque e o desembarque, em polilinha codificada; sem ele a app une as paragens em linha reta */
  caminho?: string;
  /** O autocarro passou na hora há 1–2 min e não há previsão em direto: pode ainda não ter passado */
  talvezJaPassou?: boolean;
  /** Greve confirmada pelo operador (aviso oficial) no dia e hora deste troço */
  greve?: GreveTroco;
  /** Viagem e paragem de entrada (ids da base), para o aviso de saída acompanhar o transporte em direto */
  tripId?: string;
  fromStopId?: string;
  /** Medido pela PAROU nas últimas 4 semanas, nesta linha e a esta hora: % com mais de 5 min de atraso e o atraso que 1 em cada 10 ultrapassa */
  fiabilidade?: { atrasado: number; adiantado: number; p90: number; n: number };
  /** Minutos de folga do transbordo antes deste troço, quando o atraso habitual do anterior não cabe neles */
  folgaCurta?: number;
}

/** Greve oficial que afeta um troço */
export interface GreveTroco {
  /** Título do aviso oficial */
  titulo: string;
  /** Página do aviso oficial */
  url: string;
  operador: string;
  /** Não é dia de greve, mas o operador avisa que ainda há perturbações nesse dia */
  previsto?: boolean;
  /** A greve vem de uma notícia (comunicado do operador publicado pela imprensa), não de um aviso no site do operador */
  noticia?: boolean;
  /** O troço está na parte que continua a funcionar durante a greve, com serviço reduzido */
  reduzido?: boolean;
  /** Frequência anunciada para o serviço reduzido ("15 min (7h–20h)") */
  frequencia?: string;
  /** O operador disse o que funciona e isto fica de fora (ou fora das horas, ou depois do fim do serviço na véspera) */
  semServico?: boolean;
  /** Aviso do operador para esta linha a esta hora: supressão/interrupção (pode não se realizar) ou desvio (percurso alterado) */
  aviso?: 'suprimido' | 'desvio';
  /** Plenário de trabalhadores (não é greve), à hora desta viagem */
  plenario?: boolean;
  /** Este comboio está nos serviços mínimos da greve (a CP garante que se realiza) */
  garantido?: boolean;
  /** Durante a greve a viagem só vai até esta estação (o resto do percurso fica fora do que funciona) */
  ate?: string;
  /** Greve total a esta hora: sem comboios, salvo serviços mínimos conhecidos */
  total?: boolean;
}

export interface PontoRota { lat: number; lon: number; nome?: string }

export interface TransitRouteOption {
  id: string;
  type: 'fastest' | 'fewest_transfers' | 'least_walking';
  title: string;
  badgeLabel: string;
  /** Etiqueta do cartão: 'melhor' = a que se recomenda (tempo e esforço), 'mais_rapido' = a que chega primeiro */
  highlight?: 'melhor' | 'mais_rapido' | 'sem_greve';
  totalDurationMinutes: number;
  departureTime: string;
  arrivalTime: string;
  walkingDistanceMeters: number;
  walkingMinutes: number;
  transfersCount: number;
  legs: RouteLeg[];
  realtimeStatus: 'TEMPO_REAL' | 'PROGRAMADO';
  realtimeLabel: string;
  relevantAlerts: string[];
  /** Instante (epoch em segundos) em que se chega ao fim; usado para encadear viagens (UNIR + resto) */
  chegadaEpoch?: number;
  /** Dias (0 = hoje) até a viagem sair / chegar; só vem preenchido quando não é hoje */
  departureDayOffset?: number;
  arrivalDayOffset?: number;
  /** Alternativa com um autocarro sem previsão que já devia ter passado (costuma vir atrasado); nunca é a recomendada */
  possivelAtraso?: boolean;
  /** Título de transporte a comprar, só quando há dados oficiais e certeza (hoje: Andante, no Porto) */
  tarifa?: TarifaViagem;
}

/** Título Andante de uma viagem, com os preços oficiais (andante.pt) */
export interface TarifaViagem {
  sistema: 'andante';
  /** 2 = Z2 */
  zonas: number;
  /** Viagem ocasional simples, em euros */
  preco: number;
  /** O mesmo título por 24 horas, em euros */
  preco24h?: number;
  /** Cartão Andante Azul (para quem ainda não tem), em euros */
  cartao?: number;
  /** Duração máxima do título, em minutos, desde a 1.ª validação */
  duracaoMin: number;
  /** AAAA-MM-DD: desde quando valem estes preços */
  emVigorDesde?: string;
  /** Página oficial dos preços */
  fonte: string;
}

/** Ligação direta da UNIR encontrada pelo servidor (linha, sentido e paragens); a hora vem da AMP */
export interface CandidatoUnir {
  linha: string;
  nome: string;
  cor: string;
  sentido: number;
  paragens: number;
  origem: { codigo: string; nome: string; metros: number; minutos: number; lat?: number; lon?: number };
  destino: { codigo: string; nome: string; metros: number; minutos: number; lat?: number; lon?: number };
  /** Paragens imediatamente antes do destino, na mesma linha e sentido (a AMP não lista chegadas ao fim da linha) */
  anteriores?: Array<{ codigo: string; passos: number }>;
  /** Paragens da linha entre a origem e o destino, para desenhar o percurso no mapa */
  pontos?: PontoRota[];
  /** O mesmo percurso pela estrada (polilinha codificada); sem ele a app une as paragens em linha reta */
  caminho?: string;
}

/**
 * Viagem em transporte com horário (STCP, Metro, CP…) até uma paragem perto de uma paragem da UNIR e,
 * a seguir, uma linha da UNIR até ao destino. O servidor calcula a primeira parte; a hora da UNIR vem da AMP
 * (pelo telemóvel) e conta a partir do instante de chegada ao transbordo.
 */
export interface HibridaUnir {
  /** Do ponto de partida até ao transbordo (sem a parte a pé até à paragem da UNIR) */
  prefixo: TransitRouteOption;
  /** Instante (epoch, s) em que se chega ao transbordo */
  chegadaEpoch: number;
  transbordo: PontoRota;
  /** Origem = paragem da UNIR a seguir ao transbordo; destino = a que fica perto do destino final */
  candidato: CandidatoUnir;
}

/**
 * Começa na UNIR (a origem só tem paragens da UNIR perto): linha da UNIR até uma paragem onde se
 * continua em transporte. A app calcula o resto a partir de `ponto`, à hora a que a UNIR chega lá.
 */
export interface PonteUnir {
  candidato: CandidatoUnir;
  ponto: PontoRota;
}

export interface DestinationSuggestion {
  id: string;
  title: string;
  subtitle: string;
  latitude: number;
  longitude: number;
  type: 'STATION' | 'STOP' | 'PLACE' | 'CITY';
  transportMode?: TransportMode;
  distanceFromUserMeters?: number;
  /** Tipo de local (centro_comercial, hospital, estacao, paragem, morada…): a app mostra o nome traduzido e um ícone */
  category?: string;
  /** Onde fica (localidade e concelho) ou, nas paragens, os operadores */
  place?: string;
  /** O número da porta não vem nas listas oficiais nem há vizinhos ao pé: a posição na rua é aproximada */
  approx?: boolean;
}

/**
 * Duas linhas da UNIR que se cruzam (ou passam a poucos metros uma da outra): a app pede a hora das duas à AMP,
 * a segunda a contar da chegada da primeira. `a.destino` é o local onde se sai (a pé até à paragem de `b`) e
 * `b.origem` a paragem onde se entra na segunda linha.
 */
export interface DuplaUnir {
  a: CandidatoUnir;
  b: CandidatoUnir;
  transbordo: PontoRota;
}

/**
 * Três linhas da UNIR seguidas (quando nem uma nem duas chegam ao destino): a app pede as horas à AMP, cada linha
 * a contar da chegada da anterior. `transbordos[i]` é a paragem onde se entra na linha `pernas[i + 1]`.
 */
export interface CadeiaUnir {
  pernas: CandidatoUnir[];
  transbordos: PontoRota[];
}

/**
 * Combinação geral com a UNIR: [viagem normal até lá] + [uma linha da UNIR] + [o que falta, calculado a partir de onde se sai].
 * Cobre qualquer mistura (normal→UNIR, UNIR→normal, UNIR→UNIR, normal→UNIR→normal…): a app pede a hora da UNIR à AMP
 * e, se não chegar ao destino (`fim` falso), volta a perguntar ao servidor como continuar a partir de `ponto`.
 */
export interface LigacaoUnir {
  /** Do ponto de partida até onde se apanha a UNIR (já com horas); ausente quando se começa logo na UNIR */
  prefixo?: TransitRouteOption;
  /** Instante (epoch, s) em que o prefixo chega a `transbordo` */
  chegadaEpoch?: number;
  transbordo?: PontoRota;
  candidato: CandidatoUnir;
  /** Onde se sai da UNIR (se `fim`, é a paragem perto do destino final) */
  ponto: PontoRota;
  /** A linha da UNIR já chega ao destino final */
  fim: boolean;
  /** Duração total estimada (min) com horas estimadas da UNIR; só para ordenar */
  estimativa: number;
}
