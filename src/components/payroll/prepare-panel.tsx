'use client';

import { reloadIfStale } from '@/lib/payroll/stale-page';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  BookOpenCheck,
  Briefcase,
  Calculator,
  CalendarX2,
  Gift,
  GraduationCap,
  Landmark,
  Laptop,
  Repeat2,
  Download,
  FileCheck2,
  Info,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint, Tooltip } from '@/components/ui/tooltip';
import { Combobox, type ComboOption } from '@/components/ui/combobox';
import { useDialog } from '@/components/ui/modal';
import { cn } from '@/lib/utils';
import type { PayrollEmployeeRef, PayrollRunMeta } from '@/lib/payroll/types';
import { defaultPayMonth, detectColumns, formatINR, monthLabel, parseCsv, toCsv, toTable, type PayrollPayload } from '@/lib/payroll/csv';
import { decryptDraft, decryptMaster, decryptPayments, decryptRun, encryptDraft, encryptMaster, sha256Hex } from '@/lib/payroll/vault-crypto';
import {
  carryFromRegister,
  computeRow,
  daysInMonth,
  draftTemplate,
  draftToSheet,
  employedIn,
  importSheet,
  masterFor,
  mergeMaster,
  recordOpening,
  recordPaid,
  tdsIsCalculated,
  newRow,
  normaliseRow,
  standingOf,
  type CarryForward,
  type DraftRow,
  type PayKind,
  type PayrollDraft,
  type SalaryMaster,
  type RowResult,
} from '@/lib/payroll/prepare';
import { taxMonthsUpTo, ytdWithPayments, type Payment, type PaymentsMonth } from '@/lib/payroll/payments';
import { saveMonth, type SaveStage } from '@/lib/payroll/save-month';
import { STANDARD_DEDUCTION, TAX_YEAR_LABEL } from '@/lib/payroll/tax';
import {
  getPaymentsAction,
  getPayrollDraftAction,
  getPayrollMasterAction,
  getPayrollRunAction,
  getUnpaidLeaveAction,
  savePayrollDraftAction,
  savePayrollMasterAction,
} from '@/app/(app)/payroll/actions';
import { SealingOverlay } from './upload-panel';

const EMPTY_CARRY: CarryForward = { fixedPay: 0, pfMonthly: 0, tds: 0 };

/** Saves the draft this long after the last edit. */
const AUTOSAVE_MS = 8_000;

type Section = 'full-time' | 'intern';

/** Kinds of additional amount — pick one, or type your own. */
const ADDITIONAL_TYPE_OPTIONS: ComboOption[] = [
  { value: 'Bonus', hint: 'One-off reward — Diwali, performance, joining' },
  { value: 'Reimbursement', hint: 'Paying back expenses the person covered' },
  { value: 'Phone reimbursement', hint: 'Monthly phone bill (e.g. DST interns)' },
  { value: 'Allowance', hint: 'Travel, internet, food or similar' },
  { value: 'Arrears', hint: 'Pay owed from earlier months' },
  { value: 'Other', hint: 'Anything else — add a note on the Review step' },
];
const inSection = (kind: PayKind, s: Section) => (s === 'intern' ? kind === 'intern' : kind !== 'intern');
const byKindThenName = (a: DraftRow, b: DraftRow) =>
  Number(a.kind === 'intern') - Number(b.kind === 'intern') || a.name.localeCompare(b.name);

