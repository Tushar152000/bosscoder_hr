/**
 * Preparing a month's payroll in the dashboard, in HR's format.
 *
 * Full-time (and contractors):
 *   Prorated salary = fixed monthly pay × paid days ÷ days in month
 *   Gross           = prorated salary + incentive + additional amount + referral bonus
 *   Deductions      = PF (employee) + TDS + asset deduction + advance salary
 *   Net             = gross − deductions            (PF employer is shown, not deducted)
 *
 * Interns — the invoice is raised so the agreed amount survives 2% TDS:
 *   Payable         = prorated stipend + incentive + referral + additional (except reimbursements)
 *   Invoice         = payable ÷ 0.98                 (₹15,000 → ₹15,306)
 *   TDS             = invoice − payable              (₹306)
 *   Net             = payable + reimbursements − asset deduction − advance salary
 *
 * Paid days = days in month − unpaid (LOP) days − days before joining / after leaving.
 * Not part of payroll: assigned assets (asset sheet), finance settlement, ESOPs.
 *
 * Runs in the browser only: drafts are decrypted here and never sent in the clear.
 */

import { buildMatcher, detectColumns, parseAmount } from './csv';
import type { PayrollEmployeeRef } from './types';

export type PayKind = 'full-time' | 'intern' | 'contractor';

export const INTERN_TDS_RATE = 0.02;

/** What HR fills in for one person for one month. */
export interface DraftRow {
  employeeId: string;
  employeeCode: string | null;
  name: string;
  email: string;
  department: string;
  designation: string;
  kind: PayKind;
  /** Left out of this month's payroll. */
  skip: boolean;
  /** Full-time: monthly fixed pay. Interns: the agreed monthly stipend (what they receive). */
  fixedPay: number;
  /** Unpaid leave days (half days allowed). Filled from Leave; HR may change it. */
  lopDays: number;
  /** Days before joining or after the last working day, in this month. */
  notEmployedDays: number;
  incentive: number;
  /** Bonus, reimbursement or allowance — `additionalType` says which. */
  additional: number;
  additionalType: string;
  /** Job-referral bonus (not the portal's referral amount). */
  referral: number;
  /**
   * PF for a full month — employee and company shares together (e.g. ₹6,000). Each month it is
   * prorated by paid days, then split half from the employee's pay, half paid by the company.
   */
  pfMonthly: number;
  /**
   * Not enrolled in PF: PF counts as 0 (the amount is kept, so switching PF back on restores it).
   * Absent means PF is on.
   */
  noPf?: boolean;
  /** Full-time only; for interns TDS is worked out from the invoice. */
  tds: number;
  assetDeduction: number;
  advance: number;
  note: string;
}

export interface PayrollDraft {
  v: 1;
  month: string;
  rows: DraftRow[];
}

export interface RowResult {
  daysInMonth: number;
  paidDays: number;
  prorated: number;
  /** Interns: what's added so 2% TDS leaves the agreed amount. */
  topUp: number;
  gross: number;
  /** This month's PF (prorated), and its two halves. */
  pfTotal: number;
  pfEmployee: number;
  pfEmployer: number;
  tds: number;
  totalDeductions: number;
  net: number;
  /** Interns only. */
  invoice: number | null;
}

export const ADDITIONAL_TYPES = ['Bonus', 'Reimbursement', 'Allowance', 'Phone reimbursement', 'Arrears', 'Other'];

const isReimbursement = (t: string) => /reimburse/i.test(t);
const round = (n: number) => Math.round(n);

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Days of `month` before `joiningDate` or after `exitDate` (both YYYY-MM-DD). */
export function notEmployedDays(month: string, joiningDate?: string | null, exitDate?: string | null): number {
  const dim = daysInMonth(month);
  let first = 1;
  let last = dim;
  if (joiningDate) {
    if (joiningDate.slice(0, 7) > month) return dim;
    if (joiningDate.slice(0, 7) === month) first = Number(joiningDate.slice(8, 10));
  }
  if (exitDate) {
    if (exitDate.slice(0, 7) < month) return dim;
    if (exitDate.slice(0, 7) === month) last = Number(exitDate.slice(8, 10));
  }
  return Math.max(0, dim - Math.max(0, last - first + 1));
}

