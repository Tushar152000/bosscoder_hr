import Link from 'next/link';
import { Smartphone, ArrowRight } from 'lucide-react';

/** Home: nudge someone whose mobile number is missing or invalid to add it. */
export function PhoneMissingBanner({ hasWrongNumber }: { hasWrongNumber: boolean }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-sky-200/80 bg-gradient-to-r from-sky-50 via-[#F3F8FF] to-white px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white">
          <Smartphone className="h-[18px] w-[18px] text-sky-700" />
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[#0C447C]">
            {hasWrongNumber ? 'Please update your mobile number' : 'Add your mobile number'}
          </p>
          <p className="text-[12px] leading-snug text-sky-800/80">
            {hasWrongNumber
              ? "The number on your record doesn't look right — HR uses it to reach you and for payroll."
              : 'HR uses it to reach you and to keep your payroll records correct.'}
          </p>
        </div>
      </div>
      <Link
        href="/settings/account#phone"
        className="group inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-lg bg-[#0C447C] px-3.5 py-2 text-[12px] font-semibold text-white transition hover:bg-[#0a3a6b] sm:self-auto"
      >
        {hasWrongNumber ? 'Update number' : 'Add number'}
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
