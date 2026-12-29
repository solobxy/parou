// Pedido HTTP das fontes em direto: prazo no cabeçalho e no corpo, uma nova tentativa, e o erro fica registado.

export async function pedirJsonLive(url: string, o: { timeoutMs?: number; tentativas?: number; ua?: string } = {}): Promise<unknown> {
  const timeoutMs = o.timeoutMs ?? 8_000;
  const tentativas = o.tentativas ?? 2;
  let ultimo: unknown = null;
  for (let i = 0; i < tentativas; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': o.ua || 'PAROU.PT/2.0 (+https://parou.pt)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const corpo = (await res.text()).replace(/\s+/g, ' ').slice(0, 80);
        throw new Error(corpo ? `HTTP ${res.status}: ${corpo}` : `HTTP ${res.status}`);
      }
      return await res.json();
    } catch (e) {
      ultimo = e;
      if (i < tentativas - 1) await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error(String(ultimo));
}
