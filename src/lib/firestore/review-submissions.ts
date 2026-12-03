import 'server-only';
import { cache } from 'react';
import { adminDb, FieldValue } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { decryptOptional, encryptOptional } from '@/lib/crypto/encrypt';
import {
  computeManagerOverall,
  isSubmitted,
  type ManagerEvalInput,
  type ReviewSubmission,
  type ReviewSubmissionStored,
  type SelfEvalInput,
  type SubmissionKind,
} from '@/types/review';
import type { EmployeePublic } from '@/types/employee';
import { adjustCycleSubmittedCount } from '@/lib/firestore/review-cycles';

const COL = HR.reviewSubmissions;

function tsToDate(ts: FirebaseFirestore.Timestamp | null | undefined): Date | null {
  return ts && typeof ts.toDate === 'function' ? ts.toDate() : null;
}

function toSubmission(
  stored: ReviewSubmissionStored,
  opts: { decryptNotes: boolean }
): ReviewSubmission {
  return {
    submissionId: stored.submissionId,
    cycleId: stored.cycleId,
    cycleName: stored.cycleName,
    kind: stored.kind,
    subjectEmployeeId: stored.subjectEmployeeId,
    subjectName: stored.subjectName,
    subjectEmail: stored.subjectEmail,
    subjectDepartment: stored.subjectDepartment,
    reviewerUid: stored.reviewerUid,
    reviewerEmployeeId: stored.reviewerEmployeeId,
    reviewerEmail: stored.reviewerEmail ?? '',
    reviewerName: stored.reviewerName,
    status: stored.status,
    selfAnswers: stored.selfAnswers,
    selfRatings: stored.selfRatings,
    managerRatings: stored.managerRatings,
    managerOverallRating: stored.managerOverallRating,
    managerNotes: opts.decryptNotes ? decryptOptional(stored.managerNotes) : null,
    managerContributions: opts.decryptNotes ? decryptOptional(stored.managerContributions ?? null) : null,
    managerImprovements: opts.decryptNotes ? decryptOptional(stored.managerImprovements ?? null) : null,
    managerAnswered: stored.managerAnswered === true,
    submittedAt: tsToDate(stored.submittedAt),
    lockedAt: tsToDate(stored.lockedAt),
    reopenedUntil: tsToDate(stored.reopenedUntil),
    createdAt: tsToDate(stored.createdAt as FirebaseFirestore.Timestamp),
    updatedAt: tsToDate(stored.updatedAt as FirebaseFirestore.Timestamp),
  };
}

export interface NewSubmissionInfo {
  submissionId: string;
  kind: 'self' | 'manager';
  reviewerUid: string | null;
  reviewerName: string;
  reviewerEmail: string;
  /** Subject's name — for manager-evals this tells the reviewer who to evaluate. */
  subjectName: string;
}

/**
 * Generate review submissions for a cycle. Idempotent: re-running for the same
 * cycle skips employees who already have a self-eval and (employee, manager)
 * pairs that already have a manager-eval. Returns the counts created plus a
 * compact list of the new submissions (used to send notification emails).
 */
