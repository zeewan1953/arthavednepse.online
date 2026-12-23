"use client";
import { memo, useEffect, useMemo, useState } from "react";
import { useMarketStream } from "@/lib/useMarketStream";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";
import { npr, compact, pct } from "@/lib/format";

// Sticky top summary bar: NEPSE index, daily change %, turnover, volume,
// market status and overall mood (advancers vs decliners).
//
// It reads the market socket only. The old version polled three endpoints
// every 2 seconds (about 90 requests a minute per tab); now one socket
// patches the numbers in place, and the last values stay on screen while the
// socket reconnects.
function SummaryBar() {
  const stream = useMarketStream();
  const [session, setSession] = useState<string | null>(null);

  useEffect(() => {
    const update = () => setSession(getMarketSession(getNPTNow()));
    update();
    const id = window.setInterval(update, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const nepse = stream.rows.get("NEPSE");

  const agg = useMemo(() => {
    let turnover = 0;
    let volume = 0;
    let up = 0;
    let down = 0;
    let flat = 0;
    for (const [symbol, r] of stream.rows) {
      if (symbol === "NEPSE") continue;
      turnover += r.value ?? 0;
      volume += r.volume ?? 0;
      const change = r.pct ?? 0;
      if (change > 0) up++;
      else if (change < 0) down++;
      else flat++;
    }
    const total = up + down || 1;
    const bullPct = (up / total) * 100;
    const mood =
      up === 0 && down === 0
        ? "—"
        : bullPct >= 60
          ? "Bullish"
          : bullPct <= 40
            ? "Bearish"
            : "Neutral";
    return { turnover, volume, up, down, flat, mood, bullPct };
  }, [stream.rows]);

  const open = session === "open" || session === "pre-open";
  const moodTone = agg.mood === "Bullish" ? "up" : agg.mood === "Bearish" ? "down" : "muted";
  const statusLabel = open
    ? stream.connected
      ? "Live"
      : stream.rows.size
        ? "Cached"
        : "Connecting"
    : stream.rows.size
      ? "Closed · cached"
      : "Connecting";

  return (
    <div className="sticky top-[78px] z-40 border-b border-border bg-surface/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 text-xs">
        <Item label="NEPSE">
          <span className="font-bold tabular-nums text-foreground">{npr(nepse?.ltp ?? undefined)}</span>
        </Item>
        <Item label="Change">
          <span className={`font-bold tabular-nums ${(nepse?.pct ?? 0) > 0 ? "text-up" : (nepse?.pct ?? 0) < 0 ? "text-down" : "text-muted"}`}>
            {typeof nepse?.pct === "number" ? `${nepse.pct > 0 ? "+" : ""}${pct(nepse.pct)}` : "—"}
          </span>
        </Item>
        <Item label="Turnover">
          <span className="font-bold tabular-nums text-foreground">Rs {compact(agg.turnover)}</span>
        </Item>
        <Item label="Volume">
          <span className="font-bold tabular-nums text-foreground">{compact(agg.volume)}</span>
        </Item>
        <Item label="Mood">
          <span className={`font-bold ${moodTone === "up" ? "text-up" : moodTone === "down" ? "text-down" : "text-muted"}`}>
            {agg.mood}
          </span>
        </Item>
        <div className="ml-auto flex items-center gap-1 text-[10px] text-muted">
          <span className="text-up">▲ {agg.up}</span>
          <span className="text-down">▼ {agg.down}</span>
          <span className="hidden sm:inline">— {agg.flat}</span>
          <span className="ml-2" aria-live="polite">{statusLabel}</span>
        </div>
      </div>
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5 leading-tight">
      <span className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</span>
      {children}
    </div>
  );
}

export default memo(SummaryBar);
