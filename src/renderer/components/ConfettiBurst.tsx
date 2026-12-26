import { useEffect, useRef } from 'react';

const COLORS = ['#f5b041', '#ffd789', '#79dfaf', '#e8913a', '#f0f0f3'];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  color: string;
  alpha: number;
}

export function ConfettiBurst({ onDone }: { onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      onDone();
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      onDone();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const originX = width * 0.5;
    const originY = height * 0.28;
    const particles: Particle[] = Array.from({ length: 68 }, (_, i) => {
      const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 1.9;
      const speed = 260 + Math.random() * 420;
      return {
        x: originX + (Math.random() - 0.5) * 120,
        y: originY + (Math.random() - 0.5) * 30,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 80,
        size: 5 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        color: COLORS[i % COLORS.length],
        alpha: 1,
      };
    });

    const durationMs = 2300;
    const started = performance.now();
    let prev = started;
    let raf = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const elapsed = now - started;
      if (elapsed >= durationMs) {
        onDone();
        return;
      }

      ctx.clearRect(0, 0, width, height);
      const fadeStart = durationMs * 0.6;
      const fade = elapsed > fadeStart ? 1 - (elapsed - fadeStart) / (durationMs - fadeStart) : 1;

      for (const p of particles) {
        p.vy += 860 * dt;
        p.vx *= 0.992;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;

        ctx.save();
        ctx.globalAlpha = Math.max(0, fade * p.alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
        ctx.restore();
      }
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [onDone]);

  return <canvas ref={canvasRef} className="confetti-canvas" aria-hidden="true" />;
}