/** Whether someone is on payroll at all in `month`. */
export function employedIn(month: string, ref: PayrollEmployeeRef): boolean {
  if (ref.status === 'left' && !ref.exitDate) return false;
  return notEmployedDays(month, ref.joiningDate, ref.exitDate) < daysInMonth(month);
}

/**
 * This month's PF: the monthly amount × paid days ÷ days in month, split in two — the employee's
 * half is taken from pay, the company pays the other. ₹6,000 with 28 of 31 days paid → ₹5,419 →
 * ₹2,710 employee + ₹2,709 company. Nothing for interns or anyone not enrolled.
 */
export function pfFor(
  row: Pick<DraftRow, 'kind' | 'noPf' | 'pfMonthly'>,
  paidDays: number,
  dim: number,
): { total: number; employee: number; employer: number } {
  if (row.kind === 'intern' || row.noPf || !row.pfMonthly || dim <= 0) return { total: 0, employee: 0, employer: 0 };
  const total = round((row.pfMonthly * paidDays) / dim);
  const employee = round(total / 2);
  return { total, employee, employer: total - employee };
}

/** Drafts saved before PF became one monthly amount had the two halves typed in separately. */
export function normaliseRow(row: DraftRow & { pfEmployee?: number; pfEmployer?: number }): DraftRow {
  if (typeof row.pfMonthly === 'number') return row;
  const { pfEmployee, pfEmployer, ...rest } = row;
  return { ...rest, pfMonthly: row.kind === 'intern' ? 0 : (pfEmployee ?? 0) + (pfEmployer ?? 0) };
}

export function computeRow(row: DraftRow, month: string): RowResult {
  const dim = daysInMonth(month);
  const paidDays = Math.max(0, dim - row.lopDays - row.notEmployedDays);
  const prorated = round((row.fixedPay * paidDays) / dim);
  if (row.kind === 'intern') {
    const reimb = isReimbursement(row.additionalType) ? row.additional : 0;
    const payable = prorated + row.incentive + row.referral + (row.additional - reimb);
    const invoice = round(payable / (1 - INTERN_TDS_RATE));
    const tds = invoice - payable;
    const totalDeductions = tds + row.assetDeduction + row.advance;
    const gross = invoice + reimb;
    return {
      daysInMonth: dim,
      paidDays,
      prorated,
      topUp: tds,
      gross,
      pfTotal: 0,
      pfEmployee: 0,
      pfEmployer: 0,
      tds,
      totalDeductions,
      net: gross - totalDeductions,
      invoice,
    };
  }

  const gross = prorated + row.incentive + row.additional + row.referral;
  const pf = pfFor(row, paidDays, dim);
  const totalDeductions = pf.employee + row.tds + row.assetDeduction + row.advance;
  return {
    daysInMonth: dim,
    paidDays,
    prorated,
    topUp: 0,
    gross,
    pfTotal: pf.total,
    pfEmployee: pf.employee,
    pfEmployer: pf.employer,
    tds: row.tds,
    totalDeductions,
    net: gross - totalDeductions,
    invoice: null,
  };
}

/** What carries from one month to the next. */
/** What stays the same month to month — the salary master holds these. */
export type CarryForward = Pick<DraftRow, 'fixedPay' | 'pfMonthly' | 'tds' | 'noPf'>;
export const STANDING_FIELDS = ['fixedPay', 'pfMonthly', 'tds', 'noPf'] as const;

/** The salary master: each person's standing pay details, kept encrypted in the vault. */
export interface SalaryMaster {
  v: 1;
  /** `fromMonth`: the pay month these details came from — a sheet dropped on it, or it being finalised. */
  people: Record<string, Partial<CarryForward> & { fromMonth: string; updatedAt: number }>;
}

/**
 * Folds standing details from `month` into the master; only the fields given change. Details that
 * came from a later month are kept, so re-finalising an old month can't undo a newer raise.
 */
