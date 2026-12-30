import 'server-only';
import { adminDb, FieldValue } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import type {
  PayrollDraftBox,
  PayrollMasterBox,
  PayrollMember,
  PayrollPaymentsBox,
  PayrollMemberEnrolment,
  PayrollRun,
  PayrollRunMeta,
  PayrollVault,
  PayslipKey,
  PayslipKeyEnrolment,
  PayslipMonth,
  PayslipUpload,
  SealedBox,
  SealedForEmployee,
  SealedForMember,
} from '@/lib/payroll/types';

/**
 * Firestore layout (all ciphertext; the server holds no key that opens it):
 *
 *   hr_payroll_vaults/{vaultId}                 keyCheck, recovery box, createdBy
 *   hr_payroll_vaults/{vaultId}/members/{uid}   passkey id, public key, sealed private key, sealed vault key
 *   hr_payroll_vaults/{vaultId}/runs/{YYYY-MM}  one sealed box per pay month
 *   hr_payroll_vaults/{vaultId}/drafts/{YYYY-MM}
 *                                               a month being prepared in the dashboard (sealed)
 *   hr_payroll_vaults/{vaultId}/payments/{YYYY-MM}
 *                                               one-off payments made outside monthly payroll (sealed)
 *   hr_payroll_vaults/{vaultId}/employees/{employeeId}/months/{YYYY-MM}
 *                                               that person's row: HR copy + their own copy
 *   hr_payroll_vaults/{vaultId}/payslipKeys/{uid}
 *                                               an employee's payslip passkey + public key
 */
const vaultRef = (vaultId: string) => adminDb.collection(HR.payrollVaults).doc(vaultId);
const membersCol = (vaultId: string) => vaultRef(vaultId).collection('members');
const runsCol = (vaultId: string) => vaultRef(vaultId).collection('runs');
const draftsCol = (vaultId: string) => vaultRef(vaultId).collection('drafts');
const paymentsCol = (vaultId: string) => vaultRef(vaultId).collection('payments');
const masterRef = (vaultId: string) => vaultRef(vaultId).collection('master').doc('current');
const slipMonthsCol = (vaultId: string, employeeId: string) =>
  vaultRef(vaultId).collection('employees').doc(employeeId).collection('months');
const payslipKeysCol = (vaultId: string) => vaultRef(vaultId).collection('payslipKeys');

type Data = FirebaseFirestore.DocumentData;

function ms(v: unknown): number | null {
  return v && typeof (v as FirebaseFirestore.Timestamp).toMillis === 'function'
    ? (v as FirebaseFirestore.Timestamp).toMillis()
    : null;
}

function toVault(vaultId: string, d: Data): PayrollVault {
  return {
    vaultId,
    keyCheck: d.keyCheck,
    recovery: d.recovery,
    createdAt: ms(d.createdAt),
    createdByEmail: d.createdByEmail ?? '',
  };
}

function toMember(uid: string, d: Data): PayrollMember {
  return {
    uid,
    email: d.email ?? '',
    displayName: d.displayName ?? '',
    status: d.status === 'active' ? 'active' : 'pending',
    credentialId: d.credentialId,
    prfSalt: d.prfSalt,
    rpId: d.rpId,
    publicKey: d.publicKey,
    safetyCode: d.safetyCode,
    sealedPrivateKey: d.sealedPrivateKey,
    sealedVaultKey: d.sealedVaultKey ?? null,
    requestedAt: ms(d.requestedAt),
    approvedAt: ms(d.approvedAt),
    approvedByEmail: d.approvedByEmail ?? null,
  };
}

function toRunMeta(month: string, d: Data): PayrollRunMeta {
  return {
    month,
    version: d.version ?? 1,
    uploadedByEmail: d.uploadedByEmail ?? '',
    uploadedAt: ms(d.uploadedAt),
    sizeBytes: d.sizeBytes ?? 0,
  };
}

