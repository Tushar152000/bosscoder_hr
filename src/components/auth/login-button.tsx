'use client';

import { useCallback, useEffect, useState } from 'react';
import Script from 'next/script';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  onAuthStateChanged,
  signOut,
  setPersistence,
  browserLocalPersistence,
  type User,
} from 'firebase/auth';
import { ArrowRight } from 'lucide-react';
import { auth } from '@/lib/firebase/client';

/** OAuth Web client ID of the Firebase project — enables Google's in-page One Tap picker. */
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();
const HOSTED_DOMAIN = (process.env.NEXT_PUBLIC_AUTH_HD || 'bosscoderacademy.com').trim();

/** Minimal typing for Google Identity Services (loaded from accounts.google.com/gsi/client). */
interface GoogleIdApi {
  initialize(config: {
    client_id: string;
    callback: (res: { credential: string }) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    context?: 'signin' | 'signup' | 'use';
    itp_support?: boolean;
    use_fedcm_for_prompt?: boolean;
    hd?: string;
  }): void;
  prompt(): void;
  cancel(): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } };
  }
}

export function LoginButton() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gsiReady, setGsiReady] = useState(false);
  /** Email being signed back in automatically, while that's happening. */
  const [resuming, setResuming] = useState<string | null>(null);

  const next = searchParams.get('next') || '/';

  /** Exchange the signed-in Firebase user for our session cookie, then go in. */
  const completeSignIn = useCallback(
    async (firebaseUser: User) => {
      const idToken = await firebaseUser.getIdToken();
      const res1 = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const j1 = await res1.json().catch(() => ({}));
      if (!res1.ok) {
        // Refused (e.g. not set up by HR yet): forget the Google sign-in so the
        // page doesn't keep retrying it on every visit.
        await signOut(auth).catch(() => {});
        throw new Error(j1.error || 'Sign-in rejected');
      }

      // Only when the server had to update this user's roles: refresh the token so
      // the new claims are embedded, and swap in a cookie minted from it.
      if (j1.needsRefresh) {
        const refreshed = await firebaseUser.getIdToken(true);
        const res2 = await fetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: refreshed, phase: 'finalize' }),
        });
        if (!res2.ok) {
          const j2 = await res2.json().catch(() => ({}));
          throw new Error(j2.error || 'Sign-in rejected');
        }
      }
      // One navigation: the session cookie is already set, so this request renders
      // the signed-in page. (A router.refresh() here would render it a second time.)
      router.replace(next);
    },
    [next, router],
  );

  const fail = useCallback((e: unknown) => {
    setError(e instanceof Error ? e.message : 'Sign-in failed');
    setLoading(false);
  }, []);

  // In-page Google account picker (One Tap / FedCM). Falls back to the button
  // when no client ID is configured or the user dismisses it.
  useEffect(() => {
    if (!gsiReady || !GOOGLE_CLIENT_ID || !window.google) return;
    const gsi = window.google.accounts.id;
    gsi.initialize({
      client_id: GOOGLE_CLIENT_ID,
      hd: HOSTED_DOMAIN,
      context: 'signin',
      auto_select: false,
      cancel_on_tap_outside: true,
      itp_support: true,
      use_fedcm_for_prompt: true,
      callback: async ({ credential }) => {
        setError(null);
        setLoading(true);
        try {
          await setPersistence(auth, browserLocalPersistence);
          const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(credential));
          await completeSignIn(cred.user);
        } catch (e) {
          fail(e);
        }
      },
    });
    gsi.prompt();
    return () => gsi.cancel();
  }, [gsiReady, completeSignIn, fail]);

  // Still signed in on this browser? The dashboard session lasts 5 days, but
  // Firebase keeps the Google sign-in until an explicit Sign out — so when the
  // session has expired, sign straight back in without a click or a Google window.
  // If that fails, forget the saved sign-in so it isn't retried on every visit.
  useEffect(() => {
    let done = false;
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (done) return;
      done = true;
      unsubscribe();
      if (!firebaseUser?.email) return;
      setResuming(firebaseUser.email);
      setLoading(true);
      completeSignIn(firebaseUser).catch((e) => {
        setResuming(null);
        void signOut(auth);
        fail(e);
      });
    });
    return () => {
      done = true;
      unsubscribe();
    };
  }, [completeSignIn, fail]);

  async function signIn() {
    setError(null);
    setLoading(true);
    try {
      await setPersistence(auth, browserLocalPersistence);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account', hd: HOSTED_DOMAIN });
      const cred = await signInWithPopup(auth, provider);
      await completeSignIn(cred.user);
    } catch (e) {
      fail(e);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {GOOGLE_CLIENT_ID && (
        <Script
          src="https://accounts.google.com/gsi/client"
          strategy="afterInteractive"
          onReady={() => setGsiReady(true)}
        />
      )}
      <button
        onClick={signIn}
        disabled={loading}
        className={
          'group relative w-full overflow-hidden flex items-center justify-center gap-3 rounded-xl ' +
          'bg-gradient-to-r from-[#0C447C] via-[#0F4F92] to-[#1663D6] px-4 py-3 text-[14px] font-semibold text-white ' +
          'shadow-[0_6px_18px_-8px_rgba(12,68,124,0.65)] ring-1 ring-inset ring-white/10 ' +
          'transition-all duration-300 ease-out hover:shadow-[0_14px_30px_-10px_rgba(19,113,255,0.7)] hover:brightness-110 ' +
          'motion-safe:hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] ' +
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1371FF]/50 focus-visible:ring-offset-2 ' +
          'disabled:opacity-70 disabled:cursor-not-allowed disabled:hover:translate-y-0'
        }
      >
        {/* Sheen that sweeps across on hover */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-[150%] -skew-x-12 bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 ease-out motion-safe:group-hover:translate-x-[400%]"
        />
        {loading ? (
          <>
            <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
            <span className="truncate">{resuming ? `Signing you in as ${resuming}…` : 'Signing in…'}</span>
          </>
        ) : (
          <>
            {/* Google "G" on a white chip */}
            <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white shadow-sm transition-transform duration-300 motion-safe:group-hover:scale-110">
              <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
              </svg>
            </span>
            <span className="relative">Continue with Google</span>
            {/* Arrow slides in on hover */}
            <ArrowRight
              aria-hidden="true"
              className="relative h-4 w-4 -ml-1 opacity-0 -translate-x-2 transition-all duration-300 ease-out group-hover:opacity-100 group-hover:translate-x-0"
            />
          </>
        )}
      </button>

      {error && (
        <p className="text-[12px] text-red-600 text-center">{error}</p>
      )}
    </div>
  );
}
