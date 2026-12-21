import React from 'react';
import { Bus, Ship, TrainFront, TrainFrontTunnel } from 'lucide-react';
import { chipLegivel } from '../utils/contraste';
import { corDaLinha, type PedidoCorLinha } from '../data/coresOperadores';

export function corLinhaCss(color?: string): string {
  if (!color) return 'var(--d6-pill)';
  const c = color.startsWith('#') ? color : `#${color}`;
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c) ? c : 'var(--d6-pill)';
}

export function corLinhaResolvida(color?: string, pedido?: PedidoCorLinha): string | undefined {
  if (!pedido && !color) return color;
  return corDaLinha({ ...pedido, routeColor: pedido?.routeColor ?? color });
}

function luminanciaHex(hex: string): number {
  const n = hex.replace('#', '');
  const c = n.length === 3 ? n.split('').map((x) => x + x).join('') : n;
  if (!/^[0-9a-fA-F]{6}$/.test(c)) return 0;
  const rgb = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** Cor do código da linha: escurece amarelos/dourados para WCAG AA sobre o cartão tingido claro. */
export function corTextoLinha(color?: string): string {
  const c = corLinhaCss(color);
  if (!c.startsWith('#')) return c;
  return luminanciaHex(c) > 0.45 ? '#6B4E00' : c;
}

/** No tema Escuro o cartão é escuro: o amarelo vivo lê-se, o dourado #6B4E00 não. */
export function corTextoLinhaEscuro(color?: string): string {
  const c = corLinhaCss(color);
  if (!c.startsWith('#')) return c;
  return luminanciaHex(c) > 0.45 ? c : corTextoLinha(c);
}

export function estiloTintaLinha(color?: string, pedido?: PedidoCorLinha): React.CSSProperties {
  const resolvida = corLinhaResolvida(color, pedido);
  return {
    ['--d6-line' as string]: corLinhaCss(resolvida),
    ['--d6-line-text-claro' as string]: corTextoLinha(resolvida),
    ['--d6-line-text-escuro' as string]: corTextoLinhaEscuro(resolvida),
  } as React.CSSProperties;
}

function modoDe(modo?: string): 'Autocarro' | 'Metro' | 'Comboio' | 'Barco' {
  const m = String(modo || '').toLowerCase();
  if (m.includes('metro') || m.includes('subway') || m.includes('tram') || m.includes('mst')) return 'Metro';
  if (m.includes('comboio') || m.includes('train') || m.includes('rail') || m.includes('fertagus') || m.includes('cp')) return 'Comboio';
  if (m.includes('barco') || m.includes('ferry') || m.includes('fluvial') || m.includes('navio')) return 'Barco';
  return 'Autocarro';
}

/** Selo circular Direction 6: fundo da linha + ícone do modo com contraste (escuro nos amarelos). */
export const SeloModoLinha: React.FC<{
  modo?: string;
  color?: string;
  className?: string;
  operatorId?: string;
  operatorName?: string;
  lineCode?: string;
  lineName?: string;
}> = ({ modo, color, className = '', operatorId, operatorName, lineCode, lineName }) => {
  const resolvida = corLinhaResolvida(color, { operatorId, feedId: operatorId, operatorName, lineCode, lineName, routeColor: color });
  const fundoPedido = corLinhaCss(resolvida);
  const legivel = fundoPedido.startsWith('#') ? chipLegivel(fundoPedido) : { fundo: fundoPedido, texto: '#FFFFFF' };
  const m = modoDe(modo);
  const Icone = m === 'Metro' ? TrainFrontTunnel : m === 'Comboio' ? TrainFront : m === 'Barco' ? Ship : Bus;
  return (
    <span
      className={`d6-selo-modo ${className}`}
      style={{ background: legivel.fundo, color: legivel.texto }}
      aria-hidden="true"
    >
      <Icone className="w-[20px] h-[20px] stroke-[2.25]" color={legivel.texto} />
    </span>
  );
};

export function codigoLinhaCurto(number: string): string {
  return String(number || '').replace(/^linha (de |do |da |dos |das )?/i, '') || number;
}
