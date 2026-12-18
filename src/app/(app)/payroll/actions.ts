'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/guard';
import type { CurrentUser } from '@/lib/auth/session';
import { writeAuditLog, type AuditAction } from '@/lib/audit';
import { canUsePayroll, payrollVaultId } from '@/lib/payroll/config';
import {
  approveMember,
  createVault,
  deleteRun,
  getMember,
  getRun,
  getVault,
  rejoinWithRecovery,
  removeMember,
  replaceRecovery,
  requestMembership,
  saveRun,
} from '@/lib/payroll/store';
import { MONTH_RE, type PayrollRun } from '@/lib/payroll/types';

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

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function payrollUser(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!canUsePayroll(user)) throw new Error('FORBIDDEN');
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
  NOT_MEMBER: 'Unlock the vault first — you are not an active vault member.',
  VAULT_EXISTS: 'Someone already created this vault. Reload the page and request access instead.',
  NO_VAULT: 'The vault has not been created yet.',
  ALREADY_MEMBER: 'You already have access to this vault.',
  NOT_FOUND: 'That person has no access request.',
  NOT_PENDING: 'That person already has access.',
  STALE_REQUEST: 'Their request changed since this page loaded. Reload and compare the new safety code.',
  LAST_MEMBER: "You can't remove the last person who can open the vault.",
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
      .object({ month, box: sealedBox, sizeBytes: z.number().int().positive().max(1_000_000) })
      .strict()
      .parse(input);
    const version = await saveRun(vaultId, p.month, p.box, p.sizeBytes, who(user));
    await audit(user, 'payroll.upload', p.month, { version, sizeBytes: p.sizeBytes });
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
