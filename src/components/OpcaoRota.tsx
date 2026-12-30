import React from 'react';
import { Footprints, ChevronDown, ChevronRight, Radio, TriangleAlert, ArrowUpRight } from 'lucide-react';
import { textoMetros } from '../utils/distancia';
import { LineChip } from './LineChip';
import { AvisoPartida } from './AvisoPartida';
import { BilheteEletricoPorto, BilheteRota, PrecoRota } from './BilheteRota';
import { BotaoPartilharViagem } from './PartilhaViagem';
import type { UserCoords } from '../hooks/useUserLocation';
import type { PartilhaAtiva } from '../services/partilhaViagem';
import { formatTransitName } from '../utils/transitFormatter';
import { t, tn, LOCALE } from '../i18n';
import type { RouteLeg, TransitRouteOption } from '../types/perto';
import { minutosDaViagem } from '../utils/escolhaOpcoes';
import { corDaLinha as corMarcaDaLinha } from '../data/coresOperadores';
import { urlHttpSeguro } from '../utils/urlHttpSeguro';

/** "450 metros", "1,3 km" */
function textoDistancia(metros: number): string {
  if (metros < 950) return textoMetros(Math.max(10, Math.round(metros / 10) * 10));
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(metros / 1000)} km`;
}

interface Props {
  route: TransitRouteOption;
  selecionada: boolean;
  /** Nome do sítio onde esta opção acaba (o último troço a pé vai até lá) */
  destinoNome: string;
  /** Mostra o passo a passo por baixo (por omissão, só se estiver selecionada e aberta por quem a usa) */
  detalhes?: boolean;
  /** Mostra o "Avisar-me" para sair a horas (só faz sentido na viagem que começa agora) */
  avisar?: boolean;
  onSelecionar: () => void;
  /** Para «Partilhar a viagem»: destino com coordenadas, a posição atual e a partilha em curso (se houver) */
  partilha?: { destino: { nome: string; lat: number; lon: number }; posicao: UserCoords | null; ativa: PartilhaAtiva | null };
}

/** "em direto", "em direto, 4 min de atraso", "em direto, 2 min adiantado" */
function textoDireto(atraso?: number): string {
  if (atraso === undefined || Math.abs(atraso) < 2) return t('em direto');
  return atraso > 0 ? t('em direto, {n} min de atraso', { n: atraso }) : t('em direto, {n} min adiantado', { n: -atraso });
}

/** Cor da barra de uma linha na linha do tempo: a cor de marca do operador, ou preto quando a linha não tem cor (ou é branca) */
function corDaLinha(cor?: string, operatorName?: string, lineCode?: string, lineName?: string): string {
  const resolvida = corMarcaDaLinha({ operatorName, lineCode, lineName, routeColor: cor });
  if (!resolvida) return '#111111';
  const c = resolvida.startsWith('#') ? resolvida : `#${resolvida}`;
  return /^#f{3}(f{3})?$/i.test(c) ? '#111111' : c;
}

/** Duração em duas partes, como no Google Maps: "1 h" grande e "5 min" por baixo; "27" grande e "min" por baixo */
function partesDuracao(minutos: number): { grande: string; pequena: string } {
  const m = Math.max(0, Math.round(minutos));
  if (m < 60) return { grande: String(m), pequena: 'min' };
  const h = Math.floor(m / 60);
  const r = m % 60;
  return { grande: `${h} h`, pequena: r ? `${r} min` : '' };
}

/**
 * Uma opção de viagem, no modo calmo: duração, horas de saída e chegada, a cadeia de linhas e uma única linha de apoio.
 * O passo a passo e o "Avisar-me" só aparecem quando se toca na opção (detalhes).
 */
/** «linha 205», «Linha de Cascais» (sem repetir «linha»), «comboio CP / IC» (CP é o operador, não a linha) */
const rotuloDaLinha = (c: string): string =>
  /^(linha|rápida)\s/i.test(c) ? c : /^(cp|r|ir|ic|ap|u)$/i.test(c) ? `${t('comboio')} ${c}` : `${t('linha')} ${c}`.trim();

