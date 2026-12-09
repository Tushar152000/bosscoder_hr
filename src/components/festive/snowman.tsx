'use client';

import { useEffect, useRef, useState } from 'react';

const EYES = [
  { x: 53, y: 33 },
  { x: 67, y: 33 },
];
const MAX_LOOK = 1.9; // how far the pupils move inside the eyes (SVG units)

/**
 * A little snowman for Home in the Christmas season: soft-shaded (SVG lighting
 * gradients), eyes that follow the pointer, blinks, sways, waves now and then,
 * and hops with a "Brrr!" when clicked. Motion is CSS (`.snowman*` in
 * globals.css); reduced motion keeps him still.
 */
export function Snowman({ className = '' }: { className?: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0.6 });
  const [hop, setHop] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let px = 0;
    let py = 0;
    const update = () => {
      raf = 0;
      const svg = svgRef.current;
      if (!svg) return;
      const r = svg.getBoundingClientRect();
      // Eyes sit ~22% down the drawing, in the middle.
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height * 0.22;
      const dx = px - cx;
      const dy = py - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const reach = Math.min(dist / 80, 1) * MAX_LOOK;
      setLook({ x: (dx / dist) * reach, y: (dy / dist) * reach });
    };
    const onMove = (e: PointerEvent) => {
      px = e.clientX;
      py = e.clientY;
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  function onClick() {
    if (hop) return;
    setHop(true);
    window.setTimeout(() => setHop(false), 1600);
  }

  return (
    <div className={`snowman pointer-events-none select-none ${className}`}>
      {/* Speech bubble on click */}
      <span
        aria-hidden="true"
        className={`absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0C447C] shadow-md ring-1 ring-slate-200 transition-all duration-300 ${hop ? 'opacity-100 -translate-y-1' : 'opacity-0 translate-y-1'}`}
      >
        Brrr! ❄️
      </span>

      {/* Drifting snowflakes behind him */}
      <div aria-hidden="true" className="absolute inset-x-[-24px] top-[-10px] bottom-4 overflow-hidden">
        {[8, 22, 40, 62, 80, 94].map((left, i) => (
          <span
            key={left}
            className="snowman-flake absolute top-0 block rounded-full bg-[#C9DBF2]"
            style={{ left: `${left}%`, width: i % 2 ? 4 : 6, height: i % 2 ? 4 : 6, animationDelay: `${i * 0.9}s`, animationDuration: `${5 + (i % 3)}s` }}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={onClick}
        aria-label="Snowman — click to say hi"
        className="pointer-events-auto relative block rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1371FF]/40"
      >
        <svg ref={svgRef} viewBox="0 0 120 150" width="104" height="130" className={`snowman-body block overflow-visible ${hop ? 'snowman-hop' : ''}`} aria-hidden="true">
          <defs>
            <radialGradient id="snowman-snow" cx="0.35" cy="0.3" r="0.8">
              <stop offset="0" stopColor="#FFFFFF" />
              <stop offset="0.55" stopColor="#F3F7FD" />
              <stop offset="1" stopColor="#C6D6EC" />
            </radialGradient>
            <linearGradient id="snowman-carrot" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#F26B1D" />
              <stop offset="1" stopColor="#FFB04A" />
            </linearGradient>
            <linearGradient id="snowman-hat" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#111827" />
              <stop offset="0.45" stopColor="#374151" />
              <stop offset="1" stopColor="#111827" />
            </linearGradient>
          </defs>

          {/* Ground shadow */}
          <ellipse cx="60" cy="144" rx="38" ry="5" fill="#0F2368" opacity="0.12" />

          {/* Left arm */}
          <g fill="none" stroke="#7B4A26" strokeWidth="2.6" strokeLinecap="round">
            <path d="M39 66 L16 53 M25 58 L21 49 M25 58 L16 60" />
          </g>
          {/* Right arm — waves */}
          <g className="snowman-wave" fill="none" stroke="#7B4A26" strokeWidth="2.6" strokeLinecap="round">
            <path d="M81 66 L104 51 M95 57 L100 48 M95 57 L103 60" />
          </g>

          {/* Body */}
          <circle cx="60" cy="112" r="32" fill="url(#snowman-snow)" />
          <circle cx="60" cy="70" r="24" fill="url(#snowman-snow)" />
          {[63, 72, 81].map((y) => (
            <circle key={y} cx="60" cy={y} r="2.4" fill="#1F2937" />
          ))}

          {/* Scarf */}
          <rect x="40" y="49" width="40" height="8.5" rx="4.25" fill="#D42338" />
          <path d="M66 54 L74 54 L77 72 L69 73 Z" fill="#D42338" />
          <path d="M67.5 60 L75 59.5 M68.5 66 L76 65.5" stroke="#F8FAFC" strokeWidth="1.6" />
          <path d="M46 49.5 L46 57.5 M54 49 L54 58" stroke="#B01E31" strokeWidth="1.2" opacity="0.6" />

          {/* Head */}
          <circle cx="60" cy="34" r="19" fill="url(#snowman-snow)" />
          <circle cx="48.5" cy="40" r="3.2" fill="#F4A6A0" opacity="0.45" />
          <circle cx="71.5" cy="40" r="3.2" fill="#F4A6A0" opacity="0.45" />

          {/* Eyes: whites, pupils that follow the pointer, blinking lids */}
          {EYES.map((e) => (
            <g key={e.x}>
              <ellipse cx={e.x} cy={e.y} rx="4.3" ry="4.7" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="0.6" />
              <g style={{ transform: `translate(${look.x}px, ${look.y}px)`, transition: 'transform 120ms ease-out' }}>
                <circle cx={e.x} cy={e.y} r="2.3" fill="#111827" />
                <circle cx={e.x + 0.8} cy={e.y - 0.9} r="0.7" fill="#FFFFFF" />
              </g>
              <ellipse className="snowman-lid" cx={e.x} cy={e.y} rx="4.6" ry="5" fill="#EAF1FA" />
            </g>
          ))}

          {/* Carrot nose */}
          <path d="M60 38 L78 41.5 L60 43.5 Z" fill="url(#snowman-carrot)" />
          <path d="M66 39.5 L66.5 42.5 M71 40.4 L71.3 42" stroke="#C2410C" strokeWidth="0.7" opacity="0.7" />

          {/* Coal smile */}
          {[[52.5, 45.5], [56, 47.5], [60, 48.2], [64, 47.5], [67.5, 45.5]].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="1.1" fill="#1F2937" />
          ))}

          {/* Top hat with a holly sprig */}
          <ellipse cx="60" cy="19.5" rx="19" ry="3.6" fill="#111827" />
          <rect x="47" y="1" width="26" height="19" rx="2.5" fill="url(#snowman-hat)" />
          <rect x="47" y="13.5" width="26" height="4.2" fill="#D42338" />
          <path d="M68 13 q4 -4 8 -1 q-4 3 -8 1 Z" fill="#2E9E5B" />
          <path d="M68 13 q-1 -5 3 -7 q1 4 -3 7 Z" fill="#23864B" />
          <circle cx="68.5" cy="14.5" r="1.7" fill="#E11D48" />
        </svg>
      </button>
    </div>
  );
}
