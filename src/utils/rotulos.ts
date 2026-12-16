import { t } from '../i18n';

// Nome legível de cada tipo de ocorrência (iguais aos do formulário "Reportar ocorrência")
const ROTULOS_TIPO: Record<string, string> = {
  ACIDENTE: 'Acidente',
  ATRASOS: 'Atrasos',
  AVARIA: 'Avaria',
  GREVE: 'Greve',
  OBRAS: 'Obras',
  CORTE: 'Via cortada',
  SERVICO_PUBLICO: 'Outro',
};

/** Os avisos meteorológicos do IPMA vêm guardados como «AVARIA» (tipo antigo): mostram-se como «Tempo» */
export const rotuloTipoOcorrencia = (tipo: string, fonte?: string): string =>
  t(/^IPMA\b/.test(String(fonte || '')) ? 'Tempo' : ROTULOS_TIPO[tipo] || tipo);
