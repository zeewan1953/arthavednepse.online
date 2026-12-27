"use client";
import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import PriceActionChart from "@/components/price-action/PriceActionChart";

const SYSTEMS = [
  { id: "overview", name: "Overview", color: "#245BD1" },
  { id: "structure", name: "Structure", color: "#078D78" },
  { id: "smart-money", name: "Smart Money", color: "#7946C5" },
  { id: "candles", name: "Candles", color: "#C47712" },
  { id: "zones", name: "Zones", color: "#C02F75" },
  { id: "volume-flow", name: "Volume & Flow", color: "#087EAF" },
  { id: "fibonacci", name: "Fibonacci", color: "#5155C6" },
  { id: "mtf-scanner", name: "MTF & Scanner", color: "#48576D" },
  { id: "trend-momentum", name: "Trend & Momentum", color: "#087F75" },
  { id: "breakout-retest", name: "Breakout & Retest", color: "#245BD1" },
  { id: "chart-patterns", name: "Chart Patterns", color: "#A34C9C" },
  { id: "wyckoff", name: "Wyckoff", color: "#B46B20" },
  { id: "market-profile", name: "Market Profile", color: "#1479A7" },
  { id: "volatility-range", name: "Volatility & Range", color: "#7650B8" },
  { id: "risk-trade-plan", name: "Risk & Trade Plan", color: "#B43F4C" },
];

const TIMEFRAMES = ["Daily", "Weekly", "Monthly"];

type ScanRow = { symbol: string; signal: string; score: number; close?: number; [k: string]: any };

