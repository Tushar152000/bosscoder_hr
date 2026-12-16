'use client';

import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { postLeaveSlackCards, previewLeaveSlackCards } from '../leave-slack-actions';
import type { AwayTodayCard } from '@/lib/slack';

/** Today's date in India, YYYY-MM-DD. */
function istToday(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * Founders / HR: send the "On leave" Slack cards for a day (one card per person,
 * approved or not yet) — the same post the 9:30 AM job sends for today. Opens a
 * preview first; nothing is posted until "Post to Slack".
 */
export function LeaveSlackButton() {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(istToday);
  const [cards, setCards] = useState<AwayTodayCard[] | null>(null);
  const [dayOff, setDayOff] = useState(false);
  const [loading, startLoading] = useTransition();
  const [posting, startPosting] = useTransition();

  useEffect(() => {
    if (!open) return;
    setCards(null);
    startLoading(async () => {
      const res = await previewLeaveSlackCards(day);
      if (!res.ok) { toast.error(res.error); return; }
      setCards(res.cards);
      setDayOff(res.dayOff);
    });
  }, [open, day]);

  function post() {
    startPosting(async () => {
      const res = await postLeaveSlackCards(day);
      if (!res.ok) { toast.error(res.error); return; }
      if (!res.posted) { toast.message('Nobody is off that day, so nothing was posted.'); return; }
      toast.success(`Posted ${res.posted} card${res.posted === 1 ? '' : 's'} to Slack`);
      setOpen(false);
    });
  }

  return (
    <>
      <button
        onClick={() => { setDay(istToday()); setOpen(true); }}
        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[12px] font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-800"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z" />
        </svg>
        Post to Slack
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={(e) => { if (e.target === e.currentTarget && !posting) setOpen(false); }}
        >
          <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" />
          <div className="relative flex max-h-[90dvh] w-full max-w-md flex-col rounded-2xl border border-zinc-200 bg-white shadow-xl">
            <div className="border-b border-zinc-100 px-5 py-4">
              <h2 className="text-[14px] font-semibold text-zinc-900">Post leave to Slack</h2>
              <p className="mt-0.5 text-[12px] text-zinc-400">
                One card per person off that day, showing whether their leave is approved. Today&apos;s cards also go out on their own at 9:30 AM.
              </p>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Day</label>
                <input
                  type="date"
                  value={day}
                  onChange={(e) => e.target.value && setDay(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-base text-zinc-700 outline-none sm:text-[13px] focus:border-brand-blue focus:ring-1 focus:ring-blue-200"
                />
              </div>

              {loading || !cards ? (
                <p className="py-6 text-center text-[12px] text-zinc-400">Loading…</p>
              ) : cards.length === 0 ? (
                <p className="py-6 text-center text-[12px] text-zinc-400">
                  {dayOff ? 'That’s a Sunday or a holiday, and ' : ''}Nobody is off that day.
                </p>
              ) : (
                <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
                  {cards.map((c) => (
                    <li key={c.employeeName} className="flex items-center gap-3 px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-zinc-800">{c.employeeName}</p>
                        <p className="truncate text-[11px] text-zinc-400">
                          {[c.department, c.leaveTypeLabel, c.durationLabel].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <span
                        className={[
                          'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                          c.status === 'approved'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-700',
                        ].join(' ')}
                      >
                        {c.status === 'approved' ? 'Approved' : 'Not approved yet'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-zinc-100 px-5 py-3">
              <button
                onClick={() => setOpen(false)}
                disabled={posting}
                className="rounded-lg px-3 py-1.5 text-[12px] font-medium text-zinc-500 transition hover:bg-zinc-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={post}
                disabled={posting || loading || !cards?.length}
                className="rounded-lg bg-brand-blue px-3.5 py-1.5 text-[12px] font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
              >
                {posting ? 'Posting…' : cards?.length ? `Post ${cards.length} to Slack` : 'Post to Slack'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
