"use client";

import { useEffect, useState } from "react";
import { marketFreshness, useMarketStream } from "@/lib/useMarketStream";
import { isNepseMarketOpen } from "@/lib/market-hours";

/**
 * Small connection/freshness indicator for the live market stream.
 * Green = live, amber = cached or late, grey = offline. It never shows
 * cached data as live.
 */
export default function StreamFreshness() {
  const stream = useMarketStream();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const f = marketFreshness(stream, now);
  const age = f.ageMs == null ? "—" : f.ageMs < 60_000 ? `${Math.max(1, Math.round(f.ageMs / 1000))}s` : `${Math.round(f.ageMs / 60_000)}m`;
  const color = f.level === "live" ? "#34d399" : f.level === "stale" ? "#fbbf24" : "#94a3b8";
  const marketNote = isNepseMarketOpen() ? "" : " Market is closed; these are the last session's values.";
  const title =
    f.level === "live"
      ? `Live from the market ${stream.transport || "stream"}, last message ${age} ago, sequence ${stream.sequence}.${marketNote}`
      : f.level === "stale"
        ? `Not live: last message ${age} ago (sequence ${stream.sequence}). Data shown may be old.`
        : "The live stream is not connected. Data shown is not live.";

  return (
    <div className="text-right text-xs" style={{ color }} title={title} aria-live="polite">
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: color, display: "inline-block" }} />
        {f.label}
        {f.level === "live" ? <span className="tabular-nums" style={{ opacity: 0.75 }}>{age}</span> : null}
      </span>
    </div>
  );
}
