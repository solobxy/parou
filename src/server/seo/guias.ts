// Guias para quem visita Portugal («do aeroporto ao centro», «de Lisboa a Sintra»…), em todas as línguas da PAROU.
// São poucas páginas e cada uma responde a uma pergunta que as pessoas escrevem mesmo no Google ou perguntam a uma IA, com os
// números do dia (primeira e última partida, frequência, duração) tirados do horário oficial. Não se fazem cópias em massa:
// a 26/10/2026 o Google deixou de mostrar o site depois de milhares de páginas quase iguais em 4 línguas.
// Este ficheiro só tem dados e textos (sem moldura), para se poder testar sozinho; quem monta a página é paginas.ts.
import { DateTime } from 'luxon';
import { getDatabase } from '../db/gtfsDatabase';
import { getActiveServices, isServiceActive } from '../dadosProntos';
import { IDIOMAS, type Idioma } from '../../i18n/linguas';
import { hora } from './texto';

type PorLingua = Record<Idioma, string>;
export interface Guia {
  id: string;
  slug: PorLingua;
  feed: string;
  /** operador nas páginas das greves e das linhas (/greves/<slug>, /linhas/<slug>) */
  operador: string; nomeOperador: string;
  modo: 'metro' | 'comboio' | 'autocarro';
  /** só esta linha (número público), quando a paragem serve várias */
  linha?: string;
  de: string[]; para: string[];
  nomeDe: PorLingua; nomePara: PorLingua;
  /** ponto do mapa da app */
  lat: number; lon: number;
  bilhetes: string; // página oficial dos preços
  dicas: Record<Idioma, string[]>;
}
const igual = (s: string): PorLingua => Object.fromEntries(IDIOMAS.map((l) => [l, s])) as PorLingua;
const LISBOA: PorLingua = { pt: 'Lisboa', en: 'Lisbon', es: 'Lisboa', fr: 'Lisbonne', de: 'Lissabon', it: 'Lisbona', nl: 'Lissabon', pl: 'Lizbona' };
const comEstacao = (c: PorLingua, e: string): PorLingua => Object.fromEntries(IDIOMAS.map((l) => [l, `${c[l]} (${e})`])) as PorLingua;
const AEROPORTO = (cidade: PorLingua): PorLingua => ({ pt: `Aeroporto ${cidade.pt === 'Porto' ? 'do Porto' : `de ${cidade.pt}`}`, en: `${cidade.en} Airport`, es: `Aeropuerto de ${cidade.es === 'Porto' ? 'Oporto' : cidade.es}`, fr: `Aéroport de ${cidade.fr}`, de: `Flughafen ${cidade.de}`, it: `Aeroporto di ${cidade.it}`, nl: `Luchthaven ${cidade.nl}`, pl: `Lotnisko ${cidade.pl}` });
const CENTRO = (e: string): PorLingua => ({ pt: `centro (${e})`, en: `city centre (${e})`, es: `centro (${e})`, fr: `centre-ville (${e})`, de: `Stadtzentrum (${e})`, it: `centro (${e})`, nl: `centrum (${e})`, pl: `centrum (${e})` });

const VALIDAR_CP: PorLingua = {
  pt: 'Compra o bilhete na bilheteira ou na máquina da estação antes de entrar e valida-o antes de cada viagem: há multa para quem não valida.',
  en: 'Buy your ticket at the station ticket office or machine before boarding and validate it before every trip: there are fines for not validating.',
  es: 'Compra el billete en la taquilla o en la máquina de la estación antes de subir y valídalo antes de cada viaje: hay multa si no lo haces.',
  fr: 'Achetez votre billet au guichet ou au distributeur de la gare avant de monter et validez-le avant chaque trajet : l\'oubli est passible d\'une amende.',
  de: 'Kauf die Fahrkarte vor dem Einsteigen am Schalter oder Automaten im Bahnhof und entwerte sie vor jeder Fahrt: Sonst droht eine Strafe.',
  it: 'Compra il biglietto in biglietteria o al distributore della stazione prima di salire e convalidalo prima di ogni viaggio: chi non lo fa rischia una multa.',
  nl: 'Koop je kaartje vóór het instappen bij het loket of de automaat en valideer het vóór elke rit: wie dat niet doet, riskeert een boete.',
  pl: 'Kup bilet w kasie lub automacie na stacji przed wejściem do pociągu i skasuj go przed każdym przejazdem: za brak skasowania grozi kara.',
};
const RESERVA_CP: PorLingua = {
  pt: 'Alfa Pendular e Intercidades têm lugar marcado. No site da CP os bilhetes ficam à venda até 60 dias antes.',
  en: 'Alfa Pendular and Intercidades trains have reserved seats. Tickets go on sale on the CP website up to 60 days ahead.',
  es: 'Los trenes Alfa Pendular e Intercidades llevan asiento reservado. En la web de CP los billetes salen a la venta hasta 60 días antes.',
  fr: 'Les trains Alfa Pendular et Intercidades ont des places réservées. Les billets sont en vente sur le site de la CP jusqu\'à 60 jours à l\'avance.',
  de: 'In Alfa Pendular und Intercidades gilt Platzreservierung. Auf der CP-Website gibt es Fahrkarten bis zu 60 Tage im Voraus.',
  it: 'I treni Alfa Pendular e Intercidades hanno il posto assegnato. Sul sito CP i biglietti sono in vendita fino a 60 giorni prima.',
  nl: 'In Alfa Pendular en Intercidades heb je een gereserveerde plaats. Op de site van CP zijn kaartjes tot 60 dagen vooraf te koop.',
  pl: 'W pociągach Alfa Pendular i Intercidades obowiązuje miejscówka. Na stronie CP bilety można kupić do 60 dni wcześniej.',
};
const juntar = (...xs: PorLingua[]): Record<Idioma, string[]> => Object.fromEntries(IDIOMAS.map((l) => [l, xs.map((x) => x[l])])) as Record<Idioma, string[]>;
const slugs = (pt: string, en: string, es: string, fr: string, de: string, it: string, nl: string, pl: string): PorLingua => ({ pt, en, es, fr, de, it, nl, pl });

