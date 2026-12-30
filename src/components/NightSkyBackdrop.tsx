import React, {useEffect, useRef} from 'react';

interface StarPoint {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  phase: number;
  speed: number;
}

/**
 * Approved v2 Night-Sky Backdrop:
 * - Radial night sky gradient #2C2F82 -> #0B0C28 over #0E1030 base
 * - Faint twinkling star canvas
 * - 3 slow drifting blurred glows (violet #4B47C4, gold #F2A93B 20%, peach #E8A58A 16%)
 * - Fully respects prefers-reduced-motion (static stars, no orb drift)
 */
export function NightSkyBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let stars: StarPoint[] = [];

    const seedStars = (w: number, h: number) => {
      const count = Math.min(72, Math.max(36, Math.round((w * h) / 14500)));
      const next: StarPoint[] = [];
      let s = 42108;
      const rand = () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
      for (let i = 0; i < count; i++) {
        next.push({
          x: rand() * w,
          y: rand() * h,
          r: 0.6 + rand() * 1.15,
          baseAlpha: 0.14 + rand() * 0.34,
          phase: rand() * Math.PI * 2,
          speed: 0.35 + rand() * 0.75,
        });
      }
      stars = next;
    };

    const drawFrame = (ts: number) => {
      ctx.clearRect(0, 0, width, height);
      const t = ts * 0.001;
      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        const alpha = prefersReducedMotion
          ? st.baseAlpha
          : st.baseAlpha * (0.55 + 0.45 * Math.sin(t * st.speed + st.phase));
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fillStyle =
          i % 7 === 0
            ? `rgba(242, 169, 59, ${alpha.toFixed(3)})`
            : `rgba(251, 245, 230, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedStars(width, height);
      drawFrame(0);
    };

    resize();
    window.addEventListener('resize', resize);
    if (!prefersReducedMotion) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="ns-backdrop" aria-hidden="true">
      <div className="ns-glow ns-glow-violet" />
      <div className="ns-glow ns-glow-gold" />
      <div className="ns-glow ns-glow-peach" />
      <canvas ref={canvasRef} className="ns-star-canvas" />
    </div>
  );
}
