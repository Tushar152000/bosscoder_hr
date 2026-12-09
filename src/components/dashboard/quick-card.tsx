import Link from 'next/link';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

type BadgeTone = 'info' | 'warning' | 'success';

const BADGE: Record<BadgeTone, string> = {
  info:    'bg-[#E6F1FB] text-[#0C447C]',
  warning: 'bg-[#FAECE7] text-[#993C1D]',
  success: 'bg-[#E1F5EE] text-[#0F6E56]',
};

interface Props {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
  iconBg: string;
  iconColor: string;
  badge?: string;
  badgeTone?: BadgeTone;
  comingSoon?: boolean;
}

export function QuickCard({
  href,
  title,
  description,
  icon: Icon,
  iconBg,
  iconColor,
  badge,
  badgeTone = 'info',
  comingSoon,
}: Props) {
  return (
    <Link
      href={href}
      aria-disabled={comingSoon || undefined}
      tabIndex={comingSoon ? -1 : undefined}
      className={cn(
        'group relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border p-4',
        comingSoon
          ? 'pointer-events-none border-dashed border-slate-200 bg-slate-50/60'
          : 'border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,35,104,0.06)] transition-all duration-200 hover:border-slate-300 hover:shadow-[0_8px_24px_-12px_rgba(15,35,104,0.22)] motion-safe:hover:-translate-y-0.5',
      )}
    >

      {/* colour wash from the icon on hover */}
      {!comingSoon && (
        <div
          className="pointer-events-none absolute -left-8 -top-8 h-28 w-28 rounded-full opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-60"
          style={{ backgroundColor: iconBg }}
        />
      )}

      <div
        className={cn(
          'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-200',
          !comingSoon && 'group-hover:scale-105',
          comingSoon && 'grayscale',
        )}
        style={{ backgroundColor: iconBg }}
      >
        <Icon size={19} color={iconColor} />
      </div>

      <div className="relative min-w-0 flex-1">
        <p className={cn('flex items-center gap-2 text-[15px] font-semibold leading-snug', comingSoon ? 'text-slate-500' : 'text-slate-900')}>
          <span className="truncate">{title}</span>
          {comingSoon && (
            <span className="shrink-0 rounded-full bg-slate-200/70 px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-[0.8px] text-slate-500">
              Soon
            </span>
          )}
        </p>
        <p className={cn('mt-0.5 line-clamp-2 text-[12.5px] leading-snug', comingSoon ? 'text-slate-400' : 'text-slate-500')}>{description}</p>
        {badge && (
          <span className={cn('mt-1.5 inline-block text-[10px] font-medium px-2 py-0.5 rounded-full', BADGE[badgeTone])}>
            {badge}
          </span>
        )}
      </div>

      {!comingSoon && (
        <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-400 transition-all duration-200 group-hover:bg-[#0C447C] group-hover:text-white">
          <ArrowRight size={15} className="transition-transform duration-200 group-hover:translate-x-0.5" />
        </span>
      )}
    </Link>
  );
}
