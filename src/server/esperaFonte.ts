// Descanso de uma fonte em direto que falha: cada falha seguida dobra a espera (até um teto). Um servidor em baixo ou que nos
// recusa não leva um pedido de 8 em 8 segundos: a 29/12/2026 a AGIT (Coimbra) levava 650 pedidos por dia sem responder a nenhum
// e o registo do servidor enchia-se do mesmo aviso.

export interface OpcoesEspera { base?: number; teto?: number; recusa?: number }

export class EsperaFonte {
  private falhas = 0;
  private ate = 0;
  private avisado = -Infinity;
  constructor(private readonly o: OpcoesEspera = {}) {}

  /** Ainda em descanso: não se pede nada */
  descansa(agora = Date.now()): boolean { return agora < this.ate; }

  correu(): void { this.falhas = 0; this.ate = 0; }

  /** Regista a falha e devolve se vale a pena escrevê-la no registo (no máximo uma vez por hora) */
  falhou(erro: unknown, agora = Date.now()): boolean {
    this.falhas++;
    const recusou = /\bHTTP 40[13]\b/.test(String((erro as { message?: string })?.message || erro || ''));
    const base = this.o.base ?? 20_000, teto = this.o.teto ?? 5 * 60_000;
    // 401/403: o operador disse que não. Volta-se a ver mais tarde, sem insistir.
    this.ate = agora + (recusou ? (this.o.recusa ?? 60 * 60_000) : Math.min(teto, base * 2 ** Math.min(this.falhas - 1, 8)));
    if (agora - this.avisado < 60 * 60_000) return false;
    this.avisado = agora;
    return true;
  }

  limpar(): void { this.falhas = 0; this.ate = 0; this.avisado = -Infinity; }
}
