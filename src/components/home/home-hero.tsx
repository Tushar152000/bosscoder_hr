import Link from 'next/link';
import { Moon, Sun, type LucideIcon } from 'lucide-react';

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

export function HomeHero({ firstName, timeOfDay, dateLabel, actions = [] }: HomeHeroProps) {
  const isEvening = timeOfDay === 'evening';
  const Icon = isEvening ? Moon : Sun;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#DCE7F7] bg-gradient-to-br from-[#EEF5FF] via-[#F6F9FF] to-white px-6 py-6 md:px-8 md:py-7">
      {/* soft decorative glows */}
      <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#1371FF]/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-1/3 h-48 w-48 rounded-full bg-[#0C447C]/[0.06] blur-3xl" />

      <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500 md:text-[13px]">
            <Icon
              className={isEvening ? 'h-4 w-4 text-indigo-500' : 'h-4 w-4 text-amber-500'}
              fill="currentColor"
            />
            {dateLabel}
          </p>
          <h1 className="mt-2 text-[22px] font-bold leading-tight tracking-tight text-[#202658] md:text-[28px]">
            Good {timeOfDay}, <span className="whitespace-nowrap">{firstName} 👋</span>
          </h1>
          <p className="mt-1 text-[13px] text-slate-600 md:text-[14px]">
            Here&apos;s an overview of your workspace today.
          </p>
        </div>

        {actions.length > 0 && (
          <div className="flex flex-wrap gap-2 md:justify-end">
            {actions.map(({ href, label, icon: ActionIcon }, i) => (
              <Link
                key={href}
                href={href}
                className={
                  'group inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-all duration-200 ' +
                  'motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1371FF]/40 ' +
                  (i === 0
                    ? 'bg-[#0C447C] text-white shadow-[0_6px_16px_-8px_rgba(12,68,124,0.7)] hover:bg-[#0a3a6b] hover:shadow-[0_10px_22px_-10px_rgba(12,68,124,0.8)]'
                    : 'border border-[#DCE7F7] bg-white/80 text-[#0C447C] backdrop-blur hover:border-[#C3D9EF] hover:bg-white')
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
