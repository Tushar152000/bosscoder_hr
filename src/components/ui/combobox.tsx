'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ComboOption {
  value: string;
  hint?: string;
}

/**
 * Pick from a list or type your own. The list floats above the page (portal), so
 * scrolling tables don't clip it. Keyboard: ↑ ↓ to move, Enter to choose, Esc to close.
 */
export function Combobox({
  value,
  onChange,
  options,
  placeholder = 'Select or type',
  disabled,
  warn,
  className,
  maxLength = 40,
}: {
  value: string;
  onChange: (v: string) => void;
  options: ComboOption[];
  placeholder?: string;
  disabled?: boolean;
  warn?: boolean;
  className?: string;
  maxLength?: number;
}) {
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);

  const q = query.trim().toLowerCase();
  const filtered = q ? options.filter((o) => o.value.toLowerCase().includes(q)) : options;
  const custom = query.trim() && !options.some((o) => o.value.toLowerCase() === q) ? query.trim() : null;
  const items: { value: string; hint?: string; custom?: boolean }[] = [
    ...filtered,
    ...(custom ? [{ value: custom, hint: 'Use your own type', custom: true }] : []),
  ];

  const place = useCallback(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 240);
    const up = window.innerHeight - r.bottom < 280 && r.top > 280;
    setPos({ left: Math.min(r.left, window.innerWidth - width - 8), top: up ? r.top - 6 : r.bottom + 6, width, up });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  // Close on a click anywhere else.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || document.getElementById(listId)?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, listId]);

  const choose = (v: string) => {
    onChange(v.slice(0, maxLength));
    setQuery('');
    setOpen(false);
  };

  const openList = () => {
    if (disabled) return;
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  return (
    <>
      <div
        ref={box}
        className={cn(
          'flex h-8 items-center rounded-md border bg-white text-[12.5px] transition focus-within:border-[#0C447C] focus-within:ring-2 focus-within:ring-[#0C447C]/15',
          warn ? 'border-amber-400 bg-amber-50' : 'border-slate-200',
          disabled && 'bg-slate-50 opacity-70',
          className,
        )}
      >
        <input
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          value={open ? query : value}
          placeholder={open && value ? value : placeholder}
          disabled={disabled}
          onFocus={openList}
          onClick={() => !open && openList()}
          onChange={(e) => {
            setQuery(e.target.value.slice(0, maxLength));
            setActive(0);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) openList();
              else setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && open) {
              e.preventDefault();
              if (items[active]) choose(items[active].value);
              else setOpen(false);
            } else if (e.key === 'Escape') {
              setOpen(false);
              input.current?.blur();
            } else if (e.key === 'Tab') setOpen(false);
          }}
          className="h-full min-w-0 flex-1 bg-transparent pl-2 text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        {value && !disabled ? (
          <button
            type="button"
            aria-label="Clear type"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose('')}
            className="grid h-full w-6 place-items-center text-slate-400 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Show types"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (open ? setOpen(false) : (openList(), input.current?.focus()))}
          className="grid h-full w-7 place-items-center border-l border-slate-100 text-slate-500 hover:text-[#0C447C]"
        >
          <ChevronDown className={cn('h-4 w-4 transition', open && 'rotate-180')} />
        </button>
      </div>

      {open &&
        pos &&
        createPortal(
          <ul
            id={listId}
            role="listbox"
            style={{ left: pos.left, top: pos.top, width: pos.width, transform: pos.up ? 'translateY(-100%)' : undefined }}
            className="fixed z-[100] max-h-[260px] overflow-auto rounded-xl border border-slate-200 bg-white p-1 text-[13px] shadow-xl"
          >
            {items.length === 0 && <li className="px-3 py-2 text-slate-400">Type to add your own</li>}
            {items.map((o, i) => {
              const selected = !o.custom && o.value === value;
              return (
                <li
                  key={(o.custom ? '+' : '') + o.value}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o.value)}
                  className={cn(
                    'flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2',
                    i === active ? 'bg-[#EBF3FE]' : 'hover:bg-slate-50',
                    o.custom && 'border-t border-slate-100',
                  )}
                >
                  <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center text-[#0C447C]">
                    {o.custom ? <Plus className="h-3.5 w-3.5" /> : selected ? <Check className="h-3.5 w-3.5" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className={cn('block font-medium', selected ? 'text-[#0C447C]' : 'text-slate-900')}>
                      {o.custom ? `Use “${o.value}”` : o.value}
                    </span>
                    {o.hint && <span className="block text-[11.5px] text-slate-500">{o.hint}</span>}
                  </span>
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </>
  );
}
