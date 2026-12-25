// =====================================================================================
// PAROU.PT — Estado das 4 linhas do Metro de Lisboa, nas duas moradas oficiais do painel
//
// O painel do site do Metro lê `estado_Linhas.php` (HTML). A 24/12/2026 às 20h40 essa morada passou a responder 500 e a app
// ficou sem estado das linhas mais de um dia, com a outra morada oficial (`getLinhas.php`, JSON) a funcionar. Agora lê-se a
// primeira que responder bem; se uma avariar, a outra segura.
// =====================================================================================
export interface EstadoLinha { nome: string; /** null = circulação normal */ perturbacao: string | null }

export const MORADAS_ESTADO_METRO = [
  'https://app.metrolisboa.pt/status/estado_Linhas.php',
  'https://app.metrolisboa.pt/status/getLinhas.php',
];

const ENTIDADES: Record<string, string> = {
  ccedil: 'ç', Ccedil: 'Ç', atilde: 'ã', Atilde: 'Ã', otilde: 'õ', Otilde: 'Õ', aacute: 'á', Aacute: 'Á', eacute: 'é', Eacute: 'É',
  iacute: 'í', Iacute: 'Í', oacute: 'ó', Oacute: 'Ó', uacute: 'ú', Uacute: 'Ú', acirc: 'â', Acirc: 'Â', ecirc: 'ê', Ecirc: 'Ê',
  ocirc: 'ô', Ocirc: 'Ô', agrave: 'à', Agrave: 'À', nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', ordm: 'º', ordf: 'ª',
};
export function textoDeHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&([a-zA-Z]+);/g, (m, nome) => ENTIDADES[nome] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/** «Ok», «Circulação normal» e o fecho de todas as noites («Serviço encerrado») não são perturbações; um fecho com motivo é. */
function normal(texto: string): boolean {
  return !texto || /^ok$/i.test(texto) || /^circula[cç][aã]o normal\.?$/i.test(texto) || /^(o )?servi[cç]o (est[aá] )?encerrado\.?$/i.test(texto);
}

function doHtml(html: string): EstadoLinha[] {
  const linhas: EstadoLinha[] = [];
  for (const fila of html.split(/<tr[\s>]/i).slice(1)) {
    const nome = /alt="Linha\s+([^"]+)"/i.exec(fila)?.[1]?.trim();
    if (!nome) continue;
    const itens = Array.from(fila.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)).map((m) => textoDeHtml(m[1])).filter(Boolean);
    const bem = /class="[^"]*semperturbacao/i.test(fila) || itens.every(normal);
    linhas.push({ nome, perturbacao: bem ? null : itens.join(' · ').slice(0, 500) });
  }
  return linhas;
}

function doJson(corpo: string): EstadoLinha[] {
  let r: any;
  try { r = JSON.parse(corpo)?.resposta; } catch { return []; }
  if (!r || typeof r !== 'object') return [];
  const linhas: EstadoLinha[] = [];
  for (const nome of ['Amarela', 'Azul', 'Verde', 'Vermelha']) {
    const v = r[nome.toLowerCase()];
    if (typeof v !== 'string') continue;
    const texto = textoDeHtml(v);
    linhas.push({ nome, perturbacao: normal(texto) ? null : texto.slice(0, 500) });
  }
  return linhas;
}

/** Lê qualquer das duas respostas. Só vale com as 4 linhas: uma resposta a meio não pode dar uma linha como normal. */
export function lerEstadoMetro(corpo: string): EstadoLinha[] {
  const linhas = /^\s*\{/.test(corpo) ? doJson(corpo) : doHtml(corpo);
  return linhas.length >= 4 ? linhas : [];
}

export async function estadoDoMetro(pedir: (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>): Promise<EstadoLinha[]> {
  const erros: string[] = [];
  for (const url of MORADAS_ESTADO_METRO) {
    try {
      const res = await pedir(url);
      if (!res.ok) { erros.push(`HTTP ${res.status}`); continue; }
      const linhas = lerEstadoMetro(await res.text());
      if (linhas.length) return linhas;
      erros.push('sem as 4 linhas');
    } catch (e: any) { erros.push(e?.message || 'falhou'); }
  }
  throw new Error(`Painel do Metro de Lisboa: ${erros.join('; ')}`);
}
