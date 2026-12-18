"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Sig = { symbol: string; state: string; close: number | null; level: number | null; grade: string | null };
type Overview = { as_of: string | null; breakouts: Sig[]; breakdowns: Sig[] };

const CACHE_KEY = "ax-breakout-mini-v1";
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

export default function BreakoutMiniPanel() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    // Read cached data first (no blank screen).
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { at: number; data: Overview };
        if (parsed && Date.now() - parsed.at < CACHE_TTL) {
          setData(parsed.data);
          setLoading(false);
        }
      }
    } catch { /* ignore */ }

    fetch("/api/breakout/overview", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j) return;
        const ov: Overview = {
          as_of: j.breakout?.as_of ?? j.scan?.scan_date ?? null,
          breakouts: (j.breakout?.breakouts ?? []).slice(0, 8).map((s: any) => ({
            symbol: s.symbol, state: s.state, close: s.close, level: s.level, grade: s.grade,
          })),
          breakdowns: (j.breakout?.breakdowns ?? []).slice(0, 8).map((s: any) => ({
            symbol: s.symbol, state: s.state, close: s.close, level: s.level, grade: s.grade,
          })),
        };
        setData(ov);
        setLoading(false);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: ov })); } catch { /* ignore */ }
      })
      .catch(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const breakouts = data?.breakouts ?? [];
  const breakdowns = data?.breakdowns ?? [];

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-center justify-between border-b border-border/70 px-2.5 py-1.5">
        <h3 className="text-[10px] font-bold uppercase tracking-wider text-foreground">Breakout Stocks</h3>
        <span className="text-[9px] text-muted">{data?.as_of ?? "—"}</span>
      </div>
      <div className="grid grid-cols-2 gap-0">
        <div className="border-r border-border/40 p-1.5">
          <div className="mb-1 text-[9px] font-bold text-up">Breakout ({breakouts.length})</div>
          <div className="max-h-[160px] overflow-y-auto space-y-0.5">
            {loading && breakouts.length === 0 ? (
              <div className="py-2 text-center text-[9px] text-muted">Loading…</div>
            ) : breakouts.length === 0 ? (
              <div className="py-2 text-center text-[9px] text-muted">None</div>
            ) : (
              breakouts.map((s) => (
                <Link key={s.symbol} href={`/stock/${s.symbol}`} className="flex items-center justify-between rounded px-1.5 py-0.5 text-[10px] hover:bg-surface-2">
                  <span className="font-bold text-foreground">{s.symbol}</span>
                  <span className="tabular-nums text-muted">{s.close != null ? s.close.toFixed(1) : "—"}</span>
                </Link>
              ))
            )}
          </div>
        </div>
        <div className="p-1.5">
          <div className="mb-1 text-[9px] font-bold text-down">Breakdown ({breakdowns.length})</div>
          <div className="max-h-[160px] overflow-y-auto space-y-0.5">
            {loading && breakdowns.length === 0 ? (
              <div className="py-2 text-center text-[9px] text-muted">Loading…</div>
            ) : breakdowns.length === 0 ? (
              <div className="py-2 text-center text-[9px] text-muted">None</div>
            ) : (
              breakdowns.map((s) => (
                <Link key={s.symbol} href={`/stock/${s.symbol}`} className="flex items-center justify-between rounded px-1.5 py-0.5 text-[10px] hover:bg-surface-2">
                  <span className="font-bold text-foreground">{s.symbol}</span>
                  <span className="tabular-nums text-muted">{s.close != null ? s.close.toFixed(1) : "—"}</span>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
      <div className="border-t border-border/40 px-2.5 py-1 text-[8px] text-muted">
        Data from own scan · refreshes hourly · no third-party source
      </div>
    </div>
  );
}
