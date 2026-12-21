/** Desvio visual dos pinos no ecrã: cada lado da rua fica no seu sítio geográfico. */

export interface PontoEcra {
  id: string;
  x: number;
  y: number;
  lat: number;
  lon: number;
}

export interface DesvioPino {
  id: string;
  dx: number;
  dy: number;
  metros: number;
}

export function tectoDesvioPx(zoom: number): number {
  if (zoom < 15 || zoom >= 18) return 0;
  if (zoom <= 17) return 15;
  return 15 * (18 - zoom);
}

/** Empurra pares a menos de 28 px, ao longo do vetor geográfico, no máximo `tectoDesvioPx`. */
export function desvioSobrepostos(pontos: PontoEcra[], zoom: number): Map<string, DesvioPino> {
  const tecto = tectoDesvioPx(zoom);
  const acc = new Map<string, { dx: number; dy: number }>();
  for (const p of pontos) acc.set(p.id, { dx: 0, dy: 0 });
  if (tecto <= 0 || pontos.length < 2) {
    return new Map(pontos.map((p) => [p.id, { id: p.id, dx: 0, dy: 0, metros: 0 }]));
  }

  const ordenados = [...pontos].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < ordenados.length; i++) {
    for (let j = i + 1; j < ordenados.length; j++) {
      const a = ordenados[i];
      const b = ordenados[j];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const dist = Math.hypot(vx, vy);
      if (dist >= 28 || dist < 0.01) continue;
      const falta = (28 - dist) / 2;
      const passo = Math.min(tecto, falta);
      const ux = vx / dist;
      const uy = vy / dist;
      const aa = acc.get(a.id)!;
      const bb = acc.get(b.id)!;
      aa.dx -= ux * passo;
      aa.dy -= uy * passo;
      bb.dx += ux * passo;
      bb.dy += uy * passo;
    }
  }

  const saida = new Map<string, DesvioPino>();
  for (const p of pontos) {
    const d = acc.get(p.id)!;
    let mag = Math.hypot(d.dx, d.dy);
    if (mag > tecto && mag > 0) {
      d.dx = (d.dx / mag) * tecto;
      d.dy = (d.dy / mag) * tecto;
      mag = tecto;
    }
    saida.set(p.id, { id: p.id, dx: d.dx, dy: d.dy, metros: mag });
  }
  return saida;
}

export function pinosNoRaio(pontos: PontoEcra[], x: number, y: number, raioPx: number): PontoEcra[] {
  return pontos.filter((p) => Math.hypot(p.x - x, p.y - y) <= raioPx);
}
