import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { t } from '../i18n';
import { BotaoFechar } from './BotaoFechar';
import { descodificarPolilinha } from '../utils/caminho';
import { pontoEm, prepararCaminho, type Caminho } from '../utils/trajetoNoCaminho';
import { rodarPeloCaminhoMaisCurto } from '../utils/trajetoVeiculo';
import { ondeVai, temposDoMetro, type OndeVai, type TemposMetro } from '../utils/posicaoMetro';
import type { PadraoMetro, RespostaMetroNoMapa } from '../types/metroNoMapa';

// O Metro do Porto a andar no mapa, pelo horário (o operador não publica a posição dos veículos). Cada metro anda sobre os carris, para
// nas estações e sai ao minuto marcado (utils/posicaoMetro.ts). É um quadrado, e não uma bola como os autocarros com GPS, e o cartão
// diz que a posição é calculada. Com greve ou perturbação o servidor não manda metros dessas linhas.

/** Zona do metro (graus): fora dela não se pede nada */
const ZONA = L.latLngBounds([41.05, -8.80], [41.41, -8.49]);
const ZOOM_MINIMO = 11;
const RENOVAR_MS = 90_000;
const REPETIR_MS = 30_000;
/** Os dois sentidos andam nos mesmos carris do desenho: cada um chega-se para a sua direita */
const LADO_PX = 7;

const escapar = (s: string) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

interface Padrao extends PadraoMetro { c: Caminho }
interface Metro {
  id: string;
  p: Padrao;
  /** hora do servidor (s) em cada estação, como no horário */
  h: number[];
  tempos: TemposMetro;
  marker: L.Marker | null;
  pino: HTMLElement | null;
  seta: HTMLElement | null;
  rumo: number | null;
}
export interface MetroTocado { linha: string; destino: string; estacao: string; hora: number; parado: boolean; cor: string; tinta: string }

const icone = (p: Padrao): L.DivIcon => L.divIcon({
  className: 'parou-bus-icone',
  html: `<div class="bus-pin bus-pin--metro" style="--bus-fundo:${escapar(p.cor)};--bus-texto:${escapar(p.tinta)}"><i class="bus-pin__seta bus-pin__seta--oculta"></i><span class="bus-pin__num">${escapar(p.linha)}</span></div>`,
  iconSize: [48, 48],
  iconAnchor: [24, 24],
});

interface Props {
  mapa: L.Map | null;
  /** Percurso aberto: só os metros desta linha ('F'). null = todos; '' = nenhum (percurso de outro operador, a bordo…) */
  linha: string | null;
  aoTocar: (m: MetroTocado | null) => void;
}

