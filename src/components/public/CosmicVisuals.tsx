import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  PlanetGlyphGroup,
  ZODIAC_SIGNS,
  ZodiacGlyphGroup,
} from './AstroGlyphIcons';
import {getRelativeSampleTimeline} from './sampleTimeline';

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return reduced;
}

export type NetworkInfoLike = {
  saveData?: boolean;
  effectiveType?: string;
};

/**
 * Returns true on Save-Data or slow cellular connections (slow-2g, 2g, 3g)
 * so decorative hero canvas/wheel animations are skipped to protect mobile LCP and battery.
 */
export function isSlowConnection(
  nav?: {connection?: NetworkInfoLike} | null
): boolean {
  const source =
    nav !== undefined
      ? nav
      : typeof navigator !== 'undefined'
        ? (navigator as Navigator & {connection?: NetworkInfoLike})
        : null;
  const conn = source?.connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  const eff = typeof conn.effectiveType === 'string' ? conn.effectiveType.toLowerCase() : '';
  return eff === 'slow-2g' || eff === '2g' || eff === '3g';
}

/**
 * Defers non-critical visual effects until after load + requestIdleCallback
 * so they never compete with First Contentful Paint or Largest Contentful Paint.
 */
export function scheduleAfterIdle(
  callback: () => void,
  timeoutMs = 1500
): () => void {
  if (typeof window === 'undefined') return () => {};
  let cancelled = false;
  let idleId = 0;
  let timerId = 0;
  let loadHandler: (() => void) | null = null;

  const run = () => {
    if (cancelled) return;
    callback();
  };

  const queueIdle = () => {
    if (cancelled) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: {timeout: number}) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(run, {timeout: timeoutMs});
    } else {
      timerId = window.setTimeout(run, 350);
    }
  };

  if (typeof document === 'undefined' || document.readyState === 'complete') {
    queueIdle();
  } else {
    loadHandler = () => {
      loadHandler = null;
      queueIdle();
    };
    window.addEventListener('load', loadHandler, {once: true});
    // Safety fallback in case load takes longer on third-party subresources
    timerId = window.setTimeout(() => {
      if (loadHandler) {
        window.removeEventListener('load', loadHandler);
        loadHandler = null;
      }
      queueIdle();
    }, timeoutMs);
  }

  return () => {
    cancelled = true;
    if (loadHandler) window.removeEventListener('load', loadHandler);
    if (timerId) window.clearTimeout(timerId);
    const win = window as Window & {cancelIdleCallback?: (id: number) => void};
    if (idleId && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId);
    }
  };
}

/**
 * Resolves the target frame rate cap:
 * - 30fps on low-end CPUs (hardwareConcurrency <= 4) or Save-Data connections
 * - 60fps otherwise
 */
export function resolveTargetFps(
  nav?: {hardwareConcurrency?: number; connection?: {saveData?: boolean}} | null
): 30 | 60 {
  const source =
    nav !== undefined
      ? nav
      : typeof navigator !== 'undefined'
        ? (navigator as Navigator & {connection?: {saveData?: boolean}})
        : null;
  if (!source) return 60;
  const lowCores =
    typeof source.hardwareConcurrency === 'number' &&
    source.hardwareConcurrency > 0 &&
    source.hardwareConcurrency <= 4;
  const saveData = Boolean(source.connection?.saveData);
  return lowCores || saveData ? 30 : 60;
}

/** Clamps deviceorientation tilt angles safely to [-maxDeg, maxDeg]. */
export function clampDeviceTilt(value: number | null | undefined, maxDeg = 16): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(-maxDeg, Math.min(maxDeg, value));
}

/**
 * Generates a shooting star trajectory strictly outside the central headline safe zone
 * (never crossing 22%..78% X while in 10%..60% Y).
 */
export function createSafeShootingStar(randA: number, randB: number): {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  length: number;
  durationMs: number;
} {
  // Choose either top-right sky corridor or far-left upper margin
  const onRight = randA >= 0.35;
  if (onRight) {
    const x0 = 0.76 + (randB * 0.2);
    const y0 = 0.05 + (randA * 0.16);
    return {
      x0,
      y0,
      vx: -0.13,
      vy: 0.09,
      length: 74 + randB * 38,
      durationMs: 920,
    };
  }
  const x0 = 0.03 + randB * 0.14;
  const y0 = 0.04 + randA * 0.14;
  return {
    x0,
    y0,
    vx: 0.11,
    vy: 0.08,
    length: 68 + randB * 32,
    durationMs: 900,
  };
}

/**
 * Tracks whether an element is currently visible in the viewport AND the tab is active.
 * Used to pause CSS/SVG animations cleanly when off-screen or tab is hidden.
 */
