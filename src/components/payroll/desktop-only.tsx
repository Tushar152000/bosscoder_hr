'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Laptop, ShieldCheck, Wallet } from 'lucide-react';
import { isTouchOnlyDevice } from '@/lib/payroll/device';

/** Shown instead of Payroll on phones and tablets. */
export function DesktopOnlyNotice({ showMyPay = false }: { showMyPay?: boolean }) {
  return (
    <div className="mx-auto max-w-[560px] rounded-3xl border border-slate-200 bg-white px-6 py-10 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EBF3FE] text-[#0C447C]">
        <Laptop className="h-7 w-7" />
      </span>
      <h2 className="mt-4 text-[20px] font-semibold text-slate-900">Open Payroll on your laptop</h2>
      <p className="mx-auto mt-2 max-w-[420px] text-[14px] leading-relaxed text-slate-600">
        Payroll decrypts the whole company&apos;s salaries on the device that opens it. To keep that safe, it only works on a
        laptop or desktop — not on phones or tablets.
      </p>
      <p className="mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[12.5px] text-emerald-800">
        <ShieldCheck className="h-3.5 w-3.5" /> Nothing was loaded or unlocked on this device
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {showMyPay && (
          <Link
            href="/payslips"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0C447C] px-4 text-[14px] font-medium text-white hover:bg-[#0a3a6a]"
          >
            <Wallet className="h-4 w-4" /> Open My Pay instead
          </Link>
        )}
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-[14px] font-medium text-slate-900 hover:bg-slate-50"
        >
          Back to home
        </Link>
      </div>
    </div>
  );
}

/**
 * Renders Payroll only on a laptop/desktop. Phones are already stopped on the
 * server; this catches tablets that present themselves as desktops. Nothing
 * inside mounts (so nothing is fetched or unlocked) until the check passes.
 */
export function DesktopOnly({ children, showMyPay }: { children: React.ReactNode; showMyPay?: boolean }) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => setOk(!isTouchOnlyDevice()), []);
  if (ok === null) return null;
  return ok ? <>{children}</> : <DesktopOnlyNotice showMyPay={showMyPay} />;
}