export default function PriceActionPage() {
  const [tf, setTf] = useState("Daily");
  const [selectedSystem, setSelectedSystem] = useState<string | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string>("NABIL");
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [scanRows, setScanRows] = useState<ScanRow[]>([]);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanSystem, setScanSystem] = useState<string>("overview");
  const [matrix, setMatrix] = useState<{ system: string; signal: string; score: number; reason?: string }[]>([]);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [tab, setTab] = useState<"discover" | "analysis" | "signals" | "watchlist">("discover");
  const [watchlist, setWatchlist] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("pa-watchlist") || "[]"); } catch { return []; }
  });

  // stock search autocomplete
  useEffect(() => {
    if (!search.trim()) { setSuggestions([]); return; }
    const ctrl = new AbortController();
    fetch(`/api/stocks?q=${encodeURIComponent(search)}`, { signal: ctrl.signal, credentials: "include" })
      .then((r) => r.json())
      .then((j) => setSuggestions((j.data ?? []).slice(0, 8)))
      .catch(() => {});
    return () => ctrl.abort();
  }, [search]);

  const runScan = useCallback(async (system: string) => {
    setScanLoading(true);
    setScanSystem(system);
    try {
      const r = await fetch(`/api/price-action/scan?system=${encodeURIComponent(system)}&tf=${encodeURIComponent(tf)}&limit=40`, { credentials: "include" });
      const j = await r.json();
      setScanRows(j.rows ?? []);
    } catch { setScanRows([]); }
    setScanLoading(false);
  }, [tf]);

  useEffect(() => { runScan(scanSystem); }, [scanSystem, tf, runScan]);

  const loadMatrix = useCallback(async (symbol: string) => {
    setMatrixLoading(true);
    const results: { system: string; signal: string; score: number; reason?: string }[] = [];
    await Promise.all(SYSTEMS.map(async (s) => {
      try {
        const r = await fetch(`/api/price-action/scan?system=${encodeURIComponent(s.id)}&tf=${encodeURIComponent(tf)}&limit=80&q=${encodeURIComponent(symbol)}`, { credentials: "include" });
        const j = await r.json();
        const row = (j.rows ?? []).find((x: any) => x.symbol === symbol);
        if (row) results.push({ system: s.name, signal: row.signal ?? "Neutral", score: row.score ?? 0, reason: row.status ?? row.trend ?? row.pattern ?? undefined });
      } catch {}
    }));
    setMatrix(results);
    setMatrixLoading(false);
  }, [tf]);

  useEffect(() => { loadMatrix(selectedSymbol); }, [selectedSymbol, tf, loadMatrix]);

  const buyCount = scanRows.filter((r) => /buy|bull/i.test(r.signal)).length;
  const sellCount = scanRows.filter((r) => /sell|bear/i.test(r.signal)).length;
  const neutralCount = scanRows.length - buyCount - sellCount;

  const toggleWatch = (sym: string) => {
    setWatchlist((prev) => {
      const next = prev.includes(sym) ? prev.filter((x) => x !== sym) : [...prev, sym];
      try { localStorage.setItem("pa-watchlist", JSON.stringify(next)); } catch {}
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-[1400px] px-3 py-4 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-bold text-foreground">Price Action Terminal</h1>
          <p className="text-[11px] text-muted">Unified NEPSE Price Action · 15 systems · actual data</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
            {TIMEFRAMES.map((t) => (
              <button key={t} onClick={() => setTf(t)} className={`rounded-md px-3 py-1 text-[11px] font-semibold ${tf === t ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}>{t}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Market overview strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { label: "Scanned", value: scanRows.length },
          { label: "BUY", value: buyCount },
          { label: "SELL", value: sellCount },
          { label: "NEUTRAL", value: neutralCount },
        ].map((k) => (
          <div key={k.label} className="rounded-lg border border-border bg-surface px-3 py-2">
            <div className="text-[9px] font-bold uppercase tracking-wider text-muted">{k.label}</div>
            <div className="text-[14px] font-bold text-foreground">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search stock by symbol or company name…"
          className="w-full px-3 py-2 text-[12px] rounded-lg border border-border bg-surface text-fg"
        />
        {suggestions.length > 0 && (
          <div className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg max-h-48 overflow-y-auto">
            {suggestions.map((s: any) => (
              <button
                key={s.symbol}
                onClick={() => { setSelectedSymbol(s.symbol); setSearch(""); setSuggestions([]); }}
                className="w-full text-left px-3 py-1.5 text-[12px] hover:bg-surface2 flex justify-between"
              >
                <span className="font-semibold">{s.symbol}</span>
                <span className="text-muted truncate ml-2">{s.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom nav tabs */}
      <div className="flex gap-1 border-b border-border">
        {(["discover", "analysis", "signals", "watchlist"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-3 py-1.5 text-[12px] font-semibold capitalize rounded-t ${tab === t ? "bg-surface text-fg border-b-2 border-primary" : "text-muted hover:text-fg"}`}>{t}</button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Left: strategy panel + scan results */}
        <div className="lg:col-span-2 space-y-3">
          {tab === "discover" && (
            <>
              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="text-[11px] font-bold text-muted mb-2">Strategies (click to scan)</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {SYSTEMS.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => { setSelectedSystem(s.id); setScanSystem(s.id); }}
                      className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-[11px] text-left ${scanSystem === s.id ? "border-primary bg-primary/10" : "border-border hover:border-primary/40"}`}
                    >
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ background: s.color }} />
                      <span className="font-semibold truncate">{s.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-surface p-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[11px] font-bold text-muted">
                    Scan results · {SYSTEMS.find((s) => s.id === scanSystem)?.name} · {scanRows.length} rows
                  </div>
                  <button onClick={() => runScan(scanSystem)} className="text-[11px] px-2 py-1 rounded border border-border hover:bg-surface2">Refresh</button>
                </div>
                {scanLoading && <div className="py-6 text-center text-[12px] text-muted">Scanning…</div>}
                {!scanLoading && (
                  <div className="overflow-x-auto rounded border border-border max-h-80">
                    <table className="w-full text-[11px]">
                      <thead className="bg-surface2 sticky top-0">
                        <tr>
                          <th className="px-2 py-1.5 text-left">Symbol</th>
                          <th className="px-2 py-1.5 text-left">Signal</th>
                          <th className="px-2 py-1.5 text-right">Score</th>
                          <th className="px-2 py-1.5 text-right">Close</th>
                          <th className="px-2 py-1.5 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scanRows.map((r, i) => (
                          <tr key={i} className="border-t border-border hover:bg-surface2">
                            <td className="px-2 py-1.5 font-semibold">{r.symbol}</td>
                            <td className="px-2 py-1.5">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${/buy|bull/i.test(r.signal) ? "bg-green-100 text-green-700" : /sell|bear/i.test(r.signal) ? "bg-red-100 text-red-700" : "bg-gray-100 text-gray-600"}`}>{r.signal}</span>
                            </td>
                            <td className="px-2 py-1.5 text-right">{r.score}</td>
                            <td className="px-2 py-1.5 text-right">{r.close ?? "—"}</td>
                            <td className="px-2 py-1.5 text-center">
                              <button onClick={() => setSelectedSymbol(r.symbol)} className="text-[10px] px-2 py-0.5 rounded border border-border hover:bg-surface2">Analyze</button>
                            </td>
                          </tr>
                        ))}
                        {scanRows.length === 0 && <tr><td colSpan={5} className="px-2 py-6 text-center text-muted">No data</td></tr>}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "analysis" && (
            <div className="rounded-lg border border-border bg-surface p-3 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-bold text-foreground">{selectedSymbol}</span>
                <button onClick={() => toggleWatch(selectedSymbol)} className="text-[10px] px-2 py-0.5 rounded border border-border hover:bg-surface2">
                  {watchlist.includes(selectedSymbol) ? "★ Watched" : "☆ Watch"}
                </button>
              </div>
              <PriceActionChart symbol={selectedSymbol} tf={tf} height={360} system={selectedSystem ?? undefined} />
              <div className="text-[11px] font-bold text-muted">Strategy matrix (all systems)</div>
              {matrixLoading && <div className="py-4 text-center text-[12px] text-muted">Loading matrix…</div>}
              {!matrixLoading && (
                <div className="overflow-x-auto rounded border border-border">
                  <table className="w-full text-[11px]">
                    <thead className="bg-surface2">
                      <tr>
                        <th className="px-2 py-1.5 text-left">Strategy</th>
                        <th className="px-2 py-1.5 text-left">Signal</th>
                        <th className="px-2 py-1.5 text-right">Score</th>
                        <th className="px-2 py-1.5 text-left">Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matrix.map((m, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="px-2 py-1.5 font-semibold">{m.system}</td>
                          <td className="px-2 py-1.5">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${/buy|bull/i.test(m.signal) ? "bg-green-100 text-green-700" : /sell|bear/i.test(m.signal) ? "bg-red-100 text-red-700" : "bg-gray-100 text-gray-600"}`}>{m.signal}</span>
                          </td>
                          <td className="px-2 py-1.5 text-right">{m.score}</td>
                          <td className="px-2 py-1.5 text-muted truncate max-w-[200px]">{m.reason ?? "—"}</td>
                        </tr>
                      ))}
                      {matrix.length === 0 && <tr><td colSpan={4} className="px-2 py-6 text-center text-muted">No data</td></tr>}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === "signals" && (
            <div className="rounded-lg border border-border bg-surface p-3">
              <div className="text-[11px] font-bold text-muted mb-2">BUY/SELL signals from current scan</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-bold text-green-700 mb-1">BUY ({buyCount})</div>
                  <div className="space-y-1 max-h-60 overflow-y-auto">
                    {scanRows.filter((r) => /buy|bull/i.test(r.signal)).map((r) => (
                      <button key={r.symbol} onClick={() => setSelectedSymbol(r.symbol)} className="w-full text-left px-2 py-1 rounded border border-border hover:bg-surface2 text-[11px] flex justify-between">
                        <span className="font-semibold">{r.symbol}</span><span className="text-muted">{r.score}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-red-700 mb-1">SELL ({sellCount})</div>
                  <div className="space-y-1 max-h-60 overflow-y-auto">
                    {scanRows.filter((r) => /sell|bear/i.test(r.signal)).map((r) => (
                      <button key={r.symbol} onClick={() => setSelectedSymbol(r.symbol)} className="w-full text-left px-2 py-1 rounded border border-border hover:bg-surface2 text-[11px] flex justify-between">
                        <span className="font-semibold">{r.symbol}</span><span className="text-muted">{r.score}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "watchlist" && (
            <div className="rounded-lg border border-border bg-surface p-3">
              <div className="text-[11px] font-bold text-muted mb-2">Watchlist ({watchlist.length})</div>
              {watchlist.length === 0 && <div className="py-6 text-center text-[12px] text-muted">No stocks in watchlist</div>}
              <div className="space-y-1">
                {watchlist.map((sym) => (
                  <div key={sym} className="flex items-center justify-between px-2 py-1 rounded border border-border">
                    <button onClick={() => setSelectedSymbol(sym)} className="font-semibold text-[12px]">{sym}</button>
                    <button onClick={() => toggleWatch(sym)} className="text-[10px] text-muted hover:text-red-600">Remove</button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: system links + selected stock quick */}
        <div className="space-y-3">
          <div className="rounded-lg border border-border bg-surface p-3">
            <div className="text-[11px] font-bold text-muted mb-2">All systems</div>
            <div className="grid grid-cols-1 gap-1 max-h-72 overflow-y-auto">
              {SYSTEMS.map((s) => (
                <Link key={s.id} href={`/price-action/${s.id}`} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-surface2 text-[11px]">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ background: s.color }} />
                  <span className="font-semibold">{s.name}</span>
                </Link>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface p-3">
            <div className="text-[11px] font-bold text-muted mb-2">Selected: {selectedSymbol}</div>
            <div className="text-[10px] text-muted">Switch tabs to Analysis for full chart & matrix.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
