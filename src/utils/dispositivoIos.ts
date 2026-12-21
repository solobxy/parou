/**
 * iPhone, iPad e iPod, em qualquer browser (Safari, Chrome, Firefox, Edge).
 * O iPadOS 13+ apresenta-se como Macintosh; distingue-se pelo ecrã táctil.
 */
export function eIos(ua = '', maxTouchPoints = 0): boolean {
  const a = String(ua || '');
  if (/iPhone|iPad|iPod/i.test(a)) return true;
  if (/Macintosh/i.test(a) && Number(maxTouchPoints) > 1) return true;
  return false;
}

export type BrowserIos = 'safari' | 'chrome' | 'firefox' | 'edge' | 'outro';

/** Browser no iOS/iPadOS, a partir do user-agent. */
export function browserIos(ua = ''): BrowserIos {
  const a = String(ua || '');
  if (/CriOS/i.test(a)) return 'chrome';
  if (/FxiOS/i.test(a)) return 'firefox';
  if (/EdgiOS/i.test(a)) return 'edge';
  if (/Safari/i.test(a) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android/i.test(a)) return 'safari';
  return 'outro';
}

export function eIosNoAparelho(): boolean {
  try {
    return eIos(navigator.userAgent || '', navigator.maxTouchPoints || 0);
  } catch {
    return false;
  }
}

export function browserIosNoAparelho(): BrowserIos {
  try {
    return browserIos(navigator.userAgent || '');
  } catch {
    return 'outro';
  }
}
