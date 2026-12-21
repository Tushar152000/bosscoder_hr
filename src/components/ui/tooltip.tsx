'use client';

import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A tooltip that shows on hover, keyboard focus or tap. It renders on top of the
 * page (portal), so scrolling tables and cards can't clip it, and it stays inside
 * the screen — above the trigger, or below when there's no room.
 */
export function Tooltip({
  content,
  children,
  className,
  width = 280,
}: {
  content: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  width?: number;
}) {
  const id = useId();
  const trigger = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const place = useCallback(() => {
    const t = trigger.current?.getBoundingClientRect();
    const b = bubble.current?.getBoundingClientRect();
    if (!t || !b) return;
    const left = Math.min(Math.max(8, t.left + t.width / 2 - b.width / 2), window.innerWidth - b.width - 8);
    const below = t.top - b.height - 10 < 8;
    setPos({ left, top: below ? t.bottom + 8 : t.top - b.height - 8, below });
  }, []);

  useLayoutEffect(() => {
    if (!open) return setPos(null);
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  return (
    <>
      <span
        ref={trigger}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onTouchStart={() => setOpen((o) => !o)}
        className={cn('inline-flex', className)}
      >
        {children}
      </span>
      {open &&
        createPortal(
          <div
            ref={bubble}
            id={id}
            role="tooltip"
            style={{ maxWidth: width, left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
            className={cn(
              'pointer-events-none fixed z-[100] rounded-lg bg-slate-900 px-3 py-2 text-left text-[12px] font-normal normal-case leading-relaxed tracking-normal text-white shadow-xl transition-opacity duration-100',
              pos ? 'opacity-100' : 'opacity-0',
            )}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

/** A small ⓘ that explains the thing next to it. */
export function Hint({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <Tooltip
      content={
        <>
          {title && <span className="mb-0.5 block font-semibold">{title}</span>}
          {children}
        </>
      }
    >
      <button
        type="button"
        aria-label={title ? `About ${title}` : 'More information'}
        className={cn(
          'inline-grid h-4 w-4 place-items-center rounded-full align-middle text-slate-400 transition hover:text-[#0C447C] focus-visible:text-[#0C447C] focus-visible:outline-none',
          className,
        )}
      >
        <Info className="h-3.5 w-3.5" />
      </button>
    </Tooltip>
  );
}
