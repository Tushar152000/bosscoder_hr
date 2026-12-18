'use client';

import { createPortal } from 'react-dom';
import { Fingerprint } from 'lucide-react';

/** Shown behind the OS fingerprint / Windows Hello dialog while it's open. */
export function TouchPrompt({ label }: { label: string | null }) {
  if (!label || typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 backdrop-blur-sm" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-5 rounded-3xl bg-white/95 px-10 py-9 shadow-2xl ring-1 ring-black/5">
        <FingerprintPulse />
        <div className="text-center">
          <p className="text-[16px] font-semibold text-slate-900">{label}</p>
          <p className="mt-1 text-[13px] text-slate-500">Follow the prompt from your computer.</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function FingerprintPulse({ size = 'lg' }: { size?: 'lg' | 'xl' }) {
  const box = size === 'xl' ? 'h-28 w-28' : 'h-20 w-20';
  const icon = size === 'xl' ? 'h-14 w-14' : 'h-10 w-10';
  return (
    <span className={`relative flex ${box} items-center justify-center`}>
      <span className="absolute inset-0 animate-ping rounded-full bg-sky-400/25 [animation-duration:1.8s]" />
      <span className="absolute inset-2 animate-ping rounded-full bg-sky-400/20 [animation-delay:0.4s] [animation-duration:1.8s]" />
      <span className="relative flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#0C447C] to-sky-500 text-white shadow-lg shadow-sky-500/30">
        <Fingerprint className={icon} strokeWidth={1.6} />
      </span>
    </span>
  );
}
