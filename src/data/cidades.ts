// Cidades com página própria e que a pessoa pode escolher como "as minhas cidades" (a app filtra as linhas por elas).
// raioKm: as paragens a esta distância do centro contam como "da cidade".
export interface Cidade { slug: string; nome: string; lat: number; lon: number; raioKm: number }

/** As primeiras, mais procuradas, vêm antes; as outras sedes de concelho seguem por ordem alfabética */
export const N_CIDADES_PRINCIPAIS = 51;
export const CIDADES: Cidade[] = [
  ['lisboa', 'Lisboa', 38.7223, -9.1393, 6], ['porto', 'Porto', 41.1579, -8.6291, 5], ['braga', 'Braga', 41.5454, -8.4265, 5],
  ['coimbra', 'Coimbra', 40.2033, -8.4103, 5], ['aveiro', 'Aveiro', 40.6405, -8.6538, 4], ['faro', 'Faro', 37.0194, -7.9322, 4],
  ['setubal', 'Setúbal', 38.5244, -8.8882, 4], ['leiria', 'Leiria', 39.7438, -8.8078, 4], ['viseu', 'Viseu', 40.6575, -7.9143, 4],
  ['evora', 'Évora', 38.5714, -7.907, 3], ['santarem', 'Santarém', 39.2369, -8.6855, 3], ['viana-do-castelo', 'Viana do Castelo', 41.6932, -8.8329, 4],
  ['vila-real', 'Vila Real', 41.3006, -7.7441, 3], ['braganca', 'Bragança', 41.8058, -6.7572, 3], ['guarda', 'Guarda', 40.5373, -7.2658, 3],
  ['castelo-branco', 'Castelo Branco', 39.8222, -7.4932, 3], ['portalegre', 'Portalegre', 39.2938, -7.4312, 3], ['beja', 'Beja', 38.0151, -7.8632, 3],
  ['funchal', 'Funchal', 32.6500, -16.9089, 5], ['ponta-delgada', 'Ponta Delgada', 37.7412, -25.6756, 4],
  ['maia', 'Maia', 41.2357, -8.6199, 5], ['matosinhos', 'Matosinhos', 41.1844, -8.6963, 4], ['vila-nova-de-gaia', 'Vila Nova de Gaia', 41.1239, -8.6118, 5],
  ['gondomar', 'Gondomar', 41.1446, -8.5323, 4], ['valongo', 'Valongo', 41.1886, -8.4983, 4], ['povoa-de-varzim', 'Póvoa de Varzim', 41.3804, -8.7609, 4],
  ['vila-do-conde', 'Vila do Conde', 41.3533, -8.7472, 4], ['espinho', 'Espinho', 41.0076, -8.6410, 3], ['guimaraes', 'Guimarães', 41.4425, -8.2918, 4],
  ['vila-nova-de-famalicao', 'Vila Nova de Famalicão', 41.4076, -8.5198, 4], ['santa-maria-da-feira', 'Santa Maria da Feira', 40.9268, -8.5436, 4],
  ['amadora', 'Amadora', 38.7538, -9.2308, 3], ['sintra', 'Sintra', 38.8029, -9.3817, 6], ['cascais', 'Cascais', 38.6979, -9.4215, 5],
  ['oeiras', 'Oeiras', 38.6913, -9.3110, 4], ['loures', 'Loures', 38.8309, -9.1685, 5], ['odivelas', 'Odivelas', 38.7929, -9.1838, 3],
  ['almada', 'Almada', 38.6790, -9.1569, 4], ['seixal', 'Seixal', 38.6401, -9.1013, 5], ['barreiro', 'Barreiro', 38.6631, -9.0724, 4],
  ['montijo', 'Montijo', 38.7067, -8.9739, 4], ['vila-franca-de-xira', 'Vila Franca de Xira', 38.9553, -8.9897, 5],
  ['figueira-da-foz', 'Figueira da Foz', 40.1508, -8.8618, 4], ['torres-vedras', 'Torres Vedras', 39.0911, -9.2586, 4],
  ['caldas-da-rainha', 'Caldas da Rainha', 39.4036, -9.1386, 3], ['portimao', 'Portimão', 37.1386, -8.5372, 4], ['albufeira', 'Albufeira', 37.0889, -8.2503, 4],
  ['loule', 'Loulé', 37.1377, -8.0197, 4], ['lagos', 'Lagos', 37.1028, -8.6730, 3], ['olhao', 'Olhão', 37.0260, -7.8411, 3], ['covilha', 'Covilhã', 40.2806, -7.5043, 3],
  // Sedes de concelho com autocarros locais (30/12/2026): por ordem alfabética, centro do OpenStreetMap
  ['abrantes', 'Abrantes', 39.463, -8.1975, 3], ['agueda', 'Águeda', 40.5785, -8.4438, 3], ['aguiar-da-beira', 'Aguiar da Beira', 40.8172, -7.5431, 3],
  ['albergaria-a-velha', 'Albergaria-a-Velha', 40.6907, -8.4792, 3], ['alcacer-do-sal', 'Alcácer do Sal', 38.373, -8.5123, 3],
  ['alcanena', 'Alcanena', 39.4586, -8.6698, 3], ['alcobaca', 'Alcobaça', 39.5519, -8.9763, 3], ['alcochete', 'Alcochete', 38.7561, -8.9608, 3],
  ['alcoutim', 'Alcoutim', 37.47, -7.4726, 3], ['alenquer', 'Alenquer', 39.0566, -9.0076, 3], ['alfandega-da-fe', 'Alfândega da Fé', 41.342, -6.9611, 3],
  ['alijo', 'Alijó', 41.2769, -7.4754, 3], ['aljezur', 'Aljezur', 37.3152, -8.8041, 3], ['almeida', 'Almeida', 40.7261, -6.9066, 3],
  ['almeirim', 'Almeirim', 39.2092, -8.6291, 3], ['alvaiazere', 'Alvaiázere', 39.8248, -8.3821, 3], ['amarante', 'Amarante', 41.2699, -8.0805, 3],
  ['amares', 'Amares', 41.631, -8.3511, 3], ['anadia', 'Anadia', 40.4427, -8.436, 3], ['angra-do-heroismo', 'Angra do Heroísmo', 38.6593, -27.2196, 3],
  ['ansiao', 'Ansião', 39.9114, -8.436, 3], ['arcos-de-valdevez', 'Arcos de Valdevez', 41.8472, -8.4179, 3], ['arganil', 'Arganil', 40.2175, -8.0545, 3],
  ['armamar', 'Armamar', 41.1077, -7.6916, 3], ['arouca', 'Arouca', 40.9289, -8.2442, 3], ['arraiolos', 'Arraiolos', 38.7227, -7.9853, 3],
  ['arruda-dos-vinhos', 'Arruda dos Vinhos', 38.983, -9.0776, 3], ['baiao', 'Baião', 41.1616, -8.0355, 3], ['barcelos', 'Barcelos', 41.5314, -8.6192, 3],
  ['batalha', 'Batalha', 39.6579, -8.8244, 3], ['belmonte', 'Belmonte', 40.3583, -7.3513, 3], ['benavente', 'Benavente', 38.9827, -8.8096, 3],
  ['bombarral', 'Bombarral', 39.2671, -9.1584, 3], ['cabeceiras-de-basto', 'Cabeceiras de Basto', 41.5136, -7.9878, 3], ['cadaval', 'Cadaval', 39.2429, -9.1027, 3],
  ['calheta', 'Calheta', 32.7219, -17.1783, 3], ['camara-de-lobos', 'Câmara de Lobos', 32.6485, -16.9752, 3], ['caminha', 'Caminha', 41.8758, -8.8388, 3],
  ['cantanhede', 'Cantanhede', 40.3462, -8.594, 3], ['carregal-do-sal', 'Carregal do Sal', 40.4334, -8.003, 3], ['cartaxo', 'Cartaxo', 39.1619, -8.7863, 3],
  ['castanheira-de-pera', 'Castanheira de Pêra', 40.0047, -8.2091, 3], ['castelo-de-paiva', 'Castelo de Paiva', 41.041, -8.2718, 3],
  ['castelo-de-vide', 'Castelo de Vide', 39.4152, -7.4554, 3], ['castro-daire', 'Castro Daire', 40.9014, -7.9312, 3],
  ['castro-marim', 'Castro Marim', 37.2179, -7.4457, 3], ['celorico-da-beira', 'Celorico da Beira', 40.6359, -7.3928, 3],
  ['celorico-de-basto', 'Celorico de Basto', 41.3878, -8.0002, 3], ['chaves', 'Chaves', 41.7399, -7.4715, 3], ['cinfaes', 'Cinfães', 41.0722, -8.0895, 3],
  ['condeixa-a-nova', 'Condeixa-a-Nova', 40.1139, -8.4986, 3], ['constancia', 'Constância', 39.4751, -8.3382, 3], ['coruche', 'Coruche', 38.9582, -8.5283, 3],
  ['elvas', 'Elvas', 38.8806, -7.1637, 3], ['entroncamento', 'Entroncamento', 39.4652, -8.4682, 3], ['esposende', 'Esposende', 41.5315, -8.7793, 3],
  ['estarreja', 'Estarreja', 40.7523, -8.5703, 3], ['estremoz', 'Estremoz', 38.8433, -7.5869, 3], ['fafe', 'Fafe', 41.4514, -8.1708, 3],
  ['felgueiras', 'Felgueiras', 41.3649, -8.1989, 3], ['ferreira-do-zezere', 'Ferreira do Zêzere', 39.6934, -8.2906, 3],
  ['figueira-de-castelo-rodrigo', 'Figueira de Castelo Rodrigo', 40.8975, -6.9628, 3], ['figueiro-dos-vinhos', 'Figueiró dos Vinhos', 39.9025, -8.2753, 3],
  ['fundao', 'Fundão', 40.1408, -7.5018, 3], ['gaviao', 'Gavião', 39.4649, -7.9368, 3], ['gois', 'Góis', 40.1546, -8.1099, 3],
  ['gouveia', 'Gouveia', 40.494, -7.5918, 3], ['horta', 'Horta', 38.5368, -28.6301, 3], ['idanha-a-nova', 'Idanha-a-Nova', 39.9261, -7.2436, 3],
  ['ilhavo', 'Ílhavo', 40.6001, -8.6667, 3], ['lagoa', 'Lagoa', 37.1363, -8.4541, 3], ['lagoa-acores', 'Lagoa (Açores)', 37.747, -25.5784, 3],
  ['lajes-do-pico', 'Lajes do Pico', 38.3945, -28.2522, 3], ['lamego', 'Lamego', 41.0985, -7.8106, 3], ['lourinha', 'Lourinhã', 39.2434, -9.3119, 3],
  ['lousa', 'Lousã', 40.1111, -8.2461, 3], ['lousada', 'Lousada', 41.2774, -8.2826, 3], ['macedo-de-cavaleiros', 'Macedo de Cavaleiros', 41.5362, -6.956, 3],
  ['machico', 'Machico', 32.7229, -16.7659, 3], ['madalena', 'Madalena', 38.5363, -28.5243, 3], ['mafra', 'Mafra', 38.937, -9.3282, 3],
  ['mangualde', 'Mangualde', 40.6035, -7.7656, 3], ['manteigas', 'Manteigas', 40.4006, -7.5409, 3], ['marco-de-canaveses', 'Marco de Canaveses', 41.1835, -8.1494, 3],
  ['marinha-grande', 'Marinha Grande', 39.7496, -8.9299, 3], ['marvao', 'Marvão', 39.3948, -7.3775, 3], ['mealhada', 'Mealhada', 40.3782, -8.4524, 3],
  ['meda', 'Mêda', 40.9663, -7.2637, 3], ['mertola', 'Mértola', 37.642, -7.6606, 3], ['mesao-frio', 'Mesão Frio', 41.1605, -7.8884, 3],
  ['mira', 'Mira', 40.4285, -8.7372, 3], ['miranda-do-corvo', 'Miranda do Corvo', 40.0942, -8.3337, 3], ['miranda-do-douro', 'Miranda do Douro', 41.4974, -6.2738, 3],
  ['mirandela', 'Mirandela', 41.4896, -7.1775, 3], ['mogadouro', 'Mogadouro', 41.3419, -6.7122, 3], ['moimenta-da-beira', 'Moimenta da Beira', 40.9846, -7.6186, 3],
  ['moita', 'Moita', 38.6524, -8.9935, 3], ['moncao', 'Monção', 42.0787, -8.4814, 3], ['monchique', 'Monchique', 37.318, -8.5559, 3],
  ['mondim-de-basto', 'Mondim de Basto', 41.4103, -7.9534, 3], ['montalegre', 'Montalegre', 41.8232, -7.7923, 3],
  ['montemor-o-novo', 'Montemor-o-Novo', 38.6482, -8.2116, 3], ['montemor-o-velho', 'Montemor-o-Velho', 40.1727, -8.6845, 3], ['mora', 'Mora', 38.9442, -8.1655, 3],
  ['mortagua', 'Mortágua', 40.3972, -8.2287, 3], ['mourao', 'Mourão', 38.3817, -7.342, 3], ['murtosa', 'Murtosa', 40.7368, -8.6385, 3],
  ['nazare', 'Nazaré', 39.6029, -9.0702, 3], ['nelas', 'Nelas', 40.53, -7.8551, 3], ['nordeste', 'Nordeste', 37.8335, -25.1469, 3],
  ['obidos', 'Óbidos', 39.362, -9.1572, 3], ['odemira', 'Odemira', 37.5976, -8.6422, 3], ['oleiros', 'Oleiros', 39.9189, -7.914, 3],
  ['oliveira-de-azemeis', 'Oliveira de Azeméis', 40.839, -8.4778, 3], ['oliveira-de-frades', 'Oliveira de Frades', 40.7322, -8.1739, 3],
  ['oliveira-do-bairro', 'Oliveira do Bairro', 40.5138, -8.4928, 3], ['oliveira-do-hospital', 'Oliveira do Hospital', 40.3595, -7.8617, 3],
  ['ourem', 'Ourém', 39.6568, -8.5796, 3], ['ovar', 'Ovar', 40.8595, -8.6252, 3], ['pacos-de-ferreira', 'Paços de Ferreira', 41.2761, -8.3769, 3],
  ['palmela', 'Palmela', 38.5696, -8.9012, 3], ['pampilhosa-da-serra', 'Pampilhosa da Serra', 40.0463, -7.9506, 3], ['paredes', 'Paredes', 41.2079, -8.3332, 3],
  ['paredes-de-coura', 'Paredes de Coura', 41.9111, -8.5596, 3], ['pedrogao-grande', 'Pedrógão Grande', 39.917, -8.1456, 3],
  ['penacova', 'Penacova', 40.2702, -8.2811, 3], ['penafiel', 'Penafiel', 41.2062, -8.2856, 3], ['penalva-do-castelo', 'Penalva do Castelo', 40.6744, -7.7, 3],
  ['penamacor', 'Penamacor', 40.1689, -7.1713, 3], ['penedono', 'Penedono', 40.9899, -7.3942, 3], ['penela', 'Penela', 40.0294, -8.3902, 3],
  ['peniche', 'Peniche', 39.3569, -9.3787, 3], ['peso-da-regua', 'Peso da Régua', 41.1637, -7.7876, 3], ['pombal', 'Pombal', 39.9162, -8.6279, 3],
  ['ponta-do-sol', 'Ponta do Sol', 32.6812, -17.1041, 3], ['ponte-da-barca', 'Ponte da Barca', 41.8076, -8.4164, 3],
  ['ponte-de-lima', 'Ponte de Lima', 41.7675, -8.5831, 3], ['ponte-de-sor', 'Ponte de Sor', 39.2519, -8.009, 3], ['porto-moniz', 'Porto Moniz', 32.867, -17.1666, 3],
  ['porto-santo', 'Porto Santo', 33.0593, -16.3337, 3], ['porto-de-mos', 'Porto de Mós', 39.6024, -8.8185, 3],
  ['povoa-de-lanhoso', 'Póvoa de Lanhoso', 41.576, -8.27, 3], ['povoacao', 'Povoação', 37.7469, -25.2452, 3],
  ['praia-da-vitoria', 'Praia da Vitória', 38.731, -27.0603, 3], ['proenca-a-nova', 'Proença-a-Nova', 39.7499, -7.9249, 3], ['redondo', 'Redondo', 38.6467, -7.5468, 3],
  ['reguengos-de-monsaraz', 'Reguengos de Monsaraz', 38.4244, -7.5347, 3], ['resende', 'Resende', 41.1058, -7.9644, 3],
  ['ribeira-brava', 'Ribeira Brava', 32.6701, -17.065, 3], ['ribeira-grande', 'Ribeira Grande', 37.8225, -25.5195, 3],
  ['ribeira-de-pena', 'Ribeira de Pena', 41.5217, -7.7951, 3], ['rio-maior', 'Rio Maior', 39.3365, -8.9364, 3], ['sabugal', 'Sabugal', 40.3518, -7.0896, 3],
  ['salvaterra-de-magos', 'Salvaterra de Magos', 39.025, -8.7929, 3], ['santa-comba-dao', 'Santa Comba Dão', 40.3961, -8.13, 3],
  ['santa-cruz', 'Santa Cruz', 32.6875, -16.7912, 3], ['santa-cruz-das-flores', 'Santa Cruz das Flores', 39.4538, -31.1285, 3],
  ['santa-marta-de-penaguiao', 'Santa Marta de Penaguião', 41.21, -7.7847, 3], ['santana', 'Santana', 32.8049, -16.8813, 3],
  ['santiago-do-cacem', 'Santiago do Cacém', 38.0185, -8.6938, 3], ['santo-tirso', 'Santo Tirso', 41.344, -8.4772, 3],
  ['sao-bras-de-alportel', 'São Brás de Alportel', 37.153, -7.8879, 3], ['sao-joao-da-madeira', 'São João da Madeira', 40.9021, -8.4896, 3],
  ['sao-joao-da-pesqueira', 'São João da Pesqueira', 41.1479, -7.4039, 3], ['sao-pedro-do-sul', 'São Pedro do Sul', 40.761, -8.0657, 3],
  ['sao-roque-do-pico', 'São Roque do Pico', 38.5134, -28.3202, 3], ['sao-vicente', 'São Vicente', 32.8023, -17.0472, 3], ['sardoal', 'Sardoal', 39.5335, -8.1603, 3],
  ['satao', 'Sátão', 40.7426, -7.7337, 3], ['seia', 'Seia', 40.4201, -7.7028, 3], ['sernancelhe', 'Sernancelhe', 40.9002, -7.4948, 3],
  ['serpa', 'Serpa', 37.9437, -7.5967, 3], ['serta', 'Sertã', 39.8052, -8.0964, 3], ['sesimbra', 'Sesimbra', 38.4437, -9.0996, 3],
  ['sever-do-vouga', 'Sever do Vouga', 40.7342, -8.37, 3], ['silves', 'Silves', 37.1894, -8.4396, 3], ['sines', 'Sines', 37.9565, -8.869, 3],
  ['sobral-de-monte-agraco', 'Sobral de Monte Agraço', 39.0183, -9.1517, 3], ['soure', 'Soure', 40.0595, -8.6264, 3], ['tabua', 'Tábua', 40.3603, -8.0285, 3],
  ['tabuaco', 'Tabuaço', 41.1174, -7.5663, 3], ['tarouca', 'Tarouca', 41.0162, -7.7752, 3], ['tavira', 'Tavira', 37.1262, -7.6499, 3],
  ['terras-de-bouro', 'Terras de Bouro', 41.719, -8.3083, 3], ['tomar', 'Tomar', 39.6037, -8.415, 3], ['tondela', 'Tondela', 40.5164, -8.0805, 3],
  ['torres-novas', 'Torres Novas', 39.4796, -8.5396, 3], ['trancoso', 'Trancoso', 40.7785, -7.3491, 3], ['trofa', 'Trofa', 41.3363, -8.5585, 3],
  ['vagos', 'Vagos', 40.5539, -8.6809, 3], ['vale-de-cambra', 'Vale de Cambra', 40.8498, -8.3939, 3], ['valenca', 'Valença', 42.0275, -8.6403, 3],
  ['velas', 'Velas', 38.6798, -28.2053, 3], ['vendas-novas', 'Vendas Novas', 38.6774, -8.4552, 3], ['viana-do-alentejo', 'Viana do Alentejo', 38.3348, -8.0044, 3],
  ['vieira-do-minho', 'Vieira do Minho', 41.6347, -8.1426, 3], ['vila-flor', 'Vila Flor', 41.3068, -7.1518, 3],
  ['vila-franca-do-campo', 'Vila Franca do Campo', 37.7172, -25.4335, 3], ['vila-nova-da-barquinha', 'Vila Nova da Barquinha', 39.4582, -8.4309, 3],
  ['vila-nova-de-foz-coa', 'Vila Nova de Foz Côa', 41.0818, -7.1424, 3], ['vila-nova-de-paiva', 'Vila Nova de Paiva', 40.8522, -7.7289, 3],
  ['vila-nova-de-poiares', 'Vila Nova de Poiares', 40.2106, -8.2589, 3], ['vila-pouca-de-aguiar', 'Vila Pouca de Aguiar', 41.5008, -7.6443, 3],
  ['vila-real-de-santo-antonio', 'Vila Real de Santo António', 37.1946, -7.4156, 3], ['vila-velha-de-rodao', 'Vila Velha de Ródão', 39.6545, -7.6723, 3],
  ['vila-verde', 'Vila Verde', 41.6488, -8.4363, 3], ['vila-vicosa', 'Vila Viçosa', 38.7774, -7.4167, 3], ['vila-do-bispo', 'Vila do Bispo', 37.083, -8.9096, 3],
  ['vila-do-porto', 'Vila do Porto', 36.9481, -25.1454, 3], ['vinhais', 'Vinhais', 41.8336, -7.0077, 3], ['vizela', 'Vizela', 41.3767, -8.3084, 3],
  ['vouzela', 'Vouzela', 40.7226, -8.1097, 3],
].map(([slug, nome, lat, lon, raioKm]) => ({ slug: slug as string, nome: nome as string, lat: lat as number, lon: lon as number, raioKm: raioKm as number }));

