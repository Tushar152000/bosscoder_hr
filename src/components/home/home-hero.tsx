import Link from 'next/link';
import { Sparkles, type LucideIcon } from 'lucide-react';
import { displayFont } from '@/lib/fonts';
import { Fireworks, type Burst } from '@/components/festive/fireworks';

/** New Year season: fireworks over the banner's right side. */
const HERO_BURSTS: Burst[] = [
  { x: 470, y: 46, r: 30, color: '#F7C33C', delay: 0 },
  { x: 560, y: 92, r: 22, color: '#F472B6', delay: 1.2 },
  { x: 380, y: 98, r: 20, color: '#5EEAD4', delay: 2.1 },
  { x: 620, y: 38, r: 18, color: '#A5B4FC', delay: 0.7 },
  { x: 300, y: 40, r: 16, color: '#F7C33C', delay: 2.7 },
];

export interface HeroAction {
  href: string;
  label: string;
  icon: LucideIcon;
}

interface HomeHeroProps {
  firstName: string;
  /** "morning" | "afternoon" | "evening" (India time). */
  timeOfDay: string;
  dateLabel: string;
  /** Shortcuts shown on the right (below the greeting on small screens). */
  actions?: HeroAction[];
  /** New Year season: the year being welcomed, shown with fireworks. */
  newYear?: number | null;
}

/** Home greeting banner: navy-to-blue gradient (like the login page) with shortcuts. */
export function HomeHero({ firstName, timeOfDay, dateLabel, actions = [], newYear = null }: HomeHeroProps) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#171C49] via-[#1B2A66] to-[#1A4A9E] px-6 py-5 text-white shadow-[0_12px_32px_-16px_rgba(15,35,104,0.55)] md:px-7">
      {/* Soft glows */}
      <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-[#1371FF]/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 left-1/4 h-64 w-64 rounded-full bg-[#7C9BFF]/15 blur-3xl" />
      {/* Light grain over the gradient */}
      <div className="grain-overlay pointer-events-none absolute inset-0 opacity-[0.12]" />
      {newYear && (
        <Fireworks
          bursts={HERO_BURSTS}
          viewBox="0 0 680 140"
          preserveAspectRatio="xMaxYMid slice"
          className="absolute inset-y-0 right-0 h-full w-full opacity-90 md:w-[70%]"
        />
      )}

      <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          {newYear && (
            <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-semibold text-[#FFD772] ring-1 ring-[#FFD772]/30 backdrop-blur">
              <Sparkles className="ny-twinkle h-3.5 w-3.5" /> Happy New Year {newYear}
            </p>
          )}
          <h1 className={`${displayFont.className} text-[22px] font-semibold leading-tight tracking-[-0.02em] md:text-[26px]`}>
            Good {timeOfDay}, {firstName}
          </h1>
          <p className="mt-1 text-[13px] text-white/65">
            {dateLabel} <span className="mx-1.5 text-white/30">·</span> Your workspace overview
          </p>
        </div>

        {actions.length > 0 && (
          <div className="flex flex-wrap gap-2 md:justify-end">
            {actions.map(({ href, label, icon: ActionIcon }, i) => (
              <Link
                key={href}
                href={href}
                className={
                  'group inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-all duration-200 ' +
                  'motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ' +
                  (i === 0
                    ? 'bg-white text-[#0C447C] shadow-[0_8px_20px_-10px_rgba(0,0,0,0.5)] hover:bg-[#F3F8FF]'
                    : 'bg-white/10 text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/20')
                }
              >
                <ActionIcon className="h-[15px] w-[15px]" />
                {label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
