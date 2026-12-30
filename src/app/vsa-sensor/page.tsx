"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

type DataState = "valid" | "insufficient" | "no_data";

type Row = {
  symbol: string;
  name: string;
  sector: string | null;
  dataState: DataState;
  ltp: number | null;
  high52: number | null;
  low52: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  support: number | null;
  resistance: number | null;
  rs: number | null;
  pattern: string | null;
  bullish: boolean | null;
  pressure: number | null;
  note: string | null;
  asOf: string | null;
  benchmarkMissing?: boolean;
};

type Counts = { total: number; returned: number; valid: number; insufficient: number; noData: number };
type Resp = { success: boolean; counts?: Counts; data: Row[]; error?: string };

const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "—" : n.toFixed(2);

type SortKey = "symbol" | "ltp" | "high52" | "low52" | "dayHigh" | "dayLow" | "support" | "resistance" | "rs" | "pressure" | "pattern" | "dataState";

export default function VSASensorPage() {
  const [resp, setResp] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("symbol");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/vsa-sensor", { cache: "no-store" });
      const d = (await r.json()) as Resp;
      if (!r.ok || !d.success) throw new Error(d.error || "HTTP " + r.status);
      setResp(d);
    } catch (e) {
      setError((e as Error)?.message ?? "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => { load(); }, 300_000);
    return () => clearInterval(id);
  }, [load]);

  const rows = resp?.data ?? [];
  const counts = resp?.counts;

  const filtered = useMemo(() => {
    if (!searchQ.trim()) return rows;
    const q = searchQ.toLowerCase();
    return rows.filter((r) => r.symbol.toLowerCase().includes(q) || (r.name ?? "").toLowerCase().includes(q));
  }, [rows, searchQ]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string" && typeof bv === "string") {
        return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const an = Number(av);
      const bn = Number(bv);
      if (!Number.isFinite(an) || !Number.isFinite(bn)) return 0;
      return sortDir === "asc" ? an - bn : bn - an;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const sortIndicator = (key: SortKey) => (sortKey === key ? (sortDir === "asc" ? " ▲" : " ▼") : "");

  return (
    <div className="mx-auto w-full max-w-[1400px] px-2 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h1 className="text-base font-bold text-foreground">VSA Sensor</h1>
        <div className="flex items-center gap-2">
          {searchOpen ? (
            <input
              autoFocus
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              onBlur={() => { if (!searchQ) setSearchOpen(false); }}
              placeholder="Search symbol..."
              className="w-40 rounded border border-border bg-surface px-2 py-1 text-[11px] outline-none"
            />
          ) : (
            <button
              onClick={() => setSearchOpen(true)}
              className="flex h-7 w-7 items-center justify-center rounded border border-border bg-surface text-muted hover:text-foreground"
              title="Search"
            >
              🔍
            </button>
          )}
          <span className="text-[10px] text-muted">
            {counts ? `${counts.returned}/${counts.total} stocks · ${counts.valid} valid · ${counts.insufficient} insufficient · ${counts.noData} no data` : ""}
          </span>
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
          <span className="ml-3 text-sm text-muted">Loading VSA Sensor...</span>
        </div>
      )}

      {!loading && error && (
        <div className="rounded-lg border border-down/40 bg-down-bg px-4 py-6 text-center">
          <div className="text-sm font-semibold text-down">Load failed</div>
          <p className="mt-1 text-[11px] text-muted">{error}</p>
          <button onClick={load} className="mt-3 rounded border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold">Try again</button>
        </div>
      )}

      {!loading && !error && (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-[10px] font-bold uppercase text-muted">
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("symbol")}>Symbol{sortIndicator("symbol")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("ltp")}>LTP{sortIndicator("ltp")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("high52")}>52W H{sortIndicator("high52")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("low52")}>52W L{sortIndicator("low52")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("dayHigh")}>Day H{sortIndicator("dayHigh")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("dayLow")}>Day L{sortIndicator("dayLow")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("support")}>Support{sortIndicator("support")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("resistance")}>Resistance{sortIndicator("resistance")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("rs")}>RS{sortIndicator("rs")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("pressure")}>Pressure{sortIndicator("pressure")}</th>
                <th className="cursor-pointer px-2 py-1.5 text-left hover:text-foreground" onClick={() => toggleSort("pattern")}>Pattern{sortIndicator("pattern")}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.symbol} className="border-b border-border/50 hover:bg-surface-2" style={{ height: 36 }}>
                  <td className="px-2 py-1">
                    <Link href={`/chart?symbol=${encodeURIComponent(r.symbol)}`} className="font-bold text-primary hover:underline">
                      {r.symbol}
                    </Link>
                    <div className="text-muted">{fmt(r.ltp)}</div>
                  </td>
                  <td className="px-2 py-1">
                    <div className="text-up">{fmt(r.high52)}</div>
                    <div className="text-down">{fmt(r.low52)}</div>
                  </td>
                  <td className="px-2 py-1">
                    <div className="text-up">{fmt(r.dayHigh)}</div>
                    <div className="text-down">{fmt(r.dayLow)}</div>
                  </td>
                  <td className="px-2 py-1">
                    <div className="text-down">S {fmt(r.support)}</div>
                    <div className="text-up">R {fmt(r.resistance)}</div>
                  </td>
                  <td className="px-2 py-1">
                    {r.dataState !== "valid" ? (
                      <span className="text-muted">—</span>
                    ) : r.rs == null ? (
                      <span className="text-muted" title="Benchmark data missing">—</span>
                    ) : (
                      <span className={r.rs >= 55 ? "text-up font-bold" : r.rs <= 45 ? "text-down font-bold" : "text-muted"}>
                        {r.rs}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1">
                    {r.dataState === "no_data" ? (
                      <span className="text-[10px] text-muted">No data</span>
                    ) : r.dataState === "insufficient" ? (
                      <span className="text-[10px] text-amber-600" title={r.note ?? ""}>Insufficient</span>
                    ) : (
                      <div className="flex items-center gap-1" title={r.note ?? ""}>
                        <div className="h-1.5 w-16 rounded bg-surface-2 overflow-hidden">
                          <div
                            className="h-full rounded"
                            style={{
                              width: (r.pressure ?? 0) + "%",
                              background: (r.pressure ?? 0) >= 60 ? "#16A477" : (r.pressure ?? 0) <= 40 ? "#E45B65" : "#E5A52B",
                            }}
                          />
                        </div>
                        <span className="font-bold">{r.pressure}</span>
                        <span className="text-[9px] text-muted ml-1">{r.pattern}</span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}