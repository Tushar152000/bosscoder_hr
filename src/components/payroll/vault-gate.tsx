'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Database,
  EyeOff,
  Fingerprint,
  KeyRound,
  Laptop,
  LockKeyhole,
  Printer,
  Puzzle,
  ServerOff,
  ShieldCheck,
  Trash2,
  UserCheck,
  Vault,
  X,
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

const SAFETY_ITEMS = (method: string) =>
  [
    ['mac-password', LockKeyhole, 'A strong Mac / Windows password nobody else knows', `Your passkey also accepts it instead of ${method}. Lock the screen when you step away.`],
    ['own-account', UserCheck, 'Your own Apple ID / Microsoft account, with two-factor sign-in', 'Passkeys sync to your other devices through it — never use a shared account.'],
    ['no-extensions', Puzzle, 'No browser extensions on this browser profile', 'Extensions that "read all websites" can read the page once it is unlocked.'],
    ['recovery-key', Printer, 'Recovery key printed and kept with the founders', 'Never send it over Slack, WhatsApp or email.'],
    ['delete-csv', Trash2, 'Delete the Razorpay CSV after uploading', 'Also empty the Trash. The plain file is the weakest copy.'],
    ['screen-share', EyeOff, 'Keep amounts hidden on calls and screen shares', 'Amounts stay blurred until you choose Show amounts.'],
  ] as const;