export function useViewportActive(ref: React.RefObject<Element | null>, reducedMotion: boolean): boolean {
  const [active, setActive] = useState(true);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      setActive(false);
      return;
    }

    let inView = true;
    let tabVisible = typeof document === 'undefined' ? true : !document.hidden;

    const sync = () => setActive(inView && tabVisible);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && ref.current) {
      io = new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          sync();
        },
        {threshold: 0.01}
      );
      io.observe(ref.current);
    }

    const onVisibility = () => {
      tabVisible = !document.hidden;
      sync();
    };
    document.addEventListener('visibilitychange', onVisibility);
    sync();

    return () => {
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ref, reducedMotion]);

  return active;
}

/**
 * 3-layer Living Sky starfield (far / mid / near) on a single DPR-aware 2D canvas.
 * - Single requestAnimationFrame loop starting after first paint (does not delay LCP)
 * - Subtle multi-layer scroll parallax + optional clamped deviceorientation tilt
 * - Very slow sinusoidal twinkle + one thin shooting star every 12–18s (never over headline)
 * - Caps at 60fps (drops to 30fps on hardwareConcurrency <= 4 or saveData)
 * - Pauses automatically when tab is hidden or element is scrolled off-screen
 * - Renders a static composed sky under prefers-reduced-motion
 */
