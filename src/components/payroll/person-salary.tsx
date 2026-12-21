'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, Fingerprint, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PayrollEmployeeRef, PayslipRecord } from '@/lib/payroll/types';
import { openPayslipForHr } from '@/lib/payroll/vault-crypto';
import { getPayslipKeysAction, getPersonSlipsAction } from '@/app/(app)/payroll/actions';
import { PayslipBreakdown, PayslipMonthTable, SalaryStats, SalaryTrendChart } from './salary-charts';

type State =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; records: PayslipRecord[]; hasAccess: boolean };

/** HR's view of one person: every month of their payroll, opened from HR's copies with the vault key. */
export function PersonSalaryPanel({
  person,
  vaultKey,
  vaultId,
  onClose,
}: {
  person: PayrollEmployeeRef;
  vaultKey: CryptoKey;
  vaultId: string;
  onClose: () => void;
}) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [slips, keys] = await Promise.all([getPersonSlipsAction({ employeeId: person.employeeId }), getPayslipKeysAction()]);
      if (!slips.ok) return live && setState({ status: 'error', error: slips.error });
      try {
        const records: PayslipRecord[] = [];
        for (const m of slips.data) {
          if (m.hrBox) records.push(await openPayslipForHr(vaultKey, vaultId, person.employeeId, m.month, m.hrBox));
        }
        if (!live) return;
        setState({
          status: 'ready',
          records,
          hasAccess: keys.ok && keys.data.some((k) => k.employeeId === person.employeeId),
        });
        setSelected(records.at(-1)?.month ?? null);
      } catch (e) {
        if (live) setState({ status: 'error', error: (e as Error).message });
      }
    })();
    return () => {
      live = false;
    };
  }, [person.employeeId, vaultId, vaultKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const current = state.status === 'ready' ? (state.records.find((r) => r.month === selected) ?? state.records.at(-1)) : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex justify-end bg-slate-950/40 backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${person.displayName} — salary history`}
        className="vault-rise flex h-full w-full max-w-[880px] flex-col bg-[#F8FAFC] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Salary history</p>
            <h2 className="mt-0.5 text-[20px] font-semibold text-slate-900">{person.displayName}</h2>
            <p className="text-[13px] text-slate-500">
              {person.department}
              {person.employeeCode ? ` · ${person.employeeCode}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {state.status === 'ready' && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium ring-1 ${
                  state.hasAccess ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-50 text-slate-500 ring-slate-200'
                }`}
                title={state.hasAccess ? 'They can open their own payslips' : "They haven't set up My payslips yet"}
              >
                <Fingerprint className="h-3.5 w-3.5" />
                {state.hasAccess ? 'Sees own payslips' : 'Payslip access not set up'}
              </span>
            )}
            <Button variant="secondary" size="sm" onClick={() => setReveal((v) => !v)}>
              {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {reveal ? 'Hide' : 'Show amounts'}
            </Button>
            <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {state.status === 'loading' && (
            <div className="flex h-64 items-center justify-center gap-2 text-[14px] text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Decrypting {person.displayName.split(' ')[0]}&apos;s months…
            </div>
          )}
          {state.status === 'error' && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-[14px] text-red-800">{state.error}</div>
          )}
          {state.status === 'ready' && !current && (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-[14px] text-slate-500">
              No personal payslips yet. They&apos;re created from uploads made from now on — re-upload a month to create them for
              it.
            </div>
          )}
          {state.status === 'ready' && current && (
            <>
              <SalaryStats records={state.records} selected={current} reveal={reveal} />
              <section className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="text-[15px] font-semibold text-slate-900">Net pay by month</h3>
                <div className="mt-3">
                  <SalaryTrendChart records={state.records} selected={current.month} onSelect={setSelected} reveal={reveal} />
                </div>
              </section>
              <PayslipBreakdown record={current} reveal={reveal} />
              <PayslipMonthTable records={state.records} selected={current.month} onSelect={setSelected} reveal={reveal} />
            </>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
