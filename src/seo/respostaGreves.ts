// =====================================================================================
// Resposta direta no topo de /greves: «Há greve hoje?» numa frase, a partir das greves dos operadores.
// Quem chega do ChatGPT em inglês entra sobretudo em /en/greves (estatísticas privadas, nov.–dez. 2026):
// a primeira coisa que lê tem de ser a resposta. Nunca inventa: só usa o estado de cada operador.
// Puro, para ser testado sozinho.
// =====================================================================================

export type Lingua = 'pt' | 'en' | 'de' | 'fr';
export interface EstadoOperador { nome: string; estado: 'ativa' | 'anunciada' | 'noticias' | 'nenhuma' | 'incerta'; dias: string }

function juntar(xs: string[], e: string): string {
  return xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} ${e} ${xs[xs.length - 1]}`;
}

/** Texto simples (sem HTML); vazio quando não há confirmação (a página já diz que não foi possível confirmar) */
export function respostaGreves(ops: EstadoOperador[], lingua: Lingua, hora: string, completo: boolean): string {
  const E = { pt: 'e', en: 'and', de: 'und', fr: 'et' }[lingua];
  const com = (o: EstadoOperador) => (o.dias ? `${o.nome} (${o.dias})` : o.nome);
  const ativas = ops.filter((o) => o.estado === 'ativa').map(com);
  const anunciadas = ops.filter((o) => o.estado === 'anunciada').map(com);
  const noticias = ops.filter((o) => o.estado === 'noticias').map((o) => o.nome);
  if (!ativas.length && !anunciadas.length && !noticias.length && !completo) return '';
  const partes: string[] = [];
  if (ativas.length) {
    partes.push({
      pt: `Sim: há greve a decorrer hoje em ${juntar(ativas, E)}.`,
      en: `Yes: there is a strike under way today at ${juntar(ativas, E)}.`,
      de: `Ja: Heute wird bei ${juntar(ativas, E)} gestreikt.`,
      fr: `Oui : une grève est en cours aujourd'hui à ${juntar(ativas, E)}.`,
    }[lingua]);
  } else {
    partes.push({
      pt: 'Não há greve nos transportes a decorrer hoje.',
      en: 'There is no public transport strike under way in Portugal today.',
      de: 'Heute wird im öffentlichen Verkehr in Portugal nicht gestreikt.',
      fr: 'Aucune grève des transports publics n\'est en cours au Portugal aujourd\'hui.',
    }[lingua]);
  }
  if (anunciadas.length) {
    partes.push({
      pt: `Greves anunciadas: ${juntar(anunciadas, E)}.`,
      en: `Strikes announced: ${juntar(anunciadas, E)}.`,
      de: `Angekündigte Streiks: ${juntar(anunciadas, E)}.`,
      fr: `Grèves annoncées : ${juntar(anunciadas, E)}.`,
    }[lingua]);
  } else if (!ativas.length) {
    partes.push({
      pt: 'Nenhum operador anunciou greves para os próximos dias.',
      en: 'No operator has announced strikes for the coming days.',
      de: 'Kein Verkehrsunternehmen hat Streiks für die nächsten Tage angekündigt.',
      fr: 'Aucun opérateur n\'a annoncé de grève pour les prochains jours.',
    }[lingua]);
  }
  if (noticias.length) {
    partes.push({
      pt: `Nas notícias (ainda sem aviso do operador): ${juntar(noticias, E)}.`,
      en: `In the news (not yet confirmed by the operator): ${juntar(noticias, E)}.`,
      de: `In den Nachrichten (noch ohne Bestätigung des Unternehmens): ${juntar(noticias, E)}.`,
      fr: `Dans l'actualité (pas encore confirmé par l'opérateur) : ${juntar(noticias, E)}.`,
    }[lingua]);
  }
  partes.push({ pt: `Verificado às ${hora}.`, en: `Checked at ${hora} (Lisbon time).`, de: `Geprüft um ${hora} Uhr (Lissabon).`, fr: `Vérifié à ${hora} (heure de Lisbonne).` }[lingua]);
  return partes.join(' ');
}
