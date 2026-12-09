'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { SleighLottie } from '@/components/festive/sleigh-lottie';
import { playJingle } from '@/lib/jingle';

const MUTE_KEY = 'hr:xmas-sound';
const PLAYED_KEY = 'hr:xmas-sound-played';

/**
 * Home, Christmas season: Santa's sleigh scene, drawn behind the lower half of the
 * page (Quick access cards included) with its ground on the bottom edge of the
 * Stay connected card; the top fades out so nothing looks cut. Sizing and fades:
 * .sleigh-strip / .sleigh-scene in globals.css. A soft "Jingle Bells" plays as it
 * first comes in — once per visit, only if the browser allows sound, never under
 * reduced motion, and not when muted with <SleighSoundToggle />.
 */
export function SleighScene({ className = '' }: { className?: string }) {
  function onStart() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (localStorage.getItem(MUTE_KEY) === 'off' || sessionStorage.getItem(PLAYED_KEY)) return;
    void playJingle().then((played) => {
      if (played) sessionStorage.setItem(PLAYED_KEY, '1');
    });
  }

  return (
    <div aria-hidden="true" className={`sleigh-strip pointer-events-none overflow-hidden ${className}`}>
      <SleighLottie className="sleigh-scene" onStart={onStart} />
    </div>
  );
}

/** Small "Sound on / off" pill for the Christmas jingle; the choice is remembered. */
export function SleighSoundToggle({ className = '' }: { className?: string }) {
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    setMuted(localStorage.getItem(MUTE_KEY) === 'off');
  }, []);

  function toggle() {
    const next = !muted;
    setMuted(next);
    localStorage.setItem(MUTE_KEY, next ? 'off' : 'on');
    if (!next) void playJingle(); // turning sound on plays it once (a click allows audio)
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={!muted}
      aria-label={muted ? 'Turn Christmas sound on' : 'Turn Christmas sound off'}
      title={muted ? 'Christmas sound: off' : 'Christmas sound: on'}
      className={`items-center gap-1.5 rounded-full border border-white/70 bg-white/70 px-2.5 py-1 text-[11px] font-medium text-slate-500 shadow-sm backdrop-blur transition hover:text-slate-800 ${className}`}
    >
      {muted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5 text-[#B45309]" />}
      {muted ? 'Sound off' : 'Sound on'}
    </button>
  );
}
