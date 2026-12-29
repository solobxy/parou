// Escolha das opções de viagem que a app mostra (no máximo `max`), da melhor para a pior (ver custoDaOpcao).
//
// Regra: cada meio de transporte que serve a viagem (metro, elétrico, comboio, barco) aparece pelo menos uma vez, desde que não
// chegue muito mais tarde do que a melhor opção. Sem isto, o corte "as 5 mais rápidas" escondia o metro sempre que havia
// vários autocarros um pouco mais rápidos (o metro quase sempre pede transbordo).
import type { RouteLeg, TransitRouteOption } from '../types/perto';

type ModoTransporte = NonNullable<RouteLeg['transportMode']>;

/** Meios de transporte que têm de poder aparecer na lista */
export const MODOS_A_GARANTIR: ModoTransporte[] = ['Metro', 'Elétrico', 'Comboio', 'Barco'];

export const usaModo = (o: Pick<TransitRouteOption, 'legs'>, modo: ModoTransporte): boolean =>
  o.legs.some((l) => l.mode === 'TRANSIT' && l.transportMode === modo);

/** Autocarros (e troleicarros) de uma opção: apanham trânsito e atrasam-se mais do que o metro, o elétrico, o comboio ou o barco */
export const autocarrosDe = (o: Pick<TransitRouteOption, 'legs'>): number =>
  o.legs.filter((l) => l.mode === 'TRANSIT' && (!l.transportMode || l.transportMode === 'Autocarro')).length;

type ParaCusto = Pick<TransitRouteOption, 'id' | 'legs' | 'totalDurationMinutes' | 'walkingMinutes' | 'transfersCount'>
  & Partial<Pick<TransitRouteOption, 'departureTime' | 'arrivalTime' | 'departureDayOffset' | 'arrivalDayOffset'>>;

/**
 * "Minutos sentidos" de uma opção, para pôr a melhor em primeiro: o tempo até chegar mais o esforço. Cada minuto a pé conta
 * a dobrar (como nos planeadores habituais), e a triplicar depois dos 15, cada transbordo 5 min e cada autocarro 2 min. Ir a pé conta só o tempo.
 * Ex.: Parque Nascente → Parque Maia, "metro F + C, 6 min a pé" (61 min) vem antes de "autocarro + comboio + autocarro,
 * 21 min a pé" (55 min). Um autocarro direto 8 min mais rápido continua à frente de um metro com transbordo.
 */
export function custoDaOpcao(o: ParaCusto): number {
  // Ir a pé: depois dos 15 min cada minuto pesa a dobrar, como a parte a pé das outras opções (44 min a pé a subir ao Monte,
  // no Funchal, ficava à frente do autocarro que chega antes; auditoria de 16/12/2026)
  if (o.id === 'a-pe') return o.totalDurationMinutes + Math.max(0, o.totalDurationMinutes - A_PE_SEM_CASTIGO);
  return o.totalDurationMinutes + o.walkingMinutes + Math.max(0, o.walkingMinutes - A_PE_SEM_CASTIGO) + 5 * o.transfersCount + 2 * autocarrosDe(o) + castigoGreve(o);
}
/** A partir daqui cada minuto a pé pesa mais uma vez: 28 min a pé para chegar 18 min antes não é a melhor opção (S. Pedro da
 *  Cova → Campanhã, "8006 + 8017, 8 min a pé" fica à frente de "a pé até ao 801, 28 min a pé") */
const A_PE_SEM_CASTIGO = 15;

/**
 * Greve oficial num dos troços (o operador avisa que pode não circular): 2 = greve à hora da viagem, 1 = perturbações
 * previstas pelo operador nesse dia ou troço na parte que funciona com serviço reduzido, 0 = nada.
 */
