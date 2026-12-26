import { Fireworks, type Burst } from './fireworks';

/**
 * Home, New Year season: a night-city skyline standing on the Stay connected
 * card's top edge, fireworks over it and confetti drifting down. Drawn behind
 * the rest of the page like the Christmas sleigh scene (same placement), with
 * the top and side edges faded (.festive-strip in globals.css). Decorative.
 */

const COLORS = { gold: '#F2B530', blue: '#2F6BFF', pink: '#EC4899', teal: '#14B8A6', violet: '#8B5CF6' };

const BURSTS: Burst[] = [
  { x: 140, y: 214, r: 34, color: COLORS.gold, delay: 0 },
  { x: 330, y: 190, r: 30, color: COLORS.pink, delay: 1.1 },
  { x: 520, y: 222, r: 40, color: COLORS.blue, delay: 2.2 },
  { x: 700, y: 194, r: 32, color: COLORS.teal, delay: 0.6 },
  { x: 880, y: 218, r: 38, color: COLORS.violet, delay: 1.7 },
  { x: 1065, y: 196, r: 32, color: COLORS.gold, delay: 2.8 },
];

// Buildings as [x, width, height], fixed so server and browser match.
function skyline(seed: number, count: number, minH: number, spanH: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  let x = -10;
  for (let i = 0; i < count && x < 1220; i++) {
    const w = 26 + ((i * 37 + seed) % 30);
    const h = minH + ((i * 53 + seed * 7) % spanH);
    out.push([x, w, h]);
    x += w + 3 + ((i * 11 + seed) % 6);
  }
  return out;
}
const BACK = skyline(5, 60, 34, 46);
const FRONT = skyline(17, 60, 16, 34);

const CONFETTI = [
  { left: 4, color: COLORS.pink, delay: 0, dur: 7.5 },
  { left: 11, color: COLORS.gold, delay: 2.4, dur: 8.2 },
  { left: 19, color: COLORS.teal, delay: 4.1, dur: 6.8 },
  { left: 27, color: COLORS.violet, delay: 1.2, dur: 7.9 },
  { left: 35, color: COLORS.blue, delay: 3.3, dur: 7.1 },
  { left: 43, color: COLORS.gold, delay: 5.2, dur: 8.6 },
  { left: 51, color: COLORS.pink, delay: 0.7, dur: 7.4 },
  { left: 59, color: COLORS.teal, delay: 2.9, dur: 8.0 },
  { left: 67, color: COLORS.gold, delay: 4.6, dur: 6.9 },
  { left: 75, color: COLORS.violet, delay: 1.8, dur: 7.7 },
  { left: 83, color: COLORS.blue, delay: 3.8, dur: 8.3 },
  { left: 91, color: COLORS.pink, delay: 5.6, dur: 7.2 },
  { left: 97, color: COLORS.gold, delay: 0.3, dur: 8.8 },
];

export function NewYearScene({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`festive-strip pointer-events-none overflow-hidden ${className}`}>
      <Fireworks bursts={BURSTS} viewBox="0 0 1200 340" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full" />

      {CONFETTI.map((c, i) => (
        <span
          key={i}
          className="confetti-piece absolute top-0 block h-[9px] w-[5px] rounded-[2px]"
          style={{ left: `${c.left}%`, backgroundColor: c.color, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s` }}
        />
      ))}

      <svg viewBox="0 0 1200 120" preserveAspectRatio="xMidYMax slice" className="absolute inset-x-0 bottom-0 h-[120px] w-full">
        <g fill="#1B2A66" opacity="0.06">
          {BACK.map(([x, w, h]) => (
            <rect key={`b${x}`} x={x} y={120 - h} width={w} height={h} rx="2" />
          ))}
        </g>
        <g fill="#1B2A66" opacity="0.11">
          {FRONT.map(([x, w, h]) => (
            <rect key={`f${x}`} x={x} y={120 - h} width={w} height={h} rx="2" />
          ))}
        </g>
        <g fill="#F2B530" opacity="0.6">
          {BACK.filter((_, i) => i % 2 === 0).map(([x, w, h]) => (
            <g key={`w${x}`}>
              <rect x={x + w / 2 - 5} y={120 - h + 8} width="3.5" height="3.5" rx="1" />
              <rect x={x + w / 2 + 2} y={120 - h + 16} width="3.5" height="3.5" rx="1" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