export function mergeMaster(
  master: SalaryMaster | null,
  patches: Map<string, Partial<CarryForward>>,
  month: string,
  at = Date.now(),
): { master: SalaryMaster; changed: number } {
  const people = { ...(master?.people ?? {}) };
  let changed = 0;
  for (const [id, patch] of patches) {
    if (people[id] && people[id].fromMonth > month) continue;
    const clean = Object.fromEntries(
      Object.entries(patch).filter(([k, v]) => (STANDING_FIELDS as readonly string[]).includes(k) && v !== undefined),
    );
    if (!Object.keys(clean).length) continue;
    people[id] = { ...people[id], ...clean, fromMonth: month, updatedAt: at };
    changed++;
  }
  return { master: { v: 1, people }, changed };
}

/** What the master says for `month`: only details from that month or earlier. */
export function masterFor(master: SalaryMaster | null, month: string): Map<string, Partial<CarryForward>> {
  const out = new Map<string, Partial<CarryForward>>();
  for (const [id, p] of Object.entries(master?.people ?? {})) {
    if (p.fromMonth > month) continue;
    const { fromMonth: _f, updatedAt: _u, ...rest } = p;
    out.set(id, rest);
  }
  return out;
}

/** The standing details of a month's rows (for the master, after a month is finalised). */
export function standingOf(rows: DraftRow[]): Map<string, Partial<CarryForward>> {
  return new Map(
    rows
      .filter((r) => !r.skip)
      .map((r) => [r.employeeId, { fixedPay: r.fixedPay, pfMonthly: r.pfMonthly, tds: r.tds, noPf: !!r.noPf }]),
  );
}

/** A fresh row for someone, carrying fixed pay, PF and TDS forward from last month. */
export function newRow(month: string, ref: PayrollEmployeeRef, previous?: CarryForward): DraftRow {
  const kind: PayKind = ref.employmentType ?? 'full-time';
  return {
    employeeId: ref.employeeId,
    employeeCode: ref.employeeCode,
    name: ref.displayName,
    email: ref.email,
    department: ref.department,
    designation: ref.designation ?? '',
    kind,
    skip: false,
    fixedPay: previous?.fixedPay ?? 0,
    lopDays: 0,
    notEmployedDays: notEmployedDays(month, ref.joiningDate, ref.exitDate),
    incentive: 0,
    additional: 0,
    additionalType: '',
    referral: 0,
    pfMonthly: kind === 'intern' ? 0 : (previous?.pfMonthly ?? 0),
    tds: kind === 'intern' ? 0 : (previous?.tds ?? 0),
    ...(kind !== 'intern' && previous?.noPf ? { noPf: true } : {}),
    assetDeduction: 0,
    advance: 0,
    note: '',
  };
}

export function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * Fixed salary, PF and TDS from an uploaded payroll file, for a month with no
 * earlier prepared sheet: gross pay is scaled back up for that month's LOP.
 * HR should check them — a file's gross can include one-off amounts.
 */
export function carryFromRegister(
  headers: string[],
  rows: string[][],
  directory: PayrollEmployeeRef[],
): Map<string, CarryForward> {
  const cols = detectColumns(headers, rows);
  const match = buildMatcher(directory);
  const find = (re: RegExp, not?: RegExp) => headers.findIndex((h) => re.test(h.trim()) && !(not && not.test(h)));
  const fixed = find(/^fixed\s*(salary|pay)/i);
  const payDays = find(/^(pay|paid|payable)\s*days$/i);
  const lop = find(/^lop(\s*days)?$|loss\s*of\s*pay/i);
  const dimCol = find(/^days\s*in\s*(the\s*)?month$/i);
  const pfMonthlyCol = find(PF_MONTHLY_HEADER);
  const pfFlag = find(PF_FLAG_HEADER);
  const pfEe = find(/\bpf\b|provident/i, /employer|applicable|includ|enrol|opt|monthly|total|amount/i);
  const pfEr = find(/(\bpf\b|provident).*employer|employer.*(\bpf\b|provident)/i);
  const tds = find(/^tds$|\btds\b|income\s*tax/i, /top-?up/i);
  const num = (row: string[], i: number) => (i >= 0 ? (parseAmount(row[i] ?? '') ?? 0) : 0);

  const out = new Map<string, CarryForward>();
  for (const row of rows) {
    const ref = match(row, cols);
    if (!ref) continue;
    const intern = ref.employmentType === 'intern';
    let pay: number;
    if (fixed >= 0) pay = num(row, fixed);
    else {
      // Interns' agreed amount is what they receive; everyone else's is gross.
      const base = num(row, intern && cols.net >= 0 ? cols.net : cols.gross);
      const paid = num(row, payDays);
      const unpaid = num(row, lop);
      pay = paid > 0 && unpaid > 0 ? Math.round((base * (paid + unpaid)) / paid) : base;
    }
    // A file has this month's PF (after LOP); scale it back up to a full month.
    let pfMonthly = num(row, pfMonthlyCol);
    if (pfMonthlyCol < 0) {
      const pfPaid = num(row, pfEe) + num(row, pfEr);
      const paid = num(row, payDays);
      const full = dimCol >= 0 ? num(row, dimCol) : paid + num(row, lop);
      pfMonthly = paid > 0 && full > paid ? Math.round((pfPaid * full) / paid) : pfPaid;
    }
    const flag = pfFlag >= 0 ? parseYesNo(row[pfFlag] ?? '') : null;
    out.set(ref.employeeId, {
      fixedPay: Math.max(0, pay),
      pfMonthly: intern ? 0 : pfMonthly,
      tds: intern ? 0 : num(row, tds),
      ...(!intern && flag === false ? { noPf: true } : {}),
    });
  }
  return out;
}

