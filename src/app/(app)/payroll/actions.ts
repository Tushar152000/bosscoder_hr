'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/guard';
import type { CurrentUser } from '@/lib/auth/session';
import { writeAuditLog, type AuditAction } from '@/lib/audit';
import { canUsePayroll, payrollVaultId, payslipKeyCertValid } from '@/lib/payroll/config';
import { requestIsMobile } from '@/lib/payroll/device-server';
import { adminDb } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';
import { leaveDates } from '@/lib/leave-days';
import {
  approveMember,
  createVault,
  deleteRun,
  getDraft,
  getDraftBefore,
  getMaster,
  getMember,
  getPayments,
  getRun,
  putDraft,
  putMaster,
  putPayments,
  getVault,
  listPayslipKeys,
  listSlips,
  listSlipsNeedingKey,
  putSelfBoxes,
  rejoinWithRecovery,
  removeMember,
  replaceRecovery,
  requestMembership,
  saveRun,
} from '@/lib/payroll/store';
import {
  MONTH_RE,
  type PayrollDraftBox,
  type PayrollMasterBox,
  type PayrollPaymentsBox,
  type PayrollRun,
  type PayslipKeyPublic,
  type PayslipMonth,
  type StaleSelfSlip,
} from '@/lib/payroll/types';

/*
 * Every action here moves ciphertext only. The browser encrypts before calling
 * and decrypts after; nothing the server receives or returns can be opened
 * without a vault member's passkey.
 */

export type PayrollActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

// ─── Input shapes ─────────────────────────────────────────────────────────────

const b64 = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const sealedBox = z.object({ iv: b64(32), ct: b64(1_000_000) }).strict();
const ecPublicKey = z
  .object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().max(64), y: z.string().max(64) })
  .strict();
const sealedForMember = sealedBox.extend({ epk: ecPublicKey }).strict();
const enrolment = z
  .object({
    credentialId: b64(2048),
    prfSalt: b64(64),
    rpId: z.string().min(1).max(253),
    publicKey: ecPublicKey,
    safetyCode: z.string().regex(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/),
    sealedPrivateKey: sealedBox.extend({ ct: b64(1024) }),
  })
  .strict();
const month = z.string().regex(MONTH_RE);
const employeeId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const keyId = z.string().regex(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
const slipBox = z.object({ iv: b64(32), ct: b64(100_000) }).strict();
const selfBox = slipBox.extend({ epk: ecPublicKey, keyId }).strict();
const slipUpload = z.object({ employeeId, hrBox: slipBox, selfBox: selfBox.nullable() }).strict();

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function payrollUser(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!canUsePayroll(user)) throw new Error('FORBIDDEN');
  if (await requestIsMobile()) throw new Error('MOBILE');
  return user;
}

/** The caller, who must already hold the vault key. */
async function activeMember(): Promise<{ user: CurrentUser; vaultId: string }> {
  const user = await payrollUser();
  const vaultId = payrollVaultId();
  const me = await getMember(vaultId, user.uid);
  if (me?.status !== 'active') throw new Error('NOT_MEMBER');
  return { user, vaultId };
}

function who(user: CurrentUser) {
  return { uid: user.uid, email: user.email, displayName: user.displayName ?? user.email };
}

/**
 * Employees' payslip keys that HR's browser may share payslips with: signed by
 * this server when the employee registered it, and still belonging to the
 * login linked to that employee record. Anything else is ignored.
 */
async function certifiedPayslipKeys(vaultId: string): Promise<PayslipKeyPublic[]> {
  const keys = await listPayslipKeys(vaultId);
  if (!keys.length) return [];
  const users = await adminDb.getAll(...keys.map((k) => adminDb.collection(HR.users).doc(k.uid)));
  const linked = new Map(users.map((u) => [u.id, u.exists ? (u.get('employeeId') as string | null) : null]));
  return keys
    .filter((k) => linked.get(k.uid) === k.employeeId && payslipKeyCertValid({ vaultId, ...k }, k.cert))
    .map(({ uid, employeeId, publicKey, keyId }) => ({ uid, employeeId, publicKey, keyId }));
}

async function audit(user: CurrentUser, action: AuditAction, id: string, metadata: Record<string, unknown> = {}) {
  await writeAuditLog({
    actorUid: user.uid,
    actorEmail: user.email,
    action,
    resource: { type: 'payroll', id },
    metadata: { vaultId: payrollVaultId(), ...metadata },
  }).catch((e) => console.error('[payroll] audit log failed', e));
}