export const GUIAS: Guia[] = [
  {
    id: 'aeroporto-porto', feed: 'metro_porto', operador: 'metro-do-porto', nomeOperador: 'Metro do Porto', modo: 'metro', linha: 'E', de: ['Aeroporto'], para: ['Trindade'],
    slug: slugs('aeroporto-do-porto-ao-centro', 'porto-airport-to-city-centre', 'aeropuerto-de-oporto-al-centro', 'aeroport-de-porto-au-centre-ville', 'flughafen-porto-ins-zentrum', 'aeroporto-di-porto-al-centro', 'luchthaven-porto-naar-centrum', 'lotnisko-porto-do-centrum'),
    nomeDe: AEROPORTO(igual('Porto')), nomePara: CENTRO('Trindade'), lat: 41.2371, lon: -8.6695, bilhetes: 'https://andante.pt/en/purchase/visa-mastercard/',
    dicas: juntar({
      pt: 'É a Linha E, violeta, e vai direta: não mudas de metro. Na Trindade ligas às outras linhas; para São Bento e a Ribeira muda para a D, amarela.',
      en: 'It is Line E, the violet one, and it goes straight there: no changes. At Trindade you can switch to the other lines; for São Bento and Ribeira take Line D, the yellow one.',
      es: 'Es la Línea E, violeta, y va directa: sin transbordos. En Trindade enlazas con las demás líneas; para São Bento y Ribeira, coge la D, amarilla.',
      fr: 'C\'est la ligne E, violette, et elle est directe : aucun changement. À Trindade vous rejoignez les autres lignes ; pour São Bento et Ribeira, prenez la D, jaune.',
      de: 'Es ist die violette Linie E und sie fährt direkt: kein Umsteigen. In Trindade erreichst du die anderen Linien; nach São Bento und Ribeira nimm die gelbe Linie D.',
      it: 'È la Linea E, viola, ed è diretta: nessun cambio. A Trindade trovi le altre linee; per São Bento e Ribeira prendi la D, gialla.',
      nl: 'Dit is Lijn E, de paarse, en die gaat rechtstreeks: geen overstap. Bij Trindade kun je overstappen op andere lijnen; voor São Bento en Ribeira neem je de gele Lijn D.',
      pl: 'To fioletowa linia E, jedzie bezpośrednio, bez przesiadek. Na stacji Trindade przesiądziesz się na inne linie; do São Bento i Ribeiry jedź żółtą linią D.',
    }, {
      pt: 'Podes pagar com cartão Visa ou Mastercard contactless nos validadores assinalados do aeroporto, ou carregar um cartão Andante com um título Z4.',
      en: 'You can pay with a contactless Visa or Mastercard on the marked validators at the airport, or load an Andante card with a Z4 ticket.',
      es: 'Puedes pagar con tarjeta Visa o Mastercard sin contacto en los validadores señalados del aeropuerto, o cargar una tarjeta Andante con un billete Z4.',
      fr: 'Vous pouvez payer avec une carte Visa ou Mastercard sans contact sur les valideurs signalés de l\'aéroport, ou charger une carte Andante avec un titre Z4.',
      de: 'Du kannst an den gekennzeichneten Entwertern am Flughafen kontaktlos mit Visa oder Mastercard zahlen oder eine Andante-Karte mit einem Z4-Ticket laden.',
      it: 'Puoi pagare con Visa o Mastercard contactless sulle obliteratrici segnalate in aeroporto, oppure caricare una tessera Andante con un biglietto Z4.',
      nl: 'Je kunt contactloos betalen met Visa of Mastercard bij de gemarkeerde lezers op de luchthaven, of een Andante-kaart laden met een Z4-kaartje.',
      pl: 'Możesz zapłacić zbliżeniowo kartą Visa lub Mastercard przy oznaczonych kasownikach na lotnisku albo doładować kartę Andante biletem Z4.',
    }),
  },
  {
    id: 'aeroporto-lisboa', feed: 'metro_lisboa', operador: 'metro-de-lisboa', nomeOperador: 'Metro de Lisboa', modo: 'metro', de: ['Aeroporto'], para: ['Alameda'],
    slug: slugs('aeroporto-de-lisboa-ao-centro', 'lisbon-airport-to-city-centre', 'aeropuerto-de-lisboa-al-centro', 'aeroport-de-lisbonne-au-centre-ville', 'flughafen-lissabon-ins-zentrum', 'aeroporto-di-lisbona-al-centro', 'luchthaven-lissabon-naar-centrum', 'lotnisko-lizbona-do-centrum'),
    nomeDe: AEROPORTO(LISBOA), nomePara: CENTRO('Alameda'), lat: 38.7686, lon: -9.1284, bilhetes: 'https://www.metrolisboa.pt/en/buy/',
    dicas: juntar({
      pt: 'É a Linha Vermelha. Na Alameda muda para a Verde: chegas ao Rossio, à Baixa-Chiado e ao Cais do Sodré. Para o Marquês de Pombal e a Avenida segue até São Sebastião e muda para a Azul.',
      en: 'It is the Red Line. Change at Alameda to the Green Line for Rossio, Baixa-Chiado and Cais do Sodré. For Marquês de Pombal and Avenida, stay on until São Sebastião and take the Blue Line.',
      es: 'Es la Línea Roja. En Alameda cambia a la Verde para Rossio, Baixa-Chiado y Cais do Sodré. Para Marquês de Pombal y Avenida, sigue hasta São Sebastião y coge la Azul.',
      fr: 'C\'est la ligne rouge. À Alameda, prenez la verte pour Rossio, Baixa-Chiado et Cais do Sodré. Pour Marquês de Pombal et Avenida, continuez jusqu\'à São Sebastião et prenez la bleue.',
      de: 'Es ist die Rote Linie. Steig in Alameda in die Grüne um: Sie fährt nach Rossio, Baixa-Chiado und Cais do Sodré. Nach Marquês de Pombal und Avenida bleib bis São Sebastião sitzen und nimm die Blaue.',
      it: 'È la Linea Rossa. Ad Alameda cambia con la Verde per Rossio, Baixa-Chiado e Cais do Sodré. Per Marquês de Pombal e Avenida prosegui fino a São Sebastião e prendi la Blu.',
      nl: 'Dit is de Rode Lijn. Stap bij Alameda over op de Groene voor Rossio, Baixa-Chiado en Cais do Sodré. Voor Marquês de Pombal en Avenida blijf je zitten tot São Sebastião en neem je de Blauwe.',
      pl: 'To czerwona linia. Na stacji Alameda przesiądź się na zieloną do Rossio, Baixa-Chiado i Cais do Sodré. Do Marquês de Pombal i Avenidy jedź do São Sebastião i wsiądź w niebieską.',
    }, {
      pt: 'Podes pagar encostando um cartão Visa ou Mastercard contactless aos torniquetes. Usa o mesmo cartão à entrada e à saída, e tira-o da carteira.',
      en: 'You can pay by tapping a contactless Visa or Mastercard at the gates. Use the same card to enter and to leave, and take it out of your wallet first.',
      es: 'Puedes pagar acercando una Visa o Mastercard sin contacto a los tornos. Usa la misma tarjeta al entrar y al salir, y sácala antes de la cartera.',
      fr: 'Vous pouvez payer en passant une carte Visa ou Mastercard sans contact aux portillons. Utilisez la même carte à l\'entrée et à la sortie, hors du portefeuille.',
      de: 'Du kannst an den Sperren kontaktlos mit Visa oder Mastercard zahlen. Nimm beim Ein- und Ausgang dieselbe Karte und hol sie vorher aus dem Portemonnaie.',
      it: 'Puoi pagare avvicinando una Visa o Mastercard contactless ai tornelli. Usa la stessa carta in entrata e in uscita e toglila dal portafoglio.',
      nl: 'Je kunt betalen door een contactloze Visa of Mastercard tegen de poortjes te houden. Gebruik dezelfde kaart bij in- en uitgang en haal hem eerst uit je portemonnee.',
      pl: 'Możesz zapłacić, przykładając zbliżeniową kartę Visa lub Mastercard do bramki. Użyj tej samej karty przy wejściu i wyjściu, wyjmując ją z portfela.',
    }),
  },
  {
    id: 'aeroporto-faro', feed: 'proximo_faro', operador: 'proximo-faro', nomeOperador: 'Próximo', modo: 'autocarro', linha: '16', de: ['Aeroporto Faro'], para: ['Terminal Faro%', '%Terminal Rodovi%', 'Terminal%'],
    slug: slugs('aeroporto-de-faro-ao-centro', 'faro-airport-to-city-centre', 'aeropuerto-de-faro-al-centro', 'aeroport-de-faro-au-centre-ville', 'flughafen-faro-ins-zentrum', 'aeroporto-di-faro-al-centro', 'luchthaven-faro-naar-centrum', 'lotnisko-faro-do-centrum'),
    nomeDe: AEROPORTO(igual('Faro')), nomePara: CENTRO('Terminal'), lat: 37.0194, lon: -7.9678, bilhetes: 'https://www.proximo.pt/',
    dicas: juntar({
      pt: 'É o autocarro 16 da Próximo. Pára no terminal rodoviário de Faro, a uns minutos a pé da estação de comboios, onde apanhas a linha do Algarve para Lagos, Albufeira e Tavira.',
      en: 'It is bus 16, run by Próximo. It stops at Faro bus terminal, a few minutes on foot from the train station, where you catch the Algarve line to Lagos, Albufeira and Tavira.',
      es: 'Es el autobús 16, de Próximo. Para en la terminal de autobuses de Faro, a unos minutos a pie de la estación de tren, donde sale la línea del Algarve a Lagos, Albufeira y Tavira.',
      fr: 'C\'est le bus 16, de Próximo. Il s\'arrête à la gare routière de Faro, à quelques minutes à pied de la gare, d\'où part la ligne de l\'Algarve vers Lagos, Albufeira et Tavira.',
      de: 'Es ist Bus 16 von Próximo. Er hält am Busbahnhof von Faro, wenige Gehminuten vom Bahnhof, wo die Algarve-Linie nach Lagos, Albufeira und Tavira abfährt.',
      it: 'È l\'autobus 16, di Próximo. Ferma all\'autostazione di Faro, a pochi minuti a piedi dalla stazione dei treni, da cui parte la linea dell\'Algarve per Lagos, Albufeira e Tavira.',
      nl: 'Dit is bus 16 van Próximo. Hij stopt bij het busstation van Faro, een paar minuten lopen van het treinstation, waar de Algarve-lijn naar Lagos, Albufeira en Tavira vertrekt.',
      pl: 'To autobus 16 przewoźnika Próximo. Zatrzymuje się na dworcu autobusowym w Faro, kilka minut pieszo od stacji kolejowej, skąd odjeżdża linia Algarve do Lagos, Albufeiry i Taviry.',
    }),
  },
  {
    id: 'lisboa-sintra', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Lisboa Rossio'], para: ['Sintra'],
    slug: slugs('lisboa-sintra-comboio', 'lisbon-to-sintra-train', 'tren-lisboa-sintra', 'train-lisbonne-sintra', 'zug-lissabon-sintra', 'treno-lisbona-sintra', 'trein-lissabon-sintra', 'pociag-lizbona-sintra'),
    nomeDe: comEstacao(LISBOA, 'Rossio'), nomePara: igual('Sintra'), lat: 38.7143, lon: -9.1408, bilhetes: 'https://www.cp.pt/info/en/w/tickets-lisbon',
    dicas: juntar({
      pt: 'O comboio sai da estação do Rossio, no centro. Também há comboios para Sintra a partir do Oriente e de Entrecampos, úteis para quem vem do aeroporto.',
      en: 'The train leaves from Rossio station, right in the centre. There are also trains to Sintra from Oriente and Entrecampos, handy if you come from the airport.',
      es: 'El tren sale de la estación de Rossio, en pleno centro. También hay trenes a Sintra desde Oriente y Entrecampos, útiles si vienes del aeropuerto.',
      fr: 'Le train part de la gare du Rossio, en plein centre. Il y a aussi des trains pour Sintra depuis Oriente et Entrecampos, pratiques en venant de l\'aéroport.',
      de: 'Der Zug fährt ab Bahnhof Rossio, mitten im Zentrum. Züge nach Sintra gibt es auch ab Oriente und Entrecampos, praktisch vom Flughafen aus.',
      it: 'Il treno parte dalla stazione di Rossio, in pieno centro. Ci sono treni per Sintra anche da Oriente ed Entrecampos, comodi se arrivi dall\'aeroporto.',
      nl: 'De trein vertrekt vanaf station Rossio, midden in het centrum. Er rijden ook treinen naar Sintra vanaf Oriente en Entrecampos, handig vanaf de luchthaven.',
      pl: 'Pociąg odjeżdża ze stacji Rossio w samym centrum. Do Sintry jeżdżą też pociągi z Oriente i Entrecampos, wygodne w drodze z lotniska.',
    }, VALIDAR_CP),
  },
  {
    id: 'lisboa-cascais', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Cais do Sodré'], para: ['Cascais'],
    slug: slugs('lisboa-cascais-comboio', 'lisbon-to-cascais-train', 'tren-lisboa-cascais', 'train-lisbonne-cascais', 'zug-lissabon-cascais', 'treno-lisbona-cascais', 'trein-lissabon-cascais', 'pociag-lizbona-cascais'),
    nomeDe: comEstacao(LISBOA, 'Cais do Sodré'), nomePara: igual('Cascais'), lat: 38.7059, lon: -9.1441, bilhetes: 'https://www.cp.pt/info/en/w/tickets-lisbon',
    dicas: juntar({
      pt: 'A linha vai junto ao rio e ao mar: passa em Belém, em Algés e nas praias do Estoril. Há obras à noite entre Caxias e Cascais em parte do ano: nessas noites a CP põe autocarros de substituição.',
      en: 'The line runs along the river and the sea, past Belém, Algés and the Estoril beaches. For part of the year there are night works between Caxias and Cascais, and CP runs replacement buses on those nights.',
      es: 'La línea va junto al río y al mar: pasa por Belém, Algés y las playas de Estoril. Parte del año hay obras nocturnas entre Caxias y Cascais, y esas noches CP pone autobuses de sustitución.',
      fr: 'La ligne longe le fleuve et la mer : Belém, Algés et les plages d\'Estoril. Une partie de l\'année, des travaux de nuit ont lieu entre Caxias et Cascais ; la CP met alors des bus de remplacement.',
      de: 'Die Strecke führt an Fluss und Meer entlang: Belém, Algés und die Strände von Estoril. Zeitweise gibt es nachts Bauarbeiten zwischen Caxias und Cascais; dann setzt die CP Ersatzbusse ein.',
      it: 'La linea costeggia il fiume e il mare: Belém, Algés e le spiagge di Estoril. In parte dell\'anno ci sono lavori notturni tra Caxias e Cascais e in quelle sere la CP mette autobus sostitutivi.',
      nl: 'De lijn loopt langs de rivier en de zee: Belém, Algés en de stranden van Estoril. Een deel van het jaar wordt er \'s nachts gewerkt tussen Caxias en Cascais; dan zet CP vervangende bussen in.',
      pl: 'Trasa biegnie wzdłuż rzeki i morza: Belém, Algés i plaże Estoril. Przez część roku trwają nocne prace między Caxias a Cascais i w te noce CP uruchamia autobusy zastępcze.',
    }, VALIDAR_CP),
  },
  {
    id: 'lisboa-porto', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Lisboa Oriente'], para: ['Porto Campanhã'],
    slug: slugs('lisboa-porto-comboio', 'lisbon-to-porto-train', 'tren-lisboa-oporto', 'train-lisbonne-porto', 'zug-lissabon-porto', 'treno-lisbona-porto', 'trein-lissabon-porto', 'pociag-lizbona-porto'),
    nomeDe: comEstacao(LISBOA, 'Oriente'), nomePara: { ...igual('Porto (Campanhã)'), es: 'Oporto (Campanhã)' }, lat: 38.7678, lon: -9.0990, bilhetes: 'https://www.cp.pt/',
    dicas: juntar(RESERVA_CP, {
      pt: 'Os comboios param em Campanhã, a leste do centro do Porto. Daí há comboios urbanos para São Bento em poucos minutos, e metro.',
      en: 'Trains stop at Campanhã, east of central Porto. From there urban trains reach São Bento in a few minutes, and there is also the metro.',
      es: 'Los trenes paran en Campanhã, al este del centro de Oporto. Desde allí hay trenes urbanos a São Bento en pocos minutos, y metro.',
      fr: 'Les trains s\'arrêtent à Campanhã, à l\'est du centre de Porto. De là, des trains urbains rejoignent São Bento en quelques minutes ; il y a aussi le métro.',
      de: 'Die Züge halten in Campanhã, östlich vom Zentrum. Von dort fahren Vorortzüge in wenigen Minuten nach São Bento, außerdem die Metro.',
      it: 'I treni fermano a Campanhã, a est del centro di Porto. Da lì i treni urbani arrivano a São Bento in pochi minuti, e c\'è anche la metro.',
      nl: 'De treinen stoppen in Campanhã, ten oosten van het centrum. Vandaar rijden stadstreinen in een paar minuten naar São Bento, en ook de metro.',
      pl: 'Pociągi zatrzymują się w Campanhã, na wschód od centrum Porto. Stamtąd pociągi miejskie dojeżdżają do São Bento w kilka minut; jest też metro.',
    }),
  },
  {
    id: 'lisboa-faro', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Lisboa Oriente'], para: ['Faro'],
    slug: slugs('lisboa-faro-comboio', 'lisbon-to-faro-train', 'tren-lisboa-faro', 'train-lisbonne-faro', 'zug-lissabon-faro', 'treno-lisbona-faro', 'trein-lissabon-faro', 'pociag-lizbona-faro'),
    nomeDe: comEstacao(LISBOA, 'Oriente'), nomePara: igual('Faro'), lat: 38.7678, lon: -9.0990, bilhetes: 'https://www.cp.pt/',
    dicas: juntar(RESERVA_CP, {
      pt: 'Para Lagos ou Albufeira, sai em Tunes ou em Faro e muda para a linha do Algarve.',
      en: 'For Lagos or Albufeira, get off at Tunes or Faro and change to the Algarve line.',
      es: 'Para Lagos o Albufeira, baja en Tunes o en Faro y cambia a la línea del Algarve.',
      fr: 'Pour Lagos ou Albufeira, descendez à Tunes ou à Faro et prenez la ligne de l\'Algarve.',
      de: 'Nach Lagos oder Albufeira steigst du in Tunes oder Faro in die Algarve-Linie um.',
      it: 'Per Lagos o Albufeira, scendi a Tunes o a Faro e cambia con la linea dell\'Algarve.',
      nl: 'Voor Lagos of Albufeira stap je in Tunes of Faro over op de Algarve-lijn.',
      pl: 'Do Lagos lub Albufeiry wysiądź w Tunes albo w Faro i przesiądź się na linię Algarve.',
    }),
  },
  {
    id: 'faro-lagos', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Faro'], para: ['Lagos'],
    slug: slugs('faro-lagos-comboio', 'faro-to-lagos-train', 'tren-faro-lagos', 'train-faro-lagos', 'zug-faro-lagos', 'treno-faro-lagos', 'trein-faro-lagos', 'pociag-faro-lagos'),
    nomeDe: igual('Faro'), nomePara: igual('Lagos'), lat: 37.0190, lon: -7.9400, bilhetes: 'https://www.cp.pt/',
    dicas: juntar({
      pt: 'A linha passa em Albufeira-Ferreiras, Silves e Portimão. As estações de Albufeira e de Silves ficam longe do centro: conta com um autocarro ou táxi.',
      en: 'The line calls at Albufeira-Ferreiras, Silves and Portimão. Albufeira and Silves stations are far from the town centres, so allow for a bus or taxi.',
      es: 'La línea pasa por Albufeira-Ferreiras, Silves y Portimão. Las estaciones de Albufeira y Silves están lejos del centro: cuenta con un autobús o un taxi.',
      fr: 'La ligne dessert Albufeira-Ferreiras, Silves et Portimão. Les gares d\'Albufeira et de Silves sont loin du centre : prévoyez un bus ou un taxi.',
      de: 'Die Strecke hält in Albufeira-Ferreiras, Silves und Portimão. Die Bahnhöfe Albufeira und Silves liegen weit vom Ortskern: Plane Bus oder Taxi ein.',
      it: 'La linea ferma ad Albufeira-Ferreiras, Silves e Portimão. Le stazioni di Albufeira e Silves sono lontane dal centro: metti in conto un autobus o un taxi.',
      nl: 'De lijn stopt in Albufeira-Ferreiras, Silves en Portimão. De stations van Albufeira en Silves liggen ver van het centrum: reken op een bus of taxi.',
      pl: 'Pociąg zatrzymuje się w Albufeira-Ferreiras, Silves i Portimão. Stacje Albufeira i Silves leżą daleko od centrum: uwzględnij autobus lub taksówkę.',
    }),
  },
  {
    id: 'porto-braga', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Porto São Bento'], para: ['Braga'],
    slug: slugs('porto-braga-comboio', 'porto-to-braga-train', 'tren-oporto-braga', 'train-porto-braga', 'zug-porto-braga', 'treno-porto-braga', 'trein-porto-braga', 'pociag-porto-braga'),
    nomeDe: { ...igual('Porto (São Bento)'), es: 'Oporto (São Bento)' }, nomePara: igual('Braga'), lat: 41.1456, lon: -8.6109, bilhetes: 'https://www.cp.pt/',
    dicas: juntar({
      pt: 'É o comboio urbano, sem reserva. Podes entrar em São Bento ou em Campanhã.',
      en: 'It is the urban train, no reservation needed. You can board at São Bento or at Campanhã.',
      es: 'Es el tren urbano, sin reserva. Puedes subir en São Bento o en Campanhã.',
      fr: 'C\'est le train urbain, sans réservation. Vous pouvez monter à São Bento ou à Campanhã.',
      de: 'Es ist der Vorortzug, ohne Reservierung. Einsteigen kannst du in São Bento oder Campanhã.',
      it: 'È il treno urbano, senza prenotazione. Puoi salire a São Bento o a Campanhã.',
      nl: 'Dit is de stadstrein, zonder reservering. Je kunt instappen in São Bento of Campanhã.',
      pl: 'To pociąg podmiejski, bez rezerwacji. Możesz wsiąść na stacji São Bento lub Campanhã.',
    }, VALIDAR_CP),
  },
  {
    id: 'porto-guimaraes', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Porto São Bento'], para: ['Guimarães'],
    slug: slugs('porto-guimaraes-comboio', 'porto-to-guimaraes-train', 'tren-oporto-guimaraes', 'train-porto-guimaraes', 'zug-porto-guimaraes', 'treno-porto-guimaraes', 'trein-porto-guimaraes', 'pociag-porto-guimaraes'),
    nomeDe: { ...igual('Porto (São Bento)'), es: 'Oporto (São Bento)' }, nomePara: igual('Guimarães'), lat: 41.1456, lon: -8.6109, bilhetes: 'https://www.cp.pt/',
    dicas: juntar({
      pt: 'O centro histórico de Guimarães fica a cerca de 15 minutos a pé da estação. Vê a hora do regresso antes de ires: há menos comboios do que para Braga.',
      en: 'The old town of Guimarães is about 15 minutes on foot from the station. Check your return time before you go: there are fewer trains than to Braga.',
      es: 'El casco antiguo de Guimarães está a unos 15 minutos a pie de la estación. Mira la hora de vuelta antes de ir: hay menos trenes que a Braga.',
      fr: 'Le centre historique de Guimarães est à environ 15 minutes à pied de la gare. Vérifiez l\'heure du retour avant de partir : il y a moins de trains que pour Braga.',
      de: 'Die Altstadt von Guimarães liegt etwa 15 Gehminuten vom Bahnhof. Schau vorher nach der Rückfahrt: Es fahren weniger Züge als nach Braga.',
      it: 'Il centro storico di Guimarães è a circa 15 minuti a piedi dalla stazione. Controlla l\'ora del ritorno prima di partire: ci sono meno treni che per Braga.',
      nl: 'De oude stad van Guimarães ligt op ongeveer 15 minuten lopen van het station. Kijk vooraf naar je terugreis: er rijden minder treinen dan naar Braga.',
      pl: 'Stare miasto w Guimarães jest około 15 minut pieszo od stacji. Sprawdź wcześniej godzinę powrotu: pociągów jest mniej niż do Bragi.',
    }, VALIDAR_CP),
  },
  {
    id: 'lisboa-coimbra', feed: 'cp', operador: 'cp', nomeOperador: 'CP', modo: 'comboio', de: ['Lisboa Oriente'], para: ['Coimbra-B'],
    slug: slugs('lisboa-coimbra-comboio', 'lisbon-to-coimbra-train', 'tren-lisboa-coimbra', 'train-lisbonne-coimbra', 'zug-lissabon-coimbra', 'treno-lisbona-coimbra', 'trein-lissabon-coimbra', 'pociag-lizbona-coimbra'),
    nomeDe: comEstacao(LISBOA, 'Oriente'), nomePara: igual('Coimbra (Coimbra-B)'), lat: 38.7678, lon: -9.0990, bilhetes: 'https://www.cp.pt/',
    dicas: juntar(RESERVA_CP, {
      pt: 'Coimbra-B fica fora do centro. O Metro Mondego, um autocarro em via própria, liga-a ao centro da cidade.',
      en: 'Coimbra-B is outside the centre. Metro Mondego, a bus on its own track, links it to the city centre.',
      es: 'Coimbra-B está fuera del centro. El Metro Mondego, un autobús con vía propia, la une con el centro.',
      fr: 'Coimbra-B est à l\'écart du centre. Le Metro Mondego, un bus en site propre, la relie au centre-ville.',
      de: 'Coimbra-B liegt außerhalb des Zentrums. Metro Mondego, ein Bus auf eigener Trasse, verbindet den Bahnhof mit der Innenstadt.',
      it: 'Coimbra-B è fuori dal centro. Il Metro Mondego, un autobus in corsia propria, la collega al centro città.',
      nl: 'Coimbra-B ligt buiten het centrum. Metro Mondego, een bus op een eigen baan, verbindt het station met de binnenstad.',
      pl: 'Coimbra-B leży poza centrum. Metro Mondego, autobus na wydzielonym torze, łączy ją z centrum miasta.',
    }),
  },
];

