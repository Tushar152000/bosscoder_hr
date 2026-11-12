import Link from 'next/link';
import { ArrowRight, Clock } from 'lucide-react';
import type { ReviewSubmission } from '@/types/review';
import { formatDate } from '@/lib/format';

/**
 * For anyone HR has reopened a form for (a manager rating, or their own
 * self-evaluation): what to fill, and by when. Shown until each form is
 * submitted or its deadline passes.
 */
export function ReopenedFormsBanner({ subs }: { subs: ReviewSubmission[] }) {
  if (subs.length === 0) return null;
  const ratings = subs.filter((s) => s.kind === 'manager');
  const self = subs.filter((s) => s.kind === 'self');
  const parts: string[] = [];
  if (ratings.length) {
    parts.push(ratings.length === 1 ? `rate ${ratings[0].subjectName}` : `rate ${ratings.length} people`);
  }
  if (self.length) parts.push(self.length === 1 ? 'update your self-evaluation' : 'update your self-evaluations');

  const deadlines = subs.map((s) => s.reopenedUntil!.getTime());
  const sameDeadline = deadlines.every((d) => d === deadlines[0]);

  return (
    <div className="rounded-xl border border-[#B5D4F4] bg-[#E6F1FB] px-4 py-3.5">
      <div className="flex items-start gap-2.5">
        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#0C447C]" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-[#0C447C]">
            HR has reopened {subs.length === 1 ? 'a form' : `${subs.length} forms`} for you: {parts.join(' and ')}
            {sameDeadline && <> by {formatDate(subs[0].reopenedUntil)}</>}
          </p>
          <p className="mt-0.5 text-[12px] text-[#0C447C]/90">
            Open each one below, fill it in and submit. After the deadline it becomes read-only again.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {subs.map((s) => (
              <Link
                key={s.submissionId}
                href={`/performance/submissions/${s.submissionId}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#B5D4F4] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0C447C] transition hover:bg-[#F3F8FD]"
              >
                {s.kind === 'self' ? 'Your self-evaluation' : s.subjectName}
                <span className="text-[#0C447C]/60">
                  · {s.cycleName}
                  {!sameDeadline && <> · due {formatDate(s.reopenedUntil)}</>}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