/** Safety-checklist ticks, remembered per vault in this browser. */
function useChecklist(vaultId: string, total: number) {
  const key = `payroll-onboarding:${vaultId}`;
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      setDone(JSON.parse(localStorage.getItem(key) ?? '{}'));
    } catch {
      setDone({});
    }
    setLoaded(true);
  }, [key]);
  const toggle = (id: string) =>
    setDone((d) => {
      const next = { ...d, [id]: !d[id] };
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  const count = Object.values(done).filter(Boolean).length;
  return { done, toggle, count, loaded, complete: count >= total };
}

/** Everything before the vault is open: onboarding (checklist → passkey → recovery key / approval), or unlock. */
export function VaultGate({ vaultId, vault, myMember, method, busy, onCreate, onRequest, onUnlock, onRecover }: Props) {
  const [supported, setSupported] = useState(true);
  const [host, setHost] = useState('');
  useEffect(() => {
    setSupported(passkeysAvailable());
    setHost(location.hostname);
  }, []);
  const items = SAFETY_ITEMS(method);
  const checklist = useChecklist(vaultId, items.length);
  const [checkpointOpen, setCheckpointOpen] = useState(false);

  const wrongSite = !!myMember && !!host && myMember.rpId !== host;
  const founding = !vault;
  const settingUp = !myMember; // founding the vault or joining it
  const step = myMember?.status === 'pending' ? 3 : settingUp && !checklist.complete ? 1 : 2;
  const onboarding = settingUp || myMember?.status === 'pending';

  // First visit during setup: open the security checkpoint by itself, once.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!checklist.loaded || autoOpened.current) return;
    autoOpened.current = true;
    if (settingUp && !checklist.complete) setCheckpointOpen(true);
  }, [checklist.loaded, checklist.complete, settingUp]);

  const runSetup = founding ? onCreate : onRequest;
  // The passkey step only starts once every checkpoint is cleared.
  const startSetup = () => (checklist.complete ? runSetup() : setCheckpointOpen(true));

  return (
    <div className="space-y-5">
      {onboarding && <OnboardingSteps founding={founding} step={step} method={method} />}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(14,116,144,0.10),transparent_60%)]"
          />
          <div className="relative flex flex-col items-center px-6 py-12 text-center sm:px-12">
            {founding && (
              <>
                <StateIcon icon={Vault} />
                <h2 className="mt-5 text-[22px] font-semibold text-slate-900">Create the payroll vault</h2>
                <p className="mt-2 max-w-[460px] text-[14px] text-slate-500">
                  Your computer makes a secret vault key and locks it with your {method}. Next you&apos;ll get a recovery
                  key to print for the founders. After that, salaries are encrypted before they ever leave this browser.
                </p>
                <Button size="lg" className="mt-7 min-w-[260px]" onClick={startSetup} isLoading={busy} disabled={!supported}>
                  <LockKeyhole className="h-4 w-4" /> Create vault with {method}
                </Button>
                <CheckpointLink count={checklist.count} total={items.length} onClick={() => setCheckpointOpen(true)} />
              </>
            )}

            {vault && !myMember && (
              <>
                <StateIcon icon={KeyRound} />
                <h2 className="mt-5 text-[22px] font-semibold text-slate-900">Set up your {method}</h2>
                <p className="mt-2 max-w-[460px] text-[14px] text-slate-500">
                  Create a passkey on this computer. Then someone who already has access approves you — after comparing a
                  safety code with you — and your {method} opens the vault.
                </p>
                <Button size="lg" className="mt-7 min-w-[260px]" onClick={startSetup} isLoading={busy} disabled={!supported}>
                  Set up {method}
                </Button>
                <button onClick={onRecover} className="mt-4 text-[13px] font-medium text-[#0C447C] hover:underline">
                  I have the recovery key
                </button>
                <CheckpointLink count={checklist.count} total={items.length} onClick={() => setCheckpointOpen(true)} />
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
                    Your passkey was created on <b>{myMember.rpId}</b>. Open the vault there, or use the recovery key to
                    set up this site.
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
          {/* After onboarding the checklist stays as a reminder in the sidebar. */}
          {!settingUp && (
            <aside className="rounded-3xl border border-amber-200 bg-amber-50/60 p-5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-800">Your safety habits</p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${checklist.complete ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-amber-800 ring-1 ring-amber-200'}`}
                >
                  {checklist.count}/{items.length}
                </span>
              </div>
              <div className="mt-3">
                <SafetyChecklist items={items} done={checklist.done} toggle={checklist.toggle} />
              </div>
            </aside>
          )}
          <HowItsProtected method={method} />
        </div>
      </div>

      {checkpointOpen && (
        <CheckpointModal
          founding={founding}
          method={method}
          items={items}
          done={checklist.done}
          toggle={checklist.toggle}
          count={checklist.count}
          busy={busy}
          onClose={() => setCheckpointOpen(false)}
          onContinue={() => {
            setCheckpointOpen(false);
            runSetup(); // still inside the click, so the browser allows the passkey prompt
          }}
        />
      )}
    </div>
  );
}

function CheckpointModal({
  founding,
  method,
  items,
  done,
  toggle,
  count,
  busy,
  onClose,
  onContinue,
}: {
  founding: boolean;
  method: string;
  items: ReturnType<typeof SAFETY_ITEMS>;
  done: Record<string, boolean>;
  toggle: (id: string) => void;
  count: number;
  busy: boolean;
  onClose: () => void;
  onContinue: () => void;
}) {
  const total = items.length;
  const ready = count >= total;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkpoint-title"
      className="flex max-h-[calc(100vh-2rem)] w-full max-w-[820px] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-200"
    >
      <header className="shrink-0 border-b border-slate-100 px-6 py-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                ready ? 'bg-emerald-50 text-emerald-600' : 'bg-[#EBF3FE] text-[#0C447C]'
              }`}
            >
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Security checkpoint</p>
              <h2 id="checkpoint-title" className="mt-0.5 text-[19px] font-semibold text-slate-900">
                {founding ? 'Before you create the payroll vault' : 'Before you get payroll access'}
              </h2>
              <p className="mt-1 max-w-[620px] text-[13.5px] leading-relaxed text-slate-500">
                Clear each checkpoint to confirm it&apos;s true for you. Salaries are already hidden from the server and
                developers — these cover this laptop.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 -mt-1 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <div
            className={`h-full rounded-full transition-all duration-500 ${ready ? 'bg-emerald-500' : 'bg-[#0C447C]'}`}
            style={{ width: `${(count / total) * 100}%` }}
          />
          </div>
          <span className={`text-[12px] font-semibold tabular-nums ${ready ? 'text-emerald-700' : 'text-slate-500'}`}>
            {count}/{total} cleared
          </span>
        </div>
      </header>

      <ol className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {items.map(([id, Icon, title, body], i) => {
          const on = !!done[id];
          const last = i === items.length - 1;
          return (
            <li key={id} className="relative flex gap-4">
              {/* The track: a node per checkpoint, joined by a line that turns green once cleared. */}
              <div className="flex flex-col items-center">
                <span
                  className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold transition-colors ${
                    on ? 'bg-emerald-500 text-white' : 'bg-white text-slate-500 ring-2 ring-slate-200'
                  }`}
                >
                  {on ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
                </span>
                {!last && <span className={`w-0.5 flex-1 ${on ? 'bg-emerald-400' : 'bg-slate-200'}`} />}
              </div>

              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(id)}
                className={`mb-2.5 flex min-w-0 flex-1 items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  on ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                }`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${on ? 'text-emerald-600' : 'text-slate-400'}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium leading-snug text-slate-900">{title}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-relaxed text-slate-500">{body}</span>
                </span>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[11.5px] font-semibold ${
                    on ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {on ? 'Cleared' : 'Confirm'}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <footer className="flex shrink-0 flex-col-reverse items-stretch justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:flex-row sm:items-center">
        <Button variant="ghost" onClick={onClose}>
          Later
        </Button>
        <Button size="lg" className="min-w-[240px]" disabled={!ready} isLoading={busy} onClick={onContinue}>
          {ready ? (
            <>
              <Fingerprint className="h-4 w-4" />
              {founding ? `Create vault with ${method}` : `Set up ${method}`}
              <ArrowRight className="h-4 w-4" />
            </>
          ) : (
            <>
              <LockKeyhole className="h-4 w-4" /> Clear all {total} checkpoints
            </>
          )}
        </Button>
      </footer>
    </section>
    </div>,
    document.body,
  );
}

