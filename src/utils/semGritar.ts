// Avisos que o operador escreve TODOS EM MAIÚSCULAS («ALTERAÇÃO PERCURSO - OBRAS - R. LUÍS DE CAMÕES») em letra normal:
// «Alteração percurso - obras - R. Luís de Camões». Depois de um tipo de rua as palavras são nomes e levam maiúscula.
const RUA = /^(r|rua|av|avenida|pr|pç|pct|praça|praceta|lg|largo|tv|trav|travessa|al|alameda|est|estr|estrada|calç|calçada|bairro|ponte|túnel|rotunda|rot|zona|lugar|via)\.?$/;
const PEQUENAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'na', 'no', 'ao', 'à', 'com', 'para', 'por']);
const FIM_DO_NOME = /[-–—,;:()/|]$/;
const maiuscula = (p: string) => p.charAt(0).toLocaleUpperCase('pt-PT') + p.slice(1);
const SIGLAS = new Set(['cp', 'stcp', 'unir', 'tub', 'vci', 'ip', 'ic', 'en', 'smtuc', 'mts', 'psp', 'gnr', 'sto']);

export function semGritar(s: string): string {
  const texto = String(s ?? '');
  const letras = texto.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letras.length < 8 || letras !== letras.toLocaleUpperCase('pt-PT')) return texto;
  let nome = false;
  const saida = texto.toLocaleLowerCase('pt-PT').split(' ').map((p) => {
    if (!p) return p;
    const nua = p.replace(/^[("«]+|[)"».,;:]+$/g, '');
    if (/^[-–—/|]$/.test(p)) { nome = false; return p; }
    let r = p;
    if (SIGLAS.has(nua) && nua !== 'sto') r = p.toLocaleUpperCase('pt-PT');
    else if (/^[a-z]{1,2}\d/.test(nua)) r = p.toLocaleUpperCase('pt-PT'); // A4, IC19, EN14
    else if (RUA.test(p.replace(/^[(]/, ''))) { nome = true; return maiuscula(p); }
    else if (nome && !PEQUENAS.has(nua)) r = maiuscula(p);
    if (FIM_DO_NOME.test(p)) nome = false;
    return r;
  }).join(' ');
  return maiuscula(saida);
}
