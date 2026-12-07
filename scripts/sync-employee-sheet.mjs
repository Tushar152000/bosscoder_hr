/**
 * Full sync: write every employee in hr_employees to the founders' employee sheet.
 * Run once to backfill; after that the dashboard keeps rows current on every
 * create / edit (src/lib/sheets/employee-sheet.ts).
 *
 * Columns A–J (Emp ID, Name, Email, Phone, Designation, Department, Company,
 * Charter, Payroll Run Company, Joining Date) come from the database; a G–I value
 * the database doesn't have keeps what's in the cell. Emp ID is the Razorpay
 * payroll ID, or the dashboard one (HR001…). The sheet is rewritten oldest joiner
 * first (same day: by name); rows that match no employee are kept at the bottom.
 *
 * The sheet must be shared (Editor) with the service account's client_email.
 *
 * Run:
 *   node --env-file=.env.local scripts/sync-employee-sheet.mjs --dry-run
 *   node --env-file=.env.local scripts/sync-employee-sheet.mjs
 */

import crypto from 'crypto';
import admin from 'firebase-admin';

const DRY_RUN = process.argv.includes('--dry-run');
const SHEET_ID = process.env.EMPLOYEE_SHEET_ID?.trim() || '1EwuEBQniECgN_jBLKFE_ez9RH7ngoYPk6kVbonb_qpM';
const API = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.error('❌  FIREBASE_SERVICE_ACCOUNT not set'); process.exit(1); }
const sa = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
admin.initializeApp({ credential: admin.credential.cert({ ...sa, privateKey: sa.private_key.replace(/\\n/g, '\n') }) });

async function token() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key.replace(/\\n/g, '\n')).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const json = await res.json();
  if (!json.access_token) throw new Error(`token: ${JSON.stringify(json)}`);
  return json.access_token;
}

const auth = { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' };
async function sheets(path, init = {}) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...auth, ...init.headers } });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 403) console.error(`❌  No access. Share the sheet with ${sa.client_email} as Editor.`);
    throw new Error(`${res.status} ${text.slice(0, 300)}`);
  }
  return res.json();
}

const meta = await sheets('?fields=sheets.properties(sheetId,title,index)');
const first = meta.sheets.find((s) => s.properties.sheetId === 0) ?? meta.sheets[0];
const tab = `'${first.properties.title.replace(/'/g, "''")}'`;

const existing = (await sheets(`/values/${encodeURIComponent(`${tab}!A2:J`)}`)).values ?? [];
const byId = new Map();
const byEmail = new Map();
existing.forEach((r, i) => {
  if (r[0]?.trim()) byId.set(r[0].trim(), i);
  const em = r[2]?.trim().toLowerCase();
  if (em) byEmail.set(em, [...(byEmail.get(em) ?? []), i]);
});

/** "YYYY-MM-DD" in India time. */
const ymd = (ts) => (ts?.toDate ? new Date(ts.toDate().getTime() + 330 * 60_000).toISOString().slice(0, 10) : '');

const snap = await admin.firestore().collection('hr_employees').get();
const claimed = new Set();
const out = [];
for (const d of snap.docs) {
  const e = d.data();
  // Same email can be on two records (duplicates): prefer the row already showing
  // this record's ID, then any unclaimed row with the email, then an ID match.
  const sameEmail = (byEmail.get((e.email ?? '').trim().toLowerCase()) ?? []).filter((n) => !claimed.has(n));
  const idRow = [byId.get(e.employeeCode), byId.get(e.employeeId)].find((n) => n !== undefined && !claimed.has(n));
  const at = sameEmail.find((n) => n === idRow) ?? sameEmail[0] ?? idRow;
  if (at !== undefined) claimed.add(at);
  const cur = at !== undefined ? existing[at] ?? [] : [];
  out.push({
    joined: e.joiningDate?.toMillis?.() ?? Number.MAX_SAFE_INTEGER,
    name: e.displayName ?? '',
    row: [
      e.employeeCode || e.employeeId, e.displayName ?? '', e.email ?? '', e.phone ?? '', e.designation ?? '', e.department ?? '',
      e.company ?? cur[6] ?? '', e.charter ?? cur[7] ?? '', e.payrollCompany ?? cur[8] ?? '', ymd(e.joiningDate),
    ],
  });
}
// Oldest joiner first; same day → by name.
out.sort((a, b) => a.joined - b.joined || a.name.localeCompare(b.name));
// Rows that match no employee (typed in by hand) are kept, after everyone else.
const orphans = existing.filter((r, i) => !claimed.has(i) && r.some((c) => c?.trim()));
const rows = [...out.map((o) => o.row), ...orphans];

console.log(`Sheet tab: ${first.properties.title} — ${existing.length} existing row(s)`);
console.log(`Employees: ${snap.size} — writing ${rows.length} row(s) in joining-date order`);
if (orphans.length) console.log(`ℹ️  ${orphans.length} sheet row(s) match no employee (kept at the bottom)`);
if (DRY_RUN) {
  out.slice(0, 3).concat(out.slice(-2)).forEach((o) => console.log('  ', o.row[9], o.row[0], o.row[1]));
  console.log('Dry run — nothing written.');
  process.exit(0);
}

const data = [
  { range: `${tab}!J1`, values: [['Joining Date']] },
  { range: `${tab}!A2:J${rows.length + 1}`, values: rows },
];
await sheets('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
if (existing.length > rows.length) {
  await sheets(`/values/${encodeURIComponent(`${tab}!A${rows.length + 2}:J${existing.length + 1}`)}:clear`, { method: 'POST', body: '{}' });
}
console.log(`✓ Synced ${snap.size} employee(s)`);
process.exit(0);
