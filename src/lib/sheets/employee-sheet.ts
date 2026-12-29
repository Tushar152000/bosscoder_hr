import 'server-only';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { leaveDates } from '@/lib/leave-days';
import { isValidMobile } from '@/lib/phone';
import { HALF_DAY_LEAVE_TYPES, type LeaveRequest } from '@/types/attendance';
import type { EmployeeStored } from '@/types/employee';
import { buildWorkbook, rosterRequests, workbookRequests, type Cell, type WorkbookData, type WorkbookEmployee, type WorkbookState } from './employee-workbook';

/**
 * Keeps the founders' "Bosscoder + BST Employee Data" Google Sheet in step with the
 * HR portal. Every create / edit / exit rewrites the workbook from hr_employees, and
 * so does the morning cron (it refreshes who is on leave). What each tab holds, and
 * the few cells people may type in, is described in employee-workbook.ts.
 *
 * Auth: the Firebase service account (FIREBASE_SERVICE_ACCOUNT). The sheet must be
 * shared with that account's client_email as Editor.
 *
 *   EMPLOYEE_SHEET_ID   Spreadsheet ID. Defaults to the founders' sheet; "off" disables.
 */

const DEFAULT_SHEET_ID = '1EwuEBQniECgN_jBLKFE_ez9RH7ngoYPk6kVbonb_qpM';
const TIMEOUT_MS = 15_000;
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

/** "YYYY-MM-DD" in India time; null for a missing date (stored records can lack one). */
function ymd(ts: FirebaseFirestore.Timestamp | null | undefined): string | null {
  return ts?.toMillis?.() ? new Date(ts.toMillis() + 330 * 60_000).toISOString().slice(0, 10) : null;
}

async function loadPeople(today: string): Promise<WorkbookEmployee[]> {
  const [snap, leave, users] = await Promise.all([
    adminDb.collection(HR.employees).get(),
    adminDb.collection(HR.leaveRequests).where('toDate', '>=', today).get(),
    adminDb.collection(HR.users).select('displayName').get(),
  ]);
  // Whole days of approved leave only: half days and WFH are still working days.
  const away = new Set(
    leave.docs
      .map((d) => d.data() as LeaveRequest)
      .filter((r) => r.status === 'approved' && r.leaveType !== 'wfh' && !HALF_DAY_LEAVE_TYPES.has(r.leaveType) && leaveDates(r).includes(today))
      .map((r) => r.employeeId),
  );
  const userNames = new Map(users.docs.map((d) => [d.id, d.get('displayName') as string | undefined]));
  return snap.docs.map((d) => {
    const e = d.data() as EmployeeStored;
    return {
      employeeId: d.id,
      employeeCode: e.employeeCode ?? null,
      displayName: e.displayName ?? '',
      email: e.email ?? '',
      designation: e.designation ?? '',
      department: e.department ?? '',
      company: e.company ?? null,
      charter: e.charter ?? null,
      payrollCompany: e.payrollCompany ?? null,
      joiningDate: ymd(e.joiningDate),
      exitDate: ymd(e.exitDate),
      status: e.status,
      phone: e.phone ?? null,
      phoneOk: !!e.phone && isValidMobile(e.phone),
      onLeaveToday: away.has(d.id),
      updatedByName: userNames.get(e.updatedBy) ?? null,
    };
  });
}

/** Sheet1's id: it was the spreadsheet's first tab. */
const ROSTER_ID = 0;

type TabInfo = { title: string; sheetId: number; rowCount: number };

async function loadState(): Promise<{ tabs: TabInfo[]; roster: Cell[][]; state: WorkbookState | null }> {
  const meta = (await (await sheets('?fields=sheets.properties(sheetId,title,gridProperties.rowCount)')).json()) as {
    sheets: { properties: { sheetId: number; title: string; gridProperties: { rowCount: number } } }[];
  };
  const tabs = meta.sheets.map(({ properties: p }) => ({ title: p.title, sheetId: p.sheetId, rowCount: p.gridProperties.rowCount }));
  // Sheet1 (the original tab, id 0). Blank rows are kept: positions matter there.
  const first = tabs.find((t) => t.sheetId === ROSTER_ID);
  const roster = first
    ? ((await (await sheets(`/values/${encodeURIComponent(`'${first.title.replace(/'/g, "''")}'!A2:J`)}`)).json()) as { values?: Cell[][] }).values ?? []
    : [];
  if (!tabs.some((t) => t.title === 'Employees')) return { tabs, roster, state: null };

  const read = async (title: string, columns: string, required: number): Promise<Cell[][]> => {
    if (!tabs.some((t) => t.title === title)) return [];
    const range = encodeURIComponent(`'${title}'!A2:${columns}`);
    const res = await sheets(`/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    const { values = [] } = (await res.json()) as { values?: Cell[][] };
    return values.filter((r) => String(r[required] ?? '').trim()); // skips blank lines and the note at the bottom
  };
  const [employees, left, changes, toFix] = await Promise.all([
    read('Employees', 'L', 1), read('Left', 'L', 1), read('Changes', 'G', 3), read('To fix', 'E', 1),
  ]);
  return { tabs, roster, state: { employees, left, changes, toFix } };
}

/**
 * Rewrite the workbook and return what was written. Throws on failure.
 *   seed     starting rows, used only when the Employees tab doesn't exist yet
 *   dryRun   work everything out, write nothing
 */
export async function runEmployeeSheetSync(opts: { seed?: WorkbookState; dryRun?: boolean } = {}): Promise<WorkbookData | null> {
  if (!sheetId()) return null;
  const now = new Date();
  const today = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const { tabs, roster, state } = await loadState();
  const people = await loadPeople(today);
  // An empty read would move everyone to Left.
  if (!people.length) throw new Error('no employees read');

  const start = state ?? opts.seed ?? { employees: [], left: [], changes: [], toFix: [] };
  const data = buildWorkbook(people, start, { today, logChanges: !!state });
  const rosterTab = tabs.find((t) => t.sheetId === ROSTER_ID);
  const rosterChanges = rosterTab ? rosterRequests(people, roster, rosterTab) : [];
  if (opts.dryRun) {
    console.log(`Sheet1: ${rosterChanges.length} change(s)`, JSON.stringify(rosterChanges));
    return data;
  }
  await sheets(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [...workbookRequests(data, tabs), ...rosterChanges] }) });
  return data;
}

let queue: Promise<void> = Promise.resolve();

/**
 * Bring the sheet up to date with the portal. Never throws: the sheet being
 * unreachable must not stop HR from saving an employee. Runs one at a time, so a
 * slower earlier save can't overwrite a later one.
 */
export function syncEmployeeSheet(): Promise<void> {
  queue = queue.then(async () => {
    try {
      await runEmployeeSheetSync();
    } catch (e) {
      console.error('[employee-sheet] sync failed:', e instanceof Error ? e.message : e);
    }
  });
  return queue;
}
