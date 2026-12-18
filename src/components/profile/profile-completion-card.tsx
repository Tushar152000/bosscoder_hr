import Link from 'next/link';
import { ArrowRight, CircleUserRound, Plus } from 'lucide-react';
import { PROFILE_ITEMS, profileItemHref, type ProfileCompletion } from '@/lib/profile-items';

interface Props {
  completion: ProfileCompletion;
  employeeId: string;
  /** On the edit page itself: no "Complete my profile" link. */
  compact?: boolean;
}

/** "Your profile is 62% complete" + one link per missing item. Hidden once complete. */
export function ProfileCompletionCard({ completion, employeeId, compact = false }: Props) {
  if (!completion.missing.length) return null;
  const missing = PROFILE_ITEMS.filter((i) => completion.missing.includes(i.key));
  const tone =
    completion.percent >= 75 ? 'bg-emerald-500' : completion.percent >= 40 ? 'bg-amber-500' : 'bg-rose-500';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-[0_2px_8px_-2px_rgba(15,35,104,0.08)] md:px-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#C3D9EF] bg-[#E6F1FB]">
          <CircleUserRound className="h-5 w-5 text-[#0C447C]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <p className="text-[13px] font-semibold text-[#202658]">
              Your profile is {completion.percent}% complete
            </p>
            <p className="text-[11px] text-slate-500">
              {completion.done} of {completion.total} done
            </p>
          </div>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-valuenow={completion.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Profile completion"
          >
            <div className={`h-full rounded-full ${tone} transition-all`} style={{ width: `${completion.percent}%` }} />
          </div>
          <p className="mt-2.5 text-[12px] text-slate-500">Still to add:</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {missing.map((i) => (
              <Link
                key={i.key}
                href={profileItemHref(i.where, employeeId)}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] font-medium text-slate-700 transition hover:border-[#0C447C]/40 hover:bg-[#E6F1FB] hover:text-[#0C447C]"
              >
                <Plus className="h-3 w-3" />
                {i.label}
              </Link>
            ))}
          </div>
          {!compact && (
          <Link
            href="/profile/edit"
            className="group mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#0C447C] hover:text-[#0a3a6b]"
          >
            Complete my profile
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
          )}
        </div>
      </div>
    </div>
  );
}