export function greveNaOpcao(o: Pick<TransitRouteOption, 'legs'>): 0 | 1 | 2 {
  let g: 0 | 1 | 2 = 0;
  for (const l of o.legs) {
    if (l.mode !== 'TRANSIT' || !l.greve) continue;
    // desvio anunciado: a viagem faz-se (outro percurso); não muda a escolha
    if (l.greve.aviso === 'desvio') continue;
    // serviço reduzido na parte que funciona durante a greve conta como perturbação, não como «pode não circular»
    // sem serviço (o operador disse o que funciona e isto fica de fora, ou já passou o fim do serviço na véspera)
    if (l.greve.semServico || (!l.greve.previsto && !l.greve.reduzido)) return 2;
    g = 1;
  }
  return g;
}
/** Uma opção com greve só fica à frente de outra se esta for muito pior (45 min com greve, 15 com perturbações previstas) */
const castigoGreve = (o: Pick<TransitRouteOption, 'legs'>): number => { const g = greveNaOpcao(o); return g === 2 ? 45 : g === 1 ? 15 : 0; };

/**
 * Quanto dura a viagem em si (de sair de casa até chegar), em minutos, pelas horas que a opção mostra. Não conta a espera
 * até à hora de sair: às 01:56, uma viagem das 05:45 às 06:36 dura 51 min (antes mostrava «4 h 40 min»).
 */
export function minutosDaViagem(o: Pick<TransitRouteOption, 'id' | 'departureTime' | 'arrivalTime' | 'totalDurationMinutes' | 'departureDayOffset' | 'arrivalDayOffset'>): number {
  const m = (h: string) => { const x = /^(\d{1,2}):(\d{2})$/.exec(h || ''); return x ? Number(x[1]) * 60 + Number(x[2]) : NaN; };
  const sai = m(o.departureTime), chega = m(o.arrivalTime);
  if (!Number.isFinite(sai) || !Number.isFinite(chega)) return o.totalDurationMinutes;
  let d = chega + 1440 * (o.arrivalDayOffset || 0) - (sai + 1440 * (o.departureDayOffset || 0));
  if (d < 0) d += 1440; // passa a meia-noite sem o dia vir marcado
  // nunca mais do que o tempo até chegar (com dados estranhos fica o que o servidor deu)
  return d > o.totalDurationMinutes + 1 ? o.totalDurationMinutes : Math.max(0, d);
}

/** Ordem da lista: a melhor primeiro; com o mesmo custo, a que chega antes, depois menos transbordos e menos a pé */
/** Minutos de viagem (sem a espera em casa), quando a opção traz as horas; senão o tempo até chegar */
const duracao = (o: ParaCusto): number => (o.departureTime && o.arrivalTime ? minutosDaViagem(o as Parameters<typeof minutosDaViagem>[0]) : o.totalDurationMinutes);

/** Duas opções chegam à mesma hora (ou com 2 min de diferença): a direta / com menos transbordos fica à frente,
 *  mesmo que ande um pouco mais a pé. Faro → Aeroporto, 29/12/2026: o direto das 08:56 (chega 09:30) ficava atrás
 *  de um transbordo que sai às 08:30 e chega à mesma hora. Uma opção estritamente dominada (sai mais cedo, chega
 *  à mesma hora ou depois, e tem mais transbordos) nunca fica primeiro. Chegadas com mais de 2 min de diferença
 *  continuam a ordenar-se pelo custo (a que chega bem mais cedo pode pedir um transbordo). */
const CHEGADA_EMPATE_MIN = 2;
const empatamNaChegada = (a: ParaCusto, b: ParaCusto) => Math.abs(a.totalDurationMinutes - b.totalDurationMinutes) <= CHEGADA_EMPATE_MIN;
const dominadaNaMesmaChegada = (pior: ParaCusto, melhor: ParaCusto) =>
  pior.id !== 'a-pe' && melhor.id !== 'a-pe'
  && empatamNaChegada(pior, melhor)
  && melhor.transfersCount < pior.transfersCount
  && duracao(melhor) <= duracao(pior);

const minutosRelogio = (h?: string, dia = 0) => {
  const x = /^(\d{1,2}):(\d{2})$/.exec(h || '');
  return x ? Number(x[1]) * 60 + Number(x[2]) + 1440 * dia : NaN;
};
const pernasTransporte = (o: ParaCusto) => o.legs.filter((l) => l.mode === 'TRANSIT').length;