// ─── The finished sheet ──────────────────────────────────────────────────────
// Header names are chosen so the payslip reader (csv.ts) sorts each column
// correctly: earnings, deductions (PF/TDS/deduction/advance), and info-only
// amounts (fixed salary, PF employer, invoice).

export const SHEET_HEADERS = [
  'Employee ID',
  'Employee Name',
  'Email',
  'Department',
  'Designation',
  'Employment Type',
  'Fixed Salary',
  'Days in Month',
  'LOP Days',
  'Paid Days',
  'Prorated Salary',
  'Incentive',
  'Additional Amount',
  'Additional Type',
  'Referral Bonus',
  'Intern Invoice Top-up',
  'Gross Pay',
  'PF Employee',
  'PF Employer',
  'TDS',
  'Asset Deduction',
  'Advance Salary',
  'Total Deductions',
  'Net Pay',
  'Invoice Amount',
  'Note',
] as const;

const KIND_LABEL: Record<PayKind, string> = { 'full-time': 'Full-time', intern: 'Intern', contractor: 'Contractor' };

export function sheetRow(row: DraftRow, month: string): string[] {
  const r = computeRow(row, month);
  const n = (v: number) => String(round(v));
  const intern = row.kind === 'intern';
  return [
    row.employeeCode ?? '',
    row.name,
    row.email,
    row.department,
    row.designation,
    KIND_LABEL[row.kind],
    n(row.fixedPay),
    String(r.daysInMonth),
    String(row.lopDays),
    String(r.paidDays),
    n(r.prorated),
    n(row.incentive),
    n(row.additional),
    row.additional ? row.additionalType || 'Additional' : '',
    n(row.referral),
    intern ? n(r.topUp) : '',
    n(r.gross),
    intern ? '' : n(r.pfEmployee),
    intern ? '' : n(r.pfEmployer),
    n(r.tds),
    n(row.assetDeduction),
    n(row.advance),
    n(r.totalDeductions),
    n(r.net),
    intern && r.invoice !== null ? n(r.invoice) : '',
    row.note,
  ];
}

export function draftToSheet(draft: PayrollDraft, kinds?: PayKind[]): { headers: string[]; rows: string[][] } {
  const rows = draft.rows
    .filter((r) => !r.skip && (!kinds || kinds.includes(r.kind)))
    .map((r) => sheetRow(r, draft.month));
  return { headers: [...SHEET_HEADERS], rows };
}

// ─── HR's own sheet: import into the table, or download a template ───────────

type ImportField = Exclude<keyof DraftRow, 'employeeId' | 'employeeCode' | 'name' | 'email' | 'department' | 'designation' | 'kind' | 'skip' | 'notEmployedDays' | 'noPf'>;

