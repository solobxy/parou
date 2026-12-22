// «Este autocarro passa onde, e a que horas?» — abre ao tocar numa hora do horário (ou numa partida de uma linha).
// Porquê: em 14 dias (dezembro de 2026) perto de 200 visitas tocaram nos minutos e nas partidas, que não faziam nada.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { t } from '../i18n';
import { fetchHorarioDoDia, fetchParagensDaViagem, type ParagemDaViagem } from '../services/transitApi';
import { formatTransitName } from '../utils/transitFormatter';

const POUCAS = 8;

export const ParagensDaViagem: React.FC<{
  lineId: string;
  stopId: string;
  sentido: number;
  /** HH:MM da partida nesta paragem */
  hora: string;
  /** Sem ela, procura-se no horário do dia a partida desta hora */
  viagem?: string;
  data: string;
  /** Minutos de atraso em direto: as horas da lista são as do horário */
  atraso?: number;
}> = ({ lineId, stopId, sentido, hora, viagem, data, atraso = 0 }) => {
  const [paragens, setParagens] = useState<ParagemDaViagem[] | null>(null);
  const [erro, setErro] = useState(false);
  const [todas, setTodas] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    setParagens(null); setErro(false); setTodas(false);
    (async () => {
      const id = viagem || (await fetchHorarioDoDia(lineId, stopId, sentido, data, ac.signal)).partidas.find((p) => p.hora === hora)?.v;
      if (!id) throw new Error('sem viagem');
      const lista = await fetchParagensDaViagem(id, stopId, hora, ac.signal);
      if (!ac.signal.aborted) setParagens(lista);
    })().catch(() => { if (!ac.signal.aborted) setErro(true); });
    return () => ac.abort();
  }, [lineId, stopId, sentido, hora, viagem, data]);

  // Aberta perto do fundo, a lista ficava cortada: desliza só a caixa onde está (nunca a página nem o mapa)
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = raiz.current;
    const caixa = el?.closest('.overflow-y-auto') as HTMLElement | null;
    if (!paragens || !el || !caixa) return;
    const a = el.getBoundingClientRect(), c = caixa.getBoundingClientRect();
    const falta = a.bottom + 12 - c.bottom;
    if (falta > 0) caixa.scrollBy({ top: Math.min(falta, a.top - c.top - 56), behavior: 'smooth' });
  }, [paragens]);

  if (erro) return <p className="py-2 text-[13px] text-[#5C5C5C]" role="status">{t('Não sabemos as paragens desta viagem.')}</p>;
  if (!paragens) {
    return (
      <p className="py-2 text-[13px] text-[#5C5C5C] flex items-center gap-2" role="status">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />{t('A carregar…')}
      </p>
    );
  }
  const encurtar = !todas && paragens.length > POUCAS + 2;
  // Com muitas paragens: as próximas e a última (é onde a viagem acaba)
  const mostrar = encurtar ? paragens.slice(0, POUCAS) : paragens;
  const linha = (p: ParagemDaViagem, i: number, fim: boolean) => (
    <li key={`${p.id}-${i}`} className="grid grid-cols-[44px_12px_minmax(0,1fr)] gap-x-2 items-center min-h-[30px]">
      <span className="font-condensada text-[14px] tabular-nums text-right text-[#111111] font-semibold">{p.hora}</span>
      <span aria-hidden="true" className={`mx-auto rounded-full ${i === 0 || fim ? 'w-2.5 h-2.5 bg-[#111111]' : 'w-1.5 h-1.5 bg-[#6B6B6B]'}`} />
      <span className={`text-[14px] leading-snug text-[#111111] ${i === 0 || fim ? 'font-semibold' : ''}`}>{formatTransitName(p.nome)}</span>
    </li>
  );
  return (
    <div ref={raiz} data-teste="paragens-da-viagem">
      {atraso >= 2 && <p className="pb-1 text-[13px] text-[#5C5C5C]">{t('Horas do horário. Este vem com {n} min de atraso.', { n: atraso })}</p>}
      <ol>
        {mostrar.map((p, i) => linha(p, i, i === paragens.length - 1))}
        {encurtar && (
          <li>
            <button type="button" onClick={() => setTodas(true)} className="ml-[52px] min-h-[40px] inline-flex items-center gap-1 text-[13px] font-semibold text-[#111111] underline underline-offset-2 cursor-pointer">
              {t('Mais {n} paragens', { n: paragens.length - POUCAS - 1 })}<ChevronDown className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
            </button>
          </li>
        )}
        {encurtar && linha(paragens[paragens.length - 1], paragens.length - 1, true)}
      </ol>
    </div>
  );
};
