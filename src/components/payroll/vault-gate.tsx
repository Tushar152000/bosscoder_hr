'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Database,
  KeyRound,
  Laptop,
  LockKeyhole,
  ServerOff,
  Vault,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PayrollMember, PayrollVault } from '@/lib/payroll/types';
import { passkeysAvailable, safetyCodeFor } from '@/lib/payroll/vault-crypto';
import { FingerprintPulse } from './touch-prompt';

interface Props {
  vaultId: string;
  vault: PayrollVault | null;
  myMember: PayrollMember | null;
  method: string;
  busy: boolean;
  onCreate: () => void;
  onRequest: () => void;
  onUnlock: () => void;
  onRecover: () => void;
}

/** Everything before the vault is open: create it, ask for access, wait for approval, or unlock. */
export function VaultGate({ vaultId, vault, myMember, method, busy, onCreate, onRequest, onUnlock, onRecover }: Props) {
  const [supported, setSupported] = useState(true);
  const [host, setHost] = useState('');
  useEffect(() => {
    setSupported(passkeysAvailable());
    setHost(location.hostname);
  }, []);

  const wrongSite = !!myMember && !!host && myMember.rpId !== host;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(14,116,144,0.10),transparent_60%)]"
        />
        <div className="relative flex flex-col items-center px-6 py-12 text-center sm:px-12">
          {!vault && (
            <>
              <StateIcon icon={Vault} />
              <h2 className="mt-5 text-[22px] font-semibold text-slate-900">Create the payroll vault</h2>
              <p className="mt-2 max-w-[460px] text-[14px] text-slate-500">
                Your computer makes a secret vault key and locks it with your {method}. You&apos;ll get a printed recovery
                key as a backup. After that, salaries are encrypted before they ever leave this browser.
              </p>
              <Button size="lg" className="mt-7 min-w-[260px]" onClick={onCreate} isLoading={busy} disabled={!supported}>
                <LockKeyhole className="h-4 w-4" /> Create vault with {method}
              </Button>
            </>
          )}

          {vault && !myMember && (
            <>
              <StateIcon icon={KeyRound} />
              <h2 className="mt-5 text-[22px] font-semibold text-slate-900">Set up your fingerprint</h2>
              <p className="mt-2 max-w-[460px] text-[14px] text-slate-500">
                Create a passkey on this computer. Then someone who already has access approves you — after comparing a
                safety code with you — and your {method} opens the vault.
              </p>
              <Button size="lg" className="mt-7 min-w-[260px]" onClick={onRequest} isLoading={busy} disabled={!supported}>
                Set up {method}
              </Button>
              <button onClick={onRecover} className="mt-4 text-[13px] font-medium text-[#0C447C] hover:underline">
                I have the recovery key
              </button>
            </>
          )}

          {myMember?.status === 'pending' && <PendingState member={myMember} onRecover={onRecover} />}

          {myMember?.status === 'active' && (
            <>
              <button
                onClick={onUnlock}
                disabled={busy || !supported || wrongSite}
                className="group rounded-full outline-none transition focus-visible:ring-4 focus-visible:ring-sky-300 disabled:opacity-50"
                aria-label={`Unlock with ${method}`}
              >
                <span className="block transition group-hover:scale-105 group-active:scale-95">
                  <FingerprintPulse size="xl" />
                </span>
              </button>
              <h2 className="mt-6 text-[22px] font-semibold text-slate-900">Vault locked</h2>
              <p className="mt-1.5 text-[14px] text-slate-500">
                Touch the fingerprint to unlock with {method}. It locks again after 10 idle minutes.
              </p>
              {wrongSite ? (
                <p className="mt-5 max-w-[460px] rounded-lg bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900 ring-1 ring-amber-200">
                  Your passkey was created on <b>{myMember.rpId}</b>. Open the vault there, or use the recovery key to set
                  up this site.
                </p>
              ) : (
                <Button size="lg" className="mt-6 min-w-[240px]" onClick={onUnlock} isLoading={busy} disabled={!supported}>
                  Unlock with {method}
                </Button>
              )}
              <button onClick={onRecover} className="mt-4 text-[13px] font-medium text-slate-500 hover:text-[#0C447C] hover:underline">
                Lost your passkey? Use the recovery key
              </button>
            </>
          )}

          {!supported && (
            <p className="mt-6 flex max-w-[460px] items-start gap-2 rounded-lg bg-red-50 px-4 py-2.5 text-left text-[13px] text-red-800 ring-1 ring-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              This browser can&apos;t use passkeys here. Use Chrome, Safari or Edge on https (or localhost).
            </p>
          )}

          <p className="mt-8 font-mono text-[11px] uppercase tracking-[0.14em] text-slate-400">vault · {vaultId}</p>
        </div>
      </div>

      <div className="space-y-5">
        <BeforeYouStart method={method} />
        <HowItsProtected method={method} />
      </div>
    </div>
  );
}

