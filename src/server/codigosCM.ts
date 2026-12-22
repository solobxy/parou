/**
 * A Carris Metropolitana põe à frente dos códigos a versão do horário («[BNA17]2039», «[FNANW][A2L1N]4001_0»).
 * Não é parte do número da linha: tira-se logo ao ler a resposta, em todos os sítios que leem a API.
 */
export function semVersaoCM(codigo: unknown): string {
  return String(codigo ?? '').replace(/^(?:\[[^\]]*\]\s*)+/, '').trim();
}
