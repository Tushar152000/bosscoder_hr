/**
 * Payroll (the HR vault) opens only on laptops and desktops: the whole company's
 * salaries are decrypted on the device that opens it, and phones and tablets are
 * the easiest to lose or read over a shoulder. Employees' own My Pay still works
 * on mobile.
 */

/** Phones and tablets by user agent (Android tablets included: their UA says Android). */
export function isMobileUserAgent(ua: string | null | undefined, chUaMobile?: string | null): boolean {
  if (chUaMobile === '?1') return true;
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone|IEMobile|BlackBerry|BB10|Opera Mini|webOS|Kindle|Silk/i.test(ua ?? '');
}

/**
 * In the browser: a touch-first device, including ones that ask for the desktop
 * site (iPadOS Safari reports itself as a Mac; Android "Desktop site" hides "Mobile").
 */
export function isTouchOnlyDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (isMobileUserAgent(navigator.userAgent)) return true;
  const iPadAsMac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  const noFinePointer = window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
  return iPadAsMac || noFinePointer;
}
