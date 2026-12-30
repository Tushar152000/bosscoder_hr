/**
 * Make payment: one-off payments outside the monthly payroll (a reimbursement on the 12th,
 * a bonus between two paydays…), like Razorpay's "Make payment".
 *
 * The dashboard records them and works out TDS; the money itself is sent from Razorpay.
 *
 * TDS by type of payment:
 *   Reimbursement, advance salary   none — paid in full (an advance is recovered later in Prepare payroll)
 *   Anything else, full-time        the extra income tax the payment causes this year, taken from it — at most
 *                                   the top tax rate; just above the tax-free limit the extra tax can exceed the
 *                                   payment itself, and Prepare payroll spreads the rest over the months left
 *   Anything else, intern           grossed up for 2% TDS, as in monthly payroll: they receive the amount entered
 *   Old regime / contractor / no fixed salary known   HR types the TDS
 *
 * Paid taxable amounts and their TDS count as "already paid this year" in Prepare payroll
 * (ytdWithPayments), so that month's TDS is right without entering them again.
 *
 * Runs in the browser only, like the rest of payroll.
 */
import { buildMatcher, detectColumns, parseAmount } from './csv';
import { INTERN_TDS_RATE, ytdFor, type DraftRow, type PayKind, type SalaryMaster } from './prepare';
import { STANDARD_DEDUCTION, annualTax, monthsLeftInTaxYear, taxYearOf } from './tax';
import type { PayrollEmployeeRef } from './types';

export const PAYMENT_TYPES = [
  { value: 'Reimbursement', hint: 'Expenses the person covered — no TDS' },
  { value: 'Bonus', hint: 'One-off reward — TDS applies' },
  { value: 'Incentive', hint: 'Sales or performance incentive — TDS applies' },
  { value: 'Arrears', hint: 'Pay owed from earlier months — TDS applies' },
  { value: 'Referral bonus', hint: 'Job-referral bonus — TDS applies' },
  { value: 'Allowance', hint: 'Travel, internet, food — TDS applies' },
  { value: 'Advance salary', hint: 'No TDS now — recover it in Prepare payroll' },
];

export interface Payment {
  id: string;
  employeeId: string;
  employeeCode: string | null;
  name: string;
  kind: PayKind;
  type: string;
  amount: number;
  /** YYYY-MM-DD, inside the month it's filed under. */
  date: string;
  note: string;
  /** TDS typed by HR; absent = worked out here. */
  tdsTyped?: number;
  /** Set once HR marks it paid; the figures are then fixed. */
  paid?: { gross: number; tds: number; net: number; at: number; by: string };
}

/** One month's payments, sealed as one box. */
export interface PaymentsMonth {
  v: 1;
  month: string;
  payments: Payment[];
}

export const isTaxed = (type: string) => !/reimb|advance|loan/i.test(type);

/** A type as HR wrote it → our name for it; anything else is kept as typed. */
export function paymentType(raw: string): string {
  const t = raw.trim().replace(/\s+/g, ' ');
  const known = PAYMENT_TYPES.find((p) => p.value.toLowerCase() === t.toLowerCase());
  if (known) return known.value;
  if (/^reimb/i.test(t)) return 'Reimbursement';
  if (/^(salary\s*)?advance$/i.test(t)) return 'Advance salary';
  if (/^(job\s*)?referral$/i.test(t)) return 'Referral bonus';
  return t.slice(0, 40);
}

/** What the TDS on someone's payment depends on. */
export interface PayContext {
  taxRegime: 'new' | 'old';
  fixedPay: number;
  /** Taxable salary for the month itself: as finalised, or as it stands in the month's draft. */
  monthSalary: number;
  /** Taxable salary paid this tax year before this month, one-off payments included. */
  ytdSalary: number;
}

export interface PaymentResult {
  gross: number;
  /** null: HR has to type it. */
  tds: number | null;
  net: number;
  /** Part of the extra tax is left for the monthly payroll. */
  capped?: boolean;
}

/** 30% top slab plus 4% cess. */
const MAX_TDS_RATE = 0.312;

function resultOf(p: Payment, ctx: PayContext | undefined, taxedBefore: number): PaymentResult {
  if (p.paid) return { gross: p.paid.gross, tds: p.paid.tds, net: p.paid.net };
  if (!isTaxed(p.type)) return { gross: p.amount, tds: 0, net: p.amount };
  if (p.kind === 'intern') {
    const gross = p.tdsTyped !== undefined ? p.amount + p.tdsTyped : Math.round(p.amount / (1 - INTERN_TDS_RATE));
    return { gross, tds: gross - p.amount, net: p.amount };
  }
  let tds = p.tdsTyped ?? null;
  let capped = false;
  if (tds === null && p.kind === 'full-time' && ctx && ctx.taxRegime !== 'old' && ctx.fixedPay > 0) {
    const year = ctx.ytdSalary + ctx.monthSalary + ctx.fixedPay * (monthsLeftInTaxYear(p.date.slice(0, 7)) - 1) + taxedBefore;
    const taxable = Math.max(0, year - STANDARD_DEDUCTION);
    const taxableWith = Math.max(0, year + p.amount - STANDARD_DEDUCTION);
    const extra = annualTax(taxableWith) - annualTax(taxable);
    tds = Math.min(extra, Math.round(p.amount * MAX_TDS_RATE));
    capped = tds < extra - 1;
  }
  return { gross: p.amount, tds, net: p.amount - (tds ?? 0), ...(capped ? { capped } : {}) };
}

