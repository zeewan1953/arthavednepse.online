"use client";
import { memo, useEffect, useState } from "react";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";
import { useLiveSummary } from "./LiveMarketProvider";
import styles from "./cosmic.module.css";

const num = (n: unknown, digits = 2) => typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "—";
function compact(n: unknown) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (n >= 1e7) return (n / 1e7).toFixed(2) + " Cr";
  if (n >= 1e5) return (n / 1e5).toFixed(2) + " L";
  return num(n, 0);
}
const signed = (n: number) => (n > 0 ? "+" : "") + num(n);
function NepalClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);
  return <span>{now ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit", hour12: true }).format(now) + " NPT" : "— NPT"}</span>;
}
function MarketIntelligenceHud() {
  const { summary: s, ok, stale, lastUpdated } = useLiveSummary();
  const [session, setSession] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setSession(getMarketSession(getNPTNow()));
    update();
    const id = window.setInterval(update, 30000);
    return () => window.clearInterval(id);
  }, []);
  const open = session === "open" || session === "pre-open";
  // Never show "Unavailable" for data we still hold. When the market is
  // closed (or a request fails) the last stored values stay on screen and the
  // badge says how fresh they are.
  const hasValues = typeof s?.nepseIndex === "number";
  const status = !hasValues
    ? (ok ? "No data" : "Connecting")
    : open && !stale && s?.syncOk !== false
      ? "Live"
      : open
        ? "Delayed"
        : "Closed · cached";
  const up = s?.upCount, down = s?.downCount, flat = s?.flatCount;
  const total = (up ?? 0) + (down ?? 0) + (flat ?? 0);
  const breadth = typeof up === "number" && typeof down === "number" && typeof flat === "number" && total > 0;
  const metrics = [
    ["Turnover", s?.totalValue == null ? "—" : "Rs. " + compact(s.totalValue)],
    ["Volume", compact(s?.totalVolume)],
    ["Day high", num(s?.dayHigh)],
    ["Day low", num(s?.dayLow)],
    ["RSI", num(s?.rsi, 1)],
    ["ATR", num(s?.atr)],
    ["Support (S1)", num((s as any)?.pivot?.s1)],
    ["Pivot (P)", num((s as any)?.pivot?.p)],
    ["Resistance (R1)", num((s as any)?.pivot?.r1)],
  ];
  return (
    <section className={styles.marketCard} aria-label="Market summary">
      <div className={styles.cardHeading}>
        <div><span className={styles.cardEyebrow}>MARKET OVERVIEW</span><h3>NEPSE Index</h3></div>
        <span className={styles.marketStatus} data-status={status}><i />{status}</span>
      </div>
      <div className={styles.indexLine}>
        <strong>{num(s?.nepseIndex)}</strong>
        <span className={typeof s?.change === "number" && s.change > 0 ? styles.positive : typeof s?.change === "number" && s.change < 0 ? styles.negative : undefined}>
          {typeof s?.change === "number" ? signed(s.change) + (typeof s.changePct === "number" ? " (" + signed(s.changePct) + "%)" : "") : "—"}
        </span>
      </div>
      <div className={styles.breadth}>
        <div className={styles.breadthLabels}><span className={styles.positive}>Adv {num(up, 0)}</span><span>Flat {num(flat, 0)}</span><span className={styles.negative}>Dec {num(down, 0)}</span></div>
        <div className={styles.breadthTrack}>
          {breadth && <><i style={{ width: (up! / total * 100) + "%", background: "#32c99b" }} /><i style={{ width: (flat! / total * 100) + "%", background: "#8391ab" }} /><i style={{ width: (down! / total * 100) + "%", background: "#f16b83" }} /></>}
        </div>
      </div>
      <div className={styles.marketMetrics}>{metrics.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <div className={styles.marketFoot}>
        <NepalClock />
        {s?.sessionDate ? <span>{open ? "Session " : "Close of "}{s.sessionDate}</span> : null}
        {lastUpdated && stale ? <span>Snapshot</span> : null}
      </div>
    </section>
  );
}

export default memo(MarketIntelligenceHud);
