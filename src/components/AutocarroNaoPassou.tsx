import React, { useEffect, useState } from 'react';
import { t } from '../i18n';

/** Botão discreto na paragem: o passageiro avisa que um autocarro não passou. */
/** O botão diz o meio de transporte da linha (na CP, «Comboio não passou?»; nos elétricos da Carris e da STCP, «Elétrico…») */
export function rotuloNaoPassou(lineId?: string, codigo?: string): string {
  const feed = String(lineId || '').split(':')[0];
  if (feed === 'cp' || feed === 'fertagus') return 'Comboio não passou?';
  if (/^metro_(porto|lisboa)$/.test(feed)) return 'Metro não passou?';
  if (feed === 'mts' || feed === 'metro_sul_do_tejo' || (feed === 'carris' && /^\d+E$/i.test(String(codigo || ''))) || (feed === 'stcp' && /^(1|18|22)$/.test(String(codigo || '')))) return 'Elétrico não passou?';
  return 'Autocarro não passou?';
}

export const AutocarroNaoPassou: React.FC<{ stopId: string; linha?: string; rotulo?: string }> = ({ stopId, linha, rotulo }) => {
  const [aberto, setAberto] = useState(false);
  const [l, setL] = useState(linha || '');
  const [nota, setNota] = useState('');
  const [estado, setEstado] = useState<'idle' | 'a-enviar' | 'ok' | 'erro'>('idle');
  useEffect(() => { setAberto(false); setL(linha || ''); setNota(''); setEstado('idle'); }, [stopId, linha]);
  if (estado === 'ok') return <p className="mt-3 text-[13px] font-semibold text-[#111111]" data-teste="autocarro-nao-passou-ok">{t('Obrigado, registado.')}</p>;
  if (!aberto) return (
    <button type="button" onClick={() => setAberto(true)} data-teste="autocarro-nao-passou"
      className="mt-3 h-9 px-3 rounded-full bg-[#F4F4F2] text-[#111111] text-[13px] font-semibold active:bg-[#E6E6E3] cursor-pointer">
      {t(rotulo || 'Autocarro não passou?')}
    </button>
  );
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setEstado('a-enviar');
    try {
      const r = await fetch('/api/report-missing', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stop_id: stopId, line: l.trim() || undefined, note: nota.trim() || undefined }),
        signal: AbortSignal.timeout(12000) });
      setEstado(r.ok ? 'ok' : 'erro');
    } catch { setEstado('erro'); }
  };
  const campo = 'w-full h-10 px-3 rounded-[8px] bg-[#F4F4F2] text-[14px] text-[#111111] outline-none';
  return (
    <form onSubmit={enviar} className="mt-3 space-y-2" data-teste="autocarro-nao-passou-form">
      <input value={l} onChange={(e) => setL(e.target.value)} maxLength={40} placeholder={t('Linha')} aria-label={t('Linha')} className={campo} />
      <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} placeholder={t('Nota (opcional)')} aria-label={t('Nota (opcional)')} className={campo} />
      <div className="flex items-center gap-2">
        <button type="submit" disabled={estado === 'a-enviar'} className="h-9 px-4 rounded-full bg-[#111111] text-[#FFFFFF] text-[13px] font-semibold cursor-pointer disabled:opacity-60">{t('Enviar')}</button>
        <button type="button" onClick={() => setAberto(false)} className="h-9 px-3 rounded-full text-[13px] font-semibold text-[#5C5C5C] cursor-pointer">{t('Cancelar')}</button>
      </div>
      {estado === 'erro' && <p className="text-[12px] text-[#5C5C5C]">{t('Não foi possível enviar. Tenta outra vez.')}</p>}
    </form>
  );
};
