// Cores legíveis para o número da linha (chip): o operador escolhe a cor de fundo, nós garantimos
// um contraste mínimo de 4,5:1 (WCAG AA) com o texto, escurecendo ou clareando o fundo só o necessário.
type Rgb = [number, number, number];

function lerRgb(hex?: string): Rgb | null {
  const limpo = String(hex || '').replace(/^#/, '');
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(limpo)) return null;
  const c = limpo.length === 3 ? limpo.split('').map((x) => x + x).join('') : limpo;
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
}
function emHex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function luminancia([r, g, b]: Rgb): number {
  const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const razao = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const LUM_ESCURO = luminancia([17, 17, 17]);

// Alvo 5,5:1 (não só os 4,5 do mínimo): em cores médias (azuis da STCP, vermelhos, roxos) o mínimo lia-se mal ao sol.
// Preto só fica quando chega com folga (≥ 6,5:1: amarelos, verdes-lima, laranja da marca); nas cores médias o texto
// é branco e o fundo escurece um pouco (a mesma cor, uns 15 % mais escura), para a mesma linha ficar igual em todo o lado.
const ALVO = 5.5;
const PRETO_COM_FOLGA = 6;

/**
 * Cor da linha para escrever (número e minutos) sobre o cartão tingido com essa mesma cor: a cor de sempre quando se lê
 * (≥ 4,8:1), senão a mesma escurecida (temas claros) ou clareada (Escuro) só o necessário. Sem isto a linha F do Metro do
 * Porto (laranja) ficava a 2,6:1 e o azul da STCP mal se via no Escuro.
 */
export function textoSobreTinta(corHex: string | undefined, cartaoHex: string, tinta: number): string | null {
  const cor = lerRgb(corHex), cartao = lerRgb(cartaoHex);
  if (!cor || !cartao) return null;
  const fundo = cartao.map((v, i) => v + (cor[i] - v) * tinta) as Rgb;
  const lf = luminancia(fundo);
  const alvo: Rgb = lf < 0.18 ? [255, 255, 255] : [0, 0, 0];
  let atual: Rgb = cor;
  for (let i = 0; i <= 25; i++) {
    atual = cor.map((v, k) => v + (alvo[k] - v) * i * 0.04) as Rgb;
    if (razao(luminancia(atual), lf) >= 4.8) break;
  }
  return emHex(atual);
}

/** Devolve fundo e texto com contraste >= 5,5:1; o fundo só muda se for preciso e muda pouco. */
export function chipLegivel(fundoHex?: string, textoPedido?: string): { fundo: string; texto: string } {
  const fundo = lerRgb(fundoHex);
  if (!fundo) return { fundo: fundoHex || '#111111', texto: textoPedido || '#FFFFFF' };
  const pedido = lerRgb(textoPedido);
  const lf = luminancia(fundo);
  const comBranco = razao(1, lf);
  const comEscuro = razao(LUM_ESCURO, lf);
  const pedidoClaro = pedido ? luminancia(pedido) > 0.5 : false;
  if (pedido && razao(luminancia(pedido), lf) >= (pedidoClaro ? ALVO : PRETO_COM_FOLGA)) return { fundo: emHex(fundo), texto: emHex(pedido) };
  if (comBranco >= ALVO) return { fundo: emHex(fundo), texto: '#FFFFFF' };
  if (comEscuro >= PRETO_COM_FOLGA) return { fundo: emHex(fundo), texto: '#111111' };
  // Nenhum chega com folga: branco por cima e o fundo escurece até 5,5 (cores muito claras ficam com texto escuro e clareiam)
  const branco = comEscuro < 4.5 || lf < 0.4;
  let atual: Rgb = fundo;
  for (let i = 0; i < 60; i++) {
    atual = branco
      ? [atual[0] * 0.97, atual[1] * 0.97, atual[2] * 0.97]
      : [atual[0] + (255 - atual[0]) * 0.05, atual[1] + (255 - atual[1]) * 0.05, atual[2] + (255 - atual[2]) * 0.05];
    const l = luminancia(atual);
    if (razao(branco ? 1 : LUM_ESCURO, l) >= ALVO) break;
  }
  return { fundo: emHex(atual), texto: branco ? '#FFFFFF' : '#111111' };
}
