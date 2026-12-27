// Limites por endereço: travam robôs e tentativas de adivinhar palavras-passe.
// Só confia no endereço enviado pelo Caddy (cabeçalho x-forwarded-for) quando o pedido vem da própria
// máquina; ligações diretas não conseguem fingir ser outro endereço.
import type { Request } from 'express';

const registos = new Map<string, number[]>();

// O registo de segurança quer saber quando um limite trava alguém (só chega o início da chave, ver registoSeguranca.ts)
let aoExceder: ((chave: string) => void) | null = null;
export function aoExcederLimite(f: (chave: string) => void) { aoExceder = f; }

/** true = pode continuar; false = passou do limite. Conta sempre este pedido. */
export function dentroDoLimite(chave: string, max: number, janelaMs: number): boolean {
  const agora = Date.now();
  const lista = (registos.get(chave) || []).filter((t) => agora - t < janelaMs);
  lista.push(agora);
  // Só interessa saber se passou do limite: um robô a insistir não pode fazer a lista crescer sem fim na memória
  if (lista.length > max + 1) lista.splice(0, lista.length - max - 1);
  registos.set(chave, lista);
  const dentro = lista.length <= max;
  if (!dentro && aoExceder) { try { aoExceder(chave); } catch { /* o registo nunca trava um pedido */ } }
  return dentro;
}

setInterval(() => {
  const agora = Date.now();
  for (const [k, v] of registos) if (!v.some((t) => agora - t < 24 * 3600_000)) registos.delete(k);
}, 10 * 60_000).unref?.();

export function ipDe(req: Request): string {
  const remoto = req.socket.remoteAddress || '';
  const local = remoto === '127.0.0.1' || remoto === '::1' || remoto === '::ffff:127.0.0.1';
  return redeDe((local ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || remoto);
}

/** Em IPv6 cada casa recebe uma rede /64 inteira (milhões de endereços): os limites contam a rede, não o endereço. */
export function redeDe(ip: string): string {
  if (!ip.includes(':') || /^::ffff:\d+\./i.test(ip) || ip === '::1') return ip;
  const [a, b] = ip.toLowerCase().split('::');
  const esq = a ? a.split(':') : [], dir = b ? b.split(':') : [];
  const todos = b === undefined ? esq : [...esq, ...Array(Math.max(0, 8 - esq.length - dir.length)).fill('0'), ...dir];
  return `${todos.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