// ------------------------------------------------------------------------------------------------
// Margens dos rios: Lisboa e a margem sul (Almada, Seixal, Barreiro, Montijo), e o Porto e Gaia, ficam a poucos km umas
// das outras, e o círculo de cada cidade apanhava paragens da outra margem (o Metro Sul do Tejo em Cacilhas contava como
// Lisboa; o Cais de Gaia contava como Porto). As linhas abaixo são o meio do Tejo e do Douro no OpenStreetMap
// (waterway=river, lidas a 24/11/2026), de montante para a foz, com um ponto a cada ~300 m: [lon, lat].
// Quem desce o rio tem a margem sul à esquerda (no Tejo, no troço do estuário que vai para sudoeste, a margem do Montijo
// e de Alcochete também fica à esquerda), por isso "margem sul" = à esquerda do troço do rio mais perto.
// ------------------------------------------------------------------------------------------------
type Rio = ReadonlyArray<readonly [number, number]>;
const TEJO: Rio = [[-9.0264, 38.8594], [-9.0286, 38.849], [-9.0313, 38.8205], [-9.0323, 38.8094], [-9.0352, 38.7921], [-9.0416, 38.775], [-9.0523, 38.7587], [-9.062, 38.7414], [-9.075, 38.7258], [-9.0819, 38.7202], [-9.0929, 38.7108], [-9.1075, 38.7035], [-9.1299, 38.6972], [-9.1361, 38.6958], [-9.1667, 38.6912], [-9.1742, 38.6901], [-9.2028, 38.6858], [-9.2321, 38.6835], [-9.2529, 38.6848], [-9.2674, 38.6857], [-9.2781, 38.6829], [-9.2853, 38.681], [-9.2964, 38.6781], [-9.3017, 38.6747], [-9.3079, 38.6707], [-9.3082, 38.6704]];
const DOURO: Rio = [[-8.4482, 41.0536], [-8.4522, 41.0566], [-8.4549, 41.0586], [-8.4582, 41.0611], [-8.4601, 41.0641], [-8.4631, 41.0689], [-8.4687, 41.0735], [-8.4733, 41.0755], [-8.481, 41.0748], [-8.4831, 41.074], [-8.4915, 41.0715], [-8.4973, 41.0706], [-8.5024, 41.0705], [-8.5079, 41.0707], [-8.5137, 41.0728], [-8.5177, 41.0763], [-8.5196, 41.0803], [-8.5217, 41.086], [-8.5239, 41.092], [-8.5255, 41.0957], [-8.5284, 41.1008], [-8.5319, 41.1039], [-8.5364, 41.1063], [-8.5394, 41.1106], [-8.5424, 41.1148], [-8.5445, 41.1175], [-8.5485, 41.1216], [-8.554, 41.1233], [-8.5596, 41.124], [-8.5654, 41.1244], [-8.5687, 41.1257], [-8.571, 41.128], [-8.5726, 41.1335], [-8.5744, 41.1384], [-8.5775, 41.141], [-8.5825, 41.1417], [-8.586, 41.1408], [-8.5903, 41.139], [-8.594, 41.1386], [-8.5976, 41.14], [-8.6014, 41.141], [-8.6051, 41.1409], [-8.613, 41.139], [-8.6171, 41.1391], [-8.6206, 41.1408], [-8.6264, 41.1436], [-8.6314, 41.1445], [-8.6347, 41.1461], [-8.6385, 41.1473], [-8.6432, 41.1468], [-8.6506, 41.1455], [-8.6513, 41.1454], [-8.6559, 41.1442], [-8.6617, 41.1446], [-8.6668, 41.1451], [-8.6712, 41.1455], [-8.6759, 41.1456]];
const MARGEM: Record<string, { rio: Rio; sul: boolean }> = {
  lisboa: { rio: TEJO, sul: false }, oeiras: { rio: TEJO, sul: false }, loures: { rio: TEJO, sul: false },
  odivelas: { rio: TEJO, sul: false }, amadora: { rio: TEJO, sul: false }, 'vila-franca-de-xira': { rio: TEJO, sul: false },
  almada: { rio: TEJO, sul: true }, seixal: { rio: TEJO, sul: true }, barreiro: { rio: TEJO, sul: true }, montijo: { rio: TEJO, sul: true },
  porto: { rio: DOURO, sul: false }, gondomar: { rio: DOURO, sul: false }, valongo: { rio: DOURO, sul: false },
  matosinhos: { rio: DOURO, sul: false }, maia: { rio: DOURO, sul: false },
  'vila-nova-de-gaia': { rio: DOURO, sul: true },
};

