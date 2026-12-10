import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/session';
import { LoginLeftPanel } from '@/components/auth/login-left-panel';
import { LoginRightPanel } from '@/components/auth/login-right-panel';

export const metadata = { title: 'Sign in' };

/** Hosts the Google sign-in talks to — connecting early makes the sign-in window open faster. */
const SIGN_IN_HOSTS = [
  'https://accounts.google.com',
  'https://apis.google.com',
  'https://identitytoolkit.googleapis.com',
  'https://securetoken.googleapis.com',
  `https://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? 'bosscoderplatformindia.firebaseapp.com'}`,
];

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect('/directory');

  return (
    <div className="min-h-screen w-full flex md:flex-row flex-col bg-white">
      {/* React moves these into <head>. */}
      {SIGN_IN_HOSTS.map((href) => (
        <link key={href} rel="preconnect" href={href} />
      ))}
      <LoginLeftPanel />
      <LoginRightPanel />
    </div>
  );
}
