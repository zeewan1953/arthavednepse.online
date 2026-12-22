"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import styles from "@/components/cosmic/cosmic.module.css";

type Row = {
  symbol: string;
  company_name: string;
  sector: string | null;
  close: number | null;
  dayPct: number | null;
  high52: number | null;
  low52: number | null;
  rsScore: number;
  rsRating: string;
};

type Resp = {
  success: boolean;
  asOf: string | null;
  rows: Row[];
  error?: string;
};

const LS_KEY = "rs-panel:v1";
function readLs(): Resp | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as Resp;
    return j && j.success ? j : null;
  } catch {
    return null;
  }
}
function writeLs(j: Resp) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(j));
  } catch {
    /* quota */
  }
}

export default function RelativeStrengthPanel() {
  // Start empty on the server and read localStorage in an effect, so the first
  // client render matches the server HTML (no hydration mismatch).
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch("/api/relative-strength", { cache: "no-store", signal });
      if (signal?.aborted) return;
      if (!r.ok) throw new Error("fetch failed");
      const j = (await r.json()) as Resp;
      if (signal?.aborted) return;
      setData(j);
      writeLs(j);
    } catch (e) {
      if (signal?.aborted || (e as Error)?.name === "AbortError") return;
      setErr((e as Error)?.message ?? "error");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const cached = readLs();
    if (cached) {
      setData(cached);
      setLoading(false);
    }
    const c = new AbortController();
    void load(c.signal);
    return () => c.abort();
  }, [load]);

  const rows = (data?.rows ?? []).filter((r) => r.rsScore >= 85);
  const visible = showAll ? rows : rows.slice(0, 10);

  return (
    <section className={styles.tableCard} style={{ "--surface": "rgba(255,255,255,0.04)", "--surface-2": "rgba(255,255,255,0.07)", "--border": "rgba(255,255,255,0.12)", "--fg": "#f4f6ff", "--muted": "#9ca8c5", "--primary": "#55ddf4", "--up": "#6ee7b7", "--down": "#fca5a5" } as any} aria-label="Relative strength leaders">
      <div className="flex items-center justify-between border-b border-border/60 px-2.5 py-1.5">
        <h3 className="text-[11px] font-bold text-sky-300">Relative Strength (RS ≥ 85)</h3>
        <div className="flex items-center gap-1.5">
          {data?.asOf && <span className="text-[9px] text-muted">as of {data.asOf}</span>}
          {loading && <span className="inline-block h-2 w-2 animate-spin rounded-full border border-border border-t-primary" />}
        </div>
      </div>
      {err && <div className="px-2.5 py-1.5 text-[10px] text-down">{err}</div>}
      {!loading && rows.length === 0 && (
        <div className="px-2.5 py-2 text-[10px] text-muted">No relative-strength leaders found.</div>
      )}
      {rows.length > 0 && (
        <div className="max-h-[260px] space-y-1 overflow-y-auto px-2 py-1.5">
          {visible.map((r, i) => (
            <div key={r.symbol} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
              <span className="w-4 text-[10px] font-bold text-muted">{i + 1}</span>
              <Link href={`/stock/${encodeURIComponent(r.symbol)}`} className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-foreground">{r.symbol}</span>
                <span className="block truncate text-[10px] text-muted">LTP {r.close?.toFixed(2) ?? "—"} · H <span className="text-emerald-400">{r.high52?.toFixed(2) ?? "—"}</span> · L <span className="text-red-400">{r.low52?.toFixed(2) ?? "—"}</span></span>
              </Link>
              <span className="w-12 text-right text-[10px] font-bold tabular-nums text-emerald-400">
                {r.rsScore.toFixed(1)}
              </span>
            </div>
          ))}
          {rows.length > 10 && !showAll && (
            <button type="button" onClick={() => setShowAll(true)} className="w-full rounded-lg border border-border px-2 py-1 text-[9px] font-semibold text-primary hover:bg-surface-2">
              See more
            </button>
          )}
        </div>
      )}
      <div className="border-t border-border/50 px-2.5 py-1">
        <Link href="/relative-strength" className="block w-full rounded-lg border border-border px-2 py-1 text-center text-[9px] font-semibold text-primary hover:bg-surface-2">
          See more → Relative Strength
        </Link>
      </div>
    </section>
  );
}
