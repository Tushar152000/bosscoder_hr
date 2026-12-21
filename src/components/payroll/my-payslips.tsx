'use client';

import { reloadIfStale } from '@/lib/payroll/stale-page';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Clock,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Laptop,
  Lock,
  ScrollText,
  ServerOff,
  ShieldCheck,
  Timer,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PayslipKey, PayslipRecord } from '@/lib/payroll/types';
import {
  VaultError,
  enrolPayslipKey,
  openPayslipForEmployee,
  openPayslipKey,
  passkeysAvailable,
  unlockMethodLabel,
} from '@/lib/payroll/vault-crypto';
import { getMyPayslipsAction, payslipsPagePingAction, registerPayslipKeyAction } from '@/app/(app)/payslips/actions';
import { FingerprintPulse, TouchPrompt } from './touch-prompt';
import { MyPay } from './my-pay';

const IDLE_LOCK_MS = 10 * 60_000;
const HIDDEN_LOCK_MS = 2 * 60_000;

interface Props {
  vaultId: string;
  me: { uid: string; email: string; displayName: string };
  employeeId: string;
  /** This employee's payslip key on record, if they've set up access. */
  payslipKey: PayslipKey | null;
  /** Months shared with them, and whether each is sealed to their current key. */
  months: { month: string; ready: boolean }[];
}

