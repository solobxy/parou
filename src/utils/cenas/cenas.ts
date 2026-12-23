// Os motivos dos cartazes: cada assunto é uma ideia desenhada só com linhas e paragens (ver linhas.ts).
import { aro, barra, cheio, disco, feixe, grupo, paragem, polar, ponto, r1, risco, type P2 } from './linhas';

export type CenaId =
  | 'greve' | 'normal' | 'desvio' | 'obras' | 'interrupcao' | 'paragem' | 'atraso' | 'horario' | 'reforco' | 'evento' | 'info' | 'acidente' | 'sismo' | 'incendio' | 'feriado'
  | 'chuva' | 'vento' | 'calor' | 'frio' | 'mar' | 'trovoada' | 'nevoeiro' | 'linha-nova'
  | 'natal' | 'vespera' | 'ano-novo' | 'passagem' | 'reis' | 'carnaval' | 'santa' | 'pascoa' | 'abril' | 'maio' | 'antonio' | 'portugal' | 'corpo' | 'joao' | 'madeira' | 'acores' | 'agosto' | 'republica' | 'santos' | 'restauracao' | 'conceicao'
  | 'mapa' | 'telemovel' | 'conversa' | 'medalhas' | 'linguas' | 'temas' | 'rota' | 'ponto' | 'semrede';
/** `numero`: só no Ano Novo (o ano, desenhado como percurso) */
export interface PedidoCena { cena: CenaId; numero?: string }