export function MetroNoMapa({ mapa, linha, aoTocar }: Props) {
  const tocarRef = useRef(aoTocar);
  tocarRef.current = aoTocar;
  useEffect(() => {
    if (!mapa || linha === '') return;
    const metros = new Map<string, Metro>();
    const grupo = L.layerGroup().addTo(mapa);
    let ativo = true, quadro: number | null = null, espera: ReturnType<typeof setTimeout> | null = null, pedido: AbortController | null = null;
    let relogio: { servidor: number; em: number } | null = null, ultimoPedido = 0, ultimo = 0, aAmpliar = false, tocado: string | null = null, ultimoCartao = 0;
    const agora = () => (relogio ? relogio.servidor + (performance.now() - relogio.em) / 1000 : 0);
    const naZona = () => mapa.getZoom() >= ZOOM_MINIMO && mapa.getBounds().intersects(ZONA);
    const quer = (l: string) => linha === null || l === linha || (linha === 'A' && l === 'F') || (linha === 'B' && l.toUpperCase() === 'BX');

    const cartao = (m: Metro, o: OndeVai) => tocarRef.current({ linha: m.p.linha, destino: m.p.destino, estacao: m.p.estacoes[o.proxima], hora: m.h[o.proxima], parado: o.parado, cor: m.p.cor, tinta: m.p.tinta });
    const tirar = (m: Metro) => { m.marker?.remove(); m.marker = null; m.pino = null; m.seta = null; m.rumo = null; };

    const mostrar = (m: Metro, ts: number, visivel: L.LatLngBounds) => {
      const o = ondeVai(m.tempos, m.p.metros, agora());
      if (!o) { if (m.marker) tirar(m); if (tocado === m.id) { tocado = null; tocarRef.current(null); } return; }
      const p = pontoEm(m.p.c, o.s);
      if (!visivel.contains([p.lat, p.lon])) { if (m.marker) tirar(m); return; }
      if (!m.marker) {
        m.marker = L.marker([p.lat, p.lon], { icon: icone(m.p), zIndexOffset: 700, keyboard: true, title: `${t('Metro')} ${m.p.linha} · ${m.p.destino}` });
        m.marker.on('click', () => { const q = ondeVai(m.tempos, m.p.metros, agora()); if (q) { tocado = m.id; cartao(m, q); } });
        m.marker.addTo(grupo);
        const el = m.marker.getElement();
        m.pino = el?.querySelector('.bus-pin') ?? null;
        m.seta = el?.querySelector('.bus-pin__seta') ?? null;
      } else m.marker.setLatLng([p.lat, p.lon]);
      if (m.pino) {
        const a = (p.rumo * Math.PI) / 180, pt = mapa.latLngToLayerPoint([p.lat, p.lon]);
        const fx = pt.x - Math.round(pt.x) + LADO_PX * Math.cos(a), fy = pt.y - Math.round(pt.y) + LADO_PX * Math.sin(a);
        m.pino.style.transform = `translate(${fx.toFixed(1)}px, ${fy.toFixed(1)}px)`;
      }
      if (m.seta) {
        const novo = m.rumo === null ? p.rumo : rodarPeloCaminhoMaisCurto(m.rumo, p.rumo);
        if (m.rumo === null) { m.seta.style.transform = `rotate(${Math.round(novo)}deg)`; m.seta.classList.remove('bus-pin__seta--oculta'); m.rumo = novo; }
        else if (Math.abs(novo - m.rumo) >= 3) { m.seta.style.transform = `rotate(${Math.round(novo)}deg)`; m.rumo = novo; }
      }
      if (tocado === m.id && ts - ultimoCartao > 1000) { ultimoCartao = ts; cartao(m, o); }
    };

    const passo = (ts: number) => {
      quadro = requestAnimationFrame(passo);
      const z = mapa.getZoom();
      if (!relogio || aAmpliar || document.visibilityState === 'hidden' || ts - ultimo < (z >= 15 ? 33 : z >= 13 ? 66 : 200)) return;
      ultimo = ts;
      if (z < ZOOM_MINIMO) { metros.forEach((m) => { if (m.marker) tirar(m); }); return; }
      const visivel = mapa.getBounds().pad(0.2);
      metros.forEach((m) => mostrar(m, ts, visivel));
    };

    const receber = (r: RespostaMetroNoMapa) => {
      relogio = { servidor: r.agora, em: performance.now() };
      const padroes = r.padroes.map((p) => { const c = prepararCaminho(descodificarPolilinha(p.caminho)); return c ? { ...p, c } : null; });
      const ids = new Set<string>();
      for (const x of r.metros) {
        const p = padroes[x.p];
        if (!p || !quer(p.linha)) continue;
        ids.add(x.id);
        const h = x.h.map((s) => s + r.base);
        const ja = metros.get(x.id);
        if (ja) { ja.h = h; ja.tempos = temposDoMetro(h); ja.p = p; } else metros.set(x.id, { id: x.id, p, h, tempos: temposDoMetro(h), marker: null, pino: null, seta: null, rumo: null });
      }
      metros.forEach((m, id) => { if (!ids.has(id)) { tirar(m); metros.delete(id); if (tocado === id) { tocado = null; tocarRef.current(null); } } });
    };

    const carregar = async () => {
      if (espera) { clearTimeout(espera); espera = null; }
      if (!ativo) return;
      if (document.visibilityState === 'hidden' || !naZona()) return; // volta a pedir quando o mapa lá chegar ou a app voltar
      pedido?.abort();
      const este = (pedido = new AbortController());
      ultimoPedido = Date.now();
      let depois = RENOVAR_MS;
      try {
        const res = await fetch('/api/transit/metro-no-mapa', { signal: este.signal });
        if (!res.ok) throw new Error(String(res.status));
        const r = (await res.json()) as RespostaMetroNoMapa;
        if (ativo && !este.signal.aborted) receber(r);
      } catch { depois = REPETIR_MS; }
      if (ativo && !este.signal.aborted) espera = setTimeout(carregar, depois);
    };
    const seForPreciso = () => { if (naZona() && Date.now() - ultimoPedido > (metros.size ? RENOVAR_MS : REPETIR_MS)) carregar(); };
    const aoVoltar = () => { if (document.visibilityState === 'visible') seForPreciso(); };
    const comeca = () => { aAmpliar = true; };
    const acaba = () => { aAmpliar = false; ultimo = 0; };
    const fora = () => { if (tocado) { tocado = null; tocarRef.current(null); } };
    mapa.on('moveend', seForPreciso); mapa.on('zoomanim', comeca); mapa.on('zoomend', acaba); mapa.on('click', fora);
    document.addEventListener('visibilitychange', aoVoltar);
    quadro = requestAnimationFrame(passo);
    seForPreciso();
    return () => {
      ativo = false;
      pedido?.abort();
      if (espera) clearTimeout(espera);
      if (quadro !== null) cancelAnimationFrame(quadro);
      mapa.off('moveend', seForPreciso); mapa.off('zoomanim', comeca); mapa.off('zoomend', acaba); mapa.off('click', fora);
      document.removeEventListener('visibilitychange', aoVoltar);
      if (tocado) tocarRef.current(null);
      grupo.remove();
      metros.clear();
    };
  }, [mapa, linha]);
  return null;
}

