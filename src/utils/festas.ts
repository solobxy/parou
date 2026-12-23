// Felicitações e épocas do ano, todos os anos, sem ninguém fazer nada: a publicação na Comunidade (e no painel do canal do
// WhatsApp), a janela animada que aparece ao abrir a app nos dias mais importantes, o ícone no topo e os pontos de prenda.
// Puro (sem base de dados, sem relógio próprio, sem bibliotecas), para correr no servidor, no telemóvel e nos testes.
//
// Cada festa sai uma única vez por ano (id com o ano), na janela de horas indicada (hora de Lisboa), com imagem própria
// (motivo em src/utils/cenas) e, quando faz sentido, uma nota sobre os horários dos transportes.
// Os textos não inventam horários: dizem o que os operadores costumam fazer e mandam confirmar na PAROU.
// Cada frase tem tradução em src/i18n/comunidade (o teste traducoes-comunidade falha se faltar alguma).
import type { DadosCartaz, IconeCartaz, Silhueta } from './cartazAviso';
import type { CenaId } from './cenas/cenas';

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
const NACIONAL = 'Feriado nacional: horário de domingos e feriados.';

interface Modelo {
  chave: string;
  data: Date;
  janela?: [number, number];
  nome: string;
  /** Título da publicação e assunto em letra grande na imagem */
  titulo: string;
  grande?: string;
  /** Linha por baixo, na imagem */
  linha: string;
  texto: string;
  cena: CenaId;
  icone: IconeCartaz;
  zona?: { nome: string; silhueta: Silhueta };
  numero?: string;
  cobreFeriado?: string;
}

