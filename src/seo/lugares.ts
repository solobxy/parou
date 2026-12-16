// =====================================================================================
// Hospitais e universidades: páginas «como ir para…» com as linhas que lá param (dados reais dos horários).
//
// Só lugares com paragens que dizem o nome do sítio (conferido na base de horários a 16/12/2026: «Hosp. Sta. Maria»,
// «HOSP. S. JOÃO (URGÊNCIA)», «Campus UM», «Gambelas (Universidade Norte)»…). As coordenadas são o centro dessas
// paragens. A página só se indexa se, ao montá-la, houver linhas e uma paragem perto com esse nome (`procura`):
// assim uma coordenada errada nunca vira uma página vazia ou enganadora.
// Este ficheiro é puro (sem base de dados) para poder ser testado sozinho.
// =====================================================================================

export type TipoLugar = 'hospital' | 'universidade';

export interface Lugar {
  slug: string;
  nome: string; // nome próprio, igual em todas as línguas (nomes portugueses não se traduzem)
  cidade: string; // nome da localidade («Lisboa»), para o título
  cidadeSlug: string; // página /cidade/… (pode não existir)
  lat: number;
  lon: number;
  raio: number; // metros
  procura: string; // expressão (sem distinção de maiúsculas) que uma paragem perto tem de ter no nome
}

export const HOSPITAIS: Lugar[] = [
  { slug: 'santa-maria-lisboa', nome: 'Hospital de Santa Maria', cidade: 'Lisboa', cidadeSlug: 'lisboa', lat: 38.7500, lon: -9.1600, raio: 400, procura: 'sta\\.? ?maria|santa maria' },
  { slug: 'dona-estefania-lisboa', nome: 'Hospital Dona Estefânia', cidade: 'Lisboa', cidadeSlug: 'lisboa', lat: 38.7290, lon: -9.1404, raio: 350, procura: 'estef[aâ]nia' },
  { slug: 'curry-cabral-lisboa', nome: 'Hospital Curry Cabral', cidade: 'Lisboa', cidadeSlug: 'lisboa', lat: 38.7406, lon: -9.1544, raio: 350, procura: 'curry cabral' },
  { slug: 'pulido-valente-lisboa', nome: 'Hospital Pulido Valente', cidade: 'Lisboa', cidadeSlug: 'lisboa', lat: 38.7658, lon: -9.1574, raio: 350, procura: 'pulido valente' },
  { slug: 'egas-moniz-lisboa', nome: 'Hospital Egas Moniz', cidade: 'Lisboa', cidadeSlug: 'lisboa', lat: 38.6982, lon: -9.1882, raio: 350, procura: 'egas moniz' },
  { slug: 'sao-francisco-xavier-lisboa', nome: 'Hospital São Francisco Xavier', cidade: 'Lisboa', cidadeSlug: 'lisboa', lat: 38.7097, lon: -9.2153, raio: 350, procura: 'francisco xavier' },
  { slug: 'beatriz-angelo-loures', nome: 'Hospital Beatriz Ângelo', cidade: 'Loures', cidadeSlug: 'loures', lat: 38.8239, lon: -9.1763, raio: 400, procura: 'beatriz [aâ]ngelo' },
  { slug: 'fernando-fonseca-amadora', nome: 'Hospital Fernando Fonseca (Amadora-Sintra)', cidade: 'Amadora', cidadeSlug: 'amadora', lat: 38.7457, lon: -9.2460, raio: 400, procura: 'amadora \\(hospital\\)|fernando fonseca' },
  { slug: 'garcia-de-orta-almada', nome: 'Hospital Garcia de Orta', cidade: 'Almada', cidadeSlug: 'almada', lat: 38.6725, lon: -9.1755, raio: 400, procura: 'g\\.? ?orta|garcia de orta' },
  { slug: 'cascais', nome: 'Hospital de Cascais', cidade: 'Cascais', cidadeSlug: 'cascais', lat: 38.7300, lon: -9.4184, raio: 400, procura: 'hospital de cascais' },
  { slug: 'sao-bernardo-setubal', nome: 'Hospital de São Bernardo', cidade: 'Setúbal', cidadeSlug: 'setubal', lat: 38.5295, lon: -8.8814, raio: 400, procura: 'hospital' },
  { slug: 'sao-joao-porto', nome: 'Hospital de São João', cidade: 'Porto', cidadeSlug: 'porto', lat: 41.1825, lon: -8.6010, raio: 500, procura: 's\\.? ?jo[aã]o' },
  { slug: 'santo-antonio-porto', nome: 'Hospital de Santo António', cidade: 'Porto', cidadeSlug: 'porto', lat: 41.1468, lon: -8.6201, raio: 350, procura: 'sto\\.? ?ant[oó]nio|santo ant[oó]nio' },
  { slug: 'pedro-hispano-matosinhos', nome: 'Hospital Pedro Hispano', cidade: 'Matosinhos', cidadeSlug: 'matosinhos', lat: 41.1808, lon: -8.6636, raio: 350, procura: 'hispano' },
  { slug: 'santos-silva-gaia', nome: 'Hospital Santos Silva', cidade: 'Vila Nova de Gaia', cidadeSlug: 'vila-nova-de-gaia', lat: 41.1057, lon: -8.5911, raio: 350, procura: 'santos silva' },
  { slug: 'hospitais-universidade-coimbra', nome: 'Hospitais da Universidade de Coimbra', cidade: 'Coimbra', cidadeSlug: 'coimbra', lat: 40.2205, lon: -8.4135, raio: 400, procura: 'h\\. ?u\\. ?c|hospitais da universidade|pedi[aá]trico' },
  { slug: 'braga', nome: 'Hospital de Braga', cidade: 'Braga', cidadeSlug: 'braga', lat: 41.5680, lon: -8.4005, raio: 400, procura: 'hospital' },
  { slug: 'faro', nome: 'Hospital de Faro', cidade: 'Faro', cidadeSlug: 'faro', lat: 37.0245, lon: -7.9272, raio: 400, procura: 'hospital' },
  { slug: 'aveiro', nome: 'Hospital de Aveiro', cidade: 'Aveiro', cidadeSlug: 'aveiro', lat: 40.6348, lon: -8.6558, raio: 350, procura: 'hospital' },
  { slug: 'nelio-mendonca-funchal', nome: 'Hospital Dr. Nélio Mendonça', cidade: 'Funchal', cidadeSlug: 'funchal', lat: 32.6485, lon: -16.9234, raio: 350, procura: 'n[eé]lio' },
];

