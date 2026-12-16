import React, { useEffect, useState } from 'react';
import { t } from '../i18n';

/** Operadores que publicam a passagem em cada paragem (o servidor confirma) */
export function temComprovativo(lineId?: string): boolean {
  const p = String(lineId || '').split(':')[0];
  return p === 'cm' || p === 'cmh' || p === 'carris_metropolitana' || p === 'tub_braga';
}

const ZONA = 'Europe/Lisbon';
function agoraLisboa(): { data: string; s: number } {
  const d = new Date();
  const data = d.toLocaleDateString('en-CA', { timeZone: ZONA });
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const v = (k: string) => Number(partes.find((x) => x.type === k)?.value || 0);
  return { data, s: v('hour') * 3600 + v('minute') * 60 + v('second') };
}
const horaDe = (epoch: number) => new Date(epoch * 1000).toLocaleTimeString('pt-PT', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' });

interface Partida { s: number; hora: string; destino: string }
interface Resultado { id: string; url: string; previsto: number; estado: 'passou' | 'nao_passou'; passa?: number; seguinte?: number }

/**
 * «Chegaste tarde?»: escolhe a partida que perdeste por causa do autocarro e recebe um comprovativo com a hora a que
 * ele passou de facto (posições em direto gravadas pela PAROU). Só partidas de hoje que já deviam ter passado.
 */
export const ComprovativoAtraso: React.FC<{ lineId: string; stopId: string; viagem?: string }> = ({ lineId, stopId, viagem }) => {
  const [aberto, setAberto] = useState(false);
  const [partidas, setPartidas] = useState<Partida[] | null>(null);
  const [estado, setEstado] = useState<'idle' | 'a-carregar' | 'a-calcular' | 'erro'>('idle');
  const [erro, setErro] = useState('');
  const [res, setRes] = useState<Resultado | null>(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => { setAberto(false); setPartidas(null); setEstado('idle'); setErro(''); setRes(null); }, [lineId, stopId, viagem]);

  const abrir = async () => {
    setAberto(true);
    setEstado('a-carregar');
    const { data, s } = agoraLisboa();
    try {
      const q = new URLSearchParams({ paragem: stopId, data });
      if (viagem) q.set('viagem', viagem);
      const r = await fetch(`/api/lines/${encodeURIComponent(lineId)}/dia?${q}`);
      if (!r.ok) throw new Error();
      const j = await r.json();
      const lista: Partida[] = (Array.isArray(j?.partidas) ? j.partidas : []).filter((p: Partida) => p.s <= s && p.s >= s - 12 * 3600);
      setPartidas(j?.previsto ? [] : lista.slice(-8).reverse());
      setEstado('idle');
    } catch { setEstado('erro'); setErro(t('Não foi possível carregar o horário. Tenta outra vez.')); }
  };

  const pedir = async (p: Partida) => {
    setEstado('a-calcular');
    setErro('');
    try {
      const r = await fetch('/api/comprovativo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ linha: lineId, paragem: stopId, viagem, data: agoraLisboa().data, s: p.s }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.ok && j.comprovativo) {
        const c = j.comprovativo;
        setRes({ id: c.id, url: j.url, previsto: c.previsto, estado: c.prova.estado, passa: c.prova.passa, seguinte: c.prova.seguinte?.passa });
        setEstado('idle');
      } else {
        setEstado('erro');
        setErro(j?.semDados ? t('Não há dados em direto suficientes para essa hora.') : t('Não foi possível fazer o comprovativo agora. Tenta outra vez.'));
      }
    } catch { setEstado('erro'); setErro(t('Não foi possível fazer o comprovativo agora. Tenta outra vez.')); }
  };

  const partilhar = async () => {
    if (!res) return;
    const url = `${window.location.origin}${res.url}`;
    try {
      if (navigator.share) { await navigator.share({ title: t('Comprovativo de atraso'), url }); return; }
    } catch { return; }
    try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { window.open(url, '_blank', 'noopener'); }
  };

  if (!aberto) return (
    <button type="button" onClick={abrir} data-teste="comprovativo-abrir"
      className="mt-3 h-9 px-3 rounded-full bg-[#F4F4F2] text-[#111111] text-[13px] font-semibold active:bg-[#E6E6E3] cursor-pointer">
      {t('Comprovativo de atraso')}
    </button>
  );

  if (res) {
    const min = res.estado === 'passou' && res.passa ? Math.round((res.passa - res.previsto) / 60) : null;
    return (
      <div className="mt-3 rounded-[12px] bg-[#F4F4F2] p-3" data-teste="comprovativo-resultado">
        <p className="text-[13px] font-semibold text-[#6B6B6B]">{t('Partida das {h}', { h: horaDe(res.previsto) })}</p>
        <p className="mt-0.5 text-[15px] font-bold text-[#111111]">
          {min === null
            ? t('Sem registo de ter passado')
            : min >= 2 ? t('Passou às {h}, com {n} min de atraso', { h: horaDe(res.passa!), n: String(min) })
            : t('Passou às {h}', { h: horaDe(res.passa!) })}
        </p>
        {min === null && res.seguinte ? <p className="text-[13px] text-[#4A4A4A]">{t('O seguinte passou às {h}.', { h: horaDe(res.seguinte) })}</p> : null}
        <div className="mt-2.5 flex flex-wrap gap-2">
          <a href={res.url} target="_blank" rel="noopener" data-teste="comprovativo-link"
            className="h-9 px-4 inline-flex items-center rounded-full bg-[#111111] text-[#FFFFFF] text-[13px] font-semibold">{t('Abrir comprovativo')}</a>
          <button type="button" onClick={partilhar} className="h-9 px-3 rounded-full bg-[#FFFFFF] text-[#111111] text-[13px] font-semibold cursor-pointer active:bg-[#E6E6E3]">
            {copiado ? t('Ligação copiada') : t('Partilhar')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3" data-teste="comprovativo-escolher">
      <p className="text-[13px] font-semibold text-[#111111]">{t('Que autocarro estavas à espera?')}</p>
      <p className="text-[12px] text-[#6B6B6B]">{t('Mostramos a hora a que passou de facto, com um código para quem precisar de confirmar.')}</p>
      {estado === 'a-carregar' && <p className="mt-2 text-[13px] text-[#6B6B6B]">{t('A carregar…')}</p>}
      {partidas && partidas.length === 0 && estado !== 'a-carregar' && (
        <p className="mt-2 text-[13px] text-[#6B6B6B]">{t('Nenhuma partida desta linha nas últimas 12 horas.')}</p>
      )}
      {partidas && partidas.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {partidas.map((p) => (
            <button key={p.s} type="button" disabled={estado === 'a-calcular'} onClick={() => pedir(p)} data-teste="comprovativo-partida"
              className="h-10 min-w-[64px] px-3 rounded-[10px] bg-[#F4F4F2] text-[#111111] font-condensada text-[17px] font-bold tabular-nums active:bg-[#E6E6E3] cursor-pointer disabled:opacity-50">
              {p.hora}
            </button>
          ))}
        </div>
      )}
      {estado === 'a-calcular' && <p className="mt-2 text-[13px] text-[#6B6B6B]">{t('A procurar nos dados em direto…')}</p>}
      {estado === 'erro' && <p className="mt-2 text-[13px] text-[#6B6B6B]" data-teste="comprovativo-erro">{erro}</p>}
      <button type="button" onClick={() => setAberto(false)} className="mt-2 h-9 px-3 -ml-3 rounded-full text-[13px] font-semibold text-[#6B6B6B] cursor-pointer">{t('Fechar')}</button>
    </div>
  );
};
