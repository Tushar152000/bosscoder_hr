/**
 * Payroll CSV handling — runs in the browser only. The file is read, parsed
 * and encrypted on HR's machine; the server never sees it.
 *
 * Razorpay's column names vary by export, so columns are recognised by name
 * when the table is shown (not when uploaded): improving detection later
 * re-labels old months too.
 */
import type { PayrollEmployeeRef, PayslipRecord } from '@/lib/payroll/types';

/** What gets encrypted for one pay month. */
export interface PayrollPayload {
  v: 1;
  fileName: string;
  fileSha256: string;
  importedAt: string;
  headers: string[];
  rows: string[][];
}

// ─── Parsing ──────────────────────────────────────────────────────────────────

function detectDelimiter(text: string): string {
  const firstLines = text.split(/\r?\n/).slice(0, 10).join('\n');
  const counts = [',', ';', '\t'].map((d) => [d, firstLines.split(d).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

/** RFC 4180: quoted fields, doubled quotes, newlines inside quotes, CRLF, BOM. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const delim = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((f) => f.trim()));
}

const HEADER_HINT =
  /employee|emp\b|name|e-?mail|ctc|gross|net|basic|hra|salary|pay|deduction|department|designation|pf|tds|esi/i;

/**
 * Finds the header row (exports often start with a title or company line),
 * drops blank lines and "Total" rows, and pads every row to the header width.
 */
export function toTable(raw: string[][]): { headers: string[]; rows: string[][] } {
  const nonEmpty = raw.filter((r) => r.some((c) => c !== ''));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };

  let headerIdx = 0;
  let best = -1;
  nonEmpty.slice(0, 15).forEach((r, i) => {
    const score = r.filter((c) => HEADER_HINT.test(c)).length * 2 + r.filter((c) => c !== '').length / 10;
    if (score > best) {
      best = score;
      headerIdx = i;
    }
  });

  const headerRow = nonEmpty[headerIdx];
  let width = headerRow.length;
  while (width > 0 && headerRow[width - 1] === '') width--;
  const seen = new Map<string, number>();
  const headers = headerRow.slice(0, width).map((h, i) => {
    const base = h || `Column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });

  const rows = nonEmpty
    .slice(headerIdx + 1)
    .map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
    .filter((r) => {
      const first = r.find((c) => c !== '') ?? '';
      return !/^(grand\s*)?total\b/i.test(first);
    });
  return { headers, rows };
}

// ─── Columns ──────────────────────────────────────────────────────────────────

export interface PayrollColumns {
  id: number;
  name: number;
  email: number;
  department: number;
  designation: number;
  ctc: number;
  gross: number;
  net: number;
  deductions: number;
  /** Every column whose values are mostly amounts. */
  money: number[];
}

const PATTERNS: Record<Exclude<keyof PayrollColumns, 'money'>, RegExp> = {
  id: /^(employee|emp)\.?\s*(id|code|no\.?|number|#)$|^payroll\s*id$|^(employee\s*)?id$/i,
  name: /^(employee\s*|full\s*)?name$|^employee$/i,
  email: /e-?mail/i,
  department: /department|^dept/i,
  designation: /designation|job\s*title|^title$/i,
  ctc: /\bctc\b|cost\s*to\s*company/i,
  gross: /gross/i,
  net: /^net\b|net\s*(pay|salary|amount|payable)|take[\s-]*home|in[\s-]*hand/i,
  deductions: /total\s*deductions?|^deductions?$/i,
};

/** Columns that hold numbers but aren't money. */
const NOT_MONEY = /id\b|code|no\.?$|number|phone|mobile|account|a\/c|ifsc|pan|uan|aadhaar|esic?\s*no|days|date|year|month|lop|attendance|pincode/i;

export function parseAmount(s: string): number | null {
  if (!s) return null;
  let t = s.replace(/₹|rs\.?|inr/gi, '').replace(/[,\s]/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return neg ? -n : n;
}

export function detectColumns(headers: string[], rows: string[][]): PayrollColumns {
  const find = (re: RegExp) => headers.findIndex((h) => re.test(h.trim()));
  const cols = Object.fromEntries(
    (Object.keys(PATTERNS) as (keyof typeof PATTERNS)[]).map((k) => [k, find(PATTERNS[k])]),
  ) as Omit<PayrollColumns, 'money'>;

  const money = headers
    .map((h, i) => i)
    .filter((i) => {
      if (NOT_MONEY.test(headers[i]) || [cols.id, cols.name, cols.email, cols.department, cols.designation].includes(i)) {
        return false;
      }
      const values = rows.map((r) => r[i]).filter((v) => v !== '' && v !== '-');
      if (values.length === 0) return false;
      return values.filter((v) => parseAmount(v) !== null).length / values.length >= 0.8;
    });

  return { ...cols, money };
}

/** The amount to headline: net pay if present, else gross, else CTC, else the first money column. */
export function primaryAmountColumn(cols: PayrollColumns): number {
  for (const i of [cols.net, cols.gross, cols.ctc]) if (i >= 0) return i;
  return cols.money[0] ?? -1;
}

export function columnTotal(rows: string[][], i: number): number {
  if (i < 0) return 0;
  return rows.reduce((s, r) => s + (parseAmount(r[i]) ?? 0), 0);
}

// ─── Matching to the directory ────────────────────────────────────────────────

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const normCode = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');

export function buildMatcher(refs: PayrollEmployeeRef[]) {
  const byCode = new Map<string, PayrollEmployeeRef>();
  const byEmail = new Map<string, PayrollEmployeeRef>();
  const byName = new Map<string, PayrollEmployeeRef | null>();
  for (const r of refs) {
    if (r.employeeCode) byCode.set(normCode(r.employeeCode), r);
    byCode.set(normCode(r.employeeId), r);
    if (r.email) byEmail.set(norm(r.email), r);
    const n = norm(r.displayName);
    // Two people with the same name can't be matched by name.
    byName.set(n, byName.has(n) ? null : r);
  }
  return (row: string[], cols: PayrollColumns): PayrollEmployeeRef | null => {
    if (cols.id >= 0 && row[cols.id]) {
      const hit = byCode.get(normCode(row[cols.id]));
      if (hit) return hit;
    }
    if (cols.email >= 0 && row[cols.email]) {
      const hit = byEmail.get(norm(row[cols.email]));
      if (hit) return hit;
    }
    if (cols.name >= 0 && row[cols.name]) return byName.get(norm(row[cols.name])) ?? null;
    return null;
  };
}

// ─── Months ───────────────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Reads a pay month out of a file name like `Salary_Register_Mar_2026.csv` or `payroll-2026-03.csv`. */
export function monthFromFileName(name: string): string | null {
  const n = name.toLowerCase();
  const iso = n.match(/(20\d\d)[-_. ]?(0[1-9]|1[0-2])(?!\d)/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const named =
    n.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_. ']*(20\d\d)/) ??
    n.match(/(20\d\d)[-_. ]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/);
  if (named) {
    const [a, b] = named.slice(1, 3);
    const year = /^\d/.test(a) ? a : b;
    const mon = /^\d/.test(a) ? b : a;
    return `${year}-${String(MONTHS.indexOf(mon.slice(0, 3)) + 1).padStart(2, '0')}`;
  }
  return null;
}

/** Payroll is usually run for the month that's ending: before the 20th, assume last month. */
export function defaultPayMonth(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() - (now.getDate() < 20 ? 1 : 0), 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const formatINR = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);

/** Rebuilds a CSV for download (from the decrypted table, in the browser). */
export function toCsv(headers: string[], rows: string[][]): string {
  const cell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

// ─── Payslips ─────────────────────────────────────────────────────────────────

/** One person's row of a month, as stored (encrypted) in their payslip. */
export function payslipRecord(
  month: string,
  headers: string[],
  row: string[],
  cols: PayrollColumns,
  ref: PayrollEmployeeRef,
): PayslipRecord {
  const amount = (i: number) => (i >= 0 ? parseAmount(row[i] ?? '') : null);
  return {
    v: 1,
    month,
    employeeId: ref.employeeId,
    employeeCode: ref.employeeCode,
    name: ref.displayName,
    headers,
    values: headers.map((_, i) => row[i] ?? ''),
    money: cols.money,
    summary: { ctc: amount(cols.ctc), gross: amount(cols.gross), deductions: amount(cols.deductions), net: amount(cols.net) },
  };
}

const DEDUCTION = /\bpf\b|provident|tax|tds|deduction|\besic?\b|lwf|loan|advance|recovery|insurance|\bnps\b|lop/i;
/** Amounts shown for information, never added or subtracted: employer PF, an intern's invoice, the fixed salary. */
const INFO_AMOUNT = /employer|invoice\s*amount|fixed\s*(salary|pay)|\bctc\b/i;

/** Splits a payslip into earnings, deductions and plain details, for the breakdown view. */
export function payslipBreakdown(rec: PayslipRecord) {
  const cols = detectColumns(rec.headers, [rec.values]);
  const summaryCols = new Set([cols.ctc, cols.gross, cols.net, cols.deductions]);
  const hidden = new Set([cols.name, cols.email, cols.id]);
  const money = new Set(rec.money);
  const line = (i: number) => ({ label: rec.headers[i], value: parseAmount(rec.values[i]) ?? 0 });
  const earnings: { label: string; value: number }[] = [];
  const deductions: { label: string; value: number }[] = [];
  const details: { label: string; value: string }[] = [];
  rec.headers.forEach((h, i) => {
    if (hidden.has(i) || summaryCols.has(i) || !h.trim()) return;
    if (money.has(i)) {
      const { value } = line(i);
      if (!rec.values[i]?.trim() || value === 0) return; // not applicable / nothing this month
      if (INFO_AMOUNT.test(h)) details.push({ label: h, value: formatINR(value) });
      else (DEDUCTION.test(h) ? deductions : earnings).push(line(i));
    } else if (rec.values[i]?.trim()) details.push({ label: h, value: rec.values[i] });
  });
  return { earnings, deductions, details };
}

/** ₹92k, ₹1.1L, ₹2.4Cr — for axis ticks. */
export function compactINR(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (a >= 1e3) return `₹${Math.round(n / 1e3)}k`;
  return `₹${Math.round(n)}`;
}
