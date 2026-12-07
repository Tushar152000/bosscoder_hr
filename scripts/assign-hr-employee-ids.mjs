/**
 * Give every employee without an Employee ID (no Razorpay payroll ID) a dashboard
 * one: HR001, HR002…, numbered by joining date (ties: by name). IDs already set —
 * Razorpay or HR — are never changed, so this is safe to re-run. Sets
 * hr_settings/employeeCodes.next so new hires without a Razorpay ID carry on
 * from the last HR number.
 *
 * When someone's Razorpay ID arrives, HR types it over the HR one on their
 * Edit page.
 *
 * Run:
 *   node --env-file=.env.local scripts/assign-hr-employee-ids.mjs --dry-run
 *   node --env-file=.env.local scripts/assign-hr-employee-ids.mjs
 */

import admin from 'firebase-admin';

const DRY_RUN = process.argv.includes('--dry-run');

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.error('❌  FIREBASE_SERVICE_ACCOUNT not set'); process.exit(1); }
const sa = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
admin.initializeApp({ credential: admin.credential.cert({ ...sa, privateKey: sa.private_key.replace(/\\n/g, '\n') }) });
const db = admin.firestore();

const format = (n) => `HR${String(n).padStart(3, '0')}`;
const hrNumber = (code) => Number(/^HR(\d+)$/.exec(code ?? '')?.[1] ?? 0);

const docs = (await db.collection('hr_employees').get()).docs;
const joined = (d) => d.get('joiningDate')?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
const pending = docs
  .filter((d) => !d.get('employeeCode'))
  .sort((a, b) => joined(a) - joined(b) || String(a.get('displayName')).localeCompare(String(b.get('displayName'))));

let next = Math.max(0, ...docs.map((d) => hrNumber(d.get('employeeCode')))) + 1;
const assigned = pending.map((d) => ({
  ref: d.ref,
  code: format(next++),
  name: d.get('displayName'),
  email: d.get('email'),
  joined: d.get('joiningDate')?.toDate?.().toISOString().slice(0, 10),
}));

console.log(`${docs.length} employee(s); ${docs.length - pending.length} already have an ID; assigning ${assigned.length}:`);
assigned.forEach((a) => console.log(`  ${a.code}  ${a.joined}  ${a.name}  ${a.email}`));
console.log(`Next new hire without a Razorpay ID gets ${format(next)}.`);
if (DRY_RUN) { console.log('Dry run — nothing written.'); process.exit(0); }

const batch = db.batch();
for (const a of assigned) {
  batch.update(a.ref, { employeeCode: a.code, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: 'hr-id-backfill' });
}
batch.set(db.collection('hr_settings').doc('employeeCodes'), { next }, { merge: true });
await batch.commit();
console.log(`✓ Assigned ${assigned.length} ID(s); counter set to ${next}.`);
process.exit(0);
