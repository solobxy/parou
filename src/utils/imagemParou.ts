/** Imagens da própria PAROU: só caminhos das pastas /novidades/ e /avisos/. */
export function caminhoImagemParou(c: unknown): c is string {
  return typeof c === 'string' && /^\/(novidades|avisos)\/[a-z0-9._-]+\.(jpe?g|png|webp)$/i.test(c);
}
