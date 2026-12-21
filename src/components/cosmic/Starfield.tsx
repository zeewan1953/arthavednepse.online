"use client";
import { useEffect, useRef } from "react";

type Star = {
  x: number; // 0..1
  y: number; // 0..1
  r: number;
  base: number;
  amp: number;
  speed: number;
  phase: number;
  vx: number; // px/sec at 1x viewport scale
  vy: number;
  depth: number; // parallax depth 0..1
  tint: string;
};

const TINTS = ["#F4F6FF", "#DDE7FF", "#C9D9FF", "#FFFFFF", "#E6DCFF"];

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Three-layer animated starfield on a lightweight 2D canvas. */
export default function Starfield({ className = "", motion = true }: { className?: string; motion?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = !motion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isMobile =
      window.matchMedia("(max-width: 768px)").matches ||
      (navigator.hardwareConcurrency ?? 8) <= 4;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let stars: Star[] = [];
    let raf = 0;
    let running = false;
    let visible = true;
    let last = 0;
    let px = 0; // pointer parallax -1..1
    let py = 0;

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.5);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const area = w * h;
      const rand = seeded(2083);
      // Dense, natural sky: many faint far stars + mid + a few bright near ones.
      const farCount = Math.round(Math.min(isMobile ? 320 : 900, Math.max(150, area / (isMobile ? 3000 : 2000))));
      const midCount = Math.round(Math.min(isMobile ? 90 : 220, Math.max(36, area / (isMobile ? 11000 : 7500))));
      const nearCount = Math.round(Math.min(isMobile ? 20 : 48, Math.max(8, area / (isMobile ? 38000 : 26000))));

      const next: Star[] = [];
      const push = (count: number, layer: "far" | "mid" | "near") => {
        for (let i = 0; i < count; i++) {
          const depth = layer === "far" ? 0.25 : layer === "mid" ? 0.55 : 1;
          const r =
            layer === "far"
              ? 0.35 + rand() * 0.5
              : layer === "mid"
                ? 0.65 + rand() * 0.65
                : 1.05 + rand() * 0.75;
          const drift = layer === "far" ? 1.8 : layer === "mid" ? 3.8 : 6;
          const angle = rand() * Math.PI * 2;
          const spdFactor = reduce ? 0 : 1;
          next.push({
            x: rand(),
            y: rand(),
            r,
            base: layer === "far" ? 0.22 + rand() * 0.32 : layer === "mid" ? 0.42 + rand() * 0.34 : 0.72 + rand() * 0.24,
            amp: reduce ? 0 : layer === "far" ? 0.12 + rand() * 0.16 : 0.2 + rand() * 0.28,
            speed: 0.28 + rand() * 0.9,
            phase: rand() * Math.PI * 2,
            vx: Math.cos(angle) * drift * (0.3 + rand() * 0.7) * spdFactor,
            vy: Math.sin(angle) * drift * 0.55 * (0.3 + rand() * 0.7) * spdFactor,
            depth,
            tint: TINTS[Math.floor(rand() * TINTS.length)],
          });
        }
      };
      push(farCount, "far");
      push(midCount, "mid");
      push(nearCount, "near");
      stars = next;
    };

    const draw = (tSec: number) => {
      ctx.clearRect(0, 0, w, h);
      // Stronger cursor parallax: nearer layers shift more for a 3D depth feel.
      const ox = px * 20;
      const oy = py * 12;
      for (const s of stars) {
        let x = (s.x * w + s.vx * tSec) % w;
        if (x < 0) x += w;
        let y = (s.y * h + s.vy * tSec) % h;
        if (y < 0) y += h;
        x += ox * s.depth;
        y += oy * s.depth;
        const twinkle = s.amp > 0 ? 0.5 + 0.5 * Math.sin(tSec * s.speed + s.phase) : 1;
        const alpha = Math.max(0, Math.min(1, s.base + s.amp * (twinkle - 0.5) * 2));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = s.tint;
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
        if (s.depth === 1) {
          // Soft halo for foreground stars only.
          ctx.globalAlpha = alpha * 0.18;
          ctx.beginPath();
          ctx.arc(x, y, s.r * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      if (!running) return;
      // Cap every device at 30fps: the eye cannot tell on a starfield and it
      // frees the main thread for charts.
      const minDelta = 1000 / 30;
      if (now - last >= minDelta) {
        last = now;
        if (!reduce) draw(now / 1000);
      }
      raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (running || reduce) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else if (visible) start();
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      px = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      py = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      if (reduce) draw(0);
    };

    build();
    draw(0);
    start();

    const ro = new ResizeObserver(() => {
      build();
      draw(0);
    });
    ro.observe(canvas);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          visible = entries[0]?.isIntersecting ?? true;
          if (visible && !document.hidden) start();
          else stop();
        },
        { threshold: 0.01 },
      );
      io.observe(canvas);
    }

    document.addEventListener("visibilitychange", onVisibility);
    if (!reduce && !isMobile) window.addEventListener("pointermove", onPointer, { passive: true });

    return () => {
      stop();
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointer);
    };
  }, [motion]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
