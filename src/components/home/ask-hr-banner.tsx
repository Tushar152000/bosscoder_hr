'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, MessageCircleQuestion, X } from 'lucide-react';
import { isAskHrNew } from '@/lib/hr-feedback/announce';

const DISMISS_KEY = 'ask-hr-banner-dismissed-v1';

/**
 * A slim one-line "New: Ask HR" announcement on the home page, for the first 15
 * days after launch (see isAskHrNew). Hidden for good once dismissed or once the
 * person follows it to the Ask HR page.
 */
export function AskHrBanner() {
  // 'loading' until localStorage is checked, so people who dismissed it never see a flash.
  const [state, setState] = useState<'loading' | 'show' | 'hide'>('loading');

  useEffect(() => {
    try {
      setState(isAskHrNew() && localStorage.getItem(DISMISS_KEY) !== '1' ? 'show' : 'hide');
    } catch {
      setState(isAskHrNew() ? 'show' : 'hide');
    }
  }, []);

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
    setState('hide');
  }

  if (state !== 'show') return null;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-[#D6E4F5] bg-[#F5F9FF] py-2.5 pl-3 pr-2 sm:pl-3.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#0C447C] text-white">
        <MessageCircleQuestion className="h-4 w-4" />
      </span>

      <p className="min-w-0 flex-1 text-[13px] leading-snug text-slate-600">
        <span className="mr-1.5 inline-flex -translate-y-px items-center rounded-full bg-[#E1F5EE] px-1.5 py-px align-middle text-[10px] font-bold uppercase tracking-wide text-[#0F6E56]">
          New
        </span>
        <span className="font-semibold text-slate-900">Ask HR is here.</span>{' '}
        <span className="hidden sm:inline">
          Raise a query about leave, pay, documents or anything else, and track it until it&apos;s resolved.
        </span>
        <span className="sm:hidden">Raise a query and track it.</span>
      </p>

      <Link
        href="/hr-feedback"
        onClick={dismiss}
        className="group inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-[#0C447C] transition hover:bg-[#E6F0FC]"
      >
        Ask HR
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        title="Dismiss"
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-600"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
