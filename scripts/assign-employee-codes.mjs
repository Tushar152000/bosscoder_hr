/**
 * Give every employee without one an employee code (E001, E002…), numbered by
 * joining date (ties: by name). Codes already given are never changed, so this is
 * safe to re-run. Sets hr_settings/employeeCodes.next so the dashboard carries on
 * from the last code for each new hire.
 *
 * Run:
 *   node --env-file=.env.local scripts/assign-employee-codes.mjs --dry-run
 *   node --env-file=.env.local scripts/assign-employee-codes.mjs
 * Then refresh the sheet:
 *   node --env-file=.env.local scripts/sync-employee-sheet.mjs
 */

import admin from 'firebase-admin';

const DRY_RUN = process.argv.includes('--dry-run');

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.error('❌  FIREBASE_SERVICE_ACCOUNT not set'); process.exit(1); }
const sa = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
admin.initializeApp({ credential: admin.credential.cert({ ...sa, privateKey: sa.private_key.replace(/\\n/g, '\n') }) });
const db = admin.firestore();

const format = (n) => `E${String(n).padStart(3, '0')}`;
const numberOf = (code) => Number(/^E(\d+)$/.exec(code ?? '')?.[1] ?? 0);

const docs = (await db.collection('hr_employees').get()).docs;
const joined = (d) => d.get('joiningDate')?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
const pending = docs
  .filter((d) => !d.get('employeeCode'))
  .sort((a, b) => joined(a) - joined(b) || String(a.get('displayName')).localeCompare(String(b.get('displayName'))));

let next = Math.max(0, ...docs.map((d) => numberOf(d.get('employeeCode')))) + 1;
const assigned = pending.map((d) => ({ ref: d.ref, code: format(next++), name: d.get('displayName'), joined: d.get('joiningDate')?.toDate?.().toISOString().slice(0, 10) }));

console.log(`${docs.length} employee(s); ${docs.length - pending.length} already have a code; assigning ${assigned.length}.`);
for (const a of assigned.slice(0, 5)) console.log(`  ${a.code}  ${a.joined}  ${a.name}`);
if (assigned.length > 10) console.log('  …');
for (const a of assigned.slice(Math.max(5, assigned.length - 5))) console.log(`  ${a.code}  ${a.joined}  ${a.name}`);
console.log(`Next new hire gets ${format(next)}.`);
if (DRY_RUN) { console.log('Dry run — nothing written.'); process.exit(0); }

let batch = db.batch();
let ops = 0;
for (const a of assigned) {
  batch.update(a.ref, { employeeCode: a.code });
  if (++ops === 450) { await batch.commit(); batch = db.batch(); ops = 0; }
}
batch.set(db.collection('hr_settings').doc('employeeCodes'), { next }, { merge: true });
await batch.commit();
console.log(`✓ Assigned ${assigned.length} code(s); counter set to ${next}.`);
process.exit(0);
