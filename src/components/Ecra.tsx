import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Logo } from './Logo';
import { LineChip } from './LineChip';
import { t, LOCALE } from '../i18n';
import { Plane } from 'lucide-react';
import { formatTransitName } from '../utils/transitFormatter';
import { fetchStopDepartures, type ApiStopDeparture } from '../services/transitApi';

// Ecrã de partidas (parou.pt/ecra): as próximas partidas das paragens à volta de um sítio, para uma televisão na receção de um
// hotel, numa clínica, numa escola ou numa câmara. Sem contas nem instalação: abre-se o endereço no browser da televisão.
//   ?p=stcp:CMP1,metro_porto:5726   paragens (até 6)      ?nome=Hotel Exemplo   título      ?fundo=claro   (por omissão, escuro)
// Sem paragens, a página ajuda a montar o endereço.

interface Partida extends ApiStopDeparture { paragem: string; em: number }
const params = () => new URLSearchParams(window.location.search);
const MAX_PARAGENS = 6;
/** Quem está num hotel não sabe o que é «Campanhã»: diz-se primeiro se é metro, comboio ou autocarro */
const localDe = (d: { mode?: string; paragem: string }) => [d.mode ? t(d.mode) : '', formatTransitName(d.paragem)].filter(Boolean).join(' · ');
/** Altura de cada partida, em em: destino e paragem por baixo, com folga (em pé, 6% do ecrã não chegava e as linhas tocavam-se) */
const ALTURA_LINHA = 3.8;
const idsDoEndereco = () => (params().get('p') || '').split(',').map((x) => x.trim()).filter((x) => /^[\w.:|-]{2,80}$/.test(x)).slice(0, MAX_PARAGENS);
const horaLisboa = (ms: number) => new Intl.DateTimeFormat(LOCALE, { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' }).format(ms);

/** Instante da partida pela hora escrita (os minutos que o servidor manda vêm arredondados para baixo) */
export function instanteDaPartida(hhmm: string | undefined, minutos: number, agora: number): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  if (!m) return agora + minutos * 60_000;
  const [h, mi] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(agora).split(':').map(Number);
  let falta = ((Number(m[1]) % 24) * 60 + Number(m[2]) - (h * 60 + mi)) % 1440;
  while (falta < minutos - 720) falta += 1440;
  while (falta > minutos + 720) falta -= 1440;
  return Math.floor(agora / 60_000) * 60_000 + falta * 60_000;
}

export function Ecra() {
  const ids = useMemo(idsDoEndereco, []);
  return ids.length ? <Quadro ids={ids} /> : <Montar />;
}

function Quadro({ ids }: { ids: string[] }) {
  const nome = (params().get('nome') || '').slice(0, 60);
  const claro = params().get('fundo') === 'claro';
  const [porParagem, setPorParagem] = useState<Record<string, { nome: string; lista: Partida[]; em: number }>>({});
  const [agora, setAgora] = useState(() => Date.now());
  const [linhas, setLinhas] = useState(8);
  const corpo = useRef<HTMLDivElement>(null);

  // Uma paragem de cada vez, de 30 em 30 s; uma falha não apaga o que já se sabe
  useEffect(() => {
    let vivo = true;
    const ler = async () => {
      for (const id of ids) {
        try {
          const r = await fetchStopDepartures(id, 12, AbortSignal.timeout(15000));
          if (!vivo) return;
          const em = Date.now();
          setPorParagem((x) => ({ ...x, [id]: { nome: r.stop_name, em, lista: (r.departures || []).map((d) => ({ ...d, paragem: r.stop_name, em: instanteDaPartida(d.actual_time || d.scheduled_time, d.countdown_minutes, em) })) } }));
        } catch { /* fica o que havia; tenta outra vez daqui a pouco */ }
      }
    };
    void ler();
    const a = setInterval(() => void ler(), 30_000), b = setInterval(() => setAgora(Date.now()), 5_000);
    // de madrugada recarrega, para apanhar versões novas sem ninguém tocar na televisão
    const c = setTimeout(() => window.location.reload(), 6 * 3600_000);
    return () => { vivo = false; clearInterval(a); clearInterval(b); clearTimeout(c); };
  }, [ids]);

  // O ecrã não adormece (onde o browser o permite)
  useEffect(() => {
    let trinco: { release(): Promise<void> } | null = null;
    const pedir = () => { if (!document.hidden) (navigator as any).wakeLock?.request('screen').then((x: any) => { trinco = x; }).catch(() => {}); };
    pedir();
    document.addEventListener('visibilitychange', pedir);
    return () => { document.removeEventListener('visibilitychange', pedir); trinco?.release().catch(() => {}); };
  }, []);

  // Quantas linhas cabem, em pé ou deitado
  useEffect(() => {
    const medir = () => { const c = corpo.current; if (c) setLinhas(Math.max(3, Math.floor(c.clientHeight / (ALTURA_LINHA * parseFloat(getComputedStyle(c).fontSize))))); };
    medir();
    // também muda quando o cabeçalho cresce (os nomes das paragens só aparecem depois da primeira leitura)
    const o = new ResizeObserver(medir);
    if (corpo.current) o.observe(corpo.current);
    return () => o.disconnect();
  }, []);

  const dados = Object.values(porParagem);
  const partidas = dados.flatMap((x) => x.lista)
    .filter((d) => d.state !== 'Suprimido' && d.state !== 'Sem dados' && d.em > agora - 30_000)
    .sort((x, y) => x.em - y.em)
    .filter((d, i, l) => l.findIndex((o) => o.line_id === d.line_id && o.destination === d.destination && Math.abs(o.em - d.em) < 60_000) === i)
    .slice(0, linhas);
  const maisAntiga = dados.length ? Math.min(...dados.map((x) => x.em)) : 0;
  const semRede = dados.length > 0 && agora - maisAntiga > 4 * 60_000;
  const nomes = Array.from(new Set(dados.filter((x) => x.lista.length).map((x) => x.nome)));
  const varias = nomes.length > 1;
  const modos = Array.from(new Set(dados.flatMap((x) => x.lista.map((d) => d.mode)).filter(Boolean)));
  const cor = claro ? { fundo: '#FFFFFF', texto: '#111111', suave: '#4A4A4A', risco: '#E2E2DE', aviso: '#B45309' } : { fundo: '#0E0E0F', texto: '#FFFFFF', suave: '#C9C9C6', risco: '#2B2B2E', aviso: '#FFB020' };

  return (
    <main className="fixed inset-0 flex flex-col overflow-hidden cursor-none" style={{ backgroundColor: cor.fundo, color: cor.texto, fontSize: 'clamp(12px, min(2.5vh, 3.6vw), 44px)' }} data-teste="ecra">
      <header className="shrink-0 flex items-center justify-between gap-[1em] px-[1.6em] pt-[1.1em] pb-[.8em]">
        <div className="min-w-0">
          <h1 className="font-extrabold tracking-[-0.03em] leading-tight truncate" style={{ fontSize: '2em' }}>{nome || dados[0]?.nome || t('Partidas')}</h1>
          {varias && <p className="truncate" style={{ color: cor.suave }}>{(modos.length > 1 ? modos.map((m) => t(m)) : nomes.map((n) => formatTransitName(n))).join(' · ')}</p>}
        </div>
        <time className="font-extrabold tabular-nums leading-none tracking-[-0.03em]" style={{ fontSize: '2.8em' }}>{horaLisboa(agora)}</time>
      </header>
      <div ref={corpo} className="flex-1 min-h-0 overflow-hidden px-[1.6em]">
        {partidas.map((d) => {
          const min = Math.max(0, Math.floor((d.em - agora) / 60_000));
          const vivo = d.state === 'Tempo Real';
          // «garantido» circula; nos outros casos o comboio pode não aparecer e quem está à espera tem de o saber
          const greve = !!d.greve && ['sem-servico', 'incerta', 'reduzido'].includes(d.greve.estado);
          return (
            <div key={`${d.line_id}|${d.destination}|${d.scheduled_time}|${d.paragem}`} className="flex items-center gap-[1em] portrait:gap-[.7em] border-t" style={{ borderColor: cor.risco, height: `${ALTURA_LINHA}em` }} data-teste="ecra-partida">
              <span className="shrink-0 origin-left" style={{ width: '4.2em', fontSize: '1em' }}><LineChip number={d.line_code} color={d.color} operatorName={d.operator} lineName={d.line_name} className={`ecra-linha${String(d.line_code || '').replace(/^linha (de |do |da |dos |das )?/i, '').length > 6 ? ' ecra-linha-longa' : ''}`} /></span>
              <span className="flex-1 min-w-0">
                <span className="block truncate font-bold leading-tight text-[1.45em] portrait:text-[1.25em]">{d.destination}{/aeroporto/i.test(d.destination) && <Plane className="inline-block ml-[.4em] align-[-.08em]" style={{ width: '.85em', height: '.85em' }} aria-hidden="true" />}</span>
                {varias && <span className="block truncate leading-tight" style={{ color: cor.suave, fontSize: '.85em' }}>{localDe(d)}</span>}
              </span>
              <span className="shrink-0 text-right leading-none">
                <span className="block font-extrabold tabular-nums tracking-[-0.03em]" style={{ fontSize: '1.7em' }}>{min < 1 ? t('agora') : min < 60 ? `${min} min` : horaLisboa(d.em)}</span>
                <span className="inline-flex items-center gap-[.4em] mt-[.35em]" style={{ color: greve ? cor.aviso : cor.suave, fontWeight: greve ? 700 : undefined, fontSize: '.8em' }}>
                  {vivo && !greve && <span className="inline-block rounded-full bg-[#22C55E]" style={{ width: '.6em', height: '.6em' }} aria-hidden="true" />}{greve ? t('Greve: confirma') : vivo ? t('Tempo real') : t('Horário')}
                </span>
              </span>
            </div>
          );
        })}
        {!partidas.length && <p className="pt-[3em] text-center" style={{ fontSize: '1.4em', color: cor.suave }}>{dados.length ? t('Sem partidas nas próximas horas.') : t('A carregar…')}</p>}
      </div>
      <footer className="shrink-0 flex items-center justify-between gap-[1em] px-[1.6em] py-[.9em] border-t" style={{ borderColor: cor.risco, color: cor.suave }}>
        <span style={{ color: cor.texto }}><Logo size={26} /></span>
        <span className="text-right">{semRede ? t('Sem ligação: última atualização às {h}', { h: horaLisboa(maisAntiga) }) : t('Greves, horários e percursos em parou.pt')}</span>
      </footer>
    </main>
  );
}

interface ParagemEncontrada { id: string; name: string; operators: string[]; modes: string[] }
/** Montar o endereço: procurar paragens, dar um título e copiar */
function Montar() {
  const [q, setQ] = useState('');
  const [achadas, setAchadas] = useState<ParagemEncontrada[]>([]);
  const [escolhidas, setEscolhidas] = useState<ParagemEncontrada[]>([]);
  const [nome, setNome] = useState('');
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    if (q.trim().length < 3) { setAchadas([]); return; }
    const c = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/transit/stops?q=${encodeURIComponent(q.trim())}&limit=20`, { signal: c.signal }).then((r) => r.json()).then((r) => setAchadas(Array.isArray(r?.stops) ? r.stops : [])).catch(() => {});
    }, 350);
    return () => { clearTimeout(id); c.abort(); };
  }, [q]);
  const endereco = escolhidas.length ? `${window.location.origin}/ecra?p=${escolhidas.map((x) => encodeURIComponent(x.id)).join(',')}${nome.trim() ? `&nome=${encodeURIComponent(nome.trim())}` : ''}` : '';
  const campo = 'mt-1 w-full h-12 px-3.5 rounded-[12px] border border-[#D5D5D0] bg-[#FFFFFF] text-[16px] text-[#111111] focus:outline-none focus:border-[#111111]';
  return (
    <main className="min-h-dvh bg-[#F4F4F2] text-[#111111] px-4 py-6" data-teste="ecra-montar">
      <div className="mx-auto max-w-[560px]">
        <Logo size={28} />
        <h1 className="mt-6 text-[28px] font-extrabold leading-tight tracking-[-0.03em]">{t('Ecrã de partidas')}</h1>
        <p className="mt-2 text-[16px] leading-snug text-[#4A4A4A]">{t('Escolhe as paragens perto do teu espaço e abre o endereço numa televisão ou tablet.')}</p>
        <label className="mt-5 block text-[14px] font-bold">{t('Paragens (até {n})', { n: MAX_PARAGENS })}<input className={campo} value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" data-teste="ecra-procurar" /></label>
        {achadas.length > 0 && (
          <ul className="mt-2 rounded-[12px] border border-[#E6E6E3] bg-[#FFFFFF] divide-y divide-[#E6E6E3] max-h-[280px] overflow-y-auto">
            {achadas.filter((a) => !escolhidas.some((e) => e.id === a.id)).map((a) => (
              <li key={a.id}><button type="button" disabled={escolhidas.length >= MAX_PARAGENS} onClick={() => { setEscolhidas((l) => [...l, a]); setCopiado(false); }} className="w-full min-h-[52px] px-3.5 py-2 text-left cursor-pointer disabled:opacity-50">
                <span className="block text-[16px] font-semibold">{a.name}</span><span className="block text-[13px] text-[#4A4A4A]">{(a.operators || []).join(', ')}</span>
              </button></li>
            ))}
          </ul>
        )}
        {escolhidas.length > 0 && (
          <>
            <ul className="mt-3 flex flex-wrap gap-2">
              {escolhidas.map((e) => <li key={e.id}><button type="button" onClick={() => setEscolhidas((l) => l.filter((x) => x.id !== e.id))} aria-label={t('Remover {nome}', { nome: e.name })} className="min-h-[40px] px-3.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[14px] font-semibold cursor-pointer">{e.name} ×</button></li>)}
            </ul>
            <label className="mt-5 block text-[14px] font-bold">{t('Título (o nome do teu espaço)')}<input className={campo} value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></label>
            <a href={endereco} className="mt-5 w-full min-h-[52px] rounded-full bg-[#FF6B1A] text-[#111111] text-[16px] font-extrabold flex items-center justify-center" data-teste="ecra-abrir">{t('Abrir o ecrã')}</a>
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(endereco).then(() => setCopiado(true)).catch(() => {}); }} className="mt-2 w-full min-h-[48px] rounded-full border border-[#D5D5D0] bg-[#FFFFFF] text-[15px] font-bold cursor-pointer">{copiado ? t('Copiado') : t('Copiar o endereço')}</button>
          </>
        )}
      </div>
    </main>
  );
}
