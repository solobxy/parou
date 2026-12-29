// Estado da última leitura de cada fonte de veículos em direto.
// Um zero sem erro nem hora de sucesso não se distingue de «não há autocarros».

export interface EstadoFonteLive {
  id: string;
  veiculos: number;
  ultimo_sucesso: string | null;
  ultimo_erro: string | null;
  ultimo_erro_em: string | null;
}

const estados = new Map<string, EstadoFonteLive>();

function base(id: string): EstadoFonteLive {
  let e = estados.get(id);
  if (!e) {
    e = { id, veiculos: 0, ultimo_sucesso: null, ultimo_erro: null, ultimo_erro_em: null };
    estados.set(id, e);
  }
  return e;
}

export function marcarFonteOk(id: string, veiculos: number): void {
  const e = base(id);
  e.veiculos = veiculos;
  e.ultimo_sucesso = new Date().toISOString();
  e.ultimo_erro = null;
}

export function marcarFonteErro(id: string, erro: unknown): void {
  const e = base(id);
  e.ultimo_erro = String((erro as { message?: string })?.message || erro || 'erro').slice(0, 240);
  e.ultimo_erro_em = new Date().toISOString();
}

export function estadoFontesLive(): EstadoFonteLive[] {
  return [...estados.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function limparEstadoFontesLive(): void {
  estados.clear();
}
