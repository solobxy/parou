import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t, LOCALE } from '../i18n';

/** Operadores que publicam a passagem em cada paragem (o servidor confirma) */
export function temComprovativo(lineId?: string): boolean {
  const p = String(lineId || '').split(':')[0];
  return p === 'cm' || p === 'cmh' || p === 'carris_metropolitana' || p === 'tub_braga';
}

const ZONA = 'Europe/Lisbon';
const DIAS = 7;
/** Os últimos 8 dias (hoje primeiro), em Lisboa */
function ultimosDias(): Array<{ data: string; rotulo: string }> {
  const out: Array<{ data: string; rotulo: string }> = [];
  for (let i = 0; i <= DIAS; i++) {
    const d = new Date(Date.now() - i * 86400_000);
    const data = d.toLocaleDateString('en-CA', { timeZone: ZONA });
    const semana = d.toLocaleDateString(LOCALE, { timeZone: ZONA, weekday: 'short' }).replace(/[.,]/g, '').slice(0, 3);
    const rotulo = i === 0 ? t('Hoje') : i === 1 ? t('Ontem')
      : `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${d.toLocaleDateString('en-GB', { timeZone: ZONA, day: 'numeric' })}`;
    out.push({ data, rotulo });
  }
  return out;
}
const horaDe = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString('pt-PT', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' });

interface Partida { s: number; hora: string; destino: string }
interface Paragem { id: string; nome: string; hora: string }
interface Chegada { estado: string; passa?: number; previsto: number }
interface Resultado {
  url: string; id: string; previsto: number; estado: 'passou' | 'nao_passou'; passa?: number; seguinte?: number;
  saida?: string | null; chegada?: Chegada | null;
}

async function guardarPdf(id: string): Promise<void> {
  const r = await fetch(`/comprovativo/${encodeURIComponent(id)}.pdf`);
  if (!r.ok) throw new Error('pdf');
  const blob = await r.blob();
  const ficheiro = new File([blob], `comprovativo-${id}.pdf`, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [ficheiro] })) {
    await navigator.share({ files: [ficheiro], title: t('Comprovativo de atraso') });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = ficheiro.name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * «Chegaste tarde?»: escolhe o dia, a partida e (se quiseres) onde saíste, e recebe um comprovativo com a hora a que o
 * autocarro passou e chegou de facto (posições em direto gravadas pela PAROU).
 */
export const ComprovativoAtraso: React.FC<{ lineId: string; stopId: string; viagem?: string }> = ({ lineId, stopId, viagem }) => {
  const [aberto, setAberto] = useState(false);
  const [dias] = useState(ultimosDias);
  const [dia, setDia] = useState(0);
  const [partidas, setPartidas] = useState<Partida[] | null>(null);
  const [registadas, setRegistadas] = useState(false);
  const [partida, setPartida] = useState<Partida | null>(null);
  const [paragens, setParagens] = useState<Paragem[] | null>(null);
  const [estado, setEstado] = useState<'idle' | 'a-carregar' | 'a-calcular' | 'erro'>('idle');
  const [erro, setErro] = useState('');
  const [res, setRes] = useState<Resultado | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [pdfErro, setPdfErro] = useState('');
  const listaRef = useRef<HTMLDivElement>(null);
  const estadoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (estado !== 'a-calcular' && estado !== 'erro') return;
    try { estadoRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* browsers antigos */ }
  }, [estado]);
  useEffect(() => { setAberto(false); setDia(0); setPartidas(null); setPartida(null); setParagens(null); setEstado('idle'); setErro(''); setRes(null); setPdfErro(''); }, [lineId, stopId, viagem]);

  const consulta = (extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ linha: lineId, paragem: stopId, data: dias[dia].data, ...extra });
    if (viagem) q.set('viagem', viagem);
    return q.toString();
  };

  useEffect(() => {
    if (!aberto || partida || res) return;
    let vivo = true;
    setEstado('a-carregar'); setPartidas(null); setErro('');
    fetch(`/api/comprovativo/partidas?${consulta()}`, { signal: AbortSignal.timeout(12000) })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { if (vivo) { setPartidas(Array.isArray(j?.partidas) ? j.partidas : []); setRegistadas(Boolean(j?.registadas)); setEstado('idle'); } })
      .catch(() => { if (vivo) { setEstado('erro'); setErro(t('Não foi possível carregar o horário. Tenta outra vez.')); } });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, dia, partida, res]);

  useEffect(() => {
    if (dia === 0 && partidas?.length && listaRef.current) listaRef.current.scrollTop = listaRef.current.scrollHeight;
  }, [partidas, dia]);

  const escolherPartida = async (p: Partida) => {
    setPartida(p); setParagens(null); setEstado('a-carregar'); setErro('');
    try {
      const r = await fetch(`/api/comprovativo/paragens?${consulta({ s: String(p.s), ...(registadas ? { registada: '1' } : {}) })}`, { signal: AbortSignal.timeout(12000) });
      const j = await r.json().catch(() => ({}));
      setParagens(r.ok && Array.isArray(j?.paragens) ? j.paragens : []);
      setEstado('idle');
    } catch { setParagens([]); setEstado('idle'); }
  };

  const pedir = async (saida?: Paragem) => {
    if (!partida) return;
    setEstado('a-calcular'); setErro('');
    try {
      const r = await fetch('/api/comprovativo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ linha: lineId, paragem: stopId, viagem, data: dias[dia].data, s: partida.s, saida: saida?.id }),
        signal: AbortSignal.timeout(12000),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.ok && j.comprovativo) {
        const c = j.comprovativo;
        const pr = c.prova;
        setRes({ url: j.url, id: j.id || c.id, previsto: c.previsto, estado: pr.estado, passa: pr.passa, seguinte: pr.seguinte?.passa,
          saida: c.saida?.nome || null, chegada: pr.estado === 'passou' ? pr.destino : pr.destino_seguinte });
        setEstado('idle');
      } else {
        setEstado('erro');
        setErro(j?.semDados ? (j.erro ? t(j.erro) : t('Não há dados em direto suficientes para essa hora.')) : r.status === 400 && j?.erro ? t(j.erro) : t('Não foi possível fazer o comprovativo agora. Tenta outra vez.'));
      }
    } catch { setEstado('erro'); setErro(t('Não foi possível fazer o comprovativo agora. Tenta outra vez.')); }
  };

  const partilhar = async () => {
    if (!res) return;
    const url = `${window.location.origin}${res.url}`;
    try {
      if (navigator.share) { await navigator.share({ title: t('Comprovativo de atraso'), url }); return; }
    } catch { return; }
    try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { window.location.assign(url); }
  };

  const pdf = async () => {
    if (!res) return;
    setPdfErro('');
    try { await guardarPdf(res.id); }
    catch { setPdfErro(t('Não foi possível guardar o PDF. Tenta outra vez.')); }
  };

  if (!aberto) return (
    <button type="button" onClick={() => setAberto(true)} data-teste="comprovativo-abrir"
      className="mt-3 min-h-11 px-4 rounded-full bg-[#F4F4F2] text-[#111111] text-[15px] font-semibold active:bg-[#E6E6E3] cursor-pointer">
      {t('Comprovativo de atraso')}
    </button>
  );

  const chip = 'min-h-11 min-w-[72px] px-3 rounded-[10px] bg-[#F4F4F2] text-[#111111] font-condensada text-[18px] font-bold tabular-nums active:bg-[#E6E6E3] cursor-pointer disabled:opacity-50';
  const btnSec = 'min-h-11 px-4 rounded-full text-[15px] font-semibold text-[#5C5C5C] cursor-pointer';
  const btnPri = 'min-h-11 px-4 inline-flex items-center justify-center rounded-full bg-[#111111] text-[#FFFFFF] text-[15px] font-semibold cursor-pointer disabled:opacity-50';

  const folha = (
    <div className="fixed inset-0 z-[700]" data-teste="comprovativo-folha">
      <button type="button" tabIndex={-1} aria-hidden="true" className="absolute inset-0 bg-black/35 cursor-default" onClick={() => setAberto(false)} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Comprovativo de atraso')}
        className="absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-[20px] bg-[#FFFFFF] px-4 pt-3 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 mb-2">
          <h2 className="text-[17px] font-bold text-[#111111]">{t('Comprovativo de atraso')}</h2>
          <button type="button" onClick={() => setAberto(false)} className="min-h-11 min-w-11 px-3 rounded-full text-[15px] font-semibold text-[#5C5C5C] cursor-pointer">{t('Fechar')}</button>
        </div>

        {res ? (
          <div data-teste="comprovativo-resultado">
            <p className="text-[15px] font-semibold text-[#5C5C5C]">{t('Partida das {h}', { h: horaDe(res.previsto) })} · {dias[dia].rotulo}</p>
            <p className="mt-1 text-[17px] font-bold text-[#111111]">
              {res.estado !== 'passou' || !res.passa
                ? t('Sem registo de ter passado')
                : Math.round((res.passa - res.previsto) / 60) >= 2
                  ? t('Passou às {h}, com {n} min de atraso', { h: horaDe(res.passa), n: String(Math.round((res.passa - res.previsto) / 60)) })
                  : t('Passou às {h}', { h: horaDe(res.passa) })}
            </p>
            {res.estado !== 'passou' && res.seguinte ? <p className="mt-1 text-[15px] text-[#4A4A4A]">{t('O seguinte passou às {h}.', { h: horaDe(res.seguinte) })}</p> : null}
            {res.saida && (
              <p className="mt-2 text-[15px] text-[#111111]" data-teste="comprovativo-chegada">
                {res.chegada?.estado === 'chegou' && res.chegada.passa
                  ? (Math.round((res.chegada.passa - res.chegada.previsto) / 60) >= 2
                    ? t('Chegou a {p} às {h}: {n} min depois da hora prevista', { p: res.saida, h: horaDe(res.chegada.passa), n: String(Math.round((res.chegada.passa - res.chegada.previsto) / 60)) })
                    : t('Chegou a {p} às {h}', { p: res.saida, h: horaDe(res.chegada.passa) }))
                  : t('Sem registo da chegada a {p}', { p: res.saida })}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={res.url} data-teste="comprovativo-link" className={btnPri}>{t('Abrir comprovativo')}</a>
              <button type="button" onClick={() => void pdf()} data-teste="comprovativo-pdf" className="min-h-11 px-4 rounded-full bg-[#F4F4F2] text-[#111111] text-[15px] font-semibold cursor-pointer active:bg-[#E6E6E3]">
                {t('Guardar PDF')}
              </button>
              <button type="button" onClick={() => void partilhar()} className="min-h-11 px-4 rounded-full bg-[#FFFFFF] border border-[#E6E6E3] text-[#111111] text-[15px] font-semibold cursor-pointer active:bg-[#E6E6E3]">
                {copiado ? t('Ligação copiada') : t('Partilhar')}
              </button>
            </div>
            {pdfErro && <p className="mt-2 text-[15px] font-semibold text-[#111111]">{pdfErro}</p>}
          </div>
        ) : partida ? (
          <div data-teste="comprovativo-saida">
            <p className="text-[16px] font-semibold text-[#111111]">{t('Onde saíste?')} <span className="font-normal text-[#5C5C5C]">· {partida.hora}</span></p>
            <p className="mt-1 text-[15px] text-[#5C5C5C]">{t('Para mostrar também a que horas chegaste.')}</p>
            <button type="button" disabled={estado === 'a-calcular'} onClick={() => pedir()} data-teste="comprovativo-sem-saida" className={`mt-3 ${btnPri}`}>
              {t('Só a paragem onde esperei')}
            </button>
            {estado === 'a-carregar' && <p className="mt-3 text-[15px] text-[#5C5C5C]">{t('A carregar…')}</p>}
            <div aria-live="polite" ref={estadoRef} className="scroll-mt-2">
              {estado === 'a-calcular' && <p className="mt-3 text-[15px] text-[#5C5C5C]">{t('A procurar nos dados em direto…')}</p>}
              {estado === 'erro' && <p className="mt-3 text-[15px] font-semibold text-[#111111]" data-teste="comprovativo-erro">{erro}</p>}
            </div>
            {paragens && paragens.length > 0 && (
              <ul className="mt-3 rounded-[10px] bg-[#F4F4F2]">
                {paragens.map((x) => (
                  <li key={x.id}>
                    <button type="button" disabled={estado === 'a-calcular'} onClick={() => pedir(x)} data-teste="comprovativo-paragem-saida"
                      className="w-full min-h-[44px] px-3 py-2.5 flex items-center justify-between gap-3 text-left text-[16px] text-[#111111] active:bg-[#E6E6E3] cursor-pointer disabled:opacity-50">
                      <span className="min-w-0">{x.nome}</span>
                      {x.hora && <span className="shrink-0 font-condensada text-[16px] font-semibold tabular-nums text-[#5C5C5C]">{x.hora}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2 mt-2">
              <button type="button" onClick={() => { setPartida(null); setEstado('idle'); setErro(''); }} className={btnSec}>{t('Voltar')}</button>
            </div>
          </div>
        ) : (
          <div data-teste="comprovativo-escolher">
            <p className="text-[16px] font-semibold text-[#111111]">{t('Que autocarro estavas à espera?')}</p>
            <p className="mt-1 text-[15px] text-[#5C5C5C]">{t('Mostramos a hora a que passou de facto, com um código para quem precisar de confirmar.')}</p>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label={t('Dia')}>
              {dias.map((d, i) => (
                <button key={d.data} type="button" role="tab" aria-selected={i === dia} onClick={() => setDia(i)} data-teste="comprovativo-dia"
                  className={`shrink-0 min-h-11 px-3.5 rounded-full text-[15px] font-semibold cursor-pointer ${i === dia ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F2] text-[#111111] active:bg-[#E6E6E3]'}`}>
                  {d.rotulo}
                </button>
              ))}
            </div>
            {estado === 'a-carregar' && <p className="mt-3 text-[15px] text-[#5C5C5C]">{t('A carregar…')}</p>}
            {registadas && partidas && partidas.length > 0 && estado !== 'a-carregar' && (
              <p className="mt-3 text-[15px] text-[#5C5C5C]" data-teste="comprovativo-registadas">{t('O horário desse dia já não está na PAROU: mostramos os autocarros que ficaram registados.')}</p>
            )}
            {partidas && partidas.length === 0 && estado !== 'a-carregar' && (
              <p className="mt-3 text-[15px] text-[#5C5C5C]">{dia === 0 ? t('Hoje ainda não chegou a hora de nenhuma partida desta linha.') : registadas ? t('O horário desse dia já não está na PAROU e não ficou nenhum autocarro desta linha registado: não dá para fazer o comprovativo desse dia.') : t('Nenhuma partida desta linha nesse dia.')}</p>
            )}
            {partidas && partidas.length > 0 && (
              <div ref={listaRef} className="mt-3 flex flex-wrap gap-2 content-start">
                {partidas.map((p) => (
                  <button key={p.s} type="button" onClick={() => escolherPartida(p)} data-teste="comprovativo-partida" className={chip}>
                    {p.hora}
                  </button>
                ))}
              </div>
            )}
            {estado === 'erro' && <p className="mt-3 text-[15px] text-[#5C5C5C]" data-teste="comprovativo-erro">{erro}</p>}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(folha, document.body);
};
