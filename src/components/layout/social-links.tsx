import { Instagram, Linkedin, Youtube, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { SocialLink, SocialNetwork } from '@/lib/social';

/** Quora isn't in lucide: a simple "Q" mark in the same stroke style. */
function QuoraIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="11.5" cy="11" r="7.5" />
      <path d="M13 14.5c1.2 2.6 2.6 4.5 5.5 4.5" />
    </svg>
  );
}

const ICONS: Record<SocialNetwork, LucideIcon | typeof QuoraIcon> = {
  linkedin: Linkedin,
  youtube: Youtube,
  instagram: Instagram,
  quora: QuoraIcon,
};

/** Hover colour per network, kept subtle. */
const HOVER: Record<SocialNetwork, string> = {
  linkedin: 'hover:text-[#0A66C2] hover:border-[#0A66C2]/30 hover:bg-[#0A66C2]/5',
  youtube: 'hover:text-[#FF0000] hover:border-[#FF0000]/25 hover:bg-[#FF0000]/5',
  instagram: 'hover:text-[#D62976] hover:border-[#D62976]/25 hover:bg-[#D62976]/5',
  quora: 'hover:text-[#B92B27] hover:border-[#B92B27]/25 hover:bg-[#B92B27]/5',
};

/** Each network's own colour, for the "brand" look. */
const BRAND_BG: Record<SocialNetwork, string> = {
  linkedin: 'bg-[#0A66C2]',
  youtube: 'bg-[#FF0000]',
  instagram: 'bg-[radial-gradient(circle_at_30%_107%,#FDF497_0%,#FDF497_5%,#FD5949_45%,#D6249F_60%,#285AEB_90%)]',
  quora: 'bg-[#B92B27]',
};

/**
 * A row of round icon links that open in a new tab. `variant="brand"` fills each
 * with the network's colour (white glyph) and lifts it on hover; the default is
 * a quiet outline that takes the colour on hover.
 */
export function SocialLinks({
  links,
  brand,
  size = 'md',
  variant = 'subtle',
}: {
  links: SocialLink[];
  brand: string;
  size?: 'sm' | 'md';
  variant?: 'subtle' | 'brand';
}) {
  const box = size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  const icon = size === 'sm' ? 'h-3.5 w-3.5' : 'h-[18px] w-[18px]';
  return (
    <ul className="flex items-center gap-1.5">
      {links.map((l) => {
        const Icon = ICONS[l.network];
        return (
          <li key={l.href}>
            <a
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${brand} on ${l.label}`}
              title={`${brand} on ${l.label}`}
              className={cn(
                'flex items-center justify-center rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1371FF]/40',
                box,
                variant === 'brand'
                  ? cn('text-white shadow-sm motion-safe:hover:-translate-y-0.5 hover:shadow-md hover:brightness-110', BRAND_BG[l.network])
                  : cn('border border-slate-200 bg-white text-slate-500', HOVER[l.network]),
              )}
            >
              <Icon className={icon} />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
