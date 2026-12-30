// A animação de abertura (index.html) fica no ecrã até a app dizer que está pronta.
// No Perto espera pelas primeiras paragens; nos outros ecrãs basta a app estar montada. Nunca mais de 3 s depois de montada:
// a partir daí o próprio ecrã já mostra o que está a carregar.
let avisada = false;

export function abertura(pronta: boolean): void {
  if (avisada || !pronta || typeof window === 'undefined') return;
  avisada = true;
  const w = window as any;
  // dois quadros: o conteúdo tem de estar pintado por baixo antes de o ecrã preto encolher
  requestAnimationFrame(() => requestAnimationFrame(() => w.__parouPronta?.()));
}

if (typeof window !== 'undefined') setTimeout(() => abertura(true), 3000);
