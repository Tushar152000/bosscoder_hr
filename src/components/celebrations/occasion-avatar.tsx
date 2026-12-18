import type { TodayOccasion } from '@/lib/celebrations/today';

const STYLE = {
  birthday: {
    glow:
      'radial-gradient(circle at 50% 38%, rgba(244,114,182,0.30) 0%, rgba(251,191,36,0.16) 32%, rgba(255,255,255,0) 62%)',
    colors: ['#F472B6', '#FBBF24', '#38BDF8', '#A78BFA'],
    emojis: ['🎈', '🎁', '🎉', '🎈'],
    chip: 'border-pink-200 bg-gradient-to-r from-pink-50 to-amber-50 text-pink-700',
  },
  anniversary: {
    glow:
      'radial-gradient(circle at 50% 38%, rgba(139,92,246,0.28) 0%, rgba(56,189,248,0.14) 32%, rgba(255,255,255,0) 62%)',
    colors: ['#8B5CF6', '#6366F1', '#38BDF8', '#F59E0B'],
    emojis: ['🎊', '⭐', '✨', '🎉'],
    chip: 'border-violet-200 bg-gradient-to-r from-violet-50 to-sky-50 text-violet-700',
  },
} as const;

/** Fixed confetti layout (percent positions) so server and client render the same. */
const CONFETTI = [
  { x: 8, y: 12, w: 7, h: 3, r: 20 }, { x: 22, y: 6, w: 5, h: 5, r: 0 }, { x: 34, y: 18, w: 6, h: 3, r: -35 },
  { x: 66, y: 8, w: 6, h: 3, r: 40 }, { x: 78, y: 20, w: 5, h: 5, r: 0 }, { x: 92, y: 10, w: 7, h: 3, r: -20 },
  { x: 5, y: 40, w: 5, h: 5, r: 0 }, { x: 16, y: 52, w: 7, h: 3, r: 55 }, { x: 28, y: 34, w: 4, h: 4, r: 0 },
  { x: 72, y: 36, w: 4, h: 4, r: 0 }, { x: 84, y: 48, w: 7, h: 3, r: -50 }, { x: 95, y: 34, w: 5, h: 5, r: 0 },
  { x: 12, y: 74, w: 6, h: 3, r: -15 }, { x: 88, y: 70, w: 6, h: 3, r: 25 }, { x: 40, y: 4, w: 4, h: 4, r: 0 },
  { x: 60, y: 26, w: 6, h: 3, r: 70 },
];
const EMOJI_SPOTS = [
  { x: 10, y: 16, s: 22 }, { x: 82, y: 12, s: 20 }, { x: 6, y: 56, s: 18 }, { x: 86, y: 54, s: 22 },
];

/**
 * Festive layer behind a profile avatar on the person's birthday / work anniversary:
 * a soft glow, confetti and a few floating emoji. Place it first inside a `relative`
 * container; the avatar and text after it sit on top. Nothing on other days.
 */
export function OccasionBackdrop({
  occasion,
  compact = false,
  className = '',
}: {
  occasion: TodayOccasion | null | undefined;
  compact?: boolean;
  className?: string;
}) {
  if (!occasion) return null;
  const s = STYLE[occasion.kind];
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div className="absolute inset-0" style={{ background: s.glow }} />
      {CONFETTI.map((c, i) => (
        <span
          key={i}
          className="occasion-float absolute"
          style={{
            left: `${c.x}%`,
            top: `${c.y}%`,
            width: c.w,
            height: c.h,
            borderRadius: c.w === c.h ? 9999 : 2,
            background: s.colors[i % s.colors.length],
            transform: `rotate(${c.r}deg)`,
            opacity: 0.8,
            animationDelay: `${(i % 5) * 0.45}s`,
          }}
        />
      ))}
      {(compact ? EMOJI_SPOTS.slice(0, 2) : EMOJI_SPOTS).map((e, i) => (
        <span
          key={i}
          className="occasion-float absolute select-none"
          style={{ left: `${e.x}%`, top: `${e.y}%`, fontSize: e.s, animationDelay: `${i * 0.7}s` }}
        >
          {s.emojis[i]}
        </span>
      ))}
    </div>
  );
}

/** "Happy birthday! 🎂" / "3 years at Bosscoder today 🎉" — or nothing. */
export function OccasionChip({
  occasion,
  firstName,
  own = false,
  className = '',
}: {
  occasion: TodayOccasion | null | undefined;
  firstName?: string;
  /** On the person's own screens: speak to them ("Happy birthday!"). */
  own?: boolean;
  className?: string;
}) {
  if (!occasion) return null;
  const s = STYLE[occasion.kind];
  const text =
    occasion.kind === 'birthday'
      ? own
        ? 'Happy birthday! 🎂'
        : `${firstName ? `${firstName}'s` : 'Their'} birthday today 🎂`
      : `${occasion.years} ${occasion.years === 1 ? 'year' : 'years'} at Bosscoder today 🎉`;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold ${s.chip} ${className}`}
    >
      {text}
    </span>
  );
}

/** Soft row / card background for someone celebrating today. */
export const OCCASION_TINT = {
  birthday: 'bg-gradient-to-r from-pink-50/90 via-amber-50/40 to-transparent',
  anniversary: 'bg-gradient-to-r from-violet-50/90 via-sky-50/40 to-transparent',
} as const;

/** Small "🎂 Birthday today" / "🎉 3 yrs today" tag for lists. */
export function OccasionTag({ occasion }: { occasion: TodayOccasion | null | undefined }) {
  if (!occasion) return null;
  const s = STYLE[occasion.kind];
  return (
    <span className={`ml-1.5 inline-flex rounded-full border px-1.5 py-px align-[1px] text-[10.5px] font-semibold ${s.chip}`}>
      {occasion.kind === 'birthday' ? '🎂 Birthday today' : `🎉 ${occasion.years} ${occasion.years === 1 ? 'yr' : 'yrs'} today`}
    </span>
  );
}
