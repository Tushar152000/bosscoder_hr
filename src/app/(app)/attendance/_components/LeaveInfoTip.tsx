'use client';

import { useState } from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { BalanceKey } from '@/types/attendance';

export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** What each kind of leave is, in terms of how the portal counts it. */
export function leaveInfo(pool: BalanceKey, total: number): string {
  const yearly = `${fmt(total)} days each financial year (April–March).`;
  switch (pool) {
    case 'casual':
      return `For short or unplanned time off. ${yearly} When it runs out, extra days come from Privilege leave, then unpaid.`;
    case 'privilege':
      return `For planned time off, like a holiday. ${yearly} It also covers Casual leave once that runs out; beyond it, days are unpaid.`;
    case 'marriage':
      return `For your wedding. ${yearly} Extra days beyond it are unpaid.`;
    case 'medical':
      return `Long-term medical leave, for a longer illness or recovery. ${yearly} You can attach a doctor's note to the request.`;
    case 'unpaid':
      return 'Time off beyond your paid leave. No limit, but pay is deducted for these days.';
    case 'wfh':
      return 'Working from home instead of the office. No limit; the count is just a record.';
  }
}

/**
 * Small ⓘ that explains a leave type — on hover, keyboard focus, or tap. The bubble
 * spans the nearest `relative` row, so it never runs off the panel or the screen.
 */
export function InfoTip({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="group inline-flex align-middle" onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={`What is ${label}?`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className="grid h-4 w-4 place-items-center rounded-full text-zinc-400 transition hover:text-[#0C447C] focus-visible:text-[#0C447C] focus-visible:outline-none"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute inset-x-0 top-full z-30 mt-1 rounded-lg bg-zinc-900 px-3 py-2 text-left text-[11px] font-normal normal-case leading-relaxed tracking-normal text-white shadow-lg transition',
          'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
          open && 'opacity-100',
        )}
      >
        <span className="mb-0.5 block font-semibold">{label}</span>
        {text}
      </span>
    </span>
  );
}
