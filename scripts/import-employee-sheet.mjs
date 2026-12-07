/**
 * Import Emp ID (Razorpay payroll ID), phone, designation, department, company,
 * charter and payroll run company from the founders' sheet into hr_employees.
 *
 * Source: the "Copy" tab of the founders' employee sheet. Columns:
 *   A group heading (ignored) | B Emp ID | C Name | D Email | E Phone number |
 *   F Designation | G Department | H Company | I Charter | J Payroll Run Company
 *
 * Matching: by work email. A sheet row whose email isn't on the dashboard is
 * matched by exact name when exactly one unmatched dashboard employee has it
 * (the dashboard email is kept; the difference is reported).
 *
 * Rules:
 *  - Blank cells in the sheet never overwrite stored values, except that a stored
 *    placeholder phone (1234567890…, or another person's number) is cleared.
 *  - Names: the sheet often has first names only, so a name is taken only when the
 *    stored one is a prefix of it (e.g. "Charvi" → "Charvi Madaan"). Other name
 *    differences are reported, not applied.
 *  - Dashboard employees not in the sheet lose any auto-made E0xx code, so every
 *    code on the dashboard is a real payroll ID. They're reported.
 *
 * Run:
 *   node --env-file=.env.local scripts/import-employee-sheet.mjs --dry-run
 *   node --env-file=.env.local scripts/import-employee-sheet.mjs
 */

import crypto from 'crypto';
import admin from 'firebase-admin';

const DRY_RUN = process.argv.includes('--dry-run');
const SHEET_ID = process.env.EMPLOYEE_SHEET_ID?.trim() || '1EwuEBQniECgN_jBLKFE_ez9RH7ngoYPk6kVbonb_qpM';
const TAB = process.env.EMPLOYEE_IMPORT_TAB?.trim() || 'Copy';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.error('❌  FIREBASE_SERVICE_ACCOUNT not set'); process.exit(1); }
const sa = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
admin.initializeApp({ credential: admin.credential.cert({ ...sa, privateKey: sa.private_key.replace(/\\n/g, '\n') }) });
const db = admin.firestore();

// ── Read the sheet ────────────────────────────────────────────────────────────
async function token() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key.replace(/\\n/g, '\n')).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  return (await res.json()).access_token;
}
const res = await fetch(
  `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(`'${TAB}'`)}`,
  { headers: { authorization: `Bearer ${await token()}` } },
);
if (!res.ok) { console.error(`❌  ${res.status} ${(await res.text()).slice(0, 300)}`); process.exit(1); }
const cell = (r, i) => (r[i] ?? '').trim();
const rows = ((await res.json()).values ?? [])
  .slice(1)
  .filter((r) => cell(r, 1) && cell(r, 3))
  .map((r) => ({
    code: cell(r, 1), name: cell(r, 2), email: cell(r, 3).toLowerCase(), phone: cell(r, 4),
    designation: cell(r, 5), department: cell(r, 6), company: cell(r, 7), charter: cell(r, 8), payroll: cell(r, 9),
  }));

// ── Helpers ───────────────────────────────────────────────────────────────────
/** "919520673616" / "9520673616" → "+919520673616"; anything else as typed. */
function normalizePhone(p) {
  const d = p.replace(/\D/g, '');
  if (d.length === 10) return `+91${d}`;
  if (d.length === 12 && d.startsWith('91')) return `+${d}`;
  return p || null;
}
const last10 = (p) => (p ?? '').replace(/\D/g, '').slice(-10);
const sheetPhones = new Set(rows.map((r) => last10(r.phone)).filter((p) => p.length === 10));
function isPlaceholderPhone(stored, ownSheetPhone) {
  const d = last10(stored);
  if (!d) return false;
  if (/^(\d)\1+$/.test(d) || d.includes('123456789') || d.includes('234234')) return true;
  return d.length === 10 && sheetPhones.has(d) && d !== last10(ownSheetPhone); // someone else's number
}
function searchTokens({ displayName, email, designation, department }) {
  const words = `${displayName} ${email} ${designation} ${department}`.toLowerCase().split(/[\s,@.]+/).filter(Boolean);
  const out = new Set();
  for (const w of words) for (let i = 1; i <= Math.min(w.length, 20); i++) out.add(w.slice(0, i));
  return [...out];
}