function OnboardingSteps({ founding, step, method }: { founding: boolean; step: number; method: string }) {
  const steps = founding
    ? ['Safety checklist', `Create vault with ${method}`, 'Print the recovery key', 'Upload first payroll']
    : ['Safety checklist', `Set up ${method}`, 'Get approved', 'Unlock & view payroll'];
  return (
    <ol className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-4">
      {steps.map((label, i) => {
        const n = i + 1;
        const state = n < step ? 'done' : n === step ? 'current' : 'todo';
        return (
          <li
            key={label}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 ${state === 'current' ? 'bg-[#EBF3FE] ring-1 ring-[#0C447C]/20' : ''}`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                state === 'done'
                  ? 'bg-emerald-600 text-white'
                  : state === 'current'
                    ? 'bg-[#0C447C] text-white'
                    : 'bg-slate-100 text-slate-500'
              }`}
            >
              {state === 'done' ? <Check className="h-3.5 w-3.5" /> : n}
            </span>
            <span className={`text-[13px] ${state === 'todo' ? 'text-slate-400' : 'font-medium text-slate-900'}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function CheckpointLink({ count, total, onClick }: { count: number; total: number; onClick: () => void }) {
  const ready = count >= total;
  return (
    <button
      onClick={onClick}
      className={`mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium ring-1 transition ${
        ready
          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
          : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100'
      }`}
    >
      <ShieldCheck className="h-3.5 w-3.5" />
      Security checkpoint · {count}/{total} cleared {ready ? '· Review' : '· Open'}
    </button>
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

function SafetyChecklist({
  items,
  done,
  toggle,
}: {
  items: ReturnType<typeof SAFETY_ITEMS>;
  done: Record<string, boolean>;
  toggle: (id: string) => void;
}) {
  return (
    <ul className="space-y-1.5">
      {items.map(([id, Icon, title]) => {
        const on = !!done[id];
        return (
          <li key={id}>
            <button
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(id)}
              className={`flex w-full items-center gap-2.5 rounded-xl bg-white p-2.5 text-left ring-1 transition ${
                on ? 'ring-emerald-200' : 'ring-slate-200 hover:ring-sky-300'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${on ? 'text-emerald-600' : 'text-[#0C447C]'}`} />
              <span className="min-w-0 flex-1 text-[12.5px] font-medium leading-snug text-slate-800">{title}</span>
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 ${
                  on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300'
                }`}
              >
                {on && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function HowItsProtected({ method }: { method: string }) {
  const path = [
    { icon: Laptop, title: 'Your laptop', body: 'The CSV is encrypted (AES-256) in this browser tab. The file is never uploaded.' },
    { icon: Fingerprint, title: `Your ${method}`, body: 'The key opens only after a fingerprint check. Your fingerprint stays on the laptop.' },
    { icon: ServerOff, title: 'App server', body: 'Holds no key — nothing on it can decrypt payroll.' },
    { icon: Database, title: 'Database', body: 'Stores scrambled text only. Every unlock and view is audit-logged.' },
  ];
  return (
    <aside className="rounded-3xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">End-to-end encrypted</p>
      </div>
      <ol className="mt-4">
        {path.map(({ icon: Icon, title, body }, i) => (
          <li key={title} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EBF3FE] text-[#0C447C]">
                <Icon className="h-4 w-4" />
              </span>
              {i < path.length - 1 && <span className="my-1 w-px flex-1 bg-slate-200" />}
            </div>
            <div className="pb-4">
              <p className="text-[13px] font-semibold text-slate-900">{title}</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}
