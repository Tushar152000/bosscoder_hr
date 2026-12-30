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
import { computeTds, taxYearOf, type TdsBreakdown } from './tax';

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
  /**
   * Full-time: worked out each month (new tax regime) unless `tdsOverride` is set or they're on the
   * old regime — then this amount is used. Interns: 2% of the invoice, always worked out.
   */
  tds: number;
  /** 'old' = TDS is entered by hand (declarations aren't modelled). Absent = new regime. */
  taxRegime?: 'new' | 'old';
  /** HR typed (or imported) this month's TDS instead of the calculated one. Not carried forward. */
  tdsOverride?: boolean;
  /** Taxable salary paid, and TDS deducted, earlier in this tax year (from the salary master). */
  ytdSalary?: number;
  ytdTds?: number;
  /** Taxable one-off payments already made this month (Make payment), and their TDS. Not part of this month's pay. */
  offSalary?: number;
  offTds?: number;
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
  /** How TDS was worked out, when the dashboard calculated it. */
  tdsCalc: TdsBreakdown | null;
  totalDeductions: number;
  net: number;
  /** Interns only. */
  invoice: number | null;
}

/** Whether the dashboard works out this person's TDS (new regime, full-time, not typed in by HR). */
export function tdsIsCalculated(row: Pick<DraftRow, 'kind' | 'taxRegime' | 'tdsOverride'>): boolean {
  return row.kind === 'full-time' && row.taxRegime !== 'old' && !row.tdsOverride;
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
      tdsCalc: null,
      totalDeductions,
      net: gross - totalDeductions,
      invoice,
    };
  }

  const gross = prorated + row.incentive + row.additional + row.referral;
  const pf = pfFor(row, paidDays, dim);
  const reimb = isReimbursement(row.additionalType) ? row.additional : 0;
  const tdsCalc = tdsIsCalculated(row)
    ? computeTds({
        month,
        fixedPay: row.fixedPay,
        regularThisMonth: prorated,
        oneOffThisMonth: row.incentive + row.referral + (row.additional - reimb),
        salarySoFar: (row.ytdSalary ?? 0) + (row.offSalary ?? 0),
        tdsSoFar: (row.ytdTds ?? 0) + (row.offTds ?? 0),
      })
    : null;
  const tds = tdsCalc ? tdsCalc.tds : row.tds;
  const totalDeductions = pf.employee + tds + row.assetDeduction + row.advance;
  return {
    daysInMonth: dim,
    paidDays,
    prorated,
    topUp: 0,
    gross,
    pfTotal: pf.total,
    pfEmployee: pf.employee,
    pfEmployer: pf.employer,
    tds,
    tdsCalc,
    totalDeductions,
    net: gross - totalDeductions,
    invoice: null,
  };
}

/** What carries from one month to the next. */
/** What stays the same month to month — the salary master holds these. */
export type CarryForward = Pick<DraftRow, 'fixedPay' | 'pfMonthly' | 'tds' | 'noPf' | 'taxRegime'>;
export const STANDING_FIELDS = ['fixedPay', 'pfMonthly', 'tds', 'noPf', 'taxRegime'] as const;

/** Each person's running total for the tax year, so TDS can be spread over the months left. */
export interface TaxLedger {
  /** From HR's sheet: taxable salary paid and TDS deducted this tax year before month `before`. */
  opening?: { year: number; before: string; salary: number; tds: number };
  /** Months finalised in the dashboard: taxable salary paid and TDS deducted. */
  paid: Record<string, { salary: number; tds: number }>;
}

/** The salary master: each person's standing pay details, kept encrypted in the vault. */
export interface SalaryMaster {
  v: 1;
  /** `fromMonth`: the pay month these details came from — a sheet dropped on it, or it being finalised. */
  people: Record<string, Partial<CarryForward> & { fromMonth?: string; updatedAt: number; tax?: TaxLedger }>;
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
    if (people[id]?.fromMonth && people[id].fromMonth! > month) continue;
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
    if (!p.fromMonth || p.fromMonth > month) continue;
    const { fromMonth: _f, updatedAt: _u, tax: _t, ...rest } = p;
    out.set(id, rest);
  }
  return out;
}