function modelos(ano: number): Modelo[] {
  const p = domingoDePascoa(ano);
  return [
    {
      chave: 'ano-novo', data: dia(ano, 1, 1), nome: 'Ano Novo', titulo: `Feliz ${ano}!`, grande: `Feliz ${ano}`, linha: 'Boas viagens este ano.', cena: 'ano-novo', numero: String(ano), icone: 'festa',
      texto: `Obrigado a todos os que usaram a PAROU no ano que passou e a quem ajudou com avisos e sugestões.\n\nHoje é feriado. ${FERIADO}`,
    },
    {
      chave: 'reis', data: dia(ano, 1, 6), nome: 'Dia de Reis', titulo: 'Dia de Reis', linha: 'Fim das festas, de volta à rotina.', cena: 'reis', icone: 'coroa',
      texto: 'Hoje é Dia de Reis e acabam as festas. O tema de Natal da app também se despede até ao próximo ano.\n\nNão é feriado: os transportes fazem o horário normal de dia útil.',
    },
    {
      chave: 'carnaval', data: somar(p, -47), nome: 'Carnaval', titulo: 'Bom Carnaval!', grande: 'Bom Carnaval', linha: 'Atenção às ruas cortadas nos corsos.', cena: 'carnaval', icone: 'mascara',
      texto: 'Não é feriado nacional, mas muitas câmaras dão tolerância de ponto e há corsos com ruas cortadas e desvios de autocarros.\n\nAntes de saíres, vê os avisos da tua zona e a tua linha na PAROU.',
    },
    {
      chave: 'sexta-feira-santa', data: somar(p, -2), nome: 'Sexta-feira Santa', titulo: 'Sexta-feira Santa', linha: NACIONAL, cena: 'santa', icone: 'igreja',
      texto: `Hoje é feriado nacional. ${FERIADO}\n\nSe vais viajar para a Páscoa, vê também os comboios e expressos com antecedência.`,
    },
    {
      chave: 'pascoa', data: p, nome: 'Páscoa', titulo: 'Feliz Páscoa!', grande: 'Feliz Páscoa', linha: 'Boas viagens e bons encontros.', cena: 'pascoa', icone: 'ovo',
      texto: `Boas viagens e bons encontros com a família.\n\nHoje é domingo e feriado. ${FERIADO}`,
    },
    {
      chave: '25-abril', data: dia(ano, 4, 25), nome: '25 de Abril', titulo: '25 de Abril, sempre!', grande: '25 de Abril', linha: 'Sempre.', cena: 'abril', icone: 'cravo',
      texto: `Hoje celebramos a liberdade.\n\nHoje é feriado nacional. ${FERIADO} Nas cidades com desfile, como a Avenida da Liberdade em Lisboa, há ruas cortadas e desvios.`,
    },
    {
      chave: '1-maio', data: dia(ano, 5, 1), nome: 'Dia do Trabalhador', titulo: 'Bom 1.º de Maio', grande: '1.º de Maio', linha: 'Obrigado a quem hoje trabalha para os outros andarem.', cena: 'maio', icone: 'martelo',
      texto: `Bom Dia do Trabalhador a todos, e em especial a quem hoje está a trabalhar para os outros poderem andar de transportes.\n\nHoje é feriado nacional. ${FERIADO} Há desfiles em várias cidades, com ruas cortadas.`,
    },
    {
      chave: '10-junho', data: dia(ano, 6, 10), nome: 'Dia de Portugal', titulo: 'Dia de Portugal', linha: 'De Camões e das Comunidades Portuguesas.', cena: 'portugal', icone: 'bandeira',
      texto: `Um abraço a todos os portugueses, cá dentro e lá fora.\n\nHoje é feriado nacional. ${FERIADO}`,
    },
    {
      chave: 'santo-antonio', data: dia(ano, 6, 12), janela: [10, 18], nome: 'Santo António', titulo: 'Noite de Santo António', linha: 'Lisboa: ruas cortadas e serviço reforçado à noite.', cena: 'antonio', icone: 'peixe', zona: { nome: 'LISBOA', silhueta: 'lisboa' },
      texto: 'Marchas na Avenida, arraiais nos bairros e sardinha no pão.\n\nNesta noite há ruas cortadas em Lisboa e os operadores costumam reforçar o serviço e alargar horários. Confirma na PAROU como voltar para casa antes de saíres. Amanhã é feriado municipal em Lisboa.',
    },
    {
      chave: 'corpo-de-deus', data: somar(p, 60), nome: 'Corpo de Deus', titulo: 'Corpo de Deus', linha: NACIONAL, cena: 'corpo', icone: 'igreja',
      texto: `Hoje é feriado nacional. ${FERIADO}\n\nEm algumas terras há procissões com ruas cortadas.`,
    },
    {
      chave: 'sao-joao', data: dia(ano, 6, 23), janela: [10, 18], nome: 'São João', titulo: 'Noite de São João', linha: 'Porto: ruas cortadas e serviço especial à noite.', cena: 'joao', icone: 'martelo', zona: { nome: 'PORTO', silhueta: 'porto' },
      texto: 'Hoje é a noite mais longa do Porto: martelinhos, sardinhas e fogo de artifício sobre o Douro.\n\nNesta noite há muitas ruas cortadas e o Metro do Porto e a STCP costumam ter serviço especial durante a noite. Confirma na PAROU como voltar para casa antes de saíres. Amanhã é feriado municipal no Porto e em Braga.',
    },
    {
      chave: 'dia-da-madeira', data: dia(ano, 7, 1), nome: 'Dia da Madeira', titulo: 'Dia da Madeira', linha: 'Parabéns à Madeira e ao Porto Santo.', cena: 'madeira', icone: 'bandeira', zona: { nome: 'MADEIRA', silhueta: 'madeira' },
      texto: 'Hoje é o Dia da Região Autónoma da Madeira e das Comunidades Madeirenses.\n\nÉ feriado regional: os autocarros costumam fazer o horário de domingos e feriados. Antes de saíres, confirma a tua linha na PAROU.',
    },
    {
      chave: 'dia-dos-acores', data: somar(p, 50), nome: 'Dia dos Açores', titulo: 'Dia dos Açores', linha: 'Parabéns às nove ilhas.', cena: 'acores', icone: 'bandeira', zona: { nome: 'AÇORES', silhueta: 'acores' },
      texto: 'Hoje é o Dia da Região Autónoma dos Açores.\n\nÉ feriado regional: os autocarros costumam fazer o horário de domingos e feriados. Antes de saíres, confirma a tua linha na PAROU.',
    },
    {
      chave: '15-agosto', data: dia(ano, 8, 15), nome: 'Assunção de Nossa Senhora', titulo: 'Feriado de 15 de Agosto', grande: '15 de Agosto', linha: NACIONAL, cena: 'agosto', icone: 'sol',
      texto: `Hoje é dia da Assunção de Nossa Senhora, em pleno verão e com muitas festas pelo país.\n\nHoje é feriado nacional. ${FERIADO}`,
    },
    {
      chave: '5-outubro', data: dia(ano, 10, 5), nome: 'Implantação da República', titulo: 'Implantação da República', grande: '5 de Outubro', linha: NACIONAL, cena: 'republica', icone: 'edificio',
      texto: `Hoje celebra-se a Implantação da República, em 1910.\n\nHoje é feriado nacional. ${FERIADO}`,
    },
    {
      chave: '1-novembro', data: dia(ano, 11, 1), nome: 'Dia de Todos os Santos', titulo: 'Dia de Todos os Santos', grande: 'Todos os Santos', linha: NACIONAL, cena: 'santos', icone: 'brilho',
      texto: `Muita gente vai aos cemitérios: algumas câmaras e operadores reforçam as ligações.\n\nHoje é feriado nacional. ${FERIADO}`,
    },
    {
      chave: '1-dezembro', data: dia(ano, 12, 1), nome: 'Restauração da Independência', titulo: 'Restauração da Independência', grande: '1.º de Dezembro', linha: NACIONAL, cena: 'restauracao', icone: 'bandeira',
      texto: `Hoje celebra-se a Restauração da Independência, em 1640.\n\nHoje é feriado nacional. ${FERIADO}\n\nE a partir de hoje a app veste-se de Natal (podes trocar de tema no menu).`,
    },
    {
      chave: '8-dezembro', data: dia(ano, 12, 8), nome: 'Imaculada Conceição', titulo: 'Imaculada Conceição', linha: NACIONAL, cena: 'conceicao', icone: 'igreja',
      texto: `Hoje é feriado nacional. ${FERIADO}`,
    },
    {
      chave: 'vespera-de-natal', data: dia(ano, 12, 24), janela: [9, 16], nome: 'Véspera de Natal', titulo: 'Feliz Natal!', grande: 'Feliz Natal', linha: 'Hoje os transportes acabam mais cedo.', cena: 'vespera', icone: 'arvore',
      texto: 'Boas festas a todos, e um obrigado especial a quem hoje está a trabalhar nos transportes.\n\nNa véspera de Natal muitos transportes acabam ao fim da tarde e, no dia 25, começam mais tarde ou não funcionam. Antes de saíres, confirma a última partida da tua linha na PAROU.',
      cobreFeriado: `${ano}-12-25`,
    },
    {
      chave: 'natal', data: dia(ano, 12, 25), nome: 'Natal', titulo: 'Dia de Natal', linha: 'Boas festas a todos.', cena: 'natal', icone: 'arvore',
      texto: 'Um Natal feliz para todos os que andam de transportes e para quem os conduz.\n\nHoje há menos viagens do que o normal e algumas linhas não funcionam. Antes de saíres, confirma a tua linha na PAROU.',
    },
    {
      chave: 'passagem-de-ano', data: dia(ano, 12, 31), janela: [9, 18], nome: 'Passagem de ano', titulo: 'Boa passagem de ano!', grande: 'Boa passagem de ano', linha: 'Planeia já a volta para casa.', cena: 'passagem', icone: 'festa',
      texto: `Esta noite há ruas cortadas perto dos sítios com fogo de artifício. Muitos transportes acabam mais cedo e, nas grandes cidades, alguns circulam pela noite dentro.\n\nConfirma na PAROU como voltar para casa antes de saíres. Amanhã é feriado nacional.`,
      cobreFeriado: `${ano + 1}-01-01`,
    },
  ];
}

