/**
 * Applies a leave-report plan (built from HR's "Leave_Report_FY26-27" PDF) to the
 * portal: FY2026 balances, leave requests and attendance records.
 *
 * The plan JSON is a list of employees, each with:
 *   balance    { casual, privilege, unpaid }  → written to hr_leave_balances/<id>_FY2026 (merge; wfh etc. untouched)
 *   create     [{ id, date, leaveType }]      → new approved single-day leave requests
 *   update     [{ id, date, from, to }]       → change an existing request's leaveType (e.g. casual → privilege)
 *   delete     [{ id, date, leaveType }]      → approved requests the report doesn't have
 *   approve    [{ id, from, to }]             → pending app requests the report confirms as taken
 *   att        [{ id, date, status, exists }] → attendance record set to leave / half-day
 *   attDelete  [{ id, date }]                 → attendance for removed dates (never one with a check-in)
 *
 * Safety: every op is checked against the live data first (creates must not exist,
 * updates must still have the expected type, approvals must still be pending, no
 * check-ins touched). Any mismatch aborts before writing. A full copy of every
 * document that will change is saved to --backup <file> before the first write.
 *
 * Dry-run:  node scripts/import-leave-report.mjs <plan.json> --dry-run
 * Apply:    node scripts/import-leave-report.mjs <plan.json> --backup <backup.json>
 */

import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import admin from 'firebase-admin';

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const planPath = args.find((a) => a.endsWith('.json') && args[args.indexOf(a) - 1] !== '--backup');
const backupPath = args.includes('--backup') ? args[args.indexOf('--backup') + 1] : null;
if (!planPath) { console.error('Usage: node scripts/import-leave-report.mjs <plan.json> [--dry-run | --backup <file>]'); process.exit(1); }
if (!DRY_RUN && !backupPath) { console.error('Refusing to write without --backup <file>'); process.exit(1); }

const FY = 2026;
const REASON = 'From HR leave report FY26-27';
const BY = 'leave-report-import';

const __dir = dirname(fileURLToPath(import.meta.url));
for (const line of readFileSync(resolve(__dir, '../.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, '');
}
const sa = JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT, 'base64').toString('utf8'));
admin.initializeApp({ credential: admin.credential.cert({ ...sa, privateKey: sa.private_key.replace(/\\n/g, '\n') }) });
const db = admin.firestore();
const { FieldValue } = admin.firestore;
const REQ = db.collection('hr_leave_requests');
const ATT = db.collection('hr_attendance_records');
const BAL = db.collection('hr_leave_balances');

const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const fmt = (p) => (p ? `${p.used ?? 0}/${p.total ?? '-'}` : '—');

async function getMany(refs) {
  const out = [];
  for (let i = 0; i < refs.length; i += 300) out.push(...(await db.getAll(...refs.slice(i, i + 300))));
  return out;
}

console.log(`\nProject: ${sa.project_id} | FY${FY} | ${DRY_RUN ? 'DRY RUN (no writes)' : 'APPLY'} | plan ${planPath}`);
console.log('─'.repeat(110));

// ── Validate every op against live data ───────────────────────────────────────
const problems = [];
const backup = { takenAt: new Date().toISOString(), balances: {}, requests: {}, attendance: {} };
for (const p of plan) {
  const [bal] = await getMany([BAL.doc(`${p.employeeId}_FY${FY}`)]);
  backup.balances[bal.id] = bal.exists ? bal.data() : null;

  const reqRefs = [...p.create, ...p.update, ...p.delete, ...p.approve].map((o) => REQ.doc(o.id));
  const reqSnaps = new Map((await getMany(reqRefs)).map((s) => [s.id, s]));
  for (const o of p.create) if (reqSnaps.get(o.id).exists) problems.push(`${p.name}: request ${o.id} already exists`);
  for (const o of p.update) {
    const s = reqSnaps.get(o.id);
    if (!s.exists || s.data().leaveType !== o.from || s.data().employeeId !== p.employeeId) problems.push(`${p.name}: request ${o.id} (${o.date}) is no longer ${o.from}`);
    else backup.requests[o.id] = s.data();
  }
  for (const o of p.delete) {
    const s = reqSnaps.get(o.id);
    if (!s.exists || s.data().employeeId !== p.employeeId) problems.push(`${p.name}: request ${o.id} (${o.date}) to delete is gone`);
    else backup.requests[o.id] = s.data();
  }
  for (const o of p.approve) {
    const s = reqSnaps.get(o.id);
    if (!s.exists || s.data().status !== 'pending') problems.push(`${p.name}: request ${o.id} is no longer pending`);
    else backup.requests[o.id] = s.data();
  }

  const attRefs = [...p.att, ...p.attDelete].map((o) => ATT.doc(o.id));
  const attSnaps = new Map((await getMany(attRefs)).map((s) => [s.id, s]));
  for (const o of [...p.att, ...p.attDelete]) {
    const s = attSnaps.get(o.id);
    if (s.exists) {
      if (s.data().checkIn) problems.push(`${p.name}: attendance ${o.date} has a check-in — not touching it`);
      if (s.data().employeeId !== p.employeeId) problems.push(`${p.name}: attendance ${o.id} belongs to someone else`);
      backup.attendance[o.id] = s.data();
    } else if (o.exists || p.attDelete.includes(o)) {
      problems.push(`${p.name}: attendance ${o.id} (${o.date}) expected to exist`);
    }
  }
}

