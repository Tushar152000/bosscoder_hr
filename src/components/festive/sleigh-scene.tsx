import { SleighLottie } from '@/components/festive/sleigh-lottie';

/**
 * Home, Christmas season: Santa's sleigh scene. Placed just above the Stay
 * connected card so its trees stand on the card's top edge; drawn behind the rest
 * of the page, so the Quick access cards simply cover it where they overlap; the
 * top and side edges fade. Sizing and fades: .sleigh-strip / .sleigh-scene in
 * globals.css.
 */
export function SleighScene({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`sleigh-strip pointer-events-none overflow-hidden ${className}`}>
      <SleighLottie className="sleigh-scene" />
    </div>
  );
}
