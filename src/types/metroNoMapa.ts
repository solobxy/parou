export interface PadraoMetro {
  linha: string;
  cor: string;
  tinta: string;
  destino: string;
  /** o caminho pelos carris (polilinha codificada, como os outros desenhos) */
  caminho: string;
  /** nome de cada estação e a distância (m) ao princípio do caminho */
  estacoes: string[];
  metros: number[];
}
export interface RespostaMetroNoMapa {
  /** hora do servidor (s) */
  agora: number;
  padroes: PadraoMetro[];
  /** cada metro: padrão e horas (s desde `base`) em cada estação */
  base: number;
  metros: Array<{ id: string; p: number; h: number[] }>;
  /** há greve ou perturbação: nestas linhas não se mostra nada (o horário não chega para dizer onde vão) */
  paradas?: string[];
}