// ------------------------------------------------------------------------------------ dados do horário
export interface Viagem { parte: number; chega: number; linha: string }
export interface DiaGuia { ida: Viagem[]; volta: Viagem[] }

const cacheIds = new Map<string, string[]>();
function idsDe(feed: string, nomes: string[]): string[] {
  const k = `${feed}|${nomes.join('|')}`;
  const g = cacheIds.get(k);
  if (g) return g;
  const db = getDatabase();
  let r: string[] = [];
  // Pela ordem: o primeiro nome que existir serve (os operadores mudam a forma de escrever)
  for (const n of nomes) {
    r = (db.prepare('SELECT stop_id AS i FROM stops WHERE feed_id = ? AND stop_name LIKE ?').all(feed, n) as Array<{ i: string }>).map((x) => x.i);
    if (r.length) break;
  }
  if (cacheIds.size > 200) cacheIds.clear();
  if (r.length) cacheIds.set(k, r);
  return r;
}

function viagensEntre(g: Guia, de: string[], para: string[], dia: DateTime): Viagem[] {
  if (!de.length || !para.length) return [];
  const q = (x: string[]) => x.map(() => '?').join(',');
  const rs = getDatabase().prepare(`SELECT x.departure_secs AS p, MIN(y.arrival_secs) AS c, t.service_id AS s, r.route_short_name AS l, r.route_long_name AS n
    FROM stop_times x JOIN trips t ON t.trip_id = x.trip_id JOIN routes r ON r.route_id = t.route_id
    JOIN stop_times y ON y.trip_id = x.trip_id AND y.stop_sequence > x.stop_sequence
    WHERE x.stop_id IN (${q(de)}) AND y.stop_id IN (${q(para)}) AND r.feed_id = ? GROUP BY x.trip_id, x.stop_sequence`).all(...de, ...para, g.feed) as Array<{ p: number; c: number; s: string; l: string; n: string }>;
  const ativos = getActiveServices(dia.toJSDate(), 'Europe/Lisbon');
  const vistas = new Set<number>();
  return rs.filter((r) => Number.isFinite(r.p) && r.c > r.p && isServiceActive(g.feed, r.s, ativos) && (!g.linha || String(r.l).trim() === g.linha))
    .map((r) => ({ parte: r.p, chega: r.c, linha: String(r.l || r.n || '') })).sort((a, b) => a.parte - b.parte)
    .filter((v) => (vistas.has(v.parte) ? false : (vistas.add(v.parte), true)));
}

