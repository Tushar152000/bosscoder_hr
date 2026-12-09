import Link from 'next/link';
import { Moon, Sun, type LucideIcon } from 'lucide-react';
import Image from 'next/image';
import { displayFont } from '@/lib/fonts';
import { isChristmasSeason } from '@/lib/festive';
import santaSleigh from '@/assets/images/festive/santa-sleigh-white.webp';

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
  const isEvening = timeOfDay === 'evening';
  const Icon = isEvening ? Moon : Sun;

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#171C49] via-[#1B2A66] to-[#1A4A9E] px-6 py-6 text-white shadow-[0_12px_32px_-16px_rgba(15,35,104,0.55)] md:px-8 md:py-7">
      {/* Soft glows, a faint dot grid, and the logomark as a watermark */}
      <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-[#1371FF]/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 left-1/4 h-64 w-64 rounded-full bg-[#7C9BFF]/15 blur-3xl" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1.2px)', backgroundSize: '18px 18px' }}
      />
      {/* Light grain over the gradient */}
      <div className="grain-overlay pointer-events-none absolute inset-0 opacity-[0.12]" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/bosscoder-icon-white.svg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute -right-4 top-1/2 hidden h-44 w-auto -translate-y-1/2 opacity-[0.07] lg:block"
      />

      {/* Christmas season: Santa's sleigh flies across the top of the banner, snow drifts down. */}
      {isChristmasSeason() && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {[6, 18, 31, 47, 58, 72, 86, 95].map((left, i) => (
            <span
              key={left}
              className="hero-flake absolute top-0 block rounded-full bg-white"
              style={{ left: `${left}%`, width: i % 2 ? 3 : 4, height: i % 2 ? 3 : 4, animationDelay: `${i * 0.8}s`, animationDuration: `${6 + (i % 4)}s` }}
            />
          ))}
          <div className="hero-sleigh">
            <div className="hero-sleigh-bob">
              <Image src={santaSleigh} alt="" width={150} height={69} className="opacity-90" />
            </div>
          </div>
        </div>
      )}

      <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-medium text-white/85 ring-1 ring-white/15 backdrop-blur">
            <Icon className={isEvening ? 'h-3.5 w-3.5 text-indigo-200' : 'h-3.5 w-3.5 text-amber-300'} fill="currentColor" />
            {dateLabel}
          </p>
          <h1 className={`${displayFont.className} mt-3 text-[24px] font-semibold leading-tight tracking-[-0.02em] md:text-[30px]`}>
            Good {timeOfDay}, <span className="whitespace-nowrap">{firstName} 👋</span>
          </h1>
          <p className="mt-1 text-[13px] text-white/70 md:text-[14px]">Here&apos;s an overview of your workspace today.</p>
        </div>

        {actions.length > 0 && (
          <div className="flex flex-wrap gap-2 md:justify-end">
            {actions.map(({ href, label, icon: ActionIcon }, i) => (
              <Link
                key={href}
                href={href}
                className={
                  'group inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-all duration-200 ' +
                  'motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ' +
                  (i === 0
                    ? 'bg-white text-[#0C447C] shadow-[0_8px_20px_-10px_rgba(0,0,0,0.5)] hover:bg-[#F3F8FF]'
                    : 'bg-white/10 text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/20')
                }
              >
                <ActionIcon className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                {label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