/** Monthly PF (employee + company together): "PF", "PF Monthly", "Monthly PF", "PF Amount", "Total PF"… */
const PF_MONTHLY_HEADER = /^(monthly\s*pf|total\s*pf|pf(\s*(monthly|amount|total|per\s*month|\/\s*month))?(\s*\(.*\))?|provident\s*fund)$/i;
const PF_FLAG_HEADER = /^pf\s*(applicable|included|enrolled|opted\s*in|deducted)\??$|^(has|include|includes)\s*pf\??$/i;

function parseYesNo(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (/^(y|yes|true|1|on)$/.test(v)) return true;
  if (/^(n|no|false|0|off)$/.test(v)) return false;
  return null;
}

/** Columns HR's sheet may have, and which field each fills. First match wins. */
const IMPORT_FIELDS: { field: ImportField; label: string; re: RegExp; not?: RegExp }[] = [
  {
    field: 'fixedPay',
    label: 'Fixed salary',
    re: /^fixed\s*(monthly\s*)?(salary|pay)|^(monthly\s*)?(gross\s*)?(salary|stipend)$|^gross(\s*(salary|pay))?$|^monthly\s*(pay|gross)$/i,
  },
  { field: 'lopDays', label: 'LOP days', re: /^lop(\s*days)?$|loss\s*of\s*pay|unpaid\s*(leave|days)/i },
  { field: 'incentive', label: 'Incentive', re: /incentive/i },
  { field: 'additional', label: 'Additional amount', re: /^additional(\s*amount)?$|^bonus$|^reimbursement$/i },
  { field: 'additionalType', label: 'Additional type', re: /additional\s*type|payment\s*type|type\s*of\s*(payment|additional)/i },
  { field: 'referral', label: 'Referral bonus', re: /referral/i },
  { field: 'pfMonthly', label: 'PF per month', re: PF_MONTHLY_HEADER },
  { field: 'tds', label: 'TDS', re: /^tds$|\btds\b|income\s*tax/i, not: /top-?up|gross/i },
  { field: 'assetDeduction', label: 'Asset deduction', re: /asset/i },
  { field: 'advance', label: 'Advance salary', re: /advance/i },
  { field: 'note', label: 'Note', re: /^(note|notes|remarks?|comments?)$/i },
];
const TEXT_FIELDS = new Set<ImportField>(['additionalType', 'note']);

/**
 * Fills the month's table from HR's sheet. People are matched by Employee ID,
 * email or name; only cells with a value change anything. A sheet with paid
 * (working) days but no LOP column gives LOP = days in month − paid days.
 */