const MESSAGES: Record<string, string> = {
  FORBIDDEN: "You don't have access to Payroll.",
  MOBILE: 'Payroll only works on a laptop or desktop.',
  NOT_MEMBER: 'Unlock the vault first — you are not an active vault member.',
  VAULT_EXISTS: 'Someone already created this vault. Reload the page and request access instead.',
  NO_VAULT: 'The vault has not been created yet.',
  ALREADY_MEMBER: 'You already have access to this vault.',
  NOT_FOUND: 'That person has no access request.',
  NOT_PENDING: 'That person already has access.',
  STALE_REQUEST: 'Their request changed since this page loaded. Reload and compare the new safety code.',
  LAST_MEMBER: "You can't remove the last person who can open the vault.",
  DRAFT_CHANGED: 'Someone else saved this while you were editing. Reload to see their version.',
  PAYMENTS_CHANGED: 'Someone else changed these payments just now. Try again.',
  MASTER_CHANGED: 'Someone else updated the salary master just now. Try again.',
};

async function run<T>(fn: () => Promise<T>): Promise<PayrollActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    unstable_rethrow(e); // let Next's redirects (e.g. signed out) through
    if (e instanceof z.ZodError) return { ok: false, error: 'The request was malformed.' };
    const code = (e as Error).message;
    if (MESSAGES[code]) return { ok: false, error: MESSAGES[code] };
    console.error('[payroll]', e);
    return { ok: false, error: 'Something went wrong. Nothing was changed.' };
  }
}

// ─── Vault and members ────────────────────────────────────────────────────────

/** Called before Touch ID creates a passkey: a stale tab fails here and reloads, instead of leaving an unused passkey. */
export async function payrollPagePingAction(): Promise<PayrollActionResult> {
  return run(async () => {
    await payrollUser();
    return undefined;
  });
}

export async function createVaultAction(input: unknown): Promise<PayrollActionResult> {
  return run(async () => {
    const user = await payrollUser();
    const p = z
      .object({ enrolment, sealedVaultKey: sealedForMember, keyCheck: z.string().regex(/^[0-9a-f]{32}$/), recovery: sealedBox })
      .strict()
      .parse(input);
    const vaultId = payrollVaultId();
    await createVault(vaultId, { who: who(user), ...p });
    await audit(user, 'payroll.vault_create', vaultId, { rpId: p.enrolment.rpId });
    revalidatePath('/payroll');
    return undefined;
  });
}

export async function requestAccessAction(input: unknown): Promise<PayrollActionResult> {
  return run(async () => {
    const user = await payrollUser();
    const p = z.object({ enrolment }).strict().parse(input);
    const vaultId = payrollVaultId();
    if (!(await getVault(vaultId))) throw new Error('NO_VAULT');
    await requestMembership(vaultId, who(user), p.enrolment);
    await audit(user, 'payroll.member_request', user.uid, { safetyCode: p.enrolment.safetyCode });
    revalidatePath('/payroll');
    return undefined;
  });
}

export async function approveMemberAction(input: unknown): Promise<PayrollActionResult> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z
      .object({ uid: z.string().min(1).max(128), safetyCode: z.string().max(14), sealedVaultKey: sealedForMember })
      .strict()
      .parse(input);
    await approveMember(vaultId, p.uid, p.safetyCode, p.sealedVaultKey, who(user));
    await audit(user, 'payroll.member_approve', p.uid, { safetyCode: p.safetyCode });
    revalidatePath('/payroll');
    return undefined;
  });
}

export async function removeMemberAction(input: unknown): Promise<PayrollActionResult> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z.object({ uid: z.string().min(1).max(128) }).strict().parse(input);
    await removeMember(vaultId, p.uid);
    await audit(user, 'payroll.member_remove', p.uid);
    revalidatePath('/payroll');
    return undefined;
  });
}

/**
 * After opening the vault with the printed recovery key, a person enrols a new
 * passkey and seals the vault key to it. The server can't check the recovery
 * key (it never sees it) — but a membership whose sealed key is wrong opens
 * nothing, and every browser checks `keyCheck` on unlock.
 */
export async function rejoinWithRecoveryAction(input: unknown): Promise<PayrollActionResult> {
  return run(async () => {
    const user = await payrollUser();
    const p = z.object({ enrolment, sealedVaultKey: sealedForMember }).strict().parse(input);
    const vaultId = payrollVaultId();
    if (!(await getVault(vaultId))) throw new Error('NO_VAULT');
    await rejoinWithRecovery(vaultId, who(user), p.enrolment, p.sealedVaultKey);
    await audit(user, 'payroll.member_recover', user.uid, { safetyCode: p.enrolment.safetyCode });
    revalidatePath('/payroll');
    return undefined;
  });
}

