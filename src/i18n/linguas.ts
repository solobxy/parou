// As línguas da PAROU, num só sítio (a app, o servidor e as páginas públicas leem daqui).
// Escolhidas pelos países que mais visitam Portugal (INE, 2025): Reino Unido, Espanha, França, Alemanha, Estados Unidos,
// Brasil, Itália, Países Baixos e Polónia.
export type Idioma = 'pt' | 'en' | 'es' | 'fr' | 'de' | 'it' | 'nl' | 'pl';
export const IDIOMAS: readonly Idioma[] = ['pt', 'en', 'es', 'fr', 'de', 'it', 'nl', 'pl'];
export const eIdioma = (v: unknown): v is Idioma => typeof v === 'string' && (IDIOMAS as readonly string[]).includes(v);
/** Nome de cada língua na própria língua (nunca se traduz: quem não percebe a atual reconhece a sua) */
export const NOME_IDIOMA: Record<Idioma, string> = { pt: 'Português', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', it: 'Italiano', nl: 'Nederlands', pl: 'Polski' };
/** O nome em português, para os painéis de administração */
export const NOME_IDIOMA_PT: Record<string, string> = { pt: 'Português', en: 'Inglês', es: 'Espanhol', fr: 'Francês', de: 'Alemão', it: 'Italiano', nl: 'Neerlandês', pl: 'Polaco' };
/** Código BCP 47 para datas, horas e números */
export const LOCALES: Record<Idioma, string> = { pt: 'pt-PT', en: 'en-GB', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', nl: 'nl-NL', pl: 'pl-PL' };
/** Atributo lang do HTML e hreflang */
export const LANG_HTML: Record<Idioma, string> = { pt: 'pt-PT', en: 'en', es: 'es', fr: 'fr', de: 'de', it: 'it', nl: 'nl', pl: 'pl' };
