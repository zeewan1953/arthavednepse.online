"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { COSMIC_PLANETS, type PlanetKey } from "./planets";
import type { UniverseStats } from "./universeStats";
import MarketIntelligenceHud from "./MarketIntelligenceHud";
import ArthavedaFearGreed from "./ArthavedaFearGreed";
import { LiveMarketProvider } from "./LiveMarketProvider";
import SubIndicesPanel from "./SubIndicesPanel";
import AccumulationPanel from "@/components/accumulation/AccumulationPanel";
import RelativeStrengthPanel from "@/components/relative-strength/RelativeStrengthPanel";
import SortableMarketTable, { type MarketColumn } from "./SortableMarketTable";
import styles from "./cosmic.module.css";

const PlanetCanvas = dynamic(() => import("./PlanetCanvas"), { ssr: false, loading: () => null });
const CombinedIntelligencePanel = dynamic(() => import("./CombinedIntelligencePanel"), { ssr: false });
type MoverItem = { symbol: string; ltp: number; points?: number; pointChange?: number; percentage?: number; percentageChange?: number; volume?: number; turnover?: number };
export type MoversResp = { gainers?: MoverItem[]; losers?: MoverItem[]; volume?: MoverItem[]; turnover?: MoverItem[] };
const pointChange = (m: MoverItem) => m.points ?? m.pointChange;
const pctChange = (m: MoverItem) => m.percentage ?? m.percentageChange;
const fmt = (n: number | undefined) => typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";
const signed = (n: number | undefined, pct = false) => typeof n === "number" && Number.isFinite(n) ? (n > 0 ? "+" : "") + fmt(n) + (pct ? "%" : "") : "—";
const tone = (n: number | undefined) => n == null ? undefined : n > 0 ? styles.positive : n < 0 ? styles.negative : undefined;
const moverColumns: MarketColumn<MoverItem>[] = [
  { key: "symbol", label: "Symbol", value: m => m.symbol, render: m => <Link href={"/stock/" + encodeURIComponent(m.symbol)}>{m.symbol}</Link>,
    compactRender: m => <><Link href={"/stock/" + encodeURIComponent(m.symbol)}>{m.symbol}</Link><small>{fmt(m.ltp)}</small></> },
  { key: "ltp", label: "LTP", compactHidden: true, align: "right", value: m => m.ltp, render: m => fmt(m.ltp) },
  { key: "points", label: "Points", compactHidden: true, align: "right", value: pointChange, render: m => <span className={tone(pointChange(m))}>{signed(pointChange(m))}</span> },
  { key: "pct", label: "Change", compactLabel: "Chg %", align: "right", value: pctChange, render: m => <span className={tone(pctChange(m))}>{signed(pctChange(m), true)}</span>,
    compactRender: m => <><span className={tone(pctChange(m))}>{signed(pctChange(m), true)}</span><small>{signed(pointChange(m))}</small></> },
];
const activityColumns = (mode: "volume" | "turnover"): MarketColumn<MoverItem>[] => [
  { key: "symbol", label: "Symbol", value: m => m.symbol, render: m => <Link href={"/stock/" + encodeURIComponent(m.symbol)}>{m.symbol}</Link>,
    compactRender: m => <><Link href={"/stock/" + encodeURIComponent(m.symbol)}>{m.symbol}</Link><small>{fmt(m.ltp)}</small></> },
  { key: "ltp", label: "Price", compactHidden: true, align: "right", value: m => m.ltp, render: m => fmt(m.ltp) },
  { key: "activity", label: mode === "volume" ? "Volume" : "Turnover", compactLabel: mode === "volume" ? "Vol" : "Value",
    align: "right", value: m => m[mode], render: m => fmt(m[mode]) },
];
function MoversPanel({ movers }: { movers?: MoversResp | null }) {
  const tabs = ["gainers", "losers", "volume", "turnover"] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]>("gainers");
  const activity = tab === "volume" || tab === "turnover";
  const columns = activity ? activityColumns(tab) : moverColumns;
  return <section className={styles.tableCard}>
    <div className={styles.cardHeading}><div><span className={styles.cardEyebrow}>MARKET ACTIVITY</span><h3>Market movers</h3></div></div>
    <div className={styles.tableTabs} aria-label="Market mover category">{tabs.map(t => <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
    <SortableMarketTable key={tab} rows={(movers?.[tab] ?? []).slice(0, 10)} columns={columns} rowKey={m => m.symbol}
      label={"Market movers: " + tab} initialSort={activity ? "activity" : "pct"} initialAscending={tab === "losers"} />
  </section>;
}
export default function CosmicUniverse({ movers }: { initialStats?: UniverseStats; movers?: MoversResp | null }) {
  const router = useRouter();
  const timer = useRef<number | null>(null);
  // Prefetch is useful, but doing it inside the hover event delays the click
  // response. Wait for a short quiet moment instead.
  const prefetchTimer = useRef<number | null>(null);
  const prefetchSoon = useCallback((href: string) => {
    if (prefetchTimer.current !== null) window.clearTimeout(prefetchTimer.current);
    prefetchTimer.current = window.setTimeout(() => {
      prefetchTimer.current = null;
      router.prefetch(href);
    }, 350);
  }, [router]);
  const [selected, setSelected] = useState<PlanetKey | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  // 3D motion is permanently off: the cosmic scene is a static presentation.
  const motion = false;

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => {
      clearInterval(t);
      if (prefetchTimer.current !== null) window.clearTimeout(prefetchTimer.current);
    };
  }, []);
  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setSelected(null);
  }, []);
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") cancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, cancel]);
  function open(key: PlanetKey) {
    if (prefetchTimer.current !== null) {
      window.clearTimeout(prefetchTimer.current);
      prefetchTimer.current = null;
    }
    const p = COSMIC_PLANETS.find(item => item.key === key);
    if (!p || selected) return;
    router.push(p.href);
  }
  return <section className={styles.cosmic + (selected ? " " + styles.zooming : "")} data-motion={motion ? "on" : "off"} style={{ "--star-intensity": 0.35 } as CSSProperties} aria-label="ARTHAVED NEPSE market universe">
    <div className={styles.starCss} aria-hidden="true" />
    <div className={styles.nebula + " " + styles.nebulaA} aria-hidden="true" />
    <div className={styles.nebula + " " + styles.nebulaB} aria-hidden="true" />
    <div className={styles.nebula + " " + styles.nebulaC} aria-hidden="true" />
    <div className={styles.vignette} aria-hidden="true" />
    <div className={styles.zoomVeil} aria-hidden="true" />
    {selected && <button type="button" className={styles.backBtn} onClick={cancel}>← Back</button>}
    <LiveMarketProvider><div className={styles.inner}>
      <header className={styles.head}>
        <div className={styles.brand}>
          <img src="/arthaved-nepse-market-logo.webp" alt="Arthaved NEPSE Market" className={styles.cornerLogo} />
          <div><span className={styles.eyebrow}>ARTHAVED NEPSE</span><h2 className={styles.title}>Nepal Stock Exchange</h2></div>
        </div>
        <div className="text-right text-xs text-slate-300">
          {now && (
            <>
              <div>{now.toLocaleDateString("en-GB", { timeZone: "Asia/Kathmandu", day: "2-digit", month: "short", year: "numeric" })}</div>
              <div className="tabular-nums">{now.toLocaleTimeString("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit" })} NPT</div>
            </>
          )}
        </div>

      </header>
      <div className={styles.topRow}><MarketIntelligenceHud /><ArthavedaFearGreed /></div>
      <div className={styles.mainRow}>
        <section className={styles.centerCol} aria-label="Planet navigation">
          <div className={styles.planetHeading}><span className={styles.cardEyebrow}>EXPLORE</span><h3>Planet navigation</h3><p>Choose a planet to open its workspace.</p></div>
          <div className={styles.grid}>
            {COSMIC_PLANETS.map(p => <div key={p.key} className={styles.slot + (selected === p.key ? " " + styles.slotSelected : "")} style={{ "--accent": p.accent } as CSSProperties}>
              <button type="button" className={styles.planetTile} onClick={() => open(p.key)} disabled={!!selected && selected !== p.key} aria-label={p.name + " — " + p.label + ". Open workspace."}
                onFocus={() => router.prefetch(p.href)} onPointerEnter={e => { if (e.pointerType === "mouse") prefetchSoon(p.href); }}
                onPointerLeave={() => { if (prefetchTimer.current !== null) { window.clearTimeout(prefetchTimer.current); prefetchTimer.current = null; } }}>
                <span className={styles.planetBtn} aria-hidden="true"><span className={styles.halo} /><span className={styles.orb}><span className={styles.orbInner}>
                  <PlanetCanvas planet={p.key} className={styles.canvasHost} motion={motion} />
                </span></span></span>
                <span className={styles.label}><span className={styles.name}>{p.name}</span><span className={styles.topic}>{p.label}</span></span>
              </button>
            </div>)}
          </div>
        </section>
        <aside className={styles.leftCol}>
          <SubIndicesPanel />
          <MoversPanel movers={movers} />
          <AccumulationPanel />
          <RelativeStrengthPanel />
        </aside>
      </div>
    </div></LiveMarketProvider>
  </section>;
}