/** `pior` é estritamente dominada por `melhor`: chega mais tarde (ou à mesma hora), tem mais transbordos
 *  e a viagem em si é mais longa. Sair mais cedo ou andar menos a pé não chega para ficar à frente.
 *  Faro → Portimão, 29/12/2026: o transbordo 09:50–12:07 ficava à frente do direto CP 10:22–11:51. */
export function estritamenteDominada(pior: ParaCusto, melhor: ParaCusto): boolean {
  if (pior.id === 'a-pe' || melhor.id === 'a-pe' || pior.id === melhor.id) return false;
  // Uma opção em greve total não domina outra sem greve, mesmo que no horário chegue antes
  if (greveNaOpcao(melhor) === 2 && greveNaOpcao(pior) < 2) return false;
  const saiP = minutosRelogio(pior.departureTime, pior.departureDayOffset || 0);
  const saiM = minutosRelogio(melhor.departureTime, melhor.departureDayOffset || 0);
  const chegaP = minutosRelogio(pior.arrivalTime, pior.arrivalDayOffset || 0);
  const chegaM = minutosRelogio(melhor.arrivalTime, melhor.arrivalDayOffset || 0);
  const chegadaOk = Number.isFinite(chegaP) && Number.isFinite(chegaM) ? chegaM <= chegaP : melhor.totalDurationMinutes <= pior.totalDurationMinutes;
  if (!chegadaOk) return false;
  if (melhor.transfersCount > pior.transfersCount) return false;
  if (pernasTransporte(melhor) > pernasTransporte(pior)) return false;
  if (duracao(melhor) > duracao(pior)) return false;
  const saidaMaisCedoOuIgual = !Number.isFinite(saiP) || !Number.isFinite(saiM) || saiM <= saiP;
  if (saidaMaisCedoOuIgual) {
    return (Number.isFinite(saiM) && Number.isFinite(saiP) && saiM < saiP) || (Number.isFinite(chegaM) && Number.isFinite(chegaP) && chegaM < chegaP)
      || melhor.transfersCount < pior.transfersCount || pernasTransporte(melhor) < pernasTransporte(pior)
      || melhor.totalDurationMinutes < pior.totalDurationMinutes || duracao(melhor) < duracao(pior);
  }
  // Sai mais tarde, mas chega antes (ou à mesma hora) com menos transbordos e viagem mais curta: a outra fica atrás
  return melhor.transfersCount < pior.transfersCount && duracao(melhor) < duracao(pior)
    && ((Number.isFinite(chegaM) && Number.isFinite(chegaP) && chegaM < chegaP) || melhor.totalDurationMinutes < pior.totalDurationMinutes);
}

/** Caminhada longa: mais de 45 min a pé nunca fica à frente de transporte no mesmo dia. */
export const A_PE_LONGO_MIN = 45;
export function aPeLongoAtrasDoTransporte<T extends { id: string; totalDurationMinutes: number }>(lista: T[]): T[] {
  const i = lista.findIndex((o) => o.id === 'a-pe' && o.totalDurationMinutes > A_PE_LONGO_MIN);
  if (i !== 0) return lista;
  if (!lista.some((o) => o.id !== 'a-pe')) return lista;
  const [pe, ...resto] = lista;
  return [...resto, pe];
}

/** Ordem da lista: a melhor primeiro; com o mesmo custo, a que chega antes, depois a que demora menos (sai mais tarde com a mesma
 *  chegada: Baixa → Aeroporto, 33 min ficava atrás de 38 min), menos transbordos e menos a pé */
