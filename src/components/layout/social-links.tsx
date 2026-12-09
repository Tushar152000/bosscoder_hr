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

/** A row of round icon links that open in a new tab. */
export function SocialLinks({ links, brand, size = 'md' }: { links: SocialLink[]; brand: string; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';
  const icon = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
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
                'flex items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors duration-200',
                box,
                HOVER[l.network],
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
