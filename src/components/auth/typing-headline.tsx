'use client';

import { useEffect, useState } from 'react';

const TYPE_MS = 55;
const ERASE_MS = 28;
const HOLD_MS = 2200;

/**
 * Types each phrase out, holds it, erases it, then moves to the next, with a
 * blinking caret. Under reduced motion it just shows the first phrase.
 */
export function TypingHeadline({ phrases }: { phrases: readonly string[] }) {
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(phrases[0]?.length ?? 0);
  const [erasing, setErasing] = useState(false);
  const [still, setStill] = useState(true);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setStill(reduce);
    if (!reduce) setShown(0);
  }, []);

  useEffect(() => {
    if (still) return;
    const full = phrases[index];
    let t: ReturnType<typeof setTimeout>;
    if (!erasing && shown < full.length) t = setTimeout(() => setShown(shown + 1), TYPE_MS);
    else if (!erasing) t = setTimeout(() => setErasing(true), HOLD_MS);
    else if (shown > 0) t = setTimeout(() => setShown(shown - 1), ERASE_MS);
    else {
      setErasing(false);
      setIndex((index + 1) % phrases.length);
    }
    return () => clearTimeout(t);
  }, [still, shown, erasing, index, phrases]);

  // Never render an empty string: React would remove the text node and add it
  // back, which crashes ("reading 'removeChild'") if a browser extension or page
  // translation has wrapped that node meanwhile. A zero-width space keeps one
  // text node whose value just changes.
  const text = phrases[index].slice(0, shown) || '\u200B';
  return (
    // translate="no": stop Chrome Translate rewriting text that changes every few ms.
    <span translate="no" className="notranslate">
      {/* Screen readers get the whole first phrase, not the letter-by-letter typing. */}
      <span className="sr-only">{phrases[0]}</span>
      <span aria-hidden="true" className="bg-gradient-to-r from-[#7CB1FF] to-[#C3CEFF] bg-clip-text text-transparent">
        {text}
      </span>
      <span aria-hidden="true" className="typing-caret ml-0.5 inline-block h-[0.9em] w-[3px] translate-y-[0.1em] rounded-full bg-[#7CB1FF]" />
    </span>
  );
}