const horas = (s: number) => new Date(s * 1000).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });

/** Tocaste num metro no mapa */
export function CartaoMetro({ metro, aoFechar }: { metro: MetroTocado; aoFechar: () => void }) {
  return (
    <div
      role="group"
      aria-label={`${t('Metro')} ${metro.linha}, ${metro.destino}`}
      data-teste="cartao-metro"
      className="absolute z-30 left-2 right-2 bottom-2 lg:left-4 lg:right-auto lg:bottom-4 lg:w-[380px] rounded-[16px] bg-[#FFFFFF] shadow-[0_8px_28px_rgba(17,17,17,0.22)] border border-[#E6E6E3] pl-3.5 pr-1.5 py-2.5 flex items-start gap-2.5"
    >
      <span className="shrink-0 min-w-8 h-8 px-1.5 rounded-[8px] inline-flex items-center justify-center font-condensada text-[18px] font-bold leading-none" style={{ background: metro.cor, color: metro.tinta }}>{metro.linha}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-bold text-[#111111] leading-tight truncate">{metro.destino}</div>
        <div className="text-[14px] text-[#111111] leading-snug mt-0.5 tabular-nums">
          {metro.parado ? t('Na estação {e}', { e: metro.estacao }) : t('Próxima estação: {e}, às {h}', { e: metro.estacao, h: horas(metro.hora) })}
        </div>
        <div className="text-[12px] text-[#5C5C5C] leading-snug mt-0.5">{t('Posição calculada pelo horário, sem GPS.')}</div>
      </div>
      <BotaoFechar onClick={aoFechar} teste="cartao-metro-fechar" />
    </div>
  );
}
