// Procurar uma linha ou uma paragem e guardá-la. Antes este botão só encontrava operadores e cidades, que não dão partidas.
import React, { useEffect, useRef, useState } from 'react';
import { MapPin, RefreshCw, Star, X } from 'lucide-react';
import { searchAllLines, type ApiLineItem } from '../services/transitApi';
import { getFavoriteLineIds, getFavoriteStopIds, toggleFavoriteLineId, toggleFavoriteStopId } from '../services/pertoApi';
import { formatTransitName } from '../utils/transitFormatter';
import { LineChip } from './LineChip';
import { t } from '../i18n';

interface Paragem { id: string; name: string; lat: number; lon: number; operators?: string[]; modes?: string[] }

export const AdicionarFavorito: React.FC<{ onFechar: () => void }> = ({ onFechar }) => {
  const [texto, setTexto] = useState('');
  const [linhas, setLinhas] = useState<ApiLineItem[]>([]);
  const [paragens, setParagens] = useState<Paragem[]>([]);
  const [estado, setEstado] = useState<'parado' | 'a-procurar' | 'pronto' | 'erro'>('parado');
  const [, redesenhar] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { campo.current?.focus(); }, []);

  useEffect(() => {
    const q = texto.trim();
    if (!q) { setLinhas([]); setParagens([]); setEstado('parado'); return; }
    const ac = new AbortController();
    const espera = setTimeout(async () => {
      setEstado('a-procurar');
      try {
        const [l, p] = await Promise.all([
          searchAllLines(q, undefined, 1, ac.signal).then((r) => r.lines.slice(0, 6)),
          q.length < 3 ? Promise.resolve([] as Paragem[]) : fetch(`/api/transit/stops?q=${encodeURIComponent(q)}`, { signal: ac.signal }).then((r) => (r.ok ? r.json() : { stops: [] })).then((j) => (j.stops || []) as Paragem[]),
        ]);
        if (ac.signal.aborted) return;
        // O mesmo nome no mesmo operador (os dois lados da rua) aparece uma vez
        const vistas = new Set<string>();
        setParagens(p.filter((x) => {
          const k = `${formatTransitName(x.name).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')}|${x.operators?.[0] || ''}`;
          return vistas.has(k) ? false : (vistas.add(k), true);
        }).slice(0, 8));
        setLinhas(l); setEstado('pronto');
      } catch { if (!ac.signal.aborted) setEstado('erro'); }
    }, 300);
    return () => { clearTimeout(espera); ac.abort(); };
  }, [texto]);

  const favLinhas = getFavoriteLineIds(); const favParagens = getFavoriteStopIds();
  const fila = 'w-full min-h-[52px] px-3 py-2 flex items-center gap-3 text-left cursor-pointer hover:bg-[#F4F4F2]';
  const estrela = (sim: boolean) => <Star className={`w-5 h-5 shrink-0 stroke-[2] ${sim ? 'fill-[#111111] text-[#111111]' : 'text-[#5C5C5C]'}`} aria-hidden="true" />;

  return (
    <section className="rounded-[16px] border border-[#E6E6E3] bg-[#FFFFFF] overflow-hidden" data-teste="adicionar-favorito">
      <div className="p-2.5 flex items-center gap-2">
        <input
          ref={campo}
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={t('Linha ou paragem')}
          aria-label={t('Linha ou paragem')}
          className="flex-1 min-w-0 h-11 px-3.5 rounded-full bg-[#F4F4F2] border border-[#E6E6E3] text-[16px] text-[#111111] placeholder-[#5C5C5C]"
        />
        <button type="button" onClick={onFechar} aria-label={t('Fechar')} className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-[#111111] cursor-pointer active:bg-[#F4F4F2]">
          <X className="w-5 h-5 stroke-[2.25]" aria-hidden="true" />
        </button>
      </div>
      {estado === 'a-procurar' && !linhas.length && !paragens.length && <p className="px-4 pb-3 text-[14px] text-[#5C5C5C] flex items-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />{t('A procurar…')}</p>}
      {estado === 'erro' && <p className="px-4 pb-3 text-[14px] text-[#5C5C5C]" role="alert">{t('Não deu para procurar. Verifica a ligação e tenta outra vez.')}</p>}
      {estado === 'pronto' && !linhas.length && !paragens.length && <p className="px-4 pb-3 text-[14px] text-[#5C5C5C]">{t('Nada encontrado com esse nome.')}</p>}
      {(linhas.length > 0 || paragens.length > 0) && (
        <ul className="border-t border-[#E6E6E3] divide-y divide-[#E6E6E3]">
          {linhas.map((l) => {
            const sim = favLinhas.has(l.id);
            return (
              <li key={l.id}>
                <button type="button" aria-pressed={sim} className={fila} onClick={() => { toggleFavoriteLineId(l.id, { name: l.name, code: l.code, color: l.color, operatorId: l.operator_id, operatorName: l.operator }); redesenhar((n) => n + 1); }}>
                  <LineChip number={l.code} color={l.color} operatorId={l.operator_id} operatorName={l.operator} lineName={l.name} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold text-[#111111]">{formatTransitName(l.name)}</span><span className="block truncate text-[13px] text-[#5C5C5C]">{l.operator}</span></span>
                  {estrela(sim)}
                </button>
              </li>
            );
          })}
          {paragens.map((p) => {
            const sim = favParagens.has(p.id);
            return (
              <li key={p.id}>
                <button type="button" aria-pressed={sim} className={fila} onClick={() => { toggleFavoriteStopId(p.id, { name: formatTransitName(p.name), operatorId: p.id.split(':')[0], operatorName: p.operators?.[0], latitude: p.lat, longitude: p.lon, transportMode: p.modes?.[0] as any }); redesenhar((n) => n + 1); }}>
                  <span className="w-8 flex justify-center shrink-0"><MapPin className="w-5 h-5 text-[#111111] stroke-[2]" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold text-[#111111]">{formatTransitName(p.name)}</span><span className="block truncate text-[13px] text-[#5C5C5C]">{[t('Paragem'), p.operators?.[0]].filter(Boolean).join(' · ')}</span></span>
                  {estrela(sim)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