/** Taxable salary paid and TDS deducted earlier in `month`'s tax year, before `month`. */
export function ytdFor(master: SalaryMaster | null, employeeId: string, month: string): { ytdSalary: number; ytdTds: number } {
  const ledger = master?.people[employeeId]?.tax;
  if (!ledger) return { ytdSalary: 0, ytdTds: 0 };
  const year = taxYearOf(month);
  const opening = ledger.opening && ledger.opening.year === year && ledger.opening.before <= month ? ledger.opening : null;
  const from = opening ? opening.before : `${year}-04`;
  let ytdSalary = opening?.salary ?? 0;
  let ytdTds = opening?.tds ?? 0;
  for (const [m, v] of Object.entries(ledger.paid ?? {})) {
    if (m >= from && m < month && taxYearOf(m) === year) {
      ytdSalary += v.salary;
      ytdTds += v.tds;
    }
  }
  return { ytdSalary, ytdTds };
}

/** HR's year-to-date figures from a sheet dropped on `month` (they cover the months before it). */
export function recordOpening(
  master: SalaryMaster,
  openings: Map<string, { salary?: number; tds?: number }>,
  month: string,
  at = Date.now(),
): { master: SalaryMaster; changed: number } {
  const people = { ...master.people };
  const year = taxYearOf(month);
  let changed = 0;
  for (const [id, o] of openings) {
    if (o.salary === undefined && o.tds === undefined) continue;
    const p = people[id] ?? { updatedAt: at };
    const prev = p.tax?.opening?.year === year ? p.tax.opening : undefined;
    const opening = { year, before: month, salary: o.salary ?? prev?.salary ?? 0, tds: o.tds ?? prev?.tds ?? 0 };
    people[id] = { ...p, tax: { paid: p.tax?.paid ?? {}, opening }, updatedAt: at };
    changed++;
  }
  return { master: { v: 1, people }, changed };
}

/** A finalised month's taxable salary and TDS, per full-time person, into the running totals. */
export function recordPaid(master: SalaryMaster, rows: DraftRow[], month: string, at = Date.now()): { master: SalaryMaster; changed: number } {
  const people = { ...master.people };
  let changed = 0;
  for (const row of rows) {
    if (row.skip || row.kind !== 'full-time') continue;
    const r = computeRow(row, month);
    const reimb = isReimbursement(row.additionalType) ? row.additional : 0;
    const p = people[row.employeeId] ?? { updatedAt: at };
    const paid = { ...(p.tax?.paid ?? {}), [month]: { salary: r.gross - reimb, tds: r.tds } };
    people[row.employeeId] = { ...p, tax: { ...p.tax, paid }, updatedAt: at };
    changed++;
  }
  return { master: { v: 1, people }, changed };
}

