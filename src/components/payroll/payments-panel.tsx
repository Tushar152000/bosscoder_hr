'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CalendarDays, Check, Download, FileCheck2, Info, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { useDialog } from '@/components/ui/modal';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { reloadIfStale } from '@/lib/payroll/stale-page';
import { formatINR, monthLabel, parseCsv, toCsv, toTable } from '@/lib/payroll/csv';
import { decryptDraft, decryptMaster, decryptPayments, encryptPayments } from '@/lib/payroll/vault-crypto';
import { computeRow, daysInMonth, normaliseRow, type PayrollDraft, type SalaryMaster } from '@/lib/payroll/prepare';
import {
  PAYMENT_TYPES,
  computePayments,
  importPayments,
  isTaxed,
  markPaid,
  payContexts,
  paymentTemplate,
  paymentType,
  paymentsToSheet,
  taxMonthsUpTo,
  type PayContext,
  type Payment,
  type PaymentsMonth,
} from '@/lib/payroll/payments';
import type { PayrollEmployeeRef } from '@/lib/payroll/types';
import { getPaymentsAction, getPayrollDraftAction, getPayrollMasterAction, savePaymentsAction } from '@/app/(app)/payroll/actions';

type Change = 'add' | 'import' | 'edit' | 'delete' | 'paid' | 'unpaid';

const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
/** Today if it's in the month, else the month's first day. */
const defaultDate = (month: string) => (istToday().startsWith(month) ? istToday() : `${month}-01`);
const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const people = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;
const personLabel = (r: PayrollEmployeeRef) => `${r.displayName} · ${r.employeeCode ?? r.email}`;