const cacheDia = new Map<string, DiaGuia>();
export function dadosDoGuia(g: Guia, dia: DateTime): DiaGuia {
  const k = `${g.id}|${dia.toISODate()}`;
  const c = cacheDia.get(k);
  if (c) return c;
  const de = idsDe(g.feed, g.de), para = idsDe(g.feed, g.para);
  const v = { ida: viagensEntre(g, de, para, dia), volta: viagensEntre(g, para, de, dia) };
  if (cacheDia.size > 120) cacheDia.clear();
  if (v.ida.length) cacheDia.set(k, v);
  return v;
}
export function esquecerGuias(): void { cacheDia.clear(); cacheIds.clear(); }

export interface Numeros { total: number; primeira: string; ultima: string; duracaoMin: number; cada: number | null }
export function numerosDe(vs: Viagem[]): Numeros | null {
  if (!vs.length) return null;
  const dur = vs.map((v) => Math.round((v.chega - v.parte) / 60)).sort((a, b) => a - b);
  // As viagens da madrugada (0:02 no horário) são do fim do dia anterior: o dia começa às 3 h
  const ordem = [...vs].sort((a, b) => chaveDoDia(a.parte) - chaveDoDia(b.parte));
  const meio = ordem.filter((v) => v.parte >= 9 * 3600 && v.parte < 18 * 3600);
  const gaps = meio.slice(1).map((v, i) => Math.round((v.parte - meio[i].parte) / 60)).sort((a, b) => a - b);
  return { total: vs.length, primeira: hora(ordem[0].parte), ultima: hora(ordem[ordem.length - 1].parte), duracaoMin: dur[dur.length >> 1], cada: gaps.length >= 3 ? gaps[gaps.length >> 1] : null };
}
const chaveDoDia = (s: number): number => (s < 3 * 3600 ? s + 86400 : s);
export const pelaOrdemDoDia = (vs: Viagem[]): Viagem[] => [...vs].sort((a, b) => chaveDoDia(a.parte) - chaveDoDia(b.parte));

