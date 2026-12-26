import type { CSSProperties } from 'react';
import { festiveSeason } from '@/lib/festive';
import { SantaHat } from './santa-hat';
import { PartyHat } from './party-hat';

/**
 * The season's hat for a logo or avatar: a Santa cap at Christmas, a party hat
 * at New Year, nothing the rest of the year. Both hats share one footprint, so
 * one `style` places either.
 */
export function FestiveHat({ className, style }: { className?: string; style?: CSSProperties }) {
  const season = festiveSeason();
  if (season === 'christmas') return <SantaHat className={className} style={style} />;
  // The cone is narrower than the floppy Santa cap, so it's drawn a little larger in the same spot.
  if (season === 'new-year')
    return <PartyHat className={className} style={{ ...style, transform: `${style?.transform ?? ''} scale(1.18)`.trim() }} />;
  return null;
}