/** An employee's own payslips: set up Touch ID once, then unlock to see the graph and each month. */
export function MyPayslips({ vaultId, me, employeeId, payslipKey, months }: Props) {
  const router = useRouter();
  const [records, setRecords] = useState<PayslipRecord[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [touch, setTouch] = useState<string | null>(null);
  const [alarm, setAlarm] = useState<string | null>(null);
  const [method, setMethod] = useState('your passkey');
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    setMethod(unlockMethodLabel());
    setSupported(passkeysAvailable());
  }, []);

  // Same as the Payroll page: the strict Content-Security-Policy only applies to a fresh load of /payslips.
  const [hardLoaded, setHardLoaded] = useState(false);
  useEffect(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav && new URL(nav.name).pathname !== location.pathname) location.reload();
    else setHardLoaded(true);
  }, []);

  const ready = months.filter((m) => m.ready).length;
  const waiting = months.length - ready;

  const lock = useCallback((reason?: string) => {
    setRecords(null);
    setReveal(false);
    if (reason) toast.message('Payslips locked', { description: reason });
  }, []);

  const withTouch = useCallback(async <T,>(label: string, fn: () => Promise<T>, quiet = false): Promise<T | null> => {
    setBusy(true);
    setTouch(label);
    try {
      return await fn();
    } catch (e) {
      const err = e as Error;
      if (reloadIfStale(e)) return null;
      if (e instanceof VaultError && e.code === 'key-mismatch') setAlarm(err.message);
      else if (e instanceof VaultError && e.code === 'cancelled') {
        if (!quiet) toast.message(err.message);
      } else toast.error(err.message || 'Something went wrong.');
      return null;
    } finally {
      setTouch(null);
      setBusy(false);
    }
  }, []);

  const setUp = useCallback(async () => {
    const ok = await withTouch(`Create your ${method} passkey`, async () => {
      // Check the page is current first, so a stale tab never leaves an unused passkey behind.
      const ping = await payslipsPagePingAction();
      if (!ping.ok) throw new Error(ping.error);
      const enrolment = await enrolPayslipKey({ vaultId, ...me });
      const res = await registerPayslipKeyAction({ enrolment });
      if (!res.ok) throw new Error(res.error);
      return true;
    });
    if (ok) {
      toast.success('Payslip access is set up', { description: 'We emailed you a confirmation.' });
      router.refresh();
    }
  }, [me, method, router, vaultId, withTouch]);

  const unlock = useCallback(
    async (auto = false) => {
      if (!payslipKey) return;
      const opened = await withTouch(
        `Open your payslips with ${method}`,
        async () => {
          const privateKey = await openPayslipKey(payslipKey, vaultId);
          const res = await getMyPayslipsAction();
          if (!res.ok) throw new Error(res.error);
          const out: PayslipRecord[] = [];
          for (const m of res.data) {
            if (m.selfBox?.keyId !== payslipKey.keyId) continue; // not shared with this key yet
            out.push(await openPayslipForEmployee(privateKey, vaultId, employeeId, m.month, m.selfBox));
          }
          return out.sort((a, b) => a.month.localeCompare(b.month));
        },
        auto,
      );
      if (opened) {
        setRecords(opened);
        setSelected(opened.at(-1)?.month ?? null);
      }
    },
    [employeeId, method, payslipKey, vaultId, withTouch],
  );

  // Ask for the fingerprint as soon as the page opens — once per page load.
  const autoTried = useRef(false);
  useEffect(() => {
    if (autoTried.current || !hardLoaded || records || !payslipKey || ready === 0) return;
    if (payslipKey.rpId !== location.hostname || !document.hasFocus() || document.hidden) return;
    autoTried.current = true;
    void unlock(true);
  }, [hardLoaded, payslipKey, ready, records, unlock]);

  // Auto-lock.
  const lastActivity = useRef(Date.now());
  const [remaining, setRemaining] = useState(IDLE_LOCK_MS);
  useEffect(() => {
    if (!records) return;
    lastActivity.current = Date.now();
    let hiddenAt: number | null = null;
    const bump = () => (lastActivity.current = Date.now());
    const onVisibility = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > HIDDEN_LOCK_MS) lock('The tab was in the background.');
      else hiddenAt = null;
    };
    const onPageHide = () => lock();
    const tick = setInterval(() => {
      const left = IDLE_LOCK_MS - (Date.now() - lastActivity.current);
      if (left <= 0) lock('No activity for 10 minutes.');
      else setRemaining(left);
    }, 1000);
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearInterval(tick);
      events.forEach((ev) => window.removeEventListener(ev, bump));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [records, lock]);

  const alarmBox = alarm && (
    <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">Don&apos;t trust what you see here — tell HR now.</p>
        <p className="mt-0.5">{alarm}</p>
      </div>
    </div>
  );

  // ── Unlocked ──
  if (records) {
    const current = records.find((r) => r.month === selected) ?? records.at(-1) ?? null;
    const minutes = Math.floor(remaining / 60_000);
    const seconds = Math.floor((remaining % 60_000) / 1000);
    return (
      <div className="space-y-4">
        <TouchPrompt label={touch} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-sky-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white">
              <ShieldCheck className="h-[18px] w-[18px]" />
            </span>
            <div>
              <p className="text-[14px] font-semibold text-emerald-900">Unlocked on this device</p>
              <p className="text-[12px] text-emerald-800/70">
                Decrypted only in this tab · key <span className="font-mono">{payslipKey?.keyId}</span>
              </p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setReveal((v) => !v)}>
              {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {reveal ? 'Hide amounts' : 'Show amounts'}
            </Button>
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[12px] tabular-nums',
                remaining < 60_000 ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-slate-200 bg-white text-slate-600',
              )}
            >
              <Timer className="h-3.5 w-3.5" />
              {minutes}:{String(seconds).padStart(2, '0')}
            </span>
            <button
              onClick={() => lock()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[13px] font-medium text-white transition hover:bg-slate-700"
            >
              <Lock className="h-3.5 w-3.5" /> Lock now
            </button>
          </div>
        </div>
        {alarmBox}

        {!current ? (
          <div className="rounded-3xl border border-slate-200 bg-white px-6 py-14 text-center text-[14px] text-slate-500">
            No payslips have been shared with this key yet. They appear after HR&apos;s next payroll session.
          </div>
        ) : (
          <MyPay records={records} reveal={reveal} />
        )}
      </div>
    );
  }

  // ── Locked / setup ── (same layout as the Payroll vault)
  const wrongSite = !!payslipKey && typeof location !== 'undefined' && hardLoaded && payslipKey.rpId !== location.hostname;
  return (
    <div className="space-y-4">
      <TouchPrompt label={touch} />
      {alarmBox}
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(14,116,144,0.10),transparent_60%)]"
          />
          <div className="relative flex flex-col items-center px-6 py-12 text-center sm:px-12">
            {!payslipKey && (
              <>
                <StateIcon icon={KeyRound} />
                <h2 className="mt-5 text-[22px] font-semibold text-slate-900">Set up {method} for your payslips</h2>
                <p className="mt-2 max-w-[480px] text-[14px] text-slate-500">
                  Your payslips are locked to a key that only your fingerprint opens. HR shares each month with that key — the
                  server, the database and developers can&apos;t read them. You&apos;ll get an email confirming the setup.
                </p>
                <Button size="lg" className="mt-7 min-w-[260px]" onClick={setUp} isLoading={busy || !hardLoaded} disabled={!supported}>
                  <Fingerprint className="h-4 w-4" /> Set up {method}
                </Button>
              </>
            )}

            {payslipKey && ready === 0 && (
              <>
                <StateIcon icon={Clock} />
                <h2 className="mt-5 text-[22px] font-semibold text-slate-900">You&apos;re set up</h2>
                <p className="mt-2 max-w-[480px] text-[14px] text-slate-500">
                  {waiting > 0
                    ? `HR has ${waiting} month${waiting === 1 ? '' : 's'} of payslips for you. They're shared with your key the next time HR opens the payroll vault — then they appear here.`
                    : 'Your payslips appear here after HR uploads the next payroll.'}
                </p>
                <button onClick={setUp} className="mt-5 text-[13px] font-medium text-slate-500 hover:text-[#0C447C] hover:underline">
                  Using a new device? Set up access again
                </button>
              </>
            )}

            {payslipKey && ready > 0 && (
              <>
                <button
                  onClick={() => unlock()}
                  disabled={busy || !supported || wrongSite}
                  className="group rounded-full outline-none transition focus-visible:ring-4 focus-visible:ring-sky-300 disabled:opacity-50"
                  aria-label={`Unlock with ${method}`}
                >
                  <span className="block transition group-hover:scale-105 group-active:scale-95">
                    <FingerprintPulse size="xl" />
                  </span>
                </button>
                <h2 className="mt-6 text-[22px] font-semibold text-slate-900">Your payslips are locked</h2>
                <p className="mt-1.5 text-[14px] text-slate-500">
                  {ready} month{ready === 1 ? '' : 's'} ready · touch the fingerprint to open with {method}.
                </p>
                {wrongSite ? (
                  <p className="mt-5 max-w-[460px] rounded-lg bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900 ring-1 ring-amber-200">
                    Your payslip passkey was made on <b>{payslipKey.rpId}</b>. Open your payslips there, or set up access again
                    here.
                  </p>
                ) : (
                  <Button size="lg" className="mt-6 min-w-[240px]" onClick={() => unlock()} isLoading={busy || !hardLoaded} disabled={!supported}>
                    Unlock with {method}
                  </Button>
                )}
                {waiting > 0 && (
                  <p className="mt-3 text-[12px] text-slate-400">
                    {waiting} more month{waiting === 1 ? '' : 's'} will appear after HR&apos;s next payroll session.
                  </p>
                )}
                <button onClick={setUp} className="mt-3 text-[13px] font-medium text-slate-500 hover:text-[#0C447C] hover:underline">
                  Lost this device? Set up access again
                </button>
              </>
            )}

            {!supported && (
              <p className="mt-6 flex max-w-[460px] items-start gap-2 rounded-lg bg-red-50 px-4 py-2.5 text-left text-[13px] text-red-800 ring-1 ring-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                This browser can&apos;t use passkeys here. Use Chrome, Safari or Edge.
              </p>
            )}
          </div>
        </div>

        <OnlyYou method={method} />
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

function OnlyYou({ method }: { method: string }) {
  const path = [
    { icon: UserCheck, title: 'Locked to you', body: `Each payslip is sealed to a key only your ${method} opens.` },
    { icon: Laptop, title: 'Opened on this laptop', body: 'Decrypted inside this tab. Your fingerprint never leaves the device.' },
    { icon: ServerOff, title: 'Server and developers', body: 'See scrambled text only — they hold no key that opens it.' },
    { icon: ScrollText, title: 'Every view recorded', body: 'Each time your payslips are opened, it goes in the audit log.' },
  ];
  return (
    <aside className="rounded-3xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Only you can open this</p>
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
