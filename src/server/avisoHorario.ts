// O construtor dos dados diz quando preencheu dias que o operador não publicou. A mensagem serve de aviso («horário
// possivelmente desatualizado») só nos dias preenchidos: um dia em falta no Natal punha o aviso todos os dias em todas as
// linhas da STCP, da Carris e do Metro do Porto, com o horário de hoje publicado e certo (auditoria de 21/12/2026).
const INICIO = 'O operador não atualizou as datas do calendário';

/** `ymd` = AAAAMMDD. Verdade se o horário desse dia não foi publicado pelo operador. */
export function horarioPreenchido(mensagem: string | null | undefined, ymd: string): boolean {
  if (!mensagem || !mensagem.startsWith(INICIO)) return false;
  // calendário acabado («terminam em …»): todos os dias são preenchidos
  if (!mensagem.startsWith(`${INICIO} para alguns dias`)) return true;
  const dias = mensagem.match(/\d{4}-\d{2}-\d{2}/g) || [];
  // mensagem antiga, sem a lista dos dias: são dias mais à frente (o de hoje, se faltasse, vinha com o calendário acabado)
  return dias.some((d) => d.replace(/-/g, '') === ymd);
}
