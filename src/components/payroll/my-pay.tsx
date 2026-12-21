'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Banknote, ChevronDown, Download, FileText, HandCoins, Printer, ReceiptText, TrendingUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PayslipRecord } from '@/lib/payroll/types';
import { detectColumns, formatINR, monthLabel, payslipBreakdown } from '@/lib/payroll/csv';
import { SalaryTrendChart } from './salary-charts';

type Section = 'payslips' | 'compensation' | 'form16' | 'loans';

/** Indian financial year (Apr–Mar) a month falls in. */
function fyStart(month: string) {
  const [y, m] = month.split('-').map(Number);
  return m >= 4 ? y : y - 1;
}
const fyLabel = (start: number) => `${start} – ${start + 1}`;

function shortMonth(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

/** The designation on a payslip, if the payroll file had that column. */
function titleOf(rec: PayslipRecord) {
  const cols = detectColumns(rec.headers, [rec.values]);
  return cols.designation >= 0 ? rec.values[cols.designation] : '';
}

/** "My Pay": payslips by financial year, and compensation — all from the employee's own decrypted payslips. */
export function MyPay({ records, reveal }: { records: PayslipRecord[]; reveal: boolean }) {
  const [section, setSection] = useState<Section>('payslips');
  const [viewing, setViewing] = useState<PayslipRecord | null>(null);
  const [printing, setPrinting] = useState<PayslipRecord[] | null>(null);
  const me = records.at(-1)!;

  const items: { id: Section; label: string; icon: React.ComponentType<{ className?: string }>; soon?: boolean }[] = [
    { id: 'payslips', label: 'Pay slips', icon: ReceiptText },
    { id: 'compensation', label: 'Compensation', icon: Banknote },
    { id: 'form16', label: 'Form 16', icon: FileText, soon: true },
    { id: 'loans', label: 'Loans & advances', icon: HandCoins, soon: true },
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
      <nav className="h-fit rounded-2xl border border-slate-200 bg-white p-2">
        <p className="px-3 pb-2 pt-2 text-[15px] font-semibold text-slate-900">My Pay</p>
        {items.map(({ id, label, icon: Icon, soon }) => (
          <button
            key={id}
            onClick={() => !soon && setSection(id)}
            disabled={soon}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[14px] transition',
              section === id ? 'bg-[#EBF3FE] font-medium text-[#0C447C]' : 'text-slate-600 hover:bg-slate-50',
              soon && 'cursor-not-allowed text-slate-400 hover:bg-transparent',
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="flex-1">{label}</span>
            {soon && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-500">Soon</span>}
          </button>
        ))}
      </nav>

      <div className="min-w-0">
        {section === 'payslips' && (
          <PaySlips records={records} reveal={reveal} onView={setViewing} onPrint={setPrinting} />
        )}
        {section === 'compensation' && <Compensation records={records} latest={me} reveal={reveal} />}
      </div>

      {viewing && (
        <PayslipViewer record={viewing} onClose={() => setViewing(null)} onPrint={() => setPrinting([viewing])} />
      )}
      {printing && <PrintPayslips records={printing} onDone={() => setPrinting(null)} />}
    </div>
  );
}

// ─── Pay slips ────────────────────────────────────────────────────────────────

function PaySlips({
  records,
  reveal,
  onView,
  onPrint,
}: {
  records: PayslipRecord[];
  reveal: boolean;
  onView: (r: PayslipRecord) => void;
  onPrint: (rs: PayslipRecord[]) => void;
}) {
  const years = useMemo(() => [...new Set(records.map((r) => fyStart(r.month)))].sort((a, b) => b - a), [records]);
  const [fy, setFy] = useState(years[0]);
  const rows = records.filter((r) => fyStart(r.month) === fy).sort((a, b) => b.month.localeCompare(a.month));
  const blur = !reveal && 'blur-[5px] select-none';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="text-[22px] font-semibold text-slate-900">Pay slips</h2>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <label className="block w-full max-w-[420px]">
          <span className="text-[13px] text-slate-500">Select financial year</span>
          <span className="relative mt-1.5 block">
            <select
              value={fy}
              onChange={(e) => setFy(Number(e.target.value))}
              className="h-11 w-full appearance-none rounded-xl border border-slate-200 bg-white px-3.5 pr-10 text-[15px] text-slate-900 focus:border-[#0C447C] focus:outline-none"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {fyLabel(y)}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </span>
        </label>
        <Button variant="secondary" onClick={() => onPrint([...rows].reverse())} disabled={!rows.length}>
          <Download className="h-4 w-4" /> Download payslips
        </Button>
      </div>

      <p className="mt-5 text-[13.5px] text-slate-500">Click a month to open its payslip.</p>
      <div className="mt-2 overflow-hidden rounded-xl border border-slate-200">
        <table className="w-full text-[14px]">
          <thead className="bg-[#F8FAFC] text-left text-[13px] text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Month</th>
              <th className="px-4 py-3 font-semibold">Title</th>
              <th className="px-4 py-3 text-right font-semibold">Gross salary</th>
              <th className="px-4 py-3 text-right font-semibold">In-hand salary</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.month} className="border-t border-slate-100 hover:bg-slate-50/70">
                <td className="px-4 py-3.5">
                  <button onClick={() => onView(r)} className="font-medium text-[#0C447C] hover:underline">
                    {shortMonth(r.month)}
                  </button>
                </td>
                <td className="px-4 py-3.5 text-slate-600">{titleOf(r) || '—'}</td>
                <td className={cn('px-4 py-3.5 text-right tabular-nums text-slate-700', blur)}>
                  {r.summary.gross !== null ? formatINR(r.summary.gross) : '—'}
                </td>
                <td className={cn('px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900', blur)}>
                  {r.summary.net !== null ? formatINR(r.summary.net) : '—'}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-slate-400">
                  No payslips in this financial year.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!reveal && (
        <p className="mt-3 text-[12px] text-slate-400">
          Amounts are hidden — choose <b>Show amounts</b> at the top when nobody else can see your screen.
        </p>
      )}
    </section>
  );
}

