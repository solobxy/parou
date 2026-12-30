// Código do link «Clica aqui para alterar a palavra-passe» (parou.pt/?redefinir=…).
// Sai logo do endereço (para não ficar no histórico nem ser partilhado) mas fica guardado neste separador até ser usado: a app
// recarrega-se sozinha quando há versão nova e o código perdia-se.
const CHAVE = 'parou_redefinir';
const VALIDADE_MS = 3600_000; // o link vale 1 hora

export function lerCodigoRecuperacao(): string | null {
  try {
    const url = new URL(window.location.href);
    const codigo = url.searchParams.get('redefinir');
    if (codigo) {
      try { sessionStorage.setItem(CHAVE, JSON.stringify({ codigo, t: Date.now() })); } catch {}
      url.searchParams.delete('redefinir');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      return codigo;
    }
    const g = JSON.parse(sessionStorage.getItem(CHAVE) || 'null');
    return g && typeof g.codigo === 'string' && Date.now() - g.t < VALIDADE_MS ? g.codigo : null;
  } catch {
    return null;
  }
}

export function esquecerCodigoRecuperacao(): void {
  try { sessionStorage.removeItem(CHAVE); } catch {}
}
