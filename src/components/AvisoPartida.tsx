import React, { useEffect, useState } from 'react';
import { Bell, BellRing, X } from 'lucide-react';
import type { TransitRouteOption } from '../types/perto';
import { criarLembrete, cancelarLembrete, lembreteAtivo, pushSuportado } from '../services/notifications';
import { formatTransitName } from '../utils/transitFormatter';
import { t } from '../i18n';

const ANTECEDENCIAS = [5, 10, 15];

/** "08:41" -> instante em que se sai de casa (hoje; se já passou há muito, é amanhã) */
export function instanteDe(hhmm: string, agora = Date.now()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return null;
  const d = new Date(agora);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  let ms = d.getTime();
  if (ms < agora - 2 * 3600_000) ms += 24 * 3600_000;
  return ms;
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

/** Botão "Avisar-me": o servidor envia uma notificação X min antes de sair de casa, mesmo com a app fechada. */
export function AvisoPartida({ route }: { route: TransitRouteOption }) {
  const primeira = route.legs.find((l) => l.mode === 'TRANSIT');
  const tag = `partida-${route.departureTime}-${primeira?.lineCode || 'x'}`;
  const [ativo, setAtivo] = useState(() => lembreteAtivo(tag));
  const [aPedir, setAPedir] = useState<number | null>(null);
  const [erro, setErro] = useState('');
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => { setAtivo(lembreteAtivo(tag)); setErro(''); }, [tag]);
  useEffect(() => { const i = setInterval(() => setAgora(Date.now()), 20_000); return () => clearInterval(i); }, []);

  if (!primeira || !pushSuportado()) return null;
  const saida = instanteDe(route.departureTime, agora);
  if (saida == null) return null;
  const opcoes = ANTECEDENCIAS.filter((m) => saida - m * 60_000 > agora + 45_000);

  const marcar = async (min: number) => {
    setErro('');
    setAPedir(min);
    const quando = saida - min * 60_000;
    const linha = primeira.lineCode ? `${t('linha')} ${primeira.lineCodeFull || primeira.lineCode}` : t('o transporte');
    const de = formatTransitName(primeira.fromStopName || '');
    // Em direto: o servidor acompanha o transporte e o aviso chega mais cedo ou mais tarde, conforme ele venha adiantado ou
    // atrasado (o texto leva a hora prevista no lugar de {h}). Sem paragem ou hora conhecidas, fica o aviso à hora fixa.
    const horaParagem = primeira.departureTime ? instanteDe(primeira.departureTime, agora) : null;
    const comDireto = !!primeira.fromStopId && horaParagem != null && horaParagem >= quando;
    const r = await criarLembrete({
      tag,
      quando,
      titulo: t('Sai de casa daqui a {n} min', { n: min }),
      corpo: comDireto
        ? t('Apanha {l} às {h} em {p}', { l: linha, h: '{h}', p: de })
        : `${t('Apanha {l} às {h} em {p}', { l: linha, h: primeira.departureTime || route.departureTime, p: de })} · ${t('chegas às {h}', { h: route.arrivalTime })}`,
      url: '/',
      ...(comDireto ? { direto: { paragem: primeira.fromStopId as string, viagem: primeira.tripId, linha: primeira.lineCode, hora: horaParagem as number, emDireto: t('em direto') } } : {}),
    });
    setAPedir(null);
    if (r === 'ok') setAtivo(lembreteAtivo(tag));
    else if (r === 'sem-permissao') setErro(t('Ativa as notificações nas definições do telemóvel para receberes o aviso.'));
    else if (r === 'sem-suporte') setErro(t('Este telemóvel não suporta avisos com a app fechada.'));
    else setErro(t('Não foi possível agendar o aviso. Tenta outra vez.'));
  };

  const cancelar = async () => {
    await cancelarLembrete(tag);
    setAtivo(null);
  };

  if (ativo) {
    return (
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-[10px] bg-[#F4F4F2] px-3 py-2" onClick={(e) => e.stopPropagation()}>
        <span className="min-w-0 flex items-center gap-2 text-[13px] font-semibold text-[#111111] leading-snug">
          <BellRing className="w-4 h-4 text-[#C2410C] shrink-0" aria-hidden="true" />
          {ativo.direto ? t('Aviso por volta das {h}, com o transporte em direto', { h: hora(ativo.quando) }) : t('Aviso às {h}', { h: hora(ativo.quando) })}
        </span>
        <button onClick={cancelar} className="shrink-0 inline-flex items-center gap-1 h-10 px-2 text-[12px] font-semibold text-[#5C5C5C] cursor-pointer" aria-label={t('Cancelar aviso')}>
          <X className="w-3.5 h-3.5" aria-hidden="true" /> {t('Cancelar')}
        </button>
      </div>
    );
  }

  if (!opcoes.length) return null;
  return (
    <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#111111] mb-1.5">
        <Bell className="w-4 h-4 shrink-0" aria-hidden="true" /> {t('Avisar-me antes de sair de casa')}
      </div>
      <div className="flex gap-2 flex-wrap">
        {opcoes.map((m) => (
          <button
            key={m}
            disabled={aPedir !== null}
            onClick={() => marcar(m)}
            className="h-9 px-3 rounded-[10px] border border-[#E6E6E3] bg-[#FFFFFF] text-[13px] font-semibold text-[#111111] active:bg-[#F4F4F2] disabled:opacity-60 cursor-pointer"
          >
            {aPedir === m ? '…' : t('{n} min antes', { n: m })}
          </button>
        ))}
      </div>
      {erro && <p role="alert" className="mt-1.5 text-[12px] text-[#B42318] leading-snug">{erro}</p>}
    </div>
  );
}

/** Sino de 1 toque: aviso 5 min antes da partida nesta paragem. */
export function AvisoPartidaParagem({
  stopId, stopName, lineCode, destination, departureTimeHHMM, tripId,
}: {
  stopId: string; stopName: string; lineCode: string; destination: string; departureTimeHHMM: string; tripId?: string;
}) {
  const tag = `paragem-${stopId}-${lineCode}-${departureTimeHHMM}`;
  const [ativo, setAtivo] = useState(() => lembreteAtivo(tag));
  const [aPedir, setAPedir] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => { setAtivo(lembreteAtivo(tag)); setErro(''); }, [tag]);
  if (!pushSuportado()) return null;
  const saida = instanteDe(departureTimeHHMM);
  if (saida == null) return null;

  const marcar = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (ativo) {
      await cancelarLembrete(tag);
      setAtivo(null);
      return;
    }
    setErro('');
    setAPedir(true);
    const quando = saida - 5 * 60_000;
    const linha = lineCode ? `${t('linha')} ${lineCode}` : t('o transporte');
    const r = await criarLembrete({
      tag,
      quando,
      titulo: t('Avisa-me antes'),
      corpo: t('Apanha {l} às {h} em {p}', { l: linha, h: departureTimeHHMM, p: formatTransitName(stopName) }),
      url: '/',
      direto: { paragem: stopId, viagem: tripId, linha: lineCode, hora: saida, emDireto: t('em direto') },
    });
    setAPedir(false);
    if (r === 'ok') setAtivo(lembreteAtivo(tag));
    else if (r === 'sem-permissao') setErro(t('Ativa as notificações nas definições do telemóvel para receberes o aviso.'));
    else if (r === 'sem-suporte') setErro(t('Este telemóvel não suporta avisos com a app fechada.'));
    else setErro(t('Não foi possível agendar o aviso. Tenta outra vez.'));
  };

  return (
    <span className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={(e) => void marcar(e)}
        disabled={aPedir}
        data-teste="aviso-partida-paragem"
        aria-pressed={Boolean(ativo)}
        aria-label={ativo ? t('Cancelar aviso') : t('Avisa-me antes')}
        title={erro || (ativo ? t('Cancelar aviso') : t('Avisa-me antes'))}
        className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center cursor-pointer transition-transform duration-150 active:scale-95 ${ativo ? 'bg-[#FFF1DC] text-[#C2410C]' : erro ? 'text-[#B42318]' : 'text-[var(--d6-ink-soft)]'}`}
      >
        {ativo ? <BellRing className="w-5 h-5 stroke-[2.25]" aria-hidden="true" /> : <Bell className="w-5 h-5 stroke-[2.25]" aria-hidden="true" />}
        <span className="sr-only">{erro || destination}</span>
      </button>
    </span>
  );
}
