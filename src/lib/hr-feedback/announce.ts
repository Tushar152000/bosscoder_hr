/**
 * How long Ask HR is announced as new: the home banner and the "New" tag in the
 * profile menu both stop showing 15 days after launch. Client-safe.
 */

/** Launch day, India time. */
const ASK_HR_LAUNCH = Date.parse('2026-12-03T00:00:00+05:30');
const NEW_FOR_DAYS = 15;

/** True during the first 15 days after Ask HR launched (until the end of 17 Dec 2026, IST). */
export function isAskHrNew(now: Date = new Date()): boolean {
  return now.getTime() < ASK_HR_LAUNCH + NEW_FOR_DAYS * 86_400_000;
}
