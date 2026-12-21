import { PERMISSIONS, type Permission, type Role } from '@/lib/auth/roles';

/**
 * Local-only test logins (DEV_TEST_ACCOUNTS, comma-separated), for trying HR
 * features without a real person's record.
 *
 * Only under `next dev`: a production build ignores the setting even if it is
 * set. These accounts sign in without an employee record, get full access from
 * here rather than from the database, and write nothing about themselves to
 * Firestore: no hr_users record, no employee record, no audit-log entries.
 * Local and production share one Firestore, so this keeps them out of live data.
 */
export function devTestAccounts(): string[] {
  if (process.env.NODE_ENV === 'production') return [];
  return (process.env.DEV_TEST_ACCOUNTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isDevTestAccount(email: string | null | undefined): boolean {
  return !!email && devTestAccounts().includes(email.toLowerCase());
}

export const DEV_TEST_ROLES: Role[] = ['founder', 'hr'];
export const DEV_TEST_PERMISSIONS: Permission[] = [...PERMISSIONS];