/** O ponto fica na margem esquerda (sul) do rio: lado do troço mais perto (km, projeção local) */
function margemSul(rio: Rio, lat: number, lon: number): boolean {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180), ky = 110.54;
  let melhor = Infinity, lado = 0;
  for (let i = 0; i < rio.length - 1; i++) {
    const ax = (rio[i][0] - lon) * kx, ay = (rio[i][1] - lat) * ky;
    const bx = (rio[i + 1][0] - lon) * kx, by = (rio[i + 1][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    // produto vetorial: positivo = o ponto (na origem) fica à esquerda de quem segue de a para b
    if (d < melhor) { melhor = d; lado = dx * (-ay) - dy * (-ax); }
  }
  return lado > 0;
}

/** O ponto fica a sul do Tejo (entre a foz e Vila Franca de Xira) */
export function aSulDoTejo(lat: number, lon: number): boolean { return margemSul(TEJO, lat, lon); }
/** O ponto fica a sul do Douro (entre a foz e Melres) */
export function aSulDoDouro(lat: number, lon: number): boolean { return margemSul(DOURO, lat, lon); }

function kmEntre(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const x = (bLon - aLon) * r * Math.cos(((aLat + bLat) / 2) * r);
  const y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

/** A paragem (ou ponto) conta como da cidade: dentro do raio e, à volta do Tejo e do Douro, na mesma margem que a cidade */
export function naCidade(c: Cidade, lat: number, lon: number): boolean {
  if (!(Math.abs(lat - c.lat) <= c.raioKm / 111 + 0.001)) return false;
  if (kmEntre(c.lat, c.lon, lat, lon) > c.raioKm) return false;
  const m = MARGEM[c.slug];
  if (m && margemSul(m.rio, lat, lon) !== m.sul) return false;
  return true;
}
