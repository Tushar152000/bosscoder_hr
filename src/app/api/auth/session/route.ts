import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase/admin';
import { claimsMatch, ensureUserAndSyncClaims } from '@/lib/auth/claims';
import { isEmailAllowed } from '@/lib/auth/roles';
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from '@/lib/auth/cookie';
import { createSessionCookie } from '@/lib/auth/session';
import { writeAuditLog } from '@/lib/audit';
import { checkSignInAllowed } from '@/lib/auth/sign-in-gate';
import { isDevTestAccount } from '@/lib/auth/dev-test-accounts';

export const runtime = 'nodejs';

/**
 * Exchanges a Firebase ID token for a session cookie.
 *
 * Refused (403) unless HR has set the person up — see checkSignInAllowed.
 * Normal call: provisions/links the user, syncs custom claims, sets the cookie and
 * returns `needsRefresh` — true only when the claims had to change, in which case the
 * client refreshes its ID token and calls again with `phase: 'finalize'` so the cookie
 * carries the new claims. Returning users with unchanged claims finish in one call.
 */
export async function POST(req: NextRequest) {
  let body: { idToken?: string; phase?: 'finalize' };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const idToken = body.idToken;
  if (!idToken) {
    return NextResponse.json({ error: 'Missing idToken' }, { status: 400 });
  }

  let decoded;
  try {
    // No revocation check here: this token was minted seconds ago by the Google
    // sign-in, so it can't predate a revocation — the check would only add a round
    // trip to Firebase on every login. Session cookies are still checked for
    // revocation on every request (lib/auth/session.ts).
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }

  if (!decoded.email || !decoded.email_verified) {
    return NextResponse.json({ error: 'Email not verified' }, { status: 403 });
  }
  if (!isEmailAllowed(decoded.email)) {
    return NextResponse.json(
      { error: 'Email domain not permitted for this portal' },
      { status: 403 }
    );
  }

  // Local-only test login: no employee record, and nothing written to Firestore
  // (no hr_users record, no claims, no audit entry). See dev-test-accounts.ts.
  if (isDevTestAccount(decoded.email)) {
    const res = NextResponse.json({ ok: true, needsRefresh: false });
    res.cookies.set(SESSION_COOKIE, await createSessionCookie(idToken), {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_MAX_AGE_MS / 1000,
    });
    return res;
  }

  // Only people HR has set up may sign in (checked on both phases, so the
  // finalize call can't be used to skip it).
  const blocked = await checkSignInAllowed(decoded.email);
  if (blocked) {
    console.warn('[auth] sign-in refused:', blocked.code, decoded.email);
    return NextResponse.json({ error: blocked.error, code: blocked.code }, { status: 403 });
  }

  // Finalize: the refreshed token already carries the claims written by the first
  // call — just mint the cookie. Anything else goes through the full login path.
  const tokenClaims = { hr: decoded.hr, roles: decoded.roles, perms: decoded.perms };
  const isFinalize =
    body.phase === 'finalize' &&
    claimsMatch(tokenClaims, (decoded.roles as string[]) ?? [], (decoded.perms as string[]) ?? []);

  let needsRefresh = false;
  let sessionCookie: string;
  if (isFinalize) {
    sessionCookie = await createSessionCookie(idToken);
  } else {
    const { claimsChanged } = await ensureUserAndSyncClaims({
      uid: decoded.uid,
      email: decoded.email,
      displayName: (decoded.name as string | null) ?? null,
      photoURL: (decoded.picture as string | null) ?? null,
      tokenClaims,
    });
    needsRefresh = claimsChanged;

    // If claims changed, this cookie is replaced by the finalize call.
    [sessionCookie] = await Promise.all([
      createSessionCookie(idToken),
      writeAuditLog({
        actorUid: decoded.uid,
        actorEmail: decoded.email,
        action: 'auth.login',
        resource: { type: 'session', id: decoded.uid },
        metadata: { provider: decoded.firebase?.sign_in_provider ?? 'google.com' },
      }),
    ]);
  }

  const res = NextResponse.json({ ok: true, needsRefresh });
  res.cookies.set(SESSION_COOKIE, sessionCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_MS / 1000,
  });
  return res;
}
