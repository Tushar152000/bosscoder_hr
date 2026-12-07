/**
 * Full sync: write every employee in hr_employees to the founders' employee sheet.
 * Run once to backfill; after that the dashboard keeps rows current on every
 * create / edit (src/lib/sheets/employee-sheet.ts).
 *
 * Columns A–I (Emp ID, Name, Email, Phone, Designation, Department, Company,
 * Charter, Payroll Run Company) come from the database; a G–I value the database
 * doesn't have leaves the cell as it is. Emp ID is the payroll ID (Razorpay), or
 * the internal ID for a record without one. Rows are matched by email, then Emp ID;
 * unmatched employees are appended, then the sheet is sorted by department, then name.
 * Rows in the sheet that match no employee are left alone (reported, not deleted).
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

const existing = (await sheets(`/values/${encodeURIComponent(`${tab}!A2:I`)}`)).values ?? [];
const byId = new Map();
const byEmail = new Map();
existing.forEach((r, i) => {
  if (r[0]?.trim()) byId.set(r[0].trim(), i + 2);
  const em = r[2]?.trim().toLowerCase();
  if (em) byEmail.set(em, [...(byEmail.get(em) ?? []), i + 2]);
});

const snap = await admin.firestore().collection('hr_employees').orderBy('displayName').get();
const updates = [];
const appends = [];
const claimed = new Set();
for (const d of snap.docs) {
  const e = d.data();
  // Same email can be on two records (duplicates): prefer the row already showing
  // this record's ID, then any unclaimed row with the email, then an ID match.
  const sameEmail = (byEmail.get((e.email ?? '').trim().toLowerCase()) ?? []).filter((n) => !claimed.has(n));
  const idRow = [byId.get(e.employeeCode), byId.get(e.employeeId)].find((n) => n && !claimed.has(n));
  const at = sameEmail.find((n) => n === idRow) ?? sameEmail[0] ?? idRow;
  const cur = at ? existing[at - 2] ?? [] : [];
  const row = [
    e.employeeCode || e.employeeId, e.displayName ?? '', e.email ?? '', e.phone ?? '', e.designation ?? '', e.department ?? '',
    e.company ?? cur[6] ?? '', e.charter ?? cur[7] ?? '', e.payrollCompany ?? cur[8] ?? '',
  ];
  if (at && !claimed.has(at)) {
    claimed.add(at);
    updates.push({ range: `${tab}!A${at}:I${at}`, values: [row] });
  } else {
    appends.push(row);
  }
}
const orphans = existing.filter((r, i) => !claimed.has(i + 2) && r.some((c) => c?.trim())).length;

console.log(`Sheet tab: ${first.properties.title} — ${existing.length} existing row(s)`);
console.log(`Employees: ${snap.size} — update ${updates.length} row(s), append ${appends.length}`);
if (orphans > 0) console.log(`ℹ️  ${orphans} sheet row(s) match no employee in the dashboard (left as is)`);
if (DRY_RUN) { console.log('Dry run — nothing written.'); process.exit(0); }

if (updates.length) {
  await sheets('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: updates }) });
}
if (appends.length) {
  await sheets(`/values/${encodeURIComponent(`${tab}!A:I`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST', body: JSON.stringify({ values: appends }),
  });
}
const lastRow = existing.length + appends.length + 1;
if (lastRow > 2) {
  await sheets(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ requests: [{ sortRange: {
      range: { sheetId: first.properties.sheetId, startRowIndex: 1, endRowIndex: lastRow },
      sortSpecs: [{ dimensionIndex: 5, sortOrder: 'ASCENDING' }, { dimensionIndex: 1, sortOrder: 'ASCENDING' }],
    } }] }),
  });
}
console.log(`✓ Synced ${snap.size} employee(s)`);
process.exit(0);
