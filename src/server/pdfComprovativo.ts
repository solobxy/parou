/**
 * PDF simples do comprovativo de atraso, sem bibliotecas extra.
 * Serve o iPhone em modo app (standalone), onde window.print() falha muitas vezes.
 */
import { DateTime } from 'luxon';
import { atrasoPrincipal, fraseComprovativo, horaLisboa, type Comprovativo } from './comprovativoAtraso';

const ZONA = 'Europe/Lisbon';

/** WinAnsi (Windows-1252) para o texto português do comprovativo. */
const WINANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87,
  'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

function winAnsi(texto: string): string {
  let s = '';
  for (const ch of texto) {
    const c = ch.codePointAt(0) || 63;
    if (c === 0x5c || c === 0x28 || c === 0x29) { s += `\\${ch}`; continue; }
    if (c >= 32 && c <= 126) { s += ch; continue; }
    const w = WINANSI[ch] ?? (c <= 255 ? c : 63);
    s += `\\${w.toString(8).padStart(3, '0')}`;
  }
  return s;
}

function partir(texto: string, largura: number): string[] {
  const palavras = texto.replace(/\s+/g, ' ').trim().split(' ');
  const linhas: string[] = [];
  let atual = '';
  for (const p of palavras) {
    const junto = atual ? `${atual} ${p}` : p;
    if (junto.length <= largura) { atual = junto; continue; }
    if (atual) linhas.push(atual);
    atual = p.length > largura ? p.slice(0, largura) : p;
  }
  if (atual) linhas.push(atual);
  return linhas.length ? linhas : [''];
}

function fluxoTexto(c: Comprovativo): string {
  const dia = DateTime.fromSeconds(c.previsto, { zone: ZONA }).setLocale('pt-PT').toFormat("cccc, d 'de' LLLL 'de' yyyy");
  const principal = atrasoPrincipal(c);
  const veredito = principal === null
    ? 'Sem registo do autocarro'
    : principal.min >= 2 ? `+${principal.min} min de atraso`
    : principal.min <= -2 ? `${principal.min} min adiantado`
    : 'À hora prevista';
  const criado = DateTime.fromMillis(c.criado, { zone: ZONA }).toFormat('dd/MM/yyyy HH:mm');
  const blocos: Array<{ t: string; size: number; gap: number }> = [
    { t: 'PAROU  ·  Comprovativo de atraso', size: 11, gap: 18 },
    { t: `Linha ${c.linha}${c.destino ? `  →  ${c.destino}` : ''}`, size: 18, gap: 22 },
    { t: veredito, size: 16, gap: 20 },
    ...partir(fraseComprovativo(c), 78).map((t) => ({ t, size: 11, gap: 14 })),
    { t: '', size: 11, gap: 10 },
    { t: `Dia: ${dia.charAt(0).toUpperCase()}${dia.slice(1)}`, size: 11, gap: 14 },
    { t: `Operador: ${c.operador}`, size: 11, gap: 14 },
    { t: `Paragem: ${c.paragem}`, size: 11, gap: 14 },
    { t: `Hora no horário: ${horaLisboa(c.previsto)}`, size: 11, gap: 14 },
  ];
  if (c.prova.estado === 'passou' && typeof c.prova.passa === 'number') {
    blocos.push({ t: `Passou na paragem: ${horaLisboa(c.prova.passa)}`, size: 11, gap: 14 });
  }
  if (c.saida) {
    blocos.push({ t: `Saída: ${c.saida.nome}`, size: 11, gap: 14 });
    const d = c.prova.estado === 'passou' ? c.prova.destino : c.prova.destino_seguinte;
    if (d?.estado === 'chegou' && typeof d.passa === 'number') {
      blocos.push({ t: `Chegou: ${horaLisboa(d.passa)}`, size: 11, gap: 14 });
    }
  }
  blocos.push(
    { t: '', size: 11, gap: 10 },
    ...partir('Como se sabe: os autocarros enviam a posição em direto e o operador publica-a. A PAROU grava essas posições. Este comprovativo mostra o que fez o autocarro, não quem ia nele, e não é um documento oficial do operador.', 86)
      .map((t) => ({ t, size: 9, gap: 12 })),
    { t: '', size: 11, gap: 8 },
    { t: `Código de verificação ${c.id}  ·  emitido a ${criado}`, size: 10, gap: 13 },
    { t: `Confirmar em parou.pt/comprovativo/${c.id}`, size: 10, gap: 13 },
  );

  let y = 800;
  const ops: string[] = ['BT'];
  for (const b of blocos) {
    ops.push(`/F1 ${b.size} Tf`);
    ops.push(`1 0 0 1 48 ${y} Tm`);
    ops.push(`(${winAnsi(b.t)}) Tj`);
    y -= b.gap;
  }
  ops.push('ET');
  return ops.join('\n');
}

/** Gera o PDF do comprovativo (A4, Helvetica). */
export function pdfDoComprovativo(c: Comprovativo): Buffer {
  const conteudo = fluxoTexto(c);
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(conteudo, 'latin1')} >>\nstream\n${conteudo}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