export const StarfieldCanvas: React.FC<{className?: string; parallax?: boolean}> = ({
  className = '',
  parallax = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    // Skip canvas rendering completely on slow connections (saveData or 2g/3g)
    if (isSlowConnection()) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    type LayerIndex = 0 | 1 | 2;
    interface Star {
      x: number;
      y: number;
      r: number;
      layer: LayerIndex;
      phase: number;
      speed: number;
      baseAlpha: number;
      tone: 'ivory' | 'gold' | 'teal';
    }

    // 3 depth layers: far (44), mid (30), near (16) = 90 total stars
    const LAYER_DEPTH = [0.03, 0.075, 0.14] as const;
    const LAYER_TILT = [0.28, 0.62, 1.15] as const;
    const STAR_COUNT = 90;

    const stars: Star[] = Array.from({length: STAR_COUNT}, (_, i) => {
      const seed = (i + 1) * 9301 + 49297;
      const x = ((seed * 37 + i * 193) % 1000) / 1000;
      const y = ((seed * 73 + i * 131) % 1000) / 1000;
      const layer: LayerIndex = i < 44 ? 0 : i < 74 ? 1 : 2;
      const r =
        layer === 0
          ? 0.55 + (i % 4) * 0.12
          : layer === 1
            ? 0.9 + (i % 4) * 0.16
            : 1.25 + (i % 3) * 0.22;
      const phase = ((i * 41) % 628) / 100;
      const speed = layer === 0 ? 0.22 + (i % 5) * 0.04 : layer === 1 ? 0.34 + (i % 5) * 0.05 : 0.45 + (i % 4) * 0.06;
      const baseAlpha = layer === 0 ? 0.36 : layer === 1 ? 0.54 : 0.72;
      const tone: Star['tone'] =
        i % 7 === 0 ? 'gold' : i % 11 === 0 ? 'teal' : 'ivory';
      return {x, y, r, layer, phase, speed, baseAlpha, tone};
    });

    const targetFps = resolveTargetFps();
    const minFrameMs = 1000 / targetFps;

    let rafId = 0;
    let startTimer = 0;
    let inView = true;
    let tabVisible = typeof document === 'undefined' ? true : !document.hidden;
    let lastDrawMs = 0;
    let width = 1;
    let height = 1;
    let scrollY = window.scrollY || 0;
    let tiltTargetX = 0;
    let tiltTargetY = 0;
    let tiltX = 0;
    let tiltY = 0;

    // Shooting star state (1 every 12–18s randomised)
    let nextMeteorAt = 5200 + Math.random() * 6800;
    let activeMeteor: {
      startMs: number;
      x0: number;
      y0: number;
      vx: number;
      vy: number;
      length: number;
      durationMs: number;
    } | null = null;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (nowMs: number) => {
      ctx.clearRect(0, 0, width, height);

      // Ease device tilt smoothly
      tiltX += (tiltTargetX - tiltX) * 0.08;
      tiltY += (tiltTargetY - tiltY) * 0.08;

      const t = nowMs * 0.001;
      const clampedScroll = parallax ? Math.max(-280, Math.min(480, scrollY)) : 0;

      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        const depth = LAYER_DEPTH[s.layer];
        const tiltScale = LAYER_TILT[s.layer];

        const pxRaw = s.x * width + (parallax ? tiltX * tiltScale : 0);
        const pyRaw = s.y * height + clampedScroll * depth + (parallax ? tiltY * tiltScale : 0);
        const px = ((pxRaw % width) + width) % width;
        const py = ((pyRaw % height) + height) % height;

        const twinkle = reducedMotion
          ? 0.72
          : 0.34 + 0.66 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
        const alpha = Math.min(0.92, s.baseAlpha * twinkle);

        ctx.beginPath();
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        if (s.tone === 'gold') {
          ctx.fillStyle = `rgba(247, 184, 79, ${alpha.toFixed(3)})`;
        } else if (s.tone === 'teal') {
          ctx.fillStyle = `rgba(111, 227, 165, ${(alpha * 0.82).toFixed(3)})`;
        } else {
          ctx.fillStyle = `rgba(251, 245, 230, ${(alpha * 0.88).toFixed(3)})`;
        }
        ctx.fill();
      }

      // Shooting star (1 every 12–18s, strictly outside central headline zone)
      if (!reducedMotion && nowMs > 0) {
        if (!activeMeteor && nowMs >= nextMeteorAt) {
          const spec = createSafeShootingStar(Math.random(), Math.random());
          activeMeteor = {startMs: nowMs, ...spec};
          nextMeteorAt = nowMs + 12000 + Math.random() * 6000;
        }

        if (activeMeteor) {
          const elapsed = nowMs - activeMeteor.startMs;
          const progress = elapsed / activeMeteor.durationMs;
          if (progress >= 1) {
            activeMeteor = null;
          } else {
            const headX = (activeMeteor.x0 + activeMeteor.vx * progress) * width;
            const headY = (activeMeteor.y0 + activeMeteor.vy * progress) * height;
            const mag = Math.hypot(activeMeteor.vx, activeMeteor.vy) || 1;
            const tailX = headX - (activeMeteor.vx / mag) * activeMeteor.length;
            const tailY = headY - (activeMeteor.vy / mag) * activeMeteor.length;
            const fade = Math.sin(progress * Math.PI);

            const grad = ctx.createLinearGradient(headX, headY, tailX, tailY);
            grad.addColorStop(0, `rgba(251, 245, 230, ${(fade * 0.85).toFixed(3)})`);
            grad.addColorStop(0.35, `rgba(247, 184, 79, ${(fade * 0.48).toFixed(3)})`);
            grad.addColorStop(1, 'rgba(247, 184, 79, 0)');

            ctx.beginPath();
            ctx.moveTo(headX, headY);
            ctx.lineTo(tailX, tailY);
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.25;
            ctx.lineCap = 'round';
            ctx.stroke();
          }
        }
      }
    };

    let cancelled = false;
    let initRaf1 = 0;
    let initRaf2 = 0;

    const startAfterFirstPaint = () => {
      if (cancelled) return;
      resize();
      drawFrame(0);
      if (!reducedMotion) {
        ensureRunning();
      }
    };

    const onScroll = () => {
      scrollY = window.scrollY || 0;
    };

    const onOrientation = (e: DeviceOrientationEvent) => {
      // Optional clamped device tilt (gamma = left/right, beta = front/back around 45° hold)
      const g = clampDeviceTilt(e.gamma, 16);
      const b = clampDeviceTilt(typeof e.beta === 'number' ? e.beta - 45 : 0, 14);
      tiltTargetX = g * 0.85;
      tiltTargetY = b * 0.65;
    };

    const canRun = () => inView && tabVisible;

    const loop = (now: number) => {
      if (!canRun()) {
        rafId = 0;
        return;
      }
      if (!lastDrawMs || now - lastDrawMs >= minFrameMs - 1) {
        lastDrawMs = now;
        drawFrame(now);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    const ensureRunning = () => {
      if (canRun() && !rafId) {
        lastDrawMs = 0;
        rafId = window.requestAnimationFrame(loop);
      } else if (!canRun() && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibility = () => {
      tabVisible = !document.hidden;
      ensureRunning();
    };

    let io: IntersectionObserver | null = null;
    if (!reducedMotion && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          ensureRunning();
        },
        {threshold: 0.01}
      );
      io.observe(canvas);
    }

    if (!reducedMotion && parallax) {
      window.addEventListener('scroll', onScroll, {passive: true});
      window.addEventListener('deviceorientation', onOrientation, {passive: true});
    }
    if (!reducedMotion) {
      document.addEventListener('visibilitychange', onVisibility);
    }
    window.addEventListener('resize', resize);

    // Defer hero canvas drawing until after load + requestIdleCallback so LCP is never delayed
    const cancelIdleStart = scheduleAfterIdle(() => {
      initRaf1 = window.requestAnimationFrame(() => {
        initRaf2 = window.requestAnimationFrame(() => {
          startAfterFirstPaint();
        });
      });
    }, 1400);

    return () => {
      cancelled = true;
      inView = false;
      tabVisible = false;
      cancelIdleStart();
      if (initRaf1) window.cancelAnimationFrame(initRaf1);
      if (initRaf2) window.cancelAnimationFrame(initRaf2);
      if (startTimer) window.clearTimeout(startTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (io) io.disconnect();
      if (!reducedMotion) {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      window.removeEventListener('resize', resize);
      if (!reducedMotion && parallax) {
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('deviceorientation', onOrientation);
      }
    };
  }, [reducedMotion, parallax]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="living-sky-canvas"
      data-parallax={parallax ? 'true' : 'false'}
      data-layers="3"
      data-defer-paint="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
};

export {ZODIAC_SIGNS};

export interface OrbitalPlanetSpec {
  code: 'Mo' | 'Me' | 'Ve' | 'Ma' | 'Ju' | 'Sa';
  name: string;
  rx: number;
  ry: number;
  tiltDeg: number;
  periodSec: number;
  startAngleDeg: number;
  radius: number;
  color: string;
}

/**
 * 5 hairline elliptical orbits + glowing planet dots moving at realistic relative speeds
 * (Moon fastest, Saturn slowest).
 */
export const OBSERVATORY_ORBITS: readonly OrbitalPlanetSpec[] = [
  {code: 'Mo', name: 'Moon', rx: 84, ry: 74, tiltDeg: -14, periodSec: 16, startAngleDeg: 35, radius: 2.8, color: '#FBF5E6'},
  {code: 'Me', name: 'Mercury', rx: 118, ry: 98, tiltDeg: 18, periodSec: 28, startAngleDeg: 148, radius: 2.6, color: '#6FE3A5'},
  {code: 'Ve', name: 'Venus', rx: 152, ry: 128, tiltDeg: -22, periodSec: 44, startAngleDeg: 262, radius: 3.1, color: '#F7B84F'},
  {code: 'Ju', name: 'Jupiter', rx: 186, ry: 158, tiltDeg: 12, periodSec: 86, startAngleDeg: 95, radius: 3.5, color: '#F2A93B'},
  {code: 'Sa', name: 'Saturn', rx: 214, ry: 184, tiltDeg: -8, periodSec: 136, startAngleDeg: 312, radius: 3.2, color: '#B9BBDD'},
];

export interface ObservatoryZodiacInstrumentProps {
  className?: string;
  showMicroLabels?: boolean;
  /** Optional real planet angles (0..360) for chart-generation resolve mode */
  resolvedPlanetAngles?: Partial<Record<string, number>>;
  testId?: string;
}

/**
 * Precision planetarium / astrolabe instrument (SVG, compositor transforms only):
 * - 360° graduated bezel: 72 ticks (5° minor, 30° major) + 12 subtle zodiac sign glyphs,
 *   rotating slowly at 1 rev / 4 min (240s).
 * - 5 elliptical hairline orbits with glowing planet dots at realistic relative periods.
 * - 10s radial radar/astrolabe sweep line with trailing sector glow that illuminates ticks.
 * - Pauses automatically when scrolled off-screen or when tab is hidden; static under reduced-motion.
 */
export const ObservatoryZodiacInstrument: React.FC<ObservatoryZodiacInstrumentProps> = ({
  className = '',
  showMicroLabels = true,
  resolvedPlanetAngles,
  testId = 'observatory-zodiac-instrument',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const isActive = useViewportActive(svgRef, reducedMotion);
  const [paintSettled, setPaintSettled] = useState(false);
  const [slowNet, setSlowNet] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isSlowConnection()) {
      setSlowNet(true);
      setPaintSettled(false);
      return;
    }
    if (reducedMotion) {
      setPaintSettled(false);
      return;
    }
    return scheduleAfterIdle(() => {
      setPaintSettled(true);
    }, 1400);
  }, [reducedMotion]);

  const ticks = useMemo(() => Array.from({length: 72}, (_, i) => i * 5), []);
  const signs = useMemo(() => Array.from({length: 12}, (_, i) => i * 30), []);
  const pauseClass = !paintSettled || !isActive || reducedMotion || slowNet ? 'dv-anim-paused' : '';

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 560 560"
      fill="none"
      aria-hidden="true"
      data-testid={testId}
      data-defer-paint="true"
      data-slow-connection={slowNet ? 'true' : 'false'}
      className={`pointer-events-none select-none ${pauseClass} ${slowNet ? 'hidden' : ''} ${className}`}
    >
      <defs>
        <radialGradient id="dvObsCoreGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#6FE3A5" stopOpacity="0.09" />
          <stop offset="45%" stopColor="#F2A93B" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#0B0D29" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="dvObsSweepGrad" x1="280" y1="280" x2="280" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6FE3A5" stopOpacity="0.02" />
          <stop offset="68%" stopColor="#6FE3A5" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#F7B84F" stopOpacity="0.82" />
        </linearGradient>
        <linearGradient id="dvObsSweepCone" x1="280" y1="16" x2="225" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F7B84F" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#6FE3A5" stopOpacity="0" />
        </linearGradient>
      </defs>

      <circle cx="280" cy="280" r="264" fill="url(#dvObsCoreGlow)" />

      {/* Rotating 360° graduated zodiac bezel (~1 rev / 4 min = 240s) */}
      <g className="dv-wheel-spin" data-testid="zodiac-bezel-ring">
        <circle cx="280" cy="280" r="264" stroke="#F2A93B" strokeOpacity="0.22" strokeWidth="1" />
        <circle cx="280" cy="280" r="246" stroke="#6FE3A5" strokeOpacity="0.15" strokeWidth="0.8" />
        <circle
          cx="280"
          cy="280"
          r="224"
          stroke="#F2A93B"
          strokeOpacity="0.14"
          strokeWidth="0.85"
          strokeDasharray="2 6"
        />

        {/* 72 degree tick marks: 5° minor, 30° major */}
        {ticks.map((deg) => {
          const rad = ((deg - 90) * Math.PI) / 180;
          const isMajor = deg % 30 === 0;
          const isMid = deg % 15 === 0 && !isMajor;
          const innerR = isMajor ? 246 : isMid ? 253 : 257;
          const x1 = 280 + Math.cos(rad) * innerR;
          const y1 = 280 + Math.sin(rad) * innerR;
          const x2 = 280 + Math.cos(rad) * 264;
          const y2 = 280 + Math.sin(rad) * 264;
          return (
            <line
              key={`tick-${deg}`}
              x1={x1.toFixed(1)}
              y1={y1.toFixed(1)}
              x2={x2.toFixed(1)}
              y2={y2.toFixed(1)}
              stroke={isMajor ? '#F7B84F' : '#B9BBDD'}
              strokeOpacity={isMajor ? '0.46' : isMid ? '0.24' : '0.14'}
              strokeWidth={isMajor ? '1.15' : '0.75'}
            />
          );
        })}

        {/* 12 sector dividers + inline hairline SVG zodiac sign icons (zero Unicode tofu) */}
        {signs.map((deg, idx) => {
          const radDiv = ((deg - 90) * Math.PI) / 180;
          const x1 = 280 + Math.cos(radDiv) * 224;
          const y1 = 280 + Math.sin(radDiv) * 224;
          const x2 = 280 + Math.cos(radDiv) * 246;
          const y2 = 280 + Math.sin(radDiv) * 246;

          const midRad = ((deg + 15 - 90) * Math.PI) / 180;
          const gx = 280 + Math.cos(midRad) * 235;
          const gy = 280 + Math.sin(midRad) * 235;
          const signKey = ZODIAC_SIGNS[idx];
          const signStroke = idx % 3 === 1 ? '#6FE3A5' : '#F7B84F';
          return (
            <g key={`sign-${signKey}`}>
              <line
                x1={x1.toFixed(1)}
                y1={y1.toFixed(1)}
                x2={x2.toFixed(1)}
                y2={y2.toFixed(1)}
                stroke="#F2A93B"
                strokeOpacity="0.2"
                strokeWidth="0.85"
              />
              <ZodiacGlyphGroup
                sign={signKey}
                x={gx}
                y={gy}
                size={11.5}
                color={signStroke}
                opacity={0.62}
                strokeWidth={1.65}
              />
            </g>
          );
        })}
      </g>

      {/* Fixed precision crosshair axes */}
      <g stroke="#B9BBDD" strokeOpacity="0.09" strokeWidth="0.75" strokeDasharray="2 6">
        <line x1="280" y1="36" x2="280" y2="524" />
        <line x1="36" y1="280" x2="524" y2="280" />
      </g>

      {/* 5 elliptical hairline orbit paths + realistic-speed glowing planet dots */}
      <g data-testid="observatory-orbits">
        {OBSERVATORY_ORBITS.map((orbit) => {
          const resolvedAngle = resolvedPlanetAngles?.[orbit.code];
          const isResolved = typeof resolvedAngle === 'number' && Number.isFinite(resolvedAngle);
          const angleDeg = isResolved ? resolvedAngle : orbit.startAngleDeg;
          const rad = ((angleDeg - 90) * Math.PI) / 180;
          const dotX = 280 + Math.cos(rad) * orbit.rx;
          const dotY = 280 + Math.sin(rad) * orbit.ry;

          return (
            <g key={orbit.code} transform={`rotate(${orbit.tiltDeg} 280 280)`}>
              <ellipse
                cx="280"
                cy="280"
                rx={orbit.rx}
                ry={orbit.ry}
                stroke={orbit.code === 'Me' ? '#6FE3A5' : '#F2A93B'}
                strokeOpacity="0.16"
                strokeWidth="0.85"
              />
              {/* Compositor-only rotation wrapper around center */}
              <g
                className={isResolved ? '' : 'dv-orbit-planet'}
                style={
                  isResolved
                    ? undefined
                    : ({'--dv-orbit-dur': `${orbit.periodSec}s`} as React.CSSProperties)
                }
              >
                <circle
                  cx={dotX.toFixed(1)}
                  cy={dotY.toFixed(1)}
                  r={orbit.radius * 2.7}
                  fill={orbit.color}
                  fillOpacity="0.16"
                />
                <circle
                  cx={dotX.toFixed(1)}
                  cy={dotY.toFixed(1)}
                  r={orbit.radius * 1.95}
                  fill="#0B0D29"
                  fillOpacity="0.9"
                  stroke={orbit.color}
                  strokeOpacity="0.65"
                  strokeWidth="0.85"
                />
                <PlanetGlyphGroup
                  code={orbit.code}
                  x={dotX}
                  y={dotY}
                  size={8.4}
                  color={orbit.color}
                  opacity={0.95}
                  strokeWidth={1.8}
                  testId={`orbit-planet-icon-${orbit.code}`}
                />
              </g>
            </g>
          );
        })}
      </g>

      {/* Thin scanning radial line (astrolabe / radar sweep every 10s) */}
      <g className="dv-radar-sweep" data-testid="observatory-radar-sweep">
        <path
          d="M 280 280 L 280 16 A 264 264 0 0 0 218 23.4 Z"
          fill="url(#dvObsSweepCone)"
        />
        <line
          x1="280"
          y1="280"
          x2="280"
          y2="16"
          stroke="url(#dvObsSweepGrad)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        {/* Brief bright cursor node at the outer tick rim */}
        <circle cx="280" cy="21" r="3.4" fill="#F7B84F" fillOpacity="0.88" />
        <circle cx="280" cy="21" r="8" fill="#6FE3A5" fillOpacity="0.24" />
      </g>

      {/* Coordinate-style micro-labels near the instrument rim */}
      {showMicroLabels && (
        <g
          fill="#9EA2CC"
          fillOpacity="0.58"
          fontSize="8.5"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          letterSpacing="0.12em"
        >
          <text x="280" y="10" textAnchor="middle">
            000° · LAHIRI
          </text>
          <text x="546" y="283" textAnchor="end">
            090°
          </text>
          <text x="280" y="555" textAnchor="middle">
            180° · ECLIPTIC
          </text>
          <text x="14" y="283" textAnchor="start">
            270°
          </text>
        </g>
      )}
    </svg>
  );
};