// ── Match ─────────────────────────────────────────────────────────────────────
const docs = (await db.collection('hr_employees').get()).docs;
const byEmail = new Map(docs.map((d) => [String(d.get('email')).toLowerCase(), d]));
const matched = new Map(); // doc.id → { doc, row, via }
const notOnDashboard = [];
for (const r of rows) {
  const d = byEmail.get(r.email);
  if (d) matched.set(d.id, { doc: d, row: r, via: 'email' });
  else notOnDashboard.push(r);
}
const sheetEmails = new Set(rows.map((r) => r.email));
let unmatchedDocs = docs.filter((d) => !sheetEmails.has(String(d.get('email')).toLowerCase()));
const byNameMatches = [];
for (const r of [...notOnDashboard]) {
  const same = unmatchedDocs.filter((d) => String(d.get('displayName')).trim().toLowerCase() === r.name.toLowerCase());
  if (same.length !== 1) continue;
  matched.set(same[0].id, { doc: same[0], row: r, via: 'name' });
  byNameMatches.push({ r, d: same[0] });
  notOnDashboard.splice(notOnDashboard.indexOf(r), 1);
  unmatchedDocs = unmatchedDocs.filter((d) => d.id !== same[0].id);
}

// ── Plan the writes ───────────────────────────────────────────────────────────
const updates = [];
const nameNotes = [];
const counts = { code: 0, phone: 0, phoneCleared: 0, designation: 0, department: 0, company: 0, charter: 0, payroll: 0, name: 0 };
for (const { doc, row } of matched.values()) {
  const e = doc.data();
  const u = {};
  if (row.code !== e.employeeCode) { u.employeeCode = row.code; counts.code++; }
  if (row.phone) {
    const p = normalizePhone(row.phone);
    if (last10(p) !== last10(e.phone) || p !== e.phone) { u.phone = p; counts.phone++; }
  } else if (isPlaceholderPhone(e.phone, row.phone)) { u.phone = null; counts.phoneCleared++; }
  if (row.designation && row.designation !== e.designation) { u.designation = row.designation; counts.designation++; }
  if (row.department && row.department !== e.department) { u.department = row.department; counts.department++; }
  if (row.company && row.company !== e.company) { u.company = row.company; counts.company++; }
  if (row.charter && row.charter !== e.charter) { u.charter = row.charter; counts.charter++; }
  if (row.payroll && row.payroll !== e.payrollCompany) { u.payrollCompany = row.payroll; counts.payroll++; }
  const stored = String(e.displayName).trim();
  if (row.name && row.name !== stored) {
    if (row.name.toLowerCase().startsWith(`${stored.toLowerCase()} `)) { u.displayName = row.name; counts.name++; }
    else nameNotes.push(`${stored}  (sheet: ${row.name})`);
  }
  if (!Object.keys(u).length) continue;
  const next = { ...e, ...u };
  u.searchTokens = searchTokens({ displayName: next.displayName, email: next.email, designation: next.designation ?? '', department: next.department ?? '' });
  u.updatedAt = admin.firestore.FieldValue.serverTimestamp();
  u.updatedBy = 'sheet-import';
  updates.push({ ref: doc.ref, u, name: next.displayName });
}
const codesToClear = unmatchedDocs.filter((d) => d.get('employeeCode'));

// ── Report ────────────────────────────────────────────────────────────────────
console.log(`Sheet "${TAB}": ${rows.length} employee(s). Dashboard: ${docs.length}. Matched: ${matched.size}.`);
console.log(`Updating ${updates.length} record(s):`, counts);
if (byNameMatches.length) {
  console.log('\nMatched by name (emails differ; dashboard email kept):');
  byNameMatches.forEach(({ r, d }) => console.log(`  ${r.code}  ${r.name}  sheet ${r.email}  ·  dashboard ${d.get('email')}`));
}
console.log(`\nIn the sheet but NOT on the dashboard (${notOnDashboard.length}) — not imported:`);
notOnDashboard.forEach((r) => console.log(`  ${r.code}  ${r.name}  ${r.email}`));
console.log(`\nOn the dashboard but NOT in the sheet (${unmatchedDocs.length}) — no Emp ID:`);
unmatchedDocs.forEach((d) => console.log(`  ${d.get('displayName')}  ${d.get('email')}  [${d.get('department') || 'no department'}]`));
console.log(`\nName differences, not applied (${nameNotes.length}):`);
nameNotes.forEach((n) => console.log(`  ${n}`));
const blanks = [...matched.values()].map(({ row }) => row).filter((r) => !r.phone || !r.company || !r.charter);
console.log(`\nBlank in the sheet (${blanks.length}):`);
blanks.forEach((r) => console.log(`  ${r.code}  ${r.name}: ${[!r.phone && 'phone', !r.company && 'company', !r.charter && 'charter'].filter(Boolean).join(', ')}`));

if (DRY_RUN) { console.log('\nDry run — nothing written.'); process.exit(0); }

let batch = db.batch();
let ops = 0;
const add = (fn) => { fn(batch); if (++ops === 450) { const b = batch; batch = db.batch(); ops = 0; return b.commit(); } };
for (const { ref, u } of updates) await add((b) => b.update(ref, u));
for (const d of codesToClear) await add((b) => b.update(d.ref, { employeeCode: null, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: 'sheet-import' }));
await batch.commit();
console.log(`\n✓ Updated ${updates.length} employee(s); cleared ${codesToClear.length} auto code(s).`);
process.exit(0);