function StateIcon({ icon: Icon }: { icon: React.ComponentType<{ className?: string }> }) {
  return (
    <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0C447C] to-sky-500 text-white shadow-lg shadow-sky-500/25">
      <Icon className="h-8 w-8" />
    </span>
  );
}

function PendingState({ member, onRecover }: { member: PayrollMember; onRecover: () => void }) {
  // Computed here from the public key, not taken from the server, so the server can't show a fake code.
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    safetyCodeFor(member.publicKey).then(setCode, () => setCode(null));
  }, [member.publicKey]);

  return (
    <>
      <StateIcon icon={Clock} />
      <h2 className="mt-5 text-[22px] font-semibold text-slate-900">Waiting for approval</h2>
      <p className="mt-2 max-w-[460px] text-[14px] text-slate-500">
        Your passkey is ready. Ask someone who already has vault access to approve you. When they do, read them this
        safety code — they approve only if it matches what they see.
      </p>
      <div className="mt-6 rounded-2xl bg-slate-900 px-8 py-5 shadow-lg">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Your safety code</p>
        <p className="mt-1 font-mono text-[28px] font-semibold tracking-[0.18em] text-white">{code ?? '····-····-····'}</p>
      </div>
      <p className="mt-4 text-[12px] text-slate-400">This page updates when you reload it after approval.</p>
      <button onClick={onRecover} className="mt-3 text-[13px] font-medium text-slate-500 hover:text-[#0C447C] hover:underline">
        I have the recovery key
      </button>
    </>
  );
}

/**
 * The system keeps payroll from the server and database; what's left is the
 * HR laptop and habits. Ticks are remembered in this browser only.
 */
function BeforeYouStart({ method }: { method: string }) {
  const items = [
    ['mac-password', 'A strong Mac / Windows password nobody else knows', `Your passkey also accepts it instead of ${method}. Lock the screen when you step away.`],
    ['own-account', 'Your own Apple ID / Microsoft account, with two-factor sign-in', 'Passkeys sync to your other devices through it — never use a shared account.'],
    ['no-extensions', 'No browser extensions on this browser profile', 'Extensions that "read all websites" can read the page once it is unlocked.'],
    ['recovery-key', 'Recovery key printed and kept with the founders', 'Never send it over Slack, WhatsApp or email.'],
    ['delete-csv', 'Delete the Razorpay CSV after uploading', 'Also empty the Trash. The plain file is the weakest copy.'],
    ['screen-share', 'Keep amounts hidden on calls and screen shares', 'Amounts stay blurred until you choose Show amounts.'],
  ] as const;
  const [done, setDone] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      setDone(JSON.parse(localStorage.getItem('payroll-before-you-start') ?? '{}'));
    } catch {
      /* ignore */
    }
  }, []);
  const toggle = (id: string) =>
    setDone((d) => {
      const next = { ...d, [id]: !d[id] };
      localStorage.setItem('payroll-before-you-start', JSON.stringify(next));
      return next;
    });
  const count = items.filter(([id]) => done[id]).length;

  return (
    <aside className="rounded-3xl border border-amber-200 bg-amber-50/60 p-5">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-800">Before you start</p>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${count === items.length ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-amber-800 ring-1 ring-amber-200'}`}
        >
          {count}/{items.length}
        </span>
      </div>
      <ul className="mt-3 space-y-1.5">
        {items.map(([id, title, body]) => (
          <li key={id}>
            <button
              onClick={() => toggle(id)}
              className="flex w-full gap-2.5 rounded-xl bg-white p-2.5 text-left ring-1 ring-amber-200/70 transition hover:ring-amber-300"
            >
              {done[id] ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              )}
              <span>
                <span className={`block text-[13px] font-medium ${done[id] ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                  {title}
                </span>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-slate-500">{body}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function HowItsProtected({ method }: { method: string }) {
  const items = [
    {
      icon: Laptop,
      title: 'Encrypted on your computer',
      body: 'The CSV is read and encrypted (AES-256) in this browser tab. The file itself is never uploaded.',
    },
    {
      icon: KeyRound,
      title: `Opened only by ${method}`,
      body: 'The key comes out of your passkey after a fingerprint check. Your fingerprint never leaves your laptop.',
    },
    {
      icon: ServerOff,
      title: 'The server holds no key',
      body: 'The app server and its secrets contain nothing that can decrypt payroll.',
    },
    {
      icon: Database,
      title: 'Database sees ciphertext',
      body: 'Developers and database admins see scrambled text only. Every unlock and view is in the audit log.',
    },
  ];
  return (
    <aside className="space-y-3 rounded-3xl border border-slate-200 bg-[#F8FAFC] p-5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">How it&apos;s protected</p>
      {items.map(({ icon: Icon, title, body }) => (
        <div key={title} className="flex gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EBF3FE] text-[#0C447C]">
            <Icon className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[13px] font-semibold text-slate-900">{title}</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{body}</p>
          </div>
        </div>
      ))}
    </aside>
  );
}
