/**
 * Seasonal decorations, by date in India time, so nothing needs switching on or
 * off by hand:
 *   1 Dec – 25 Dec  → Christmas (Santa cap on the logo and the Home avatar, sleigh scene)
 *   26 Dec – 5 Jan  → New Year (party hat, fireworks, "Happy New Year <year>")
 *
 * Used on both server and client — keep this file free of server-only imports.
 */

export type FestiveSeason = 'christmas' | 'new-year';

/** "YYYY-MM-DD" for a moment, in India time. */
function istYmd(d: Date): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function festiveSeason(now: Date = new Date()): FestiveSeason | null {
  const md = istYmd(now).slice(5); // "MM-DD"
  if (md >= '12-01' && md <= '12-25') return 'christmas';
  if (md >= '12-26' || md <= '01-05') return 'new-year';
  return null;
}

/** 1 Dec – 25 Dec (inclusive), India time. */
export function isChristmasSeason(now: Date = new Date()): boolean {
  return festiveSeason(now) === 'christmas';
}

/** 26 Dec – 5 Jan (inclusive), India time. */
export function isNewYearSeason(now: Date = new Date()): boolean {
  return festiveSeason(now) === 'new-year';
}

/** The year being welcomed: next year in late December, this year in early January. */
export function newYearNumber(now: Date = new Date()): number {
  const ymd = istYmd(now);
  const year = Number(ymd.slice(0, 4));
  return ymd.slice(5, 7) === '12' ? year + 1 : year;
}