/** Every payment's figures. A person's payments stack: each is taxed on top of the ones before it, paid ones first. */
export function computePayments(payments: Payment[], ctxOf: Map<string, PayContext>): Map<string, PaymentResult> {
  const out = new Map<string, PaymentResult>();
  const taxedSoFar = new Map<string, number>();
  for (const p of [...payments.filter((x) => x.paid), ...payments.filter((x) => !x.paid)]) {
    const before = taxedSoFar.get(p.employeeId) ?? 0;
    out.set(p.id, resultOf(p, ctxOf.get(p.employeeId), before));
    if (isTaxed(p.type)) taxedSoFar.set(p.employeeId, before + p.amount);
  }
  return out;
}

/** Fixes the figures of the given payments as paid. Skips any whose TDS isn't known, or that would pay nothing. */
export function markPaid(
  payments: Payment[],
  ids: Set<string>,
  ctxOf: Map<string, PayContext>,
  by: string,
  at = Date.now(),
): { payments: Payment[]; done: number } {
  const results = computePayments(payments, ctxOf);
  let done = 0;
  const next = payments.map((p) => {
    const r = results.get(p.id)!;
    if (!ids.has(p.id) || p.paid || r.tds === null || r.net <= 0) return p;
    done++;
    return { ...p, paid: { gross: r.gross, tds: r.tds, net: r.net, at, by } };
  });
  return { payments: next, done };
}

// ─── Link to monthly payroll ─────────────────────────────────────────────────

/** Pay months of `month`'s tax year, April up to and including `month`. */
export function taxMonthsUpTo(month: string): string[] {
  const year = taxYearOf(month);
  const all = Array.from({ length: 12 }, (_, i) => (i < 9 ? `${year}-${String(i + 4).padStart(2, '0')}` : `${year + 1}-0${i - 8}`));
  return all.filter((m) => m <= month);
}

/**
 * Salary and TDS paid earlier this tax year, with one-off payments counted in, and this month's
 * one-off payments kept apart. If HR gave year-to-date figures for a month, they already cover
 * everything before it, so earlier one-off payments aren't added again.
 */
export function ytdWithPayments(
  master: SalaryMaster | null,
  byMonth: Map<string, Payment[]>,
  employeeId: string,
  month: string,
): { ytdSalary: number; ytdTds: number; offSalary: number; offTds: number } {
  const out = { ...ytdFor(master, employeeId, month), offSalary: 0, offTds: 0 };
  const year = taxYearOf(month);
  const opening = master?.people[employeeId]?.tax?.opening;
  const from = opening && opening.year === year && opening.before <= month ? opening.before : `${year}-04`;
  for (const [m, payments] of byMonth) {
    if (m < from || m > month || taxYearOf(m) !== year) continue;
    for (const p of payments) {
      if (p.employeeId !== employeeId || !p.paid || p.kind === 'intern' || !isTaxed(p.type)) continue;
      if (m === month) {
        out.offSalary += p.paid.gross;
        out.offTds += p.paid.tds;
      } else {
        out.ytdSalary += p.paid.gross;
        out.ytdTds += p.paid.tds;
      }
    }
  }
  return out;
}

/** Tax details for everyone, from the salary master and the month's own draft (which wins). */
export function payContexts(
  directory: PayrollEmployeeRef[],
  master: SalaryMaster | null,
  draftRows: DraftRow[],
  regularPayOf: (row: DraftRow) => number,
  byMonth: Map<string, Payment[]>,
  month: string,
): Map<string, PayContext> {
  const drafts = new Map(draftRows.map((r) => [r.employeeId, r]));
  return new Map(
    directory.map((ref) => {
      const row = drafts.get(ref.employeeId);
      const m = master?.people[ref.employeeId];
      const fixedPay = row?.fixedPay || m?.fixedPay || 0;
      return [
        ref.employeeId,
        {
          taxRegime: row?.taxRegime ?? m?.taxRegime ?? 'new',
          fixedPay,
          monthSalary: m?.tax?.paid?.[month]?.salary ?? (row && !row.skip ? regularPayOf(row) : fixedPay),
          ytdSalary: ytdWithPayments(master, byMonth, ref.employeeId, month).ytdSalary,
        },
      ];
    }),
  );
}

// ─── HR's sheet ──────────────────────────────────────────────────────────────

export const PAYMENT_HEADERS = ['Employee ID', 'Employee Name', 'Email', 'Payment Type', 'Amount', 'TDS', 'Payment Date', 'Note'];

