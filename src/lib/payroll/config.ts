import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CurrentUser } from '@/lib/auth/session';

/**
 * Which vault this deployment opens. Staging and production share one
 * Firestore project, so each environment gets its own vault: a developer's
 * test vault (localhost / staging) can never be confused with HR's.
 *
 *   PAYROLL_VAULT_ID set → that
 *   APP_ENV=staging      → "staging"
 *   next dev / LOCAL_DEV → "dev"
 *   otherwise            → "main"  (production — the one HR sets up)
 */
export function payrollVaultId(): string {
  const explicit = process.env.PAYROLL_VAULT_ID?.trim();
  if (explicit) return explicit;
  if (process.env.APP_ENV === 'staging') return 'staging';
  if (process.env.NODE_ENV !== 'production' || process.env.LOCAL_DEV === 'true') return 'dev';
  return 'main';
}

/**
 * Who may open the Payroll page at all: PAYROLL_ALLOWED_EMAILS, comma-separated.
 * Unset means nobody — the feature is off. This only decides who sees the page
 * and can fetch ciphertext; reading payroll still needs a vault member's passkey.
 */
export function payrollAllowedEmails(): string[] {
  return (process.env.PAYROLL_ALLOWED_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function canUsePayroll(user: Pick<CurrentUser, 'email'> | null | undefined): boolean {
  if (!user?.email) return false;
  return payrollAllowedEmails().includes(user.email.toLowerCase());
}

/**
 * Who can open "My payslips": PAYSLIPS_ALLOWED_EMAILS, comma-separated, or "*"
 * for every employee. Unset means the page is off.
 */
export function payslipsEnabledFor(user: Pick<CurrentUser, 'email'> | null | undefined): boolean {
  if (!user?.email || !payslipCertSecret()) return false;
  const raw = (process.env.PAYSLIPS_ALLOWED_EMAILS ?? '').trim();
  if (raw === '*') return true;
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(user.email.toLowerCase());
}

/**
 * Signs each employee's payslip key when they register it through the app.
 * A key written straight into the database (without this secret) carries no
 * valid signature, so HR's browser is never handed it to share payslips with.
 */
function payslipCertSecret(): string | null {
  const s = process.env.PAYSLIP_KEY_SECRET?.trim();
  return s && s.length >= 32 ? s : null;
}

export function certifyPayslipKey(k: { vaultId: string; uid: string; employeeId: string; publicKey: JsonWebKey; keyId: string }): string {
  const secret = payslipCertSecret();
  if (!secret) throw new Error('PAYSLIPS_OFF');
  return createHmac('sha256', secret)
    .update(['payslip-key/v1', k.vaultId, k.uid, k.employeeId, k.publicKey.x, k.publicKey.y, k.keyId].join('|'))
    .digest('hex');
}

export function payslipKeyCertValid(
  k: { vaultId: string; uid: string; employeeId: string; publicKey: JsonWebKey; keyId: string },
  cert: string,
): boolean {
  if (!payslipCertSecret() || !/^[0-9a-f]{64}$/.test(cert)) return false;
  const want = Buffer.from(certifyPayslipKey(k), 'hex');
  return timingSafeEqual(want, Buffer.from(cert, 'hex'));
}
