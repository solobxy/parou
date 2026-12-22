// Frases das páginas do servidor em espanhol, italiano, neerlandês e polaco (a chave é a frase inglesa).
// Só existem para o que essas línguas têm mesmo: página inicial, guias e greves (o resto do site abre em inglês).
export const FRASES_NOVAS: Record<string, [es: string, it: string, nl: string, pl: string]> = {
  'PAROU — home': ['PAROU — inicio', 'PAROU — home', 'PAROU — startpagina', 'PAROU — strona główna'],
  Home: ['Inicio', 'Home', 'Start', 'Start'],
  Lines: ['Líneas', 'Linee', 'Lijnen', 'Linie'],
  'Open the app': ['Abrir la app', 'Apri l\'app', 'App openen', 'Otwórz aplikację'],
  'You are here': ['Estás en', 'Sei qui', 'Je bent hier', 'Jesteś tutaj'],
  Nearby: ['Cerca de mí', 'Vicino a me', 'In de buurt', 'W pobliżu'],
  'Lines and timetables': ['Líneas y horarios', 'Linee e orari', 'Lijnen en dienstregelingen', 'Linie i rozkłady'],
  Cities: ['Ciudades', 'Città', 'Steden', 'Miasta'],
  Strikes: ['Huelgas', 'Scioperi', 'Stakingen', 'Strajki'],
  Fires: ['Incendios', 'Incendi', 'Branden', 'Pożary'],
  Alerts: ['Alertas', 'Avvisi', 'Meldingen', 'Alerty'],
  Map: ['Mapa', 'Mappa', 'Kaart', 'Mapa'],
  About: ['Sobre PAROU', 'Informazioni', 'Over PAROU', 'O PAROU'],
  Privacy: ['Privacidad', 'Privacy', 'Privacy', 'Prywatność'],
  Terms: ['Condiciones', 'Termini', 'Voorwaarden', 'Regulamin'],
  'Delete account': ['Eliminar cuenta', 'Elimina account', 'Account verwijderen', 'Usuń konto'],
  Contact: ['Contacto', 'Contatti', 'Contact', 'Kontakt'],
  Operators: ['Operadores', 'Operatori', 'Vervoerders', 'Przewoźnicy'],
  'Made by': ['Hecho por', 'Realizzato da', 'Gemaakt door', 'Autor:'],
  Language: ['Idioma', 'Lingua', 'Taal', 'Język'],
  'Free and non-profit. Official timetables published by the operators (GTFS) and by IMT; they can change without notice — if in doubt, check with the operator.': [
    'Gratis y sin ánimo de lucro. Horarios oficiales publicados por los operadores (GTFS) y por el IMT; pueden cambiar sin aviso. En caso de duda, pregunta al operador.',
    'Gratuita e senza scopo di lucro. Orari ufficiali pubblicati dagli operatori (GTFS) e dall\'IMT; possono cambiare senza preavviso. In caso di dubbio, chiedi all\'operatore.',
    'Gratis en zonder winstoogmerk. Officiële dienstregelingen van de vervoerders (GTFS) en het IMT; ze kunnen zonder aankondiging wijzigen. Vraag het bij twijfel na bij de vervoerder.',
    'Bezpłatna i niekomercyjna. Oficjalne rozkłady publikowane przez przewoźników (GTFS) i IMT; mogą się zmienić bez uprzedzenia. W razie wątpliwości zapytaj przewoźnika.'],
  Bus: ['Autobús', 'Autobus', 'Bus', 'Autobus'],
  Metro: ['Metro', 'Metro', 'Metro', 'Metro'],
  Train: ['Tren', 'Treno', 'Trein', 'Pociąg'],
  Boat: ['Barco', 'Traghetto', 'Veerboot', 'Prom'],
  Tram: ['Tranvía', 'Tram', 'Tram', 'Tramwaj'],
  // ---- página inicial
  'Is PAROU free?': ['¿PAROU es gratis?', 'PAROU è gratuita?', 'Is PAROU gratis?', 'Czy PAROU jest bezpłatna?'],
  'Yes. PAROU is free, has no ads and is non-profit. You can use it in the browser or install it on your phone.': [
    'Sí. PAROU es gratis, no tiene anuncios ni ánimo de lucro. Puedes usarla en el navegador o instalarla en el móvil.',
    'Sì. PAROU è gratuita, senza pubblicità e senza scopo di lucro. Puoi usarla nel browser o installarla sul telefono.',
    'Ja. PAROU is gratis, zonder reclame en zonder winstoogmerk. Je gebruikt de app in de browser of installeert hem op je telefoon.',
    'Tak. PAROU jest bezpłatna, bez reklam i niekomercyjna. Możesz jej używać w przeglądarce lub zainstalować na telefonie.'],
  'Which cities and operators does it cover?': ['¿Qué ciudades y operadores cubre?', 'Quali città e operatori copre?', 'Welke steden en vervoerders zitten erin?', 'Jakie miasta i przewoźników obejmuje?'],
  'Does it show real-time arrivals?': ['¿Muestra las llegadas en tiempo real?', 'Mostra gli arrivi in tempo reale?', 'Toont de app live aankomsttijden?', 'Czy pokazuje przyjazdy na żywo?'],
  'Can it plan a trip from A to B?': ['¿Puede planificar un viaje de A a B?', 'Può pianificare un viaggio da A a B?', 'Kan de app een reis van A naar B plannen?', 'Czy zaplanuje trasę z A do B?'],
  'Yes. Type where you want to go (a street, a shopping centre, a monument) and PAROU shows the best bus, metro, train and ferry connections with today\'s timetables, including the walking parts.': [
    'Sí. Escribe adónde quieres ir (una calle, un centro comercial, un monumento) y PAROU te muestra las mejores conexiones de autobús, metro, tren y barco con los horarios de hoy, incluidos los tramos a pie.',
    'Sì. Scrivi dove vuoi andare (una via, un centro commerciale, un monumento) e PAROU ti mostra i migliori collegamenti in autobus, metro, treno e traghetto con gli orari di oggi, compresi i tratti a piedi.',
    'Ja. Typ waar je heen wilt (een straat, een winkelcentrum, een monument) en PAROU toont de beste verbindingen met bus, metro, trein en veerboot volgens de dienstregeling van vandaag, inclusief de stukken te voet.',
    'Tak. Wpisz cel (ulicę, centrum handlowe, zabytek), a PAROU pokaże najlepsze połączenia autobusem, metrem, pociągiem i promem według dzisiejszych rozkładów, razem z odcinkami pieszo.'],
  'Does it warn about strikes?': ['¿Avisa de las huelgas?', 'Avvisa degli scioperi?', 'Waarschuwt de app voor stakingen?', 'Czy ostrzega o strajkach?'],
  'Yes. Transport strikes, weather warnings and wildfires near you are shown in the app, and you can get notifications on your phone.': [
    'Sí. La app muestra las huelgas de transporte, los avisos meteorológicos y los incendios cerca de ti, y puedes recibir avisos en el móvil.',
    'Sì. L\'app mostra gli scioperi dei trasporti, le allerte meteo e gli incendi vicino a te, e puoi ricevere notifiche sul telefono.',
    'Ja. De app toont stakingen, weerwaarschuwingen en natuurbranden bij jou in de buurt, en je kunt meldingen op je telefoon krijgen.',
    'Tak. Aplikacja pokazuje strajki, ostrzeżenia pogodowe i pożary w okolicy, a powiadomienia możesz dostawać na telefon.'],
  'PAROU — buses, metro and trains in Portugal, in real time': [
    'PAROU: autobuses, metro y trenes de Portugal en tiempo real',
    'PAROU: autobus, metro e treni in Portogallo in tempo reale',
    'PAROU: bussen, metro en treinen in Portugal, live',
    'PAROU: autobusy, metro i pociągi w Portugalii na żywo'],
  'See what is coming near you right now, plan your trip and check the timetables of buses, metro, trains and ferries all over Portugal. Free, no ads, no sign-up.': [
    'Mira qué pasa cerca de ti ahora mismo, planifica tu viaje y consulta los horarios de autobús, metro, tren y barco de todo Portugal. Gratis, sin anuncios y sin registro.',
    'Guarda cosa passa vicino a te in questo momento, pianifica il viaggio e consulta gli orari di autobus, metro, treni e traghetti in tutto il Portogallo. Gratis, senza pubblicità e senza registrazione.',
    'Bekijk wat er nu bij jou in de buurt rijdt, plan je reis en raadpleeg de dienstregelingen van bus, metro, trein en veerboot in heel Portugal. Gratis, zonder reclame en zonder account.',
    'Sprawdź, co teraz jedzie w pobliżu, zaplanuj trasę i zobacz rozkłady autobusów, metra, pociągów i promów w całej Portugalii. Za darmo, bez reklam i bez rejestracji.'],
  'Open PAROU': ['Abrir PAROU', 'Apri PAROU', 'PAROU openen', 'Otwórz PAROU'],
  'Timetables by operator': ['Horarios por operador', 'Orari per operatore', 'Dienstregeling per vervoerder', 'Rozkłady według przewoźnika'],
  'By city': ['Por ciudad', 'Per città', 'Per stad', 'Według miasta'],
  'all cities': ['todas las ciudades', 'tutte le città', 'alle steden', 'wszystkie miasta'],
  'Strikes and wildfires': ['Huelgas e incendios', 'Scioperi e incendi', 'Stakingen en natuurbranden', 'Strajki i pożary'],
  'Public transport strikes in Portugal': ['Huelgas de transporte público en Portugal', 'Scioperi dei trasporti pubblici in Portogallo', 'Stakingen in het openbaar vervoer in Portugal', 'Strajki transportu publicznego w Portugalii'],
  'Active wildfires today': ['Incendios activos hoy', 'Incendi attivi oggi', 'Actieve natuurbranden vandaag', 'Aktywne pożary dzisiaj'],
  Questions: ['Preguntas', 'Domande', 'Vragen', 'Pytania'],
  'PAROU — real-time buses, metro and trains in Portugal (Lisbon, Porto…)': [
    'Transporte público en Portugal en tiempo real: Lisboa, Oporto | PAROU',
    'Trasporti in Portogallo in tempo reale: Lisbona, Porto | PAROU',
    'Openbaar vervoer in Portugal live: Lissabon, Porto | PAROU',
    'Transport w Portugalii na żywo: Lizbona, Porto | PAROU'],
  'Free public transport app for Portugal: real-time buses, metro, trains and ferries in Lisbon, Porto and beyond, journey planner and strikes.': [
    'App gratis de transporte público de Portugal: autobuses, metro, trenes y barcos en tiempo real en Lisboa, Oporto y más, con planificador y huelgas.',
    'App gratuita dei trasporti in Portogallo: autobus, metro, treni e traghetti in tempo reale a Lisbona, Porto e oltre, con pianificatore e scioperi.',
    'Gratis app voor het openbaar vervoer in Portugal: live bussen, metro, treinen en veerboten in Lissabon, Porto en verder, met reisplanner.',
    'Bezpłatna aplikacja transportowa dla Portugalii: autobusy, metro, pociągi i promy na żywo w Lizbonie, Porto i nie tylko, z planerem podróży.'],
  '# line': ['# línea', '# linea', '# lijn', '# linia'],
  '# lines': ['# líneas', '# linee', '# lijnen', 'liczba linii: #'],
  'Lisbon, Porto, Braga, Coimbra, the Algarve, Madeira and more: # operators, including Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP and CP trains.': [
    'Lisboa, Oporto, Braga, Coímbra, el Algarve, Madeira y más: # operadores, entre ellos Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP y los trenes CP.',
    'Lisbona, Porto, Braga, Coimbra, l\'Algarve, Madeira e altro: # operatori, tra cui Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP e i treni CP.',
    'Lissabon, Porto, Braga, Coimbra, de Algarve, Madeira en meer: # vervoerders, waaronder Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP en de treinen van CP.',
    'Lizbona, Porto, Braga, Coimbra, Algarve, Madera i więcej. Liczba przewoźników: #, w tym Carris, Carris Metropolitana, Metro de Lisboa, Metro do Porto, STCP i pociągi CP.'],
  'Yes, wherever the operator publishes it (for example Carris, Carris Metropolitana, STCP and Metro de Lisboa). Elsewhere it shows the official timetable.': [
    'Sí, siempre que el operador lo publica (por ejemplo Carris, Carris Metropolitana, STCP y Metro de Lisboa). En los demás casos muestra el horario oficial.',
    'Sì, dove l\'operatore lo pubblica (per esempio Carris, Carris Metropolitana, STCP e Metro de Lisboa). Altrove mostra l\'orario ufficiale.',
    'Ja, overal waar de vervoerder die deelt (bijvoorbeeld Carris, Carris Metropolitana, STCP en Metro de Lisboa). Elders toont de app de officiële dienstregeling.',
    'Tak, wszędzie tam, gdzie przewoźnik je udostępnia (na przykład Carris, Carris Metropolitana, STCP i Metro de Lisboa). W pozostałych miejscach pokazuje oficjalny rozkład.'],
  // ---- estados das greves
  'Strike under way': ['Huelga en curso', 'Sciopero in corso', 'Staking bezig', 'Trwa strajk'],
  'Strike announced': ['Huelga anunciada', 'Sciopero annunciato', 'Staking aangekondigd', 'Zapowiedziany strajk'],
  'Strike in the news': ['Huelga en las noticias', 'Sciopero nelle notizie', 'Staking in het nieuws', 'Strajk w wiadomościach'],
  'No strike announced': ['Sin huelga anunciada', 'Nessuno sciopero annunciato', 'Geen staking aangekondigd', 'Brak zapowiedzi strajku'],
  'Not confirmed': ['Sin confirmar', 'Non confermato', 'Niet bevestigd', 'Niepotwierdzone'],
  until: ['hasta el', 'fino al', 'tot', 'do'],
  to: ['al', 'al', 't/m', 'do'],
  and: ['y', 'e', 'en', 'i'],
  // ---- erros
  'Page not found': ['Página no encontrada', 'Pagina non trovata', 'Pagina niet gevonden', 'Nie znaleziono strony'],
  'Page not found | PAROU': ['Página no encontrada | PAROU', 'Pagina non trovata | PAROU', 'Pagina niet gevonden | PAROU', 'Nie znaleziono strony | PAROU'],
  'This page does not exist or has moved.': ['Esta página no existe o ha cambiado de sitio.', 'Questa pagina non esiste o è stata spostata.', 'Deze pagina bestaat niet of is verplaatst.', 'Ta strona nie istnieje lub została przeniesiona.'],
  'This line or stop does not exist or has been renamed.': ['Esta página no existe o ha cambiado de nombre.', 'Questa pagina non esiste o ha cambiato nome.', 'Deze pagina bestaat niet of heeft een andere naam.', 'Ta strona nie istnieje lub zmieniła nazwę.'],
  'See all lines': ['Ver todas las líneas', 'Vedi tutte le linee', 'Alle lijnen bekijken', 'Zobacz wszystkie linie'],
  'Updating the timetables…': ['Actualizando los horarios…', 'Aggiornamento degli orari…', 'Dienstregeling wordt bijgewerkt…', 'Aktualizujemy rozkłady…'],
  'Updating the timetables | PAROU': ['Actualizando los horarios | PAROU', 'Aggiornamento degli orari | PAROU', 'Dienstregeling wordt bijgewerkt | PAROU', 'Aktualizujemy rozkłady | PAROU'],
  'PAROU is updating the timetables. Try again in a minute.': ['PAROU está actualizando los horarios. Vuelve a intentarlo en un minuto.', 'PAROU sta aggiornando gli orari. Riprova tra un minuto.', 'PAROU werkt de dienstregeling bij. Probeer het over een minuut opnieuw.', 'PAROU aktualizuje rozkłady. Spróbuj ponownie za minutę.'],
  'Try again in a minute.': ['Vuelve a intentarlo en un minuto.', 'Riprova tra un minuto.', 'Probeer het over een minuut opnieuw.', 'Spróbuj ponownie za minutę.'],
};