/** Backwards-compatible alias for the Observatory Zodiac Instrument */
export const VedicChartWheel: React.FC<{className?: string}> = ({className = ''}) => (
  <ObservatoryZodiacInstrument className={className} />
);

export interface PrecisionReadoutProps {
  ascDeg?: number;
  ascMin?: number;
  ascSign?: string;
  moonNakshatra?: string;
  dashaLabel?: string;
  isSample?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Science-instrument monospaced readout that counts degrees/minutes into place
 * over ~600ms once on load, then settles cleanly with tabular numerals.
 */
export const PrecisionReadout: React.FC<PrecisionReadoutProps> = ({
  ascDeg = 14,
  ascMin = 32,
  ascSign,
  moonNakshatra = 'Rohini',
  dashaLabel = 'Jupiter–Mercury',
  isSample = true,
  className = '',
  testId = 'precision-readout',
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [displayDeg, setDisplayDeg] = useState(ascDeg);
  const [displayMin, setDisplayMin] = useState(ascMin);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      setDisplayDeg(ascDeg);
      setDisplayMin(ascMin);
      return;
    }

    let rafId = 0;
    const durationMs = 600;
    let startMs = 0;

    const step = (now: number) => {
      if (!startMs) startMs = now;
      const t = Math.min(1, (now - startMs) / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayDeg(Math.round(ascDeg * eased));
      setDisplayMin(Math.round(ascMin * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    const delayTimer = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(step);
    }, 90);

    return () => {
      window.clearTimeout(delayTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [ascDeg, ascMin, reducedMotion]);

  const degStr = String(displayDeg).padStart(2, '0');
  const minStr = String(displayMin).padStart(2, '0');

  return (
    <div
      data-testid={testId}
      className={`font-mono text-[11px] leading-snug tracking-[0.04em] text-[#B9BBDD]/90 tabular-nums sm:text-[11.5px] ${className}`}
    >
      <span className="text-[#F7B84F]">
        Asc {ascSign ? `${ascSign} ` : ''}
        {degStr}°{minStr}′
      </span>
      <span aria-hidden="true" className="mx-1.5 text-white/30">
        ·
      </span>
      <span className="text-[#D4D5EE]">Moon in {moonNakshatra}</span>
      <span aria-hidden="true" className="mx-1.5 text-white/30">
        ·
      </span>
      <span className="text-[#6FE3A5]">Dasha: {dashaLabel}</span>
      {isSample && (
        <>
          <span aria-hidden="true" className="mx-1.5 text-white/25">
            ·
          </span>
          <span className="text-[10px] uppercase tracking-[0.12em] text-[#8E92BC]">Sample</span>
        </>
      )}
    </div>
  );
};

/**
 * Once-per-view fade + vertical slide (and optional subtle <= 4° depth tilt) on scroll.
 * Easing: cubic-bezier(0.2, 0.8, 0.2, 1). Always visible during SSR & reduced-motion.
 */
export const RevealOnScroll: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  tiltIn?: boolean;
}> = ({children, className = '', delayMs = 0, tiltIn = false}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [revealed, setRevealed] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || isSlowConnection()) {
      setRevealed(true);
      return;
    }

    let io: IntersectionObserver | null = null;
    // Start reveal effects only after load/idle so initial viewport elements are never hidden
    const cancelSchedule = scheduleAfterIdle(() => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.96) {
        setRevealed(true);
        return;
      }
      setRevealed(false);
      io = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            setRevealed(true);
            io?.disconnect();
          }
        },
        {threshold: 0.12, rootMargin: '0px 0px -30px 0px'}
      );
      io.observe(el);
    }, 1200);

    return () => {
      cancelSchedule();
      if (io) io.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs ? {transitionDelay: `${delayMs}ms`} : undefined}
      className={`dv-reveal ${tiltIn ? 'dv-reveal-tilt' : ''} ${revealed ? 'dv-revealed' : ''} ${className}`}
    >
      {children}
    </div>
  );
};

