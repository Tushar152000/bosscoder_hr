'use server';

import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/guard';
import type { CurrentUser } from '@/lib/auth/session';
import { writeAuditLog } from '@/lib/audit';
import { getHrUser } from '@/lib/firestore/users';
import { sendMail } from '@/lib/email/mailer';
import { appBaseUrl } from '@/lib/app-url';
import { certifyPayslipKey, payrollVaultId, payslipsEnabledFor } from '@/lib/payroll/config';
import { listSlips, putPayslipKey } from '@/lib/payroll/store';
import type { PayslipMonth } from '@/lib/payroll/types';

/*
 * An employee's own payslips. The server stores and returns ciphertext only:
 * each month is sealed in HR's browser to the employee's own key, which only
 * their passkey opens. An employee can only ever read their own records — the
 * employee id always comes from their login, never from the request.
 */

export type PayslipActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const b64 = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const ecPublicKey = z
  .object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().max(64), y: z.string().max(64) })
  .strict();
const enrolment = z
  .object({
    credentialId: b64(2048),
    prfSalt: b64(64),
    rpId: z.string().min(1).max(253),
    publicKey: ecPublicKey,
    keyId: z.string().regex(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/),
    sealedPrivateKey: z.object({ iv: b64(32), ct: b64(1024) }).strict(),
  })
  .strict();

const MESSAGES: Record<string, string> = {
  FORBIDDEN: "Payslips aren't available for your account yet.",
  NO_EMPLOYEE: "Your login isn't linked to an employee record yet. Ask HR.",
  PAYSLIPS_OFF: "Payslips aren't switched on yet.",
};

async function run<T>(fn: () => Promise<T>): Promise<PayslipActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof z.ZodError) return { ok: false, error: 'The request was malformed.' };
    const code = (e as Error).message;
    if (MESSAGES[code]) return { ok: false, error: MESSAGES[code] };
    console.error('[payslips]', e);
    return { ok: false, error: 'Something went wrong. Nothing was changed.' };
  }
}

/** The signed-in employee and their employee id (from their login record, never from the request). */
async function me(): Promise<{ user: CurrentUser; employeeId: string; vaultId: string }> {
  const user = await requireUser();
  if (!payslipsEnabledFor(user)) throw new Error('FORBIDDEN');
  const employeeId = (await getHrUser(user.uid))?.employeeId;
  if (!employeeId) throw new Error('NO_EMPLOYEE');
  return { user, employeeId, vaultId: payrollVaultId() };
}

/**
 * Called before Touch ID creates a passkey. If this tab's code is out of date the
 * call fails as a stale action, so the page reloads before a passkey is made
 * that the server would never record.
 */
export async function payslipsPagePingAction(): Promise<PayslipActionResult> {
  return run(async () => {
    await me();
    return undefined;
  });
}

/** Sets up (or replaces) this employee's payslip key. Emails them, so a key they didn't make gets noticed. */
export async function registerPayslipKeyAction(input: unknown): Promise<PayslipActionResult> {
  return run(async () => {
    const { user, employeeId, vaultId } = await me();
    const p = z.object({ enrolment }).strict().parse(input);
    const cert = certifyPayslipKey({ vaultId, uid: user.uid, employeeId, publicKey: p.enrolment.publicKey, keyId: p.enrolment.keyId });
    await putPayslipKey(vaultId, { uid: user.uid, email: user.email, employeeId }, p.enrolment, cert);
    await writeAuditLog({
      actorUid: user.uid,
      actorEmail: user.email,
      action: 'payslip.key_register',
      resource: { type: 'payslip', id: employeeId },
      metadata: { vaultId, keyId: p.enrolment.keyId, rpId: p.enrolment.rpId },
    }).catch((e) => console.error('[payslips] audit log failed', e));
    await notifyKeyRegistered(user, p.enrolment.keyId, p.enrolment.rpId).catch((e) =>
      console.error('[payslips] notification email failed', e),
    );
    revalidatePath('/payslips');
    return undefined;
  });
}

/** This employee's own sealed payslips (their copy only). */
export async function getMyPayslipsAction(): Promise<PayslipActionResult<PayslipMonth[]>> {
  return run(async () => {
    const { user, employeeId, vaultId } = await me();
    const months = await listSlips(vaultId, employeeId, 'self');
    await writeAuditLog({
      actorUid: user.uid,
      actorEmail: user.email,
      action: 'payslip.view',
      resource: { type: 'payslip', id: employeeId },
      metadata: { vaultId, months: months.length },
    }).catch((e) => console.error('[payslips] audit log failed', e));
    return months;
  });
}

async function notifyKeyRegistered(user: CurrentUser, keyId: string, rpId: string) {
  const name = user.displayName?.split(' ')[0] || 'there';
  const link = `${appBaseUrl()}/payslips`;
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const text = [
    `Hi ${name},`,
    '',
    `Payslip access was set up for your account on ${when} IST (${rpId}, key ${keyId}).`,
    'From now on your payslips are locked to that device’s fingerprint.',
    '',
    "If this wasn't you, tell HR straight away — and set up access again yourself so the old key stops working.",
    '',
    link,
  ].join('\n');
  const html = `<p>Hi ${escapeHtml(name)},</p>
<p>Payslip access was set up for your account on <b>${escapeHtml(when)} IST</b> (${escapeHtml(rpId)}, key <code>${escapeHtml(keyId)}</code>).
From now on your payslips are locked to that device's fingerprint.</p>
<p><b>If this wasn't you</b>, tell HR straight away — and set up access again yourself so the old key stops working.</p>
<p><a href="${link}">Open My payslips</a></p>`;
  await sendMail({ to: user.email, subject: 'Payslip access was set up on your account', text, html });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
