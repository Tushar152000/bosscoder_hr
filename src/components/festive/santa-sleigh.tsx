import santaSleigh from '@/assets/images/festive/santa-sleigh.webp';

/**
 * Christmas fly-by: the Santa-and-reindeer silhouette from the bosscoder-online
 * Christmas banner, tinted in Bosscoder blue, glides across under the top bar
 * from left to right with a gentle bob. CSS only (`.santa-flyby*` in
 * globals.css); never takes clicks; hidden under reduced motion.
 *
 *   ambient — Home: crosses in ~9s, then rests off-screen; repeats every ~32s.
 *   loading — loading screens: crosses in ~3s, straight away, on a loop.
 */
export function SantaSleighFlyby({ variant = 'ambient' }: { variant?: 'ambient' | 'loading' }) {
  return (
    <div aria-hidden="true" className={`santa-flyby-track${variant === 'loading' ? ' santa-flyby-track--loading' : ''}`}>
      <div className="santa-flyby">
        <div className="santa-flyby-bob">
          <div
            className="santa-flyby-art"
            style={{ WebkitMaskImage: `url(${santaSleigh.src})`, maskImage: `url(${santaSleigh.src})` }}
          />
        </div>
      </div>
    </div>
  );
}
