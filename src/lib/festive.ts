/**
 * Seasonal decorations (Santa cap on the logo and the Home avatar). On from
 * 1 Dec to 1 Jan every year, India time, so nothing needs switching off by hand.
 *
 * Used on both server and client — keep this file free of server-only imports.
 */

/** "YYYY-MM-DD" for a moment, in India time. */
function istYmd(d: Date): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** 1 Dec – 1 Jan (inclusive), India time. */
export function isChristmasSeason(now: Date = new Date()): boolean {
  const md = istYmd(now).slice(5); // "MM-DD"
  return md >= '12-01' || md <= '01-01';
}
