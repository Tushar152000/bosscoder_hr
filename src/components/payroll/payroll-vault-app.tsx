'use client';

import { reloadIfStale } from '@/lib/payroll/stale-page';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Lock, ShieldCheck, Timer } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useDialog } from '@/components/ui/modal';
import type { PayrollEmployeeRef, PayrollMember, PayrollRunMeta, PayrollVault } from '@/lib/payroll/types';
import {
  VaultError,
  enrolMember,
  importVaultKey,
  keyCheckOf,
  newRecoveryKey,
  newVaultKeyBytes,
  openPayslipForHr,
  openVaultKeyWithPasskey,
  openWithRecoveryKey,
  sealPayslipForEmployee,
  sealVaultKeyForMember,
  sealWithRecoveryKey,
  unlockMethodLabel,
} from '@/lib/payroll/vault-crypto';
import {
  approveMemberAction,
  createVaultAction,
  payrollPagePingAction,
  getStaleSelfSlipsAction,
  saveSelfSlipsAction,
  recordUnlockAction,
  rejoinWithRecoveryAction,
  removeMemberAction,
  requestAccessAction,
  rotateRecoveryKeyAction,
} from '@/app/(app)/payroll/actions';
import { VaultGate } from './vault-gate';
import { TouchPrompt } from './touch-prompt';
import { RecoveryKeySheet } from './recovery-key-sheet';
import { RunViewer } from './run-viewer';
import { UploadPanel } from './upload-panel';
import { PreparePanel } from './prepare-panel';
import { PaymentsPanel } from './payments-panel';
import { MembersPanel } from './members-panel';

/** Locks after this long without a click, key press or scroll. */
const IDLE_LOCK_MS = 10 * 60_000;
/** Locks if the tab stays in the background this long. */
const HIDDEN_LOCK_MS = 2 * 60_000;

interface Props {
  vaultId: string;
  me: { uid: string; email: string; displayName: string };
  vault: PayrollVault | null;
  members: PayrollMember[];
  runs: PayrollRunMeta[];
  directory: PayrollEmployeeRef[];
}

type Tab = 'payroll' | 'prepare' | 'payments' | 'upload' | 'access';

/** Waiting to show the user their new recovery key before the vault is saved. */
interface PendingCreation {
  recoveryDisplay: string;
  key: CryptoKey;
  keyCheck: string;
  submit: () => Promise<{ ok: true } | { ok: false; error: string }>;
}

const pinKey = (vaultId: string) => `payroll-vault-keycheck:${location.host}:${vaultId}`;

async function pagePing() {
  const res = await payrollPagePingAction();
  if (!res.ok) throw new Error(res.error);
}

