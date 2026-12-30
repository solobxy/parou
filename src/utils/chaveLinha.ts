// Junta uma linha do horário com os autocarros em direto: "stcp:803", "cm:4436", "tub:45", "unir:7005".
// Serve no servidor (que sabe de que operador é cada veículo) e na app (que sabe de que linha é cada partida).
// O código da linha tira o que está entre parênteses retos (a Carris Metropolitana usa "[A2L1N]4436" em alguns sítios).

export type OperadorVeiculos =
  | 'stcp' | 'cm' | 'tub' | 'unir' | 'carris'
  | 'ml' | 'mobi' | 'ttsl' | 'fertagus' | 'siga' | 'cam' | 'hf'
  | 'smtuc' | 'azb' | 'mcb' | 'tcb' | 'mts' | 'scotturb' | 'cp';

export function normalizarLinha(t: string | undefined | null): string {
  return String(t ?? '').replace(/\[[^\]]*\]/g, '').trim().toUpperCase();
}

/** Operador pelo prefixo do identificador ("stcp:…", "cm:…", "cmh:…", "tub_braga:…") */
export function operadorPorPrefixo(id: string | undefined | null): OperadorVeiculos | null {
  const p = String(id ?? '').toLowerCase();
  if (p.startsWith('stcp:')) return 'stcp';
  if (p.startsWith('cm:') || p.startsWith('cmh:')) return 'cm';
  if (p.startsWith('tub_braga:') || p.startsWith('tub:')) return 'tub';
  if (p.startsWith('unir:') || p.startsWith('unirh:')) return 'unir';
  if (p.startsWith('carris:')) return 'carris';
  if (p.startsWith('metro_lisboa:')) return 'ml';
  if (p.startsWith('mdb-1272:') || p.startsWith('mobicascais:')) return 'mobi';
  if (p.startsWith('transtejo_soflusa:') || p.startsWith('transtejo:')) return 'ttsl';
  if (p.startsWith('fertagus:')) return 'fertagus';
  if (p.startsWith('siga_rodoeste:') || p.startsWith('siga:')) return 'siga';
  if (p.startsWith('cam_madeira:') || p.startsWith('cam:')) return 'cam';
  if (p.startsWith('horarios_funchal:') || p.startsWith('horarios-funchal:')) return 'hf';
  if (p.startsWith('smtuc:') || p.startsWith('smtuc-coimbra:')) return 'smtuc';
  if (p.startsWith('azoresbus:')) return 'azb';
  if (p.startsWith('mobicab:')) return 'mcb';
  if (p.startsWith('tcb_barreiro:') || p.startsWith('tcb:')) return 'tcb';
  if (p.startsWith('mts:')) return 'mts';
  if (p.startsWith('cp:')) return 'cp';
  return null;
}

function operadorPorNome(nome: string | undefined | null): OperadorVeiculos | null {
  const n = String(nome ?? '').toLowerCase();
  if (n === 'stcp' || n.startsWith('stcp ') || n.includes('stcp')) return 'stcp';
  if (n === 'cm' || n.includes('carris metropolitana')) return 'cm';
  // TUB de Braga (não a TUBA de Barcelos, que é outro operador)
  if (n === 'tub' || n.startsWith('tub ') || n.startsWith('tub_') || n.startsWith('tub-') || n.includes('transportes urbanos de braga')) return 'tub';
  if (n === 'unir' || n.startsWith('unir ') || n.startsWith('unir_') || n.startsWith('unir (')) return 'unir';
  if (n === 'carris' || n === 'carris (lisboa)' || n.startsWith('companhia carris')) return 'carris'; // depois da Carris Metropolitana, que é outro operador
  if (n.includes('metro de lisboa') || n.includes('metropolitano de lisboa')) return 'ml';
  if (n.includes('mobicascais') || n.includes('cascais proxima')) return 'mobi';
  if (n.includes('transtejo') || n.includes('soflusa')) return 'ttsl';
  if (n.includes('fertagus')) return 'fertagus';
  if (n.includes('siga')) return 'siga';
  if (n === 'cam' || n.includes('autocarros da madeira')) return 'cam';
  if (n.includes('horarios do funchal') || n.includes('horários do funchal')) return 'hf';
  if (n.includes('smtuc')) return 'smtuc';
  if (n.includes('mobiazores')) return null; // Terceira: outra empresa, com linhas 1, 2, 3… iguais às de São Miguel
  if (n.includes('azores')) return 'azb';
  if (n.includes('mobicab') || n.includes('castelo branco')) return 'mcb';
  if (n === 'tcb' || n.includes('barreiro')) return 'tcb';
  if (n.includes('metro sul')) return 'mts';
  if (n === 'cp' || n.includes('comboios de portugal')) return 'cp';
  return null;
}

export function chaveDeLinha(op: OperadorVeiculos, linha: string | undefined | null): string | null {
  const l = normalizarLinha(linha);
  return l ? `${op}:${l}` : null;
}

/** Chave da linha de uma partida (código da linha e, para saber o operador, o routeId ou o nome do operador). */
export function chaveDaPartida(p: { routeId?: string; operatorId?: string; operatorName?: string; lineCode?: string }): string | null {
  const op = operadorPorPrefixo(p.routeId) ?? operadorPorNome(p.operatorId) ?? operadorPorNome(p.operatorName);
  return op ? chaveDeLinha(op, p.lineCode) : null;
}
