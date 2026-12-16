import 'server-only';
import crypto from 'crypto';
import type { EmployeePublic } from '@/types/employee';

/** What the sheet needs from an employee record. */
export type SheetEmployee = Pick<
  EmployeePublic,
  | 'employeeId' | 'employeeCode' | 'displayName' | 'email' | 'phone' | 'designation' | 'department'
  | 'company' | 'charter' | 'payrollCompany' | 'joiningDate'
>;

/**
 * Keeps the founders' "BossCoder + BST employees" Google Sheet in step with the
 * HR dashboard: every create / edit / onboarding save upserts that employee's row.
 *
 * Sheet columns (row 1 is the header):
 *   A Emp ID | B Name | C Email | D Phone number | E Designation | F Department |
 *   G Company | H Charter | I Payroll Run Company | J Joining Date (YYYY-MM-DD)
 *
 * Rows are in joining-date order (scripts/sync-employee-sheet.mjs sorts them); a
 * new hire is appended, which keeps that order.
 *
 * The dashboard overwrites A–F. G–I are written from the dashboard too, but a
 * value the dashboard doesn't have yet leaves what's in the cell.
 *
 * Emp ID is the Razorpay payroll ID, or a dashboard one (HR001…) for someone
 * without it; a record with neither shows its internal ID.
 * A row is found by Emp ID, or failing that by email (column C), so a row typed
 * in by hand gets claimed rather than duplicated.
 *
 * Auth: the Firebase service account (FIREBASE_SERVICE_ACCOUNT). The sheet must be
 * shared with that account's client_email as Editor.
 *
 *   EMPLOYEE_SHEET_ID   Spreadsheet ID. Defaults to the founders' sheet; "off" disables.
 *
 * Failures are logged, never thrown: the sheet being unreachable must not stop
 * HR from saving an employee.
 */

const DEFAULT_SHEET_ID = '1EwuEBQniECgN_jBLKFE_ez9RH7ngoYPk6kVbonb_qpM';
const TIMEOUT_MS = 8000;
const API = 'https://sheets.googleapis.com/v4/spreadsheets';

function sheetId(): string | null {
  const v = process.env.EMPLOYEE_SHEET_ID?.trim();
  if (v === 'off') return null;
  return v || DEFAULT_SHEET_ID;
}

let cachedToken: { value: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  const sa = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = crypto
    .sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key.replace(/\\n/g, '\n'))
    .toString('base64url');
  const res = await call('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, expires: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

async function call(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function sheets(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken();
  return call(`${API}/${sheetId()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
  });
}

/** The first tab (gid 0): its title quoted for A1 notation, and its numeric id. */
let cachedTab: { a1: string; id: number } | null = null;
async function firstTab(): Promise<{ a1: string; id: number }> {
  if (cachedTab) return cachedTab;
  const res = await sheets('?fields=sheets.properties(sheetId,title,index)');
  const { sheets: tabs } = (await res.json()) as {
    sheets: { properties: { sheetId: number; title: string; index: number } }[];
  };
  const first = tabs.find((t) => t.properties.sheetId === 0) ?? tabs.sort((a, b) => a.properties.index - b.properties.index)[0];
  cachedTab = { a1: `'${first.properties.title.replace(/'/g, "''")}'`, id: first.properties.sheetId };
  return cachedTab;
}
async function tab(): Promise<string> {
  return (await firstTab()).a1;
}

/** "YYYY-MM-DD" in India time. */
function ymd(d: Date): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** A–J for this employee; G–I fall back to `current` (the row's cells now). */
function rowFor(e: SheetEmployee, current: string[] = []): string[] {
  return [
    e.employeeCode ?? e.employeeId, e.displayName, e.email, e.phone ?? '', e.designation ?? '', e.department ?? '',
    e.company ?? current[6] ?? '', e.charter ?? current[7] ?? '', e.payrollCompany ?? current[8] ?? '',
    ymd(e.joiningDate),
  ];
}

/** Insert or update one employee's row (columns A–J). Never throws. */
export async function syncEmployeeToSheet(employee: SheetEmployee): Promise<void> {
  if (!sheetId()) return;
  try {
    const t = await tab();
    const res = await sheets(`/values/${encodeURIComponent(`${t}!A2:J`)}?majorDimension=ROWS`);
    const rows = ((await res.json()) as { values?: string[][] }).values ?? [];
    const email = employee.email.trim().toLowerCase();
    const ids = new Set([employee.employeeCode, employee.employeeId].filter(Boolean));
    // ID first (the same email can be on two records); then email, for a row typed by hand.
    let idx = rows.findIndex((r) => ids.has((r[0] ?? '').trim()));
    if (idx < 0) idx = rows.findIndex((r) => (r[2] ?? '').trim().toLowerCase() === email);

    if (idx >= 0) {
      const range = `${t}!A${idx + 2}:J${idx + 2}`;
      const body = JSON.stringify({ values: [rowFor(employee, rows[idx])] });
      await sheets(`/values/${encodeURIComponent(range)}?valueInputOption=RAW`, { method: 'PUT', body });
    } else {
      await sheets(
        `/values/${encodeURIComponent(`${t}!A:J`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        { method: 'POST', body: JSON.stringify({ values: [rowFor(employee)] }) },
      );
    }
  } catch (e) {
    console.error('[employee-sheet] sync failed for', employee.employeeId, e instanceof Error ? e.message : e);
  }
}

/**
 * Remove an employee's row (they were deleted from the dashboard). Found by Emp ID
 * (payroll ID or internal ID), else by email. Never throws.
 */
export async function removeEmployeeFromSheet(employee: Pick<SheetEmployee, 'employeeId' | 'employeeCode' | 'email'>): Promise<void> {
  if (!sheetId()) return;
  try {
    const { a1, id } = await firstTab();
    const res = await sheets(`/values/${encodeURIComponent(`${a1}!A2:C`)}?majorDimension=ROWS`);
    const rows = ((await res.json()) as { values?: string[][] }).values ?? [];
    const ids = new Set([employee.employeeCode, employee.employeeId].filter(Boolean));
    let idx = rows.findIndex((r) => ids.has((r[0] ?? '').trim()));
    if (idx < 0) {
      const email = employee.email.trim().toLowerCase();
      // Only by email when exactly one row has it (the same email can be on two records).
      const matches = rows.flatMap((r, i) => ((r[2] ?? '').trim().toLowerCase() === email ? [i] : []));
      if (matches.length === 1) idx = matches[0];
    }
    if (idx < 0) return;
    const row = idx + 1; // 0-based sheet row: header is row 0, data starts at 1
    await sheets(':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: [{ deleteDimension: { range: { sheetId: id, dimension: 'ROWS', startIndex: row, endIndex: row + 1 } } }],
      }),
    });
  } catch (e) {
    console.error('[employee-sheet] remove failed for', employee.employeeId, e instanceof Error ? e.message : e);
  }
}