/** The standing details of a month's rows (for the master, after a month is finalised). */
export function standingOf(rows: DraftRow[]): Map<string, Partial<CarryForward>> {
  return new Map(
    rows
      .filter((r) => !r.skip)
      .map((r) => [
        r.employeeId,
        { fixedPay: r.fixedPay, pfMonthly: r.pfMonthly, tds: r.tds, noPf: !!r.noPf, taxRegime: r.taxRegime ?? 'new' },
      ]),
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
    ...(kind !== 'intern' && previous?.taxRegime === 'old' ? { taxRegime: 'old' as const } : {}),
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
  const tds = find(/^tds$|\btds\b|income\s*tax/i, /top-?up|ytd|year|so\s*far|regime/i);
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

type ImportField = Exclude<keyof DraftRow, 'employeeId' | 'employeeCode' | 'name' | 'email' | 'department' | 'designation' | 'kind' | 'skip' | 'notEmployedDays' | 'noPf' | 'taxRegime' | 'tdsOverride' | 'ytdSalary' | 'ytdTds' | 'offSalary' | 'offTds'>;

/** Monthly PF (employee + company together): "PF", "PF Monthly", "Monthly PF", "PF Amount", "Total PF"… */
const PF_MONTHLY_HEADER = /^(monthly\s*pf|total\s*pf|pf(\s*(monthly|amount|total|per\s*month|\/\s*month))?(\s*\(.*\))?|provident\s*fund)$/i;
const REGIME_HEADER = /^(income\s*)?tax\s*regime$|^regime$/i;
const YTD_SALARY_HEADER = /^(ytd|year[-\s]*to[-\s]*date)\s*(taxable\s*)?(salary|gross|income|pay)$|^(taxable\s*)?salary\s*paid\s*(so\s*far|this\s*year)$/i;
const YTD_TDS_HEADER = /^(ytd|year[-\s]*to[-\s]*date)\s*(tds|tax|income\s*tax)$|^tds\s*(deducted\s*)?(so\s*far|this\s*year)$/i;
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
  { field: 'tds', label: 'TDS', re: /^tds$|\btds\b|income\s*tax|tax\s*deducted\s*at\s*source/i, not: /top-?up|gross|ytd|year|so\s*far|regime/i },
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
  const regimeCol = headers.findIndex((h, i) => !used.has(i) && REGIME_HEADER.test(h.trim()));
  const ytdSalaryCol = headers.findIndex((h, i) => !used.has(i) && YTD_SALARY_HEADER.test(h.trim()));
  const ytdTdsCol = headers.findIndex((h, i) => !used.has(i) && YTD_TDS_HEADER.test(h.trim()));
  const openings = new Map<string, { salary?: number; tds?: number }>();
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
    if (regimeCol >= 0 && current.kind !== 'intern') {
      const v = (row[regimeCol] ?? '').trim().toLowerCase();
      if (/^old/.test(v)) patch.taxRegime = 'old';
      else if (/^new/.test(v)) patch.taxRegime = 'new';
    }
    // A TDS amount from the sheet (e.g. Razorpay's) replaces the calculated TDS for this month.
    if (patch.tds !== undefined && current.kind === 'full-time' && (patch.taxRegime ?? current.taxRegime) !== 'old') {
      patch.tdsOverride = true;
    }
    if (current.kind === 'full-time') {
      const o: { salary?: number; tds?: number } = {};
      const sal = ytdSalaryCol >= 0 ? parseAmount((row[ytdSalaryCol] ?? '').trim()) : null;
      const tdsSoFar = ytdTdsCol >= 0 ? parseAmount((row[ytdTdsCol] ?? '').trim()) : null;
      if (sal !== null && sal >= 0) o.salary = Math.round(sal);
      if (tdsSoFar !== null && tdsSoFar >= 0) o.tds = Math.round(tdsSoFar);
      if (o.salary !== undefined || o.tds !== undefined) {
        openings.set(ref.employeeId, { ...(openings.get(ref.employeeId) ?? {}), ...o });
        if (o.salary !== undefined) patch.ytdSalary = o.salary;
        if (o.tds !== undefined) patch.ytdTds = o.tds;
      }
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
  if (regimeCol >= 0) labels.push('Tax regime');
  if (ytdSalaryCol >= 0) labels.push('Salary paid this year');
  if (ytdTdsCol >= 0) labels.push('TDS deducted this year');
  if (paidDaysCol >= 0) labels.push('Paid days → LOP');
  // Fixed salary, PF and TDS from the sheet also go into the salary master, for the months after.
  const standing = new Map<string, Partial<CarryForward>>();
  for (const [id, patch] of changes) {
    const keep = Object.fromEntries(Object.entries(patch).filter(([k]) => (STANDING_FIELDS as readonly string[]).includes(k)));
    if (Object.keys(keep).length) standing.set(id, keep);
  }
  const tdsTyped = [...changes.values()].filter((p) => p.tdsOverride).length;
  return { rows, updated: changes.size, columns: labels, unmatched, notOnPayroll, standing, openings, tdsTyped };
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
  'Tax Regime',
  'TDS',
  'YTD Salary',
  'YTD TDS',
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
        r.kind === 'full-time' ? (r.taxRegime === 'old' ? 'Old' : 'New') : '',
        // Blank TDS = worked out by the dashboard; a number replaces it for the month.
        r.kind === 'intern' || tdsIsCalculated(r) ? '' : n(r.tds),
        r.kind === 'full-time' ? n(r.ytdSalary ?? 0) : '',
        r.kind === 'full-time' ? n(r.ytdTds ?? 0) : '',
        n(r.assetDeduction),
        n(r.advance),
        r.note,
      ]),
  };
}
