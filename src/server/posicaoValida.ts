// Regras comuns às posições em direto: Portugal (continente, Açores e Madeira), idade máxima e identificadores da TML.

import { LIMITES_PORTUGAL } from '../utils/caixaVeiculos';

/** Posição com mais de 3 minutos já não descreve onde o veículo está. */
export const IDADE_MAXIMA_POSICAO_S = 180;

export function emPortugal(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= LIMITES_PORTUGAL.sul && lat <= LIMITES_PORTUGAL.norte
    && lon >= LIMITES_PORTUGAL.oeste && lon <= LIMITES_PORTUGAL.leste
    && !(lat === 0 && lon === 0);
}

export function posicaoFresca(epochS: number, agoraS: number, maxIdadeS = IDADE_MAXIMA_POSICAO_S): boolean {
  if (!Number.isFinite(epochS) || epochS <= 0) return false;
  const idade = agoraS - epochS;
  return idade <= maxIdadeS && idade >= -60;
}

/** A TML prefixa códigos com o operador: "[IA2N9]2D" → "2D". */
export function semPrefixoTml(valor: unknown): string {
  return String(valor ?? '').replace(/^\[[^\]]+\]/, '').replace(/\[[^\]]*\]/g, '').trim();
}

export function epochDeTml(v: { created_at?: unknown; received_at?: unknown }, agoraS: number): number {
  const ms = Number(v.created_at || v.received_at || 0);
  if (!Number.isFinite(ms) || ms <= 0) return agoraS;
  return ms > 1e11 ? ms / 1000 : ms;
}

/** Texto escuro em fundos claros (amarelo HF, amarelo Metro Amarela) e branco nos restantes. */
export function tintaSobre(fundo: string): string {
  const hex = fundo.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return '#FFFFFF';
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luma > 0.62 ? '#111111' : '#FFFFFF';
}