/** Everyone who can be paid, with the payment columns empty. Rows left without an amount are ignored on import. */
export function paymentTemplate(directory: PayrollEmployeeRef[]): { headers: string[]; rows: string[][] } {
  return {
    headers: PAYMENT_HEADERS,
    rows: directory
      .filter((r) => r.status !== 'left')
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .map((r) => [r.employeeCode ?? '', r.displayName, r.email, '', '', '', '', '']),
  };
}

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** 2027-01-12, 12/01/2027, 12-01-27, 12 Jan 2027, 12-Jan-27 → YYYY-MM-DD. Day comes before month. */
export function parseSheetDate(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  const dmy = s.match(/^(\d{1,2})[-/. ]+(\d{1,2}|[a-z]{3,9})[-/., ]+(\d{4}|\d{2})$/);
  let y: number, m: number, d: number;
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) {
    d = Number(dmy[1]);
    m = /^\d/.test(dmy[2]) ? Number(dmy[2]) : MONTH_NAMES.indexOf(dmy[2].slice(0, 3)) + 1;
    y = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
  } else return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
}

const samePayment = (a: Payment, b: Payment) =>
  a.employeeId === b.employeeId && a.type === b.type && a.amount === b.amount && a.date === b.date && a.note === b.note;

/**
 * Reads HR's sheet: one payment per row, and a person can have several. Rows with a problem are
 * listed and left out, never guessed at. A row identical to a payment already there is skipped,
 * so dropping the same file twice doesn't pay anyone twice.
 */
export function importPayments(
  headers: string[],
  rows: string[][],
  directory: PayrollEmployeeRef[],
  month: string,
  existing: Payment[],
  defaultDate: string,
  newId: () => string,
): { payments: Payment[]; problems: string[]; duplicates: number; missing: string[] } {
  const cols = detectColumns(headers, rows);
  const match = buildMatcher(directory);
  const find = (re: RegExp) => headers.findIndex((h) => re.test(h.trim()));
  const col = {
    type: find(/^(payment\s*)?type$|^type\s*of\s*payment$|^category$/i),
    amount: find(/^(payment\s*)?amount(\s*\(.*\))?$/i),
    tds: find(/^tds(\s*\(.*\))?$/i),
    date: find(/^(payment\s*|pay\s*)?date$/i),
    note: find(/^(notes?|remarks?|comments?|reason)$/i),
  };
  const missing = [
    ...(cols.id < 0 && cols.email < 0 && cols.name < 0 ? ['Employee ID'] : []),
    ...(col.type < 0 ? ['Payment Type'] : []),
    ...(col.amount < 0 ? ['Amount'] : []),
  ];
  const out: Payment[] = [];
  const problems: string[] = [];
  let duplicates = 0;
  if (missing.length) return { payments: out, problems, duplicates, missing };

  for (const row of rows) {
    const at = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
    if (!at(col.amount)) continue;
    const label = at(cols.name) || at(cols.id) || at(cols.email) || 'A row without a name';
    const ref = match(row, cols);
    if (!ref) { problems.push(`${label}: not in the employee directory`); continue; }
    const amount = parseAmount(at(col.amount));
    if (amount === null || Math.round(amount) <= 0) { problems.push(`${label}: amount “${at(col.amount)}” isn’t a valid amount`); continue; }
    if (!at(col.type)) { problems.push(`${label}: no payment type`); continue; }
    const date = at(col.date) ? parseSheetDate(at(col.date)) : defaultDate;
    if (!date) { problems.push(`${label}: date “${at(col.date)}” isn’t a valid date`); continue; }
    if (date.slice(0, 7) !== month) { problems.push(`${label}: ${date} is in a different month`); continue; }
    const tds = at(col.tds) ? parseAmount(at(col.tds)) : null;
    if (at(col.tds) && (tds === null || tds < 0)) { problems.push(`${label}: TDS “${at(col.tds)}” isn’t a valid amount`); continue; }
    const type = paymentType(at(col.type));
    const p: Payment = {
      id: newId(),
      employeeId: ref.employeeId,
      employeeCode: ref.employeeCode,
      name: ref.displayName,
      kind: ref.employmentType ?? 'full-time',
      type,
      amount: Math.round(amount),
      date,
      note: at(col.note).slice(0, 120),
      ...(tds !== null && isTaxed(type) ? { tdsTyped: Math.round(tds) } : {}),
    };
    if ([...existing, ...out].some((x) => samePayment(x, p))) { duplicates++; continue; }
    out.push(p);
  }
  return { payments: out, problems, duplicates, missing };
}

/** The list to pay from Razorpay, or to keep as a record. */
export function paymentsToSheet(payments: Payment[], results: Map<string, PaymentResult>): { headers: string[]; rows: string[][] } {
  return {
    headers: ['Employee ID', 'Employee Name', 'Payment Type', 'Payment Date', 'Gross Amount', 'TDS', 'Amount to Pay', 'Status', 'Note'],
    rows: payments.map((p) => {
      const r = results.get(p.id)!;
      return [
        p.employeeCode ?? '', p.name, p.type, p.date, String(r.gross),
        r.tds === null ? '' : String(r.tds), r.tds === null ? '' : String(r.net), p.paid ? 'Paid' : 'To pay', p.note,
      ];
    }),
  };
}