export const UNIVERSIDADES: Lugar[] = [
  { slug: 'cidade-universitaria-lisboa', nome: 'Cidade Universitária (Universidade de Lisboa)', cidade: 'Lisboa', cidadeSlug: 'lisboa', lat: 38.7520, lon: -9.1590, raio: 450, procura: 'cidade universit|cantina universidade' },
  { slug: 'nova-sbe-carcavelos', nome: 'Nova SBE (Carcavelos)', cidade: 'Cascais', cidadeSlug: 'cascais', lat: 38.6802, lon: -9.3262, raio: 350, procura: 'sbe|campus carcavelos' },
  { slug: 'fct-nova-caparica', nome: 'FCT NOVA (Monte de Caparica)', cidade: 'Almada', cidadeSlug: 'almada', lat: 38.6610, lon: -9.2030, raio: 400, procura: 'fct|faculdade' },
  { slug: 'asprela-porto', nome: 'Polo Universitário da Asprela (FEUP)', cidade: 'Porto', cidadeSlug: 'porto', lat: 41.1785, lon: -8.5980, raio: 500, procura: 'engenharia|polo universit|asprela' },
  { slug: 'uminho-gualtar-braga', nome: 'Universidade do Minho (Gualtar)', cidade: 'Braga', cidadeSlug: 'braga', lat: 41.5602, lon: -8.3948, raio: 400, procura: 'campus um|gualtar|universidade do minho' },
  { slug: 'uminho-azurem-guimaraes', nome: 'Universidade do Minho (Azurém)', cidade: 'Guimarães', cidadeSlug: 'guimaraes', lat: 41.4500, lon: -8.2935, raio: 400, procura: 'universidade' },
  { slug: 'universidade-de-aveiro', nome: 'Universidade de Aveiro', cidade: 'Aveiro', cidadeSlug: 'aveiro', lat: 40.6316, lon: -8.6549, raio: 350, procura: 'universidade' },
  { slug: 'coimbra-polo-i', nome: 'Universidade de Coimbra (Polo I, Alta)', cidade: 'Coimbra', cidadeSlug: 'coimbra', lat: 40.2077, lon: -8.4243, raio: 350, procura: 'universidade' },
  { slug: 'coimbra-polo-ii', nome: 'Universidade de Coimbra (Polo II)', cidade: 'Coimbra', cidadeSlug: 'coimbra', lat: 40.1862, lon: -8.4155, raio: 400, procura: 'polo ii' },
  { slug: 'ualg-gambelas-faro', nome: 'Universidade do Algarve (Gambelas)', cidade: 'Faro', cidadeSlug: 'faro', lat: 37.0444, lon: -7.9724, raio: 350, procura: 'gambelas|universidade' },
  { slug: 'utad-vila-real', nome: 'UTAD (Vila Real)', cidade: 'Vila Real', cidadeSlug: 'vila-real', lat: 41.2928, lon: -7.7360, raio: 350, procura: 'utad' },
];

/** Uma paragem perto confirma o lugar (o nome dela diz o sítio) */
export function paragemConfirmaLugar(nomesParagens: string[], l: Pick<Lugar, 'procura'>): boolean {
  const re = new RegExp(l.procura, 'i');
  return nomesParagens.some((n) => re.test(n));
}