export async function generateSubmissionsForCycle(args: {
  cycleId: string;
  cycleName: string;
  employees: EmployeePublic[];
  employeesById: Map<string, EmployeePublic>;
}): Promise<{
  selfCreated: number;
  managerCreated: number;
  selfTotal: number;
  managerTotal: number;
  newSubmissions: NewSubmissionInfo[];
}> {
  const { cycleId, cycleName, employees, employeesById } = args;

  // Pull existing submissions for this cycle to skip duplicates.
  const existingSnap = await adminDb
    .collection(COL)
    .where('cycleId', '==', cycleId)
    .get();
  const existingSelf = new Set<string>();
  const existingManager = new Set<string>();
  for (const d of existingSnap.docs) {
    const s = d.data() as ReviewSubmissionStored;
    if (s.kind === 'self') existingSelf.add(s.subjectEmployeeId);
    else existingManager.add(`${s.subjectEmployeeId}::${s.reviewerEmployeeId ?? 'none'}`);
  }

  let selfCreated = 0;
  let managerCreated = 0;
  const newSubmissions: NewSubmissionInfo[] = [];
  let batch = adminDb.batch();
  let opsInBatch = 0;
  const flush = async () => {
    if (opsInBatch === 0) return;
    await batch.commit();
    batch = adminDb.batch();
    opsInBatch = 0;
  };

  for (const emp of employees) {
    if (!emp.active) continue;

    // Self-eval — one per employee.
    if (!existingSelf.has(emp.employeeId)) {
      const ref = adminDb.collection(COL).doc();
      const doc: Partial<ReviewSubmissionStored> = {
        submissionId: ref.id,
        cycleId,
        cycleName,
        kind: 'self',
        subjectEmployeeId: emp.employeeId,
        subjectName: emp.displayName,
        subjectEmail: emp.email,
        subjectDepartment: emp.department,
        reviewerUid: emp.userUid,
        reviewerEmployeeId: emp.employeeId,
        reviewerEmail: emp.email,
        reviewerName: emp.displayName,
        status: 'not-started',
        selfAnswers: null,
        selfRatings: null,
        managerRatings: null,
        managerOverallRating: null,
        managerNotes: null,
        submittedAt: null,
        lockedAt: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      batch.set(ref, doc);
      opsInBatch++;
      selfCreated++;
      newSubmissions.push({
        submissionId: ref.id,
        kind: 'self',
        reviewerUid: emp.userUid ?? null,
        reviewerName: emp.displayName,
        reviewerEmail: emp.email,
        subjectName: emp.displayName,
      });
      if (opsInBatch >= 450) await flush();
    }

    // Manager-eval — one per (employee, manager) pair when there IS a manager.
    if (emp.managerId) {
      const manager = employeesById.get(emp.managerId);
      if (manager) {
        const key = `${emp.employeeId}::${manager.employeeId}`;
        if (!existingManager.has(key)) {
          const ref = adminDb.collection(COL).doc();
          const doc: Partial<ReviewSubmissionStored> = {
            submissionId: ref.id,
            cycleId,
            cycleName,
            kind: 'manager',
            subjectEmployeeId: emp.employeeId,
            subjectName: emp.displayName,
            subjectEmail: emp.email,
            subjectDepartment: emp.department,
            reviewerUid: manager.userUid,
            reviewerEmployeeId: manager.employeeId,
            reviewerEmail: manager.email,
            reviewerName: manager.displayName,
            status: 'not-started',
            selfAnswers: null,
            selfRatings: null,
            managerRatings: null,
            managerOverallRating: null,
            managerNotes: null,
            submittedAt: null,
            lockedAt: null,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          batch.set(ref, doc);
          opsInBatch++;
          managerCreated++;
          newSubmissions.push({
            submissionId: ref.id,
            kind: 'manager',
            reviewerUid: manager.userUid ?? null,
            reviewerName: manager.displayName,
            reviewerEmail: manager.email,
            subjectName: emp.displayName,
          });
          if (opsInBatch >= 450) await flush();
        }
      }
    }
  }
  await flush();

  const selfTotal = existingSelf.size + selfCreated;
  const managerTotal = existingManager.size + managerCreated;
  return { selfCreated, managerCreated, selfTotal, managerTotal, newSubmissions };
}

/**
 * IDs of employees that still exist. Forms whose subject was deleted from the
 * directory are kept in the database (submitted reviews aren't lost) but are left
 * out of listings and counts. Cached per request.
 */
const currentEmployeeIds = cache(async (): Promise<Set<string>> => {
  const snap = await adminDb.collection(HR.employees).select('employeeId').get();
  return new Set(snap.docs.map((d) => d.get('employeeId') as string));
});

async function withoutDeletedSubjects(subs: ReviewSubmission[]): Promise<ReviewSubmission[]> {
  const ids = await currentEmployeeIds();
  return subs.filter((s) => ids.has(s.subjectEmployeeId));
}

export async function listSubmissionsForCycle(cycleId: string): Promise<ReviewSubmission[]> {
  const snap = await adminDb
    .collection(COL)
    .where('cycleId', '==', cycleId)
    .orderBy('subjectDepartment')
    .orderBy('subjectName')
    .get();
  // Notes are not decrypted in bulk listings; only the detail page decrypts when authorized.
  return withoutDeletedSubjects(
    snap.docs.map((d) => toSubmission(d.data() as ReviewSubmissionStored, { decryptNotes: false })),
  );
}

export interface CycleCounts {
  selfCount: number;
  selfSubmittedCount: number;
  managerCount: number;
  managerSubmittedCount: number;
}

/** Totals for a cycle's (current-employee) forms — what the progress cards show. */
export function countCycleSubmissions(subs: ReviewSubmission[]): CycleCounts {
  const done = isSubmitted;
  const self = subs.filter((s) => s.kind === 'self');
  const manager = subs.filter((s) => s.kind === 'manager');
  return {
    selfCount: self.length,
    selfSubmittedCount: self.filter(done).length,
    managerCount: manager.length,
    managerSubmittedCount: manager.filter(done).length,
  };
}

/**
 * Rewrite a cycle's stored counters from its current forms. The stored totals are
 * only incremented elsewhere, so they go stale when employees are deleted; the
 * cycles list reads them, so recount after deletions and syncs.
 */
export async function recountCycleCounters(cycleId: string): Promise<CycleCounts> {
  const counts = countCycleSubmissions(await listSubmissionsForCycle(cycleId));
  await adminDb
    .collection(HR.reviewCycles)
    .doc(cycleId)
    .update({ ...counts, updatedAt: FieldValue.serverTimestamp() });
  return counts;
}

/** Recount every cycle that has a form about this employee (after they're deleted). */
export async function recountCyclesForSubject(employeeId: string): Promise<void> {
  const snap = await adminDb.collection(COL).where('subjectEmployeeId', '==', employeeId).select('cycleId').get();
  const cycleIds = new Set(snap.docs.map((d) => d.get('cycleId') as string));
  await Promise.all([...cycleIds].map((id) => recountCycleCounters(id)));
}

export async function listSubmissionsForReviewer(
  reviewerEmail: string,
  opts: { onlyOpen?: boolean } = {}
): Promise<ReviewSubmission[]> {
  // Email is the canonical reviewer key. uid may be null at submission-generation
  // time (employee hasn't signed in yet) but email is always known. We backfill
  // uid on first login (see lib/auth/claims.ts).
  let q: FirebaseFirestore.Query = adminDb
    .collection(COL)
    .where('reviewerEmail', '==', reviewerEmail.toLowerCase());
  if (opts.onlyOpen) q = q.where('status', 'in', ['not-started', 'in-progress']);
  const snap = await q.orderBy('cycleName', 'desc').orderBy('subjectName').get();
  return withoutDeletedSubjects(
    snap.docs.map((d) => toSubmission(d.data() as ReviewSubmissionStored, { decryptNotes: false })),
  );
}

/**
 * Find the self-eval submission for a (cycle, subject) pair. Used by the
 * manager-eval page so the manager can read the employee's reflection
 * answers inline before filling their rating.
 */
export async function findSelfEvalForCycleAndSubject(
  cycleId: string,
  subjectEmployeeId: string
): Promise<ReviewSubmission | null> {
  const snap = await adminDb
    .collection(COL)
    .where('cycleId', '==', cycleId)
    .where('subjectEmployeeId', '==', subjectEmployeeId)
    .where('kind', '==', 'self')
    .limit(1)
    .get();
  if (snap.empty) return null;
  return toSubmission(snap.docs[0].data() as ReviewSubmissionStored, {
    decryptNotes: false,
  });
}

/**
 * Create (or reuse) a manager-eval for a subject who has no assigned manager,
 * with the given user (an HR/founder) as the reviewer. Idempotent: if a
 * manager-eval already exists for this (cycle, subject) it is returned as-is
 * rather than duplicated. Keeps the cycle's manager total in sync so dashboard
 * percentages stay correct.
 */
export async function ensureManagerEvalForSubject(args: {
  cycle: { cycleId: string; cycleName: string };
  subject: EmployeePublic;
  reviewer: { uid: string; email: string; displayName: string; employeeId: string | null };
}): Promise<{ submissionId: string; created: boolean }> {
  const { cycle, subject, reviewer } = args;

  const existing = await adminDb
    .collection(COL)
    .where('cycleId', '==', cycle.cycleId)
    .where('subjectEmployeeId', '==', subject.employeeId)
    .where('kind', '==', 'manager')
    .limit(1)
    .get();
  if (!existing.empty) {
    const s = existing.docs[0].data() as ReviewSubmissionStored;
    return { submissionId: s.submissionId, created: false };
  }

  const ref = adminDb.collection(COL).doc();
  const doc: Partial<ReviewSubmissionStored> = {
    submissionId: ref.id,
    cycleId: cycle.cycleId,
    cycleName: cycle.cycleName,
    kind: 'manager',
    subjectEmployeeId: subject.employeeId,
    subjectName: subject.displayName,
    subjectEmail: subject.email,
    subjectDepartment: subject.department,
    reviewerUid: reviewer.uid,
    reviewerEmployeeId: reviewer.employeeId,
    // Store lowercased so the reviewer's own queue (which queries lowercased) finds it.
    reviewerEmail: reviewer.email.toLowerCase(),
    reviewerName: reviewer.displayName,
    status: 'not-started',
    selfAnswers: null,
    selfRatings: null,
    managerRatings: null,
    managerOverallRating: null,
    managerNotes: null,
    submittedAt: null,
    lockedAt: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await ref.set(doc);
  await adminDb
    .collection(HR.reviewCycles)
    .doc(cycle.cycleId)
    .update({ managerCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() });

  return { submissionId: ref.id, created: true };
}

/**
 * Submitted manager-evals where this employee is the SUBJECT, ordered oldest →
 * newest. Used by the home / performance dashboards to chart the user's rating
 * trajectory over time.
 */
export async function listSubmittedManagerEvalsForSubject(
  subjectEmployeeId: string
): Promise<ReviewSubmission[]> {
  const snap = await adminDb
    .collection(COL)
    .where('subjectEmployeeId', '==', subjectEmployeeId)
    .where('kind', '==', 'manager')
    .where('status', 'in', ['submitted', 'locked'])
    .get();
  // Drop forms locked unsubmitted at cycle close — a draft rating isn't a rating.
  const subs = snap.docs
    .map((d) => toSubmission(d.data() as ReviewSubmissionStored, { decryptNotes: false }))
    .filter(isSubmitted);
  // Sort by submission/lock time ASC. Falls back to createdAt for unsorted.
  subs.sort((a, b) => {
    const at = (a.submittedAt ?? a.lockedAt ?? a.createdAt)?.getTime() ?? 0;
    const bt = (b.submittedAt ?? b.lockedAt ?? b.createdAt)?.getTime() ?? 0;
    return at - bt;
  });
  return subs;
}

export async function getSubmission(
  submissionId: string,
  opts: { decryptNotes: boolean }
): Promise<ReviewSubmission | null> {
  const snap = await adminDb.collection(COL).doc(submissionId).get();
  if (!snap.exists) return null;
  return toSubmission(snap.data() as ReviewSubmissionStored, opts);
}

export async function getSubmissionStored(
  submissionId: string
): Promise<ReviewSubmissionStored | null> {
  const snap = await adminDb.collection(COL).doc(submissionId).get();
  if (!snap.exists) return null;
  return snap.data() as ReviewSubmissionStored;
}

/** Once a form is submitted (or locked), it is immutable. */
function ensureMutable(prev: ReviewSubmissionStored): void {
  if (prev.status === 'submitted') {
    throw new Error('This form has already been submitted and cannot be changed.');
  }
  if (prev.status === 'locked') {
    throw new Error('This cycle is closed. Form is read-only.');
  }
  const until = tsToDate(prev.reopenedUntil);
  if (until && Date.now() > until.getTime()) {
    throw new Error('The extra time to fill this form has ended. Form is read-only.');
  }
}

export async function saveSelfEval(args: {
  submissionId: string;
  input: SelfEvalInput;
  submit: boolean;
}): Promise<{ status: 'in-progress' | 'submitted' }> {
  const { submissionId, input, submit } = args;
  const ref = adminDb.collection(COL).doc(submissionId);
  const before = await ref.get();
  if (!before.exists) throw new Error('Submission not found');
  const prev = before.data() as ReviewSubmissionStored;
  if (prev.kind !== 'self') throw new Error('Wrong submission kind for self-eval');
  ensureMutable(prev);

  const update: Record<string, unknown> = {
    selfAnswers: input.answers,
    // Self-eval ratings are deprecated — always null on new writes.
    selfRatings: null,
    status: submit ? 'submitted' : 'in-progress',
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (submit) update.submittedAt = FieldValue.serverTimestamp();

  await ref.update(update);

  if (submit) await adjustCycleSubmittedCount(prev.cycleId, 'self', 1);
  return { status: submit ? 'submitted' : 'in-progress' };
}

export async function saveManagerEval(args: {
  submissionId: string;
  input: ManagerEvalInput;
  submit: boolean;
}): Promise<{ status: 'in-progress' | 'submitted'; overall: number }> {
  const { submissionId, input, submit } = args;
  const ref = adminDb.collection(COL).doc(submissionId);
  const before = await ref.get();
  if (!before.exists) throw new Error('Submission not found');
  const prev = before.data() as ReviewSubmissionStored;
  if (prev.kind !== 'manager') throw new Error('Wrong submission kind for manager-eval');
  ensureMutable(prev);

  const overall = computeManagerOverall(input.ratings);
  const contributions = input.contributions?.trim() || null;
  const improvements = input.improvements?.trim() || null;
  if (submit && (!contributions || !improvements)) {
    throw new Error('Answer both questions before submitting.');
  }

  const update: Record<string, unknown> = {
    managerRatings: input.ratings,
    managerOverallRating: overall,
    managerNotes: encryptOptional(input.notes),
    managerContributions: encryptOptional(contributions),
    managerImprovements: encryptOptional(improvements),
    managerAnswered: !!contributions && !!improvements,
    status: submit ? 'submitted' : 'in-progress',
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (submit) update.submittedAt = FieldValue.serverTimestamp();

  await ref.update(update);

  if (submit) await adjustCycleSubmittedCount(prev.cycleId, 'manager', 1);
  return { status: submit ? 'submitted' : 'in-progress', overall };
}

/**
 * Add the two written answers to a manager-eval that was submitted before the
 * questions existed. Only the answers change — ratings and status stay as
 * submitted. Allowed once, while the cycle is still open (not locked).
 */
export async function saveManagerAnswers(args: {
  submissionId: string;
  contributions: string;
  improvements: string;
}): Promise<void> {
  const ref = adminDb.collection(COL).doc(args.submissionId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Submission not found');
  const prev = snap.data() as ReviewSubmissionStored;
  if (prev.kind !== 'manager') throw new Error('Wrong submission kind for manager-eval');
  if (prev.status === 'locked') throw new Error('This cycle is closed. Form is read-only.');
  if (prev.status !== 'submitted') throw new Error('Fill the answers in the form and submit it.');
  if (prev.managerAnswered) throw new Error('These questions are already answered.');
  const contributions = args.contributions.trim();
  const improvements = args.improvements.trim();
  if (!contributions || !improvements) throw new Error('Answer both questions.');

  await ref.update({
    managerContributions: encryptOptional(contributions),
    managerImprovements: encryptOptional(improvements),
    managerAnswered: true,
    managerAnsweredAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/**
 * All manager-evals where this employee is the SUBJECT (any status).
 * Notes are decrypted so the employee can preview feedback inline.
 */
export async function listManagerEvalsForSubject(
  subjectEmployeeId: string,
): Promise<ReviewSubmission[]> {
  const snap = await adminDb
    .collection(COL)
    .where('subjectEmployeeId', '==', subjectEmployeeId)
    .where('kind', '==', 'manager')
    .get();
  const subs = snap.docs.map((d) =>
    toSubmission(d.data() as ReviewSubmissionStored, { decryptNotes: true }),
  );
  subs.sort((a, b) => {
    const at = (a.submittedAt ?? a.createdAt)?.getTime() ?? 0;
    const bt = (b.submittedAt ?? b.createdAt)?.getTime() ?? 0;
    return at - bt;
  });
  return subs;
}

export async function lockAllForCycle(cycleId: string): Promise<number> {
  const snap = await adminDb.collection(COL).where('cycleId', '==', cycleId).get();
  let batch = adminDb.batch();
  let opsInBatch = 0;
  let total = 0;
  for (const d of snap.docs) {
    const data = d.data() as ReviewSubmissionStored;
    if (data.status === 'locked') continue;
    batch.update(d.ref, {
      status: 'locked',
      lockedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    opsInBatch++;
    total++;
    if (opsInBatch >= 450) {
      await batch.commit();
      batch = adminDb.batch();
      opsInBatch = 0;
    }
  }
  if (opsInBatch > 0) await batch.commit();
  return total;
}
