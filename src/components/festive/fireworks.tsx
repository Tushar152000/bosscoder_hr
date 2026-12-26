import type { CSSProperties } from 'react';

export interface Burst {
  x: number;
  y: number;
  /** Radius, in viewBox units. */
  r: number;
  color: string;
  /** Seconds before this burst's first bloom; bursts then repeat every `period`. */
  delay: number;
}

const RAYS = Array.from({ length: 12 }, (_, i) => i * 30);

/**
 * Fireworks drawn as SVG and animated with CSS only (.fw-burst / .fw-spark in
 * globals.css): each burst blooms, hangs, and fades, then repeats. Fixed
 * positions, so server and browser draw the same thing. Under reduced motion the
 * bursts show still. Decorative.
 */
export function Fireworks({
  bursts,
  viewBox,
  className = '',
  style,
  preserveAspectRatio = 'xMidYMid slice',
  period = 3.6,
}: {
  bursts: Burst[];
  viewBox: string;
  className?: string;
  style?: CSSProperties;
  preserveAspectRatio?: string;
  period?: number;
}) {
  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio={preserveAspectRatio}
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none select-none ${className}`}
      style={style}
    >
      {bursts.map((b, i) => (
        <g key={i} transform={`translate(${b.x} ${b.y})`}>
          <g className="fw-burst" style={{ animationDelay: `${b.delay}s`, animationDuration: `${period}s` }}>
            {RAYS.map((deg) => (
              <g key={deg} transform={`rotate(${deg})`}>
                <line x1="0" y1={-b.r * 0.28} x2="0" y2={-b.r * 0.82} stroke={b.color} strokeWidth={Math.max(1.4, b.r / 22)} strokeLinecap="round" />
                <circle cx="0" cy={-b.r} r={Math.max(1.3, b.r / 26)} fill={b.color} />
              </g>
            ))}
            {RAYS.map((deg) => (
              <circle
                key={`s${deg}`}
                cx="0"
                cy={-b.r * 0.55}
                r={Math.max(0.9, b.r / 40)}
                fill="#FFFFFF"
                opacity="0.85"
                transform={`rotate(${deg + 15})`}
              />
            ))}
            <circle r={Math.max(1.6, b.r / 16)} fill="#FFFFFF" />
          </g>
        </g>
      ))}
    </svg>
  );
}