const FIELD = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[14px] text-slate-900 focus:border-[#0C447C] focus:outline-none';

function download(name: string, headers: string[], rows: string[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(headers, rows)], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

/** One-off payments outside the monthly payroll: any type, any day, for the month HR picks. */
export function PaymentsPanel({
  vaultKey,
  vaultId,
  directory,
  me,
}: {
  vaultKey: CryptoKey;
  vaultId: string;
  directory: PayrollEmployeeRef[];
  me: { email: string };
}) {
  const { confirm, dialog } = useDialog();
  const [month, setMonth] = useState(() => istToday().slice(0, 7));
  const [payments, setPayments] = useState<Payment[]>([]);
  const [ctxOf, setCtxOf] = useState<Map<string, PayContext>>(new Map());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirRef = useRef(directory);
  dirRef.current = directory;

  const blank = useCallback((m: string) => ({ person: '', type: '', amount: '', tds: '', date: defaultDate(m), note: '' }), []);
  const [form, setForm] = useState(() => blank(month));

  // ── Load the month, and what its TDS depends on ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setFailed(false);
      setPayments([]);
      setForm(blank(month));
      try {
        const [pay, d, mb] = await Promise.all([
          getPaymentsAction({ months: taxMonthsUpTo(month) }),
          getPayrollDraftAction({ month }),
          getPayrollMasterAction(),
        ]);
        if (!pay.ok) throw new Error(pay.error);
        if (!d.ok) throw new Error(d.error);
        if (!mb.ok) throw new Error(mb.error);
        const byMonth = new Map<string, Payment[]>();
        for (const b of pay.data) byMonth.set(b.month, (await decryptPayments<PaymentsMonth>(vaultKey, vaultId, b.month, b.box)).payments);
        const master = mb.data ? await decryptMaster<SalaryMaster>(vaultKey, vaultId, mb.data.box) : null;
        const draft = d.data.current ? await decryptDraft<PayrollDraft>(vaultKey, vaultId, month, d.data.current.box) : null;
        if (cancelled) return;
        const rows = (draft?.rows ?? []).map(normaliseRow);
        setCtxOf(payContexts(dirRef.current, master, rows, (r) => computeRow(r, month).prorated, byMonth, month));
        setPayments(byMonth.get(month) ?? []);
      } catch (e) {
        if (cancelled) return;
        setFailed(true);
        if (!reloadIfStale(e)) toast.error(e instanceof Error ? e.message : "Couldn't open this month's payments.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [month, vaultKey, vaultId, blank]);

  /** Applies a change to the latest saved list, so two people working at once can't undo each other. */
  const change = async (kind: Change, fn: (list: Payment[]) => { payments: Payment[]; count: number }): Promise<number | null> => {
    setBusy(true);
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const cur = await getPaymentsAction({ months: [month] });
        if (!cur.ok) throw new Error(cur.error);
        const saved = cur.data[0];
        const list = saved ? (await decryptPayments<PaymentsMonth>(vaultKey, vaultId, month, saved.box)).payments : [];
        const next = fn(list);
        if (!next.count) {
          setPayments(list);
          return 0;
        }
        const { box, sizeBytes } = await encryptPayments(vaultKey, vaultId, month, { v: 1, month, payments: next.payments } satisfies PaymentsMonth);
        const res = await savePaymentsAction({ month, box, sizeBytes, expectedVersion: saved?.version ?? 0, change: kind, count: next.count });
        if (res.ok) {
          setPayments(next.payments);
          return next.count;
        }
        if (!/changed these payments/i.test(res.error)) throw new Error(res.error);
      }
      throw new Error('Someone else is changing these payments. Try again in a moment.');
    } catch (e) {
      if (!reloadIfStale(e)) toast.error(e instanceof Error ? e.message : 'Saving failed. Nothing was changed.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  // ── Derived ──
  const results = useMemo(() => computePayments(payments, ctxOf), [payments, ctxOf]);
  const sorted = useMemo(() => [...payments].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)), [payments]);
  const pending = payments.filter((p) => !p.paid);
  const ready = pending.filter((p) => results.get(p.id)!.tds !== null && results.get(p.id)!.net > 0);
  const needTds = pending.filter((p) => results.get(p.id)!.tds === null);
  const sum = (list: Payment[], f: 'net' | 'tds') => list.reduce((s, p) => s + (results.get(p.id)![f] ?? 0), 0);
  const paid = payments.filter((p) => p.paid);

  const choices = useMemo(
    () => directory.filter((r) => r.status !== 'left' || (r.exitDate ?? '') >= `${month}-01`).sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [directory, month],
  );
  const person = choices.find((r) => personLabel(r) === form.person) ?? null;
  const amount = Math.round(Number(form.amount) || 0);
  const type = paymentType(form.type);
  const draftPayment: Payment | null =
    person && type && amount > 0
      ? {
          id: 'new',
          employeeId: person.employeeId,
          employeeCode: person.employeeCode,
          name: person.displayName,
          kind: person.employmentType ?? 'full-time',
          type,
          amount,
          date: form.date,
          note: form.note.trim().slice(0, 120),
          ...(form.tds.trim() !== '' && isTaxed(type) ? { tdsTyped: Math.max(0, Math.round(Number(form.tds) || 0)) } : {}),
        }
      : null;
  const preview = draftPayment ? computePayments([...payments, draftPayment], ctxOf).get('new')! : null;
  const dateOk = form.date.startsWith(month) && form.date.length === 10;

  // ── Actions ──
  const add = async () => {
    if (!draftPayment || !dateOk) return;
    const p = { ...draftPayment, id: crypto.randomUUID() };
    if (await change('add', (list) => ({ payments: [...list, p], count: 1 }))) {
      toast.success(`${p.type} for ${p.name} added`);
      setForm(blank(month));
    }
  };

  const pay = async (list: Payment[]) => {
    const ok = await confirm({
      title: `Mark ${people(list.length)} as paid?`,
      body: (
        <div className="space-y-2 text-[14px]">
          <p>
            Total to pay: <b>{formatINR(sum(list, 'net'))}</b>. Do this after sending the money in Razorpay: this page keeps the
            record, it doesn&apos;t move money.
          </p>
          <p className="text-slate-600">The TDS is then fixed, and counted in {monthLabel(month)}&apos;s payroll and the months after.</p>
        </div>
      ),
      confirmLabel: 'Mark as paid',
    });
    if (!ok) return;
    const ids = new Set(list.map((p) => p.id));
    const n = await change('paid', (cur) => {
      const r = markPaid(cur, ids, ctxOf, me.email);
      return { payments: r.payments, count: r.done };
    });
    if (n) toast.success(`${people(n)} marked as paid`);
  };

  const unpay = async (p: Payment) => {
    const ok = await confirm({
      title: `Move ${p.name}'s ${p.type.toLowerCase()} back to “To pay”?`,
      body: 'Use this only if it was marked by mistake. It stops counting in payroll TDS until it’s marked as paid again.',
      confirmLabel: 'Move back',
      intent: 'danger',
    });
    if (ok) await change('unpaid', (list) => ({ payments: list.map((x) => (x.id === p.id ? { ...x, paid: undefined } : x)), count: 1 }));
  };

  const remove = async (p: Payment) => {
    const ok = await confirm({
      title: `Delete this ${p.type.toLowerCase()} for ${p.name}?`,
      body: `${formatINR(p.amount)} · ${shortDate(p.date)}`,
      confirmLabel: 'Delete',
      intent: 'danger',
    });
    if (!ok) return;
    // Someone may have marked it paid meanwhile; a paid one must be moved back first.
    const n = await change('delete', (list) => {
      const next = list.filter((x) => x.id !== p.id || x.paid);
      return { payments: next, count: list.length - next.length };
    });
    if (n === 0) toast.error('It was changed by someone else, so it wasn’t deleted.');
  };

  const importFile = async (file: File) => {
    if (!/\.csv$/i.test(file.name)) {
      toast.error('Please save the sheet as CSV first', { description: 'In Excel or Google Sheets: File → Download → CSV.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('That file is larger than 5 MB. Is it the right sheet?');
      return;
    }
    const { headers, rows } = toTable(parseCsv(await file.text()));
    const read = (existing: Payment[]) => importPayments(headers, rows, directory, month, existing, defaultDate(month), () => crypto.randomUUID());
    const res = read(payments);
    if (res.missing.length) {
      toast.error(`This isn’t a payments sheet: ${res.missing.join(', ')} not found`, { description: 'Click “Sheet template” to get one with the right columns.' });
      return;
    }
    if (!res.payments.length && !res.problems.length) {
      toast.message(res.duplicates ? 'Every payment in that sheet is already here' : 'No row in that sheet has an amount');
      return;
    }
    const ok = await confirm({
      title: res.payments.length ? `Add ${people(res.payments.length)} to ${monthLabel(month)}?` : 'Nothing to add from this sheet',
      body: (
        <div className="space-y-2 text-[14px]">
          {res.payments.length > 0 && (
            <p>
              Total entered: <b>{formatINR(res.payments.reduce((s, p) => s + p.amount, 0))}</b>. They are added as “To pay”.
            </p>
          )}
          {res.problems.length > 0 && (
            <div className="text-amber-700">
              <p>Left out ({res.problems.length}):</p>
              <ul className="max-h-40 list-disc overflow-auto pl-5">
                {res.problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {res.duplicates > 0 && <p className="text-slate-500">Already here, skipped: {res.duplicates}</p>}
        </div>
      ),
      confirmLabel: res.payments.length ? 'Add payments' : 'OK',
    });
    if (!ok || !res.payments.length) return;
    const n = await change('import', (list) => {
      const fresh = read(list).payments;
      return { payments: [...list, ...fresh], count: fresh.length };
    });
    if (n) toast.success(`${people(n)} added from the sheet`);
  };

  const canDrop = !loading && !failed && !busy;
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const drop = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = canDrop ? 'copy' : 'none';
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (canDrop && file) void importFile(file);
    },
  };

  return (
    <div className="relative space-y-4 text-slate-900" {...drop}>
      {dialog}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-start justify-center rounded-2xl border-2 border-dashed border-[#0C447C] bg-[#EBF3FE]/85 pt-28">
          <div className="rounded-2xl bg-white px-8 py-6 text-center shadow-lg ring-1 ring-slate-200">
            <Upload className="mx-auto h-6 w-6 text-[#0C447C]" />
            <p className="mt-2 text-[16px] font-semibold text-slate-900">Drop the payments sheet for {monthLabel(month)}</p>
            <p className="text-[13px] text-slate-600">CSV · you&apos;ll see what is added before anything is saved.</p>
          </div>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="text-[12.5px] font-medium text-slate-500">Payment month</span>
            <span className="relative mt-1 flex items-center">
              <CalendarDays className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
              <input
                type="month"
                value={month}
                disabled={busy}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
                className="h-10 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[14px] text-slate-900 focus:border-[#0C447C] focus:outline-none"
              />
            </span>
          </label>
          <div className="min-w-0 flex-1 pb-1">
            <p className="text-[18px] font-semibold text-slate-900">Make payment · {monthLabel(month)}</p>
            <p className="text-[12.5px] text-slate-500">Pay someone outside the monthly payroll: a reimbursement, bonus, arrears or anything else.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importFile(f);
              }}
            />
            <Button
              variant="secondary"
              onClick={() => {
                const t = paymentTemplate(directory);
                download(`payments-${month}-sheet.csv`, t.headers, t.rows);
              }}
            >
              <Download className="h-4 w-4" /> Sheet template
            </Button>
            <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={!canDrop}>
              <Upload className="h-4 w-4" /> Import sheet
            </Button>
            <Button
              variant="secondary"
              disabled={!payments.length}
              onClick={() => {
                const s = paymentsToSheet(sorted, results);
                download(`payments-${month}-list.csv`, s.headers, s.rows);
                toast.message('Downloaded as a plain CSV', { description: 'Delete it once the payments are made.' });
              }}
            >
              <FileCheck2 className="h-4 w-4" /> Download list
            </Button>
          </div>
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-[12.5px] text-slate-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Send the money in Razorpay, then mark it as paid here. Drag a CSV anywhere onto this page to add many at once.
        </p>
      </section>

      {!loading && !failed && (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-[15px] font-semibold text-slate-900">Add a payment</p>
            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-6">
              <label className="block xl:col-span-2">
                <span className="text-[12.5px] font-medium text-slate-500">Employee</span>
                <input
                  list="payment-people"
                  value={form.person}
                  onChange={(e) => setForm({ ...form, person: e.target.value })}
                  placeholder="Type a name or Employee ID"
                  className={cn(FIELD, 'mt-1', form.person && !person && 'border-amber-400')}
                />
                <datalist id="payment-people">
                  {choices.map((r) => (
                    <option key={r.employeeId} value={personLabel(r)} />
                  ))}
                </datalist>
              </label>
              <div>
                <span className="text-[12.5px] font-medium text-slate-500">Type</span>
                <Combobox value={form.type} onChange={(v) => setForm({ ...form, type: v })} options={PAYMENT_TYPES} className="mt-1 h-10 w-full" />
              </div>
              <label className="block">
                <span className="text-[12.5px] font-medium text-slate-500">Amount (₹)</span>
                <input type="number" min={0} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={cn(FIELD, 'mt-1')} />
              </label>
              <label className="block">
                <span className="text-[12.5px] font-medium text-slate-500">TDS (₹)</span>
                <input
                  type="number"
                  min={0}
                  value={isTaxed(type) ? form.tds : ''}
                  disabled={!isTaxed(type)}
                  onChange={(e) => setForm({ ...form, tds: e.target.value })}
                  placeholder={!isTaxed(type) ? 'None' : preview && preview.tds === null ? 'Type TDS' : 'Automatic'}
                  className={cn(FIELD, 'mt-1 disabled:bg-slate-50')}
                />
              </label>
              <label className="block">
                <span className="text-[12.5px] font-medium text-slate-500">Date</span>
                <input
                  type="date"
                  value={form.date}
                  min={`${month}-01`}
                  max={`${month}-${daysInMonth(month)}`}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                  className={cn(FIELD, 'mt-1')}
                />
              </label>
              <label className="block xl:col-span-4">
                <span className="text-[12.5px] font-medium text-slate-500">Note (optional)</span>
                <input value={form.note} maxLength={120} onChange={(e) => setForm({ ...form, note: e.target.value })} className={cn(FIELD, 'mt-1')} />
              </label>
              <div className="flex items-end justify-end gap-4 xl:col-span-2">
                {preview && (
                  <p className="pb-1 text-right text-[12.5px] text-slate-600">
                    {preview.tds === null ? (
                      <span className="text-amber-700">Type the TDS (0 if none)</span>
                    ) : (
                      <>
                        TDS {formatINR(preview.tds)}
                        <br />
                        They receive <b className="text-slate-900">{formatINR(preview.net)}</b>
                        {preview.capped && (
                          <>
                            <br />
                            The rest of the tax is spread over the next payrolls
                          </>
                        )}
                      </>
                    )}
                  </p>
                )}
                <Button onClick={() => void add()} disabled={!draftPayment || !dateOk || busy} isLoading={busy}>
                  <Plus className="h-4 w-4" /> Add
                </Button>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 px-5 py-3.5 text-[13.5px] text-slate-600">
              <p>
                To pay <b className="tabular-nums text-slate-900">{formatINR(sum(pending, 'net'))}</b> · {pending.length}
              </p>
              <p>
                Paid <b className="tabular-nums text-emerald-700">{formatINR(sum(paid, 'net'))}</b> · {paid.length}
              </p>
              <p>
                TDS <b className="tabular-nums text-slate-900">{formatINR(sum(payments, 'tds'))}</b>
              </p>
              {needTds.length > 0 && <p className="text-amber-700">{needTds.length} need TDS typed in</p>}
              <Button size="sm" className="ml-auto" disabled={!ready.length || busy} onClick={() => void pay(ready)}>
                <Check className="h-3.5 w-3.5" /> Mark all as paid ({ready.length})
              </Button>
            </div>
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full min-w-[980px] text-left text-[13px]">
                <thead className="sticky top-0 bg-[#F8FAFC] text-[12px] text-slate-600">
                  <tr>
                    {['Employee', 'Type', 'Date', 'Gross', 'TDS', 'They receive', 'Note', 'Status', ''].map((h, i) => (
                      <th key={i} className={cn('px-4 py-2.5 font-medium', i >= 3 && i <= 5 && 'text-right')}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sorted.map((p) => {
                    const r = results.get(p.id)!;
                    return (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-slate-900">{p.name}</p>
                          <p className="text-[12px] text-slate-500">{p.employeeCode ?? '—'}</p>
                        </td>
                        <td className="px-4 py-2.5">{p.type}</td>
                        <td className="whitespace-nowrap px-4 py-2.5">{shortDate(p.date)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.gross)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {p.paid || !isTaxed(p.type) ? (
                            formatINR(r.tds ?? 0)
                          ) : (
                            <TdsCell
                              key={`${p.id}:${p.tdsTyped ?? 'auto'}`}
                              typed={p.tdsTyped}
                              auto={r.tds}
                              disabled={busy}
                              onSave={(v) =>
                                void change('edit', (list) => ({
                                  payments: list.map((x) => (x.id === p.id && !x.paid ? { ...x, tdsTyped: v } : x)),
                                  count: 1,
                                }))
                              }
                            />
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">{r.tds === null ? '—' : formatINR(r.net)}</td>
                        <td className="max-w-[220px] truncate px-4 py-2.5 text-slate-600" title={p.note}>
                          {p.note}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-medium', p.paid ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800')}>
                            {p.paid ? 'Paid' : 'To pay'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          {p.paid ? (
                            <Tooltip content="Marked by mistake? Move it back to “To pay”.">
                              <button aria-label={`Move ${p.name}'s ${p.type} back to To pay`} disabled={busy} onClick={() => void unpay(p)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100">
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            </Tooltip>
                          ) : (
                            <>
                              <button
                                disabled={busy || r.tds === null || r.net <= 0}
                                onClick={() => void pay([p])}
                                className="rounded px-2 py-1 text-[12.5px] font-medium text-[#0C447C] hover:bg-[#EBF3FE] disabled:opacity-40"
                              >
                                Mark paid
                              </button>
                              <button aria-label={`Delete ${p.name}'s ${p.type}`} disabled={busy} onClick={() => void remove(p)} className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!sorted.length && (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-slate-500">
                        No payments in {monthLabel(month)} yet. Add one above, or drop a sheet here.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {loading && <p className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center text-[14px] text-slate-500">Opening {monthLabel(month)}…</p>}
    </div>
  );
}

/** TDS worked out here, or typed by HR. Saved when they leave the box; empty goes back to automatic. */
function TdsCell({ typed, auto, disabled, onSave }: { typed?: number; auto: number | null; disabled: boolean; onSave: (v: number | undefined) => void }) {
  const [text, setText] = useState(typed === undefined ? '' : String(typed));
  const commit = () => {
    const n = Number(text);
    const v = text.trim() === '' || !Number.isFinite(n) || n < 0 ? undefined : Math.round(n);
    if (v !== typed) onSave(v);
    else setText(typed === undefined ? '' : String(typed));
  };
  return (
    <input
      type="number"
      min={0}
      aria-label="TDS"
      value={text}
      disabled={disabled}
      placeholder={auto === null ? 'Type TDS' : String(auto)}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onWheel={(e) => e.currentTarget.blur()}
      className={cn(
        'h-8 w-[92px] rounded-md border border-slate-200 bg-white px-2 text-right tabular-nums text-slate-900 placeholder:text-slate-700 focus:border-[#0C447C] focus:outline-none',
        auto === null && 'border-amber-400 bg-amber-50 placeholder:text-amber-800',
      )}
    />
  );
}
