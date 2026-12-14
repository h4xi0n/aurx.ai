import { useEffect, useRef } from 'react';

/** Props for {@link CanvasParticleOrb}. */
export interface CanvasParticleOrbProps {
  /** Square canvas CSS size in pixels (default `340`). */
  size?: number;
  /** Number of sphere particles, clamped to `[24, 180]` (default `130`). */
  particleCount?: number;
  theme?: 'light' | 'dark';
  className?: string;
}

interface SpherePoint {
  x: number;
  y: number;
  z: number;
  radius: number;
  tone: number;
}

// Distributes points evenly across a unit sphere via a golden-angle Fibonacci lattice
function buildFibonacciSphere(count: number): SpherePoint[] {
  const capped = Math.min(Math.max(count, 24), 180);
  const points: SpherePoint[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < capped; i += 1) {
    const y = 1 - (i / (capped - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    points.push({
      x: Math.cos(theta) * radiusAtY,
      y,
      z: Math.sin(theta) * radiusAtY,
      radius: 1.3 + (i % 3) * 0.55,
      tone: (i % 5) / 4,
    });
  }

  return points;
}

/**
 * Lightweight 2D canvas particle orb with monochrome/obsidian styling,
 * DPR capping, tab-visibility pause, and prefers-reduced-motion static fallback.
 */
export function CanvasParticleOrb({
  size = 340,
  particleCount = 130,
  theme = 'light',
  className,
}: CanvasParticleOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr =
      typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    const points = buildFibonacciSphere(particleCount);
    const radius = size * 0.36;
    const center = size / 2;

    let angleY = 0.4;
    let angleX = 0.22;
    let rafId = 0;

    const drawFrame = () => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);

      const projected = points
        .map((pt) => {
          const x1 = pt.x * cosY - pt.z * sinY;
          const z1 = pt.z * cosY + pt.x * sinY;
          const y2 = pt.y * cosX - z1 * sinX;
          const z2 = z1 * cosX + pt.y * sinX;
          const perspective = 2.4 / (2.4 - z2 * 0.75);
          return {
            px: center + x1 * radius * perspective,
            py: center + y2 * radius * perspective,
            z: z2,
            r: pt.radius * (0.75 + perspective * 0.35),
            tone: pt.tone,
          };
        })
        .sort((a, b) => a.z - b.z);

      for (const dot of projected) {
        const depthAlpha = Math.min(0.95, Math.max(0.14, (dot.z + 1.15) * 0.42));
        if (theme === 'dark') {
          const shade = Math.round(180 + dot.tone * 75);
          ctx.fillStyle = `rgba(${shade}, ${shade}, ${Math.min(255, shade + 6)}, ${depthAlpha.toFixed(3)})`;
        } else {
          const shade = Math.round(9 + dot.tone * 72);
          ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade + 4}, ${depthAlpha.toFixed(3)})`;
        }
        ctx.beginPath();
        ctx.arc(dot.px, dot.py, dot.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    const motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const shouldAnimate = () =>
      !motionQuery?.matches &&
      (typeof document === 'undefined' || document.visibilityState !== 'hidden');

    const tick = () => {
      angleY += 0.0045;
      angleX += 0.0018;
      drawFrame();
      if (shouldAnimate()) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    drawFrame();
    if (shouldAnimate() && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(tick);
    }

    const handleMotionOrVisibility = () => {
      if (shouldAnimate()) {
        if (!rafId && typeof window.requestAnimationFrame === 'function') {
          rafId = window.requestAnimationFrame(tick);
        }
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    motionQuery?.addEventListener?.('change', handleMotionOrVisibility);
    document.addEventListener('visibilitychange', handleMotionOrVisibility);

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      motionQuery?.removeEventListener?.('change', handleMotionOrVisibility);
      document.removeEventListener('visibilitychange', handleMotionOrVisibility);
    };
  }, [particleCount, size, theme]);

  return (
    <div
      className={className ? `hero-orb-wrap ${className}` : 'hero-orb-wrap'}
      aria-hidden="true"
    >
      <div className="hero-orb-glow" />
      <canvas
        ref={canvasRef}
        data-testid="hero-particle-orb"
        className="hero-orb-canvas"
      />
    </div>
  );
}
