"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import PriceActionChart from "@/components/price-action/PriceActionChart";

type Row = {
  symbol: string;
  name: string;
  sector: string | null;
  close: number | null;
  change: number | null;
  changePct: number | null;
  direction: "Bullish" | "Bearish" | "Neutral";
  mainSignal: string;
  structure: string;
};

type Analysis = any;

const TF_OPTIONS = ["15m", "1H", "4H", "1D", "1W"] as const;

export default function IctAnalysisPage() {
  const [scan, setScan] = useState<{ counts: any; rows: Row[]; asOf: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"All" | "Bullish" | "Bearish" | "Neutral">("All");
  const [allSymbols, setAllSymbols] = useState<{ symbol: string; name: string }[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tf, setTf] = useState<(typeof TF_OPTIONS)[number]>("1D");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [aLoading, setALoading] = useState(false);
  const [aError, setAError] = useState<string | null>(null);

  const loadScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/ict-scan", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.error || "Scan failed");
      setScan(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadScan();
    fetch("/api/price-action/symbols", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { symbols: [] }))
      .then((d) => setAllSymbols(d.symbols ?? []))
      .catch(() => setAllSymbols([]));
  }, [loadScan]);

  useEffect(() => {
    if (!selected) { setAnalysis(null); return; }
    let alive = true;
    setALoading(true);
    setAError(null);
    fetch(`/api/ict-analysis?symbol=${encodeURIComponent(selected)}&tf=${encodeURIComponent(tf)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (!d.success && d.error) throw new Error(d.error);
        setAnalysis(d);
      })
      .catch((e) => { if (alive) setAError((e as Error).message); })
      .finally(() => { if (alive) setALoading(false); });
    return () => { alive = false; };
  }, [selected, tf]);

  const filteredRows = useMemo(() => {
    const rows = scan?.rows ?? [];
    let out = filter === "All" ? rows : rows.filter((r) => r.direction === filter);
    if (search.trim()) {
      const q = search.toUpperCase();
      out = out.filter((r) => r.symbol.includes(q) || (r.name || "").toUpperCase().includes(q));
    }
    return out;
  }, [scan, filter, search]);

  const searchMatches = useMemo(() => {
    if (!search.trim()) return [];
    const q = search.toUpperCase();
    return allSymbols.filter((s) => s.symbol.includes(q) || (s.name || "").toUpperCase().includes(q)).slice(0, 8);
  }, [search, allSymbols]);

  const counts = scan?.counts ?? { bullish: 0, bearish: 0, neutral: 0 };

  if (selected) {
    const chartTf = tf === "1W" ? "Weekly" : "Daily";
    return (
      <div className="mx-auto max-w-[1200px] px-3 py-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[18px] font-bold text-foreground">ICT Analysis — {selected}</h1>
            <p className="text-[11px] text-muted">{analysis?.name ?? ""}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
              {TF_OPTIONS.map((t) => (
                <button key={t} onClick={() => setTf(t)} className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${tf === t ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}>{t}</button>
              ))}
            </div>
            <button onClick={() => setSelected(null)} className="rounded-md border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-2">Back</button>
          </div>
        </div>

        {aLoading && <div className="py-6 text-center text-[12px] text-muted">Loading analysis…</div>}
        {aError && <div className="py-4 text-center text-[12px] text-down">{aError}</div>}

        {analysis && !aLoading && (
          <>
            <div className="mb-3">
              <PriceActionChart symbol={selected} tf={chartTf} height={300} system="ict" />
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase text-muted">Direction</div><div className="text-[13px] font-bold text-foreground">{analysis.direction}</div></div>
              <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase text-muted">Structure</div><div className="text-[13px] font-bold text-foreground">{analysis.structure}</div></div>
              <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase text-muted">Signal</div><div className="text-[13px] font-bold text-foreground">{analysis.mainSignal}</div></div>
              <div className="rounded-lg border border-border bg-surface px-3 py-2"><div className="text-[9px] font-bold uppercase text-muted">Bars</div><div className="text-[13px] font-bold text-foreground">{analysis.bars}</div></div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Market Structure</div>
                <p className="text-xs text-muted">BOS: {analysis.bos?.join(", ") || "—"}</p>
                <p className="text-xs text-muted">CHoCH: {analysis.choch?.join(", ") || "—"}</p>
                <p className="text-xs text-muted">MSS: {analysis.mss ? "Yes" : "No"}</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Liquidity</div>
                <p className="text-xs text-muted">BSL: {analysis.bsl ?? "—"}</p>
                <p className="text-xs text-muted">SSL: {analysis.ssl ?? "—"}</p>
                <p className="text-xs text-muted">Equal Highs: {analysis.equalHighs?.join(", ") || "—"}</p>
                <p className="text-xs text-muted">Equal Lows: {analysis.equalLows?.join(", ") || "—"}</p>
                <p className="text-xs text-muted">Sweeps: {analysis.sweeps?.join(", ") || "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Order Blocks / FVG</div>
                <p className="text-xs text-muted">Bullish OB: {analysis.bullishOB?.map((x: any) => x.price).join(", ") || "—"}</p>
                <p className="text-xs text-muted">Bearish OB: {analysis.bearishOB?.map((x: any) => x.price).join(", ") || "—"}</p>
                <p className="text-xs text-muted">FVG: {analysis.fvg?.map((x: any) => `${x.name} ${x.price}`).join(", ") || "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Premium / Discount / OTE</div>
                <p className="text-xs text-muted">Dealing Range: {analysis.dealingRange ? `${analysis.dealingRange.low} – ${analysis.dealingRange.high}` : "—"}</p>
                <p className="text-xs text-muted">Equilibrium: {analysis.equilibrium ?? "—"}</p>
                <p className="text-xs text-muted">Premium: {analysis.premium}</p>
                <p className="text-xs text-muted">Discount: {analysis.discount}</p>
                <p className="text-xs text-muted">OTE: {analysis.ote ? `${analysis.ote.low} – ${analysis.ote.high}` : "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Previous Day / Week</div>
                <p className="text-xs text-muted">Prev Day H/L: {analysis.prevDayHL ? `${analysis.prevDayHL.high} / ${analysis.prevDayHL.low}` : "—"}</p>
                <p className="text-xs text-muted">Prev Week H/L: {analysis.prevWeekHL ? `${analysis.prevWeekHL.high} / ${analysis.prevWeekHL.low}` : "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="mb-2 text-[11px] font-bold text-foreground">Kill Zones / Session</div>
                <p className="text-xs text-muted">{analysis.killZones?.join(", ") || "—"}</p>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold text-foreground">ICT Analysis</h1>
          <p className="text-[11px] text-muted">Compact scanner · NEPSE</p>
        </div>
        <div className="text-[10px] text-muted">
          {scan?.asOf ? "Last scan: " + new Date(scan.asOf).toLocaleString() : ""}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search symbol or company..."
          className="h-8 w-44 rounded-md border border-border bg-background px-2 text-xs"
        />
        <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
          {(["All", "Bullish", "Bearish", "Neutral"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={`rounded-md px-3 py-1 text-[11px] font-semibold ${filter === f ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}>{f}</button>
          ))}
        </div>
        <button onClick={loadScan} className="rounded-md border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-2">Refresh</button>
      </div>

      {search.trim() && searchMatches.length > 0 && (
        <div className="mb-3 rounded-lg border border-border bg-surface p-2">
          <div className="mb-1 text-[10px] font-bold text-muted">Quick analyze</div>
          <div className="flex flex-wrap gap-1.5">
            {searchMatches.map((s) => (
              <button key={s.symbol} onClick={() => { setSelected(s.symbol); setSearch(""); }} className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-2">
                {s.symbol}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-2 text-[11px]">
        <span className="rounded-full border border-border bg-surface px-2.5 py-1">Bullish {counts.bullish}</span>
        <span className="rounded-full border border-border bg-surface px-2.5 py-1">Bearish {counts.bearish}</span>
        <span className="rounded-full border border-border bg-surface px-2.5 py-1">Neutral {counts.neutral}</span>
      </div>

      {loading && <div className="py-6 text-center text-[12px] text-muted">Scanning…</div>}
      {error && <div className="py-4 text-center text-[12px] text-down">{error}</div>}

      {!loading && !error && (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="px-3 py-2 text-left">Symbol</th>
                <th className="px-3 py-2 text-right">Price</th>
                <th className="px-3 py-2 text-right">Change</th>
                <th className="px-3 py-2 text-left">ICT Direction</th>
                <th className="px-3 py-2 text-left">Main Signal</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => (
                <tr key={r.symbol} onClick={() => setSelected(r.symbol)} className="cursor-pointer border-b border-border/40 hover:bg-surface-2">
                  <td className="px-3 py-2 font-bold text-foreground">{r.symbol}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.close != null ? r.close.toFixed(2) : "—"}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${r.change != null && r.change >= 0 ? "text-up" : "text-down"}`}>
                    {r.change != null ? `${r.change >= 0 ? "+" : ""}${r.change.toFixed(2)} (${r.changePct?.toFixed(2)}%)` : "—"}
                  </td>
                  <td className="px-3 py-2">{r.direction}</td>
                  <td className="px-3 py-2 text-muted">{r.mainSignal}</td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-6 text-center text-muted">No stocks</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}