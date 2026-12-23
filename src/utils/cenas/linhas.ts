// A linguagem gráfica dos cartazes da PAROU: tudo se desenha com linhas de transporte e paragens, como num mapa de rede.
// Nasce do logótipo (uma linha que acaba num ponto): feixes de linhas paralelas, curvas concêntricas, cor lisa e o ponto da
// paragem. Sem degradês, sem sombras, sem figuras. SVG em texto, 1080×1080. Puro: corre no browser, no servidor e nos testes.
export type P2 = [number, number];
export const r1 = (n: number) => Math.round(n * 10) / 10;

/** Desloca uma linha quebrada para o lado (d > 0: à direita de quem anda), com os cantos em esquadria */
function deslocar(pts: P2[], d: number): P2[] {
  const n = pts.length, dir: P2[] = [];
  for (let i = 0; i < n - 1; i++) { const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1; dir.push([dx / l, dy / l]); }
  return pts.map((q, i) => {
    const a = dir[Math.max(0, i - 1)], b = dir[Math.min(n - 2, i)];
    const nx = -a[1] - b[1], ny = a[0] + b[0], k = 2 / (nx * nx + ny * ny || 1);
    return [q[0] + nx * d * k, q[1] + ny * d * k];
  });
}
/** O traçado com os cantos arredondados (raio certo para as linhas de um feixe ficarem concêntricas) */
function tracado(pts: P2[], raio: number, d = 0): string {
  let s = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1], [x, y] = pts[i], [bx, by] = pts[i + 1];
    const la = Math.hypot(ax - x, ay - y), lb = Math.hypot(bx - x, by - y);
    const u: P2 = [(ax - x) / la, (ay - y) / la], v: P2 = [(bx - x) / lb, (by - y) / lb];
    const cruz = (x - ax) * (by - y) - (y - ay) * (bx - x);
    const ang = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    const r = Math.max(2, raio - Math.sign(cruz) * d);
    const t = Math.min(r / Math.tan(ang / 2), la * 0.5, lb * 0.5), rr = t * Math.tan(ang / 2);
    s += `L${r1(x + u[0] * t)} ${r1(y + u[1] * t)}A${r1(rr)} ${r1(rr)} 0 0 ${cruz > 0 ? 1 : 0} ${r1(x + v[0] * t)} ${r1(y + v[1] * t)}`;
  }
  const f = pts[pts.length - 1];
  return `${s}L${r1(f[0])} ${r1(f[1])}`;
}
export interface OpcoesFeixe { passo?: number; larg?: number; raio?: number; ponta?: 'butt' | 'round'; classe?: string }
/** Feixe de linhas paralelas: uma cor por linha, da esquerda para a direita de quem anda */
export function feixe(pts: P2[], cores: string[], o: OpcoesFeixe = {}): string {
  const { passo = 42, larg = 28, raio = 90, ponta = 'butt', classe = 'linha' } = o;
  return cores.map((cor, i) => {
    const d = (i - (cores.length - 1) / 2) * passo;
    return `<path class="${classe}" pathLength="1" d="${tracado(deslocar(pts, d), raio, d)}" fill="none" stroke="${cor}" stroke-width="${larg}" stroke-linecap="${ponta}"/>`;
  }).join('');
}
/** Uma linha só, com o desenho dado */
export const risco = (d: string, cor: string, larg = 28, ponta: 'butt' | 'round' = 'butt') => `<path class="linha" pathLength="1" d="${d}" fill="none" stroke="${cor}" stroke-width="${larg}" stroke-linecap="${ponta}" stroke-linejoin="round"/>`;
export const cheio = (d: string, cor: string) => `<path d="${d}" fill="${cor}"/>`;
export const disco = (x: number, y: number, r: number, cor: string) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${cor}"/>`;
export const aro = (x: number, y: number, r: number, cor: string, larg = 28) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="none" stroke="${cor}" stroke-width="${larg}"/>`;
export const barra = (x: number, y: number, w: number, h: number, cor: string, rx = 0) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="${rx}" fill="${cor}"/>`;
/** A paragem: disco com miolo (como nos mapas de rede) */
export const paragem = (x: number, y: number, r: number, cor: string, miolo: string) => `<g class="paragem">${disco(x, y, r, cor)}${disco(x, y, r * 0.56, miolo)}</g>`;
/** O ponto da PAROU: onde a linha acaba */
export const ponto = (x: number, y: number, r: number, cor: string) => `<g class="ponto">${disco(x, y, r, cor)}</g>`;
export const polar = (x: number, y: number, r: number, graus: number): P2 => [x + Math.cos((graus * Math.PI) / 180) * r, y + Math.sin((graus * Math.PI) / 180) * r];
export const grupo = (dentro: string, tr: string) => `<g transform="${tr}">${dentro}</g>`;
/** Contornos concêntricos de uma forma: traços cada vez mais finos por cima uns dos outros, da cor e do fundo */
export function concentrico(d: string, larguras: number[], cores: string[], ponta: 'butt' | 'round' = 'round'): string {
  return larguras.map((w, i) => `<path d="${d}" fill="none" stroke="${cores[i % cores.length]}" stroke-width="${w}" stroke-linecap="${ponta}" stroke-linejoin="round"/>`).join('');
}
