// Textos das ocorrências nas listas: o título sem o operador entre parênteses à frente (nas listas estreitas só se lia
// «[Carris Metropolitana] Vil…») e o local sem repetir o nome quando o distrito e o concelho são iguais.

const PARTICULAS = /(\s)(De|Da|Do|Das|Dos|E)(?=\s)/g;

/** «Vila Franca De Xira» → «Vila Franca de Xira» */
export function nomeDeLocal(nome: string | undefined | null): string {
  return String(nome ?? '').trim().replace(PARTICULAS, (_, espaco: string, p: string) => espaco + p.toLowerCase());
}

/** «[Carris Metropolitana] Sintra | Alteração» → operador «Carris Metropolitana», título «Sintra | Alteração» */
export function separarTitulo(titulo: string | undefined | null): { operador: string; titulo: string } {
  const texto = String(titulo ?? '').trim();
  const m = texto.match(/^\[([^\]]{2,40})\]\s*(\S.*)$/s);
  return m ? { operador: m[1].trim(), titulo: m[2] } : { operador: '', titulo: texto };
}

/** «Porto · Matosinhos»; só «Porto» quando o concelho tem o nome do distrito. `traduzir` = função das línguas. */
export function localDeOcorrencia(o: { district?: string; concelho?: string }, traduzir: (s: string) => string = (s) => s): string {
  const partes = [nomeDeLocal(o.district), nomeDeLocal(o.concelho)].filter(Boolean);
  return [...new Set(partes)].map((p) => traduzir(p)).join(' · ');
}
