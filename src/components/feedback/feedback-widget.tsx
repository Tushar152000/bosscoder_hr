'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Check, Loader2, MessageCircle, RotateCw, Send, X } from 'lucide-react';
import { submitFeedbackAction } from '@/app/(app)/feedback/actions';
import { cn } from '@/lib/utils';

const MAX = 2000;
const CLOSE_MS = 160;

type Msg =
  | { id: number; from: 'team'; text: string }
  | { id: number; from: 'me'; text: string; status: 'sending' | 'sent' | 'failed'; error?: string };

const STARTERS = [
  { label: '🐞 Report a bug', text: 'Bug: ' },
  { label: '💡 Suggest an idea', text: 'Idea: ' },
  { label: '🤔 Something’s confusing', text: 'Confusing: ' },
];

let nextId = 1;

/**
 * Floating chat-style feedback (bottom-right). Eases open from the button, keeps the
 * whole conversation for the visit, shows each message's state (sending → sent, or a
 * retry if it failed) and a short "typing" pause before the team's thank-you.
 */
export function FeedbackWidget({ firstName }: { firstName: string }) {
  const pathname = usePathname();
  const [phase, setPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const [message, setMessage] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [typing, setTyping] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentCount = useRef(0);

  const open = phase !== 'closed';
  const sending = msgs.some((m) => m.from === 'me' && m.status === 'sending');

  const close = useCallback(() => {
    setPhase((p) => (p === 'open' ? 'closing' : p));
    setTimeout(() => setPhase((p) => (p === 'closing' ? 'closed' : p)), CLOSE_MS);
    launcherRef.current?.focus();
  }, []);

  useEffect(() => {
    if (phase === 'open') textRef.current?.focus();
  }, [phase]);

  // Esc closes the panel.
  useEffect(() => {
    if (phase !== 'open') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, close]);

  // Keep the newest message in view.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, typing]);

  // Grow the box with its text, up to ~6 lines.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [message, phase]);

  async function deliver(id: number, text: string) {
    const patch = (p: Partial<Extract<Msg, { from: 'me' }>>) =>
      setMsgs((all) => all.map((m) => (m.id === id && m.from === 'me' ? { ...m, ...p } : m)));
    patch({ status: 'sending', error: undefined });
    let res: Awaited<ReturnType<typeof submitFeedbackAction>>;
    try {
      res = await submitFeedbackAction({ message: text, page: pathname });
    } catch {
      res = { ok: false, error: 'Couldn’t reach the server. Check your connection and retry.' };
    }
    if (!res.ok) {
      patch({ status: 'failed', error: res.error });
      return;
    }
    patch({ status: 'sent' });
    const first = sentCount.current++ === 0;
    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      setMsgs((all) => [
        ...all,
        {
          id: nextId++,
          from: 'team',
          text: first
            ? 'Thanks! Your feedback is with the HR portal team. 🙌 Anything else?'
            : 'Got it — sent to the team as well. ✓',
        },
      ]);
    }, 700);
  }

  function send() {
    const text = message.trim();
    if (!text || sending) return;
    const id = nextId++;
    setMsgs((all) => [...all, { id, from: 'me', text, status: 'sending' }]);
    setMessage('');
    void deliver(id, text);
  }

  function applyStarter(prefix: string) {
    setMessage((m) => (m.trim() ? m : prefix));
    requestAnimationFrame(() => {
      const el = textRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }

  const left = MAX - message.length;

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-label="Send feedback"
          className={cn(
            'flex w-[calc(100vw-2.5rem)] max-w-sm origin-bottom-right flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_60px_-12px_rgba(12,68,124,0.28)]',
            phase === 'closing' ? 'feedback-panel-out' : 'feedback-panel-in',
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-gradient-to-r from-[#0C447C] to-[#185FA5] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/15">
                <MessageCircle className="h-4 w-4" />
                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0C447C]" />
              </span>
              <div>
                <p className="text-[14px] font-semibold leading-tight">Feedback</p>
                <p className="text-[11px] text-white/75">Goes straight to the HR portal team</p>
              </div>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close feedback"
              className="rounded-full p-1.5 text-white/80 transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Conversation */}
          <div
            ref={scrollRef}
            aria-live="polite"
            className="flex max-h-80 min-h-[150px] flex-col gap-2 overflow-y-auto bg-slate-50 px-4 py-4"
          >
            <Bubble from="team">
              Hi {firstName} 👋 How&apos;s the HR portal working for you? Ideas, bugs or anything that felt
              confusing — tell us here.
            </Bubble>

            {msgs.length === 0 && (
              <div className="feedback-msg-in mt-1 flex flex-wrap gap-1.5">
                {STARTERS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => applyStarter(s.text)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-medium text-slate-600 transition hover:border-[#0C447C]/40 hover:bg-[#EBF3FE] hover:text-[#0C447C]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {msgs.map((m) =>
              m.from === 'team' ? (
                <Bubble key={m.id} from="team">{m.text}</Bubble>
              ) : (
                <div key={m.id} className="feedback-msg-in flex flex-col items-end gap-1">
                  <div
                    className={cn(
                      'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-[13px] text-white transition-opacity',
                      m.status === 'failed' ? 'bg-slate-400' : 'bg-[#0C447C]',
                      m.status === 'sending' && 'opacity-70',
                    )}
                  >
                    {m.text}
                  </div>
                  <span className="flex items-center gap-1 pr-1 text-[10px] text-slate-400">
                    {m.status === 'sending' && (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" /> Sending…
                      </>
                    )}
                    {m.status === 'sent' && (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" /> Sent
                      </>
                    )}
                    {m.status === 'failed' && (
                      <span className="flex items-center gap-1.5 text-red-600">
                        Not sent{m.error ? ` — ${m.error}` : ''}
                        <button
                          type="button"
                          onClick={() => void deliver(m.id, m.text)}
                          className="inline-flex items-center gap-0.5 font-semibold underline-offset-2 hover:underline"
                        >
                          <RotateCw className="h-3 w-3" /> Retry
                        </button>
                      </span>
                    )}
                  </span>
                </div>
              ),
            )}

            {typing && (
              <div
                aria-label="The team is typing"
                className="feedback-msg-in flex w-fit items-center gap-1 rounded-2xl rounded-tl-sm bg-white px-3.5 py-3 shadow-sm ring-1 ring-slate-100"
              >
                {[0, 150, 300].map((d) => (
                  <span
                    key={d}
                    className="feedback-dot h-1.5 w-1.5 rounded-full bg-slate-400"
                    style={{ animationDelay: `${d}ms` }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="border-t border-slate-100 bg-white p-3">
            <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5 transition focus-within:border-[#0C447C] focus-within:ring-2 focus-within:ring-[#0C447C]/15">
              <textarea
                ref={textRef}
                value={message}
                onChange={(e) => setMessage(e.target.value.slice(0, MAX))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={1}
                maxLength={MAX}
                aria-label="Your feedback"
                placeholder={msgs.length ? 'Anything else?' : 'Write your feedback…'}
                className="max-h-[132px] min-h-[36px] flex-1 resize-none bg-transparent px-1.5 py-2 text-base leading-snug text-slate-800 outline-none placeholder:text-slate-400 sm:text-[13px]"
              />
              <button
                type="button"
                onClick={send}
                disabled={sending || !message.trim()}
                aria-label="Send feedback"
                className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0C447C] text-white transition hover:bg-[#0a3a6a] active:scale-95 disabled:bg-slate-200 disabled:text-slate-400"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-1.5 flex justify-between gap-2 px-1 text-[10px] text-slate-400">
              <span>Enter to send · Shift+Enter for a new line</span>
              {left <= 200 && <span className={cn(left <= 50 && 'text-amber-600')}>{left} left</span>}
            </div>
          </div>
        </div>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? close() : setPhase('open'))}
        aria-expanded={open}
        aria-label={open ? 'Close feedback' : 'Send feedback'}
        className="flex h-12 items-center gap-2 rounded-full bg-[#0C447C] px-4 text-[13px] font-semibold text-white shadow-lg shadow-[#0C447C]/30 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#0a3a6a] hover:shadow-xl active:translate-y-0 active:scale-95"
      >
        <span className="relative h-5 w-5">
          <MessageCircle
            className={cn('absolute inset-0 h-5 w-5 transition-all duration-200', open ? 'rotate-90 scale-50 opacity-0' : 'opacity-100')}
          />
          <X
            className={cn('absolute inset-0 h-5 w-5 transition-all duration-200', open ? 'opacity-100' : '-rotate-90 scale-50 opacity-0')}
          />
        </span>
        <span
          className={cn(
            'overflow-hidden whitespace-nowrap transition-all duration-200',
            open ? 'max-w-0 opacity-0' : 'max-w-[80px] opacity-100',
          )}
        >
          Feedback
        </span>
      </button>
    </div>
  );
}

function Bubble({ from, children }: { from: 'team'; children: React.ReactNode }) {
  return (
    <div
      data-from={from}
      className="feedback-msg-in max-w-[85%] self-start rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700 shadow-sm ring-1 ring-slate-100"
    >
      {children}
    </div>
  );
}
