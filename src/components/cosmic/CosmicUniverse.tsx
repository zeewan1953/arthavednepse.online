"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import Starfield from "./Starfield";
import { COSMIC_PLANETS, type PlanetKey } from "./planets";
import { useUniverseStats, type UniverseStats } from "./useUniverseStats";
import MarketIntelligenceHud from "./MarketIntelligenceHud";
import ArthavedaFearGreed from "./ArthavedaFearGreed";
import { LiveMarketProvider } from "./LiveMarketProvider";
import SubIndicesPanel from "./SubIndicesPanel";
import CombinedIntelligencePanel from "./CombinedIntelligencePanel";
import PaperTradingDashboard from "./PaperTradingDashboard";
import ScannerSummaryPanel from "./ScannerSummaryPanel";
import WorkerHealthPanel from "./WorkerHealthPanel";
import styles from "./cosmic.module.css";

const PlanetCanvas = dynamic(() => import("./PlanetCanvas"), {
  ssr: false,
  loading: () => <span className={styles.canvasLoading} aria-hidden="true" />,
  // Each planet receives its host class from CosmicUniverse.
});

const ZOOM_MS = 820;

type MoverItem = {
  symbol: string;
  ltp: number;
  points?: number;
  pointChange?: number;
  percentage?: number;
  percentageChange?: number;
};
export type MoversResp = {
  gainers?: MoverItem[];
  losers?: MoverItem[];
  volume?: MoverItem[];
  turnover?: MoverItem[];
};
const mPt = (m: MoverItem) => m.points ?? m.pointChange ?? 0;
const mPct = (m: MoverItem) => m.percentage ?? m.percentageChange ?? 0;
const mNum = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Market Movers rendered inside the cosmic space as a glass panel. */
function MoversPanel({ movers }: { movers?: MoversResp | null }) {
  const tabs = [
    { key: "gainers", label: "Gainers" },
    { key: "losers", label: "Losers" },
    { key: "volume", label: "Volume" },
    { key: "turnover", label: "Turnover" },
  ] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]["key"]>("gainers");
  const list = (movers?.[tab] ?? []).slice(0, 10);
  return (
    <div className={styles.movers}>
      <div className={styles.moversHead}>
        <h3 className={styles.moversTitle}>Market Movers</h3>
        <div className={styles.moversTabs}>
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`${styles.moversTab} ${tab === t.key ? styles.moversTabActive : ""}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.moversList}>
        {list.length === 0 && <div className={styles.moversEmpty}>No data available</div>}
        {list.map((s) => (
          <Link
            key={s.symbol}
            href={`/stock/${encodeURIComponent(s.symbol)}`}
            className={styles.moverRow}
            onClick={(e) => e.stopPropagation()}
          >
            <span className={styles.moverSym}>{s.symbol}</span>
            <span className={styles.moverLtp}>{mNum(s.ltp)}</span>
            <span className={`${styles.moverPt} ${mPt(s) > 0 ? styles.moverUp : mPt(s) < 0 ? styles.moverDown : ""}`}>
              {mPt(s) > 0 ? "+" : ""}{mNum(mPt(s))}
            </span>
            <span className={`${styles.moverPct} ${mPct(s) >= 0 ? styles.moverUpPill : styles.moverDownPill}`}>
              {mPct(s) > 0 ? "+" : ""}{mNum(mPct(s))}%
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/**
 * Premium 2D-first cosmic universe portal.
 * Nine Solar System objects (Mercury → Pluto) open the matching app section
 * after a smooth 3D pop-out zoom. Starts as a clean 2D 3x3 grid.
 */
export default function CosmicUniverse({ initialStats, movers }: { initialStats?: UniverseStats; movers?: MoversResp | null }) {
  const router = useRouter();
  const sectionRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const navTimer = useRef<number | null>(null);
  const pointerType = useRef<"mouse" | "touch" | "pen">("mouse");
  const parallaxRaf = useRef(0);
  const [armed, setArmed] = useState<PlanetKey | null>(null);
  const [selected, setSelected] = useState<PlanetKey | null>(null);
  const stats = useUniverseStats(initialStats);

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
      <div className={styles.starCss} aria-hidden="true" />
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

      <LiveMarketProvider>
      <div className={styles.inner}>
        <header className={styles.head}>
          <span className={styles.eyebrow}>ARTHAVED NEPSE</span>
          <h2 className={styles.title}>UNIVERSE</h2>
          {stats.earth && <div className={styles.index}>{stats.earth}</div>}
        </header>

        <div className={styles.topRow}>
          <MarketIntelligenceHud />
          <ArthavedaFearGreed />
          <CombinedIntelligencePanel />
        </div>

        <div className={styles.mainRow}>
          <div className={styles.leftCol}>
            <SubIndicesPanel />
            <div className={styles.compactPanel}>
              <div className={styles.compactTitle}>Quick Stats</div>
              <div className={styles.compactBody}>
                <span>{stats.earth ?? "—"}</span>
                <span>Trend: {stats.mars ?? "—"}</span>
              </div>
            </div>
            <ScannerSummaryPanel />
            <PaperTradingDashboard />
            <WorkerHealthPanel />
          </div>

          <div className={styles.centerCol}>
            <div className={styles.layoutRow}>
              <div
                ref={gridRef}
            className={styles.grid}
            onPointerMove={onPointerMove}
            onPointerLeave={onPointerLeaveGrid}
          >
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
                    opacity: i === 2 ? 0.55 : 1,
                    cursor: i === 2 ? "default" : "pointer",
                  } as React.CSSProperties
                }
                onClick={() => {
                  if (selected) return;
                  if (i === 2) return;
                  openPlanet(p.key);
                }}
              >
                <button
                  type="button"
                  className={styles.planetBtn}
                  aria-label={`${p.name} — ${p.label}. ${p.hint}. Open section.`}
                  aria-pressed={isArmed || isSelected}
                  disabled={!!selected && !isSelected || i === 2}
                  onPointerEnter={() => {
                    if (i === 2) return;
                    if (pointerType.current === "mouse") router.prefetch(p.href);
                  }}
                  onFocus={() => router.prefetch(p.href)}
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
                  <span className={styles.topic}>{p.label}</span>
                  {isArmed && (
                    <button
                      type="button"
                      className={styles.enter}
                      onClick={(e) => {
                        e.stopPropagation();
                        openPlanet(p.key);
                      }}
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
          </div>
        </div>

        <MoversPanel movers={movers} />
      </div>
      </LiveMarketProvider>
    </section>
  );
}
