'use client';

import { useEffect, useState } from 'react';
import { Fingerprint, KeyRound, ShieldCheck, UserCheck, UserMinus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn, initials } from '@/lib/utils';
import type { PayrollMember, PayrollVault } from '@/lib/payroll/types';
import { safetyCodeFor } from '@/lib/payroll/vault-crypto';

export function MembersPanel({
  me,
  vault,
  members,
  method,
  onApprove,
  onRemove,
  onRotateRecovery,
}: {
  me: { uid: string };
  vault: PayrollVault | null;
  members: PayrollMember[];
  method: string;
  onApprove: (m: PayrollMember, safetyCode: string) => void;
  onRemove: (m: PayrollMember) => void;
  onRotateRecovery: () => void;
}) {
  // Safety codes are recomputed here from each public key rather than trusted from the server.
  const [codes, setCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    Promise.all(members.map(async (m) => [m.uid, await safetyCodeFor(m.publicKey)] as const)).then((pairs) => {
      if (live) setCodes(Object.fromEntries(pairs));
    });
    return () => {
      live = false;
    };
  }, [members]);

  const active = members.filter((m) => m.status === 'active');

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-3.5">
          <p className="text-[15px] font-semibold text-slate-900">Who can open the vault</p>
          <p className="text-[12px] text-slate-500">
            Each person has their own passkey. Approving someone seals the vault key to their passkey — it needs your{' '}
            {method}.
          </p>
        </div>
        <ul className="divide-y divide-slate-100">
          {members.map((m) => {
            const code = codes[m.uid];
            const mismatch = code && code !== m.safetyCode;
            return (
              <li key={m.uid} className={cn('flex flex-wrap items-center gap-3 px-5 py-3.5', m.status === 'pending' && 'bg-amber-50/60')}>
                <span
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-semibold',
                    m.status === 'active' ? 'bg-[#EBF3FE] text-[#0C447C]' : 'bg-amber-100 text-amber-800',
                  )}
                >
                  {initials(m.displayName, m.email)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-[14px] font-medium text-slate-900">
                    {m.displayName}
                    {m.uid === me.uid && <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-500">you</span>}
                    {m.status === 'pending' ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        Waiting for approval
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        <Fingerprint className="h-3 w-3" /> Has access
                      </span>
                    )}
                  </p>
                  <p className="truncate text-[12px] text-slate-500">
                    {m.email} · passkey on {m.rpId}
                    {m.approvedByEmail && m.status === 'active' ? ` · approved by ${m.approvedByEmail}` : ''}
                  </p>
                  <p className="mt-0.5 font-mono text-[12px] tracking-wider text-slate-600">
                    {code ?? '····-····-····'}
                    {mismatch && <span className="ml-2 font-sans text-red-600">code doesn&apos;t match key — don&apos;t approve</span>}
                  </p>
                </div>
                <div className="flex gap-2">
                  {m.status === 'pending' && code && !mismatch && (
                    <Button size="sm" onClick={() => onApprove(m, code)}>
                      <UserCheck className="h-3.5 w-3.5" /> Approve
                    </Button>
                  )}
                  {m.uid !== me.uid && !(m.status === 'active' && active.length <= 1) && (
                    <Button size="sm" variant="danger" onClick={() => onRemove(m)}>
                      <UserMinus className="h-3.5 w-3.5" /> {m.status === 'pending' ? 'Decline' : 'Remove'}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <aside className="space-y-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-[#0C447C]" /> Approving safely
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-4 text-[12px] leading-relaxed text-slate-600">
            <li>The new person opens Payroll and sets up their {method}.</li>
            <li>They read their safety code to you — on a call or in person, not by chat.</li>
            <li>Approve only if it matches the code here, letter for letter.</li>
          </ol>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
            <KeyRound className="h-4 w-4 text-[#0C447C]" /> Recovery key
          </p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-slate-600">
            Made when {vault?.createdByEmail ?? 'the vault'} created the vault. If it&apos;s lost or may have been seen,
            make a new one — the old one stops working.
          </p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={onRotateRecovery}>
            Make a new recovery key
          </Button>
        </div>
      </aside>
    </div>
  );
}
