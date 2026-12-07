import Link from 'next/link';
import { Smartphone, ArrowRight } from 'lucide-react';

/** Home: nudge someone whose mobile number is missing or invalid to add it. */
export function PhoneMissingBanner({ hasWrongNumber }: { hasWrongNumber: boolean }) {
  return (
    <div className="relative flex items-start gap-4 rounded-2xl border border-sky-200 bg-gradient-to-r from-sky-50 to-[#EEF5FF] px-4 py-4 overflow-hidden">
      <div className="pointer-events-none absolute -right-4 -top-4 w-24 h-24 rounded-full bg-sky-100/70 blur-2xl" />

      <div className="shrink-0 w-10 h-10 rounded-xl bg-sky-100 border border-sky-200 flex items-center justify-center">
        <Smartphone className="w-5 h-5 text-sky-700" />
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-semibold text-[#0C447C]">
          {hasWrongNumber ? 'Please update your mobile number 📱' : 'Add your mobile number 📱'}
        </p>
        <p className="text-[12px] text-sky-800 mt-0.5 leading-relaxed">
          {hasWrongNumber
            ? "The number on your HR record doesn't look right. Update it so HR can reach you and your payroll records stay correct."
            : "We don't have your mobile number on record. Add it so HR can reach you and your payroll records stay correct."}
        </p>
        <Link
          href="/settings/account#phone"
          className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#0C447C] hover:text-[#082f57] transition-colors group"
        >
          {hasWrongNumber ? 'Update my number' : 'Add my number'} in Settings
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>
    </div>
  );
}
