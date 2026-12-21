/** Nome de uma paragem fixada/favorita quando a cópia só trouxe o identificador (ex.: stcp:1al5). */

export interface ParagemComNome {
  id: string;
  name?: string;
  nome?: string;
}

const ID_PARAGEM = /^[a-z0-9._-]+:[a-z0-9._:-]+$/i;

export function idLimpoParagem(id: string): string {
  return String(id || '').replace(/^stop-/, '');
}

/** O texto guardado é só o identificador da paragem, não um nome para mostrar. */
export function pareceIdentificadorParagem(nome: string | undefined, id: string): boolean {
  const n = String(nome || '').trim();
  if (!n) return true;
  const limpo = idLimpoParagem(id);
  const nNorm = n.toLowerCase();
  if (nNorm === limpo.toLowerCase() || nNorm === String(id || '').toLowerCase()) return true;
  return ID_PARAGEM.test(n);
}

function nomeDaLista(id: string, perto: ParagemComNome[] | undefined): string {
  if (!perto?.length) return '';
  const limpo = idLimpoParagem(id);
  const achada = perto.find((s) => {
    const sid = idLimpoParagem(s.id);
    return s.id === id || sid === limpo;
  });
  const nome = String(achada?.name || achada?.nome || '').trim();
  if (nome && !pareceIdentificadorParagem(nome, id)) return nome;
  return '';
}

/**
 * Nome a mostrar para uma paragem fixada. Se a cópia só tiver o id, usa o nome da lista de paragens
 * já carregada; senão um texto limpo, nunca o identificador em bruto.
 */
export function nomeParagemFixada(id: string, nomeGuardado?: string, perto?: ParagemComNome[]): string {
  const guardado = String(nomeGuardado || '').trim();
  if (guardado && !pareceIdentificadorParagem(guardado, id)) return guardado;
  const daLista = nomeDaLista(id, perto);
  if (daLista) return daLista;
  return 'Paragem';
}
