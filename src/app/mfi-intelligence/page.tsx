"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type Tf = "daily" | "weekly" | "monthly";

type Stock = {
  symbol: string;
  name: string | null;
  mfi: number | null;
  prevMfi: number | null;
  change: number | null;
  zone: "Oversold" | "Neutral" | "Overbought" | null;
  signal: string | null;
  status: string;
};

type Payload = {
  s: string;
  timeframe: Tf;
  asOf: string;
  totalEligible: number;
  scanned: number;
  insufficient: number;
  missing: number;
  stale: number;
  errors: number;
  pending: number;
  stocks: Stock[];
};

const ZONE_COLOR: Record<string, string> = {
  Oversold: "text-up",
  Neutral: "text-foreground",
  Overbought: "text-down",
};

const SIGNAL_COLOR: Record<string, string> = {
  Recovering: "text-up",
  Strengthening: "text-up",
  "Crossed Above 20": "text-up",
  "Entered Overbought": "text-down",
  Weakening: "text-down",
  Cooling: "text-down",
  "Crossed Below 80": "text-down",
  "Entered Oversold": "text-down",
  Neutral: "text-muted",
  Stable: "text-muted",
};

export default function MfiIntelligencePage() {
  const [tf, setTf] = useState<Tf>("daily");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<string>("symbol");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr(null);
    (async () => {
      try {
        const res = await fetch(`/api/mfi-intelligence?tf=${tf}`, { cache: "no-store" });
        const j = (await res.json()) as Payload;
        if (!alive) return;
        if (!res.ok) throw new Error((j as any)?.error ?? `HTTP ${res.status}`);
        setData(j);
      } catch (e) {
        if (!alive) return;
        setErr((e as Error)?.message ?? "Failed to load");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tf]);

  const oversold = useMemo(() => data?.stocks.filter((s) => s.zone === "Oversold").length ?? 0, [data]);
  const neutral = useMemo(() => data?.stocks.filter((s) => s.zone === "Neutral").length ?? 0, [data]);
  const overbought = useMemo(() => data?.stocks.filter((s) => s.zone === "Overbought").length ?? 0, [data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    let rows = data.stocks;
    const ql = q.trim().toLowerCase();
    if (ql) {
      rows = rows.filter(
        (s) => s.symbol.toLowerCase().includes(ql) || (s.name ?? "").toLowerCase().includes(ql),
      );
    }
    if (zoneFilter !== "all") {
      rows = rows.filter((s) => s.zone === zoneFilter);
    }
    const dir = sortDir === "asc" ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      switch (sortKey) {
        case "mfi":
          return ((a.mfi ?? -1) - (b.mfi ?? -1)) * dir;
        case "change":
          return ((a.change ?? 0) - (b.change ?? 0)) * dir;
        case "signal":
          return (a.signal ?? "").localeCompare(b.signal ?? "") * dir;
        default:
          return a.symbol.localeCompare(b.symbol) * dir;
      }
    });
    return rows;
  }, [data, q, zoneFilter, sortKey, sortDir]);

  const toggleSort = (k: string) => {
    if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir("asc");
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold text-foreground">MFI Intelligence</h1>
          <p className="text-[11px] text-muted">NEPSE · Money Flow Index Scanner</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
          {(["daily", "weekly", "monthly"] as Tf[]).map((t) => (
            <button
              key={t}
              onClick={() => setTf(t)}
              className={`rounded-md px-3 py-1 text-[11px] font-semibold capitalize transition ${
                tf === t ? "bg-primary text-white" : "text-muted hover:text-foreground"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {loading && !data && <div className="py-8 text-center text-[12px] text-muted">Loading…</div>}
      {err && <div className="py-4 text-center text-[12px] text-down">{err}</div>}

      {data && (
        <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-border bg-surface px-3 py-2">
              <div className="text-[9px] font-bold uppercase tracking-wider text-muted">Oversold (≤20)</div>
              <div className="text-[16px] font-bold tabular-nums text-up">{oversold}</div>
            </div>
            <div className="rounded-lg border border-border bg-surface px-3 py-2">
              <div className="text-[9px] font-bold uppercase tracking-wider text-muted">Neutral</div>
              <div className="text-[16px] font-bold tabular-nums text-foreground">{neutral}</div>
            </div>
            <div className="rounded-lg border border-border bg-surface px-3 py-2">
              <div className="text-[9px] font-bold uppercase tracking-wider text-muted">Overbought (≥80)</div>
              <div className="text-[16px] font-bold tabular-nums text-down">{overbought}</div>
            </div>
          </div>

          <div className="mb-2 flex flex-wrap items-center gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search symbol or company…"
              className="h-8 w-48 rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-primary"
            />
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs"
            >
              <option value="all">All zones</option>
              <option value="Oversold">Oversold</option>
              <option value="Neutral">Neutral</option>
              <option value="Overbought">Overbought</option>
            </select>
            <span className="ml-auto text-[10px] text-muted">
              Scanned {data.scanned} / {data.totalEligible} eligible
              {data.asOf ? ` · as of ${data.asOf}` : ""}
            </span>
          </div>

          <div className="mb-2 text-[10px] text-muted">
            Insufficient: {data.insufficient} · Missing: {data.missing} · Stale: {data.stale} · Errors: {data.errors} · Status: {data.s}
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-2/40">
                  <th className="cursor-pointer px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted" onClick={() => toggleSort("symbol")}>
                    Symbol
                  </th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted">Company</th>
                  <th className="cursor-pointer px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted" onClick={() => toggleSort("signal")}>
                    Signal
                  </th>
                  <th className="cursor-pointer px-2 py-2 text-right text-[10px] font-bold uppercase tracking-wide text-muted" onClick={() => toggleSort("mfi")}>
                    MFI
                  </th>
                  <th className="cursor-pointer px-2 py-2 text-right text-[10px] font-bold uppercase tracking-wide text-muted" onClick={() => toggleSort("change")}>
                    Change
                  </th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted">MFI Zone</th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted">Bar</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.symbol} className="border-b border-border/50 hover:bg-surface-2">
                    <td className="px-2 py-1.5 font-semibold text-foreground">
                      <Link href={`/smart-money/stock/${encodeURIComponent(s.symbol)}`} className="hover:underline">
                        {s.symbol}
                      </Link>
                    </td>
                    <td className="max-w-[160px] truncate px-2 py-1.5 text-muted">{s.name ?? "—"}</td>
                    <td className={`px-2 py-1.5 font-semibold ${SIGNAL_COLOR[s.signal ?? ""] ?? "text-muted"}`}>
                      {s.signal ?? "—"}
                    </td>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums text-foreground">
                      {s.mfi != null ? s.mfi.toFixed(2) : "—"}
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right tabular-nums ${
                        s.change != null ? (s.change > 0 ? "text-up" : s.change < 0 ? "text-down" : "text-muted") : "text-muted"
                      }`}
                    >
                      {s.change != null ? `${s.change > 0 ? "+" : ""}${s.change.toFixed(2)}` : "—"}
                    </td>
                    <td className={`px-2 py-1.5 font-semibold ${ZONE_COLOR[s.zone ?? ""] ?? "text-muted"}`}>
                      {s.zone ?? s.status}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, Math.max(0, s.mfi ?? 0))}%`,
                            background:
                              (s.mfi ?? 0) <= 20
                                ? "var(--up, #0AA64F)"
                                : (s.mfi ?? 0) >= 80
                                ? "var(--down, #E53945)"
                                : "var(--primary, #0866E8)",
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-[11px] text-muted">
                      No stocks match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}