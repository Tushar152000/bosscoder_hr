import 'server-only';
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
