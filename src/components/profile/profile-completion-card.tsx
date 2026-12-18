import Link from 'next/link';
import { ArrowRight, CircleUserRound } from 'lucide-react';
import { PROFILE_ITEMS, profileItemHref, type ProfileCompletion } from '@/lib/profile-items';

interface Props {
  completion: ProfileCompletion;
  employeeId: string;
  /** On the edit page itself: no "Complete profile" button. */
  compact?: boolean;
}

/**
 * Compact "Profile 62% complete" strip: progress bar, and one short line of what's
 * missing (each a link to where it's filled in). Hidden once complete.
 */
export function ProfileCompletionCard({ completion, employeeId, compact = false }: Props) {
  if (!completion.missing.length) return null;

  // The three ID card photos read as one item: "ID card photos (3)".
  const missingItems = PROFILE_ITEMS.filter((i) => completion.missing.includes(i.key));
  const photos = missingItems.filter((i) => i.where === 'documents');
  const links = [
    ...missingItems.filter((i) => i.where !== 'documents').map((i) => ({ key: i.key, label: i.label, href: profileItemHref(i.where, employeeId) })),
    ...(photos.length
      ? [{
          key: 'photos',
          label: photos.length === 1 ? photos[0]!.label : `ID card photos (${photos.length})`,
          href: profileItemHref('documents', employeeId),
        }]
      : []),
  ];
  const tone =
    completion.percent >= 75 ? 'bg-emerald-500' : completion.percent >= 40 ? 'bg-amber-500' : 'bg-rose-500';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-[0_2px_8px_-2px_rgba(15,35,104,0.08)]">
      <div className="flex items-center gap-3">
        <CircleUserRound className="h-5 w-5 shrink-0 text-[#0C447C]" />
        <p className="shrink-0 text-[13px] font-semibold text-[#202658]">Profile {completion.percent}% complete</p>
        <div
          className="h-1.5 min-w-[60px] flex-1 overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-valuenow={completion.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Profile completion"
        >
          <div className={`h-full rounded-full ${tone}`} style={{ width: `${completion.percent}%` }} />
        </div>
        <span className="shrink-0 text-[11.5px] tabular-nums text-slate-500">
          {completion.done}/{completion.total}
        </span>
        {!compact && (
          <Link
            href="/profile/edit"
            className="group hidden shrink-0 items-center gap-1 rounded-lg bg-[#0C447C] px-2.5 py-1.5 text-[12px] font-semibold text-white transition hover:bg-[#0a3a6b] sm:inline-flex"
          >
            Complete profile
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>
      <p className="mt-1.5 pl-8 text-[12px] leading-relaxed text-slate-500">
        <span className="font-medium text-slate-600">Missing: </span>
        {links.map((l, i) => (
          <span key={l.key}>
            {i > 0 && <span className="text-slate-300"> · </span>}
            <Link href={l.href} className="text-[#0C447C] hover:underline">
              {l.label}
            </Link>
          </span>
        ))}
      </p>
    </div>
  );
}