// ─── Compensation ─────────────────────────────────────────────────────────────

function Compensation({ records, latest, reveal }: { records: PayslipRecord[]; latest: PayslipRecord; reveal: boolean }) {
  const [selected, setSelected] = useState(latest.month);
  const { earnings, deductions } = useMemo(() => payslipBreakdown(latest), [latest]);
  const blur = !reveal && 'blur-[5px] select-none';
  // Months where the annual CTC changed — raises (or cuts) over time.
  const changes = records
    .map((r, i) => ({ r, prev: records[i - 1] }))
    .filter(({ r, prev }) => prev && r.summary.ctc !== null && prev.summary.ctc !== null && r.summary.ctc !== prev.summary.ctc)
    .reverse();

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-[22px] font-semibold text-slate-900">Compensation</h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <Figure label="Annual CTC" value={latest.summary.ctc} blur={blur} accent />
          <Figure label={`Monthly gross · ${shortMonth(latest.month)}`} value={latest.summary.gross} blur={blur} />
          <Figure label={`Monthly in-hand · ${shortMonth(latest.month)}`} value={latest.summary.net} blur={blur} />
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <Structure title="Monthly earnings" rows={earnings} total={latest.summary.gross} totalLabel="Gross" blur={blur} />
          <Structure title="Monthly deductions" rows={deductions} total={latest.summary.deductions} totalLabel="Total deductions" blur={blur} minus />
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-[#0C447C]" />
          <h3 className="text-[16px] font-semibold text-slate-900">In-hand salary by month</h3>
        </div>
        <div className="mt-3">
          <SalaryTrendChart records={records} selected={selected} onSelect={setSelected} reveal={reveal} />
        </div>
      </section>

      {changes.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="text-[16px] font-semibold text-slate-900">CTC changes</h3>
          <ul className="mt-3 divide-y divide-slate-100">
            {changes.map(({ r, prev }) => {
              const diff = r.summary.ctc! - prev!.summary.ctc!;
              const pct = (diff / prev!.summary.ctc!) * 100;
              return (
                <li key={r.month} className="flex flex-wrap items-center justify-between gap-2 py-3 text-[14px]">
                  <span className="font-medium text-slate-800">{monthLabel(r.month)}</span>
                  <span className={cn('tabular-nums text-slate-600', blur)}>
                    {formatINR(prev!.summary.ctc!)} → <b className="text-slate-900">{formatINR(r.summary.ctc!)}</b>
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-[12px] font-semibold tabular-nums',
                      diff > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700',
                      blur,
                    )}
                  >
                    {diff > 0 ? '+' : '−'}
                    {Math.abs(pct).toFixed(1)}%
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function Figure({ label, value, blur, accent }: { label: string; value: number | null; blur: string | false; accent?: boolean }) {
  return (
    <div className={cn('rounded-xl px-4 py-3.5 ring-1', accent ? 'bg-[#EBF3FE]/60 ring-[#0C447C]/15' : 'bg-[#F8FAFC] ring-slate-200/70')}>
      <p className="text-[12px] font-medium text-slate-500">{label}</p>
      <p className={cn('mt-1 text-[22px] font-semibold tabular-nums', accent ? 'text-[#0C447C]' : 'text-slate-900', blur)}>
        {value !== null ? formatINR(value) : '—'}
      </p>
    </div>
  );
}

function Structure({
  title,
  rows,
  total,
  totalLabel,
  blur,
  minus,
}: {
  title: string;
  rows: { label: string; value: number }[];
  total: number | null;
  totalLabel: string;
  blur: string | false;
  minus?: boolean;
}) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{title}</p>
      <dl className="mt-2 divide-y divide-slate-100">
        {rows.map((r) => (
          <div key={r.label} className="flex justify-between py-2 text-[14px]">
            <dt className="text-slate-600">{r.label}</dt>
            <dd className={cn('tabular-nums text-slate-900', blur)}>
              {minus && r.value ? '−' : ''}
              {formatINR(r.value)}
            </dd>
          </div>
        ))}
        <div className="flex justify-between py-2 text-[14px] font-semibold">
          <dt className="text-slate-900">{totalLabel}</dt>
          <dd className={cn('tabular-nums text-slate-900', blur)}>{total !== null ? formatINR(total) : '—'}</dd>
        </div>
      </dl>
    </div>
  );
}

// ─── Payslip document ─────────────────────────────────────────────────────────

/** A printable payslip, laid out like a standard Indian salary slip. */
function PayslipDocument({ record }: { record: PayslipRecord }) {
  const { earnings, deductions, details } = useMemo(() => payslipBreakdown(record), [record]);
  const title = titleOf(record);
  const lines = Math.max(earnings.length, deductions.length);
  const dedTotal = record.summary.deductions ?? deductions.reduce((s, d) => s + d.value, 0);
  const grossTotal = record.summary.gross ?? earnings.reduce((s, e) => s + e.value, 0);

  return (
    <article className="payslip-page mx-auto w-full max-w-[760px] rounded-2xl border border-slate-200 bg-white p-8 text-slate-900">
      <header className="flex items-start justify-between border-b border-slate-200 pb-4">
        <div>
          <p className="text-[18px] font-bold text-[#0C447C]">Bosscoder Academy</p>
          <p className="text-[12px] text-slate-500">Payslip</p>
        </div>
        <div className="text-right">
          <p className="text-[16px] font-semibold">{monthLabel(record.month)}</p>
          <p className="text-[12px] text-slate-500">Pay period</p>
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-8 gap-y-1.5 border-b border-slate-200 py-4 text-[13px]">
        <Row label="Employee name" value={record.name} />
        <Row label="Employee ID" value={record.employeeCode ?? '—'} />
        {title && <Row label="Designation" value={title} />}
        {details
          .filter((d) => d.label !== 'Designation')
          .map((d) => (
            <Row key={d.label} label={d.label} value={d.value} />
          ))}
      </dl>

      <table className="mt-4 w-full text-[13px]">
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            <th className="py-2 font-semibold">Earnings</th>
            <th className="py-2 text-right font-semibold">Amount</th>
            <th className="w-8" />
            <th className="py-2 font-semibold">Deductions</th>
            <th className="py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: lines }, (_, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-2">{earnings[i]?.label ?? ''}</td>
              <td className="py-2 text-right tabular-nums">{earnings[i] ? formatINR(earnings[i].value) : ''}</td>
              <td />
              <td className="py-2">{deductions[i]?.label ?? ''}</td>
              <td className="py-2 text-right tabular-nums">{deductions[i] ? formatINR(deductions[i].value) : ''}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-2.5">Gross earnings</td>
            <td className="py-2.5 text-right tabular-nums">{formatINR(grossTotal)}</td>
            <td />
            <td className="py-2.5">Total deductions</td>
            <td className="py-2.5 text-right tabular-nums">{formatINR(dedTotal)}</td>
          </tr>
        </tbody>
      </table>

      <div className="mt-4 flex items-center justify-between rounded-xl bg-[#EBF3FE] px-5 py-4">
        <p className="text-[14px] font-semibold">Net pay (in-hand)</p>
        <p className="text-[22px] font-bold tabular-nums text-[#0C447C]">
          {record.summary.net !== null ? formatINR(record.summary.net) : '—'}
        </p>
      </div>
      {record.summary.ctc !== null && (
        <p className="mt-2 text-right text-[12px] text-slate-500">Annual CTC {formatINR(record.summary.ctc)}</p>
      )}
      <p className="mt-6 text-center text-[11px] text-slate-400">
        Computer-generated from your encrypted payroll record · no signature required
      </p>
    </article>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

function PayslipViewer({ record, onClose, onPrint }: { record: PayslipRecord; onClose: () => void; onPrint: () => void }) {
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

  return createPortal(
    <div
      className="fixed inset-0 z-[80] overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="vault-pop mx-auto my-6 max-w-[760px]">
        <div className="mb-3 flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onPrint}>
            <Printer className="h-4 w-4" /> Print / Save as PDF
          </Button>
          <button onClick={onClose} aria-label="Close" className="rounded-lg bg-white/90 p-1.5 text-slate-500 hover:text-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>
        <PayslipDocument record={record} />
      </div>
    </div>,
    document.body,
  );
}

/** Renders the payslips off-screen and opens the browser's print dialog (Save as PDF). */
function PrintPayslips({ records, onDone }: { records: PayslipRecord[]; onDone: () => void }) {
  const done = useCallback(() => {
    document.body.classList.remove('print-payslips');
    onDone();
  }, [onDone]);
  useEffect(() => {
    document.body.classList.add('print-payslips');
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
      document.body.classList.remove('print-payslips');
    };
  }, [done]);

  return createPortal(
    <div className="payslip-print-root hidden">
      {records.map((r) => (
        <PayslipDocument key={r.month} record={r} />
      ))}
    </div>,
    document.body,
  );
}