export const ordemDasOpcoes = (a: ParaCusto, b: ParaCusto): number => {
  if (estritamenteDominada(a, b)) return 1;
  if (estritamenteDominada(b, a)) return -1;
  // Greve total: a opção sem greve fica à frente, mesmo que o horário da outra seja mais curto
  const ga = a.id === 'a-pe' ? 0 : greveNaOpcao(a), gb = b.id === 'a-pe' ? 0 : greveNaOpcao(b);
  if (ga === 2 && gb < 2) return 1;
  if (gb === 2 && ga < 2) return -1;
  // Greve parcial: fica atrás de uma alternativa sem greve comparável (chega até 20 min depois)
  if (ga === 1 && gb === 0 && b.totalDurationMinutes <= a.totalDurationMinutes + 20) return 1;
  if (gb === 1 && ga === 0 && a.totalDurationMinutes <= b.totalDurationMinutes + 20) return -1;
  if (dominadaNaMesmaChegada(a, b)) return 1;
  if (dominadaNaMesmaChegada(b, a)) return -1;
  if (a.id !== 'a-pe' && b.id !== 'a-pe' && empatamNaChegada(a, b) && a.transfersCount !== b.transfersCount) {
    return a.transfersCount - b.transfersCount;
  }
  return custoDaOpcao(a) - custoDaOpcao(b) || a.totalDurationMinutes - b.totalDurationMinutes
    || duracao(a) - duracao(b) || a.transfersCount - b.transfersCount || a.walkingMinutes - b.walkingMinutes;
};

/** A que chega primeiro (sem contar ir a pé); com a mesma chegada, a com menos transbordos e menos a pé */
export function maisRapidaDe<T extends ParaCusto>(lista: T[]): T | undefined {
  let m: T | undefined;
  // «Mais rápido» é a que chega primeiro entre as opções mostradas, com ou sem greve
  for (const o of lista) {
    if (o.id === 'a-pe') continue;
    if (!m || o.totalDurationMinutes < m.totalDurationMinutes
      || (o.totalDurationMinutes === m.totalDurationMinutes && (duracao(o) < duracao(m)
        || (duracao(o) === duracao(m) && (o.transfersCount < m.transfersCount
          || (o.transfersCount === m.transfersCount && o.walkingMinutes < m.walkingMinutes)))))) m = o;
  }
  return m;
}

/** Opção em greve total (pode não circular) */
export const emGreveTotal = (o: Pick<TransitRouteOption, 'id' | 'legs'>): boolean => o.id !== 'a-pe' && greveNaOpcao(o) === 2;

/** Uma opção que chega mais tarde do que a melhor por mais do que isto (20 min ou metade da viagem) não se força na lista */
const toleranciaMin = (melhorMin: number) => Math.max(20, 0.5 * melhorMin);

/**
 * `lista` já vem ordenada (a melhor primeiro). Devolve até `max` opções, na mesma ordem, com pelo menos uma de cada meio de
 * transporte que exista na lista e não seja muito pior do que a melhor.
 */
export function limitarComModos(lista: TransitRouteOption[], max: number): TransitRouteOption[] {
  if (lista.length <= max) return [...lista];
  const dentro = lista.slice(0, max);
  const fora = lista.slice(max);
  const melhor = lista.find((o) => o.id !== 'a-pe');
  const limite = melhor ? melhor.totalDurationMinutes + toleranciaMin(melhor.totalDurationMinutes) : Infinity;

  for (const modo of MODOS_A_GARANTIR) {
    if (dentro.some((o) => usaModo(o, modo))) continue;
    const candidata = fora.find((o) => usaModo(o, modo) && o.totalDurationMinutes <= limite);
    if (!candidata) continue;
    // sai a pior das que ficam que não é a única do seu meio de transporte, nem a pé, nem a melhor
    for (let i = dentro.length - 1; i >= 0; i--) {
      const o = dentro[i];
      if (o.id === 'a-pe' || o === melhor) continue;
      const unicaDoMeio = MODOS_A_GARANTIR.some((m) => usaModo(o, m) && dentro.filter((x) => usaModo(x, m)).length === 1);
      if (unicaDoMeio) continue;
      dentro.splice(i, 1);
      dentro.push(candidata);
      break;
    }
  }
  return dentro.sort((a, b) => lista.indexOf(a) - lista.indexOf(b));
}
