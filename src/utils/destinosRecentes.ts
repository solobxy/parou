// Os últimos locais e moradas escolhidos nas pesquisas («Para onde vais?», «De onde partes?» e nas paragens da viagem), para
// voltar a escolhê-los sem escrever. Ficam só neste telemóvel: não vão para o servidor nem para a cópia dos favoritos.
import { metros } from './geoPercurso';
import type { DestinationSuggestion } from '../types/perto';

const CHAVE = 'parou_destinos_recentes';
const MAX_GUARDADOS = 12;
export const MAX_RECENTES = 8;

const valido = (s: any): s is DestinationSuggestion =>
  Boolean(s && typeof s.title === 'string' && s.title && Number.isFinite(s.latitude) && Number.isFinite(s.longitude));

function ler(): DestinationSuggestion[] {
  try { const v = JSON.parse(localStorage.getItem(CHAVE) || '[]'); return Array.isArray(v) ? v.filter(valido) : []; } catch { return []; }
}
function gravar(l: DestinationSuggestion[]): void {
  try { if (l.length) localStorage.setItem(CHAVE, JSON.stringify(l)); else localStorage.removeItem(CHAVE); } catch { /* sem espaço: fica sem recentes */ }
}
const ponto = (s: DestinationSuggestion) => ({ lat: s.latitude, lon: s.longitude });
/** O mesmo local: o mesmo nome a menos de 60 m (o código interno muda quando as listas são refeitas) */
const mesmo = (a: DestinationSuggestion, b: DestinationSuggestion): boolean =>
  a.title.trim().toLowerCase() === b.title.trim().toLowerCase() && metros(ponto(a), ponto(b)) < 60;

export function registarDestino(s: DestinationSuggestion): void {
  if (!valido(s)) return;
  // a distância é a de quando se escolheu: não se guarda, calcula-se ao mostrar
  const { distanceFromUserMeters: _d, ...limpo } = s;
  gravar([limpo, ...ler().filter((x) => !mesmo(x, s))].slice(0, MAX_GUARDADOS));
}

/** Do mais recente para o mais antigo, com a distância a que estão agora */
/** `fora`: um local que não faz sentido oferecer (em «De onde partes?», o próprio destino) */
export function destinosRecentes(aqui?: { latitude: number; longitude: number } | null, fora?: DestinationSuggestion | null): DestinationSuggestion[] {
  return ler().filter((s) => !fora || !mesmo(s, fora)).slice(0, MAX_RECENTES).map((s) => (aqui
    ? { ...s, distanceFromUserMeters: metros({ lat: aqui.latitude, lon: aqui.longitude }, ponto(s)) }
    : s));
}

export function esquecerDestino(s: DestinationSuggestion): void { gravar(ler().filter((x) => !mesmo(x, s))); }
export function esquecerDestinos(): void { gravar([]); }