/** A página das greves nas línguas novas: curta, com a resposta primeiro (os avisos dos operadores estão em português) */
export interface TextosGreves {
  titulo: string; h1: string; descricao: string; sub: (h: string) => string; sim: (xs: string) => string; nao: string; proximas: (xs: string) => string; nenhuma: string; semDados: string;
  porOperador: string; anunciadas: string; aviso: string; minimos: string; minimosTexto: string; qAlterna: string; rAlterna: string; qHoje: string; e: string; ate: string;
}
export const GREVES_NOVAS: Record<'es' | 'it' | 'nl' | 'pl', TextosGreves> = {
  es: {
    titulo: 'Huelga de transporte en Portugal hoy: metro, trenes, autobuses | PAROU', h1: 'Huelgas de transporte en Portugal: hoy y próximos días',
    descricao: '¿Hay huelga de transporte en Portugal hoy? Huelgas anunciadas en el metro de Lisboa y Oporto, trenes CP, Carris y STCP, con fechas.',
    sub: (h) => `Trenes CP, metro de Lisboa y de Oporto, Carris, STCP, Fertagus, barcos y otros. Actualizado: ${h}.`,
    sim: (x) => `Sí: hoy hay huelga en ${x}.`, nao: 'Hoy no hay ninguna huelga de transporte público en curso en Portugal.', proximas: (x) => `Huelgas anunciadas: ${x}.`, nenhuma: 'Ningún operador ha anunciado huelgas para los próximos días.', semDados: 'Ahora mismo no podemos confirmarlo: consulta la web del operador antes de salir.',
    porOperador: 'Huelga por operador', anunciadas: 'Huelgas anunciadas por los operadores', aviso: 'Aviso oficial (en portugués)',
    minimos: 'Servicios mínimos y alternativas', minimosTexto: 'En Portugal un tribunal arbitral puede fijar servicios mínimos. Los días de huelga, abre PAROU y mira los vehículos que de verdad circulan cerca de ti: donde el operador publica el tiempo real, los ves en el mapa.',
    qHoje: '¿Hay huelga de transporte en Portugal hoy?', qAlterna: '¿Cómo sé qué funciona durante una huelga?', rAlterna: 'Abre PAROU, elige tu parada y mira las salidas en tiempo real. Si un operador está en huelga, prueba con otro: en Lisboa y Oporto hay metro, autobuses, trenes y barcos de empresas distintas.', e: 'y', ate: 'hasta',
  },
  it: {
    titulo: 'Sciopero trasporti in Portogallo oggi: metro, treni, autobus | PAROU', h1: 'Scioperi dei trasporti in Portogallo: oggi e prossimi giorni',
    descricao: 'C\'è sciopero dei trasporti in Portogallo oggi? Scioperi annunciati per la metro di Lisbona e Porto, i treni CP, Carris e STCP, con le date.',
    sub: (h) => `Treni CP, metro di Lisbona e di Porto, Carris, STCP, Fertagus, traghetti e altri. Aggiornato: ${h}.`,
    sim: (x) => `Sì: oggi c'è sciopero: ${x}.`, nao: 'Oggi in Portogallo non è in corso nessuno sciopero dei trasporti pubblici.', proximas: (x) => `Scioperi annunciati: ${x}.`, nenhuma: 'Nessun operatore ha annunciato scioperi per i prossimi giorni.', semDados: 'In questo momento non possiamo confermarlo: controlla il sito dell\'operatore prima di uscire.',
    porOperador: 'Sciopero per operatore', anunciadas: 'Scioperi annunciati dagli operatori', aviso: 'Avviso ufficiale (in portoghese)',
    minimos: 'Servizi minimi e alternative', minimosTexto: 'In Portogallo un collegio arbitrale può fissare i servizi minimi. Nei giorni di sciopero apri PAROU e guarda i mezzi che circolano davvero vicino a te: dove l\'operatore pubblica il tempo reale, li vedi sulla mappa.',
    qHoje: 'C\'è sciopero dei trasporti in Portogallo oggi?', qAlterna: 'Come faccio a sapere cosa funziona durante uno sciopero?', rAlterna: 'Apri PAROU, scegli la fermata e guarda le partenze in tempo reale. Se un operatore è in sciopero, prova con un altro: a Lisbona e a Porto metro, autobus, treni e traghetti sono di aziende diverse.', e: 'e', ate: 'fino al',
  },
  nl: {
    titulo: 'Staking openbaar vervoer Portugal vandaag: metro, trein, bus | PAROU', h1: 'Stakingen in het openbaar vervoer in Portugal: vandaag en komende dagen',
    descricao: 'Is er vandaag een staking in het openbaar vervoer in Portugal? Aangekondigde stakingen bij metro Lissabon en Porto, CP, Carris en STCP, met data.',
    sub: (h) => `CP-treinen, metro van Lissabon en Porto, Carris, STCP, Fertagus, veerboten en andere. Bijgewerkt: ${h}.`,
    sim: (x) => `Ja: vandaag wordt er gestaakt bij ${x}.`, nao: 'Vandaag is er geen staking in het openbaar vervoer in Portugal.', proximas: (x) => `Aangekondigde stakingen: ${x}.`, nenhuma: 'Geen enkele vervoerder heeft stakingen aangekondigd voor de komende dagen.', semDados: 'We kunnen het nu niet bevestigen: kijk op de site van de vervoerder voor je vertrekt.',
    porOperador: 'Staking per vervoerder', anunciadas: 'Door vervoerders aangekondigde stakingen', aviso: 'Officieel bericht (in het Portugees)',
    minimos: 'Minimumdienst en alternatieven', minimosTexto: 'In Portugal kan een scheidsgerecht een minimumdienst opleggen. Open op stakingsdagen PAROU en kijk welke voertuigen echt rijden bij jou in de buurt: waar de vervoerder live gegevens deelt, zie je ze op de kaart.',
    qHoje: 'Is er vandaag een staking in het openbaar vervoer in Portugal?', qAlterna: 'Hoe weet ik wat er rijdt tijdens een staking?', rAlterna: 'Open PAROU, kies je halte en bekijk de live vertrektijden. Staakt een vervoerder, probeer dan een andere: in Lissabon en Porto zijn metro, bussen, treinen en veerboten van verschillende bedrijven.', e: 'en', ate: 'tot',
  },
  pl: {
    titulo: 'Strajk transportu w Portugalii dzisiaj: metro, pociągi | PAROU', h1: 'Strajki transportu w Portugalii: dziś i w najbliższych dniach',
    descricao: 'Czy dziś jest strajk transportu w Portugalii? Zapowiedziane strajki: metro w Lizbonie i Porto, pociągi CP, Carris i STCP, z datami.',
    sub: (h) => `Pociągi CP, metro w Lizbonie i Porto, Carris, STCP, Fertagus, promy i inni. Aktualizacja: ${h}.`,
    sim: (x) => `Tak, dziś trwa strajk: ${x}.`, nao: 'Dziś w Portugalii nie trwa żaden strajk transportu publicznego.', proximas: (x) => `Zapowiedziane strajki: ${x}.`, nenhuma: 'Żaden przewoźnik nie zapowiedział strajków na najbliższe dni.', semDados: 'Nie możemy tego teraz potwierdzić: przed wyjściem sprawdź stronę przewoźnika.',
    porOperador: 'Strajk według przewoźnika', anunciadas: 'Strajki zapowiedziane przez przewoźników', aviso: 'Oficjalny komunikat (po portugalsku)',
    minimos: 'Obsługa minimalna i alternatywy', minimosTexto: 'W Portugalii sąd arbitrażowy może nakazać obsługę minimalną. W dniu strajku otwórz PAROU i sprawdź, co naprawdę jeździ w pobliżu: jeśli przewoźnik udostępnia dane na żywo, zobaczysz pojazdy na mapie.',
    qHoje: 'Czy dziś jest strajk transportu w Portugalii?', qAlterna: 'Skąd mam wiedzieć, co jeździ podczas strajku?', rAlterna: 'Otwórz PAROU, wybierz przystanek i sprawdź odjazdy na żywo. Jeśli jeden przewoźnik strajkuje, spróbuj innego: w Lizbonie i Porto metro, autobusy, pociągi i promy należą do różnych firm.', e: 'i', ate: 'do',
  },
};

/** A tradução de uma frase inglesa; os números trocam-se por # para «12 lines» e «13 lines» serem a mesma frase */
export function fraseNova(ingles: string, i: number): string {
  const direta = FRASES_NOVAS[ingles]?.[i];
  if (direta) return direta;
  const ns = ingles.match(/\d+/g);
  const m = ns && FRASES_NOVAS[ingles.replace(/\d+/g, '#')]?.[i];
  return m ? m.replace(/#/g, () => ns.shift() || '') : ingles;
}
