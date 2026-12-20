"use client";
import { useEffect, useState } from "react";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";
import { useLiveSummary } from "./LiveMarketProvider";
import styles from "./cosmic.module.css";

type Summary = {
  nepseIndex?: number;
  change?: number;
  changePct?: number;
  trend?: string;
  rsi?: number | null;
  macd?: { histogram?: number } | null;
  atr?: number | null;
  upCount?: number;
  downCount?: number;
  flatCount?: number;
  totalVolume?: number;
  totalValue?: number;
  totalTransactions?: number;
  dayHigh?: number;
  dayLow?: number;
  previousClose?: number;
  fearGreed?: number | null;
  fearGreedLabel?: string;
  recommendation?: string;
  sentiment?: string;
  generatedAt?: number;
};

const num = (n: unknown, dp = 2) =>
  typeof n === "number" && Number.isFinite(n)
    ? n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp })
    : "—";

const compact = (n: unknown) => {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `${(n / 1e5).toFixed(1)} L`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} K`;
  return String(Math.round(n));
};

function fgColor(score: number | null | undefined) {
  if (typeof score !== "number") return "#9ca8c5";
  if (score <= 24) return "#ef4444";
  if (score <= 44) return "#f97316";
  if (score <= 55) return "#eab308";
  if (score <= 74) return "#22c55e";
  return "#10b981";
}

function FearGreedGauge({ score, label }: { score: number | null | undefined; label?: string }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const has = typeof score === "number" && Number.isFinite(score);
  const pct = has ? Math.max(0, Math.min(100, score as number)) / 100 : 0;
  const dash = pct * c;
  const color = fgColor(has ? (score as number) : null);
  return (
    <div className={styles.hudGauge}>
      <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
        <circle cx="26" cy="26" r={r} fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="4" />
        <circle
          cx="26"
          cy="26"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          transform="rotate(-90 26 26)"
          style={{ filter: `drop-shadow(0 0 5px ${color})` }}
        />
      </svg>
      <div className={styles.hudGaugeCenter}>
        <span className={styles.hudGaugeScore}>{has ? Math.round(score as number) : "N/A"}</span>
        <span className={styles.hudGaugeLabel}>{has ? (label || "NEUTRAL") : ""}</span>
      </div>
    </div>
  );
}

type StatusKind = "LIVE" | "MARKET CLOSED" | "DELAYED" | "DATA UNAVAILABLE";

const nptFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kathmandu",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
});
const nptDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kathmandu",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/**
 * The once-per-second NPT clock lives in its own component so ticking it does
 * not re-render the whole Market Intelligence HUD every second. It starts
 * empty on the server and fills in after mount (no hydration mismatch).
 */
function NptClock({ lastUpdated }: { lastUpdated: number | null }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const timeStr = now ? nptFormatter.format(now).toUpperCase() : "--:--:--";
  const dateStr = now ? nptDateFormatter.format(now).toUpperCase().replace(",", "") : "";
  const updatedAgo = now && lastUpdated ? Math.max(0, Math.round((now.getTime() - lastUpdated) / 1000)) : null;
  return (
    <div className={styles.hudClock}>
      <span className={styles.hudClockLabel}>NEPAL TIME (NPT)</span>
      <span className={styles.hudClockTime}>{timeStr}</span>
      <span className={styles.hudClockDate}>{dateStr}</span>
      {updatedAgo !== null && (
        <span className={styles.hudUpdated}>upd {updatedAgo}s ago</span>
      )}
    </div>
  );
}

export default function MarketIntelligenceHud() {
  const { summary, ok: dataOk, lastUpdated, stale: snapshotStale } = useLiveSummary();
  // Coarse clock (30s) for session/staleness only; starts null so the server
  // and the first client render agree.
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const session = now ? getMarketSession(getNPTNow()) : null;
  const marketOpen = session === "open" || session === "pre-open";

  // stale if shown from a restored cache or if the last successful fetch is older than 90s
  const stale = now !== null && (snapshotStale || (lastUpdated !== null && now.getTime() - lastUpdated > 90000));

  let status: StatusKind = "DATA UNAVAILABLE";
  if (!now || !dataOk || !summary) {
    status = "DATA UNAVAILABLE";
  } else if (!marketOpen) {
    status = "MARKET CLOSED";
  } else if (stale) {
    status = "DELAYED";
  } else {
    status = "LIVE";
  }

  const statusColor =
    status === "LIVE" ? "#22c55e" :
    status === "MARKET CLOSED" ? "#ef4444" :
    status === "DELAYED" ? "#eab308" : "#9ca8c5";

  const s = summary;
  const nepse = s?.nepseIndex;
  const change = s?.change ?? s?.changePct;
  const changePct = s?.changePct;
  const trend = s?.trend || s?.sentiment || "—";
  const verdict = s?.recommendation || (trend ? `${trend} bias` : "—");

  return (
    <div className={styles.hudRoot}>
      <div className={styles.hudHeader}>
        <div className={styles.hudHeaderLeft}>
          <span className={styles.hudTitle}>◈ MARKET INTELLIGENCE</span>
          <span
            className={`${styles.hudStatus} ${status === "LIVE" ? styles.hudPulse : ""}`}
            style={{ color: statusColor, textShadow: `0 0 6px ${statusColor}` }}
          >
            ● {status}
          </span>
        </div>
        <NptClock lastUpdated={lastUpdated} />
      </div>

      <div className={styles.hudRow}>
        <div className={styles.hudBlock}>
          <span className={styles.hudLabel}>NEPSE INDEX</span>
          <span className={styles.hudValue}>{num(nepse, 2)}</span>
          <span className={`${styles.hudSub} ${typeof change === "number" && change >= 0 ? styles.hudUp : styles.hudDown}`}>
            {typeof change === "number" ? `${change >= 0 ? "+" : ""}${num(change, 2)}` : "—"}
            {typeof changePct === "number" ? ` (${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%)` : ""}
          </span>
          <span className={styles.hudSub}>Trend: {trend}</span>
        </div>
        <FearGreedGauge score={s?.fearGreed} label={s?.fearGreedLabel} />
      </div>

      <div className={styles.hudDivider} />

      <div className={styles.hudLine}>
        <span>RSI {num(s?.rsi ?? null, 2)}</span>
        <span>MACD {num(s?.macd?.histogram ?? null, 2)}</span>
        <span>ATR {num(s?.atr ?? null, 2)}</span>
      </div>

      <div className={styles.hudLine}>
        <span>Adv {s?.upCount ?? "—"}</span>
        <span>Dec {s?.downCount ?? "—"}</span>
        <span>Unch {s?.flatCount ?? "—"}</span>
      </div>

      <div className={styles.hudLine}>
        <span>Turnover {compact(s?.totalValue)}</span>
        <span>Volume {compact(s?.totalVolume)}</span>
        <span>Txn {compact(s?.totalTransactions)}</span>
      </div>

      <div className={styles.hudLine}>
        <span>High {num(s?.dayHigh, 2)}</span>
        <span>Low {num(s?.dayLow, 2)}</span>
        <span>Close {num(s?.previousClose, 2)}</span>
      </div>

      <div className={styles.hudDivider} />

      <div className={styles.hudVerdict}>
        <span className={styles.hudLabel}>AI VERDICT</span>
        <span className={styles.hudVerdictText}>{verdict}</span>
      </div>
    </div>
  );
}