interface HeroMonthTemplate {
  score: number;
  note: string;
  status: 'Supportive' | 'Prepare' | 'Careful';
}

const HERO_12M_TEMPLATE: HeroMonthTemplate[] = [
  {score: 54, status: 'Prepare', note: 'Quiet prep & shortlisting'},
  {score: 62, status: 'Prepare', note: 'Early exploratory talks'},
  {score: 80, status: 'Supportive', note: 'Momentum opens up'},
  {score: 91, status: 'Supportive', note: 'Peak clarity for key moves'},
  {score: 42, status: 'Careful', note: 'Pause hasty jumps; settle in'},
  {score: 58, status: 'Prepare', note: 'Steady rhythm returns'},
  {score: 67, status: 'Prepare', note: 'Review gains & plan next quarter'},
  {score: 74, status: 'Supportive', note: 'Fresh projects align'},
  {score: 69, status: 'Prepare', note: 'Consolidate commitments'},
  {score: 81, status: 'Supportive', note: 'Second expansion window'},
  {score: 76, status: 'Supportive', note: 'Carry momentum forward'},
  {score: 68, status: 'Prepare', note: 'Protect balance & pace'},
];

function buildSmoothPath(points: Array<{x: number; y: number}>): string {
  if (points.length < 2) return '';
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Larger product-style "Your next 12 months" interactive timing dashboard card
 * with 3 floating callout chips derived dynamically from the current date.
 */
export const HeroTwelveMonthCard: React.FC = () => {
  const timeline = useMemo(() => getRelativeSampleTimeline(), []);
  const [selectedIdx, setSelectedIdx] = useState<number>(timeline.peakIndex);

  const width = 480;
  const height = 228;
  const padX = 22;
  const padTop = 36;
  const padBottom = 30;

  const coords = HERO_12M_TEMPLATE.map((tpl, idx) => {
    const rm = timeline.months[idx];
    const x = padX + (idx / (HERO_12M_TEMPLATE.length - 1)) * (width - padX * 2);
    const y = height - padBottom - ((tpl.score - 25) / 75) * (height - padTop - padBottom);
    return {x, y, month: rm.short, monthYear: rm.shortYear, fullMonth: rm.full, ...tpl};
  });

  const linePath = buildSmoothPath(coords);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`;
  const peak = coords[timeline.peakIndex];
  const active = coords[selectedIdx] ?? peak;

  return (
    <div className="relative mx-auto w-full max-w-[590px] py-3 sm:py-6">
      <div
        data-testid="hero-chip-best"
        className="dv-chip-float-a pointer-events-none absolute -top-1 right-3 z-20 hidden items-center gap-2 rounded-xl border border-[#4FCB8A]/35 bg-[#0D1135]/92 px-3 py-2 text-xs shadow-[0_12px_28px_rgba(4,5,24,0.55)] backdrop-blur-md sm:flex"
      >
        <span className="h-2 w-2 rounded-full bg-[#4FCB8A]" aria-hidden="true" />
        <span className="font-semibold text-[#FBF5E6] tabular-nums">
          Best window · {peak.month}
        </span>
      </div>

      <div
        data-testid="hero-chip-step"
        className="dv-chip-float-b pointer-events-none absolute -bottom-2 left-3 z-20 hidden items-center gap-2 rounded-xl border border-[#F2A93B]/35 bg-[#0D1135]/92 px-3 py-2 text-xs shadow-[0_12px_28px_rgba(4,5,24,0.55)] backdrop-blur-md sm:flex"
      >
        <span className="h-2 w-2 rounded-full bg-[#F7B84F]" aria-hidden="true" />
        <span className="font-medium text-[#FBF5E6]">Next step: update resume</span>
      </div>

      <div
        data-testid="hero-chip-careful"
        className="dv-chip-float-c pointer-events-none absolute -bottom-2 right-4 z-20 hidden items-center gap-2 rounded-xl border border-[#E5484D]/35 bg-[#0D1135]/92 px-3 py-2 text-xs shadow-[0_12px_28px_rgba(4,5,24,0.55)] backdrop-blur-md sm:flex"
      >
        <span className="h-2 w-2 rounded-full bg-[#E5484D]" aria-hidden="true" />
        <span className="font-semibold text-[#FBF5E6] tabular-nums">
          Careful · {timeline.carefulShort}
        </span>
      </div>

      <div
        data-testid="hero-twelve-month-card"
        className="dv-card-lift dv-data-grid relative rounded-[22px] border border-white/14 bg-[#12163D]/90 p-5 shadow-[0_26px_64px_rgba(4,5,24,0.62)] backdrop-blur-md sm:p-7"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-medium text-[#9EA2CC]">
              <span className="uppercase tracking-[0.14em] text-[#F2A93B]">Your next 12 months</span>
              <span aria-hidden="true">·</span>
              <span>Sample</span>
            </div>
            <p className="mt-1 text-lg font-semibold tracking-tight text-[#FBF5E6] sm:text-xl">
              Career timing curve
            </p>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-[11px] text-[#9EA2CC]">{active.monthYear}</p>
            <p
              className={`text-sm font-semibold ${
                active.status === 'Supportive'
                  ? 'text-[#6FE3A5]'
                  : active.status === 'Careful'
                    ? 'text-[#FF8A8E]'
                    : 'text-[#F7B84F]'
              }`}
            >
              {active.status}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={`Sample 12-month timing chart highlighting ${peak.fullMonth} as the best window`}
          >
            <defs>
              <linearGradient id="dvHeroAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F2A93B" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#F2A93B" stopOpacity="0.0" />
              </linearGradient>
              <linearGradient id="dvHeroLineGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#B9BBDD" />
                <stop offset="30%" stopColor="#4FCB8A" />
                <stop offset="65%" stopColor="#F2A93B" />
                <stop offset="100%" stopColor="#6FE3A5" />
              </linearGradient>
            </defs>

            {[0.2, 0.5, 0.8].map((ratio) => {
              const gy = padTop + (height - padTop - padBottom) * ratio;
              return (
                <line
                  key={ratio}
                  x1={padX}
                  y1={gy}
                  x2={width - padX}
                  y2={gy}
                  stroke="rgba(255,255,255,0.08)"
                  strokeDasharray="3 5"
                />
              );
            })}

            <path d={areaPath} fill="url(#dvHeroAreaGrad)" />

            <path
              d={linePath}
              fill="none"
              stroke="url(#dvHeroLineGrad)"
              strokeWidth="2.8"
              strokeLinecap="round"
              className="dv-line-draw"
            />

            <line
              x1={peak.x}
              y1={peak.y + 8}
              x2={peak.x}
              y2={height - padBottom}
              stroke="rgba(79,203,138,0.38)"
              strokeDasharray="2 4"
            />
            <g transform={`translate(${peak.x.toFixed(1)}, ${peak.y.toFixed(1)})`}>
              <circle r="11" fill="rgba(79,203,138,0.28)" className="dv-peak-ring" />
              <circle r="5.5" fill="#4FCB8A" stroke="#0E1030" strokeWidth="2" />
            </g>
            <g transform={`translate(${(peak.x - 44).toFixed(1)}, ${(peak.y - 28).toFixed(1)})`}>
              <rect
                width="88"
                height="20"
                rx="6"
                fill="rgba(14,18,52,0.92)"
                stroke="rgba(79,203,138,0.5)"
                strokeWidth="1"
              />
              <text
                x="44"
                y="13.5"
                textAnchor="middle"
                fill="#6FE3A5"
                fontSize="10"
                fontWeight="600"
              >
                Best window
              </text>
            </g>

            {coords.map((pt, idx) => {
              const isSelected = idx === selectedIdx;
              return (
                <g key={pt.month}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 5.8 : 3.2}
                    fill={
                      pt.status === 'Supportive'
                        ? '#4FCB8A'
                        : pt.status === 'Careful'
                          ? '#E5484D'
                          : '#F0B44C'
                    }
                    stroke="#0E1030"
                    strokeWidth={isSelected ? 2 : 1.3}
                    className="cursor-pointer transition-all"
                    onClick={() => setSelectedIdx(idx)}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="15"
                    fill="transparent"
                    className="cursor-pointer"
                    onClick={() => setSelectedIdx(idx)}
                  />
                  {idx % 2 === 0 || idx === 3 || idx === 11 ? (
                    <text
                      x={pt.x}
                      y={height - 8}
                      textAnchor="middle"
                      fill={isSelected ? '#FBF5E6' : '#8E92BC'}
                      fontSize="10.5"
                      fontWeight={isSelected ? '600' : '400'}
                    >
                      {pt.month}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5 text-xs">
          <span className="font-semibold text-[#FBF5E6] tabular-nums">{active.monthYear}</span>
          <span className="text-[#D4D5EE]">{active.note}</span>
        </div>

        <div className="mt-3.5 flex flex-wrap gap-2 border-t border-white/10 pt-3 text-[11px] sm:hidden">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#4FCB8A]/30 bg-[#0D1135]/80 px-2.5 py-1 font-medium text-[#6FE3A5] tabular-nums">
            Best window · {peak.month}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5484D]/30 bg-[#0D1135]/80 px-2.5 py-1 font-medium text-[#FF8A8E] tabular-nums">
            Careful · {timeline.carefulShort}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2A93B]/30 bg-[#0D1135]/80 px-2.5 py-1 font-medium text-[#F7B84F]">
            Next step: update resume
          </span>
        </div>
      </div>
    </div>
  );
};