export interface Paleta { fundo: string; texto: string; a: string; b: string; c: string; ponto: string }
const LARANJA = '#FF6B1A', TINTA = '#111111', PAPEL = '#F4F1EA', BRANCO = '#FFFFFF';
const K = (fundo: string, texto: string, a: string, b = a, c = a, p = LARANJA): Paleta => ({ fundo, texto, a, b, c, ponto: p });
const PALETAS: Record<CenaId, Paleta> = {
  greve: K('#FFC400', TINTA, TINTA, TINTA, '#E0A800', '#E4002B'),
  normal: K('#00875A', BRANCO, BRANCO, '#7FD3B2', '#00694A'),
  desvio: K(LARANJA, TINTA, TINTA, TINTA, '#E0550A', BRANCO),
  obras: K('#FFC400', TINTA, TINTA, TINTA, '#E0A800', LARANJA),
  interrupcao: K('#E4002B', BRANCO, BRANCO, BRANCO, '#B80022', TINTA),
  paragem: K('#E4002B', BRANCO, BRANCO, BRANCO, '#B80022', TINTA),
  atraso: K(TINTA, BRANCO, BRANCO, '#8C8C88', '#3A3A3A'),
  horario: K('#1040C0', BRANCO, BRANCO, '#7F9CF0', '#2C5BE0'),
  reforco: K('#00875A', BRANCO, BRANCO, '#7FD3B2', '#00694A'),
  evento: K('#6A2BD9', BRANCO, BRANCO, '#B99AF5', '#FF8FC0'),
  info: K(PAPEL, TINTA, TINTA, '#8C8C88', '#CFCBC1'),
  acidente: K('#E4002B', BRANCO, BRANCO, BRANCO, '#B80022', TINTA),
  sismo: K('#5B3A29', PAPEL, PAPEL, '#B99C86', '#7D5843'),
  incendio: K('#B3140C', BRANCO, '#FFC400', LARANJA, BRANCO, '#FFC400'),
  feriado: K(PAPEL, TINTA, TINTA, '#B9B4A8', '#1040C0'),
  chuva: K('#17324D', BRANCO, '#7FB6E6', BRANCO, '#3E6C97'),
  vento: K('#CFE0DD', TINTA, '#0E4F4A', '#4E918A', TINTA),
  calor: K(LARANJA, TINTA, '#FFE066', BRANCO, TINTA, '#FFE066'),
  frio: K('#DCEAF7', '#0B2A4A', '#0B2A4A', '#3E7FC1', '#8DB9E3'),
  mar: K('#0B3A53', BRANCO, BRANCO, '#5FB0C9', '#2B7390'),
  trovoada: K('#231942', BRANCO, '#FFD400', BRANCO, '#7A67B5', '#FFD400'),
  nevoeiro: K('#B9C0C6', TINTA, BRANCO, '#8D969E', TINTA),
  'linha-nova': K(PAPEL, TINTA, LARANJA, '#C9C4B8', '#C9C4B8'),
  natal: K('#0E4B37', PAPEL, PAPEL, '#E4002B', '#FFC400', '#FFC400'),
  vespera: K('#C8102E', PAPEL, PAPEL, '#FFC400', '#0E4B37', '#FFC400'),
  'ano-novo': K(TINTA, BRANCO, LARANJA, '#FFC400', '#E9407A', BRANCO),
  passagem: K('#101A4C', BRANCO, '#FFC400', '#FF5C8A', '#5FD0F0', '#FFC400'),
  reis: K('#2B1B5A', BRANCO, '#E4002B', '#1FB47C', '#4C8DFF', '#FFC400'),
  carnaval: K('#FF4F9A', TINTA, '#FFD400', '#2B3FE0', '#00B28A', TINTA),
  santa: K('#3A2A63', PAPEL, PAPEL, '#9D8AC7', '#5C478F', '#FFC400'),
  pascoa: K('#FFD9E3', '#4A1030', '#E9407A', '#FFB000', '#1FA36B', '#4A1030'),
  abril: K(PAPEL, TINTA, '#E4002B', '#E4002B', '#0B7A43', '#E4002B'),
  maio: K('#E4002B', BRANCO, BRANCO, '#FFC400', '#B80022', '#FFC400'),
  antonio: K('#0E4FC4', BRANCO, BRANCO, '#FFC400', '#FF5C5C', '#FFC400'),
  portugal: K('#046A38', BRANCO, '#FFE900', '#FFE900', '#DA291C', '#DA291C'),
  corpo: K('#F6E3B8', '#4A2412', '#D8345F', '#2F7D4F', '#E88A1A', '#4A2412'),
  joao: K('#1B1550', BRANCO, '#FF5C5C', '#FFC400', '#5FD0F0', '#FFC400'),
  madeira: K('#0B7D74', BRANCO, BRANCO, '#7FD9C7', '#FFC400', '#FFC400'),
  acores: K('#1E5FAF', BRANCO, BRANCO, '#7FB4EE', '#2B73CC', '#FFC400'),
  agosto: K('#FFD23F', TINTA, '#0E7FC0', BRANCO, LARANJA, LARANJA),
  republica: K('#0B7A43', BRANCO, BRANCO, '#7FC7A0', '#E4002B', '#E4002B'),
  santos: K('#2A2238', PAPEL, PAPEL, '#FFC400', '#8D7FA8', '#FFC400'),
  restauracao: K('#0F3E8A', BRANCO, BRANCO, '#8DB0EC', '#2D62BD', '#FFC400'),
  conceicao: K('#CFE2F7', '#0B2A5A', '#1E5FBF', '#7FA9DF', BRANCO, '#1E5FBF'),
  mapa: K(PAPEL, TINTA, LARANJA, '#1040C0', '#00875A'),
  telemovel: K(LARANJA, TINTA, TINTA, BRANCO, '#E0550A', BRANCO),
  conversa: K('#00708A', BRANCO, BRANCO, '#FFC400', '#005469', LARANJA),
  medalhas: K('#FFC400', TINTA, TINTA, BRANCO, LARANJA, LARANJA),
  linguas: K(TINTA, BRANCO, LARANJA, '#FFC400', '#4C8DFF', BRANCO),
  temas: K(PAPEL, TINTA, LARANJA, TINTA, '#1040C0', LARANJA),
  rota: K('#00875A', BRANCO, BRANCO, '#FFC400', '#00694A', LARANJA),
  ponto: K(LARANJA, TINTA, TINTA, BRANCO, '#E0550A', BRANCO),
  semrede: K('#D9D5CB', TINTA, TINTA, '#A9A498', TINTA, LARANJA),
};
export const paletaDaCena = (cena: CenaId): Paleta => PALETAS[cena] || PALETAS.info;
export const eCena = (x: unknown): x is CenaId => typeof x === 'string' && Object.prototype.hasOwnProperty.call(PALETAS, x);

/** O pedaço do motivo que se percebe em ponto pequeno (ícone do topo): «x y largura altura» */
export const RECORTES: Partial<Record<CenaId, string>> = {
  vespera: '360 500 680 680', natal: '320 440 760 760', passagem: '460 460 600 600', 'ano-novo': '80 560 460 460', carnaval: '120 540 520 520', pascoa: '420 440 600 600', abril: '400 440 640 640', maio: '420 540 560 560',
  portugal: '370 550 500 500', antonio: '20 560 580 580', joao: '440 470 560 560',
};

const rep = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
/** Algarismos como percursos (caixa 100×160) */
const NUM: Record<string, P2[]> = {
  0: [[50, 0], [100, 0], [100, 160], [0, 160], [0, 0], [50, 0]], 1: [[10, 0], [62, 0], [62, 160]], 2: [[0, 0], [100, 0], [100, 80], [0, 80], [0, 160], [100, 160]],
  3: [[0, 0], [100, 0], [100, 160], [0, 160]], 4: [[0, 0], [0, 88], [100, 88]], 5: [[100, 0], [0, 0], [0, 72], [100, 72], [100, 160], [0, 160]],
  6: [[100, 0], [0, 0], [0, 160], [100, 160], [100, 78], [0, 78]], 7: [[0, 0], [100, 0], [40, 160]], 8: [[50, 78], [0, 78], [0, 0], [100, 0], [100, 160], [0, 160], [0, 78], [100, 78]], 9: [[100, 84], [0, 84], [0, 0], [100, 0], [100, 160], [0, 160]],
};