// ── Report ────────────────────────────────────────────────────────────────────
console.log('  ' + 'Employee'.padEnd(24) + 'Casual'.padEnd(18) + 'Privilege'.padEnd(18) + 'Unpaid'.padEnd(10) + '+new'.padEnd(6) + '~type'.padEnd(7) + '−del'.padEnd(6) + 'approve');
for (const p of plan) {
  const b = p.portalBalance ?? {};
  console.log(
    '  ' + p.name.padEnd(24) +
    `${fmt(b.casual)} → ${fmt(p.balance.casual)}`.padEnd(18) +
    `${fmt(b.privilege)} → ${fmt(p.balance.privilege)}`.padEnd(18) +
    `${b.unpaid?.used ?? 0} → ${p.balance.unpaid.used}`.padEnd(10) +
    String(p.create.length).padEnd(6) + String(p.update.length).padEnd(7) + String(p.delete.length).padEnd(6) + (p.approve.length || ''),
  );
}
const n = (k) => plan.reduce((s, p) => s + p[k].length, 0);
console.log('─'.repeat(110));
console.log(`${plan.length} balances | requests: +${n('create')} new, ${n('update')} retyped, ${n('delete')} removed, ${n('approve')} approved | attendance: ${n('att')} set, ${n('attDelete')} removed`);
if (problems.length) {
  console.log('\nProblems — nothing written:\n' + problems.map((x) => '  ⚠  ' + x).join('\n'));
  process.exit(1);
}
if (DRY_RUN) { console.log('\nAll checks passed. Dry run complete — no writes made.\n'); process.exit(0); }

// ── Apply ─────────────────────────────────────────────────────────────────────
writeFileSync(backupPath, JSON.stringify(backup, (k, v) => (v && v._seconds !== undefined ? { _ts: v._seconds } : v)));
console.log(`\nBackup of ${Object.keys(backup.balances).length} balances, ${Object.keys(backup.requests).length} requests, ${Object.keys(backup.attendance).length} attendance records → ${backupPath}`);

let batch = db.batch(); let ops = 0; let total = 0;
const step = async (fn) => { fn(batch); ops++; total++; if (ops >= 400) { await batch.commit(); batch = db.batch(); ops = 0; } };
const now = FieldValue.serverTimestamp();
for (const p of plan) {
  await step((b) => b.set(BAL.doc(`${p.employeeId}_FY${FY}`), { employeeId: p.employeeId, year: FY, ...p.balance, updatedAt: now }, { merge: true }));
  for (const o of p.create) {
    await step((b) => b.set(REQ.doc(o.id), {
      employeeId: p.employeeId, employeeName: p.name, fromDate: o.date, toDate: o.date, leaveType: o.leaveType,
      reason: REASON, status: 'approved', approvedBy: BY, approvedAt: now, createdAt: now,
    }));
  }
  for (const o of p.update) await step((b) => b.update(REQ.doc(o.id), { leaveType: o.to, updatedAt: now }));
  for (const o of p.delete) await step((b) => b.delete(REQ.doc(o.id)));
  for (const o of p.approve) await step((b) => b.update(REQ.doc(o.id), { status: 'approved', approvedBy: BY, approvedAt: now, updatedAt: now }));
  for (const o of p.att) {
    await step((b) => b.set(ATT.doc(o.id), {
      employeeId: p.employeeId, date: o.date, status: o.status, checkIn: null, checkOut: null, duration: 0,
      remarks: `Leave: ${REASON}`, editedBy: BY, updatedAt: now, ...(o.exists ? {} : { createdAt: now }),
    }, { merge: true }));
  }
  for (const o of p.attDelete) await step((b) => b.delete(ATT.doc(o.id)));
}
if (ops) await batch.commit();
console.log(`✓ Done. ${total} writes.\n`);
process.exit(0);
