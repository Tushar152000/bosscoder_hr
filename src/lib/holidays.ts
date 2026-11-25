/**
 * Company holidays. Like Sundays, these are days off: the leave picker won't let
 * anyone select them and a leave range skips them, so they're never deducted.
 *
 * Add next year's list here when HR publishes it (YYYY-MM-DD, sorted).
 * Used on both server and client — keep this file free of server-only imports.
 */

export interface Holiday {
  date: string;
  name: string;
}

export const COMPANY_HOLIDAYS: readonly Holiday[] = [
  { date: '2026-01-01', name: 'New Year' },
  { date: '2026-01-26', name: 'Republic Day' },
  { date: '2026-03-04', name: 'Holi' },
  { date: '2026-03-20', name: 'Eid-ul-Fitr' },
  { date: '2026-04-03', name: 'Good Friday' },
  { date: '2026-08-15', name: 'Independence Day' },
  { date: '2026-10-02', name: 'Mahatma Gandhi Jayanti' },
  { date: '2026-10-20', name: 'Dussehra' },
  { date: '2026-11-08', name: 'Diwali' },
  { date: '2026-12-25', name: 'Christmas' },
];

const BY_DATE = new Map(COMPANY_HOLIDAYS.map((h) => [h.date, h]));

/** The holiday on this day (YYYY-MM-DD), if any. */
export function holidayOn(iso: string): Holiday | undefined {
  return BY_DATE.get(iso);
}

/** Holidays in a calendar year, in date order. */
export function holidaysForYear(year: number): Holiday[] {
  return COMPANY_HOLIDAYS.filter((h) => h.date.startsWith(`${year}-`));
}
