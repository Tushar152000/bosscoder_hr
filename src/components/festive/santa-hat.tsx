import type { CSSProperties } from 'react';

/**
 * A small Santa cap, drawn here (no image file). Place it absolutely over the
 * thing it sits on; `style` sets its size, position and tilt. Purely decorative.
 */
export function SantaHat({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 64 56"
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none absolute select-none drop-shadow-sm ${className ?? ''}`}
      style={style}
    >
      {/* Cap: a cone that flops over to the right */}
      <path d="M8 42 C 10 22, 22 6, 40 6 C 50 6, 56 12, 58 20 C 52 16, 46 16, 42 20 C 46 26, 50 34, 54 42 Z" fill="#D7263D" />
      {/* Shading on the left side of the cap */}
      <path d="M8 42 C 10 26, 18 14, 30 9 C 22 18, 18 30, 18 42 Z" fill="#B01E31" />
      {/* Pom-pom */}
      <circle cx="57" cy="22" r="6.5" fill="#FFFFFF" />
      <circle cx="55.5" cy="20.5" r="2.5" fill="#F1F5F9" />
      {/* Fur brim */}
      <rect x="2" y="38" width="58" height="13" rx="6.5" fill="#FFFFFF" />
      <rect x="2" y="44.5" width="58" height="6.5" rx="3.25" fill="#E2E8F0" />
    </svg>
  );
}
