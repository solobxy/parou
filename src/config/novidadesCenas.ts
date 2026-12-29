// O motivo de cada novidade da app na Comunidade (src/utils/cenas). A imagem desenha-se com o título, na língua de quem vê.
// Novidade nova sem entrada aqui: fica com o motivo «telemovel».
import type { CenaId } from '../utils/cenas/cenas';
import type { DadosCartaz } from '../utils/cartazAviso';
import { NOVIDADES } from './novidades';

const CENAS: Record<string, CenaId> = {
  'boas-vindas': 'conversa',
  'planeador': 'rota',
  'comunidade': 'conversa',
  'avatar': 'medalhas',
  'medalhas': 'medalhas',
  'alertas-noticias': 'info',
  'perto-fluido': 'mapa',
  'ingles': 'linguas',
  'temas': 'temas',
  'recuperar-palavra-passe': 'telemovel',
  'conforto': 'telemovel',
  'stcp-tempo-real': 'horario',
  'varios-destinos': 'rota',
  'rotas-combinadas': 'rota',
  'proxima-ligacao': 'horario',
  'ponto-diario': 'ponto',
  'idiomas-de-fr': 'linguas',
  'atrasos-em-direto': 'atraso',
  'a-bordo': 'mapa',
  'todos-autocarros': 'mapa',
  'metro-mondego': 'linha-nova',
  'madeira-siga': 'madeira',
  'horarios-proximos-dias': 'horario',
  'sem-rede': 'semrede',
  'temas-novos': 'temas',
  'acores-faial-pico': 'acores',
  'pedidos-reddit': 'conversa',
  'comprovativo-atraso': 'atraso',
  'pesquisa-sem-localizacao': 'mapa',
  'planeador-dia-seguinte': 'horario',
  'barcos-troia-porto-santo': 'mar',
  'autocarros-mais-em-cima': 'mapa',
  'linha-sem-posicao': 'mapa',
};
const cortar = (x: string) => (x.length <= 60 ? x : `${x.slice(0, 59).trimEnd()}…`);
const POR_TITULO = new Map(NOVIDADES.map((n) => [n.titulo, n]));

/** A imagem de uma publicação de novidade (reconhecida pelo título); null se não for nenhuma das nossas */
export function cartazDaNovidade(titulo: string): DadosCartaz | null {
  const n = POR_TITULO.get(titulo);
  if (!n) return null;
  // Novidades com imagem própria: a imagem guardada é o conteúdo e não é substituída pelo cartaz desenhado
  if (n.imagemPropria && n.imagens?.length) return null;
  return {
    zona: { nome: 'PORTUGAL', silhueta: 'portugal' }, modo: null, tipo: { rotulo: 'NOVIDADE', cor: '#FF6B1A', icone: 'info' }, operador: '', quando: '', titulo: '', destaque: null,
    cena: CENAS[n.id] || 'telemovel', grande: cortar(n.titulo), linha: '',
  };
}
