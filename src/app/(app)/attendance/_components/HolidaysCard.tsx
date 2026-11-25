'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { holidaysForYear, type Holiday } from '@/lib/holidays';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return { label: `${d} ${MONTHS[m! - 1]}`, weekday: WEEKDAYS[wd]! };
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

function HolidayRow({ h, past, nextIn }: { h: Holiday; past: boolean; nextIn: number | null }) {
  const { label, weekday } = parts(h.date);
  const isNext = nextIn !== null;
  return (
    <li
      className={cn(
        'flex min-w-0 items-center gap-3 rounded-md px-2.5 py-2',
        isNext && 'bg-[#FDF3E4]',
      )}
    >
      <span
        className={cn(
          'w-12 shrink-0 text-[12px] font-semibold tabular-nums',
          past ? 'text-zinc-300' : 'text-[#B4532A]',
        )}
      >
        {label}
      </span>
      <span
        title={h.name}
        className={cn('min-w-0 flex-1 truncate text-[13px]', past ? 'text-zinc-400' : 'font-medium text-zinc-700')}
      >
        {h.name}
      </span>
      {isNext ? (
        <span className="shrink-0 rounded-full bg-[#FBE7CB] px-2 py-0.5 text-[10px] font-medium text-[#8A3E1C]">
          {nextIn === 0 ? 'Today' : nextIn === 1 ? 'Tomorrow' : `In ${nextIn} days`}
        </span>
      ) : (
        <span className={cn('shrink-0 text-[12px]', past ? 'text-zinc-300' : 'text-zinc-400')}>
          {weekday === 'Sun' ? 'Sun · off anyway' : weekday}
        </span>
      )}
    </li>
  );
}

/**
 * This year's company holidays: upcoming ones as compact rows (the next one
 * highlighted), past ones behind a toggle so they don't crowd the card.
 */
export function HolidaysCard({ today, className }: { today: string; className?: string }) {
  const [showPast, setShowPast] = useState(false);
  const year = Number(today.slice(0, 4));
  const holidays = holidaysForYear(year);
  const upcoming = holidays.filter((h) => h.date >= today);
  const past = holidays.filter((h) => h.date < today);
  const shown = showPast ? holidays : upcoming;
  const next = upcoming[0];

  return (
    <div className={cn('w-full rounded-[10px] border border-zinc-200 bg-white p-4', className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">
          {showPast ? `Holidays ${year}` : `Upcoming holidays · ${year}`}
        </p>
        {past.length > 0 && (
          <button
            type="button"
            onClick={() => setShowPast((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800"
          >
            {showPast ? 'Hide past' : `Show past (${past.length})`}
            <ChevronDown className={cn('h-3 w-3 transition-transform', showPast && 'rotate-180')} />
          </button>
        )}
      </div>

      {holidays.length === 0 ? (
        <p className="px-2.5 py-2 text-[12px] text-zinc-400">The {year} holiday list hasn&apos;t been added yet.</p>
      ) : shown.length === 0 ? (
        <p className="px-2.5 py-2 text-[12px] text-zinc-400">No more holidays in {year}.</p>
      ) : (
        <ul className={cn('grid gap-x-4 gap-y-0.5', shown.length > 1 && 'sm:grid-cols-2')}>
          {shown.map((h) => (
            <HolidayRow
              key={h.date}
              h={h}
              past={h.date < today}
              nextIn={h === next ? daysBetween(today, h.date) : null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
