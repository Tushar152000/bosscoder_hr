import type { CSSProperties } from 'react';

/**
 * A Santa cap, drawn here (no image file): shaded red cap drooping to the right,
 * fluffy fur brim and pom-pom. Place it absolutely over the thing it sits on;
 * `style` sets its size, position and tilt. Purely decorative.
 *
 * The gradient ids are fixed: every cap on a page defines the same gradients, so
 * whichever one the browser resolves to draws the same thing.
 */
export function SantaHat({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 64 56"
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none absolute select-none drop-shadow-[0_2px_2px_rgba(15,23,42,0.18)] ${className ?? ''}`}
      style={style}
    >
      <defs>
        <linearGradient id="santa-hat-red" x1="0.1" y1="0.1" x2="0.9" y2="0.9">
          <stop offset="0" stopColor="#F04B57" />
          <stop offset="0.55" stopColor="#D42338" />
          <stop offset="1" stopColor="#A3172A" />
        </linearGradient>
        <radialGradient id="santa-hat-fur" cx="0.4" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.7" stopColor="#F4F6F9" />
          <stop offset="1" stopColor="#D9E0E8" />
        </radialGradient>
      </defs>

      {/* Cap, flopping over to the right */}
      <path
        d="M7 42 C 9 26, 18 10, 34 6 C 44 3.5, 53 8, 56 17 C 57.5 21.5, 57 26, 55 29 C 52 24, 47 21, 42 22 C 46 28, 50 35, 55 42 Z"
        fill="url(#santa-hat-red)"
      />
      {/* Sheen down the front */}
      <path d="M15 40 C 17 28, 23 17, 33 11 C 27 19, 23.5 29, 22.5 40 Z" fill="#FFFFFF" opacity="0.18" />
      {/* Shadow under the fold */}
      <path d="M42 22 C 47 21, 52 24, 55 29 C 52 27.5, 47 26.5, 43.5 27.5 Z" fill="#7F0F1E" opacity="0.45" />

      {/* Pom-pom: a cluster of puffs */}
      <g fill="url(#santa-hat-fur)">
        <circle cx="55.5" cy="31" r="6" />
        <circle cx="51" cy="28.5" r="3" />
        <circle cx="55.5" cy="25.5" r="3" />
        <circle cx="60" cy="28.5" r="3" />
        <circle cx="60.5" cy="33.5" r="3" />
        <circle cx="56" cy="36.5" r="3" />
        <circle cx="51" cy="34" r="3" />
      </g>
      <circle cx="53.5" cy="28.5" r="1.8" fill="#FFFFFF" />

      {/* Fur brim: a band with puffy top and bottom edges */}
      <g fill="url(#santa-hat-fur)">
        <rect x="3" y="38" width="57" height="12" rx="6" />
        {[7, 13.5, 20, 26.5, 33, 39.5, 46, 52.5, 57.5].map((x) => (
          <circle key={`t${x}`} cx={x} cy="39" r="3.4" />
        ))}
        {[8.5, 15, 21.5, 28, 34.5, 41, 47.5, 54].map((x) => (
          <circle key={`b${x}`} cx={x} cy="49.5" r="3" />
        ))}
      </g>
      {/* Soft shading along the brim's lower half */}
      <path d="M5 46 C 20 49.5, 42 49.5, 59 46 L 59 48 C 42 52, 20 52, 5 48 Z" fill="#C9D2DD" opacity="0.55" />
    </svg>
  );
}