export function PreparePanel({
  vaultKey,
  vaultId,
  runs,
  directory,
  initialMonth,
  onFinalised,
  onView,
}: {
  vaultKey: CryptoKey;
  vaultId: string;
  runs: PayrollRunMeta[];
  directory: PayrollEmployeeRef[];
  initialMonth?: string | null;
  onFinalised: (month: string) => void;
  onView: (month: string) => void;
}) {
  const { confirm, dialog } = useDialog();
  const rules = useRulesAck();
  const [month, setMonth] = useState(initialMonth ?? defaultPayMonth());
  const [draft, setDraft] = useState<PayrollDraft | null>(null);
  const [version, setVersion] = useState(0);
  const [savedInfo, setSavedInfo] = useState<{ at: number | null; by: string } | null>(null);
  const [carriedFrom, setCarriedFrom] = useState<{ month: string; from: 'draft' | 'register' | 'master' } | null>(null);
  const [dirty, setDirty] = useState(false);
  /** This month's one-off payments (Make payment) — shown so HR doesn't enter them again here. */
  const [offCycle, setOffCycle] = useState<Payment[]>([]);
  const [leave, setLeave] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  /** Set when a save was refused because the month was saved elsewhere (another tab, window or person). */
  const [conflict, setConflict] = useState<{ by: string; at: number | null; version: number } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // The version this tab last loaded or saved. A ref, so a save always sends the latest one.
  const versionRef = useRef(0);
  const savesDone = useRef(0);
  const setVer = (v: number) => {
    versionRef.current = v;
    setVersion(v);
  };
  const [section, setSection] = useState<Section>('full-time');
  const [step, setStep] = useState<Step>('attendance');
  const [query, setQuery] = useState('');
  const [stage, setStage] = useState<'idle' | SaveStage>('idle');
  const [sealed, setSealed] = useState({ done: 0, total: 0 });
  const [finalised, setFinalised] = useState<{ month: string; version: number; people: number; shared: number } | null>(null);


  // The directory can refresh (router.refresh) mid-edit; read it through a ref so that doesn't reload the draft.
  const dirRef = useRef(directory);
  dirRef.current = directory;
  const runsRef = useRef(runs);
  runsRef.current = runs;
  const edits = useRef(0);
  const sheetInput = useRef<HTMLInputElement>(null);
  // Drag-and-drop of HR's sheet anywhere on this screen (counted, because dragenter/leave fire per child).
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  // ── Load a month: its saved draft, or a new one carried forward from the last draft ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setConflict(null);
      setFinalised(null);
      const savesAtStart = savesDone.current;
      try {
        const [d, l, mb, pay] = await Promise.all([
          getPayrollDraftAction({ month }),
          getUnpaidLeaveAction({ month }),
          getPayrollMasterAction(),
          getPaymentsAction({ months: taxMonthsUpTo(month) }),
        ]);
        if (!d.ok) throw new Error(d.error);
        if (!l.ok) throw new Error(l.error);
        if (!mb.ok) throw new Error(mb.error);
        if (!pay.ok) throw new Error(pay.error);
        const payments = new Map<string, Payment[]>();
        for (const b of pay.data) {
          payments.set(b.month, (await decryptPayments<PaymentsMonth>(vaultKey, vaultId, b.month, b.box)).payments);
        }
        const master = mb.data ? await decryptMaster<SalaryMaster>(vaultKey, vaultId, mb.data.box) : null;
        const decryptRegister = async (m: string) => {
          const res = await getPayrollRunAction({ month: m });
          if (!res.ok) throw new Error(res.error);
          return res.data ? decryptRun<PayrollPayload>(vaultKey, vaultId, m, res.data.box) : null;
        };

        // Fixed salary, PF and TDS carry forward from what was last paid. A finalised or uploaded payroll
        // file wins over a draft of the same or an earlier month (a draft can be stale or never filled in);
        // the draft still fills in anyone that file doesn't cover.
        let previous = new Map<string, CarryForward>();
        let from: { month: string; from: 'draft' | 'register' | 'master' } | null = null;
        if (d.data.previous) {
          const prev = await decryptDraft<PayrollDraft>(vaultKey, vaultId, d.data.previous.month, d.data.previous.box);
          previous = new Map(prev.rows.map((r) => [r.employeeId, normaliseRow(r)]));
          from = { month: d.data.previous.month, from: 'draft' };
        }
        if (!d.data.current) {
          const prevDraftMonth = d.data.previous?.month ?? '';
          const latest = runsRef.current
            .filter((r) => r.month <= month && r.month >= prevDraftMonth)
            .sort((a, b) => b.month.localeCompare(a.month))[0];
          const file = latest ? await decryptRegister(latest.month) : null;
          if (latest && file) {
            const fromFile = carryFromRegister(file.headers, file.rows, dirRef.current);
            if (fromFile.size) {
              previous = new Map([...previous, ...fromFile]);
              from = { month: latest.month, from: 'register' };
            }
          }
        }
        // The salary master (HR's master sheet, or the last finalised month) wins for anyone in it.
        const fromMaster = masterFor(master, month);
        if (fromMaster.size) {
          for (const [id, p] of fromMaster) previous.set(id, { ...(previous.get(id) ?? EMPTY_CARRY), ...p });
          from = { month, from: 'master' };
        }
        const fresh = (ref: PayrollEmployeeRef): DraftRow => ({
          ...newRow(month, ref, previous.get(ref.employeeId)),
          lopDays: l.data[ref.employeeId] ?? 0,
        });
        const eligible = dirRef.current.filter((r) => employedIn(month, r));

        let rows: DraftRow[];
        let added = 0;
        if (d.data.current) {
          const saved = await decryptDraft<PayrollDraft>(vaultKey, vaultId, month, d.data.current.box);
          saved.rows = saved.rows.map(normaliseRow);
          const have = new Set(saved.rows.map((r) => r.employeeId));
          const extra = eligible.filter((r) => !have.has(r.employeeId)).map(fresh);
          rows = [...saved.rows, ...extra];
          added = extra.length;
          // A save finished while this was loading: what's on screen is newer than what we read.
          if (cancelled || savesDone.current !== savesAtStart) return;
          setVer(d.data.current.version);
          setSavedInfo({ at: d.data.current.updatedAt, by: d.data.current.updatedByEmail });
          setCarriedFrom(null);
        } else {
          rows = eligible.map(fresh);
          if (cancelled || savesDone.current !== savesAtStart) return;
          setVer(0);
          setSavedInfo(null);
          setCarriedFrom(from);
        }
        // Salary and TDS paid earlier this tax year, one-off payments included — for working out this month's TDS.
        rows = rows.map((r) => (r.kind === 'full-time' ? { ...r, ...ytdWithPayments(master, payments, r.employeeId, month) } : r));
        setDraft({ v: 1, month, rows: rows.sort(byKindThenName) });
        setLeave(l.data);
        setOffCycle(payments.get(month) ?? []);
        setDirty(!d.data.current || added > 0);
        if (added) toast.message(`${added} new ${added === 1 ? 'person' : 'people'} added to ${monthLabel(month)}`);
      } catch (e) {
        if (!cancelled) {
          setDraft(null);
          if (!reloadIfStale(e)) toast.error(e instanceof Error ? e.message : "Couldn't open this month.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [month, vaultKey, vaultId, reloadKey]);

  // ── Editing ──
  const update = useCallback((employeeId: string, patch: Partial<DraftRow>) => {
    edits.current++;
    setDraft((d) => d && { ...d, rows: d.rows.map((r) => (r.employeeId === employeeId ? { ...r, ...patch } : r)) });
    setDirty(true);
  }, []);

  // One save at a time: an autosave and a click on "Save draft" must not both send the same version.
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const save = useCallback(
    (quiet = false): Promise<boolean> => {
      const next = saveQueue.current.then(() => saveNow(quiet));
      saveQueue.current = next.catch(() => undefined);
      return next;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, conflict, vaultKey, vaultId],
  );
  const saveNow = useCallback(
    async (quiet = false): Promise<boolean> => {
      if (!draft || conflict) return false;
      const startedAt = edits.current;
      setSaving(true);
      try {
        const { box, sizeBytes } = await encryptDraft(vaultKey, vaultId, draft.month, draft);
        const res = await savePayrollDraftAction({ month: draft.month, box, sizeBytes, expectedVersion: versionRef.current });
        if (!res.ok) {
          if (/someone else saved/i.test(res.error)) {
            // Find out who saved it and when, then let HR choose.
            const latest = await getPayrollDraftAction({ month: draft.month });
            const cur = latest.ok ? latest.data.current : null;
            setConflict({ by: cur?.updatedByEmail ?? 'someone', at: cur?.updatedAt ?? null, version: cur?.version ?? versionRef.current });
            return false;
          }
          throw new Error(res.error);
        }
        savesDone.current++;
        setVer(res.data.version);
        setSavedInfo({ at: Date.now(), by: 'you' });
        setCarriedFrom(null);
        setDirty(edits.current !== startedAt);
        if (!quiet) toast.success('Draft saved (encrypted)');
        return true;
      } catch (e) {
        if (!reloadIfStale(e)) toast.error(e instanceof Error ? e.message : 'Saving failed.');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [draft, conflict, vaultKey, vaultId],
  );

  /** Overwrite the version saved elsewhere with what's on this screen. */
  const keepMine = async () => {
    if (!conflict) return;
    versionRef.current = conflict.version;
    setConflict(null);
    setDirty(true); // autosave picks it up and overwrites with this screen's version
  };

  /** Throw away this screen's unsaved changes and load the saved version. */
  const loadTheirs = () => {
    setConflict(null);
    setDirty(false);
    setReloadKey((k) => k + 1);
  };

  // Autosave a little after the last edit, so an auto-lock doesn't lose work.
  useEffect(() => {
    if (!dirty || saving || conflict || loading || stage !== 'idle') return;
    const t = setTimeout(() => void save(true), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [dirty, saving, conflict, loading, stage, save, draft]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const changeMonth = async (m: string) => {
    if (!m || m === month) return;
    if (dirty && !(await save(true))) {
      const ok = await confirm({
        title: 'Leave without saving?',
        body: `Your changes to ${monthLabel(month)} couldn't be saved.`,
        confirmLabel: 'Discard changes',
        intent: 'danger',
      });
      if (!ok) return;
    }
    setMonth(m);
  };

  // ── Derived ──
  const results = useMemo(() => {
    const out = new Map<string, RowResult>();
    if (draft) for (const r of draft.rows) out.set(r.employeeId, computeRow(r, draft.month));
    return out;
  }, [draft]);

  const rows = draft?.rows ?? [];
  const active = rows.filter((r) => !r.skip);
  const counts = { 'full-time': rows.filter((r) => r.kind !== 'intern').length, intern: rows.filter((r) => r.kind === 'intern').length };
  const leaveDiffs = active.filter((r) => (leave[r.employeeId] ?? 0) !== r.lopDays);
  const missingPay = active.filter((r) => r.fixedPay <= 0);
  const totalNet = active.reduce((s, r) => s + results.get(r.employeeId)!.net, 0);
  const totalLop = active.reduce((s, r) => s + r.lopDays, 0);
  const total = (f: (r: DraftRow, x: RowResult) => number) => active.reduce((s, r) => s + f(r, results.get(r.employeeId)!), 0);
  const totalGross = total((_, x) => x.gross);
  const totalDeductions = total((_, x) => x.totalDeductions);
  const totalAdditions = total((r) => r.incentive + r.additional + r.referral);
  const missingType = active.filter((r) => r.additional > 0 && !r.additionalType.trim());
  const negative = active.filter((r) => results.get(r.employeeId)!.net < 0);
  const stepIndex = STEPS.findIndex((x) => x.id === step);
  const goStep = (to: Step) => {
    setStep(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const q = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      inSection(r.kind, section) &&
      (!q || r.name.toLowerCase().includes(q) || r.department.toLowerCase().includes(q) || (r.employeeCode ?? '').toLowerCase().includes(q)),
  );

  const applyLeave = () => {
    edits.current++;
    setDraft((d) => d && { ...d, rows: d.rows.map((r) => ({ ...r, lopDays: leave[r.employeeId] ?? 0 })) });
    setDirty(true);
    toast.success(`Unpaid days updated from Leave for ${leaveDiffs.length} ${leaveDiffs.length === 1 ? 'person' : 'people'}`);
  };

  // ── HR's own sheet ──
  const downloadTemplate = () => {
    if (!draft) return;
    const { headers, rows: out } = draftTemplate(draft);
    const url = URL.createObjectURL(new Blob([toCsv(headers, out)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `payroll-${draft.month}-sheet.csv` });
    a.click();
    URL.revokeObjectURL(url);
    toast.message('Downloaded this month’s sheet', {
      description: 'Fill it in Excel or Google Sheets, save as CSV and import it back. Delete the file afterwards.',
    });
  };

  const importFile = async (file: File) => {
    if (!draft) return;
    if (!/\.csv$/i.test(file.name)) {
      toast.error('Please save the sheet as CSV first', { description: 'In Excel or Google Sheets: File → Download → CSV.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('That file is larger than 5 MB — is it the right sheet?');
      return;
    }
    const { headers, rows: csvRows } = toTable(parseCsv(await file.text()));
    const res = importSheet(draft, headers, csvRows, directory);
    if (!res.columns.length) {
      toast.error('No payroll columns found in that sheet', {
        description: 'Expected columns like Fixed Salary, LOP Days, Incentive, PF Employee, TDS — download the template to see them.',
      });
      return;
    }
    const ok = await confirm({
      title: `Update ${res.updated} ${res.updated === 1 ? 'person' : 'people'} from ${file.name}?`,
      body: (
        <div className="space-y-2 text-[14px]">
          <p>
            Columns found: <b>{res.columns.join(', ')}</b>. Only cells with a value are used; everything else in the table stays
            as it is.
          </p>
          {res.unmatched.length > 0 && (
            <p className="text-amber-700">
              Not matched to anyone ({res.unmatched.length}): {res.unmatched.slice(0, 6).join(', ')}
              {res.unmatched.length > 6 ? '…' : ''}
            </p>
          )}
          {res.notOnPayroll.length > 0 && (
            <p className="text-slate-500">Not on this month&apos;s payroll: {res.notOnPayroll.slice(0, 6).join(', ')}</p>
          )}
          {res.tdsTyped > 0 && (
            <p className="text-slate-600">
              TDS from the sheet replaces the calculated TDS for {res.tdsTyped} {res.tdsTyped === 1 ? 'person' : 'people'} this
              month. Leave the TDS cell blank to let the dashboard work it out.
            </p>
          )}
          {res.openings.size > 0 && (
            <p className="text-slate-600">
              Salary and TDS paid earlier this tax year saved for {res.openings.size}{' '}
              {res.openings.size === 1 ? 'person' : 'people'} — used to spread TDS over the months left.
            </p>
          )}
          {res.standing.size > 0 && (
            <p className="rounded-lg bg-[#EBF3FE] px-3 py-2 text-[#0C447C]">
              Fixed salary, PF and TDS for {res.standing.size} {res.standing.size === 1 ? 'person' : 'people'} will also be
              saved to the <b>salary master</b>, so the next months start from them. Incentives, bonuses, LOP and advances
              stay with {monthLabel(draft.month)} only.
            </p>
          )}
        </div>
      ),
      confirmLabel: 'Update the table',
    });
    if (!ok) return;
    edits.current++;
    setDraft((d) => d && { ...d, rows: res.rows });
    setDirty(true);
    toast.success(`Updated ${res.updated} ${res.updated === 1 ? 'person' : 'people'} from the sheet`);
    try {
      const changed = await saveToMaster((m) => {
        const a = mergeMaster(m, res.standing, draft.month);
        const b = recordOpening(a.master, res.openings, draft.month);
        return { master: b.master, changed: Math.max(a.changed, b.changed) };
      }, 'sheet');
      if (changed) toast.success(`Salary master updated for ${changed} ${changed === 1 ? 'person' : 'people'}`);
    } catch (e) {
      if (!reloadIfStale(e)) toast.error('The table was updated, but the salary master wasn’t saved', { description: e instanceof Error ? e.message : undefined });
    }
  };

  // ── Salary master: fixed salary, PF and TDS that every new month starts from ──
  const saveToMaster = async (
    update: (m: SalaryMaster | null) => { master: SalaryMaster; changed: number },
    reason: 'sheet' | 'finalise',
  ) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const cur = await getPayrollMasterAction();
      if (!cur.ok) throw new Error(cur.error);
      const existing = cur.data ? await decryptMaster<SalaryMaster>(vaultKey, vaultId, cur.data.box) : null;
      const { master, changed } = update(existing);
      if (!changed) return 0;
      const { box, sizeBytes } = await encryptMaster(vaultKey, vaultId, master);
      const res = await savePayrollMasterAction({
        box,
        sizeBytes,
        expectedVersion: cur.data?.version ?? 0,
        people: Object.keys(master.people).length,
        reason,
      });
      if (res.ok) return changed;
      if (!/salary master/i.test(res.error)) throw new Error(res.error);
    }
    throw new Error('Someone else updated the salary master just now. Try again.');
  };

  // ── Export / finalise ──
  const exportCsv = (kinds: PayKind[], label: string) => {
    if (!draft) return;
    const { headers, rows: out } = draftToSheet(draft, kinds);
    if (!out.length) {
      toast.message(`No ${label.toLowerCase()} rows to export`);
      return;
    }
    const url = URL.createObjectURL(new Blob([toCsv(headers, out)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `payroll-${draft.month}-${label.toLowerCase()}.csv` });
    a.click();
    URL.revokeObjectURL(url);
    toast.message(`Downloaded ${label} payroll as a plain CSV`, { description: 'Delete it once it’s been sent on.' });
  };

  /** The whole month — full-time and interns — exactly as finalised. */
  const downloadFinal = () => {
    if (!draft) return;
    const { headers, rows: out } = draftToSheet(draft);
    const url = URL.createObjectURL(new Blob([toCsv(headers, out)], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `payroll-${draft.month}-final.csv` });
    a.click();
    URL.revokeObjectURL(url);
    toast.message('Downloaded the final payroll sheet', { description: 'Delete it once it’s been sent on.' });
  };

  const finalise = async () => {
    if (!draft) return;
    if (negative.length) {
      toast.error('Net pay is below zero', { description: negative.map((r) => r.name).join(', ') });
      return;
    }
    const existing = runs.find((r) => r.month === draft.month);
    const ok = await confirm({
      title: `Finalise ${monthLabel(draft.month)}?`,
      body: (
        <div className="space-y-2 text-[14px]">
          <p>
            {active.length} people · net payout <b>{formatINR(totalNet)}</b>. This saves the month in the vault and creates
            each person&apos;s payslip; people who set up My Pay see theirs straight away.
          </p>
          {missingPay.length > 0 && (
            <p className="text-amber-700">
              {missingPay.length} {missingPay.length === 1 ? 'person has' : 'people have'} no fixed salary and will get ₹0.
            </p>
          )}
          {existing && (
            <p className="text-red-700">
              {monthLabel(draft.month)} already has payroll (version {existing.version}, by {existing.uploadedByEmail}). This
              replaces it and its payslips.
            </p>
          )}
        </div>
      ),
      confirmLabel: 'Finalise & create payslips',
      intent: existing ? 'danger' : undefined,
    });
    if (!ok) return;
    if (dirty && !(await save(true))) return;
    try {
      const { headers, rows: sheet } = draftToSheet(draft);
      const csv = toCsv(headers, sheet);
      const payload: PayrollPayload = {
        v: 1,
        fileName: `Prepared in dashboard · ${monthLabel(draft.month)}`,
        fileSha256: await sha256Hex(new TextEncoder().encode(csv)),
        importedAt: new Date().toISOString(),
        headers,
        rows: sheet,
      };
      const refOf = new Map(directory.map((r) => [r.employeeId, r]));
      const people = active.map((r, i) => ({
        ref: refOf.get(r.employeeId) ?? {
          employeeId: r.employeeId,
          employeeCode: r.employeeCode,
          displayName: r.name,
          email: r.email,
          department: r.department,
        },
        row: sheet[i],
      }));
      const res = await saveMonth({
        vaultKey,
        vaultId,
        month: draft.month,
        payload,
        cols: detectColumns(headers, sheet),
        people,
        onStage: setStage,
        onSealed: (done, total) => setSealed({ done, total }),
      });
      setFinalised({ month: draft.month, version: res.version, people: res.people, shared: res.shared });
      onFinalised(draft.month);
      toast.success(`${monthLabel(draft.month)} finalised`);
      // What was paid becomes the starting point for the next months.
      await saveToMaster((m) => {
        const a = mergeMaster(m, standingOf(draft.rows), draft.month);
        const b = recordPaid(a.master, draft.rows, draft.month);
        return { master: b.master, changed: a.changed + b.changed };
      }, 'finalise').catch((e) => {
        if (!reloadIfStale(e)) toast.error('Finalised, but the salary master wasn’t updated', { description: e instanceof Error ? e.message : undefined });
      });
    } catch (e) {
      if (!reloadIfStale(e)) toast.error(e instanceof Error ? e.message : 'Finalising failed.');
    } finally {
      setStage('idle');
    }
  };

  // ── Render ──
  const status = conflict
    ? { tone: 'text-red-700', text: 'Not saved — this month was saved somewhere else' }
    : saving
      ? { tone: 'text-slate-500', text: 'Saving…' }
      : dirty
        ? { tone: 'text-amber-700', text: version === 0 ? 'New draft — not saved yet' : 'Unsaved changes' }
        : savedInfo
          ? { tone: 'text-emerald-700', text: `Saved · v${version} · ${savedInfo.by}${savedInfo.at ? ` · ${timeAgo(savedInfo.at)}` : ''}` }
          : { tone: 'text-slate-500', text: '' };

  const canDrop = !loading && !!draft && stage === 'idle' && !conflict;
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const dropHandlers = {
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
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (!canDrop) return;
      const files = Array.from(e.dataTransfer.files);
      if (files.length > 1) toast.message('Using the first file only', { description: files[0].name });
      if (files[0]) void importFile(files[0]);
    },
  };

  return (
    <div className="relative space-y-4" {...dropHandlers}>
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-start justify-center rounded-2xl border-2 border-dashed border-[#0C447C] bg-[#EBF3FE]/85 pt-40 backdrop-blur-[1px]">
          <div className="flex flex-col items-center gap-2 rounded-2xl bg-white px-8 py-6 text-center shadow-lg ring-1 ring-slate-200">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0C447C] text-white">
              <Upload className="h-6 w-6" />
            </span>
            {canDrop ? (
              <>
                <p className="text-[16px] font-semibold text-slate-900">Drop HR&apos;s sheet to update {monthLabel(month)}</p>
                <p className="max-w-[360px] text-[13px] text-slate-600">
                  CSV · people are matched by Employee ID, email or name. You&apos;ll see what changes before anything is updated.
                </p>
              </>
            ) : (
              <p className="text-[15px] font-semibold text-slate-900">Wait for this month to finish loading, then drop the sheet</p>
            )}
          </div>
        </div>
      )}
      {dialog}
      {rules.open && <PayrollRulesDialog firstTime={!rules.acknowledged} onAccept={rules.accept} onClose={rules.close} />}
      {stage !== 'idle' && <SealingOverlay stage={stage} sealed={sealed} month={month} />}

      {/* Header: month, status, actions */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="text-[12.5px] font-medium text-slate-500">Pay month</span>
            <span className="relative mt-1 flex items-center">
              <CalendarDays className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
              <input
                type="month"
                value={month}
                onChange={(e) => void changeMonth(e.target.value)}
                className="h-10 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[14px] text-slate-900 focus:border-[#0C447C] focus:outline-none"
              />
            </span>
          </label>
          <div className="min-w-0 flex-1 pb-1">
            <p className="text-[18px] font-semibold text-slate-900">Run payroll · {monthLabel(month)}</p>
            <p className={cn('text-[12.5px]', status.tone)}>
              {status.text}
              {carriedFrom && !savedInfo && (
                <span className="text-slate-500">
                  {' '}
                  · fixed salary, PF and TDS taken from{' '}
                  {carriedFrom.from === 'master'
                    ? 'the salary master'
                    : carriedFrom.from === 'draft'
                      ? `${monthLabel(carriedFrom.month)}'s sheet`
                      : `the ${monthLabel(carriedFrom.month)} payroll file — please check them`}
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={sheetInput}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importFile(f);
              }}
            />
            <Tooltip content="How net pay, LOP, intern invoices and carry-forward are worked out.">
              <Button variant="secondary" onClick={rules.show}>
                <BookOpenCheck className="h-4 w-4" /> How it&apos;s calculated
              </Button>
            </Tooltip>
            <Tooltip content="Downloads this month’s table as a CSV — everyone’s ID and name with the values so far. Fill it in Excel or Google Sheets and import it back.">
              <Button variant="secondary" onClick={downloadTemplate} disabled={loading || !draft}>
                <Download className="h-4 w-4" /> Sheet template
              </Button>
            </Tooltip>
            <Tooltip content="Fills the table from HR’s sheet (CSV) — click to pick it, or drag the file anywhere onto this page. Matches people by Employee ID, email or name, and only uses cells that have a value. You see what will change before anything is updated.">
              <Button variant="secondary" onClick={() => sheetInput.current?.click()} disabled={loading || !draft}>
                <Upload className="h-4 w-4" /> Import HR sheet
              </Button>
            </Tooltip>
            <Tooltip content="Saves this month encrypted in the vault. It also saves on its own a few seconds after each change.">
              <Button variant="secondary" onClick={() => void save()} disabled={!dirty || saving || !!conflict || loading} isLoading={saving}>
                <Save className="h-4 w-4" /> Save draft
              </Button>
            </Tooltip>
          </div>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-slate-500">
          <Upload className="h-3.5 w-3.5" /> Tip: drag HR&apos;s CSV anywhere onto this page to fill in the table — you&apos;ll see what
          changes before anything is updated.
        </p>
      </section>

      {!loading && offCycle.length > 0 && (
        <p className="flex items-start gap-2 rounded-2xl border border-[#0C447C]/15 bg-[#EBF3FE]/60 px-5 py-3 text-[13.5px] text-[#0C447C]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {offCycle.length} {offCycle.length === 1 ? 'payment is' : 'payments are'} in Make payment for {monthLabel(month)}:{' '}
            {[...new Set(offCycle.map((p) => p.name))].slice(0, 6).join(', ')}
            {new Set(offCycle.map((p) => p.name)).size > 6 ? '…' : ''}. Don&apos;t enter them here again. TDS below already
            counts the ones marked as paid.
          </span>
        </p>
      )}

      {conflict && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-red-700" />
          <div className="min-w-0 flex-1 text-[13.5px] text-red-900">
            <p className="font-semibold">{monthLabel(month)} was saved somewhere else, so your latest changes weren&apos;t saved.</p>
            <p className="mt-0.5">
              Saved by <b>{conflict.by}</b>
              {conflict.at ? ` at ${new Date(conflict.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ''}
              {' '}— usually this month open in another tab or window. Choose which version to keep.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={loadTheirs}>
            <RefreshCw className="h-3.5 w-3.5" /> Load the saved version
          </Button>
          <Button size="sm" onClick={() => void keepMine()}>
            <Save className="h-3.5 w-3.5" /> Keep my changes
          </Button>
        </div>
      )}

      {finalised && (
        <div className="vault-rise flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4">
          <ShieldCheck className="h-5 w-5 text-emerald-700" />
          <p className="flex-1 text-[14px] text-emerald-900">
            <b>{monthLabel(finalised.month)}</b> is in the vault (version {finalised.version}) · {finalised.people} payslips
            created{finalised.shared ? ` · ${finalised.shared} shared with employees` : ''}.
          </p>
          <Button size="sm" variant="secondary" onClick={downloadFinal}>
            <Download className="h-3.5 w-3.5" /> Download final sheet
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onView(finalised.month)}>
            View {monthLabel(finalised.month)}
          </Button>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center text-[14px] text-slate-500">
          <RefreshCw className="mx-auto mb-3 h-5 w-5 animate-spin text-slate-400" />
          Opening {monthLabel(month)} — decrypting on this computer…
        </div>
      ) : !draft ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center text-[14px] text-slate-500">
          This month couldn&apos;t be opened.
        </div>
      ) : (
        <>
          <Stepper
            step={step}
            onStep={goStep}
            badges={{
              attendance: missingPay.length
                ? { text: `${missingPay.length} without fixed salary`, warn: true }
                : leaveDiffs.length
                  ? { text: `${leaveDiffs.length} differ from Leave`, warn: true }
                  : { text: `${totalLop} LOP day${totalLop === 1 ? '' : 's'}` },
              additions: missingType.length
                ? { text: `${missingType.length} missing a type`, warn: true }
                : { text: `${formatINR(totalAdditions)} added` },
              deductions: negative.length
                ? { text: `${negative.length} below zero`, warn: true }
                : { text: `${formatINR(totalDeductions)} deducted` },
              review: { text: `Net ${formatINR(totalNet)}` },
            }}
          />
          <StepHeader step={step} onStep={goStep} />

          {/* Leave sync */}
          {step === 'attendance' && leaveDiffs.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3.5">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
              <p className="flex-1 text-[13.5px] text-amber-900">
                Unpaid days differ from approved leave for <b>{leaveDiffs.length}</b>{' '}
                {leaveDiffs.length === 1 ? 'person' : 'people'}: {leaveDiffs.slice(0, 4).map((r) => r.name).join(', ')}
                {leaveDiffs.length > 4 ? ` and ${leaveDiffs.length - 4} more` : ''}.
              </p>
              <Button size="sm" variant="secondary" onClick={applyLeave}>
                <RefreshCw className="h-3.5 w-3.5" /> Use days from Leave
              </Button>
            </div>
          )}

          {/* Totals */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile hint="Everyone employed in this month who is ticked to be paid. New joiners are added automatically; people who left drop off." label="People on payroll" value={String(active.length)} sub={`${counts['full-time']} full-time · ${counts.intern} intern${rows.length - active.length ? ` · ${rows.length - active.length} skipped` : ''}`} />
            <Tile hint="All earnings before deductions: prorated salary (after unpaid days) + incentive + additional amounts + referral bonus. For interns, the invoice amount." label="Gross pay" value={formatINR(totalGross)} sub={`${totalLop} LOP day${totalLop === 1 ? '' : 's'} · ${formatINR(totalAdditions)} additions`} />
            <Tile hint="Everything taken off pay: PF (employee), TDS, asset deductions and advance salary being recovered. PF (employer) isn’t included — the company pays it." label="Deductions" value={formatINR(totalDeductions)} sub="PF, TDS, asset, advance" />
            <Tile hint="The total that will actually be paid to everyone this month: gross pay − deductions." label="Net payout" value={formatINR(totalNet)} accent />
          </div>

          {/* Section + search */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
              {(['full-time', 'intern'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSection(s)}
                  className={cn(
                    'rounded-lg px-4 py-1.5 text-[13px] font-medium transition',
                    section === s ? 'bg-[#0C447C] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100',
                  )}
                >
                  {s === 'full-time' ? 'Full-time' : 'Interns'} <span className="opacity-70">({counts[s]})</span>
                </button>
              ))}
            </div>
            <label className="relative flex-1 sm:max-w-[320px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, department or ID"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:border-[#0C447C] focus:outline-none"
              />
            </label>
            <p className="text-[12.5px] text-slate-500">
              <Users className="mr-1 inline h-3.5 w-3.5" />
              {visible.length} shown · {daysInMonth(month)} days in {monthLabel(month).split(' ')[0]}
            </p>
          </div>

          <PayrollTable
            step={step}
            section={section}
            rows={visible}
            results={results}
            leave={leave}
            month={month}
            onChange={update}
          />

          {step === 'review' && (
            <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 lg:grid-cols-[1fr_auto]">
              <div>
                <p className="text-[15px] font-semibold text-slate-900">Before you finalise</p>
                <ul className="mt-2 space-y-1.5 text-[13.5px]">
                  <Check1 ok={!missingPay.length} text={missingPay.length ? `${missingPay.length} ${missingPay.length === 1 ? 'person has' : 'people have'} no fixed salary (they'd get ₹0)` : 'Everyone has a fixed salary'} />
                  <Check1 ok={!leaveDiffs.length} text={leaveDiffs.length ? `${leaveDiffs.length} ${leaveDiffs.length === 1 ? 'person’s' : 'people’s'} LOP days differ from approved leave` : 'LOP days match approved leave'} />
                  <Check1 ok={!missingType.length} text={missingType.length ? `${missingType.length} additional ${missingType.length === 1 ? 'amount has' : 'amounts have'} no type (bonus / reimbursement / allowance)` : 'Every additional amount has a type'} />
                  <Check1 ok={!negative.length} blocking text={negative.length ? `Net pay is below zero for ${negative.map((r) => r.name).join(', ')}` : 'No one has negative net pay'} />
                </ul>
              </div>
              <div className="flex flex-col gap-2 lg:w-[280px]">
                <Button onClick={() => void finalise()} disabled={!!conflict || !active.length || negative.length > 0}>
                  <FileCheck2 className="h-4 w-4" /> Finalise &amp; create payslips
                </Button>
                <Button variant="secondary" onClick={downloadFinal} disabled={!active.length}>
                  <Download className="h-4 w-4" /> Download payroll sheet
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" size="sm" onClick={() => exportCsv(['full-time', 'contractor'], 'Full-time')}>
                    Full-time CSV
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => exportCsv(['intern'], 'Interns')} disabled={!counts.intern}>
                    Interns CSV
                  </Button>
                </div>
              </div>
            </section>
          )}

          <div className="flex items-center justify-between">
            <Button variant="secondary" onClick={() => goStep(STEPS[stepIndex - 1].id)} disabled={stepIndex === 0}>
              <ChevronLeft className="h-4 w-4" /> Back
            </Button>
            <p className="text-[12.5px] text-slate-500">
              Step {stepIndex + 1} of {STEPS.length} · {status.text || 'Saved'}
            </p>
            {stepIndex < STEPS.length - 1 ? (
              <Button onClick={() => goStep(STEPS[stepIndex + 1].id)}>
                Next: {STEPS[stepIndex + 1].label} <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button onClick={() => void finalise()} disabled={!!conflict || !active.length || negative.length > 0}>
                <FileCheck2 className="h-4 w-4" /> Finalise
              </Button>
            )}
          </div>

        </>
      )}
    </div>
  );
}

// ─── Steps: the month's payroll run ────────────────────────────────────

export type Step = 'attendance' | 'additions' | 'deductions' | 'review';
const STEPS: { id: Step; label: string; hint: string; guide: string }[] = [
  {
    id: 'attendance',
    label: 'Attendance & LOP',
    hint: 'Fixed salary, unpaid days',
    guide: 'Check everyone’s fixed salary and unpaid (LOP) days. LOP comes from approved Unpaid Leave — untick anyone who isn’t paid this month.',
  },
  {
    id: 'additions',
    label: 'Additions',
    hint: 'Incentive, bonus, referral',
    guide: 'Add this month’s incentive, any bonus / reimbursement / allowance (with its type) and job-referral bonus.',
  },
  {
    id: 'deductions',
    label: 'Deductions',
    hint: 'PF, TDS, asset, advance',
    guide: 'Enter PF (employee and employer), TDS, any asset deduction HR decided on, and advance salary to recover.',
  },
  {
    id: 'review',
    label: 'Review & finalise',
    hint: 'Check, download, payslips',
    guide: 'Check the totals and warnings, download the payroll sheet, then finalise to create everyone’s payslip.',
  },
];

function Stepper({ step, onStep, badges }: { step: Step; onStep: (s: Step) => void; badges: Partial<Record<Step, { text: string; warn?: boolean }>> }) {
  const at = STEPS.findIndex((s) => s.id === step);
  return (
    <nav aria-label="Payroll steps" className="rounded-2xl border border-slate-200 bg-white px-6 pb-5 pt-6">
      <ol className="grid grid-cols-4">
        {STEPS.map((s, i) => {
          const done = i < at;
          const current = i === at;
          const b = badges[s.id];
          return (
            <li key={s.id} className="relative">
              {/* connector to the next step */}
              {i < STEPS.length - 1 && (
                <span aria-hidden className="absolute left-[calc(50%+22px)] right-[calc(-50%+22px)] top-[18px] h-[3px] rounded-full bg-slate-200">
                  <span
                    className={cn('block h-full rounded-full bg-emerald-500 transition-all duration-500', done ? 'w-full' : 'w-0')}
                  />
                </span>
              )}
              <Tooltip className="flex w-full justify-center" content={s.guide}>
              <button
                onClick={() => onStep(s.id)}
                aria-current={current ? 'step' : undefined}
                className="group flex w-full flex-col items-center px-2 text-center"
              >
                <span
                  className={cn(
                    'relative z-10 flex h-9 w-9 items-center justify-center rounded-full text-[14px] font-semibold transition',
                    current && 'bg-[#0C447C] text-white ring-4 ring-[#0C447C]/15',
                    done && 'bg-emerald-500 text-white',
                    !current && !done && 'border-2 border-slate-300 bg-white text-slate-500 group-hover:border-[#0C447C] group-hover:text-[#0C447C]',
                  )}
                >
                  {done ? <Check className="h-5 w-5" strokeWidth={3} /> : i + 1}
                </span>
                <span className="mt-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">Step {i + 1}</span>
                <span className={cn('text-[14.5px] font-semibold', current ? 'text-[#0C447C]' : done ? 'text-slate-900' : 'text-slate-600')}>
                  {s.label}
                </span>
                <span className="text-[12px] text-slate-500">{s.hint}</span>
                {b && (
                  <span
                    className={cn(
                      'mt-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium',
                      b.warn ? 'bg-amber-100 text-amber-800' : done ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600',
                    )}
                  >
                    {b.text}
                  </span>
                )}
              </button>
              </Tooltip>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Header for the step on screen: what to do here, and the way forward. */
function StepHeader({ step, onStep }: { step: Step; onStep: (s: Step) => void }) {
  const i = STEPS.findIndex((s) => s.id === step);
  const s = STEPS[i];
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#0C447C]/15 bg-[#EBF3FE]/60 px-5 py-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0C447C] text-[16px] font-bold text-white">
        {i + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-semibold text-slate-900">
          Step {i + 1} of {STEPS.length} · {s.label}
        </p>
        <p className="text-[13.5px] text-slate-600">{s.guide}</p>
      </div>
      <div className="flex gap-2">
        {i > 0 && (
          <Button variant="secondary" size="sm" onClick={() => onStep(STEPS[i - 1].id)}>
            <ChevronLeft className="h-4 w-4" /> Back
          </Button>
        )}
        {i < STEPS.length - 1 && (
          <Button size="sm" onClick={() => onStep(STEPS[i + 1].id)}>
            Next: {STEPS[i + 1].label} <ChevronRight className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

/** Earnings before deductions (and before an intern's TDS top-up). */
const earningsOf = (r: DraftRow, x: RowResult) => x.prorated + r.incentive + r.additional + r.referral;

// ─── Table ────────────────────────────────────────────────────────────────────

function PayrollTable({
  step,
  section,
  rows,
  results,
  leave,
  month,
  onChange,
}: {
  step: Step;
  section: Section;
  rows: DraftRow[];
  results: Map<string, RowResult>;
  leave: Record<string, number>;
  month: string;
  onChange: (id: string, patch: Partial<DraftRow>) => void;
}) {
  const intern = section === 'intern';
  const sum = (f: (r: DraftRow, x: RowResult) => number) =>
    rows.filter((r) => !r.skip).reduce((s, r) => s + f(r, results.get(r.employeeId)!), 0);
  const inr = (f: (r: DraftRow, x: RowResult) => number) => formatINR(sum(f));

  const head: React.ReactNode[] = [];
  const foot: React.ReactNode[] = [];
  const col = (h: string, f: React.ReactNode = null, right = true) => {
    head.push(
      <Th key={head.length} right={right} hint={COLUMN_HELP[h]}>
        {h}
      </Th>,
    );
    foot.push(<Td key={foot.length} right={right}>{f}</Td>);
  };
  if (step === 'attendance') {
    col(intern ? 'Stipend (agreed)' : 'Fixed salary', inr((r) => r.fixedPay));
    col('LOP days', sum((r) => r.lopDays));
    col('Paid days');
    col(intern ? 'Stipend for days' : 'Prorated salary', inr((_, x) => x.prorated));
    col('Include', null, false);
  } else if (step === 'additions') {
    col(intern ? 'Stipend for days' : 'Prorated salary', inr((_, x) => x.prorated));
    col('Incentive', inr((r) => r.incentive));
    col('Additional amount · type', inr((r) => r.additional), false);
    col('Referral bonus', inr((r) => r.referral));
    col('Total earnings', inr(earningsOf));
  } else if (step === 'deductions') {
    col(intern ? 'Invoice (incl. 2% TDS)' : 'Gross pay', inr((_, x) => x.gross));
    if (!intern) col('PF per month', inr((r) => (r.noPf ? 0 : r.pfMonthly)));
    if (!intern) col('PF (employee)', inr((_, x) => x.pfEmployee));
    col(intern ? 'TDS 2%' : 'TDS', inr((_, x) => x.tds));
    col('Asset deduction', inr((r) => r.assetDeduction));
    col('Advance salary', inr((r) => r.advance));
    col('Total deductions', inr((_, x) => x.totalDeductions));
    if (!intern) col('PF (employer)', inr((_, x) => x.pfEmployer));
    col('Net pay', inr((_, x) => x.net));
  } else {
    col('Paid days');
    col(intern ? 'Invoice' : 'Gross pay', inr((_, x) => x.gross));
    col('Deductions', inr((_, x) => x.totalDeductions));
    col('Net pay', inr((_, x) => x.net));
    col('Note', null, false);
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="max-h-[66vh] overflow-auto">
        <table className="w-full min-w-max border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 z-20 bg-white">
            <tr className="text-left text-[12px] text-slate-600">
              <Th sticky hint={COLUMN_HELP.Employee}>Employee</Th>
              {head}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Row
                key={r.employeeId}
                step={step}
                row={r}
                result={results.get(r.employeeId)!}
                leaveDays={leave[r.employeeId] ?? 0}
                month={month}
                intern={intern}
                onChange={onChange}
              />
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={20} className="px-4 py-12 text-center text-slate-400">
                  Nobody here{intern ? ' — no interns on payroll this month' : ''}.
                </td>
              </tr>
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="sticky bottom-0 z-20 font-semibold text-slate-900 [&_td]:border-t [&_td]:border-slate-200 [&_td]:bg-[#F8FAFC]">
              <tr>
                <td className="sticky left-0 z-30 border-t border-slate-200 bg-[#F8FAFC] px-3 py-2.5">
                  Total · {rows.filter((r) => !r.skip).length} people
                </td>
                {foot}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

const Row = memo(function Row({
  step,
  row,
  result,
  leaveDays,
  month,
  intern,
  onChange,
}: {
  step: Step;
  row: DraftRow;
  result: RowResult;
  leaveDays: number;
  month: string;
  intern: boolean;
  onChange: (id: string, patch: Partial<DraftRow>) => void;
}) {
  const set = (patch: Partial<DraftRow>) => onChange(row.employeeId, patch);
  const off = row.skip;
  const leaveDiffers = !off && leaveDays !== row.lopDays;
  const dim = daysInMonth(month);
  const money = (n: number) => <Td right className="text-slate-700">{formatINR(n)}</Td>;
  const explained = (value: React.ReactNode, lines: string[], className?: string) => (
    <Td right className={className ?? 'text-slate-700'}>
      <Tooltip content={<span className="block whitespace-pre-line tabular-nums">{lines.join('\n')}</span>}>
        <span className="cursor-help border-b border-dotted border-slate-300">{value}</span>
      </Tooltip>
    </Td>
  );
  const proratedCell = explained(
    formatINR(result.prorated),
    [`${formatINR(row.fixedPay)} × ${result.paidDays} paid days ÷ ${dim} days`, `= ${formatINR(result.prorated)}`],
  );
  const earningsLines = [
    `${intern ? 'Stipend for days' : 'Prorated salary'}  ${formatINR(result.prorated)}`,
    row.incentive ? `+ Incentive  ${formatINR(row.incentive)}` : '',
    row.additional ? `+ ${row.additionalType || 'Additional'}  ${formatINR(row.additional)}` : '',
    row.referral ? `+ Referral bonus  ${formatINR(row.referral)}` : '',
    `= ${formatINR(earningsOf(row, result))}`,
  ].filter(Boolean);
  const deductionLines = [
    !intern && result.pfEmployee
      ? `PF (employee)  ${formatINR(result.pfEmployee)}  = ${formatINR(row.pfMonthly)} × ${result.paidDays}/${result.daysInMonth} days ÷ 2`
      : '',
    !intern && row.noPf ? 'No PF — not enrolled' : '',
    result.tds ? `${intern ? 'TDS 2%' : 'TDS'}  ${formatINR(result.tds)}` : '',
    row.assetDeduction ? `Asset deduction  ${formatINR(row.assetDeduction)}` : '',
    row.advance ? `Advance salary  ${formatINR(row.advance)}` : '',
    `= ${formatINR(result.totalDeductions)}`,
  ].filter(Boolean);
  const paidDays = (
    <Td right className="text-slate-700">
      <Tooltip
        content={
          <span className="block whitespace-pre-line tabular-nums">
            {[
              `${dim} days in the month`,
              row.lopDays ? `− ${row.lopDays} LOP day${row.lopDays === 1 ? '' : 's'}` : '',
              row.notEmployedDays ? `− ${row.notEmployedDays} before joining / after leaving` : '',
              `= ${result.paidDays} paid days`,
            ]
              .filter(Boolean)
              .join('\n')}
          </span>
        }
      >
        <span className="cursor-help border-b border-dotted border-slate-300">
          {result.paidDays}
          <span className="text-slate-400">/{dim}</span>
        </span>
      </Tooltip>
      {row.notEmployedDays > 0 && (
        <span className="block text-[10.5px] text-slate-400" title="Days before joining or after leaving">
          −{row.notEmployedDays} not employed
        </span>
      )}
    </Td>
  );
  const net = (
    <Td right className={cn('font-semibold', result.net < 0 ? 'text-red-700' : 'text-[#0C447C]')}>
      {off ? (
        <span className="font-normal text-slate-400">Skipped</span>
      ) : (
        <Tooltip
          content={
            <span className="block whitespace-pre-line tabular-nums">
              {[`Gross  ${formatINR(result.gross)}`, `− Deductions  ${formatINR(result.totalDeductions)}`, `= Net pay  ${formatINR(result.net)}`].join('\n')}
            </span>
          }
        >
          <span className="cursor-help border-b border-dotted border-[#0C447C]/30">{formatINR(result.net)}</span>
        </Tooltip>
      )}
    </Td>
  );

  return (
    <tr className={cn('group', off && 'opacity-45')}>
      <td className="sticky left-0 z-10 min-w-[230px] max-w-[280px] border-b border-slate-100 bg-white px-3 py-2 group-hover:bg-slate-50">
        <p className="truncate font-medium text-slate-900">{row.name}</p>
        <p className="truncate text-[11.5px] text-slate-500">
          {row.employeeCode ?? 'No payroll ID'} · {row.department}
          {row.designation ? ` · ${row.designation}` : ''}
          {row.kind === 'contractor' && <span className="ml-1 rounded bg-slate-100 px-1 text-[10.5px]">Contractor</span>}
        </p>
      </td>

      {step === 'attendance' && (
        <>
          <Td right>
            <Num value={row.fixedPay} onChange={(v) => set({ fixedPay: v })} disabled={off} warn={!off && row.fixedPay <= 0} width="w-[112px]" />
          </Td>
          <Td right>
            <Num value={row.lopDays} onChange={(v) => set({ lopDays: Math.min(v, dim) })} step={0.5} disabled={off} warn={leaveDiffers} width="w-[68px]" />
            {leaveDiffers && (
              <button
                onClick={() => set({ lopDays: leaveDays })}
                className="mt-0.5 block w-full text-right text-[10.5px] font-medium text-amber-700 hover:underline"
                title="Use the approved unpaid leave from the Leave module"
              >
                Leave: {leaveDays}
              </button>
            )}
          </Td>
          {paidDays}
          {proratedCell}
          <Td>
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-slate-600">
              <input type="checkbox" checked={!row.skip} onChange={(e) => set({ skip: !e.target.checked })} className="h-4 w-4 accent-[#0C447C]" />
              {row.skip ? 'Skipped' : 'Yes'}
            </label>
          </Td>
        </>
      )}

      {step === 'additions' && (
        <>
          {money(result.prorated)}
          <Td right>
            <Num value={row.incentive} onChange={(v) => set({ incentive: v })} disabled={off} />
          </Td>
          <Td>
            <div className="flex gap-1.5">
              <Num value={row.additional} onChange={(v) => set({ additional: v })} disabled={off} />
              <Combobox
                value={row.additionalType}
                onChange={(v) => set({ additionalType: v })}
                options={ADDITIONAL_TYPE_OPTIONS}
                placeholder={row.additional ? 'Select type' : 'Type'}
                disabled={off}
                warn={!off && row.additional > 0 && !row.additionalType.trim()}
                className="w-[170px]"
              />
            </div>
          </Td>
          <Td right>
            <Num value={row.referral} onChange={(v) => set({ referral: v })} disabled={off} />
          </Td>
          {explained(formatINR(earningsOf(row, result)), earningsLines, 'font-semibold text-slate-900')}
        </>
      )}

      {step === 'deductions' && (
        <>
          {money(result.gross)}
          {!intern && (
            <Td right>
              <div className="flex items-center justify-end gap-2">
                <Tooltip content={row.noPf ? 'PF is off for this person — tick to deduct PF again' : 'PF is deducted — untick if they aren’t enrolled in PF'}>
                  <label className="flex cursor-pointer items-center gap-1 text-[12px] font-medium text-slate-500">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-[#0C447C]"
                      checked={!row.noPf}
                      disabled={off}
                      onChange={(e) => set({ noPf: !e.target.checked })}
                      aria-label={`PF for ${row.name}`}
                    />
                    PF
                  </label>
                </Tooltip>
                {row.noPf ? (
                  <span className="w-[92px] text-right text-[13px] text-slate-400">No PF</span>
                ) : (
                  <Num value={row.pfMonthly} onChange={(v) => set({ pfMonthly: v })} disabled={off} />
                )}
              </div>
            </Td>
          )}
          {!intern &&
            explained(
              row.noPf ? '—' : formatINR(result.pfEmployee),
              row.noPf
                ? ['Not enrolled in PF']
                : [
                    `PF this month  ${formatINR(result.pfTotal)}  = ${formatINR(row.pfMonthly)} × ${result.paidDays}/${result.daysInMonth} paid days`,
                    `Employee half  ${formatINR(result.pfEmployee)}  (taken from pay)`,
                    `Company half  ${formatINR(result.pfEmployer)}`,
                  ],
            )}
          {intern ? (
            money(result.tds)
          ) : row.kind !== 'full-time' ? (
            <Td right>
              <Num value={row.tds} onChange={(v) => set({ tds: v })} disabled={off} />
            </Td>
          ) : (
            <Td right>
              <div className="flex items-center justify-end gap-1.5">
                <Tooltip content="Tax regime. New: TDS is worked out here. Old: enter TDS from Razorpay (declarations aren’t calculated here).">
                  <select
                    value={row.taxRegime ?? 'new'}
                    disabled={off}
                    onChange={(e) => set({ taxRegime: e.target.value as 'new' | 'old', tdsOverride: false })}
                    aria-label={`Tax regime for ${row.name}`}
                    className="h-7 rounded-md border border-slate-200 bg-white px-1 text-[11.5px] text-slate-600 focus:border-[#0C447C] focus:outline-none"
                  >
                    <option value="new">New</option>
                    <option value="old">Old</option>
                  </select>
                </Tooltip>
                {result.tdsCalc ? (
                  <>
                    <Tooltip content={<span className="block whitespace-pre-line tabular-nums">{tdsLines(result).join('\n')}</span>}>
                      <span className="w-[80px] cursor-help border-b border-dotted border-slate-300 text-right text-slate-700">
                        {formatINR(result.tds)}
                      </span>
                    </Tooltip>
                    <Tooltip content="Type this month’s TDS instead (e.g. Razorpay’s figure)">
                      <button
                        type="button"
                        disabled={off}
                        onClick={() => set({ tdsOverride: true, tds: result.tds })}
                        className="rounded px-1 text-[11.5px] font-medium text-[#0C447C] hover:bg-[#EBF3FE] disabled:opacity-40"
                      >
                        Edit
                      </button>
                    </Tooltip>
                  </>
                ) : (
                  <>
                    <Num value={row.tds} onChange={(v) => set({ tds: v })} disabled={off} width="w-[80px]" />
                    {row.taxRegime !== 'old' && (
                      <Tooltip content="Go back to the calculated TDS">
                        <button
                          type="button"
                          disabled={off}
                          onClick={() => set({ tdsOverride: false })}
                          className="rounded px-1 text-[11.5px] font-medium text-[#0C447C] hover:bg-[#EBF3FE] disabled:opacity-40"
                        >
                          Auto
                        </button>
                      </Tooltip>
                    )}
                  </>
                )}
              </div>
            </Td>
          )}
          <Td right>
            <Num value={row.assetDeduction} onChange={(v) => set({ assetDeduction: v })} disabled={off} />
          </Td>
          <Td right>
            <Num value={row.advance} onChange={(v) => set({ advance: v })} disabled={off} />
          </Td>
          {explained(formatINR(result.totalDeductions), deductionLines)}
          {!intern && (
            <Td right>
              <span className={cn('text-[13px]', row.noPf ? 'text-slate-400' : 'text-slate-700')}>
                {row.noPf ? '—' : formatINR(result.pfEmployer)}
              </span>
            </Td>
          )}
          {net}
        </>
      )}

      {step === 'review' && (
        <>
          {paidDays}
          {money(result.gross)}
          {explained(formatINR(result.totalDeductions), deductionLines)}
          {net}
          <Td>
            <input
              value={row.note}
              onChange={(e) => set({ note: e.target.value.slice(0, 120) })}
              placeholder="Add a note"
              disabled={off}
              className="h-8 w-[200px] rounded-md border border-transparent bg-transparent px-2 text-[12.5px] text-slate-900 placeholder:text-slate-400 hover:border-slate-200 focus:border-[#0C447C] focus:bg-white focus:outline-none"
            />
          </Td>
        </>
      )}
    </tr>
  );
});

function Check1({ ok, text, blocking }: { ok: boolean; text: string; blocking?: boolean }) {
  return (
    <li className={cn('flex items-start gap-2', ok ? 'text-slate-600' : blocking ? 'text-red-700' : 'text-amber-800')}>
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
      {text}
    </li>
  );
}

/** How this month's TDS was worked out, line by line (new tax regime). */
function tdsLines(result: RowResult): string[] {
  const c = result.tdsCalc;
  if (!c) return [];
  const rest = c.monthsLeft - 1;
  return [
    `Tax year ${TAX_YEAR_LABEL} · new regime`,
    `Salary paid earlier this year, one-off payments included  ${formatINR(c.salarySoFar)}`,
    `+ This month  ${formatINR(c.regularThisMonth)}`,
    rest > 0 ? `+ Rest of the year  ${formatINR(c.fixedPay)} × ${rest} ${rest === 1 ? 'month' : 'months'}` : '',
    `= Year's salary  ${formatINR(c.projectedYear)}`,
    `− Standard deduction  ${formatINR(STANDARD_DEDUCTION)}`,
    `= Taxable  ${formatINR(c.taxableYear)}`,
    `Tax for the year (incl. 4% cess)  ${formatINR(c.yearTax)}`,
    c.taxableYear <= 12_00_000 ? '  (no tax up to ₹12L taxable — rebate)' : '',
    `− TDS already deducted  ${formatINR(c.tdsSoFar)}`,
    `÷ ${c.monthsLeft} ${c.monthsLeft === 1 ? 'month' : 'months'} left = ${formatINR(c.regularTds)}`,
    c.oneOffThisMonth ? `+ Tax on this month’s incentive/bonus (${formatINR(c.oneOffThisMonth)})  ${formatINR(c.oneOffTds)}` : '',
    `= TDS this month  ${formatINR(c.tds)}`,
  ].filter(Boolean);
}

function Num({
  value,
  onChange,
  step = 1,
  disabled,
  warn,
  width = 'w-[92px]',
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  disabled?: boolean;
  warn?: boolean;
  width?: string;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      step={step}
      value={value === 0 ? '' : value}
      placeholder="0"
      disabled={disabled}
      onChange={(e) => {
        const n = e.target.value === '' ? 0 : Number(e.target.value);
        if (Number.isFinite(n) && n >= 0 && n < 1e8) onChange(n);
      }}
      onWheel={(e) => (e.target as HTMLInputElement).blur()}
      className={cn(
        'h-8 rounded-md border border-slate-200 bg-white px-2 text-right text-[13px] font-medium tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-[#0C447C] focus:outline-none focus:ring-2 focus:ring-[#0C447C]/15 disabled:bg-slate-50',
        width,
        warn && 'border-amber-400 bg-amber-50',
      )}
    />
  );
}

function Th({ children, right, sticky, hint }: { children: string; right?: boolean; sticky?: boolean; hint?: string }) {
  return (
    <th
      className={cn(
        'whitespace-nowrap border-b border-slate-200 bg-white px-3 py-2.5 font-semibold',
        right && 'text-right',
        sticky && 'sticky left-0 z-30',
      )}
    >
      <span className={cn('inline-flex items-center gap-1', right && 'justify-end')}>
        {children}
        {hint && <Hint title={children}>{hint}</Hint>}
      </span>
    </th>
  );
}

/** What each column means — shown from the ⓘ next to its name. */
const COLUMN_HELP: Record<string, string> = {
  Employee: 'Name, payroll ID, department and designation. This column stays in place while you scroll sideways.',
  'Fixed salary': 'Monthly fixed pay before unpaid leave. It carries forward each month — change it here for a raise.',
  'Stipend (agreed)': 'What the intern should receive each month. Their invoice is raised so that 2% TDS still leaves this amount.',
  'LOP days': 'Unpaid (loss-of-pay) days, filled from approved Unpaid Leave — a half day counts 0.5. Amber means it differs from Leave; click “Leave: n” to use Leave’s number.',
  'Paid days': 'Days in the month − LOP days − any days before joining or after leaving.',
  'Prorated salary': 'Fixed salary × paid days ÷ days in the month.',
  'Stipend for days': 'Agreed stipend × paid days ÷ days in the month.',
  Include: 'Untick to leave someone out of this month’s payroll (for example, on a break). They stay on the list for next month.',
  Incentive: 'This month’s incentive — Sales, Operations or any team.',
  'Additional amount · type': 'A bonus, reimbursement or allowance. Always give it a type so the payslip says what it is. An intern’s reimbursement isn’t grossed up for TDS.',
  'Referral bonus': 'Job-referral bonus for bringing in a hire — not the portal’s referral amount.',
  'Total earnings': 'Prorated salary + incentive + additional amount + referral bonus.',
  'Gross pay': 'Total earnings for the month, before any deductions.',
  'Invoice (incl. 2% TDS)': 'The intern’s invoice: what they should receive ÷ 0.98, so 2% TDS leaves the agreed amount (₹15,000 → ₹15,306).',
  Invoice: 'The intern’s invoice: what they should receive ÷ 0.98, so 2% TDS leaves the agreed amount.',
  'PF per month': 'PF for a full month, employee and company together (e.g. ₹6,000). It is prorated by paid days and split in half. Untick PF for anyone not enrolled — PF is then ₹0, and stays off in later months until ticked again.',
  'PF (employee)': 'Half of this month’s PF (PF per month × paid days ÷ days in month), taken from their pay.',
  TDS: 'Income tax deducted this month. New regime: worked out here from the year’s salary, spread over the months left (hover to see how); click Edit to type Razorpay’s figure instead. Old regime: type it in.',
  'TDS 2%': '2% TDS on the intern’s invoice — worked out automatically.',
  'Asset deduction': 'Only when HR has decided to recover the cost of an asset. Having a laptop on its own doesn’t reduce pay.',
  'Advance salary': 'An advance paid earlier that is being recovered from this month’s pay.',
  'Total deductions': 'PF (employee) + TDS + asset deduction + advance salary.',
  Deductions: 'Everything taken off pay: PF (employee), TDS, asset deduction and advance salary.',
  'PF (employer)': 'The other half of this month’s PF, paid by the company. Shown on the payslip but not taken from the employee’s pay.',
  'Net pay': 'What the person is actually paid this month: gross pay − total deductions.',
  Note: 'An optional note for this month. It appears on the payroll sheet.',
};

function Td({ children, right, className }: { children?: React.ReactNode; right?: boolean; className?: string }) {
  return (
    <td className={cn('whitespace-nowrap border-b border-slate-100 px-3 py-2 align-top tabular-nums group-hover:bg-slate-50/60', right && 'text-right', className)}>
      {children}
    </td>
  );
}

function Tile({ label, value, sub, accent, warn, hint }: { label: string; value: string; sub?: string; accent?: boolean; warn?: boolean; hint?: string }) {
  return (
    <div
      className={cn(
        'rounded-2xl border bg-white px-4 py-3.5',
        warn ? 'border-amber-200 bg-amber-50/60' : accent ? 'border-[#0C447C]/15 bg-[#EBF3FE]/50' : 'border-slate-200',
      )}
    >
      <p className="flex items-center gap-1 text-[12px] font-medium text-slate-500">
        {label}
        {hint && <Hint title={label}>{hint}</Hint>}
      </p>
      <p className={cn('mt-1 text-[22px] font-semibold tabular-nums', accent ? 'text-[#0C447C]' : warn ? 'text-amber-800' : 'text-slate-900')}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[12px] text-slate-500">{sub}</p>}
    </div>
  );
}

/** Bump when the rules above change, so HR reads and accepts them again. */
const RULES_VERSION = 3;
const RULES_KEY = `bosscoder.payroll.rulesAccepted.v${RULES_VERSION}`;

/** Whether HR has marked the payroll rules as understood (on this browser). Opens them until they have. */
function useRulesAck() {
  const [acknowledged, setAcknowledged] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let ok = false;
    try {
      ok = localStorage.getItem(RULES_KEY) !== null;
    } catch {}
    setAcknowledged(ok);
    setOpen(!ok);
  }, []);
  return {
    acknowledged: acknowledged === true,
    open,
    show: () => setOpen(true),
    close: () => setOpen(false),
    accept: () => {
      try {
        localStorage.setItem(RULES_KEY, new Date().toISOString());
      } catch {}
      setAcknowledged(true);
      setOpen(false);
    },
  };
}

// ─── "How payroll is calculated" — shown once before HR starts, then on demand ───

type Formula = { n: number; result: string; terms: string[]; note?: string };
const OPS = new Set(['+', '−', '×', '÷']);

const FORMULAS: Record<Section, Formula[]> = {
  'full-time': [
    { n: 1, result: 'Paid days', terms: ['Days in month', '−', 'LOP days', '−', 'Days not yet joined / after leaving'] },
    { n: 2, result: 'Prorated salary', terms: ['Fixed salary', '×', 'Paid days', '÷', 'Days in month'] },
    { n: 3, result: 'Gross pay', terms: ['Prorated salary', '+', 'Incentive', '+', 'Additional', '+', 'Referral bonus'] },
    {
      n: 4,
      result: 'PF (employee) = PF (employer)',
      terms: ['PF per month', '×', 'Paid days', '÷', 'Days in month', '÷', '2'],
      note: 'Only for people enrolled in PF. One half is taken from pay, the company pays the other.',
    },
    {
      n: 5,
      result: 'TDS (new regime)',
      terms: ['Tax for the year on (salary so far + this month + fixed × months after − ₹75,000)', '−', 'TDS so far', '÷', 'Months left'],
      note: 'Plus, in full this month, the extra tax caused by an incentive or bonus. No tax up to ₹12L taxable. Old regime: TDS is typed in.',
    },
    {
      n: 6,
      result: 'Net pay',
      terms: ['Gross pay', '−', 'PF (employee)', '−', 'TDS', '−', 'Asset', '−', 'Advance'],
      note: 'PF (employer) is shown on the payslip — it isn’t taken from net pay.',
    },
  ],
  intern: [
    { n: 1, result: 'Paid days', terms: ['Days in month', '−', 'LOP days', '−', 'Days not yet joined / after leaving'] },
    { n: 2, result: 'Stipend for days', terms: ['Agreed stipend', '×', 'Paid days', '÷', 'Days in month'] },
    {
      n: 3,
      result: 'Invoice',
      terms: ['Stipend for days + incentive + referral + additional', '÷', '0.98'],
      note: 'Grossed up so the intern still gets the agreed amount after 2% TDS. Reimbursements stay outside the gross-up.',
    },
    { n: 4, result: 'Net pay', terms: ['Invoice', '−', 'TDS 2%', '+', 'Reimbursement', '−', 'Asset', '−', 'Advance'] },
  ],
};

const GOOD_TO_KNOW: { icon: typeof Info; title: string; body: string }[] = [
  { icon: CalendarX2, title: 'LOP comes from Leave', body: 'Approved Unpaid Leave fills it in (half day = 0.5). Casual leave that overflowed into unpaid isn’t dated — add it by hand.' },
  { icon: Gift, title: 'Referral = job referral', body: 'The job-referral bonus — not the portal’s referral amount.' },
  { icon: Laptop, title: 'Assets don’t cut pay', body: 'Laptops etc. stay in the asset sheet. Enter a deduction only when HR decides to recover one.' },
  { icon: Landmark, title: 'Outside payroll', body: 'Finance settlement and ESOPs are handled separately.' },
  { icon: Repeat2, title: 'Salary master', body: 'Fixed salary, PF, tax regime and the year’s salary/TDS so far come from the salary master — updated when HR drops the master sheet or finalises a month. One-off amounts start at zero each month.' },
];

/** A worked example, run through the same `computeRow` as the table, so it can never disagree with it. */
function workedExample(section: Section): { title: string; lines: { label: string; value: string; tone?: 'add' | 'less' | 'sub' | 'total' }[] } {
  const base: DraftRow = {
    employeeId: 'example', employeeCode: null, name: 'Example', email: '', department: '', designation: '',
    kind: section === 'intern' ? 'intern' : 'full-time', skip: false, fixedPay: 0, lopDays: 0, notEmployedDays: 0,
    incentive: 0, additional: 0, additionalType: '', referral: 0, pfMonthly: 0, tds: 0,
    assetDeduction: 0, advance: 0, note: '',
  };
  if (section === 'intern') {
    const month = '2026-11';
    const row = { ...base, fixedPay: 15000, additional: 500, additionalType: 'Phone reimbursement' };
    const r = computeRow(row, month);
    return {
      title: `Intern · ₹15,000 stipend · ${monthLabel(month)}, no LOP`,
      lines: [
        { label: `Stipend for ${r.paidDays} of ${r.daysInMonth} days`, value: formatINR(r.prorated) },
        { label: 'Invoice (÷ 0.98)', value: formatINR(r.invoice ?? 0), tone: 'sub' },
        { label: 'TDS 2%', value: `− ${formatINR(r.tds)}`, tone: 'less' },
        { label: 'Phone reimbursement', value: `+ ${formatINR(row.additional)}`, tone: 'add' },
        { label: 'Net pay', value: formatINR(r.net), tone: 'total' },
      ],
    };
  }
  const month = '2026-12';
  // ₹2L a month since April: ₹16L paid and ₹1,95,000 TDS deducted before December.
  const row = { ...base, fixedPay: 200000, lopDays: 1, incentive: 5000, pfMonthly: 6000, ytdSalary: 1600000, ytdTds: 195000 };
  const r = computeRow(row, month);
  return {
    title: `Full-time · ₹2,00,000 fixed · ${monthLabel(month)}, 1 LOP day`,
    lines: [
      { label: `Prorated for ${r.paidDays} of ${r.daysInMonth} days`, value: formatINR(r.prorated) },
      { label: 'Incentive', value: `+ ${formatINR(row.incentive)}`, tone: 'add' },
      { label: 'Gross pay', value: formatINR(r.gross), tone: 'sub' },
      { label: `PF (employee): ₹6,000 × ${r.paidDays}/${r.daysInMonth} ÷ 2`, value: `− ${formatINR(r.pfEmployee)}`, tone: 'less' },
      { label: `TDS (new regime, ${r.tdsCalc?.monthsLeft ?? 0} months left)`, value: `− ${formatINR(r.tds)}`, tone: 'less' },
      { label: 'Net pay', value: formatINR(r.net), tone: 'total' },
    ],
  };
}

function FormulaRow({ f, last }: { f: Formula; last: boolean }) {
  return (
    <li className="relative flex gap-3.5 pb-4 last:pb-0">
      {!last && <span aria-hidden className="absolute left-[13px] top-8 h-[calc(100%-28px)] w-px bg-slate-200" />}
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0C447C] text-[12.5px] font-semibold text-white">
        {f.n}
      </span>
      <div className="min-w-0 pt-0.5">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-[13px]">
          <span className="font-semibold text-slate-900">{f.result}</span>
          <span className="text-slate-400">=</span>
          {f.terms.map((t, i) =>
            OPS.has(t) ? (
              <span key={i} className="font-semibold text-slate-400">
                {t}
              </span>
            ) : (
              <span key={i} className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                {t}
              </span>
            ),
          )}
        </div>
        {f.note && <p className="mt-1.5 text-[12.5px] leading-snug text-slate-500">{f.note}</p>}
      </div>
    </li>
  );
}

/**
 * The payroll rules. The first time HR opens Prepare payroll it can't be
 * dismissed until they tick "I understand"; afterwards it's a reference.
 */
function PayrollRulesDialog({ firstTime, onAccept, onClose }: { firstTime: boolean; onAccept: () => void; onClose: () => void }) {
  const [ticked, setTicked] = useState(false);
  const [tab, setTab] = useState<Section>('full-time');
  useEffect(() => {
    if (firstTime) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [firstTime, onClose]);
  const example = workedExample(tab);
  const formulas = FORMULAS[tab];

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[3px]"
      onMouseDown={(e) => !firstTime && e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="payroll-rules-title"
        className="flex max-h-[92vh] w-full max-w-[1000px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 bg-gradient-to-b from-[#F4F8FE] to-white px-6 py-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0C447C] text-white shadow-sm">
            <Calculator className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-[#0C447C]">
              {firstTime ? 'Before you start' : 'Reference'}
            </p>
            <h2 id="payroll-rules-title" className="text-[19px] font-semibold leading-tight text-slate-900">
              How payroll is calculated
            </h2>
            <p className="mt-0.5 text-[13px] text-slate-500">Every number in the payroll table follows these four steps.</p>
          </div>
          <div className="flex rounded-lg border border-slate-200 bg-white p-1" role="tablist">
            {(
              [
                ['full-time', 'Full-time', Briefcase],
                ['intern', 'Interns', GraduationCap],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors',
                  tab === id ? 'bg-[#0C447C] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100',
                )}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="grid gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-[1.45fr_1fr]">
          <div className="space-y-5">
            <ol>
              {formulas.map((f, i) => (
                <FormulaRow key={f.n} f={f} last={i === formulas.length - 1} />
              ))}
            </ol>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-slate-500">Worked example</p>
              <p className="mt-0.5 text-[13px] font-medium text-slate-800">{example.title}</p>
              <dl className="mt-3 space-y-1.5 text-[13px]">
                {example.lines.map((l) => (
                  <div
                    key={l.label}
                    className={cn(
                      'flex items-center justify-between gap-3 tabular-nums',
                      l.tone === 'sub' && 'border-t border-slate-200 pt-1.5 font-medium text-slate-900',
                      l.tone === 'total' && 'mt-1 rounded-lg bg-[#0C447C] px-3 py-2 font-semibold text-white',
                    )}
                  >
                    <dt className={cn(!l.tone && 'text-slate-600', (l.tone === 'add' || l.tone === 'less') && 'text-slate-600')}>{l.label}</dt>
                    <dd
                      className={cn(
                        l.tone === 'add' && 'text-emerald-700',
                        l.tone === 'less' && 'text-red-700',
                        !l.tone && 'text-slate-900',
                      )}
                    >
                      {l.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <div>
            <p className="mb-3 flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Good to know
            </p>
            <ul className="space-y-2.5">
              {GOOD_TO_KNOW.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex gap-3 rounded-xl border border-slate-200 p-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EBF3FE] text-[#0C447C]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-slate-900">{title}</p>
                    <p className="mt-0.5 text-[12.5px] leading-snug text-slate-600">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
          {firstTime ? (
            <>
              <label
                className={cn(
                  'flex cursor-pointer select-none items-center gap-3 rounded-xl border px-4 py-2.5 text-[14px] font-medium transition-colors',
                  ticked ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300',
                )}
              >
                <input
                  type="checkbox"
                  checked={ticked}
                  onChange={(e) => setTicked(e.target.checked)}
                  className="h-[18px] w-[18px] rounded border-slate-300 accent-emerald-600"
                />
                I’ve read this and understand how payroll is calculated
              </label>
              <Button onClick={onAccept} disabled={!ticked}>
                Start preparing payroll <ChevronRight className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <p className="flex items-center gap-1.5 text-[13px] text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> You’ve marked these as understood.
              </p>
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function timeAgo(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
