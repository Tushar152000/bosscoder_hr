import type { CSSProperties } from 'react';

/**
 * A New Year party hat, drawn here (no image file): a striped cone in Bosscoder
 * blue with gold stripes, a gold band and pom-pom, and a few bits of confetti
 * beside it. Same footprint as the Santa cap (viewBox 64×56, brim along the
 * bottom), so it drops into the same spots with the same `style`. Decorative.
 *
 * The gradient and clip ids are fixed: every hat on a page defines the same ones,
 * so whichever the browser resolves to draws the same thing.
 */
export function PartyHat({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 64 56"
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none absolute select-none drop-shadow-[0_2px_2px_rgba(15,23,42,0.18)] ${className ?? ''}`}
      style={style}
    >
      <defs>
        <linearGradient id="party-hat-cone" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#5B8CFF" />
          <stop offset="0.55" stopColor="#1F5FE0" />
          <stop offset="1" stopColor="#1A2F8F" />
        </linearGradient>
        <linearGradient id="party-hat-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFE58A" />
          <stop offset="0.5" stopColor="#F7C33C" />
          <stop offset="1" stopColor="#D99A16" />
        </linearGradient>
        <clipPath id="party-hat-clip">
          <path d="M8 46 L27 4 L46 46 Q 27 52 8 46 Z" />
        </clipPath>
      </defs>

      {/* Cone */}
      <path d="M8 46 L27 4 L46 46 Q 27 52 8 46 Z" fill="url(#party-hat-cone)" />
      {/* Gold stripes, clipped to the cone */}
      <g clipPath="url(#party-hat-clip)" stroke="url(#party-hat-gold)" strokeWidth="4.2" strokeLinecap="round">
        <line x1="2" y1="26" x2="40" y2="4" />
        <line x1="4" y1="40" x2="52" y2="12" />
        <line x1="10" y1="54" x2="58" y2="26" />
      </g>
      {/* Sheen down the left side */}
      <path d="M13 43 L26 10 L20 43 Z" fill="#FFFFFF" opacity="0.18" />
      {/* Band along the brim */}
      <path d="M7.5 44.5 Q 27 50.5 46.5 44.5 L 47.5 48.5 Q 27 55 6.5 48.5 Z" fill="url(#party-hat-gold)" />

      {/* Pom-pom at the tip */}
      <g fill="url(#party-hat-gold)">
        <circle cx="27" cy="5" r="4.2" />
        <circle cx="23.6" cy="3.6" r="2.3" />
        <circle cx="30.4" cy="3.6" r="2.3" />
        <circle cx="27" cy="1.6" r="2.1" />
      </g>
      <circle cx="25.6" cy="3.8" r="1.3" fill="#FFFFFF" opacity="0.85" />

      {/* Confetti and sparkles beside the hat */}
      <rect x="50" y="10" width="3.2" height="6" rx="1.2" fill="#F472B6" transform="rotate(28 51.6 13)" />
      <rect x="55" y="25" width="3" height="5.6" rx="1.2" fill="#2DD4BF" transform="rotate(-24 56.5 27.8)" />
      <rect x="49" y="33" width="2.8" height="5.2" rx="1.1" fill="#F7C33C" transform="rotate(40 50.4 35.6)" />
      <path d="M57 6 l1.3 3 3 1.3 -3 1.3 -1.3 3 -1.3 -3 -3 -1.3 3 -1.3 z" fill="#F7C33C" />
      <circle cx="60" cy="38" r="1.6" fill="#A78BFA" />
    </svg>
  );
}