function desenhar(o: PedidoCena, k: Paleta): string {
  const { a, b, c, fundo } = k;
  const pt = k.ponto;
  switch (o.cena) {
    // ------------------------------------------------------------ transportes
    case 'greve': return rep(5, (i) => risco(`M-20 ${640 + i * 78}H${[610, 610, 610, 610, 610][i]}`, a, 46)).join('') + barra(626, 592, 46, 404, a)
      + rep(5, (i) => risco(`M700 ${640 + i * 78}H${i === 2 ? 860 : 1100}`, c, 46)).join('') + ponto(930, 796, 74, pt);
    case 'normal': return feixe([[-20, 1000], [240, 1000], [520, 720], [1100, 720]], [b, a, b], { passo: 64, larg: 42, raio: 130 }) + paragem(700, 720, 50, fundo, a) + ponto(930, 720, 64, pt);
    case 'desvio': return feixe([[-20, 900], [190, 900], [430, 660], [700, 660], [940, 900], [1100, 900]], [a, a, a, a], { passo: 56, larg: 36, raio: 120 }) + risco('M250 900H880', c, 36) + ponto(565, 900, 70, pt);
    case 'obras': return feixe([[-20, 800], [1100, 800]], [a, a, a, a, a], { passo: 76, larg: 46 }) + `<defs><clipPath id="ob"><rect x="330" y="590" width="420" height="420"/></clipPath></defs>` + barra(306, 590, 468, 420, fundo) + `<g clip-path="url(#ob)">${rep(9, (i) => `<path d="M${-60 + i * 118} 1030l460-460" stroke="${pt}" stroke-width="42" fill="none"/>`).join('')}</g>`;
    case 'interrupcao': return feixe([[-20, 720], [470, 720]], [a, a, a, a], { passo: 72, larg: 44 }) + feixe([[610, 880], [1100, 880]], [a, a, a, a], { passo: 72, larg: 44 }) + ponto(540, 800, 58, pt);
    case 'paragem': return feixe([[-20, 940], [300, 940], [410, 830], [670, 830], [780, 940], [1100, 940]], [a, a, a], { passo: 60, larg: 40, raio: 110 }) + aro(540, 610, 84, a, 36) + risco('M480 670L600 550', a, 36) + ponto(130, 940, 42, pt) + ponto(950, 940, 42, pt);
    case 'atraso': return risco('M-20 1010H640', b, 36) + [250, 194, 138].map((r, i) => aro(700, 760, r, [a, b, c][i], 36)).join('') + risco('M700 760V610', a, 36) + risco('M700 760L820 830', pt, 36) + ponto(700, 760, 40, pt);
    case 'horario': return rep(6, (i) => risco(`M-20 ${590 + i * 84}H1100`, c, 8)).join('') + rep(5, (i) => feixe([[-160 + i * 250, 1010], [80 + i * 250, 758], [150 + i * 250, 758], [320 + i * 250, 590]], [i === 2 ? pt : a], { larg: 30, raio: 40, ponta: 'round' })).join('') + rep(5, (i) => [[80 + i * 250, 758], [320 + i * 250, 590], [-160 + i * 250, 1010]].map(([x, y]) => paragem(x, y, 24, i === 2 ? pt : a, fundo)).join('')).join('');
    case 'reforco': return rep(6, (i) => feixe([[-20, 800 + (i - 2.5) * 20], [240 + Math.abs(i - 2.5) * 6, 800 + (i - 2.5) * 20], [380 + Math.abs(i - 2.5) * 34, 800 + (i - 2.5) * 88], [1100, 800 + (i - 2.5) * 88]], [i === 2 || i === 3 ? a : b], { larg: 44, raio: 60 })).join('') + ponto(860, 756, 54, pt) + rep(6, (i) => (i === 2 ? '' : disco(860, 800 + (i - 2.5) * 88, 15, fundo))).join('');
    case 'evento': return rep(16, (i) => { const g = i * 22.5, r = i % 2 ? 330 : 250, p0 = polar(700, 800, 96, g), p1 = polar(700, 800, r, g); return risco(`M${r1(p0[0])} ${r1(p0[1])}L${r1(p1[0])} ${r1(p1[1])}`, [a, b, c][i % 3], 28, 'round') + disco(p1[0], p1[1], 26, [a, b, c][i % 3]); }).join('') + ponto(700, 800, 60, pt);
    case 'info': return feixe([[-20, 1000], [440, 1000], [440, 760], [640, 760], [640, 1000], [1100, 1000]], [a, b, c], { passo: 58, larg: 38, raio: 80 }) + ponto(540, 610, 62, pt);
    case 'acidente': return [0, 1, 2].map((i) => `<path d="M700 ${560 + i * 76}L${980 - i * 66} ${1020 - i * 38}H${420 + i * 66}Z" fill="none" stroke="${i === 1 ? c : a}" stroke-width="36" stroke-linejoin="round"/>`).join('') + risco('M-20 1020H420', a, 36) + ponto(700, 880, 44, pt);
    case 'sismo': return rep(7, (i) => { const y = 600 + i * 66, h = [40, 90, 170, 230, 170, 90, 40][i]; return feixe([[-20, y], [380, y], [440, y - h * 0.5], [500, y + h * 0.7], [560, y - h], [620, y + h * 0.6], [680, y - h * 0.3], [720, y], [1100, y]], [i === 3 ? pt : i % 2 ? b : a], { larg: 18, raio: 12 }); }).join('');
    case 'incendio': return rep(4, (i) => { const e = 1 - i * 0.25, w = 270 * e, h = 500 * e; return `<path d="M680 ${r1(1010 - h)}Q${r1(680 + w * 0.2)} ${r1(1010 - h * 0.66)} ${r1(680 + w * 0.72)} ${r1(1010 - h * 0.5)}Q${r1(680 + w * 1.15)} ${r1(1010 - h * 0.3)} ${r1(680 + w * 0.86)} 1010H${r1(680 - w * 0.86)}Q${r1(680 - w * 1.15)} ${r1(1010 - h * 0.34)} ${r1(680 - w * 0.5)} ${r1(1010 - h * 0.62)}Q${r1(680 - w * 0.06)} ${r1(1010 - h * 0.74)} 680 ${r1(1010 - h)}Z" fill="${[b, a, fundo, c][i]}"/>`; }).join('') + risco('M-20 1028H1100', c, 36);
    case 'feriado': return risco('M96 820H800', b, 30) + rep(6, (i) => paragem(96 + i * 118, 820, 34, a, fundo)).join('') + disco(900, 820, 150, fundo) + aro(900, 820, 132, c, 30) + ponto(900, 820, 84, pt);
    case 'linha-nova': return feixe([[-20, 640], [460, 640], [820, 1000], [1100, 1000]], [b, b], { passo: 60, larg: 38, raio: 110 }) + feixe([[250, 1100], [250, 900], [510, 640], [1100, 640]], [fundo], { larg: 66, raio: 110 }) + feixe([[250, 1100], [250, 900], [510, 640], [940, 640]], [a], { larg: 42, raio: 110 }) + [[250, 1000], [380, 770], [700, 640]].map(([x, y]) => paragem(x, y, 38, TINTA, fundo)).join('') + ponto(950, 640, 60, pt);

    // ------------------------------------------------------------ tempo
    case 'chuva': return rep(3, (f) => rep(6, (i) => { const x = 210 + i * 216 + f * 72 - 60, y = 540 + f * 150, l = [150, 190, 130][f], cor = [a, b, c][(i + f) % 3]; return risco(`M${x} ${y}L${x - l} ${y + l}`, cor, 28, 'round') + disco(x - l, y + l, 26, cor); }).join('')).join('') + feixe([[-20, 1030], [1100, 1030]], [b, a], { passo: 48, larg: 26 }) + ponto(860, 1030, 46, pt);
    case 'vento': return ([[680, 780, 0, a], [770, 930, 1, b], [860, 560, 1, a], [950, 400, 0, b]] as Array<[number, number, number, string]>).map(([y, x, baixo, cor], i) => risco(i === 3 ? `M-20 ${y}H${x}` : `M-20 ${y}H${x}a66 66 0 1 ${baixo ? 1 : 0} -66 ${baixo ? 66 : -66}`, cor, 34, 'round')).join('') + ponto(930, 1000, 50, pt);
    case 'calor': return [380, 310, 240].map((r, i) => aro(720, 1000, r, [b, a, c][i], 38)).join('') + disco(720, 1000, 180, a) + risco('M-20 1062H1100', c, 38);
    case 'frio': return rep(6, (i) => grupo(risco('M0 -50V-300', a, 30, 'round') + risco('M-74 -262L0 -188L74 -262M-62 -168L0 -106L62 -168', b, 26, 'round') + disco(0, -318, 26, a), `translate(720 800) rotate(${i * 60})`)).join('') + ponto(720, 800, 46, pt);
    case 'mar': return rep(4, (l) => rep(6, (i) => [104, 66, 28].map((r, j) => { const x = i * 216 + (l % 2 ? 108 : 0), y = 760 + l * 100; return `<path d="M${x - r} ${y}a${r} ${r} 0 0 1 ${2 * r} 0" fill="${j === 0 ? fundo : 'none'}" stroke="${[a, b, c][j]}" stroke-width="20"/>`; }).join('')).join('')).join('') + ponto(860, 610, 60, pt);
    case 'trovoada': return feixe([[820, 480], [560, 790], [770, 790], [520, 1100]], [a, b, c], { passo: 58, larg: 38, raio: 8 }) + rep(3, (i) => risco(`M-20 ${660 + i * 58}H${430 - i * 60}`, c, 30)).join('') + rep(3, (i) => risco(`M${930 - i * 10} ${880 + i * 58}H1100`, c, 30)).join('');
    case 'nevoeiro': return rep(8, (i) => risco(`M${[-20, 260, -20, 420, 120, -20, 520, -20][i]} ${570 + i * 64}H${[620, 1100, 860, 1100, 760, 440, 1100, 980][i]}`, i % 3 === 1 ? b : a, 32, 'round')).join('') + ponto(720, 800, 60, pt);

    // ------------------------------------------------------------ festas
    case 'natal': { const n = 5, pts: P2[] = []; for (let i = 0; i < n; i++) { const w = 90 + i * 84, y = 610 + i * 92; pts.push(i % 2 ? [700 + w, y] : [700 - w, y], i % 2 ? [700 - w, y] : [700 + w, y]); }
      return feixe([[700, 540], [700 - 90, 610], ...pts.slice(1)], [a], { larg: 34, raio: 34 }) + risco('M700 978V1100', a, 34) + rep(n, (i) => { const w = 90 + i * 84, y = 610 + i * 92; return [-0.5, 0.42].map((f, j) => paragem(700 + w * f * (i % 2 ? -1 : 1), y, 26, (i + j) % 2 ? c : b, fundo)).join(''); }).join('') + ponto(700, 528, 46, pt); }
    case 'vespera': return `<path d="M400 720H1000V1040H400Z" fill="none" stroke="${a}" stroke-width="40" stroke-linejoin="round"/>` + risco('M-20 1040H400', a, 40) + risco('M700 720V1040', b, 40) + risco('M700 720C600 520 440 560 500 660Q530 720 700 720C870 720 870 720 900 660 960 560 800 520 700 720', b, 36) + ponto(700, 720, 46, pt);
    case 'ano-novo': { const s = (o.numero || '2027').slice(0, 4), e = 1.9; return s.split('').map((d, i) => { const pts = (NUM[d] || NUM[0]).map(([x, y]) => [96 + i * 242 + x * e * 0.86, 690 + y * e] as P2); return feixe(pts, [a, b, c], { passo: 26, larg: 17, raio: 50 }) + (d === '4' ? feixe([[96 + i * 242 + 70 * e * 0.86, 690], [96 + i * 242 + 70 * e * 0.86, 690 + 160 * e]], [a, b, c], { passo: 26, larg: 17 }) : ''); }).join('') + ponto(985, 600, 40, pt); }
    case 'passagem': { const f = (x: number, y: number, r: number, n: number, cores: string[]) => rep(n, (i) => { const g = (i * 360) / n, p0 = polar(x, y, r * 0.3, g), p1 = polar(x, y, i % 2 ? r : r * 0.74, g); return risco(`M${r1(p0[0])} ${r1(p0[1])}L${r1(p1[0])} ${r1(p1[1])}`, cores[i % cores.length], r * 0.085, 'round') + disco(p1[0], p1[1], r * 0.085, cores[i % cores.length]); }).join('') + ponto(x, y, r * 0.15, cores[0]);
      return risco('M760 1100V780', a, 20) + risco('M330 1100V900', b, 20) + f(760, 760, 250, 20, [a, BRANCO]) + f(300, 850, 170, 16, [b, c]); }
    case 'reis': return feixe([[-20, 1040], [380, 1040], [720, 700]], [a, b, c], { passo: 62, larg: 40, raio: 130 }) + rep(8, (i) => { const p0 = polar(780, 640, 60, i * 45), p1 = polar(780, 640, i % 2 ? 130 : 190, i * 45); return risco(`M${r1(p0[0])} ${r1(p0[1])}L${r1(p1[0])} ${r1(p1[1])}`, pt, 26, 'round'); }).join('') + ponto(780, 640, 62, pt);
    case 'carnaval': return risco('M-20 700C160 560 260 640 240 760S60 940 160 1000 420 900 460 760 420 540 560 560 700 760 660 880 640 1060 780 1020 900 820 880 700 940 540 1100 620', a, 44) + risco('M-20 860C120 760 200 820 330 900S500 1080 620 980 640 700 780 640 960 760 1000 880 1040 1000 1100 980', b, 44) + risco('M60 1100C80 980 300 1040 360 940S300 680 420 640 560 840 700 820 880 900 860 1100', c, 44) + [[240, 600], [560, 690], [930, 1000], [90, 780]].map(([x, y]) => ponto(x, y, 28, pt)).join('');
    case 'santa': return feixe([[720, 540], [720, 1100]], [b, a, b], { passo: 56, larg: 36 }) + barra(500, 640, 440, 148, fundo) + feixe([[500, 714], [940, 714]], [b, a, b], { passo: 56, larg: 36 }) + barra(664, 658, 112, 112, fundo) + ponto(720, 714, 50, pt);
    case 'pascoa': { const ovo = 'M720 500C880 500 950 700 950 830A230 230 0 0 1 490 830C490 700 560 500 720 500Z'; return `<defs><clipPath id="ov"><path d="${ovo}"/></clipPath></defs><path d="${ovo}" fill="${BRANCO}"/><g clip-path="url(#ov)">` + rep(3, (i) => feixe([[440, 640 + i * 116], [500, 590 + i * 116], [560, 640 + i * 116], [620, 590 + i * 116], [680, 640 + i * 116], [740, 590 + i * 116], [800, 640 + i * 116], [860, 590 + i * 116], [920, 640 + i * 116], [980, 590 + i * 116]], [[a, b][i % 2]], { larg: 32, raio: 6 })).join('') + rep(6, (i) => disco(530 + i * 78, 680, 17, c) + disco(530 + i * 78, 796, 17, c) + disco(530 + i * 78, 912, 17, c)).join('') + `</g><path d="${ovo}" fill="none" stroke="${k.texto}" stroke-width="34"/>` + risco('M-20 1062H1100', k.texto, 34); }
    case 'abril': return rep(4, (i) => { const r = 270 - i * 66, n = 9 - i, pts: P2[] = []; for (let j = 0; j <= n * 2; j++) pts.push(polar(720, 760, j % 2 ? r : r * 0.83, 180 + (j * 180) / (n * 2))); return `<path d="M${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}" fill="none" stroke="${a}" stroke-width="34" stroke-linejoin="round" stroke-linecap="round"/>`; }).join('') + `<path d="M640 800H800L770 900H670Z" fill="${c}"/>` + risco('M720 890V1100', c, 34) + feixe([[720, 1080], [560, 920]], [c], { larg: 34, ponta: 'round' }) + feixe([[720, 1040], [870, 890]], [c], { larg: 34, ponta: 'round' });
    case 'maio': return rep(9, (i) => { const x = 330 + i * 86, y = 720 - [0, 70, 20, 120, 40, 150, 60, 100, 10][i]; return risco(`M${x} 1100V${y}`, [a, b, a][i % 3], 46, 'round') + disco(x, y - 84, 36, [a, b, a][i % 3]); }).join('') + risco('M-20 1040H300', c, 46);
    case 'antonio': return rep(9, (i) => `<path d="M${i * 124 - 10} 520h104l-52 74Z" fill="${[a, b, c][i % 3]}"/>`).join('') + risco('M-20 514H1100', a, 10) + [0, 1, 2].map((i) => `<path d="M${170 + i * 74} 850Q${430 + i * 10} ${650 + i * 62} ${860 - i * 64} 850Q${430 + i * 10} ${1050 - i * 62} ${170 + i * 74} 850Z" fill="none" stroke="${[a, a, b][i]}" stroke-width="28" stroke-linejoin="round"/>`).join('') + feixe([[190, 850], [60, 730]], [a], { larg: 28, ponta: 'round' }) + feixe([[190, 850], [60, 970]], [a], { larg: 28, ponta: 'round' }) + ponto(790, 830, 24, pt);
    case 'portugal': return barra(620, 480, 480, 620, '#DA291C') + [220, 220].map((r, i) => (i ? '' : aro(620, 800, r, a, 30))).join('') + `<ellipse cx="620" cy="800" rx="92" ry="220" fill="none" stroke="${a}" stroke-width="24"/><ellipse cx="620" cy="800" rx="220" ry="74" fill="none" stroke="${a}" stroke-width="24"/>` + risco('M466 954L774 646', a, 24) + [[620, 800], [560, 860], [680, 740]].map(([x, y]) => ponto(x, y, 26, BRANCO)).join('');
    case 'corpo': { const f = (x: number, y: number, r: number, cor: string, m: string) => rep(8, (i) => { const p1 = polar(x, y, r * 0.62, i * 45); return `<ellipse cx="${r1(p1[0])}" cy="${r1(p1[1])}" rx="${r1(r * 0.4)}" ry="${r1(r * 0.18)}" transform="rotate(${i * 45} ${r1(p1[0])} ${r1(p1[1])})" fill="none" stroke="${cor}" stroke-width="14"/>`; }).join('') + disco(x, y, r * 0.2, m);
      return rep(5, (i) => f(120 + i * 220, 700, 104, [a, c][i % 2], pt)).join('') + rep(6, (i) => f(10 + i * 220, 890, 104, [b, a][i % 2], pt)).join('') + feixe([[-20, 1030], [1100, 1030]], [a, b, c], { passo: 34, larg: 20 }); }
    case 'joao': return `<path d="M720 500C900 500 930 720 800 900H640C510 720 540 500 720 500Z" fill="none" stroke="${a}" stroke-width="34" stroke-linejoin="round"/><path d="M720 500C800 560 800 780 750 900M720 500C640 560 640 780 690 900" fill="none" stroke="${b}" stroke-width="28"/>` + risco('M640 950H800', a, 34) + ponto(720, 1024, 34, pt) + [[180, 640], [330, 780], [120, 900], [980, 620], [1000, 860], [420, 960]].map(([x, y], i) => grupo(risco('M0 -40V40M-40 0H40M-28 -28L28 28M28 -28L-28 28', i % 2 ? c : b, 11, 'round'), `translate(${x} ${y})`)).join('');
    case 'madeira': return [0, 1, 2, 3].map((i) => feixe([[-60 + i * 40, 1020], [300, 660 + i * 92], [440, 800 + i * 76], [720, 520 + i * 118], [1140 - i * 40, 960 + i * 30]], [[a, b, a, b][i]], { larg: 32, raio: 18 })).join('') + barra(0, 1000, 1080, 80, fundo) + risco('M-20 1040H1100', c, 32) + ponto(960, 600, 54, pt);
    case 'acores': { const il: P2[] = [[110, 560], [160, 610], [430, 690], [500, 760], [560, 720], [600, 640], [720, 700], [900, 900], [970, 1010]]; // Corvo, Flores, Faial, Pico, São Jorge, Graciosa, Terceira, São Miguel, Santa Maria
      return `<path d="M${il.map(([x, y]) => `${x} ${y}`).join('L')}" fill="none" stroke="${b}" stroke-width="20" stroke-linejoin="round"/>` + il.map(([x, y], i) => (i === 7 ? ponto(x, y, 52, pt) : paragem(x, y, [20, 26, 28, 36, 30, 24, 34, 0, 28][i], a, fundo))).join('') + rep(3, (i) => risco(`M-20 ${930 + i * 50}H${640 - i * 70}`, c, 22, 'round')).join(''); }
    case 'agosto': return [300, 236].map((r, i) => `<path d="M${720 - r} 830a${r} ${r} 0 0 1 ${2 * r} 0" fill="none" stroke="${[c, c][i]}" stroke-width="34"/>`).join('') + cheio('M540 830a180 180 0 0 1 360 0Z', c) + rep(4, (i) => risco(`M${i % 2 ? -92 : -20} ${880 + i * 58}${rep(9, () => 'q36 -30 72 0t72 0').join('')}`, i % 2 ? b : a, 30)).join('');
    case 'republica': return risco('M400 690L720 530L1040 690', a, 38, 'round') + risco('M390 740H1050', a, 34) + rep(5, (i) => risco(`M${450 + i * 135} 770V1000`, i === 2 ? c : b, 44)).join('') + risco('M-20 1040H1100', a, 38) + ponto(720, 640, 36, pt);
    case 'santos': return [[640, 760, 220], [920, 900, 150]].map(([x, y, r], j) => rep(18, (i) => { const p0 = polar(x, y, r * 0.34, i * 20), p1 = polar(x, y, i % 2 ? r : r * 0.8, i * 20); return risco(`M${r1(p0[0])} ${r1(p0[1])}L${r1(p1[0])} ${r1(p1[1])}`, j ? b : a, r * 0.14, 'round'); }).join('') + ponto(x, y, r * 0.2, pt)).join('') + risco('M640 990V1100M920 1060V1100', c, 28);
    case 'restauracao': return [0, 1, 2].map((i) => `<path d="M${620 + i * 38} 1000L${672 + i * 24} ${600 + i * 40}L720 ${510 + i * 64}L${768 - i * 24} ${600 + i * 40}L${820 - i * 38} 1000" fill="none" stroke="${[a, b, a][i]}" stroke-width="24" stroke-linejoin="round"/>`).join('') + risco('M-20 1040H1100', a, 36) + risco('M540 1000H900', a, 30) + ponto(720, 820, 0, pt);
    case 'conceicao': return rep(12, (i) => { const [x, y] = polar(720, 790, 240, i * 30 - 90); return i === 0 ? ponto(x, y, 38, pt) : paragem(x, y, 28, a, fundo); }).join('') + `<path d="M806 640a164 164 0 1 0 0 300 190 190 0 0 1 0-300Z" fill="${c}"/>` + rep(3, (i) => risco(`M-20 ${880 + i * 60}H${360 - i * 60}`, b, 28, 'round')).join('');

    // ------------------------------------------------------------ novidades da app
    case 'mapa': return feixe([[-20, 700], [300, 700], [640, 1040], [1100, 1040]], [a], { larg: 36, raio: 100 }) + feixe([[180, 1100], [180, 860], [480, 560], [1100, 560]], [b], { larg: 36, raio: 100 }) + feixe([[-20, 960], [560, 960], [860, 660], [860, 470]], [c], { larg: 36, raio: 100 }) + [[180, 960], [260, 700], [560, 960], [860, 560], [720, 560]].map(([x, y]) => paragem(x, y, 36, TINTA, BRANCO)).join('') + ponto(340, 740, 0, pt) + ponto(860, 1040, 52, pt);
    case 'telemovel': return `<rect x="560" y="520" width="330" height="700" rx="58" fill="${b}" stroke="${a}" stroke-width="34"/>` + feixe([[-20, 940], [360, 940], [480, 820], [725, 820]], [a, c], { passo: 56, larg: 36, raio: 90 }) + rep(3, (i) => risco(`M640 ${620 + i * 200}H810`, i === 1 ? b : a, i === 1 ? 0 : 26, 'round')).join('') + ponto(725, 820, 60, LARANJA) + aro(725, 820, 60, a, 18);
    case 'conversa': return `<path d="M170 560H620q50 0 50 50V760q0 50-50 50H330L230 910V810H170q-50 0-50-50V610q0-50 50-50Z" fill="none" stroke="${a}" stroke-width="36" stroke-linejoin="round"/><path d="M560 1000H960q50 0 50-50V790q0-50-50-50H760" fill="none" stroke="${b}" stroke-width="36" stroke-linecap="round"/>` + risco('M560 1000L500 1070', b, 36, 'round') + [270, 395, 520].map((x, i) => ponto(x, 686, 30, i === 2 ? pt : a)).join('');
    case 'medalhas': return feixe([[560, 460], [700, 700]], [a, c], { passo: 58, larg: 40 }) + feixe([[880, 460], [740, 700]], [c, a], { passo: 58, larg: 40 }) + disco(720, 830, 216, fundo) + [196, 140].map((r, i) => aro(720, 830, r, [a, b][i], 36)).join('') + ponto(720, 830, 84, pt) + risco('M-20 830H510', a, 36);
    case 'linguas': { const cs = [LARANJA, '#FFC400', '#4C8DFF', '#1FB47C', '#FF5C8A', '#B08CFF', '#5FD0F0', BRANCO]; return cs.map((cor, i) => feixe([[-20, 560 + i * 66], [160 + (i % 2) * 40, 560 + i * 66], [420, 800 + (i - 3.5) * 32], [620, 800 + (i - 3.5) * 32], [860 - (i % 2) * 40, 560 + (7 - i) * 66], [1100, 560 + (7 - i) * 66]], [cor], { larg: 24, raio: 60 })).join('') + `<rect x="466" y="650" width="108" height="300" rx="54" fill="${BRANCO}"/>` + ponto(520, 800, 34, LARANJA); }
    case 'temas': return [LARANJA, TINTA, '#F0A04B', '#0B46B0', '#A3123A', '#17703F', '#0A8FE0', '#C8102E'].map((cor, i) => feixe([[96 + i * 60, 1100], [96 + i * 60, 940 - i * 6], [330 + i * 60 + 20, 706 - i * 6], [330 + i * 60 + 20, 470]], [cor], { larg: 44, raio: 60 })).join('') + ponto(940, 940, 62, pt);
    case 'rota': return feixe([[140, 990], [140, 800], [360, 580], [560, 580]], [a], { larg: 40, raio: 110 }) + feixe([[560, 580], [700, 580], [920, 800], [920, 960]], [b], { larg: 40, raio: 110 }) + paragem(140, 990, 46, a, fundo) + paragem(560, 580, 56, a, fundo) + ponto(920, 980, 66, pt) + rep(6, (i) => disco(230 + i * 100, 990, 11, a)).join('');
    case 'ponto': return risco('M-20 800H470', a, 44) + ponto(720, 800, 250, pt) + risco('M720 690V910M610 800H830', a, 46) + aro(720, 800, 250, a, 44);
    case 'semrede': return [340, 250, 160].map((r, i) => { const p0 = polar(700, 1010, r, 218), p1 = polar(700, 1010, r, 322); return risco(`M${r1(p0[0])} ${r1(p0[1])}A${r} ${r} 0 0 1 ${r1(p1[0])} ${r1(p1[1])}`, [b, b, a][i], 44, 'round'); }).join('') + ponto(700, 990, 54, pt) + feixe([[930, 600], [470, 1060]], [fundo, a, fundo], { passo: 46, larg: 46, ponta: 'round' });
    default: return '';
  }
}

/** O fundo e o motivo, sem o <svg> à volta */
export function miolo(o: PedidoCena): string {
  const k = paletaDaCena(o.cena);
  return `<rect width="1080" height="1080" fill="${k.fundo}"/>${desenhar(o, k)}`;
}
export const svgDaCena = (o: PedidoCena): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1080" width="1080" height="1080">${miolo(o)}</svg>`;
