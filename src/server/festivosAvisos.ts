// =====================================================================================
// PAROU.PT — Horários especiais dos dias festivos, ditos às pessoas
//
// Os horários de 24, 25, 31 de dezembro e 1 de janeiro (e de outros dias que o operador anuncie) já vêm certos na base de dados
// (parou-dados: festivos.py). A base traz também o resumo de cada regra; aqui vira um aviso do operador, com o endereço
// oficial, para a pessoa perceber porque é que o último autocarro sai às 19h.
// =====================================================================================
import { DateTime } from 'luxon';
import type { CentralAlert } from '../types/alerts';

export const FONTE_FESTIVOS = 'Horários de dias festivos — avisos oficiais';

export interface RegraFestiva { feeds: string[]; dia: string; resumo: string; fonte: string; previsto?: boolean }

const REDES: Record<string, { operador: string; regiao: string; municipios: string[] }> = {
  tub_braga: { operador: 'TUB', regiao: 'Braga', municipios: ['Braga'] },
  tuba_barcelos: { operador: 'TUBA Barcelos', regiao: 'Braga', municipios: ['Barcelos'] },
  mov_cavado: { operador: 'Cávado Mobilidade', regiao: 'Braga', municipios: ['Braga', 'Barcelos', 'Esposende', 'Vila Verde', 'Amares', 'Terras de Bouro'] },
  transdev_cavado: { operador: 'Cávado Mobilidade', regiao: 'Braga', municipios: ['Braga', 'Barcelos', 'Esposende', 'Vila Verde', 'Amares', 'Terras de Bouro'] },
  busway_aveiro: { operador: 'Busway', regiao: 'Aveiro', municipios: ['Aveiro', 'Ílhavo', 'Vagos', 'Ovar', 'Estarreja', 'Murtosa'] },
  tcb_barreiro: { operador: 'TCB Barreiro', regiao: 'Área Metropolitana de Lisboa', municipios: ['Barreiro'] },
  smtuc: { operador: 'SMTUC', regiao: 'Coimbra', municipios: ['Coimbra'] },
  unirh: { operador: 'UNIR', regiao: 'Área Metropolitana do Porto', municipios: ['Porto', 'Vila Nova de Gaia', 'Matosinhos', 'Maia', 'Gondomar', 'Valongo', 'Póvoa de Varzim', 'Vila do Conde'] },
  mobilis_leiria: { operador: 'Mobilis', regiao: 'Leiria', municipios: ['Leiria'] },
  guimabus: { operador: 'Guimabus', regiao: 'Braga', municipios: ['Guimarães'] },
  vamus: { operador: 'Vamus Algarve', regiao: 'Algarve', municipios: ['Faro', 'Loulé', 'Albufeira', 'Portimão'] },
  fertagus: { operador: 'Fertagus', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Almada', 'Seixal', 'Setúbal'] },
  transtejo_soflusa: { operador: 'Transtejo Soflusa', regiao: 'Área Metropolitana de Lisboa', municipios: ['Lisboa', 'Almada', 'Seixal', 'Montijo', 'Barreiro'] },
  horarios_funchal: { operador: 'Horários do Funchal', regiao: 'Madeira', municipios: ['Funchal'] },
};

/** Avisos dos próximos 8 dias, um por operador e por dia */
export function avisosFestivos(regras: RegraFestiva[], agora: Date = new Date()): CentralAlert[] {
  const hoje = DateTime.fromJSDate(agora, { zone: 'Europe/Lisbon' }).startOf('day');
  const grupos = new Map<string, { rede: (typeof REDES)[string]; dia: DateTime; regras: RegraFestiva[] }>();
  for (const r of regras) {
    const dia = DateTime.fromISO(r.dia, { zone: 'Europe/Lisbon' });
    if (!dia.isValid || dia < hoje || dia > hoje.plus({ days: 8 }) || !r.resumo) continue;
    // ao domingo e nos feriados o horário de domingo é o normal: não é notícia
    if (r.resumo === 'Horário de domingo' && (dia.weekday === 7 || ['01-01', '12-25'].includes(dia.toFormat('MM-dd')))) continue;
    for (const f of r.feeds) {
      const rede = REDES[f];
      if (!rede) continue;
      const g = grupos.get(`${rede.operador}|${r.dia}`) || { rede, dia, regras: [] };
      if (!g.regras.some((x) => x.resumo === r.resumo)) g.regras.push(r);
      grupos.set(`${rede.operador}|${r.dia}`, g);
    }
  }
  return [...grupos.values()].map(({ rede, dia, regras: rs }) => {
    const quando = dia.setLocale('pt').toFormat("d 'de' LLLL");
    const id = `festivo-${rede.operador.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${dia.toISODate()}`;
    const frases = rs.map((r) => `${r.resumo}.`);
    if (rs.some((r) => r.previsto)) frases.push(`A ${rede.operador} ainda não publicou todas as horas deste ano; onde faltam, mostramos as do ano passado, para ninguém ficar à espera de um autocarro que não vem.`);
    const start = dia.startOf('day').toUTC().toISO()!, end = dia.plus({ days: 1 }).startOf('day').toUTC().toISO()!;
    return {
      id, external_id: id, tipo: 'alteração de horário' as const,
      título: rs.length === 1 ? `${quando}: ${rs[0].resumo.charAt(0).toLowerCase()}${rs[0].resumo.slice(1)}`.slice(0, 140) : `${quando}: horário especial`,
      descrição: `${frases.join(' ')} Os horários na PAROU já contam com isto.`,
      operador: rede.operador, linhas: [], paragens: [], região: rede.regiao, municípios: rede.municipios,
      start_datetime: start, end_datetime: end, published_datetime: agora.toISOString(),
      source: FONTE_FESTIVOS, source_url: (rs.find((r) => !r.previsto) || rs[0]).fonte, last_update: agora.toISOString(),
      status: Date.parse(start) > agora.getTime() ? 'Futuro' as const : 'Ativo' as const, severity: 'Moderada' as const,
    };
  });
}