/** A member made a new printed recovery key in their browser; the old one stops working. */
export async function rotateRecoveryKeyAction(input: unknown): Promise<PayrollActionResult> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z.object({ recovery: sealedBox }).strict().parse(input);
    await replaceRecovery(vaultId, p.recovery, who(user));
    await audit(user, 'payroll.recovery_rotate', vaultId);
    revalidatePath('/payroll');
    return undefined;
  });
}

/** Called by the browser after a successful fingerprint unlock, for the audit trail. */
export async function recordUnlockAction(): Promise<PayrollActionResult> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    await audit(user, 'payroll.unlock', vaultId);
    return undefined;
  });
}

// ─── Monthly payroll ──────────────────────────────────────────────────────────

export async function savePayrollRunAction(input: unknown): Promise<PayrollActionResult<{ version: number }>> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z
      .object({
        month,
        box: sealedBox,
        sizeBytes: z.number().int().positive().max(1_000_000),
        slips: z.array(slipUpload).max(450).default([]),
      })
      .strict()
      .parse(input);
    // One record per person, and an employee copy only for that person's current, signed key.
    const keyOf = new Map((await certifiedPayslipKeys(vaultId)).map((k) => [k.employeeId, k.keyId]));
    const seen = new Set<string>();
    const slips = p.slips
      .filter((sl) => !seen.has(sl.employeeId) && seen.add(sl.employeeId))
      .map((sl) => ({ ...sl, selfBox: sl.selfBox && keyOf.get(sl.employeeId) === sl.selfBox.keyId ? sl.selfBox : null }));
    const version = await saveRun(vaultId, p.month, p.box, p.sizeBytes, who(user), slips);
    await audit(user, 'payroll.upload', p.month, {
      version,
      sizeBytes: p.sizeBytes,
      people: slips.length,
      sharedWithEmployees: slips.filter((sl) => sl.selfBox).length,
    });
    revalidatePath('/payroll');
    return { version };
  });
}

export async function getPayrollRunAction(input: unknown): Promise<PayrollActionResult<PayrollRun | null>> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z.object({ month }).strict().parse(input);
    const found = await getRun(vaultId, p.month);
    if (found) await audit(user, 'payroll.view', p.month, { version: found.version });
    return found;
  });
}

export async function deletePayrollRunAction(input: unknown): Promise<PayrollActionResult> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z.object({ month }).strict().parse(input);
    await deleteRun(vaultId, p.month);
    await audit(user, 'payroll.delete', p.month);
    revalidatePath('/payroll');
    return undefined;
  });
}

// ─── Payslips (per-person records) ────────────────────────────────────────────

/** Public keys of employees who set up payslip access — HR's browser seals their copies to these. */
export async function getPayslipKeysAction(): Promise<PayrollActionResult<PayslipKeyPublic[]>> {
  return run(async () => {
    const { vaultId } = await activeMember();
    return certifiedPayslipKeys(vaultId);
  });
}

/** Months an employee can't open yet (set up access later, or on a new device). HR's browser re-seals them. */
export async function getStaleSelfSlipsAction(): Promise<PayrollActionResult<StaleSelfSlip[]>> {
  return run(async () => {
    const { vaultId } = await activeMember();
    const out: StaleSelfSlip[] = [];
    for (const key of await certifiedPayslipKeys(vaultId)) {
      for (const m of await listSlipsNeedingKey(vaultId, key.employeeId, key.keyId)) {
        out.push({ employeeId: key.employeeId, month: m.month, version: m.version, hrBox: m.hrBox, key });
        if (out.length >= 600) return out; // the rest go next time
      }
    }
    return out;
  });
}

export async function saveSelfSlipsAction(input: unknown): Promise<PayrollActionResult<{ shared: number }>> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z
      .object({
        updates: z
          .array(z.object({ employeeId, month, version: z.number().int().positive(), selfBox }).strict())
          .max(600),
      })
      .strict()
      .parse(input);
    const keyOf = new Map((await certifiedPayslipKeys(vaultId)).map((k) => [k.employeeId, k.keyId]));
    const updates = p.updates.filter((u) => keyOf.get(u.employeeId) === u.selfBox.keyId);
    const shared = await putSelfBoxes(vaultId, updates);
    if (shared) {
      await audit(user, 'payroll.payslips_share', vaultId, {
        months: shared,
        people: new Set(updates.map((u) => u.employeeId)).size,
      });
    }
    return { shared };
  });
}

/** HR's copy of every month for one person — for their salary history. */
export async function getPersonSlipsAction(input: unknown): Promise<PayrollActionResult<PayslipMonth[]>> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z.object({ employeeId }).strict().parse(input);
    const months = await listSlips(vaultId, p.employeeId, 'hr');
    await audit(user, 'payroll.view_person', p.employeeId, { months: months.length });
    return months;
  });
}

