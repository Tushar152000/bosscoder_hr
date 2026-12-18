/** Is today someone's birthday or work anniversary? Used to decorate their avatar. */

export type TodayOccasion = { kind: 'birthday' } | { kind: 'anniversary'; years: number };

/** A date as YYYY-MM-DD in India — occasions follow the office calendar, not UTC. */
export function istDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

/**
 * The person's occasion today, if any. Birthday wins on the rare day both fall.
 * `dateOfBirth` is MM-DD; anniversaries start from the first full year.
 */
export function occasionToday(
  p: { dateOfBirth?: string | null; joiningDate?: Date | null },
  today: string = istDate(),
): TodayOccasion | null {
  const mmdd = today.slice(5);
  if (p.dateOfBirth && p.dateOfBirth === mmdd) return { kind: 'birthday' };
  if (p.joiningDate && p.joiningDate.getTime() > 0) {
    const joined = istDate(p.joiningDate);
    const years = Number(today.slice(0, 4)) - Number(joined.slice(0, 4));
    if (joined.slice(5) === mmdd && years >= 1) return { kind: 'anniversary', years };
  }
  return null;
}

/**
 * Local preview only: `?celebrate=birthday` or `?celebrate=anniversary` on a page
 * shows that decoration without changing any data. Ignored outside development.
 */
export function previewOccasion(
  param: string | string[] | undefined,
  joiningDate?: Date | null,
): TodayOccasion | null {
  if (process.env.NODE_ENV !== 'development' || typeof param !== 'string') return null;
  if (param === 'birthday') return { kind: 'birthday' };
  if (param === 'anniversary') {
    const years = joiningDate && joiningDate.getTime() > 0
      ? Math.max(1, Number(istDate().slice(0, 4)) - Number(istDate(joiningDate).slice(0, 4)))
      : 1;
    return { kind: 'anniversary', years };
  }
  return null;
}
