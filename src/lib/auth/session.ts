import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { adminAuth } from '@/lib/firebase/admin';
import type { Permission, Role } from '@/lib/auth/roles';
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from '@/lib/auth/cookie';
import { DEV_TEST_PERMISSIONS, DEV_TEST_ROLES, isDevTestAccount } from '@/lib/auth/dev-test-accounts';

export { SESSION_COOKIE, SESSION_MAX_AGE_MS };

export interface CurrentUser {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  roles: Role[];
  permissions: Permission[];
}

export async function createSessionCookie(idToken: string): Promise<string> {
  return adminAuth.createSessionCookie(idToken, { expiresIn: SESSION_MAX_AGE_MS });
}

/**
 * Revocation (signed out everywhere / account disabled) needs a call to Firebase;
 * checking the cookie's signature doesn't. So every request verifies the signature,
 * and the Firebase revocation check runs at most every 5 minutes per person on each
 * server instance — a revoked session stops working within 5 minutes instead of on
 * the next click, and pages don't pay a Firebase round trip on every request.
 */
const REVOCATION_CHECK_MS = 5 * 60_000;
const lastRevocationCheck = new Map<string, number>();

/**
 * Per-request memoization. `requireUser`, `requirePermission`, layouts and
 * pages all call this — without `cache()` we'd verify the session cookie 3-5x
 * per request. With it, exactly once.
 */
export const getCurrentUser = cache(async function getCurrentUser(): Promise<CurrentUser | null> {
  const store = await cookies();
  const cookie = store.get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  try {
    let decoded = await adminAuth.verifySessionCookie(cookie, false);
    const now = Date.now();
    if (now - (lastRevocationCheck.get(decoded.uid) ?? 0) > REVOCATION_CHECK_MS) {
      decoded = await adminAuth.verifySessionCookie(cookie, true);
      if (lastRevocationCheck.size > 5000) lastRevocationCheck.clear();
      lastRevocationCheck.set(decoded.uid, now);
    }
    const testAccount = isDevTestAccount(decoded.email);
    const roles = testAccount ? DEV_TEST_ROLES : ((decoded.roles as Role[] | undefined) ?? []);
    const permissions = testAccount ? DEV_TEST_PERMISSIONS : ((decoded.perms as Permission[] | undefined) ?? []);
    return {
      uid: decoded.uid,
      email: decoded.email ?? '',
      displayName: (decoded.name as string | null) ?? null,
      photoURL: (decoded.picture as string | null) ?? null,
      roles,
      permissions,
    };
  } catch {
    return null;
  }
});

export async function requireCurrentUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error('UNAUTHENTICATED');
  }
  return user;
}
