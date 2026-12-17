import 'server-only';
import { adminDb } from '@/lib/firebase/admin';
import { HR } from '@/lib/firebase/collections';

export type SignInBlock = { code: 'NO_RECORD' | 'ONBOARDING_PENDING'; error: string };

/**
 * Who may sign in to the dashboard:
 *  - There must be an employee record for the work email (HR adds people first —
 *    a sign-in never creates one).
 *  - A brand-new joiner (never signed in before) whose onboarding form HR has sent
 *    can only sign in once HR has verified that form.
 *  - Anyone who has signed in before, or was never sent a form, signs in as usual.
 * Returns why the sign-in is refused, or null when it's allowed.
 */
export async function checkSignInAllowed(email: string): Promise<SignInBlock | null> {
  const snap = await adminDb.collection(HR.employees).where('email', '==', email.toLowerCase()).get();
  if (snap.empty) {
    return {
      code: 'NO_RECORD',
      error: "Your account isn't set up in the HR dashboard yet. Ask HR to add you — you can sign in once they have.",
    };
  }

  // Already uses the dashboard — a record linked to a login, or a login for this
  // email (e.g. their old duplicate record was merged away) — never locked out.
  const records = snap.docs.map((d) => d.data() as { employeeId: string; userUid?: string | null });
  if (records.some((r) => r.userUid)) return null;
  const login = await adminDb.collection(HR.users).where('email', '==', email.toLowerCase()).limit(1).get();
  if (!login.empty) return null;

  for (const r of records) {
    const ob = await adminDb.collection(HR.onboarding).doc(r.employeeId).get();
    if (!ob.exists) continue;
    const status = ob.get('status') as string;
    if (status === 'verified') return null;
    return {
      code: 'ONBOARDING_PENDING',
      error:
        status === 'submitted'
          ? 'Thanks for filling in your onboarding form — HR is checking it. You can sign in once HR verifies it.'
          : 'Please fill in the onboarding form HR sent you (check your email). You can sign in once HR verifies it.',
    };
  }
  return null;
}
