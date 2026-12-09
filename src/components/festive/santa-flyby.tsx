'use client';

import { useEffect, useRef, useState } from 'react';
import { SantaSleighFlyby } from '@/components/festive/santa-sleigh';

/**
 * Christmas fly-by across the top of the page. Renders the three.js scene
 * (santa-scene.ts, loaded on demand); falls back to the flat SVG version when
 * WebGL isn't available. Nothing at all under reduced motion.
 *
 * Dev preview: `?santa-at=0.5` holds a single frame halfway across.
 */
export function SantaFlyby() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<'none' | '3d' | 'svg'>('none');

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setMode(hasWebGL() ? '3d' : 'svg');
  }, []);

  useEffect(() => {
    if (mode !== '3d' || !canvasRef.current) return;
    const canvas = canvasRef.current;
    let stop: (() => void) | undefined;
    let cancelled = false;
    const at = process.env.NODE_ENV === 'development'
      ? new URLSearchParams(window.location.search).get('santa-at')
      : null;
    import('@/components/festive/santa-scene')
      .then(({ startSantaScene }) => {
        if (cancelled) return;
        stop = startSantaScene(canvas, at !== null ? { freezeAt: Number(at) } : {});
      })
      .catch(() => setMode('svg'));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [mode]);

  if (mode === 'svg') return <SantaSleighFlyby />;
  if (mode !== '3d') return null;
  return (
    <div aria-hidden="true" className="santa3d-track">
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
