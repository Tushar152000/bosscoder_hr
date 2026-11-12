/**
 * One-off (Nov 2026): HR sent a fresh Marketing leave count. The user confirmed it
 * is a reset — each FY2026 balance is overwritten to match the sheet exactly.
 * Existing dated leave requests / attendance records are left untouched as history;
 * they no longer count against the balance.
 *
 * Per person: casual {9, 9 − casualLeft}, privilege {9, 9 − privilegeLeft},
 * unpaid used → 0 (clears earlier LOP), wfh used → sheet WFH (blank = 0).
 * Marriage/medical pools are not touched.
 *
 * Not in hr_employees, so skipped: Ananya, Shreya Bharara, Sonu Kumar, Parag Sharma (left).
 *
 * Dry-run:  node scripts/reset-marketing-leave-balances.mjs --dry-run
 * Apply:    node scripts/reset-marketing-leave-balances.mjs
 */

import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import admin from 'firebase-admin';

const DRY_RUN = process.argv.includes('--dry-run');
const FY = 2026;

const __dir = dirname(fileURLToPath(import.meta.url));
for (const line of readFileSync(resolve(__dir, '../.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, '');
}
const sa = JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT, 'base64').toString('utf8'));
admin.initializeApp({
  credential: admin.credential.cert({ ...sa, privateKey: sa.private_key.replace(/\\n/g, '\n') }),
});
const db = admin.firestore();

// [sheet name, portal name, total, taken, casualLeft, privilegeLeft, remaining, wfh]
const ROWS = [
  ['Ibrar',             'Ibrar Ali',            18, 0, 9, 9, 18, 0],
  ['Aditya',            'Aditya Kukreja',       18, 2, 7, 9, 16, 0],
  ['Shailja Tripathi',  'Shailja Tripathi',     18, 2, 7, 9, 16, 0],
  ['Divyanjali',        'Divyanjali Chaudhary', 18, 1, 8, 9, 17, 0],
  ['Divyanshi',         'Divyanshi Kapoor',     18, 0, 9, 9, 18, 0],
  ['Shruti Srivastava', 'Shruti Srivastava',    18, 1, 8, 9, 17, 2],
  ['Raghav Arora',      'Raghav Arora',         18, 3, 6, 9, 15, 0],
  ['Sakshi',            'Sakshi Sahu',          18, 1, 8, 9, 17, 0],
  ['Srishti Singh',     'Srishti Singh',        18, 1, 8, 9, 17, 0],
  ['Vikrant',           'Vikrant Singh',        18, 0, 9, 9, 18, 0],
];

const norm = (s) => (s ?? '').toString().trim().toLowerCase().replace(/\s+/g, ' ');
const fmt = (p) => (p ? `${p.used ?? 0}/${p.total ?? '-'}` : '—');

const byName = new Map();
for (const d of (await db.collection('hr_employees').get()).docs) {
  const e = d.data();
  const k = norm(e.displayName);
  byName.set(k, [...(byName.get(k) ?? []), e]);
}

console.log(`\nProject: ${sa.project_id} | FY${FY} | ${DRY_RUN ? 'DRY RUN (no writes)' : 'APPLY'}`);
console.log('─'.repeat(96));
console.log('  ' + 'Employee'.padEnd(22) + 'Casual'.padEnd(16) + 'Privilege'.padEnd(16) + 'Unpaid'.padEnd(12) + 'WFH'.padEnd(12) + 'Remaining');

const writes = [];
const problems = [];
for (const [sheet, name, total, taken, cLeft, pLeft, remaining, wfh] of ROWS) {
  const cUsed = 9 - cLeft;
  const pUsed = 9 - pLeft;
  if (cUsed + pUsed !== taken || total - taken !== remaining) {
    problems.push(`"${sheet}": sheet columns don't add up — skipped`);
    continue;
  }
  const m = byName.get(norm(name)) ?? [];
  if (m.length !== 1) { problems.push(`"${sheet}" → "${name}": ${m.length} matches — skipped`); continue; }
  const emp = m[0];
  const ref = db.collection('hr_leave_balances').doc(`${emp.employeeId}_FY${FY}`);
  const cur = (await ref.get()).data() ?? {};
  const payload = {
    employeeId: emp.employeeId,
    year: FY,
    casual: { total: 9, used: cUsed },
    privilege: { total: 9, used: pUsed },
    unpaid: { total: 0, used: 0 },
    wfh: { total: 0, used: wfh },
  };
  writes.push({ ref, payload });
  const arrow = (a, b) => `${fmt(a)} → ${fmt(b)}`;
  console.log(
    '  ' + emp.displayName.padEnd(22) + arrow(cur.casual, payload.casual).padEnd(16) +
    arrow(cur.privilege, payload.privilege).padEnd(16) + `${cur.unpaid?.used ?? 0} → 0`.padEnd(12) +
    `${cur.wfh?.used ?? 0} → ${wfh}`.padEnd(12) + remaining,
  );
}
for (const p of problems) console.log('  ⚠  ' + p);
console.log('─'.repeat(96));
console.log(`${writes.length}/${ROWS.length} balances to overwrite.`);

if (DRY_RUN) { console.log('\nDry run complete — no writes made.\n'); process.exit(0); }
const batch = db.batch();
for (const w of writes) batch.set(w.ref, w.payload, { merge: true });
await batch.commit();
console.log(`\n✓ Done. ${writes.length} balances written.\n`);
process.exit(0);
