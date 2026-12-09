import Link from 'next/link';
import { type LucideIcon } from 'lucide-react';
import { displayFont } from '@/lib/fonts';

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
}

/** Home greeting banner: navy-to-blue gradient (like the login page) with shortcuts. */
export function HomeHero({ firstName, timeOfDay, dateLabel, actions = [] }: HomeHeroProps) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#171C49] via-[#1B2A66] to-[#1A4A9E] px-6 py-5 text-white shadow-[0_12px_32px_-16px_rgba(15,35,104,0.55)] md:px-7">
      {/* Soft glows */}
      <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-[#1371FF]/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 left-1/4 h-64 w-64 rounded-full bg-[#7C9BFF]/15 blur-3xl" />
      {/* Light grain over the gradient */}
      <div className="grain-overlay pointer-events-none absolute inset-0 opacity-[0.12]" />

      <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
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