/** Todas as festas de um ano, por ordem de data. */
export function festasDoAno(ano: number): Festa[] {
  return modelos(ano)
    .map((m) => {
      const data = iso(m.data);
      const cartaz: DadosCartaz = {
        zona: m.zona || { nome: 'PORTUGAL', silhueta: 'portugal' }, modo: null, tipo: { rotulo: m.nome.toUpperCase().slice(0, 24), cor: '#FF6B1A', icone: m.icone }, operador: '',
        quando: quando(m.data), titulo: m.linha, destaque: null, cena: m.cena, grande: m.grande || m.titulo, linha: m.linha, ...(m.numero ? { numero: m.numero } : {}),
      };
      return {
        id: `${m.chave}-${m.data.getUTCFullYear()}`, data, janela: m.janela || [9, 13], nome: m.nome, titulo: m.titulo, texto: m.texto,
        whatsapp: `*${m.titulo}*\n\n${m.texto}\n\nparou.pt`, cartaz, ...(m.cobreFeriado ? { cobreFeriado: m.cobreFeriado } : {}),
      } as Festa;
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

// ---------------------------------------------------------------------------------------------------------
// Celebração ao abrir a app: uma janela animada, uma vez por festa, um ícone no topo enquanto dura e pontos de prenda.
// Só nos dias que quase toda a gente celebra; liga-se e desliga-se sozinha pela data de Lisboa.
// ---------------------------------------------------------------------------------------------------------
export interface Celebracao {
  /** A mesma nos dias todos da festa (os pontos dão-se uma vez): «natal-2026» */
  id: string;
  /** Muda de dia para dia quando a mensagem muda (véspera e dia): é com ela que a janela aparece uma vez */
  vista: string;
  /** Primeiro e último dia (aaaa-mm-dd, Lisboa) */
  de: string;
  ate: string;
  titulo: string;
  mensagem: string;
  cena: CenaId;
  numero?: string;
  pontos: number;
}

/** Pontos de prenda: Natal e Ano Novo valem mais */
export const PONTOS_GRANDES = 10;
export const PONTOS_FESTA = 3;

export function celebracoesDoAno(ano: number): Celebracao[] {
  const p = domingoDePascoa(ano);
  const um = (chave: string, d: Date, titulo: string, mensagem: string, cena: CenaId, pontos = PONTOS_FESTA, dias = 1, inicio = 0): Celebracao => ({
    id: `${chave}-${ano}`, vista: `${chave}-${ano}`, de: iso(somar(d, inicio)), ate: iso(somar(d, inicio + dias - 1)), titulo, mensagem, cena, pontos,
  });
  return [
    { ...um('ano-novo', dia(ano, 1, 1), `Feliz ${ano}`, 'Que nunca percas o último autocarro.', 'ano-novo', PONTOS_GRANDES), numero: String(ano) },
    um('carnaval', somar(p, -47), 'Bom Carnaval', 'Atenção às ruas cortadas nos corsos.', 'carnaval'),
    um('pascoa', p, 'Feliz Páscoa', 'Boas viagens e bons encontros.', 'pascoa', PONTOS_FESTA, 2, -1),
    um('25-abril', dia(ano, 4, 25), '25 de Abril', 'Hoje celebramos a liberdade.', 'abril'),
    um('1-maio', dia(ano, 5, 1), '1.º de Maio', 'Obrigado a quem hoje trabalha para os outros andarem.', 'maio'),
    um('10-junho', dia(ano, 6, 10), 'Dia de Portugal', 'Um abraço a todos os portugueses, cá dentro e lá fora.', 'portugal'),
    um('santo-antonio', dia(ano, 6, 12), 'Santo António', 'Lisboa: ruas cortadas e serviço reforçado à noite.', 'antonio', PONTOS_FESTA, 2),
    um('sao-joao', dia(ano, 6, 23), 'São João', 'Porto: ruas cortadas e serviço especial à noite.', 'joao', PONTOS_FESTA, 2),
    { ...um('natal', dia(ano, 12, 24), 'Feliz Natal', 'Hoje os transportes acabam mais cedo. Confirma a última partida antes de saíres.', 'vespera', PONTOS_GRANDES), vista: `natal-vespera-${ano}` },
    um('natal', dia(ano, 12, 25), 'Feliz Natal', 'Boas festas a todos os que andam de transportes e a quem os conduz.', 'natal', PONTOS_GRANDES),
    { ...um('ano-novo', dia(ano, 12, 31), 'Boa passagem de ano', 'Planeia já a volta para casa.', 'passagem', PONTOS_GRANDES), id: `ano-novo-${ano + 1}`, vista: `passagem-${ano}` },
  ];
}

/** Dia em Lisboa (aaaa-mm-dd): a festa segue Portugal, esteja o telemóvel no fuso que estiver */
export function diaLisboa(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

/** A celebração de hoje, ou null (é o caso de quase todos os dias) */
export function celebracaoDoDia(data: string): Celebracao | null {
  return celebracoesDoAno(Number(data.slice(0, 4))).find((c) => data >= c.de && data <= c.ate) || null;
}
