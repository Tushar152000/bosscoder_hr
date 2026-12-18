import 'server-only';
import { adminDb, FieldValue } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import type {
  PayrollMember,
  PayrollMemberEnrolment,
  PayrollRun,
  PayrollRunMeta,
  PayrollVault,
  SealedBox,
  SealedForMember,
} from '@/lib/payroll/types';

/**
 * Firestore layout (all ciphertext; the server holds no key that opens it):
 *
 *   hr_payroll_vaults/{vaultId}                 keyCheck, recovery box, createdBy
 *   hr_payroll_vaults/{vaultId}/members/{uid}   passkey id, public key, sealed private key, sealed vault key
 *   hr_payroll_vaults/{vaultId}/runs/{YYYY-MM}  one sealed box per pay month
 */
const vaultRef = (vaultId: string) => adminDb.collection(HR.payrollVaults).doc(vaultId);
const membersCol = (vaultId: string) => vaultRef(vaultId).collection('members');
const runsCol = (vaultId: string) => vaultRef(vaultId).collection('runs');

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

export async function saveRun(
  vaultId: string,
  month: string,
  box: SealedBox,
  sizeBytes: number,
  by: Who,
): Promise<number> {
  return adminDb.runTransaction(async (tx) => {
    const ref = runsCol(vaultId).doc(month);
    const snap = await tx.get(ref);
    const version = (snap.exists ? (snap.data()!.version ?? 1) : 0) + 1;
    tx.set(ref, {
      box,
      sizeBytes,
      version,
      uploadedByEmail: by.email,
      uploadedByUid: by.uid,
      uploadedAt: FieldValue.serverTimestamp(),
    });
    return version;
  });
}

export async function deleteRun(vaultId: string, month: string): Promise<void> {
  await runsCol(vaultId).doc(month).delete();
}
