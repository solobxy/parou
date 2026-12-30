export type CentralAlertType =
  | 'greve'
  | 'interrupção'
  | 'atraso significativo'
  | 'alteração de horário'
  | 'alteração de percurso'
  | 'paragem encerrada'
  | 'linha suspensa'
  | 'desvio'
  | 'obras'
  | 'reforço de serviço'
  | 'novo horário'
  | 'cancelamento'
  | 'outros alertas oficiais';

export type CentralAlertStatus = 'Futuro' | 'Ativo' | 'Terminado' | 'Cancelado';

export interface CentralAlert {
  id: string;
  external_id: string;
  tipo: CentralAlertType;
  título: string;
  /** O título nas outras línguas da app (traduzido no servidor, quando já há tradução) */
  titulos?: Partial<Record<string, string>>;
  descrição: string;
  operador: string;
  linhas: string[];
  paragens: string[];
  região: string;
  municípios: string[];
  start_datetime: string;
  end_datetime?: string | null;
  /** Aviso que só vale a certas horas de certos dias: todas as vezes [início, fim]; start/end são os da vez atual ou da próxima (janelasAviso.ts) */
  janelas?: Array<[string, string]>;
  /** Com janelas: do primeiro ao último dia do aviso */
  periodo_inteiro?: [string, string];
  published_datetime: string;
  source: string;
  source_url: string;
  last_update: string;
  status: CentralAlertStatus;
  // Metadata for deduplication & severity
  content_hash?: string;
  severity?: 'Grave' | 'Moderada' | 'Informativo';
  /** Greves: outros dias com perturbações previstas que o operador refere (AAAA-MM-DD), fora do período da greve */
  dias_perturbacao?: string[];
  /** Greves: o que continua a funcionar (linhas inteiras e troços entre duas estações), quando o operador o diz */
  servico_na_greve?: { linhas: string[]; trocos: Array<[string, string]>; frequencia?: string; horas?: [number, number]; janelas?: Array<[number, number]>; diasMinimos?: string[]; porDia?: Record<string, { horas?: [number, number]; frequencia?: string; trocos?: Array<[string, string]> }> };
  /** Greve: períodos em que o operador diz que está encerrado [início, fim]; no resto do dia há serviço reduzido */
  sem_servico_entre?: Array<[string, string]>;
  /** Greve: neste período só abrem estas estações (lidas do mapa que o operador publicou); nas outras não se entra nem se sai */
  so_nestas_estacoes?: { de: string; ate: string; estacoes: string[] };
  /** Greve: períodos em que para tudo [início, fim]; fora deles é parcial */
  greve_total?: Array<[string, string]>;
  /** Período inteiro do aviso do operador, quando os dias de greve são só parte dele: aí as notícias não acrescentam greves */
  periodo_do_aviso?: [string, string];
  /** Greves: a partir desta hora da véspera o serviço já acaba mais cedo ("últimas partidas por volta das 23h") */
  vespera_desde?: string;
  /** Véspera: hora (ISO) a que o operador diz que o serviço acaba */
  vespera_fim?: string;
  /** Greves da CP: comboios dos serviços mínimos de cada dia (AAAA-MM-DD → números dos comboios), lidos dos PDFs do aviso */
  comboios_minimos?: Record<string, string[]>;
  /** Plenário de trabalhadores (não é greve): entre start e end preveem-se constrangimentos */
  plenario?: boolean;
  /** Tirado porque a fonte deixou de responder e o aviso não tinha data de fim */
  sem_confirmacao?: boolean;
  /** URL da fonte que desconvocou, adiou ou deu a greve por terminada mais cedo */
  encerrada_por?: string;
}

export interface AlertCenterDiagnostic {
  future_alerts_count: number;
  active_alerts_count: number;
  ended_alerts_count: number;
  cancelled_alerts_count: number;
  total_alerts_count: number;
  last_sync: string;
  sources_error_count: number;
  sources_error_list: Array<{ source: string; error: string; last_attempt: string }>;
  notifications_sent_count: number;
  duplicates_avoided_count: number;
}

export interface AlertPreferences {
  enabledTypes: Record<CentralAlertType, boolean>;
  favoriteOperators: string[];
  favoriteRegions: string[];
  favoriteMunicipalities: string[];
  favoriteLines: string[];
  favoriteStops: string[];
  notifyOnlyFavorites: boolean;
  pushNotificationsEnabled: boolean;
  notifyFutureStrikes: boolean;
  notifyStrikeStart: boolean;
  notifyInterruptions: boolean;
  notifyImportantChanges: boolean;
  notifyScheduleChanges: boolean;
}

export const ALL_CENTRAL_ALERT_TYPES: CentralAlertType[] = [
  'greve',
  'interrupção',
  'atraso significativo',
  'alteração de horário',
  'alteração de percurso',
  'paragem encerrada',
  'linha suspensa',
  'desvio',
  'obras',
  'reforço de serviço',
  'novo horário',
  'cancelamento',
  'outros alertas oficiais',
];

export const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  enabledTypes: {
    'greve': true,
    'interrupção': true,
    'atraso significativo': true,
    'alteração de horário': true,
    'alteração de percurso': true,
    'paragem encerrada': true,
    'linha suspensa': true,
    'desvio': true,
    'obras': true,
    'reforço de serviço': true,
    'novo horário': true,
    'cancelamento': true,
    'outros alertas oficiais': true,
  },
  favoriteOperators: [],
  favoriteRegions: [],
  favoriteMunicipalities: [],
  favoriteLines: [],
  favoriteStops: [],
  notifyOnlyFavorites: false,
  pushNotificationsEnabled: false,
  notifyFutureStrikes: true,
  notifyStrikeStart: true,
  notifyInterruptions: true,
  notifyImportantChanges: true,
  notifyScheduleChanges: true,
};
