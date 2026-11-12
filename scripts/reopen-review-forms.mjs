/**
 * One-off (12 Nov 2026): HR reopened a few review forms with a 2-day deadline
 * (end of 14 Nov 2026 IST). The app shows a banner (Home + Performance) for each
 * reopened form until it's submitted or the deadline passes; after that the form
 * is read-only again (see `reopenedUntil` in src/types/review.ts).
 *
 *   - Q1 2026 manager ratings by Naman Shrivastav for Upendra Kumar Sharma and
 *     Shubham Tyagi (already submitted — ratings kept so he can change them) and
 *     Shubham Tokas (never rated).
 *   - Q2 2026 self-evaluation of Aman Chauhan (already set back to in-progress).
 *
 * A previously submitted form goes back to in-progress and the cycle's submitted
 * counter drops by one; resubmitting adds it back.
 *
 * Dry-run:  node scripts/reopen-review-forms.mjs --dry-run
 * Apply:    node scripts/reopen-review-forms.mjs
 */

import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import admin from 'firebase-admin';

const DRY_RUN = process.argv.includes('--dry-run');
const DEADLINE = new Date('2026-11-14T23:59:59+05:30');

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
const { FieldValue, Timestamp } = admin.firestore;

// [submissionId, expected kind, expected subject, expected reviewer email]
const FORMS = [
  ['KQNY0EQDVmdiaCSQzIyq', 'manager', 'Upendra Kumar Sharma', 'naman.shrivastav@bosscoderacademy.com'],
  ['IAKRRgO9TtS04QKd8xfR', 'manager', 'Shubham Tyagi',        'naman.shrivastav@bosscoderacademy.com'],
  ['5jGX5mUTRrUEAonYFBpr', 'manager', 'Shubham Tokas',        'naman.shrivastav@bosscoderacademy.com'],
  ['dhrQSm9kPl2siw0pzUDp', 'self',    'Aman Chauhan',         'aman.chauhan@bosscoderacademy.com'],
];

console.log(`\nProject: ${sa.project_id} | deadline ${DEADLINE.toISOString()} | ${DRY_RUN ? 'DRY RUN' : 'APPLY'}`);
console.log('─'.repeat(90));

const writes = [];
const counterDrops = new Map(); // cycleId → { self, manager }
for (const [id, kind, subject, reviewer] of FORMS) {
  const ref = db.collection('hr_review_submissions').doc(id);
  const s = (await ref.get()).data();
  if (!s || s.kind !== kind || s.subjectName !== subject || s.reviewerEmail !== reviewer) {
    throw new Error(`${id}: not the expected form (${s?.kind} ${s?.subjectName} by ${s?.reviewerEmail})`);
  }
  const wasSubmitted = s.status === 'submitted' || (s.status === 'locked' && !!s.submittedAt);
  const next = s.status === 'not-started' || s.status === 'in-progress'
    ? s.status
    : (s.managerRatings || s.selfAnswers ? 'in-progress' : 'not-started');
  if (wasSubmitted) {
    const c = counterDrops.get(s.cycleId) ?? { self: 0, manager: 0 };
    c[kind] += 1;
    counterDrops.set(s.cycleId, c);
  }
  console.log(`  ${s.cycleName.padEnd(9)} ${kind.padEnd(8)} ${subject.padEnd(22)} by ${s.reviewerName.padEnd(18)} ${s.status} → ${next}`);
  writes.push({
    ref,
    payload: {
      status: next,
      submittedAt: null,
      lockedAt: null,
      reopenedUntil: Timestamp.fromDate(DEADLINE),
      reopenedAt: FieldValue.serverTimestamp(),
      reopenedBy: 'hr-script',
      updatedAt: FieldValue.serverTimestamp(),
    },
  });
}
for (const [cycleId, c] of counterDrops) {
  const cyc = (await db.collection('hr_review_cycles').doc(cycleId).get()).data();
  console.log(`  counter ${cyc.name}: self ${cyc.selfSubmittedCount} → ${cyc.selfSubmittedCount - c.self}, manager ${cyc.managerSubmittedCount} → ${cyc.managerSubmittedCount - c.manager}`);
}
console.log('─'.repeat(90));

if (DRY_RUN) { console.log('Dry run complete — no writes made.\n'); process.exit(0); }
const batch = db.batch();
for (const w of writes) batch.update(w.ref, w.payload);
for (const [cycleId, c] of counterDrops) {
  batch.update(db.collection('hr_review_cycles').doc(cycleId), {
    selfSubmittedCount: FieldValue.increment(-c.self),
    managerSubmittedCount: FieldValue.increment(-c.manager),
    updatedAt: FieldValue.serverTimestamp(),
  });
}
await batch.commit();
console.log(`✓ Done. ${writes.length} forms reopened until ${DEADLINE.toISOString()}.\n`);
process.exit(0);