export async function getVault(vaultId: string): Promise<PayrollVault | null> {
  const snap = await vaultRef(vaultId).get();
  return snap.exists ? toVault(vaultId, snap.data()!) : null;
}

export async function listMembers(vaultId: string): Promise<PayrollMember[]> {
  const snap = await membersCol(vaultId).get();
  return snap.docs
    .map((d) => toMember(d.id, d.data()))
    .sort((a, b) => (a.status === b.status ? a.email.localeCompare(b.email) : a.status === 'pending' ? -1 : 1));
}

export async function getMember(vaultId: string, uid: string): Promise<PayrollMember | null> {
  const snap = await membersCol(vaultId).doc(uid).get();
  return snap.exists ? toMember(uid, snap.data()!) : null;
}

export async function listRunMeta(vaultId: string): Promise<PayrollRunMeta[]> {
  // `box` is left out of the listing; each month is fetched (and logged) on its own.
  const snap = await runsCol(vaultId).select('version', 'uploadedByEmail', 'uploadedAt', 'sizeBytes').get();
  return snap.docs.map((d) => toRunMeta(d.id, d.data())).sort((a, b) => b.month.localeCompare(a.month));
}

export async function getRun(vaultId: string, month: string): Promise<PayrollRun | null> {
  const snap = await runsCol(vaultId).doc(month).get();
  if (!snap.exists) return null;
  const d = snap.data()!;
  return { ...toRunMeta(month, d), box: d.box };
}

interface Who {
  uid: string;
  email: string;
  displayName: string;
}

function memberDoc(who: Who, enrolment: PayrollMemberEnrolment) {
  return {
    email: who.email,
    displayName: who.displayName,
    credentialId: enrolment.credentialId,
    prfSalt: enrolment.prfSalt,
    rpId: enrolment.rpId,
    publicKey: enrolment.publicKey,
    safetyCode: enrolment.safetyCode,
    sealedPrivateKey: enrolment.sealedPrivateKey,
  };
}

/** Creates the vault with its creator as the first member. Fails if it already exists. */
export async function createVault(
  vaultId: string,
  input: { who: Who; enrolment: PayrollMemberEnrolment; sealedVaultKey: SealedForMember; keyCheck: string; recovery: SealedBox },
): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const ref = vaultRef(vaultId);
    if ((await tx.get(ref)).exists) throw new Error('VAULT_EXISTS');
    tx.set(ref, {
      keyCheck: input.keyCheck,
      recovery: input.recovery,
      createdAt: FieldValue.serverTimestamp(),
      createdByEmail: input.who.email,
      createdByUid: input.who.uid,
      version: 1,
    });
    tx.set(membersCol(vaultId).doc(input.who.uid), {
      ...memberDoc(input.who, input.enrolment),
      status: 'active',
      sealedVaultKey: input.sealedVaultKey,
      requestedAt: FieldValue.serverTimestamp(),
      approvedAt: FieldValue.serverTimestamp(),
      approvedByEmail: input.who.email,
    });
  });
}

/** Asks for access: stores this person's passkey and public key, without the vault key. */
export async function requestMembership(vaultId: string, who: Who, enrolment: PayrollMemberEnrolment): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const ref = membersCol(vaultId).doc(who.uid);
    const existing = await tx.get(ref);
    if (existing.exists && existing.data()!.status === 'active') throw new Error('ALREADY_MEMBER');
    tx.set(ref, {
      ...memberDoc(who, enrolment),
      status: 'pending',
      sealedVaultKey: null,
      requestedAt: FieldValue.serverTimestamp(),
      approvedAt: null,
      approvedByEmail: null,
    });
  });
}

