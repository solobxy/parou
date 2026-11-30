// Felicitações e épocas do ano na Comunidade (e no painel do canal do WhatsApp), todos os anos, sem ninguém fazer nada.
// Puro (sem base de dados, sem relógio próprio, sem bibliotecas), para correr no servidor, no telemóvel e nos testes.
//
// Cada festa sai uma única vez por ano (id com o ano), na janela de horas indicada (hora de Lisboa), com imagem própria
// (desenhada por src/utils/cartazAviso.ts) e, quando faz sentido, uma nota sobre os horários dos transportes.
// Os textos não inventam horários: dizem o que os operadores costumam fazer e mandam confirmar na PAROU.
import type { DadosCartaz, IconeCartaz, Silhueta } from './cartazAviso';

export interface Festa {
  /** Fixo e com o ano (ex.: «natal-2026»): é com ele que nunca se repete */
  id: string;
  /** Dia em que sai (aaaa-mm-dd, Lisboa) */
  data: string;
  /** Hora de Lisboa em que pode sair: [de, até[ */
  janela: [number, number];
  nome: string;
  titulo: string;
  texto: string;
  /** Texto pronto para o canal do WhatsApp (*negrito*) */
  whatsapp: string;
  cartaz: DadosCartaz;
  /** Feriado nacional do dia seguinte que esta publicação já cobre (não sai também o «Amanhã é feriado») */
  cobreFeriado?: string;
}