/** «41 min», «2 h 50 min» */
export function textoDuracao(min: number): string {
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

// ------------------------------------------------------------------------------------ textos
export interface TextosGuia {
  guias: string; todos: string; intro: string;
  modo: Record<Guia['modo'], string>; titulo: (de: string, para: string, modo: string) => string;
  resposta: (a: { de: string; para: string; modo: string; dur: string; n: number; p: string; u: string; cada: number | null; op: string }) => string;
  descricao: (a: { de: string; para: string; modo: string; dur: string; p: string; u: string }) => string;
  proximas: string; semMais: string; duracao: string; primeira: string; ultima: string; porDia: string; cada: string; cadaValor: (n: number) => string;
  aoVivo: string; dicas: string; precos: string; precosTexto: string; precosLink: string; horario: string; ida: string; volta: string; notaHorario: (d: string) => string;
  perguntas: string; qDura: (de: string, para: string) => string; rDura: (d: string) => string; qUltima: (de: string, para: string) => string; rUltima: (h: string, d: string) => string;
  qGreve: (op: string) => string; greveSim: (op: string) => string; greveNao: (op: string) => string; verGreves: string; mais: string; aeroportos: string; atualizado: string;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const TEXTOS: Record<Idioma, TextosGuia> = {
  pt: {
    guias: 'Guias', todos: 'Como chegar: guias de transportes em Portugal', intro: 'Os trajetos que mais gente procura, com a primeira e a última partida, a duração e o horário de hoje, tirados do horário oficial.',
    modo: { metro: 'metro', comboio: 'comboio', autocarro: 'autocarro' }, titulo: (a, b, m) => `${a} – ${b} de ${m}`,
    resposta: (a) => `De ${a.de} a ${a.para}, o ${a.modo} demora cerca de ${a.dur}. Hoje há ${a.n} partidas: a primeira às ${a.p} e a última às ${a.u}${a.cada ? `, de ${a.cada} em ${a.cada} min durante o dia` : ''}. O operador é ${a.op}.`,
    descricao: (a) => `${cap(a.modo)} de ${a.de} a ${a.para}: cerca de ${a.dur}. Hoje a primeira partida é às ${a.p} e a última às ${a.u}. Horário oficial e tempo real.`,
    proximas: 'Próximas partidas', semMais: 'Hoje já não há mais partidas.', duracao: 'Duração', primeira: 'Primeira hoje', ultima: 'Última hoje', porDia: 'Partidas hoje', cada: 'Durante o dia', cadaValor: (n) => `cada ${n} min`,
    aoVivo: 'Ver em tempo real', dicas: 'O que convém saber', precos: 'Bilhetes', precosTexto: 'Os preços mudam todos os anos. Vê o valor certo na página oficial:', precosLink: 'Preços oficiais', horario: 'Horário de hoje', ida: 'Ida', volta: 'Volta', notaHorario: (d) => `Horário oficial de ${d}. Pode mudar em feriados, greves ou obras.`,
    perguntas: 'Perguntas frequentes', qDura: (a, b) => `Quanto tempo demora de ${a} a ${b}?`, rDura: (d) => `Cerca de ${d}, segundo o horário oficial.`, qUltima: (a, b) => `A que horas é a última partida de ${a} para ${b}?`, rUltima: (h, d) => `Hoje, ${d}, é às ${h}.`,
    qGreve: (o) => `Há greve hoje em ${o}?`, greveSim: (o) => `Sim, há greve anunciada em ${o}. Confirma antes de saíres.`, greveNao: (o) => `Não há greve anunciada para hoje em ${o}.`, verGreves: 'Ver greves', mais: 'Outros trajetos', aeroportos: 'Aeroportos', atualizado: 'Atualizado',
  },
  en: {
    guias: 'Guides', todos: 'How to get around Portugal: transport guides', intro: 'The trips people ask about most, with the first and last departure, the journey time and today\'s timetable, straight from the official schedule.',
    modo: { metro: 'metro', comboio: 'train', autocarro: 'bus' }, titulo: (a, b, m) => `${a} to ${b} by ${m}`,
    resposta: (a) => `The ${a.modo} from ${a.de} to ${a.para} takes about ${a.dur}. There are ${a.n} departures today: the first at ${a.p} and the last at ${a.u}${a.cada ? `, every ${a.cada} min during the day` : ''}. It is run by ${a.op}.`,
    descricao: (a) => `${a.de} to ${a.para} by ${a.modo}: about ${a.dur}. First departure today at ${a.p}, last at ${a.u}. Official timetable and live times.`,
    proximas: 'Next departures', semMais: 'No more departures today.', duracao: 'Journey time', primeira: 'First today', ultima: 'Last today', porDia: 'Departures today', cada: 'During the day', cadaValor: (n) => `every ${n} min`,
    aoVivo: 'See it live', dicas: 'Good to know', precos: 'Tickets', precosTexto: 'Fares change every year. Check the current price on the official page:', precosLink: 'Official fares', horario: 'Today\'s timetable', ida: 'Outbound', volta: 'Return', notaHorario: (d) => `Official timetable for ${d}. It may change on public holidays, strikes or during works.`,
    perguntas: 'Questions people ask', qDura: (a, b) => `How long does it take from ${a} to ${b}?`, rDura: (d) => `About ${d}, according to the official timetable.`, qUltima: (a, b) => `What time is the last departure from ${a} to ${b}?`, rUltima: (h, d) => `Today, ${d}, it leaves at ${h}.`,
    qGreve: (o) => `Is there a strike at ${o} today?`, greveSim: (o) => `Yes, a strike has been announced at ${o}. Check before you leave.`, greveNao: (o) => `No strike has been announced at ${o} for today.`, verGreves: 'See strikes', mais: 'Other trips', aeroportos: 'Airports', atualizado: 'Updated',
  },
  es: {
    guias: 'Guías', todos: 'Cómo moverse por Portugal: guías de transporte', intro: 'Los trayectos que más se buscan, con la primera y la última salida, la duración y el horario de hoy, sacados del horario oficial.',
    modo: { metro: 'metro', comboio: 'tren', autocarro: 'autobús' }, titulo: (a, b, m) => `${a} – ${b} en ${m}`,
    resposta: (a) => `El ${a.modo} de ${a.de} a ${a.para} tarda unos ${a.dur}. Hoy hay ${a.n} salidas: la primera a las ${a.p} y la última a las ${a.u}${a.cada ? `, cada ${a.cada} min durante el día` : ''}. El operador es ${a.op}.`,
    descricao: (a) => `De ${a.de} a ${a.para} en ${a.modo}: unos ${a.dur}. Hoy, primera salida a las ${a.p} y última a las ${a.u}. Horario oficial y tiempo real.`,
    proximas: 'Próximas salidas', semMais: 'Hoy ya no hay más salidas.', duracao: 'Duración', primeira: 'Primera hoy', ultima: 'Última hoy', porDia: 'Salidas hoy', cada: 'Durante el día', cadaValor: (n) => `cada ${n} min`,
    aoVivo: 'Ver en tiempo real', dicas: 'Conviene saber', precos: 'Billetes', precosTexto: 'Los precios cambian cada año. Consulta el precio actual en la página oficial:', precosLink: 'Precios oficiales', horario: 'Horario de hoy', ida: 'Ida', volta: 'Vuelta', notaHorario: (d) => `Horario oficial del ${d}. Puede cambiar en festivos, huelgas u obras.`,
    perguntas: 'Preguntas frecuentes', qDura: (a, b) => `¿Cuánto se tarda de ${a} a ${b}?`, rDura: (d) => `Unos ${d}, según el horario oficial.`, qUltima: (a, b) => `¿A qué hora sale el último de ${a} a ${b}?`, rUltima: (h, d) => `Hoy, ${d}, sale a las ${h}.`,
    qGreve: (o) => `¿Hay huelga hoy en ${o}?`, greveSim: (o) => `Sí, hay huelga anunciada en ${o}. Compruébalo antes de salir.`, greveNao: (o) => `No hay huelga anunciada para hoy en ${o}.`, verGreves: 'Ver huelgas', mais: 'Otros trayectos', aeroportos: 'Aeropuertos', atualizado: 'Actualizado',
  },
  fr: {
    guias: 'Guides', todos: 'Se déplacer au Portugal : guides des transports', intro: 'Les trajets les plus demandés, avec le premier et le dernier départ, la durée et l\'horaire du jour, tirés de l\'horaire officiel.',
    modo: { metro: 'métro', comboio: 'train', autocarro: 'bus' }, titulo: (a, b, m) => `${a} – ${b} en ${m}`,
    resposta: (a) => `Le ${a.modo} de ${a.de} à ${a.para} met environ ${a.dur}. Il y a ${a.n} départs aujourd'hui : le premier à ${a.p} et le dernier à ${a.u}${a.cada ? `, toutes les ${a.cada} min en journée` : ''}. L'opérateur est ${a.op}.`,
    descricao: (a) => `De ${a.de} à ${a.para} en ${a.modo} : environ ${a.dur}. Aujourd'hui, premier départ à ${a.p}, dernier à ${a.u}. Horaire officiel et temps réel.`,
    proximas: 'Prochains départs', semMais: 'Plus aucun départ aujourd\'hui.', duracao: 'Durée', primeira: 'Premier aujourd\'hui', ultima: 'Dernier aujourd\'hui', porDia: 'Départs aujourd\'hui', cada: 'En journée', cadaValor: (n) => `toutes les ${n} min`,
    aoVivo: 'Voir en temps réel', dicas: 'Bon à savoir', precos: 'Billets', precosTexto: 'Les tarifs changent chaque année. Vérifiez le prix actuel sur la page officielle :', precosLink: 'Tarifs officiels', horario: 'Horaire du jour', ida: 'Aller', volta: 'Retour', notaHorario: (d) => `Horaire officiel du ${d}. Il peut changer les jours fériés, en cas de grève ou de travaux.`,
    perguntas: 'Questions fréquentes', qDura: (a, b) => `Combien de temps faut-il de ${a} à ${b} ?`, rDura: (d) => `Environ ${d}, selon l'horaire officiel.`, qUltima: (a, b) => `À quelle heure est le dernier départ de ${a} vers ${b} ?`, rUltima: (h, d) => `Aujourd'hui, ${d}, il part à ${h}.`,
    qGreve: (o) => `Y a-t-il une grève chez ${o} aujourd'hui ?`, greveSim: (o) => `Oui, une grève est annoncée chez ${o}. Vérifiez avant de partir.`, greveNao: (o) => `Aucune grève n'est annoncée chez ${o} pour aujourd'hui.`, verGreves: 'Voir les grèves', mais: 'Autres trajets', aeroportos: 'Aéroports', atualizado: 'Mis à jour',
  },
  de: {
    guias: 'Ratgeber', todos: 'Unterwegs in Portugal: Ratgeber zu Bus und Bahn', intro: 'Die meistgesuchten Strecken mit erster und letzter Abfahrt, Fahrzeit und dem heutigen Fahrplan, direkt aus dem offiziellen Fahrplan.',
    modo: { metro: 'Metro', comboio: 'Zug', autocarro: 'Bus' }, titulo: (a, b, m) => `${a} – ${b} mit ${m === 'Metro' ? 'der Metro' : `dem ${m}`}`,
    resposta: (a) => `${a.modo === 'Metro' ? 'Die Metro' : `Der ${a.modo}`} von ${a.de} nach ${a.para} braucht etwa ${a.dur}. Heute gibt es ${a.n} Abfahrten: die erste um ${a.p}, die letzte um ${a.u}${a.cada ? `, tagsüber alle ${a.cada} Min.` : ''}. Betreiber ist ${a.op}.`,
    descricao: (a) => `${a.de} – ${a.para}, ${a.modo}: etwa ${a.dur}. Heute erste Abfahrt um ${a.p}, letzte um ${a.u}. Offizieller Fahrplan und Echtzeit.`,
    proximas: 'Nächste Abfahrten', semMais: 'Heute keine Abfahrten mehr.', duracao: 'Fahrzeit', primeira: 'Erste heute', ultima: 'Letzte heute', porDia: 'Abfahrten heute', cada: 'Tagsüber', cadaValor: (n) => `alle ${n} Min.`,
    aoVivo: 'In Echtzeit ansehen', dicas: 'Gut zu wissen', precos: 'Fahrkarten', precosTexto: 'Die Preise ändern sich jedes Jahr. Den aktuellen Preis findest du auf der offiziellen Seite:', precosLink: 'Offizielle Preise', horario: 'Fahrplan heute', ida: 'Hinfahrt', volta: 'Rückfahrt', notaHorario: (d) => `Offizieller Fahrplan für ${d}. An Feiertagen, bei Streiks oder Bauarbeiten kann er abweichen.`,
    perguntas: 'Häufige Fragen', qDura: (a, b) => `Wie lange dauert es von ${a} nach ${b}?`, rDura: (d) => `Etwa ${d} laut offiziellem Fahrplan.`, qUltima: (a, b) => `Wann ist die letzte Abfahrt von ${a} nach ${b}?`, rUltima: (h, d) => `Heute, ${d}, um ${h}.`,
    qGreve: (o) => `Wird heute bei ${o} gestreikt?`, greveSim: (o) => `Ja, bei ${o} ist ein Streik angekündigt. Schau vor der Abfahrt nach.`, greveNao: (o) => `Für heute ist bei ${o} kein Streik angekündigt.`, verGreves: 'Streiks ansehen', mais: 'Weitere Strecken', aeroportos: 'Flughäfen', atualizado: 'Aktualisiert',
  },
  it: {
    guias: 'Guide', todos: 'Muoversi in Portogallo: guide ai trasporti', intro: 'I tragitti più cercati, con la prima e l\'ultima partenza, la durata e l\'orario di oggi, presi dall\'orario ufficiale.',
    modo: { metro: 'metro', comboio: 'treno', autocarro: 'autobus' }, titulo: (a, b, m) => `${a} – ${b} in ${m}`,
    resposta: (a) => `Da ${a.de} a ${a.para} in ${a.modo} ci vogliono circa ${a.dur}. Oggi ci sono ${a.n} partenze: la prima alle ${a.p} e l'ultima alle ${a.u}${a.cada ? `, ogni ${a.cada} min durante il giorno` : ''}. L'operatore è ${a.op}.`,
    descricao: (a) => `Da ${a.de} a ${a.para} in ${a.modo}: circa ${a.dur}. Oggi prima partenza alle ${a.p}, ultima alle ${a.u}. Orario ufficiale e tempo reale.`,
    proximas: 'Prossime partenze', semMais: 'Oggi non ci sono più partenze.', duracao: 'Durata', primeira: 'Prima oggi', ultima: 'Ultima oggi', porDia: 'Partenze oggi', cada: 'Durante il giorno', cadaValor: (n) => `ogni ${n} min`,
    aoVivo: 'Vedi in tempo reale', dicas: 'Da sapere', precos: 'Biglietti', precosTexto: 'I prezzi cambiano ogni anno. Controlla quello attuale sulla pagina ufficiale:', precosLink: 'Tariffe ufficiali', horario: 'Orario di oggi', ida: 'Andata', volta: 'Ritorno', notaHorario: (d) => `Orario ufficiale di ${d}. Può cambiare nei festivi, in caso di sciopero o di lavori.`,
    perguntas: 'Domande frequenti', qDura: (a, b) => `Quanto ci vuole da ${a} a ${b}?`, rDura: (d) => `Circa ${d}, secondo l'orario ufficiale.`, qUltima: (a, b) => `A che ora è l'ultima partenza da ${a} per ${b}?`, rUltima: (h, d) => `Oggi, ${d}, parte alle ${h}.`,
    qGreve: (o) => `C'è sciopero oggi di ${o}?`, greveSim: (o) => `Sì, è annunciato uno sciopero di ${o}. Controlla prima di partire.`, greveNao: (o) => `Per oggi non è annunciato nessuno sciopero di ${o}.`, verGreves: 'Vedi scioperi', mais: 'Altri tragitti', aeroportos: 'Aeroporti', atualizado: 'Aggiornato',
  },
  nl: {
    guias: 'Reisgidsen', todos: 'Reizen in Portugal: gidsen voor het openbaar vervoer', intro: 'De meest gezochte trajecten, met de eerste en laatste rit, de reistijd en de dienstregeling van vandaag, rechtstreeks uit de officiële dienstregeling.',
    modo: { metro: 'metro', comboio: 'trein', autocarro: 'bus' }, titulo: (a, b, m) => `${a} – ${b} met de ${m}`,
    resposta: (a) => `De ${a.modo} van ${a.de} naar ${a.para} doet er ongeveer ${a.dur} over. Vandaag zijn er ${a.n} ritten: de eerste om ${a.p} en de laatste om ${a.u}${a.cada ? `, overdag elke ${a.cada} min` : ''}. De vervoerder is ${a.op}.`,
    descricao: (a) => `${a.de} naar ${a.para} met de ${a.modo}: ongeveer ${a.dur}. Vandaag eerste rit om ${a.p}, laatste om ${a.u}. Officiële dienstregeling en live tijden.`,
    proximas: 'Volgende vertrektijden', semMais: 'Vandaag geen ritten meer.', duracao: 'Reistijd', primeira: 'Eerste vandaag', ultima: 'Laatste vandaag', porDia: 'Ritten vandaag', cada: 'Overdag', cadaValor: (n) => `elke ${n} min`,
    aoVivo: 'Live bekijken', dicas: 'Goed om te weten', precos: 'Kaartjes', precosTexto: 'De prijzen veranderen elk jaar. Bekijk de actuele prijs op de officiële pagina:', precosLink: 'Officiële tarieven', horario: 'Dienstregeling van vandaag', ida: 'Heen', volta: 'Terug', notaHorario: (d) => `Officiële dienstregeling voor ${d}. Kan afwijken op feestdagen, bij stakingen of werkzaamheden.`,
    perguntas: 'Veelgestelde vragen', qDura: (a, b) => `Hoe lang duurt het van ${a} naar ${b}?`, rDura: (d) => `Ongeveer ${d}, volgens de officiële dienstregeling.`, qUltima: (a, b) => `Hoe laat vertrekt de laatste van ${a} naar ${b}?`, rUltima: (h, d) => `Vandaag, ${d}, om ${h}.`,
    qGreve: (o) => `Is er vandaag een staking bij ${o}?`, greveSim: (o) => `Ja, er is een staking aangekondigd bij ${o}. Controleer het voor je vertrekt.`, greveNao: (o) => `Voor vandaag is er geen staking aangekondigd bij ${o}.`, verGreves: 'Stakingen bekijken', mais: 'Andere trajecten', aeroportos: 'Luchthavens', atualizado: 'Bijgewerkt',
  },
  pl: {
    guias: 'Poradniki', todos: 'Transport w Portugalii: poradniki', intro: 'Najczęściej szukane trasy: pierwszy i ostatni kurs, czas przejazdu i dzisiejszy rozkład, prosto z oficjalnego rozkładu.',
    modo: { metro: 'metro', comboio: 'pociąg', autocarro: 'autobus' }, titulo: (a, b, m) => `${a} – ${b}: ${m}`,
    resposta: (a) => `Trasa ${a.de} – ${a.para} (${a.modo}) zajmuje około ${a.dur}. Liczba kursów dziś: ${a.n}. Pierwszy o ${a.p}, ostatni o ${a.u}${a.cada ? `, w ciągu dnia co ${a.cada} min` : ''}. Przewoźnik: ${a.op}.`,
    descricao: (a) => `${a.de} – ${a.para}, ${a.modo}: około ${a.dur}. Dziś pierwszy kurs o ${a.p}, ostatni o ${a.u}. Oficjalny rozkład i czas rzeczywisty.`,
    proximas: 'Najbliższe odjazdy', semMais: 'Dziś nie ma już odjazdów.', duracao: 'Czas przejazdu', primeira: 'Pierwszy dziś', ultima: 'Ostatni dziś', porDia: 'Kursy dziś', cada: 'W ciągu dnia', cadaValor: (n) => `co ${n} min`,
    aoVivo: 'Zobacz na żywo', dicas: 'Warto wiedzieć', precos: 'Bilety', precosTexto: 'Ceny zmieniają się co roku. Aktualną cenę sprawdzisz na oficjalnej stronie:', precosLink: 'Oficjalny cennik', horario: 'Dzisiejszy rozkład', ida: 'Tam', volta: 'Z powrotem', notaHorario: (d) => `Oficjalny rozkład na ${d}. Może się zmienić w święta, w czasie strajku lub robót.`,
    perguntas: 'Częste pytania', qDura: (a, b) => `Ile trwa przejazd ${a} – ${b}?`, rDura: (d) => `Około ${d} według oficjalnego rozkładu.`, qUltima: (a, b) => `O której jest ostatni kurs ${a} – ${b}?`, rUltima: (h, d) => `Dziś, ${d}, odjeżdża o ${h}.`,
    qGreve: (o) => `Czy dziś jest strajk (${o})?`, greveSim: (o) => `Tak, zapowiedziano strajk (${o}). Sprawdź przed wyjściem.`, greveNao: (o) => `Na dziś nie zapowiedziano strajku (${o}).`, verGreves: 'Zobacz strajki', mais: 'Inne trasy', aeroportos: 'Lotniska', atualizado: 'Aktualizacja',
  },
};
/** Endereço de um guia: /guias/<slug> em português, /en/guides/<slug> em inglês… */
export const PASTA_GUIAS: PorLingua = { pt: 'guias', en: 'guides', es: 'guias', fr: 'guides', de: 'ratgeber', it: 'guide', nl: 'gidsen', pl: 'poradniki' };
export const caminhoGuias = (l: Idioma): string => `${l === 'pt' ? '' : `/${l}`}/${PASTA_GUIAS[l]}`;
export const caminhoGuia = (g: Guia, l: Idioma): string => `${caminhoGuias(l)}/${g.slug[l]}`;
/** Aceita o slug de qualquer língua (quem muda a língua no endereço à mão vai parar ao guia certo) */
export const guiaPorSlug = (slug: string): Guia | undefined => GUIAS.find((g) => g.id === slug || Object.values(g.slug).includes(slug));
