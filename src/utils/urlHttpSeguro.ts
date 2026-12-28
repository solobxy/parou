/** Só ligações http(s): javascript:, data: e o resto não entram num href. */
export function urlHttpSeguro(url?: string | null): string | null {
  const u = String(url ?? '').trim();
  return /^https?:\/\//i.test(u) ? u : null;
}
