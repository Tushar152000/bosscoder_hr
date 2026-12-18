'use client';

import { useMemo, useState } from 'react';
import { Check, MessagesSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDate } from '@/lib/format';
import { CATEGORY_COLOR, CATEGORY_LABEL, type HrFeedbackItem, type HrFeedbackStatus } from '@/lib/hr-feedback/types';

const STEPS: { status: HrFeedbackStatus; label: string }[] = [
  { status: 'new', label: 'Received' },
  { status: 'in-review', label: 'In review' },
  { status: 'resolved', label: 'Resolved' },
];

const BADGE: Record<HrFeedbackStatus, string> = {
  new: 'border-[#C3D9EF] bg-[#E6F1FB] text-[#0C447C]',
  'in-review': 'border-amber-200 bg-amber-50 text-amber-700',
  resolved: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

type Tab = 'all' | 'open' | 'resolved';
const LONG = 220;

/** Received → In review → Resolved, with the current step highlighted. */
function StatusSteps({ status }: { status: HrFeedbackStatus }) {
  const at = STEPS.findIndex((s) => s.status === status);
  return (
    <ol className="flex items-center" aria-label={`Status: ${STEPS[at]?.label}`}>
      {STEPS.map((s, i) => {
        const done = i < at || status === 'resolved';
        const current = i === at && !done;
        return (
          <li key={s.status} className={cn('flex items-center', i > 0 && 'flex-1')}>
            {i > 0 && <span className={cn('mx-1.5 h-0.5 min-w-3 flex-1 rounded', i <= at ? 'bg-[#1D9E75]' : 'bg-slate-200')} />}
            <span
              className={cn(
                'flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold',
                done ? 'text-slate-800' : current ? 'text-[#0C447C]' : 'text-slate-400',
              )}
              aria-current={current ? 'step' : undefined}
            >
              <span
                className={cn(
                  'grid h-3.5 w-3.5 place-items-center rounded-full border-2',
                  done ? 'border-[#1D9E75] bg-[#1D9E75] text-white' : current ? 'border-[#0C447C] bg-white' : 'border-slate-300 bg-white',
                )}
              >
                {done && <Check className="h-2 w-2" strokeWidth={4} />}
                {current && <span className="h-1 w-1 rounded-full bg-[#0C447C]" />}
              </span>
              {s.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function QueryCard({ f }: { f: HrFeedbackItem }) {
  const [open, setOpen] = useState(false);
  const long = f.message.length > LONG;
  const label = STEPS.find((s) => s.status === f.status)?.label ?? f.status;
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300">
      <div className="flex items-center gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-slate-800">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: CATEGORY_COLOR[f.category] }} />
          <span className="truncate">{CATEGORY_LABEL[f.category]}</span>
        </span>
        <span className={cn('shrink-0 rounded-full border px-2 py-px text-[10.5px] font-semibold', BADGE[f.status])}>{label}</span>
        <span className="ml-auto shrink-0 text-[11.5px] tabular-nums text-slate-400">
          {f.createdAt ? formatDate(new Date(f.createdAt)) : ''}
        </span>
      </div>

      <p className={cn('mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700', long && !open && 'line-clamp-3')}>
        {f.message}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-1 text-[12px] font-semibold text-[#0C447C] hover:underline"
        >
          {open ? 'Show less' : 'Show more'}
        </button>
      )}

      <div className="mt-3 border-t border-slate-100 pt-3">
        <StatusSteps status={f.status} />
      </div>

      {f.response && (
        <div className="mt-3 rounded-lg border border-[#B5D4F4] bg-[#EBF3FE] px-3.5 py-2.5">
          <p className="text-[11.5px] font-semibold text-[#0C447C]">
            Reply from {f.handledByName ?? 'HR'}
            {f.respondedAt && <span className="font-normal text-[#0C447C]/70"> · {formatDate(new Date(f.respondedAt))}</span>}
          </p>
          <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-slate-800">{f.response}</p>
        </div>
      )}
    </li>
  );
}

/** Right-hand panel on Ask HR: the person's own queries with status and HR's replies. */
export function MyQueries({ items }: { items: HrFeedbackItem[] }) {
  const [tab, setTab] = useState<Tab>('all');
  const openCount = items.filter((f) => f.status !== 'resolved').length;
  const resolvedCount = items.length - openCount;
  const shown = useMemo(
    () =>
      items.filter((f) => (tab === 'all' ? true : tab === 'open' ? f.status !== 'resolved' : f.status === 'resolved')),
    [items, tab],
  );
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: items.length },
    { key: 'open', label: 'Open', count: openCount },
    { key: 'resolved', label: 'Resolved', count: resolvedCount },
  ];

  return (
    <section
      aria-labelledby="your-queries"
      className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/60 lg:sticky lg:top-20 lg:max-h-[calc(100vh-7rem)]"
    >
      <div className="border-b border-slate-200 bg-white px-4 pb-3 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="your-queries" className="text-[15px] font-semibold text-slate-900">
            Your queries
          </h2>
          {items.length > 0 && (
            <p className="text-[12px] text-slate-500">
              <span className="font-semibold text-slate-700">{openCount}</span> open ·{' '}
              <span className="font-semibold text-slate-700">{resolvedCount}</span> resolved
            </p>
          )}
        </div>
        {items.length > 0 && (
          <div role="tablist" aria-label="Filter queries" className="mt-3 inline-flex rounded-lg bg-slate-100 p-0.5">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[12.5px] font-medium transition',
                  tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
                )}
              >
                {t.label}
                <span className="tabular-nums text-slate-400">{t.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-2xl border border-[#C3D9EF] bg-[#E6F1FB]">
              <MessagesSquare className="h-6 w-6 text-[#0C447C]" />
            </span>
            <p className="mt-3 text-[13.5px] font-semibold text-slate-800">No queries yet</p>
            <p className="mt-1 max-w-xs text-[12.5px] leading-relaxed text-slate-500">
              Queries you send with your name show up here, with their status and HR’s replies.
            </p>
          </div>
        ) : shown.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12.5px] text-slate-500">
            No {tab === 'open' ? 'open' : 'resolved'} queries.
          </p>
        ) : (
          <ul className="space-y-3">
            {shown.map((f) => (
              <QueryCard key={f.id} f={f} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
