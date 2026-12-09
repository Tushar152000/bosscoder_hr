/**
 * Seasonal decorations (Santa cap on the logo and Home avatar, Christmas notes on
 * the login page and Home). On from 1 Dec to 1 Jan every year, India time, so
 * nothing needs switching off by hand.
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

/** Days until Christmas this year (0 on the day), or null once it's passed. */
export function daysUntilChristmas(now: Date = new Date()): number | null {
  const today = istYmd(now);
  const christmas = `${today.slice(0, 4)}-12-25`;
  const days = Math.round((Date.parse(christmas) - Date.parse(today)) / 86_400_000);
  return days >= 0 ? days : null;
}
