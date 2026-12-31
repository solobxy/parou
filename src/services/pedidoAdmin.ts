// Pedidos dos painéis de administração. Quando sai uma versão nova a app leva um a dois minutos a arrancar e um pedido feito nessa altura
// podia ficar sem resposta: o painel dizia «A carregar…» para sempre (31/12/2026). Aqui cada tentativa tem um prazo e repete-se sozinha.
import { cabecalhosAdmin } from '../utils/admin';

export interface OpcoesPedidoAdmin {
  /** Tempo de cada tentativa (ms) */
  prazoMs?: number;
  tentativas?: number;
  /** Pausa entre tentativas (ms) */
  esperaMs?: number;
  /** Chamada quando uma tentativa falhou e vai haver outra (para o ecrã dizer o que se passa) */
  aoRepetir?: (proxima: number) => void;
}

/** A app a arrancar ou o servidor da frente sem resposta dela: vale a pena tentar outra vez */
const PASSAGEIRO = new Set([502, 503, 504, 520, 521, 522, 523, 524]);
export const SERVIDOR_LENTO = 'O servidor não respondeu a tempo. Toca em «Atualizar» daqui a pouco.';

export async function pedirAdmin(url: string, { prazoMs = 15_000, tentativas = 5, esperaMs = 4_000, aoRepetir }: OpcoesPedidoAdmin = {}): Promise<Response> {
  for (let n = 1; ; n++) {
    let r: Response | null = null;
    try {
      r = await fetch(url, { headers: cabecalhosAdmin(), credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(prazoMs) });
      // Lê-se já o corpo, para um corte a meio também contar como falha e repetir
      if (!PASSAGEIRO.has(r.status)) return new Response(await r.text(), { status: r.status, headers: r.headers });
    } catch { r = null; /* sem rede, cortado a meio ou fora do prazo */ }
    if (n >= tentativas) { if (r) return r; throw new Error(SERVIDOR_LENTO); }
    aoRepetir?.(n + 1);
    await new Promise((ok) => setTimeout(ok, esperaMs));
  }
}
