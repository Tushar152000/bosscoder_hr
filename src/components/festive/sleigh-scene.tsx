'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { SleighLottie } from '@/components/festive/sleigh-lottie';
import { playJingle } from '@/lib/jingle';

const MUTE_KEY = 'hr:xmas-sound';
const PLAYED_KEY = 'hr:xmas-sound-played';

/**
 * Home, Christmas season: the sleigh scene (see .sleigh-strip / .sleigh-scene in
 * globals.css) plus a soft "Jingle Bells" as it first comes in — once per visit
 * (browser session), only if the browser allows sound, never under reduced motion,
 * and mutable with the bell button (remembered).
 */
export function SleighScene() {
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    setMuted(localStorage.getItem(MUTE_KEY) === 'off');
  }, []);

  function onStart() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (localStorage.getItem(MUTE_KEY) === 'off' || sessionStorage.getItem(PLAYED_KEY)) return;
    void playJingle().then((played) => {
      if (played) sessionStorage.setItem(PLAYED_KEY, '1');
    });
  }

  function toggle() {
    const next = !muted;
    setMuted(next);
    localStorage.setItem(MUTE_KEY, next ? 'off' : 'on');
    if (!next) void playJingle(); // turning sound on plays it once (a click allows audio)
  }

  return (
    <>
      <div className="sleigh-strip pointer-events-none absolute inset-y-0 left-0 -right-[168px] overflow-hidden">
        <SleighLottie className="sleigh-scene" onStart={onStart} />
        <button
          type="button"
          onClick={toggle}
          aria-pressed={!muted}
          aria-label={muted ? 'Turn Christmas sound on' : 'Turn Christmas sound off'}
          title={muted ? 'Christmas sound: off' : 'Christmas sound: on'}
          className="sleigh-sound pointer-events-auto absolute left-[13%] top-2 z-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white/85 px-2.5 py-1 text-[11px] font-medium text-slate-500 shadow-sm backdrop-blur transition hover:text-slate-800"
        >
          {muted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5 text-[#B45309]" />}
          {muted ? 'Sound off' : 'Sound on'}
        </button>
      </div>
    </>
  );
}
