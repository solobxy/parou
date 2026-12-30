/** O que o cabeçalho do Perto diz. «0 paragens» só depois de o servidor responder que não há nenhuma: a carregar ou com erro não é zero. */
export function estadoDaListaPerto(o: { paragens: number; recebidas: number; aCarregar: boolean; falhou: boolean }): 'a-procurar' | 'falhou' | 'contagem' {
  if (o.paragens > 0 || o.recebidas > 0) return 'contagem'; // já há dados (um filtro pode dar mesmo zero)
  if (o.aCarregar) return 'a-procurar';
  return o.falhou ? 'falhou' : 'contagem';
}