/** «7 paragens · 12 min · STCP»; tocar mostra os nomes das paragens pelo caminho (muita gente tocava aqui e não acontecia nada) */
function DetalheTroco({ leg }: { leg: RouteLeg }) {
  const [aberto, setAberto] = React.useState(false);
  const meio = (leg.pontos || []).slice(1, -1).map((p) => p.nome).filter((n): n is string => Boolean(n));
  const texto = [
    leg.stopsCount ? tn(leg.stopsCount, '{n} paragem', '{n} paragens') : '',
    leg.durationMinutes ? `${leg.durationMinutes} min` : '',
    leg.operatorName || '',
    leg.isRealtime ? textoDireto(leg.atrasoMinutos) : '',
  ].filter(Boolean).join(' · ');
  if (!meio.length) return <span>{texto}</span>;
  return (
    <>
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        data-teste="paragens-do-troco"
        className="min-w-0 flex-1 min-h-[40px] inline-flex items-center gap-1 text-left cursor-pointer"
      >
        <span>{texto}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 stroke-[2.25] transition-transform ${aberto ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {aberto && (
        <ol className="basis-full pb-1 space-y-1.5 text-[14px] text-[#111111]">
          {meio.map((n, i) => <li key={`${n}-${i}`}>{formatTransitName(n)}</li>)}
        </ol>
      )}
    </>
  );
}

export function OpcaoRota({ route, selecionada, destinoNome, detalhes = false, avisar = true, onSelecionar, partilha }: Props) {
  const aPe = route.id === 'a-pe';
  const podeAbrir = !aPe;
  const mostrarDetalhes = detalhes && podeAbrir;
  // A duração da viagem em si (de sair de casa até chegar), não a espera até à hora de sair
  const { grande, pequena } = partesDuracao(minutosDaViagem(route));

  // Cadeia: a pé > linha > linha > a pé. Os troços a pé de 1-2 min entre duas linhas ficam só nos detalhes (ruído)
  const cadeia = route.legs.filter((leg, i, todas) => {
    if (leg.mode !== 'WALK') return true;
    if (leg.durationMinutes <= 0) return false;
    return i === 0 || i === todas.length - 1 || leg.durationMinutes >= 3;
  });

  const primeira = route.legs.find((l) => l.mode === 'TRANSIT');
  const apoio = aPe
    ? t('{m} m a pé', { m: route.walkingDistanceMeters })
    : primeira && route.possivelAtraso
      // o autocarro passou na hora há 1–2 min, sem previsão em direto: diz-se isso, não "apanha às 12:23"
      ? t('Pode ainda não ter passado: {l} das {h} em {p}', {
          l: rotuloDaLinha(primeira.lineCodeFull || primeira.lineCode || ''),
          h: primeira.departureTime || route.departureTime,
          p: formatTransitName(primeira.fromStopName || ''),
        })
    : primeira
      ? t('Apanha {l} às {h} em {p}', {
          l: rotuloDaLinha(primeira.lineCodeFull || primeira.lineCode || ''),
          h: primeira.departureTime || route.departureTime,
          p: formatTransitName(primeira.fromStopName || ''),
        })
      : '';

  const salto = (route.arrivalDayOffset || 0) - (route.departureDayOffset || 0);
  // Sai noutro dia: «amanhã» ou o dia da semana (sábado sem nada → «segunda-feira»)
  const diaSaida = (() => {
    const d = route.departureDayOffset || 0;
    if (!d) return '';
    if (d === 1) return t('amanhã');
    try { return new Intl.DateTimeFormat(LOCALE, { weekday: 'long', timeZone: 'Europe/Lisbon' }).format(new Date(Date.now() + d * 86_400_000)); } catch { return t('amanhã'); }
  })();
  // Greve oficial num dos troços: aparece já no resumo (pode não haver esse transporte)
  const greve = route.legs.find((l) => l.mode === 'TRANSIT' && l.greve)?.greve;
  // A que chega primeiro e a que se recomenda (tempo e esforço). Dizia «Mais rápido»: numa viagem de 32 min ao lado de uma de
  // 25 que chega mais tarde parecia um erro (30/12/2026). «Chega primeiro» é sempre verdade.
  const destaque = route.highlight || (/^Mais rápido/.test(route.badgeLabel || '') ? 'mais_rapido' : route.badgeLabel === 'Sem greve' ? 'sem_greve' : undefined);

  return (
    <div
      className={`d6-card d6-press ${
        selecionada ? 'border-[var(--d6-pill)]' : ''
      }`}
    >
      <button
        type="button"
        onClick={onSelecionar}
        aria-expanded={podeAbrir ? mostrarDetalhes : undefined}
        aria-pressed={podeAbrir ? undefined : selecionada}
        className="grid w-full grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 text-left p-3 cursor-pointer rounded-[12px]"
        data-teste="opcao-rota"
      >
        <div className="font-condensada text-[#111111] leading-none tabular-nums pt-0.5">
          <div className="text-[30px] font-bold">{grande}</div>
          {pequena && <div className="mt-1 text-[14px] font-semibold text-[#5C5C5C]">{pequena}</div>}
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-0.5">
            <span className="text-[15px] font-semibold text-[#111111] tabular-nums leading-snug whitespace-nowrap">
              {diaSaida ? `${diaSaida} ` : ''}{route.departureTime} – {route.arrivalTime}{salto > 0 ? ` +${salto}` : ''}
            </span>
            <span className="ml-auto shrink-0 flex items-center gap-1.5 min-h-[22px]">
              {destaque && (
                <span className="text-xs font-semibold text-[#5C5C5C] uppercase tracking-wide" data-teste="destaque-rota">
                  {destaque === 'melhor' ? t('Melhor opção') : destaque === 'sem_greve' ? t('Sem greve') : t('Chega primeiro')}
                </span>
              )}
              {podeAbrir && (
                <ChevronDown className={`w-4 h-4 text-[#5C5C5C] stroke-[2.25] transition-transform ${mostrarDetalhes ? 'rotate-180' : ''}`} aria-hidden="true" />
              )}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-1.5">
            {cadeia.map((leg, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#5C5C5C] stroke-[2]" aria-hidden="true" />}
                {leg.mode === 'WALK' ? (
                  <span className="inline-flex items-center gap-0.5 text-[13px] text-[#5C5C5C] tabular-nums">
                    <Footprints className="w-4 h-4 stroke-[2]" aria-hidden="true" />
                    {leg.durationMinutes}
                    <span className="sr-only"> min</span>
                  </span>
                ) : (
                  <LineChip number={leg.lineCode || '—'} color={leg.lineColor} operatorName={leg.operatorName} lineName={leg.lineName} />
                )}
              </React.Fragment>
            ))}
            {route.tarifa && <PrecoRota tarifa={route.tarifa} />}
          </div>

          {apoio && (
            <p className="mt-1.5 text-[13px] text-[#5C5C5C] leading-snug">
              {primeira?.isRealtime && (
                <span className="inline-flex align-[-2px] mr-1" data-teste="em-direto">
                  <Radio className="w-3.5 h-3.5 stroke-[2] text-[#111111]" aria-hidden="true" />
                  <span className="sr-only">{t('Em direto')}: </span>
                </span>
              )}
              {apoio}
            </p>
          )}
          {greve && (
            <p className="mt-1.5 flex items-start gap-1.5 text-[13px] text-[#111111] leading-snug" data-teste="greve-rota">
              <TriangleAlert className="w-3.5 h-3.5 mt-[2px] shrink-0 stroke-[2.25] text-[#B42318]" aria-hidden="true" />
              <span>
                <span className="font-semibold">{greve.aviso ? t('Aviso da {o}', { o: greve.operador }) : greve.plenario ? t('Plenário na {o}', { o: greve.operador }) : greve.previsto ? t('Perturbações previstas na {o}', { o: greve.operador }) : t('Greve na {o}', { o: greve.operador })}</span>
                {` · ${greve.aviso === 'desvio' ? t('percurso alterado') : greve.semServico ? t('sem serviço') : greve.garantido ? t('serviço mínimo') : greve.reduzido ? t('menos viagens') : t('pode não circular')}`}
              </span>
            </p>
          )}
        </div>
      </button>

      {mostrarDetalhes && (
        <div className="px-3 pb-3">
          <p className="text-[13px] text-[#5C5C5C] leading-snug">
            {`${route.departureDayOffset === 1 ? t('Sair amanhã às {h}', { h: route.departureTime }) : route.departureDayOffset ? t('Sair {dia} às {h}', { dia: diaSaida, h: route.departureTime }) : t('Sair às {h}', { h: route.departureTime })} · ${t('{n} min a pé', { n: route.walkingMinutes })}${route.transfersCount ? ` · ${tn(route.transfersCount, '{n} transbordo', '{n} transbordos')}` : ''}`}
          </p>
          {route.possivelAtraso && (
            <p className="mt-2 text-[13px] text-[#111111] leading-snug" data-teste="possivel-atraso">
              {t('Sem dados em direto: estes autocarros costumam vir uns minutos atrasados. Se já tiver passado, segue a primeira opção.')}
            </p>
          )}
          {/* Linha do tempo (como no Google Maps e no Citymapper): horas à esquerda, a cor da linha ao meio, as paragens à
              direita; os troços a pé a tracejado. O que importa (onde entrar, onde sair, a que horas) lê-se de relance. */}
          <ol className="mt-3 pt-3 border-t border-[#E6E6E3]" data-teste="passo-a-passo">
            {route.legs.map((leg, i) => {
              if (leg.mode === 'WALK' && leg.durationMinutes <= 0) return null;
              const seguinte = route.legs.slice(i + 1).find((l) => l.mode === 'TRANSIT');
              const paraOnde = seguinte ? formatTransitName(seguinte.fromStopName || '') : destinoNome;
              if (leg.mode === 'WALK') {
                return (
                  <li key={i} className="grid grid-cols-[44px_20px_1fr] gap-x-2">
                    <span />
                    <span className="flex justify-center" aria-hidden="true"><span className="w-0 border-l-[3px] border-dotted border-current text-[#5C5C5C] h-full min-h-[34px]" /></span>
                    <span className="py-2 flex items-center gap-1.5 text-[13px] text-[#5C5C5C] leading-snug">
                      <Footprints className="w-4 h-4 shrink-0 stroke-[2]" aria-hidden="true" />
                      <span>{`${t('A pé até {p}', { p: paraOnde })} · ${leg.durationMinutes} min${(leg.distanceMeters ?? 0) >= 50 ? ` (${textoDistancia(leg.distanceMeters as number)})` : ''}`}</span>
                    </span>
                  </li>
                );
              }
              const cor = corDaLinha(leg.lineColor, leg.operatorName, leg.lineCode, leg.lineName);
              return (
                <React.Fragment key={i}>
                  <li className="grid grid-cols-[44px_20px_1fr] gap-x-2 items-center">
                    <span className="font-condensada text-[16px] font-bold text-[#111111] tabular-nums text-right">{leg.departureTime}</span>
                    <span className="flex justify-center" aria-hidden="true"><span className="w-3.5 h-3.5 rounded-full border-[3px] bg-[#FFFFFF]" style={{ borderColor: cor }} /></span>
                    <span className="text-[15px] font-semibold text-[#111111] leading-tight">{formatTransitName(leg.fromStopName || '')}</span>
                  </li>
                  <li className="grid grid-cols-[44px_20px_1fr] gap-x-2">
                    <span />
                    <span className="flex justify-center" aria-hidden="true"><span className="w-[5px] rounded-full h-full min-h-[44px]" style={{ background: cor }} /></span>
                    <span className="py-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[#5C5C5C] leading-snug">
                      <LineChip number={leg.lineCode || '—'} color={leg.lineColor} operatorName={leg.operatorName} lineName={leg.lineName} />
                      <DetalheTroco leg={leg} />
                      {leg.lineId && (
                        <a href={`/linha/${encodeURIComponent(leg.lineId)}`} target="_blank" rel="noopener" data-teste="horario-da-linha"
                          className="basis-full w-fit min-h-[40px] inline-flex items-center font-semibold text-[#111111] underline underline-offset-2 decoration-[#6B6B6B] hover:decoration-[#111111]">
                          {t('Horário completo da linha {n}', { n: leg.lineCodeFull || leg.lineCode || '' })}
                        </a>
                      )}
                      {leg.semSinal && !leg.greve && (
                        <span className="basis-full flex items-start gap-1.5 text-[13px] text-[#111111] leading-snug" data-teste="troco-sem-sinal">
                          <TriangleAlert className="w-4 h-4 mt-px shrink-0 stroke-[2.25] text-[#C2410C]" aria-hidden="true" />
                          <span>{t('O operador não está a receber sinal deste autocarro. Pode não passar.')}</span>
                        </span>
                      )}
                      {(leg.fiabilidade || leg.folgaCurta !== undefined) && (
                        <span className="basis-full flex flex-col gap-1 text-[13px] leading-snug" data-teste="fiabilidade-troco">
                          {leg.folgaCurta !== undefined && (
                            <span className="flex items-start gap-1.5 text-[#111111]">
                              <TriangleAlert className="w-4 h-4 mt-px shrink-0 stroke-[2.25] text-[#C2410C]" aria-hidden="true" />
                              <span>{tn(leg.folgaCurta, 'Transbordo arriscado: só {n} minuto de folga e o transporte anterior atrasa muitas vezes mais do que isso.', 'Transbordo arriscado: só {n} minutos de folga e o transporte anterior atrasa muitas vezes mais do que isso.')}</span>
                            </span>
                          )}
                          {leg.fiabilidade && (
                            <span className="text-[#5C5C5C]">
                              {!leg.isRealtime && leg.fiabilidade.adiantado >= 25 && leg.fiabilidade.adiantado >= leg.fiabilidade.atrasado
                                ? t('A esta hora, {n} em cada 10 passagens desta linha são antes da hora. Vai mais cedo.', { n: Math.max(3, Math.min(9, Math.round(leg.fiabilidade.adiantado / 10))) })
                                : leg.fiabilidade.atrasado < 10
                                ? t('A esta hora, esta linha quase nunca atrasa mais de 5 min.')
                                : t('A esta hora, {n} em cada 10 passagens desta linha atrasam mais de 5 min.', { n: Math.min(9, Math.round(leg.fiabilidade.atrasado / 10)) })}
                            </span>
                          )}
                        </span>
                      )}
                      {leg.greve && (
                        <span className="basis-full flex items-start gap-1.5 text-[13px] text-[#111111] leading-snug" data-teste="greve-troco">
                          <TriangleAlert className="w-4 h-4 mt-px shrink-0 stroke-[2.25] text-[#B42318]" aria-hidden="true" />
                          <span className="flex flex-col items-start">
                            <span>
                              {leg.greve.semServico
                                ? (leg.greve.previsto
                                  ? t('A {o} acaba o serviço mais cedo por causa da greve: a esta hora já não há viagens.', { o: leg.greve.operador })
                                  : t('Greve na {o}: este troço não funciona a esta hora.', { o: leg.greve.operador }))
                                : leg.greve.aviso
                                ? (leg.greve.aviso === 'desvio'
                                  ? t('Aviso da {o}: esta linha tem o percurso alterado a esta hora. Confirma a paragem.', { o: leg.greve.operador })
                                  : t('Aviso da {o}: esta viagem pode não se realizar.', { o: leg.greve.operador }))
                                : leg.greve.plenario
                                ? t('Plenário na {o} a esta hora: pode haver constrangimentos.', { o: leg.greve.operador })
                                : leg.greve.previsto
                                ? t('A {o} prevê perturbações neste dia por causa da greve.', { o: leg.greve.operador })
                                : leg.greve.garantido
                                  ? t('Greve na {o}: este comboio está nos serviços mínimos e realiza-se.', { o: leg.greve.operador })
                                : leg.greve.reduzido
                                  ? (leg.greve.frequencia
                                    ? t('Greve na {o}: este troço funciona, com uma viagem a cada {f}.', { o: leg.greve.operador, f: leg.greve.frequencia })
                                    : t('Greve na {o}: este troço funciona, com menos viagens.', { o: leg.greve.operador }))
                                  : t('Greve na {o} à hora desta viagem: pode não circular.', { o: leg.greve.operador })}
                            </span>
                            {urlHttpSeguro(leg.greve.url) && (
                              <a href={urlHttpSeguro(leg.greve.url)!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 min-h-[40px] -mb-2 font-semibold underline underline-offset-2 decoration-[#6B6B6B] hover:decoration-[#111111] rounded-[4px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]">
                                {leg.greve.noticia ? t('Ver notícia') : t('Aviso oficial')}
                                <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
                              </a>
                            )}
                          </span>
                        </span>
                      )}
                    </span>
                  </li>
                  <li className="grid grid-cols-[44px_20px_1fr] gap-x-2 items-center">
                    <span className="font-condensada text-[16px] font-bold text-[#111111] tabular-nums text-right">{leg.arrivalTime}</span>
                    <span className="flex justify-center" aria-hidden="true"><span className="w-3.5 h-3.5 rounded-full border-[3px] bg-[#FFFFFF]" style={{ borderColor: cor }} /></span>
                    <span className="text-[15px] font-semibold text-[#111111] leading-tight">{formatTransitName(leg.toStopName || '')}</span>
                  </li>
                </React.Fragment>
              );
            })}
            <li className="grid grid-cols-[44px_20px_1fr] gap-x-2 items-center">
              <span className="font-condensada text-[16px] font-bold text-[#111111] tabular-nums text-right">{route.arrivalTime}</span>
              <span className="flex justify-center" aria-hidden="true"><span className="w-3.5 h-3.5 rounded-[3px] bg-[#111111]" /></span>
              <span className="text-[15px] font-bold text-[#111111] leading-tight">{destinoNome}</span>
            </li>
            <li className="mt-3 text-[12px] text-[#5C5C5C]">{route.realtimeStatus === 'TEMPO_REAL' ? t('Horas em direto do operador nas linhas marcadas; as outras são programadas.') : route.realtimeLabel === 'Horário da AMP' ? t('Horários programados da AMP; podem mudar com o trânsito.') : t('Horários programados; podem mudar com o trânsito.')}</li>
          </ol>
          {/* Primeiro o caminho; o bilhete, o aviso e a partilha vêm depois (antes empurravam os passos para fora do ecrã) */}
          <div className="mt-3 pt-1 border-t border-[#E6E6E3]">
            {avisar && !route.possivelAtraso && <AvisoPartida route={route} />}
            {route.tarifa && <BilheteRota tarifa={route.tarifa} />}
            {route.legs.some((l) => l.transportMode === 'Elétrico' && l.operatorName === 'STCP') && <BilheteEletricoPorto />}
            {partilha && <BotaoPartilharViagem route={route} destino={partilha.destino} posicao={partilha.posicao} ativa={partilha.ativa} />}
          </div>
        </div>
      )}
    </div>
  );
}