/** An active member hands a pending one the vault key, sealed in their browser to the pending member's public key. */
export async function approveMember(
  vaultId: string,
  targetUid: string,
  expectedSafetyCode: string,
  sealedVaultKey: SealedForMember,
  approver: Who,
): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const ref = membersCol(vaultId).doc(targetUid);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND');
    const d = snap.data()!;
    if (d.status !== 'pending') throw new Error('NOT_PENDING');
    // The request changed since the approver's page loaded (new passkey) — make them look again.
    if (d.safetyCode !== expectedSafetyCode) throw new Error('STALE_REQUEST');
    tx.update(ref, {
      status: 'active',
      sealedVaultKey,
      approvedAt: FieldValue.serverTimestamp(),
      approvedByEmail: approver.email,
    });
  });
}

/** Replaces this person's own membership with a new passkey after they opened the vault with the recovery key. */
export async function rejoinWithRecovery(
  vaultId: string,
  who: Who,
  enrolment: PayrollMemberEnrolment,
  sealedVaultKey: SealedForMember,
): Promise<void> {
  await membersCol(vaultId).doc(who.uid).set({
    ...memberDoc(who, enrolment),
    status: 'active',
    sealedVaultKey,
    requestedAt: FieldValue.serverTimestamp(),
    approvedAt: FieldValue.serverTimestamp(),
    approvedByEmail: `${who.email} (recovery key)`,
  });
}

/** Swaps the recovery box for a new one (the old printed key stops working). */
export async function replaceRecovery(vaultId: string, recovery: SealedBox, by: Who): Promise<void> {
  await vaultRef(vaultId).update({
    recovery,
    recoveryRotatedAt: FieldValue.serverTimestamp(),
    recoveryRotatedByEmail: by.email,
  });
}

export async function removeMember(vaultId: string, targetUid: string): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const target = await tx.get(membersCol(vaultId).doc(targetUid));
    if (!target.exists) return;
    if (target.data()!.status === 'active') {
      const active = await tx.get(membersCol(vaultId).where('status', '==', 'active'));
      if (active.size <= 1) throw new Error('LAST_MEMBER');
    }
    tx.delete(target.ref);
  });
}

/**
 * Saves a month and, in the same transaction, each person's records for it.
 * People in the previous upload of this month but not in this one lose theirs.
 */
export async function saveRun(
  vaultId: string,
  month: string,
  box: SealedBox,
  sizeBytes: number,
  by: Who,
  slips: PayslipUpload[] = [],
): Promise<number> {
  return adminDb.runTransaction(async (tx) => {
    const ref = runsCol(vaultId).doc(month);
    const snap = await tx.get(ref);
    const prev = snap.exists ? snap.data()! : null;
    const version = (prev ? (prev.version ?? 1) : 0) + 1;
    const ids = slips.map((s) => s.employeeId);
    tx.set(ref, {
      box,
      sizeBytes,
      version,
      slipEmployeeIds: ids,
      uploadedByEmail: by.email,
      uploadedByUid: by.uid,
      uploadedAt: FieldValue.serverTimestamp(),
    });
    for (const s of slips) {
      tx.set(slipMonthsCol(vaultId, s.employeeId).doc(month), {
        hrBox: s.hrBox,
        selfBox: s.selfBox,
        version,
        uploadedAt: FieldValue.serverTimestamp(),
      });
    }
    const keep = new Set(ids);
    for (const old of (prev?.slipEmployeeIds as string[] | undefined) ?? []) {
      if (!keep.has(old)) tx.delete(slipMonthsCol(vaultId, old).doc(month));
    }
    return version;
  });
}

export async function deleteRun(vaultId: string, month: string): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const ref = runsCol(vaultId).doc(month);
    const snap = await tx.get(ref);
    for (const id of (snap.get('slipEmployeeIds') as string[] | undefined) ?? []) {
      tx.delete(slipMonthsCol(vaultId, id).doc(month));
    }
    tx.delete(ref);
  });
}

// ─── Drafts: a month being prepared ───────────────────────────────────────────

function toDraft(month: string, d: Data): PayrollDraftBox {
  return { month, box: d.box, version: d.version ?? 1, updatedAt: ms(d.updatedAt), updatedByEmail: d.updatedByEmail ?? '' };
}