// ─── Preparing a month's payroll in the dashboard ─────────────────────────────

/** This month's draft (if any) and the latest earlier one, whose fixed pay, PF and TDS carry forward. */
export async function getPayrollDraftAction(
  input: unknown,
): Promise<PayrollActionResult<{ current: PayrollDraftBox | null; previous: PayrollDraftBox | null }>> {
  return run(async () => {
    const { vaultId } = await activeMember();
    const p = z.object({ month }).strict().parse(input);
    const [current, previous] = await Promise.all([getDraft(vaultId, p.month), getDraftBefore(vaultId, p.month)]);
    return { current, previous };
  });
}

export async function savePayrollDraftAction(input: unknown): Promise<PayrollActionResult<{ version: number }>> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z
      .object({
        month,
        box: sealedBox,
        sizeBytes: z.number().int().positive().max(1_000_000),
        expectedVersion: z.number().int().min(0),
      })
      .strict()
      .parse(input);
    const version = await putDraft(vaultId, p.month, p.box, p.sizeBytes, p.expectedVersion, who(user));
    await audit(user, 'payroll.draft_save', p.month, { version, sizeBytes: p.sizeBytes });
    return { version };
  });
}

/** One-off payments for the given months — sealed; only vault members can open them. */
export async function getPaymentsAction(input: unknown): Promise<PayrollActionResult<PayrollPaymentsBox[]>> {
  return run(async () => {
    const { vaultId } = await activeMember();
    const p = z.object({ months: z.array(month).max(12) }).strict().parse(input);
    return getPayments(vaultId, p.months);
  });
}

export async function savePaymentsAction(input: unknown): Promise<PayrollActionResult<{ version: number }>> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z
      .object({
        month,
        box: sealedBox,
        sizeBytes: z.number().int().positive().max(1_000_000),
        expectedVersion: z.number().int().min(0),
        change: z.enum(['add', 'import', 'edit', 'delete', 'paid', 'unpaid']),
        count: z.number().int().min(0).max(10_000),
      })
      .strict()
      .parse(input);
    const version = await putPayments(vaultId, p.month, p.box, p.sizeBytes, p.expectedVersion, who(user));
    await audit(user, 'payroll.payments_save', p.month, { version, change: p.change, count: p.count });
    return { version };
  });
}

/** The salary master (fixed salary, PF, TDS per person) — sealed; only vault members can open it. */
export async function getPayrollMasterAction(): Promise<PayrollActionResult<PayrollMasterBox | null>> {
  return run(async () => {
    const { vaultId } = await activeMember();
    return getMaster(vaultId);
  });
}

export async function savePayrollMasterAction(input: unknown): Promise<PayrollActionResult<{ version: number }>> {
  return run(async () => {
    const { user, vaultId } = await activeMember();
    const p = z
      .object({
        box: sealedBox,
        sizeBytes: z.number().int().positive().max(2_000_000),
        expectedVersion: z.number().int().min(0),
        people: z.number().int().min(0).max(10_000),
        reason: z.enum(['sheet', 'finalise']),
      })
      .strict()
      .parse(input);
    const version = await putMaster(vaultId, p.box, p.sizeBytes, p.expectedVersion, who(user));
    await audit(user, 'payroll.master_save', vaultId, { version, people: p.people, reason: p.reason });
    return { version };
  });
}

/**
 * Approved unpaid leave per employee in a month (Unpaid Leave = 1 day, Unpaid
 * Half Day = 0.5), from the Leave module. No salary data — only day counts.
 */
export async function getUnpaidLeaveAction(input: unknown): Promise<PayrollActionResult<Record<string, number>>> {
  return run(async () => {
    await activeMember();
    const p = z.object({ month }).strict().parse(input);
    const snap = await adminDb.collection(HR.leaveRequests).where('leaveType', 'in', ['unpaid', 'unpaid-half']).get();
    const out: Record<string, number> = {};
    for (const d of snap.docs) {
      const l = d.data() as { employeeId?: string; status?: string; leaveType: string; fromDate: string; toDate: string; dates?: string[] };
      if (l.status !== 'approved' || !l.employeeId || !l.fromDate || !l.toDate) continue;
      const days = leaveDates(l).filter((x) => x.startsWith(p.month)).length;
      if (!days) continue;
      out[l.employeeId] = (out[l.employeeId] ?? 0) + days * (l.leaveType === 'unpaid-half' ? 0.5 : 1);
    }
    return out;
  });
}