const dd = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${dd(d.getUTCMonth() + 1)}-${dd(d.getUTCDate())}`;
const dia = (ano: number, mes: number, d: number) => new Date(Date.UTC(ano, mes - 1, d, 12));
const somar = (d: Date, dias: number) => new Date(d.getTime() + dias * 86400_000);

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano) */
export function domingoDePascoa(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  return dia(ano, mes, ((h + l - 7 * m + 114) % 31) + 1);
}

const DIAS_CURTOS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const quando = (d: Date) => `${DIAS_CURTOS[d.getUTCDay()]} ${dd(d.getUTCDate())}/${dd(d.getUTCMonth() + 1)}`;

const FERIADO = 'Os transportes costumam fazer o horário de domingos e feriados: antes de saíres, confirma a tua linha na PAROU.';
const HORARIO_FERIADO = { etiqueta: 'TRANSPORTES', texto: 'Horário de domingos e feriados' };

interface Modelo {
  chave: string;
  data: Date;
  janela?: [number, number];
  nome: string;
  titulo: string;
  texto: string;
  rotulo: string;
  icone: IconeCartaz;
  cor: string;
  zona?: { nome: string; silhueta: Silhueta };
  cartazTitulo: string;
  destaque?: { etiqueta: string; texto: string } | null;
  cobreFeriado?: string;
  /** Linha por baixo da zona na imagem (sem isto: o nome, ou «FERIADO NACIONAL» quando o nome já está na etiqueta) */
  sub?: string;
}

function modelos(ano: number): Modelo[] {
  const p = domingoDePascoa(ano);
  const pt = { nome: 'PORTUGAL', silhueta: 'portugal' as Silhueta };
  const lista: Modelo[] = [
    {
      chave: 'ano-novo', data: dia(ano, 1, 1), nome: 'Ano Novo', rotulo: 'ANO NOVO', icone: 'festa', cor: '#FFC83D',
      titulo: `Feliz ${ano}!`, cartazTitulo: `Feliz ${ano}! Boas viagens este ano.`,
      texto: `Feliz ${ano}! Obrigado a todos os que usaram a PAROU no ano que passou e a quem ajudou com avisos e sugestões.\n\nHoje é feriado. ${FERIADO}`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: 'reis', data: dia(ano, 1, 6), nome: 'Dia de Reis', rotulo: 'DIA DE REIS', icone: 'coroa', cor: '#FFC83D',
      titulo: 'Dia de Reis', cartazTitulo: 'Dia de Reis: fim das festas, de volta à rotina.',
      texto: 'Hoje é Dia de Reis e acabam as festas (o tema de Natal da app também se despede até ao próximo ano). Bom regresso à rotina!\n\nNão é feriado: os transportes fazem o horário normal de dia útil.',
      destaque: null,
    },
    {
      chave: 'carnaval', data: somar(p, -47), sub: 'CORSOS E DESFILES', nome: 'Carnaval', rotulo: 'CARNAVAL', icone: 'mascara', cor: '#B98CFF',
      titulo: 'Bom Carnaval!', cartazTitulo: 'Bom Carnaval! Atenção aos cortes de trânsito nos corsos.',
      texto: 'Bom Carnaval! Não é feriado nacional, mas muitas câmaras dão tolerância de ponto e há corsos com ruas cortadas e desvios de autocarros.\n\nAntes de saíres, vê os avisos da tua zona e a tua linha na PAROU.',
      destaque: { etiqueta: 'ATENÇÃO', texto: 'Corsos com ruas cortadas e desvios' },
    },
    {
      chave: 'sexta-feira-santa', data: somar(p, -2), nome: 'Sexta-feira Santa', rotulo: 'FERIADO', icone: 'igreja', cor: '#4DA3FF',
      titulo: 'Sexta-feira Santa', cartazTitulo: 'Sexta-feira Santa',
      texto: `Hoje é Sexta-feira Santa, feriado nacional. ${FERIADO}\n\nSe vais viajar para a Páscoa, vê também os comboios e expressos com antecedência.`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: 'pascoa', data: p, nome: 'Páscoa', rotulo: 'PÁSCOA', icone: 'ovo', cor: '#FFB3D1',
      titulo: 'Feliz Páscoa!', cartazTitulo: 'Feliz Páscoa! Boas viagens e bons encontros.',
      texto: `Feliz Páscoa! Hoje é domingo e feriado. ${FERIADO}\n\nBoas viagens e bons encontros com a família.`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: '25-abril', data: dia(ano, 4, 25), nome: '25 de Abril', rotulo: '25 DE ABRIL', icone: 'cravo', cor: '#FF4D3D',
      titulo: '25 de Abril, sempre', cartazTitulo: '25 de Abril, sempre.',
      texto: `Hoje celebramos a liberdade. 25 de Abril, sempre!\n\nÉ feriado nacional. ${FERIADO} Nas cidades com desfile (como a Avenida da Liberdade, em Lisboa) há ruas cortadas e desvios: vê os avisos na PAROU.`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: '1-maio', data: dia(ano, 5, 1), nome: 'Dia do Trabalhador', rotulo: '1.º DE MAIO', icone: 'martelo', cor: '#FF6B4A',
      titulo: 'Bom 1.º de Maio', cartazTitulo: 'Dia do Trabalhador',
      texto: `Bom Dia do Trabalhador a todos, e em especial a quem hoje está a trabalhar para os outros poderem andar de transportes.\n\nÉ feriado nacional. ${FERIADO} Há desfiles em várias cidades, com ruas cortadas.`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: 'santo-antonio', data: dia(ano, 6, 12), janela: [10, 18], sub: 'NOITE DE 12 PARA 13', nome: 'Santo António', rotulo: 'SANTOS POPULARES', icone: 'peixe', cor: '#4DA3FF',
      zona: { nome: 'LISBOA', silhueta: 'lisboa' },
      titulo: 'Noite de Santo António', cartazTitulo: 'Noite de Santo António: marchas, arraiais e sardinhas.',
      texto: 'Hoje é noite de Santo António! Marchas na Avenida, arraiais nos bairros e sardinha no pão.\n\nNesta noite há ruas cortadas em Lisboa e os operadores costumam reforçar o serviço e alargar horários. Confirma na PAROU como voltar para casa antes de saíres. Amanhã é feriado municipal em Lisboa.',
      destaque: { etiqueta: 'LISBOA', texto: 'Ruas cortadas e serviço reforçado à noite' },
    },
    {
      chave: '10-junho', data: dia(ano, 6, 10), nome: 'Dia de Portugal', rotulo: '10 DE JUNHO', icone: 'bandeira', cor: '#2FBF71',
      titulo: 'Dia de Portugal', cartazTitulo: 'Dia de Portugal, de Camões e das Comunidades Portuguesas',
      texto: `Hoje é o Dia de Portugal, de Camões e das Comunidades Portuguesas. Um abraço a todos os portugueses, cá dentro e lá fora.\n\nÉ feriado nacional. ${FERIADO}`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: 'corpo-de-deus', data: somar(p, 60), nome: 'Corpo de Deus', rotulo: 'FERIADO', icone: 'igreja', cor: '#4DA3FF',
      titulo: 'Corpo de Deus', cartazTitulo: 'Corpo de Deus',
      texto: `Hoje é Corpo de Deus, feriado nacional. ${FERIADO}\n\nEm algumas terras há procissões com ruas cortadas.`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: 'sao-joao', data: dia(ano, 6, 23), janela: [10, 18], sub: 'NOITE DE 23 PARA 24', nome: 'São João', rotulo: 'SÃO JOÃO', icone: 'martelo', cor: '#FFB020',
      zona: { nome: 'PORTO', silhueta: 'porto' },
      titulo: 'Noite de São João', cartazTitulo: 'Noite de São João: martelinhos, alho-porro e fogo de artifício.',
      texto: 'Hoje é a noite mais longa do Porto: São João! Martelinhos, alho-porro, sardinhas e o fogo de artifício sobre o Douro.\n\nNesta noite há muitas ruas cortadas e o Metro do Porto e a STCP costumam ter serviço especial durante a noite. Vê na PAROU como voltar para casa antes de saíres. Amanhã é feriado municipal no Porto e em Braga.',
      destaque: { etiqueta: 'PORTO', texto: 'Ruas cortadas e serviço especial à noite' },
    },
    {
      chave: 'dia-da-madeira', data: dia(ano, 7, 1), nome: 'Dia da Madeira', rotulo: 'DIA DA MADEIRA', icone: 'bandeira', cor: '#FFC83D',
      zona: { nome: 'MADEIRA', silhueta: 'madeira' },
      titulo: 'Dia da Madeira', cartazTitulo: 'Dia da Região Autónoma da Madeira e das Comunidades Madeirenses',
      texto: 'Hoje é o Dia da Região Autónoma da Madeira e das Comunidades Madeirenses. Parabéns à Madeira e ao Porto Santo!\n\nÉ feriado regional: os autocarros costumam fazer o horário de domingos e feriados. Confirma a tua linha na PAROU.',
      destaque: HORARIO_FERIADO,
    },
    {
      chave: 'dia-dos-acores', data: somar(p, 50), nome: 'Dia dos Açores', rotulo: 'DIA DOS AÇORES', icone: 'bandeira', cor: '#4DA3FF',
      zona: { nome: 'AÇORES', silhueta: 'acores' },
      titulo: 'Dia dos Açores', cartazTitulo: 'Dia da Região Autónoma dos Açores',
      texto: 'Hoje é o Dia da Região Autónoma dos Açores. Parabéns às nove ilhas!\n\nÉ feriado regional: os autocarros costumam fazer o horário de domingos e feriados. Confirma a tua linha na PAROU.',
      destaque: HORARIO_FERIADO,
    },
    {
      chave: '15-agosto', data: dia(ano, 8, 15), nome: 'Assunção de Nossa Senhora', rotulo: 'FERIADO', icone: 'sol', cor: '#FFC83D',
      titulo: 'Feriado de 15 de Agosto', cartazTitulo: 'Assunção de Nossa Senhora',
      texto: `Hoje é feriado nacional (Assunção de Nossa Senhora), em pleno verão e com muitas festas pelo país. ${FERIADO}`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: '5-outubro', data: dia(ano, 10, 5), nome: 'Implantação da República', rotulo: '5 DE OUTUBRO', icone: 'edificio', cor: '#2FBF71',
      titulo: 'Implantação da República', cartazTitulo: 'Implantação da República',
      texto: `Hoje celebra-se a Implantação da República, em 1910. É feriado nacional. ${FERIADO}`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: '1-novembro', data: dia(ano, 11, 1), nome: 'Dia de Todos os Santos', rotulo: 'FERIADO', icone: 'brilho', cor: '#C9C9D6',
      titulo: 'Dia de Todos os Santos', cartazTitulo: 'Dia de Todos os Santos',
      texto: `Hoje é Dia de Todos os Santos, feriado nacional. Muita gente vai aos cemitérios: algumas câmaras e operadores reforçam as ligações. ${FERIADO}`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: '1-dezembro', data: dia(ano, 12, 1), nome: 'Restauração da Independência', rotulo: '1.º DE DEZEMBRO', icone: 'bandeira', cor: '#2FBF71',
      titulo: 'Restauração da Independência', cartazTitulo: 'Restauração da Independência',
      texto: `Hoje celebra-se a Restauração da Independência, em 1640. É feriado nacional. ${FERIADO}\n\nE a partir de hoje a app veste-se de Natal (podes trocar de tema no menu).`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: '8-dezembro', data: dia(ano, 12, 8), nome: 'Imaculada Conceição', rotulo: 'FERIADO', icone: 'igreja', cor: '#4DA3FF',
      titulo: 'Imaculada Conceição', cartazTitulo: 'Imaculada Conceição',
      texto: `Hoje é dia da Imaculada Conceição, feriado nacional. ${FERIADO}`,
      destaque: HORARIO_FERIADO,
    },
    {
      chave: 'natal', data: dia(ano, 12, 25), nome: 'Natal', rotulo: 'FELIZ NATAL', icone: 'arvore', cor: '#FF4D5E',
      titulo: 'Feliz Natal!', cartazTitulo: 'Feliz Natal! Boas festas a todos.',
      texto: 'Feliz Natal! Boas festas a todos, e um obrigado especial a quem hoje está a trabalhar nos transportes.\n\nHoje há menos viagens do que o normal e algumas linhas não funcionam ou acabam mais cedo. Antes de saíres, confirma a tua linha na PAROU.',
      destaque: { etiqueta: 'TRANSPORTES', texto: 'Menos viagens e serviço mais curto' },
    },
    {
      chave: 'passagem-de-ano', data: dia(ano, 12, 31), janela: [10, 18], sub: 'NOITE DE 31', nome: 'Passagem de ano', rotulo: 'PASSAGEM DE ANO', icone: 'festa', cor: '#FFC83D',
      titulo: 'Boa passagem de ano!', cartazTitulo: 'Boa passagem de ano! Planeia a volta para casa.',
      texto: `Boa passagem de ano! Esta noite há ruas cortadas perto dos sítios com fogo de artifício e muitos operadores alargam o horário depois da meia-noite.\n\nAntes de saíres, vê na PAROU como voltar para casa. Amanhã, dia 1, é feriado: ${FERIADO.charAt(0).toLowerCase()}${FERIADO.slice(1)}`,
      destaque: { etiqueta: 'ESTA NOITE', texto: 'Horários alargados e ruas cortadas' },
      cobreFeriado: `${ano + 1}-01-01`,
    },
  ];
  return lista.map((m) => ({ ...m, zona: m.zona || pt }));
}

function subDe(m: Modelo): string {
  if (m.sub) return m.sub;
  const nome = m.nome.toUpperCase();
  if (nome !== m.rotulo) return nome;
  return m.destaque === HORARIO_FERIADO ? 'FERIADO NACIONAL' : 'BOAS FESTAS';
}

/** Todas as festas de um ano, por ordem de data. */
export function festasDoAno(ano: number): Festa[] {
  return modelos(ano)
    .map((m) => {
      const data = iso(m.data);
      const whatsapp = `*${m.titulo}*\n\n${m.texto}\n\nparou.pt`;
      const cartaz: DadosCartaz = {
        zona: m.zona!, modo: null, tipo: { rotulo: m.rotulo, cor: m.cor, icone: m.icone }, operador: subDe(m),
        quando: quando(m.data), titulo: m.cartazTitulo, destaque: m.destaque || null, rodape: 'Boas viagens · parou.pt',
      };
      return { id: `${m.chave}-${m.data.getUTCFullYear()}`, data, janela: m.janela || [9, 13], nome: m.nome, titulo: m.titulo, texto: m.texto, whatsapp, cartaz, ...(m.cobreFeriado ? { cobreFeriado: m.cobreFeriado } : {}) } as Festa;
    })
    .sort((a, b) => a.data.localeCompare(b.data));
}

/** As festas de um dia (aaaa-mm-dd). */
export function festasDoDia(data: string): Festa[] {
  const ano = Number(data.slice(0, 4));
  return festasDoAno(ano).filter((f) => f.data === data);
}

/** As próximas festas a partir de um dia (inclusive), até `dias` à frente (para o painel do WhatsApp preparar com tempo). */
export function proximasFestas(data: string, dias = 3): Festa[] {
  const ano = Number(data.slice(0, 4));
  const ini = Date.parse(`${data}T12:00:00Z`);
  return [...festasDoAno(ano), ...festasDoAno(ano + 1)].filter((f) => {
    const d = (Date.parse(`${f.data}T12:00:00Z`) - ini) / 86400_000;
    return d >= 0 && d <= dias;
  });
}