export async function getDraft(vaultId: string, month: string): Promise<PayrollDraftBox | null> {
  const snap = await draftsCol(vaultId).doc(month).get();
  return snap.exists ? toDraft(month, snap.data()!) : null;
}

/** The latest draft before this month — fixed pay, PF and TDS carry forward from it. */
export async function getDraftBefore(vaultId: string, month: string): Promise<PayrollDraftBox | null> {
  // One doc per month, so listing the ids is cheap — and needs no composite index.
  const ids = (await draftsCol(vaultId).listDocuments()).map((d) => d.id).filter((id) => id < month).sort();
  const latest = ids.at(-1);
  return latest ? getDraft(vaultId, latest) : null;
}

/** Saves a draft only if nobody saved over the version the caller started from. */
export async function putDraft(
  vaultId: string,
  month: string,
  box: SealedBox,
  sizeBytes: number,
  expectedVersion: number,
  by: Who,
): Promise<number> {
  return adminDb.runTransaction(async (tx) => {
    const ref = draftsCol(vaultId).doc(month);
    const snap = await tx.get(ref);
    const current = snap.exists ? (snap.get('version') as number) ?? 1 : 0;
    if (current !== expectedVersion) throw new Error('DRAFT_CHANGED');
    tx.set(ref, {
      box,
      sizeBytes,
      version: current + 1,
      updatedByEmail: by.email,
      updatedByUid: by.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return current + 1;
  });
}

// ─── One-off payments ────────────────────────────────────────────────────────

export async function getPayments(vaultId: string, months: string[]): Promise<PayrollPaymentsBox[]> {
  if (!months.length) return [];
  const snaps = await adminDb.getAll(...months.map((m) => paymentsCol(vaultId).doc(m)));
  return snaps.filter((s) => s.exists).map((s) => toDraft(s.id, s.data()!));
}

/** Saves a month's payments only if nobody saved over the version the caller started from. */
export async function putPayments(
  vaultId: string,
  month: string,
  box: SealedBox,
  sizeBytes: number,
  expectedVersion: number,
  by: Who,
): Promise<number> {
  return adminDb.runTransaction(async (tx) => {
    const ref = paymentsCol(vaultId).doc(month);
    const snap = await tx.get(ref);
    const current = snap.exists ? (snap.get('version') as number) ?? 1 : 0;
    if (current !== expectedVersion) throw new Error('PAYMENTS_CHANGED');
    tx.set(ref, {
      box,
      sizeBytes,
      version: current + 1,
      updatedByEmail: by.email,
      updatedByUid: by.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return current + 1;
  });
}

// ─── Salary master ───────────────────────────────────────────────────────────

export async function getMaster(vaultId: string): Promise<PayrollMasterBox | null> {
  const snap = await masterRef(vaultId).get();
  if (!snap.exists) return null;
  const d = snap.data()!;
  return { box: d.box, version: d.version ?? 1, updatedAt: ms(d.updatedAt), updatedByEmail: d.updatedByEmail ?? '' };
}

/** Saves the master only if nobody saved over the version the caller started from. */
export async function putMaster(vaultId: string, box: SealedBox, sizeBytes: number, expectedVersion: number, by: Who): Promise<number> {
  return adminDb.runTransaction(async (tx) => {
    const ref = masterRef(vaultId);
    const snap = await tx.get(ref);
    const current = snap.exists ? (snap.get('version') as number) ?? 1 : 0;
    if (current !== expectedVersion) throw new Error('MASTER_CHANGED');
    tx.set(ref, {
      box,
      sizeBytes,
      version: current + 1,
      updatedByEmail: by.email,
      updatedByUid: by.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return current + 1;
  });
}

// ─── Payslips ─────────────────────────────────────────────────────────────────

function toSlip(month: string, d: Data, part: 'hr' | 'self' | 'meta'): PayslipMonth {
  return {
    month,
    version: d.version ?? 1,
    uploadedAt: ms(d.uploadedAt),
    ...(part === 'hr' ? { hrBox: d.hrBox } : {}),
    ...(part === 'self' ? { selfBox: d.selfBox ?? null } : {}),
  };
}

/** One person's months, oldest first. `part` picks which copy comes back (never both). */
export async function listSlips(vaultId: string, employeeId: string, part: 'hr' | 'self'): Promise<PayslipMonth[]> {
  const snap = await slipMonthsCol(vaultId, employeeId).get();
  return snap.docs.map((d) => toSlip(d.id, d.data(), part)).sort((a, b) => a.month.localeCompare(b.month));
}

/** Months (with HR's copy) whose employee copy is missing or sealed to another key. */
export async function listSlipsNeedingKey(
  vaultId: string,
  employeeId: string,
  keyId: string,
): Promise<{ month: string; version: number; hrBox: SealedBox }[]> {
  const snap = await slipMonthsCol(vaultId, employeeId).get();
  return snap.docs
    .filter((d) => (d.get('selfBox') as SealedForEmployee | null)?.keyId !== keyId)
    .map((d) => ({ month: d.id, version: d.get('version') ?? 1, hrBox: d.get('hrBox') as SealedBox }));
}

/** Stores re-sealed employee copies; skips any month re-uploaded since HR's browser read it. */
export async function putSelfBoxes(
  vaultId: string,
  updates: { employeeId: string; month: string; version: number; selfBox: SealedForEmployee }[],
): Promise<number> {
  let written = 0;
  for (let i = 0; i < updates.length; i += 200) {
    const chunk = updates.slice(i, i + 200);
    written += await adminDb.runTransaction(async (tx) => {
      const refs = chunk.map((u) => slipMonthsCol(vaultId, u.employeeId).doc(u.month));
      const snaps = await tx.getAll(...refs);
      let n = 0;
      snaps.forEach((snap, j) => {
        if (snap.exists && (snap.get('version') ?? 1) === chunk[j].version) {
          tx.update(refs[j], { selfBox: chunk[j].selfBox });
          n++;
        }
      });
      return n;
    });
  }
  return written;
}

function toPayslipKey(uid: string, d: Data): PayslipKey {
  return {
    uid,
    employeeId: d.employeeId,
    email: d.email ?? '',
    credentialId: d.credentialId,
    prfSalt: d.prfSalt,
    rpId: d.rpId,
    publicKey: d.publicKey,
    keyId: d.keyId,
    sealedPrivateKey: d.sealedPrivateKey,
    createdAt: ms(d.createdAt),
  };
}

export async function getPayslipKey(vaultId: string, uid: string): Promise<(PayslipKey & { cert: string }) | null> {
  const snap = await payslipKeysCol(vaultId).doc(uid).get();
  return snap.exists ? { ...toPayslipKey(uid, snap.data()!), cert: snap.get('cert') ?? '' } : null;
}

export async function listPayslipKeys(vaultId: string): Promise<(PayslipKey & { cert: string })[]> {
  const snap = await payslipKeysCol(vaultId).get();
  return snap.docs.map((d) => ({ ...toPayslipKey(d.id, d.data()), cert: d.get('cert') ?? '' }));
}

/** Replaces this person's payslip key (a new device starts fresh; HR's browser re-shares past months). */
export async function putPayslipKey(
  vaultId: string,
  who: { uid: string; email: string; employeeId: string },
  enrolment: PayslipKeyEnrolment,
  cert: string,
): Promise<void> {
  await payslipKeysCol(vaultId).doc(who.uid).set({
    employeeId: who.employeeId,
    email: who.email,
    credentialId: enrolment.credentialId,
    prfSalt: enrolment.prfSalt,
    rpId: enrolment.rpId,
    publicKey: enrolment.publicKey,
    keyId: enrolment.keyId,
    sealedPrivateKey: enrolment.sealedPrivateKey,
    cert,
    createdAt: FieldValue.serverTimestamp(),
  });
}