export function PayrollVaultApp({ vaultId, me, vault, members, runs, directory }: Props) {
  const router = useRouter();
  const { confirm, promptText, dialog } = useDialog();
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [touch, setTouch] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingCreation, setPendingCreation] = useState<PendingCreation | null>(null);
  const [rotatedRecovery, setRotatedRecovery] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(runs.length ? 'payroll' : 'upload');
  const [selectedMonth, setSelectedMonth] = useState<string | null>(runs[0]?.month ?? null);
  const [prepareMonth, setPrepareMonth] = useState<string | null>(null);

  const myMember = useMemo(() => members.find((m) => m.uid === me.uid) ?? null, [members, me.uid]);
  const pendingCount = members.filter((m) => m.status === 'pending').length;
  // Decided after mount: the server can't know the device, and both renders must match.
  const [method, setMethod] = useState('your passkey');
  useEffect(() => setMethod(unlockMethodLabel()), []);

  // The strict Content-Security-Policy (next.config.js) only applies to a document
  // loaded at /payroll. Arriving by in-app navigation keeps the previous page's
  // document, so load this one properly before anything is decrypted.
  const [hardLoaded, setHardLoaded] = useState(false);
  useEffect(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav && new URL(nav.name).pathname !== location.pathname) location.reload();
    else setHardLoaded(true);
  }, []);

  const lock = useCallback((reason?: string) => {
    setVaultKey(null);
    if (reason) toast.message('Payroll vault locked', { description: reason });
  }, []);

  // ── Key check: the vault key must hash to what this vault (and this browser) expects ──
  const verifyKeyCheck = useCallback(
    async (raw: Uint8Array<ArrayBuffer>) => {
      if (!vault) throw new VaultError('key-mismatch', 'The vault is missing.');
      const check = await keyCheckOf(raw, vaultId);
      const pinned = localStorage.getItem(pinKey(vaultId));
      if (check !== vault.keyCheck || (pinned && pinned !== check)) {
        throw new VaultError(
          'key-mismatch',
          "The vault key doesn't match the one this vault was created with. Don't upload anything — tell the founders.",
        );
      }
      localStorage.setItem(pinKey(vaultId), check);
    },
    [vault, vaultId],
  );

  /** Runs a step that may show the OS fingerprint dialog, with our own overlay behind it. */
  const withTouch = useCallback(async <T,>(label: string, fn: () => Promise<T>, quiet = false): Promise<T | null> => {
    setBusy(true);
    setTouch(label);
    try {
      return await fn();
    } catch (e) {
      const err = e as Error;
      if (reloadIfStale(e)) return null;
      // A cancelled or browser-blocked automatic prompt just leaves the button there.
      if (e instanceof VaultError && e.code === 'cancelled') {
        if (!quiet) toast.message(err.message);
      } else toast.error(err.message || 'Something went wrong.');
      return null;
    } finally {
      setTouch(null);
      setBusy(false);
    }
  }, []);

  // ── Create the vault (first person) ──
  const createVault = useCallback(async () => {
    const prepared = await withTouch(`Create your ${method} passkey`, async () => {
      await pagePing(); // a stale tab reloads here, before Touch ID makes a passkey
      const enrolment = await enrolMember({ vaultId, ...me });
      const raw = newVaultKeyBytes();
      const sealedVaultKey = await sealVaultKeyForMember(raw, enrolment.publicKey, vaultId, me.uid);
      const keyCheck = await keyCheckOf(raw, vaultId);
      const recovery = newRecoveryKey();
      const recoveryBox = await sealWithRecoveryKey(raw, recovery.bytes, vaultId);
      recovery.bytes.fill(0);
      const key = await importVaultKey(raw);
      raw.fill(0);
      return {
        recoveryDisplay: recovery.display,
        key,
        keyCheck,
        submit: () => createVaultAction({ enrolment, sealedVaultKey, keyCheck, recovery: recoveryBox }),
      } satisfies PendingCreation;
    });
    if (prepared) setPendingCreation(prepared);
  }, [method, me, vaultId, withTouch]);

  const finishCreation = useCallback(async () => {
    if (!pendingCreation) return;
    setBusy(true);
    const res = await pendingCreation.submit();
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    localStorage.setItem(pinKey(vaultId), pendingCreation.keyCheck);
    setVaultKey(pendingCreation.key);
    setPendingCreation(null);
    setTab('upload');
    toast.success('Payroll vault created', { description: `Only your ${method} can open it.` });
    router.refresh();
  }, [method, pendingCreation, router, vaultId]);

  // ── Ask for access (everyone after the first person) ──
  const requestAccess = useCallback(async () => {
    const ok = await withTouch(`Create your ${method} passkey`, async () => {
      await pagePing(); // a stale tab reloads here, before Touch ID makes a passkey
      const enrolment = await enrolMember({ vaultId, ...me });
      const res = await requestAccessAction({ enrolment });
      if (!res.ok) throw new Error(res.error);
      return true;
    });
    if (ok) {
      toast.success('Access requested', { description: 'A vault member can now approve you.' });
      router.refresh();
    }
  }, [method, me, router, vaultId, withTouch]);

  // ── Unlock ──
  const unlock = useCallback(async (auto = false) => {
    if (!myMember) return;
    const key = await withTouch(`Unlock with ${method}`, async () => {
      const raw = await openVaultKeyWithPasskey(myMember, vaultId);
      try {
        await verifyKeyCheck(raw);
        return await importVaultKey(raw);
      } finally {
        raw.fill(0);
      }
    }, auto);
    if (key) {
      setVaultKey(key);
      void recordUnlockAction();
    }
  }, [method, myMember, vaultId, verifyKeyCheck, withTouch]);

  // Ask for the fingerprint as soon as the locked page opens — once per page load,
  // so "Lock now" really locks. Browsers that want a click first just keep the button.
  const autoUnlockTried = useRef(false);
  useEffect(() => {
    if (autoUnlockTried.current || !hardLoaded || vaultKey || myMember?.status !== 'active') return;
    if (myMember.rpId !== location.hostname || !document.hasFocus() || document.hidden) return;
    autoUnlockTried.current = true;
    void unlock(true);
  }, [hardLoaded, myMember, unlock, vaultKey]);

  // ── Recovery key → new passkey on this device ──
  const recover = useCallback(async () => {
    if (!vault) return;
    const text = await promptText({
      title: 'Open with the recovery key',
      body: 'Type the 32-character recovery key from the printed sheet. You will then create a new passkey on this device.',
      placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
      confirmLabel: 'Continue',
    });
    if (!text) return;
    const key = await withTouch(`Create your ${method} passkey`, async () => {
      const raw = await openWithRecoveryKey(vault.recovery, text, vaultId);
      try {
        await verifyKeyCheck(raw);
        await pagePing(); // a stale tab reloads here, before Touch ID makes a passkey
        const enrolment = await enrolMember({ vaultId, ...me });
        const sealedVaultKey = await sealVaultKeyForMember(raw, enrolment.publicKey, vaultId, me.uid);
        const res = await rejoinWithRecoveryAction({ enrolment, sealedVaultKey });
        if (!res.ok) throw new Error(res.error);
        return await importVaultKey(raw);
      } finally {
        raw.fill(0);
      }
    });
    if (key) {
      setVaultKey(key);
      toast.success('Recovered', { description: `This device's ${method} now opens the vault.` });
      router.refresh();
    }
  }, [method, me, promptText, router, vault, vaultId, verifyKeyCheck, withTouch]);

  // ── Approve someone: fresh fingerprint, then seal the vault key to their public key ──
  const approve = useCallback(
    async (member: PayrollMember, safetyCode: string) => {
      if (!myMember) return;
      const ok = await confirm({
        title: `Give ${member.displayName} the vault key?`,
        body: (
          <div className="space-y-3 text-[13px] text-slate-600">
            <p>
              Ask {member.displayName.split(' ')[0]} to read the safety code shown on <em>their</em> Payroll page. Approve
              only if it matches exactly:
            </p>
            <p className="rounded-lg bg-slate-900 px-4 py-3 text-center font-mono text-[20px] font-semibold tracking-[0.2em] text-white">
              {safetyCode}
            </p>
            <p>They will be able to see every month of payroll.</p>
          </div>
        ),
        confirmLabel: `Codes match — approve with ${method}`,
        icon: ShieldCheck,
      });
      if (!ok) return;
      const done = await withTouch(`Approve with ${method}`, async () => {
        const raw = await openVaultKeyWithPasskey(myMember, vaultId);
        try {
          await verifyKeyCheck(raw);
          const sealedVaultKey = await sealVaultKeyForMember(raw, member.publicKey, vaultId, member.uid);
          const res = await approveMemberAction({ uid: member.uid, safetyCode: member.safetyCode, sealedVaultKey });
          if (!res.ok) throw new Error(res.error);
          return true;
        } finally {
          raw.fill(0);
        }
      });
      if (done) {
        toast.success(`${member.displayName} can now open the vault`);
        router.refresh();
      }
    },
    [confirm, method, myMember, router, vaultId, verifyKeyCheck, withTouch],
  );

  const remove = useCallback(
    async (member: PayrollMember) => {
      const ok = await confirm({
        title: member.status === 'pending' ? `Decline ${member.displayName}'s request?` : `Remove ${member.displayName}?`,
        body:
          member.status === 'pending'
            ? 'They can ask again later.'
            : 'They will no longer be able to open the vault. Anything they already saw or downloaded stays with them.',
        confirmLabel: member.status === 'pending' ? 'Decline' : 'Remove access',
        intent: 'danger',
      });
      if (!ok) return;
      const res = await removeMemberAction({ uid: member.uid });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(member.status === 'pending' ? 'Request declined' : 'Access removed');
        router.refresh();
      }
    },
    [confirm, router],
  );

  const rotateRecovery = useCallback(async () => {
    if (!myMember) return;
    const ok = await confirm({
      title: 'Make a new recovery key?',
      body: 'The old printed recovery key stops working. You will see the new one once — print or store it before closing.',
      confirmLabel: `Continue with ${method}`,
      icon: ShieldCheck,
    });
    if (!ok) return;
    const display = await withTouch(`Confirm with ${method}`, async () => {
      const raw = await openVaultKeyWithPasskey(myMember, vaultId);
      try {
        await verifyKeyCheck(raw);
        const recovery = newRecoveryKey();
        const box = await sealWithRecoveryKey(raw, recovery.bytes, vaultId);
        recovery.bytes.fill(0);
        const res = await rotateRecoveryKeyAction({ recovery: box });
        if (!res.ok) throw new Error(res.error);
        return recovery.display;
      } finally {
        raw.fill(0);
      }
    });
    if (display) {
      setRotatedRecovery(display);
      router.refresh();
    }
  }, [confirm, method, myMember, router, vaultId, verifyKeyCheck, withTouch]);

  // ── Share waiting payslips ──
  // Employees who set up payslip access after a month was uploaded (or on a new
  // device) can't open that month yet. Each time HR unlocks, this browser opens
  // HR's copy and seals a fresh one to the employee's key — no one else can.
  const sharedForKey = useRef<CryptoKey | null>(null);
  useEffect(() => {
    if (!vaultKey || sharedForKey.current === vaultKey) return;
    sharedForKey.current = vaultKey;
    void (async () => {
      const res = await getStaleSelfSlipsAction();
      if (!res.ok || !res.data.length) return;
      const updates = [];
      for (const s of res.data) {
        try {
          const rec = await openPayslipForHr(vaultKey, vaultId, s.employeeId, s.month, s.hrBox);
          updates.push({
            employeeId: s.employeeId,
            month: s.month,
            version: s.version,
            selfBox: await sealPayslipForEmployee(rec, s.key, vaultId),
          });
        } catch (e) {
          console.warn('[payroll] could not share a payslip', s.employeeId, s.month, e);
        }
      }
      if (!updates.length) return;
      const saved = await saveSelfSlipsAction({ updates });
      if (saved.ok && saved.data.shared) {
        const people = new Set(updates.map((u) => u.employeeId)).size;
        toast.success(`Shared ${saved.data.shared} payslip${saved.data.shared === 1 ? '' : 's'}`, {
          description: `${people} employee${people === 1 ? '' : 's'} set up payslip access — they can now see their months.`,
        });
      }
    })();
  }, [vaultId, vaultKey]);

  // ── Auto-lock ──
  const lastActivity = useRef(Date.now());
  const [remaining, setRemaining] = useState(IDLE_LOCK_MS);
  useEffect(() => {
    if (!vaultKey) return;
    lastActivity.current = Date.now();
    let hiddenAt: number | null = null;
    const touchActivity = () => {
      lastActivity.current = Date.now();
    };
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
    events.forEach((ev) => window.addEventListener(ev, touchActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearInterval(tick);
      events.forEach((ev) => window.removeEventListener(ev, touchActivity));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [vaultKey, lock]);

  // A member removed while unlocked loses the in-memory key on the next refresh.
  useEffect(() => {
    if (vaultKey && myMember?.status !== 'active') setVaultKey(null);
  }, [myMember, vaultKey]);

  // ── Render ──
  const overlays = (
    <>
      {dialog}
      <TouchPrompt label={touch} />
      {pendingCreation && (
        <RecoveryKeySheet
          recoveryKey={pendingCreation.recoveryDisplay}
          vaultId={vaultId}
          busy={busy}
          confirmLabel="I've saved it — create the vault"
          onConfirm={finishCreation}
          onCancel={() => {
            setPendingCreation(null);
            toast.message('Vault not created', {
              description: 'You can delete the unused "Bosscoder Payroll Vault" passkey from your password manager.',
            });
          }}
        />
      )}
      {rotatedRecovery && (
        <RecoveryKeySheet
          recoveryKey={rotatedRecovery}
          vaultId={vaultId}
          busy={false}
          confirmLabel="I've saved the new key"
          onConfirm={() => setRotatedRecovery(null)}
        />
      )}
    </>
  );

  if (!vaultKey) {
    return (
      <>
        {overlays}
        <VaultGate
          vaultId={vaultId}
          vault={vault}
          myMember={myMember}
          method={method}
          busy={busy || !hardLoaded}
          onCreate={createVault}
          onRequest={requestAccess}
          onUnlock={() => unlock()}
          onRecover={recover}
        />
      </>
    );
  }

  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);

  return (
    <>
      {overlays}
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-sky-50 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
                <ShieldCheck className="h-[18px] w-[18px]" />
                <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500/30 [animation-duration:2.5s]" />
              </span>
              <div>
                <p className="text-[14px] font-semibold text-emerald-900">Unlocked on this device</p>
                <p className="text-[12px] text-emerald-800/70">
                  Vault <span className="font-mono">{vaultId}</span> · key{' '}
                  <span className="font-mono">{vault?.keyCheck.slice(0, 8).toUpperCase()}</span> · decrypted only in this tab
                </p>
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[12px] tabular-nums',
                  remaining < 60_000
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-600',
                )}
                title="Locks after 10 minutes without activity, or 2 minutes in a background tab"
              >
                <Timer className="h-3.5 w-3.5" />
                {minutes}:{String(seconds).padStart(2, '0')}
              </span>
              <button
                onClick={() => lock()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[13px] font-medium text-white transition hover:bg-slate-700 active:scale-[0.98]"
              >
                <Lock className="h-3.5 w-3.5" /> Lock now
              </button>
            </div>
          </div>
        </div>

        <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:w-fit">
          {(
            [
              ['payroll', 'Payroll'],
              ['prepare', 'Prepare payroll'],
              ['payments', 'Make payment'],
              ['upload', 'Upload CSV'],
              ['access', 'Who has access'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                'relative flex-1 rounded-lg px-4 py-1.5 text-[13px] font-medium transition sm:flex-none',
                tab === id ? 'bg-[#0C447C] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {label}
              {id === 'access' && pendingCount > 0 && (
                <span className="ml-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1 text-[11px] font-semibold text-white">
                  {pendingCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {tab === 'payroll' && (
          <RunViewer
            vaultKey={vaultKey}
            vaultId={vaultId}
            runs={runs}
            directory={directory}
            selected={selectedMonth}
            onSelect={setSelectedMonth}
            onUploadClick={() => setTab('upload')}
            onPrepare={(m) => {
              setPrepareMonth(m);
              setTab('prepare');
            }}
          />
        )}
        {tab === 'prepare' && (
          <PreparePanel
            key={prepareMonth ?? 'default'}
            initialMonth={prepareMonth}
            vaultKey={vaultKey}
            vaultId={vaultId}
            runs={runs}
            directory={directory}
            onFinalised={(month) => {
              setSelectedMonth(month);
              router.refresh();
            }}
            onView={(month) => {
              setSelectedMonth(month);
              setTab('payroll');
            }}
          />
        )}
        {tab === 'payments' && <PaymentsPanel vaultKey={vaultKey} vaultId={vaultId} directory={directory} me={me} />}
        {tab === 'upload' && (
          <UploadPanel
            vaultKey={vaultKey}
            vaultId={vaultId}
            runs={runs}
            directory={directory}
            onSaved={(month) => {
              setSelectedMonth(month);
              router.refresh();
            }}
            onView={(month) => {
              setSelectedMonth(month);
              setTab('payroll');
            }}
          />
        )}
        {tab === 'access' && (
          <MembersPanel
            me={me}
            vault={vault}
            members={members}
            method={method}
            onApprove={approve}
            onRemove={remove}
            onRotateRecovery={rotateRecovery}
          />
        )}
      </div>
    </>
  );
}
