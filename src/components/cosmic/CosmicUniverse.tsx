"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Starfield from "./Starfield";
import { COSMIC_PLANETS, type PlanetKey } from "./planets";
import styles from "./cosmic.module.css";

const PlanetCanvas = dynamic(() => import("./PlanetCanvas"), {
  ssr: false,
  loading: () => <span className={styles.canvasLoading} aria-hidden="true" />,
  // Each planet receives its host class from CosmicUniverse.
});

const ZOOM_MS = 820;

/**
 * Premium 2D-first cosmic universe portal.
 * Four planets (Earth, Jupiter, Saturn, Mars) open the matching app section
 * after a smooth 3D pop-out zoom. Starts as a clean 2D 2x2 grid.
 */
export default function CosmicUniverse() {
  const router = useRouter();
  const sectionRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const navTimer = useRef<number | null>(null);
  const pointerType = useRef<"mouse" | "touch" | "pen">("mouse");
  const parallaxRaf = useRef(0);
  const [armed, setArmed] = useState<PlanetKey | null>(null);
  const [selected, setSelected] = useState<PlanetKey | null>(null);

  const selectedPlanet = COSMIC_PLANETS.find((p) => p.key === selected) ?? null;

  const cancelZoom = useCallback(() => {
    if (navTimer.current) {
      window.clearTimeout(navTimer.current);
      navTimer.current = null;
    }
    setSelected(null);
  }, []);

  const openPlanet = useCallback(
    (key: PlanetKey) => {
      const planet = COSMIC_PLANETS.find((p) => p.key === key);
      if (!planet) return;
      setArmed(null);
      setSelected(key);
      router.prefetch(planet.href);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const delay = reduce ? 220 : ZOOM_MS;
      navTimer.current = window.setTimeout(() => {
        navTimer.current = null;
        router.push(planet.href);
      }, delay);
    },
    [router],
  );

  useEffect(() => {
    return () => {
      if (navTimer.current) window.clearTimeout(navTimer.current);
      if (parallaxRaf.current) cancelAnimationFrame(parallaxRaf.current);
    };
  }, []);

  // Escape cancels the zoom transition.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelZoom();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, cancelZoom]);

  // Subtle parallax: pointer position nudges planet layers slightly.
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = gridRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const my = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    if (parallaxRaf.current) return;
    parallaxRaf.current = requestAnimationFrame(() => {
      parallaxRaf.current = 0;
      el.style.setProperty("--mx", Math.max(-1, Math.min(1, mx)).toFixed(3));
      el.style.setProperty("--my", Math.max(-1, Math.min(1, my)).toFixed(3));
    });
  }, []);

  const onPointerLeaveGrid = useCallback(() => {
    const el = gridRef.current;
    if (!el) return;
    el.style.setProperty("--mx", "0");
    el.style.setProperty("--my", "0");
  }, []);

  return (
    <section
      ref={sectionRef}
      className={`${styles.cosmic} ${selected ? styles.zooming : ""}`}
      aria-label="ARTHAVED NEPSE cosmic universe — choose a section"
    >
      <Starfield className={styles.starfield} />
      <div className={`${styles.nebula} ${styles.nebulaA}`} aria-hidden="true" />
      <div className={`${styles.nebula} ${styles.nebulaB}`} aria-hidden="true" />
      <div className={`${styles.nebula} ${styles.nebulaC}`} aria-hidden="true" />
      <div className={styles.vignette} aria-hidden="true" />
      <div className={styles.zoomVeil} aria-hidden="true" />

      {selected && (
        <button type="button" className={styles.backBtn} onClick={cancelZoom} aria-label="Back to planet grid">
          ← Back
        </button>
      )}

      <div className={styles.inner}>
        <header className={styles.head}>
          <span className={styles.eyebrow}>ARTHAVED NEPSE</span>
          <h2 className={styles.title}>Market Universe</h2>
          <p className={styles.hint}>
            {selectedPlanet
              ? `Entering ${selectedPlanet.label}…`
              : "Choose a planet to enter a section of the app."}
          </p>
        </header>

        <div
          ref={gridRef}
          className={styles.grid}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeaveGrid}
        >
          {/* Decorative, data-free connection lines between planets (never shown as live status). */}
          <svg className={styles.links} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="cosmicLinkA" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#55ddf4" stopOpacity="0" />
                <stop offset="50%" stopColor="#7654d6" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#55ddf4" stopOpacity="0" />
              </linearGradient>
            </defs>
            <line x1="26" y1="26" x2="74" y2="26" stroke="url(#cosmicLinkA)" strokeWidth="0.24" />
            <line x1="26" y1="74" x2="74" y2="74" stroke="url(#cosmicLinkA)" strokeWidth="0.24" />
            <line x1="26" y1="27" x2="26" y2="73" stroke="url(#cosmicLinkA)" strokeWidth="0.2" />
            <line x1="74" y1="27" x2="74" y2="73" stroke="url(#cosmicLinkA)" strokeWidth="0.2" />
          </svg>

          {COSMIC_PLANETS.map((p, i) => {
            const isArmed = armed === p.key;
            const isSelected = selected === p.key;
            return (
              <div
                key={p.key}
                className={`${styles.slot} ${isArmed ? styles.armed : ""} ${isSelected ? styles.slotSelected : ""}`}
                style={
                  {
                    "--accent": p.accent,
                    "--depth": i % 3 === 0 ? 1 : i === 1 ? 0.7 : 0.85,
                  } as React.CSSProperties
                }
              >
                <button
                  type="button"
                  className={styles.planetBtn}
                  aria-label={`${p.name} — ${p.label}. ${p.hint}. Open section.`}
                  aria-pressed={isArmed || isSelected}
                  disabled={!!selected && !isSelected}
                  onPointerDown={(e) => {
                    pointerType.current = e.pointerType as "mouse" | "touch" | "pen";
                  }}
                  onPointerEnter={() => {
                    if (pointerType.current === "mouse") router.prefetch(p.href);
                  }}
                  onFocus={() => router.prefetch(p.href)}
                  onClick={() => {
                    if (selected) return;
                    const touch = pointerType.current !== "mouse";
                    if (touch && armed !== p.key) {
                      // First tap / touch only highlights the planet.
                      setArmed(p.key);
                      return;
                    }
                    openPlanet(p.key);
                  }}
                >
                  <span className={styles.halo} aria-hidden="true" />
                  <span className={styles.orb}>
                    <span className={styles.orbInner}>
                      <PlanetCanvas planet={p.key} className={styles.canvasHost} />
                    </span>
                  </span>
                </button>

                <div className={styles.label}>
                  <span className={styles.name}>{p.name}</span>
                  <span className={styles.dept}>{p.label}</span>
                  {isArmed && (
                    <button
                      type="button"
                      className={styles.enter}
                      onClick={() => openPlanet(p.key)}
                      aria-label={`Enter ${p.label}`}
                    >
                      Enter →
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