export function importSheet(draft: PayrollDraft, headers: string[], csvRows: string[][], directory: PayrollEmployeeRef[]) {
  const cols = detectColumns(headers, csvRows);
  const match = buildMatcher(directory);
  const used = new Set<number>([cols.id, cols.name, cols.email, cols.department, cols.designation]);
  const found: { field: ImportField; label: string; col: number }[] = [];
  for (const f of IMPORT_FIELDS) {
    const col = headers.findIndex((h, i) => !used.has(i) && f.re.test(h.trim()) && !(f.not && f.not.test(h)));
    if (col >= 0) {
      used.add(col);
      found.push({ ...f, col });
    }
  }
  // No monthly PF column, but the two halves: their sum is the monthly PF.
  const pfHalves = found.some((f) => f.field === 'pfMonthly')
    ? []
    : [
        headers.findIndex((h, i) => !used.has(i) && /(\bpf\b|provident).*employee|employee.*(\bpf\b|provident)/i.test(h) && !/employer/i.test(h)),
        headers.findIndex((h, i) => !used.has(i) && /(\bpf\b|provident).*employer|employer.*(\bpf\b|provident)/i.test(h)),
      ].filter((i) => i >= 0);
  pfHalves.forEach((i) => used.add(i));
  // "PF Applicable: Yes / No" switches PF on or off for that person.
  const pfFlagCol = headers.findIndex((h, i) => !used.has(i) && PF_FLAG_HEADER.test(h.trim()));
  const paidDaysCol = found.some((f) => f.field === 'lopDays')
    ? -1
    : headers.findIndex((h) => /^(paid|pay|payable|working)\s*days$/i.test(h.trim()));

  const byId = new Map(draft.rows.map((r) => [r.employeeId, r]));
  const changes = new Map<string, Partial<DraftRow>>();
  const unmatched: string[] = [];
  const notOnPayroll: string[] = [];
  csvRows.forEach((row, i) => {
    const label = row[cols.name] || row[cols.id] || row[cols.email] || `Row ${i + 2}`;
    const ref = match(row, cols);
    if (!ref) return void unmatched.push(label);
    const current = byId.get(ref.employeeId);
    if (!current) return void notOnPayroll.push(ref.displayName);
    const patch: Partial<DraftRow> = {};
    for (const f of found) {
      const raw = (row[f.col] ?? '').trim();
      if (!raw) continue;
      if (TEXT_FIELDS.has(f.field)) {
        (patch as Record<string, unknown>)[f.field] = raw.slice(0, f.field === 'note' ? 120 : 40);
      } else {
        const n = parseAmount(raw);
        if (n === null || n < 0) continue;
        if ((f.field === 'pfMonthly' || f.field === 'tds') && current.kind === 'intern') continue;
        (patch as Record<string, unknown>)[f.field] = f.field === 'lopDays' ? Math.min(n, daysInMonth(draft.month)) : Math.round(n);
      }
    }
    if (pfHalves.length && current.kind !== 'intern') {
      const parts = pfHalves.map((i) => parseAmount((row[i] ?? '').trim()));
      if (parts.some((v) => v !== null)) patch.pfMonthly = Math.round(parts.reduce<number>((a, v) => a + (v ?? 0), 0));
    }
    if (pfFlagCol >= 0 && current.kind !== 'intern') {
      const flag = parseYesNo(row[pfFlagCol] ?? '');
      if (flag !== null) patch.noPf = !flag;
    }
    if (paidDaysCol >= 0) {
      const paid = parseAmount(row[paidDaysCol] ?? '');
      if (paid !== null) patch.lopDays = Math.max(0, daysInMonth(draft.month) - current.notEmployedDays - paid);
    }
    if (Object.keys(patch).length) changes.set(ref.employeeId, { ...(changes.get(ref.employeeId) ?? {}), ...patch });
  });

  const rows = draft.rows.map((r) => (changes.has(r.employeeId) ? { ...r, ...changes.get(r.employeeId) } : r));
  const labels = found.map((f) => f.label);
  if (pfHalves.length) labels.push('PF (employee + employer → per month)');
  if (pfFlagCol >= 0) labels.push('PF applicable');
  if (paidDaysCol >= 0) labels.push('Paid days → LOP');
  // Fixed salary, PF and TDS from the sheet also go into the salary master, for the months after.
  const standing = new Map<string, Partial<CarryForward>>();
  for (const [id, patch] of changes) {
    const keep = Object.fromEntries(Object.entries(patch).filter(([k]) => (STANDING_FIELDS as readonly string[]).includes(k)));
    if (Object.keys(keep).length) standing.set(id, keep);
  }
  return { rows, updated: changes.size, columns: labels, unmatched, notOnPayroll, standing };
}

export const TEMPLATE_HEADERS = [
  'Employee ID',
  'Employee Name',
  'Email',
  'Department',
  'Employment Type',
  'Fixed Salary',
  'LOP Days',
  'Incentive',
  'Additional Amount',
  'Additional Type',
  'Referral Bonus',
  'PF Applicable',
  'PF Monthly',
  'TDS',
  'Asset Deduction',
  'Advance Salary',
  'Note',
];

/** The month's table as a sheet HR can fill in and import back. */
export function draftTemplate(draft: PayrollDraft): { headers: string[]; rows: string[][] } {
  const n = (v: number) => (v ? String(v) : '');
  return {
    headers: TEMPLATE_HEADERS,
    rows: draft.rows
      .filter((r) => !r.skip)
      .map((r) => [
        r.employeeCode ?? '',
        r.name,
        r.email,
        r.department,
        KIND_LABEL[r.kind],
        n(r.fixedPay),
        n(r.lopDays),
        n(r.incentive),
        n(r.additional),
        r.additionalType,
        n(r.referral),
        r.kind === 'intern' ? '' : r.noPf ? 'No' : 'Yes',
        r.kind === 'intern' ? '' : n(r.pfMonthly),
        r.kind === 'intern' ? '' : n(r.tds),
        n(r.assetDeduction),
        n(r.advance),
        r.note,
      ]),
  };
}
