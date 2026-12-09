'use client';

import { useEffect, useRef } from 'react';

/**
 * "Christmas Sleigh" from LottieFiles (Lottie Simple License — free to use, no
 * attribution needed): Santa's sleigh flies across while snowy trees pop up.
 * Played with LottieFiles' own player (dotLottie, loaded on demand); the
 * animation and the player's engine are served from /public/lottie, so nothing
 * comes from a third-party CDN. Under reduced motion it shows one still frame.
 */
export function SleighLottie({ className = '', onStart }: { className?: string; /** Called once the animation is loaded and playing. */ onStart?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let player: { destroy(): void; setFrame(f: number): void; addEventListener(e: 'load', f: () => void): void } | undefined;
    const startRef = onStart;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    import('@lottiefiles/dotlottie-web').then(({ DotLottie }) => {
      if (cancelled || !canvasRef.current) return;
      DotLottie.setWasmUrl('/lottie/dotlottie-player.wasm');
      player = new DotLottie({
        canvas: canvasRef.current,
        src: '/lottie/christmas-sleigh.lottie',
        loop: !reduce,
        autoplay: !reduce,
        renderConfig: { autoResize: true, freezeOnOffscreen: true },
      });
      if (reduce) player.addEventListener('load', () => player?.setFrame(150));
      else if (startRef) player.addEventListener('load', startRef);
    });
    return () => {
      cancelled = true;
      player?.destroy();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
