'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Download, KeyRound, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

/**
 * Shows a recovery key exactly once. It's the only way back in if every
 * member's passkey is lost — the server can't reset it.
 */
export function RecoveryKeySheet({
  recoveryKey,
  vaultId,
  busy,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  recoveryKey: string;
  vaultId: string;
  busy: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel?: () => void;
}) {
  const [saved, setSaved] = useState(false);
  if (typeof document === 'undefined') return null;

  const sheetText = [
    'BOSSCODER PAYROLL VAULT — RECOVERY KEY',
    '',
    `Vault: ${vaultId}    Site: ${location.host}`,
    `Created: ${new Date().toLocaleString('en-IN')}`,
    '',
    recoveryKey,
    '',
    'This key opens every month of payroll if all passkeys are lost.',
    'Keep it offline (printed, in a safe). Never paste it into chat, email or a shared drive.',
  ].join('\n');

  const download = () => {
    const url = URL.createObjectURL(new Blob([sheetText], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `payroll-vault-${vaultId}-recovery-key.txt` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const print = () => {
    const w = window.open('', '_blank', 'width=640,height=480');
    if (!w) return toast.error('Allow pop-ups to print.');
    const pre = w.document.createElement('pre');
    pre.style.cssText = 'font: 16px/1.6 ui-monospace, Menlo, monospace; padding: 32px; white-space: pre-wrap;';
    pre.textContent = sheetText;
    w.document.body.appendChild(pre);
    w.document.title = 'Payroll vault recovery key';
    w.print();
    w.close();
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[560px] overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="bg-gradient-to-br from-slate-900 to-[#0C447C] px-6 py-5 text-white">
          <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-sky-200">
            <KeyRound className="h-4 w-4" /> Recovery key
          </div>
          <h2 className="mt-1 text-[20px] font-semibold">Save this before you continue</h2>
          <p className="mt-1 text-[13px] text-slate-300">
            If every passkey is lost, this is the only way to open the vault. Nobody — not HR, not the developers — can
            reset it. It won&apos;t be shown again.
          </p>
        </div>
        <div className="space-y-4 px-6 py-5">
          <div className="grid grid-cols-4 gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4">
            {recoveryKey.split('-').map((g, i) => (
              <span
                key={i}
                className="rounded-md bg-white py-2 text-center font-mono text-[17px] font-semibold tracking-[0.12em] text-slate-900 shadow-sm ring-1 ring-slate-200"
              >
                {g}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={print}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
            <Button variant="secondary" size="sm" onClick={download}>
              <Download className="h-3.5 w-3.5" /> Download .txt
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigator.clipboard.writeText(recoveryKey).then(() => toast.success('Copied — paste it somewhere offline'))}
            >
              <Copy className="h-3.5 w-3.5" /> Copy
            </Button>
          </div>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-900 ring-1 ring-amber-200">
            Best: print it and keep it with the founders. If you download it, move it off this laptop afterwards.
          </p>
          <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[#0C447C]"
              checked={saved}
              onChange={(e) => setSaved(e.target.checked)}
            />
            I&apos;ve stored the recovery key somewhere safe and offline.
          </label>
          <div className="flex justify-end gap-2 pt-1">
            {onCancel && (
              <Button variant="ghost" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
            )}
            <Button onClick={onConfirm} disabled={!saved} isLoading={busy}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
