"use client";
import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import PriceActionChart from "@/components/price-action/PriceActionChart";

const SYSTEMS = [
  { id: "overview", name: "Overview", group: "Structure" },
  { id: "structure", name: "Market Structure", group: "Structure" },
  { id: "smart-money", name: "Smart Money", group: "Smart Money" },
  { id: "candles", name: "Candlestick Patterns", group: "Candlestick & Patterns" },
  { id: "chart-patterns", name: "Chart Patterns", group: "Candlestick & Patterns" },
  { id: "breakout-retest", name: "Breakout & Retest", group: "Candlestick & Patterns" },
  { id: "zones", name: "Support / Resistance", group: "Price Levels & Risk" },
  { id: "fibonacci", name: "Fibonacci", group: "Price Levels & Risk" },
  { id: "volatility-range", name: "Volatility", group: "Price Levels & Risk" },
  { id: "risk-trade-plan", name: "Risk / Reward", group: "Price Levels & Risk" },
  { id: "volume-flow", name: "Volume Analysis", group: "Volume & Market Profile" },
  { id: "market-profile", name: "Volume Profile", group: "Volume & Market Profile" },
  { id: "wyckoff", name: "Wyckoff", group: "Volume & Market Profile" },
  { id: "trend-momentum", name: "Trend & Momentum", group: "Trend & Momentum" },
  { id: "mtf-scanner", name: "Multi-Timeframe", group: "Trend & Momentum" },
];

const GROUPS = ["Structure", "Smart Money", "Candlestick & Patterns", "Volume & Market Profile", "Trend & Momentum", "Price Levels & Risk"];
const TIMEFRAMES = ["Daily", "Weekly", "Monthly"];
const BG = "#F5F7FB", CARD = "#FFFFFF", BLUE = "#3478F6", SOFT = "#EAF1FF", BUY = "#16A477", SELL = "#E45B65", NEUT = "#E5A52B", TEXT = "#182438", MUTED = "#8491A5", BORDER = "#E9EDF4";

type ScanRow = { symbol: string; signal: string; score: number; close?: number; [k: string]: any };

export default function PriceActionPage() {
  const [tf, setTf] = useState("Daily");
  const [selectedSymbol, setSelectedSymbol] = useState<string>("ADBL");
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [scanRows, setScanRows] = useState<ScanRow[]>([]);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanSystem, setScanSystem] = useState<string>("overview");
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [matrix, setMatrix] = useState<{ system: string; signal: string; score: number; reason?: string }[]>([]);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [tab, setTab] = useState<"dashboard" | "scanner" | "analysis" | "signals" | "watchlist">("dashboard");
  const [watchlist, setWatchlist] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("pa-watchlist") || "[]"); } catch { return []; } });
  const [sigFilter, setSigFilter] = useState("all");

  useEffect(() => {
    if (!search.trim()) { setSuggestions([]); return; }
    const ctrl = new AbortController();
    fetch(`/api/stocks?q=${encodeURIComponent(search)}`, { signal: ctrl.signal, credentials: "include" })
      .then((r) => r.json()).then((j) => setSuggestions((j.data ?? []).slice(0, 8))).catch(() => {});
    return () => ctrl.abort();
  }, [search]);

  const runScan = useCallback(async (system: string) => {
    setScanLoading(true); setScanSystem(system);
    try {
      const r = await fetch(`/api/price-action/scan?system=${encodeURIComponent(system)}&tf=${encodeURIComponent(tf)}&limit=700`, { credentials: "include", cache: "no-store" });
      const j = await r.json(); setScanRows(j.rows ?? []);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch { setScanRows([]); }
    setScanLoading(false);
  }, [tf]);

  useEffect(() => { runScan(scanSystem); }, [scanSystem, tf, runScan]);
  // Auto-refresh scan every 60s so Price Action Terminal stays live.
  useEffect(() => {
    const id = setInterval(() => { runScan(scanSystem); }, 60_000);
    return () => clearInterval(id);
  }, [scanSystem, runScan]);

  const loadMatrix = useCallback(async (symbol: string) => {
    setMatrixLoading(true);
    const results: { system: string; signal: string; score: number; reason?: string }[] = [];
    await Promise.all(SYSTEMS.map(async (s) => {
      try {
        const r = await fetch(`/api/price-action/scan?system=${encodeURIComponent(s.id)}&tf=${encodeURIComponent(tf)}&limit=700&q=${encodeURIComponent(symbol)}`, { credentials: "include" });
        const j = await r.json();
        const row = (j.rows ?? []).find((x: any) => x.symbol === symbol);
        if (row) results.push({ system: s.name, signal: row.signal ?? "Neutral", score: row.score ?? 0, reason: row.status ?? row.trend ?? row.pattern ?? undefined });
      } catch {}
    }));
    setMatrix(results); setMatrixLoading(false);
  }, [tf]);

  useEffect(() => { loadMatrix(selectedSymbol); }, [selectedSymbol, tf, loadMatrix]);

  const buyCount = scanRows.filter((r) => /buy|bull/i.test(r.signal)).length;
  const sellCount = scanRows.filter((r) => /sell|bear/i.test(r.signal)).length;
  const neutralCount = scanRows.length - buyCount - sellCount;

  const filteredRows = useMemo(() => {
    if (sigFilter === "all") return scanRows;
    if (sigFilter === "buy") return scanRows.filter((r) => /buy|bull/i.test(r.signal));
    if (sigFilter === "sell") return scanRows.filter((r) => /sell|bear/i.test(r.signal));
    return scanRows.filter((r) => /neutral/i.test(r.signal));
  }, [scanRows, sigFilter]);

  const toggleWatch = (sym: string) => {
    setWatchlist((prev) => {
      const next = prev.includes(sym) ? prev.filter((x) => x !== sym) : [...prev, sym];
      try { localStorage.setItem("pa-watchlist", JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const card = "rounded-xl border bg-white p-4 shadow-sm";
  const kpi = "rounded-xl border bg-white p-3 shadow-sm";

  return (
    <div className="min-h-screen" style={{ background: BG }}>
      <div className="mx-auto max-w-[1500px] px-3 py-4 space-y-3">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[20px] font-bold" style={{ color: TEXT }}>Price Action Terminal</h1>
            <p className="text-[11px]" style={{ color: MUTED }}>NEPSE · 15 systems · real data · Updated: {lastUpdated || "loading…"}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border p-0.5" style={{ borderColor: BORDER, background: CARD }}>
              {TIMEFRAMES.map((t) => (
                <button key={t} onClick={() => setTf(t)} className="rounded-md px-3 py-1 text-[11px] font-semibold"
                  style={{ background: tf === t ? BLUE : "transparent", color: tf === t ? "#fff" : MUTED }}>{t}</button>
              ))}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b" style={{ borderColor: BORDER }}>
          {(["dashboard", "scanner", "analysis", "signals", "watchlist"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className="px-3 py-2 text-[12px] font-semibold capitalize"
              style={{ color: tab === t ? BLUE : MUTED, borderBottom: tab === t ? `2px solid ${BLUE}` : "2px solid transparent" }}>{t}</button>
          ))}
        </div>

        {/* Dashboard */}
        {tab === "dashboard" && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { label: "Scanned", value: scanRows.length, color: TEXT },
                { label: "Buy", value: buyCount, color: BUY },
                { label: "Sell", value: sellCount, color: SELL },
                { label: "Neutral", value: neutralCount, color: NEUT },
                { label: "Systems", value: 15, color: BLUE },
              ].map((k) => (
                <div key={k.label} className={kpi} style={{ borderColor: BORDER }}>
                  <div className="text-[9px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>{k.label}</div>
                  <div className="text-[18px] font-bold" style={{ color: k.color }}>{k.value}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className={card} style={{ borderColor: BORDER }}>
                <div className="text-[12px] font-bold mb-2" style={{ color: TEXT }}>Top Bullish</div>
                <div className="space-y-1">
                  {scanRows.filter((r) => /buy|bull/i.test(r.signal)).slice(0, 6).map((r) => (
                    <button key={r.symbol} onClick={() => { setSelectedSymbol(r.symbol); setTab("analysis"); }}
                      className="w-full flex justify-between px-2 py-1.5 rounded-lg text-[11px] hover:bg-[#F5F7FB]">
                      <span className="font-semibold" style={{ color: TEXT }}>{r.symbol}</span>
                      <span className="font-bold" style={{ color: BUY }}>{r.score}</span>
                    </button>
                  ))}
                  {buyCount === 0 && <div className="py-4 text-center text-[11px]" style={{ color: MUTED }}>No data</div>}
                </div>
              </div>
              <div className={card} style={{ borderColor: BORDER }}>
                <div className="text-[12px] font-bold mb-2" style={{ color: TEXT }}>Top Bearish</div>
                <div className="space-y-1">
                  {scanRows.filter((r) => /sell|bear/i.test(r.signal)).slice(0, 6).map((r) => (
                    <button key={r.symbol} onClick={() => { setSelectedSymbol(r.symbol); setTab("analysis"); }}
                      className="w-full flex justify-between px-2 py-1.5 rounded-lg text-[11px] hover:bg-[#F5F7FB]">
                      <span className="font-semibold" style={{ color: TEXT }}>{r.symbol}</span>
                      <span className="font-bold" style={{ color: SELL }}>{r.score}</span>
                    </button>
                  ))}
                  {sellCount === 0 && <div className="py-4 text-center text-[11px]" style={{ color: MUTED }}>No data</div>}
                </div>
              </div>
            </div>

            <div className={card} style={{ borderColor: BORDER }}>
              <div className="text-[12px] font-bold mb-2" style={{ color: TEXT }}>Analysis Systems</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {SYSTEMS.map((s) => (
                  <button key={s.id} onClick={() => { setScanSystem(s.id); setTab("scanner"); }}
                    className="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px] text-left hover:bg-[#F5F7FB]"
                    style={{ borderColor: BORDER }}>
                    <span className="font-semibold" style={{ color: TEXT }}>{s.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Scanner */}
        {tab === "scanner" && (
          <div className={card} style={{ borderColor: BORDER }}>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <select value={scanSystem} onChange={(e) => setScanSystem(e.target.value)}
                className="h-8 rounded-lg border px-2 text-[11px]" style={{ borderColor: BORDER, background: CARD, color: TEXT }}>
                {SYSTEMS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <div className="flex gap-1 rounded-lg border p-0.5" style={{ borderColor: BORDER, background: "#F5F7FB" }}>
                {["all", "buy", "sell", "neutral"].map((f) => (
                  <button key={f} onClick={() => setSigFilter(f)} className="px-2 py-1 text-[10px] font-semibold rounded capitalize"
                    style={{ background: sigFilter === f ? BLUE : "transparent", color: sigFilter === f ? "#fff" : MUTED }}>{f}</button>
                ))}
              </div>
              <button onClick={() => runScan(scanSystem)} className="ml-auto h-8 px-3 text-[11px] font-semibold rounded-lg text-white" style={{ background: BLUE }}>Refresh</button>
            </div>
            {scanLoading && <div className="py-6 text-center text-[12px]" style={{ color: MUTED }}>Scanning…</div>}
            {!scanLoading && (
              <div className="overflow-x-auto rounded-lg border" style={{ borderColor: BORDER }}>
                <table className="w-full text-[11px]">
                  <thead style={{ background: "#F5F7FB" }}>
                    <tr>
                      <th className="px-2 py-2 text-left" style={{ color: MUTED }}>Symbol</th>
                      <th className="px-2 py-2 text-left" style={{ color: MUTED }}>Signal</th>
                      <th className="px-2 py-2 text-right" style={{ color: MUTED }}>Score</th>
                      <th className="px-2 py-2 text-right" style={{ color: MUTED }}>Close</th>
                      <th className="px-2 py-2 text-center" style={{ color: MUTED }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((r, i) => (
                      <tr key={i} style={{ borderBottom: `1px solid ${BORDER}` }}>
                        <td className="px-2 py-1.5 font-semibold" style={{ color: TEXT }}>{r.symbol}</td>
                        <td className="px-2 py-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                            style={{ background: /buy|bull/i.test(r.signal) ? "#E4F6EC" : /sell|bear/i.test(r.signal) ? "#FCEAEC" : "#FFF4E0",
                              color: /buy|bull/i.test(r.signal) ? BUY : /sell|bear/i.test(r.signal) ? SELL : NEUT }}>{r.signal}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right font-bold" style={{ color: TEXT }}>{r.score}</td>
                        <td className="px-2 py-1.5 text-right" style={{ color: MUTED }}>{r.close ?? "—"}</td>
                        <td className="px-2 py-1.5 text-center">
                          <button onClick={() => { setSelectedSymbol(r.symbol); setTab("analysis"); }}
                            className="text-[10px] px-2 py-0.5 rounded-lg font-semibold text-white" style={{ background: BLUE }}>Analyze</button>
                        </td>
                      </tr>
                    ))}
                    {filteredRows.length === 0 && <tr><td colSpan={5} className="px-2 py-6 text-center" style={{ color: MUTED }}>No data</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Analysis */}
        {tab === "analysis" && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-bold" style={{ color: TEXT }}>{selectedSymbol}</span>
              <button onClick={() => toggleWatch(selectedSymbol)} className="text-[10px] px-2 py-1 rounded-lg border font-semibold"
                style={{ borderColor: BORDER, color: MUTED }}>{watchlist.includes(selectedSymbol) ? "★ Watched" : "☆ Watch"}</button>
            </div>
            <div className={card} style={{ borderColor: BORDER }}>
              <PriceActionChart symbol={selectedSymbol} tf={tf} height={380} system={scanSystem} />
            </div>
            <div className={card} style={{ borderColor: BORDER }}>
              <div className="text-[12px] font-bold mb-2" style={{ color: TEXT }}>Strategy Matrix</div>
              {matrixLoading && <div className="py-4 text-center text-[12px]" style={{ color: MUTED }}>Loading…</div>}
              {!matrixLoading && (
                <div className="overflow-x-auto rounded-lg border" style={{ borderColor: BORDER }}>
                  <table className="w-full text-[11px]">
                    <thead style={{ background: "#F5F7FB" }}>
                      <tr>
                        <th className="px-2 py-2 text-left" style={{ color: MUTED }}>Strategy</th>
                        <th className="px-2 py-2 text-left" style={{ color: MUTED }}>Signal</th>
                        <th className="px-2 py-2 text-right" style={{ color: MUTED }}>Score</th>
                        <th className="px-2 py-2 text-left" style={{ color: MUTED }}>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matrix.map((m, i) => (
                        <tr key={i} style={{ borderBottom: `1px solid ${BORDER}` }}>
                          <td className="px-2 py-1.5 font-semibold" style={{ color: TEXT }}>{m.system}</td>
                          <td className="px-2 py-1.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                              style={{ background: /buy|bull/i.test(m.signal) ? "#E4F6EC" : /sell|bear/i.test(m.signal) ? "#FCEAEC" : "#FFF4E0",
                                color: /buy|bull/i.test(m.signal) ? BUY : /sell|bear/i.test(m.signal) ? SELL : NEUT }}>{m.signal}</span>
                          </td>
                          <td className="px-2 py-1.5 text-right font-bold" style={{ color: TEXT }}>{m.score}</td>
                          <td className="px-2 py-1.5 truncate max-w-[200px]" style={{ color: MUTED }}>{m.reason ?? "—"}</td>
                        </tr>
                      ))}
                      {matrix.length === 0 && <tr><td colSpan={4} className="px-2 py-6 text-center" style={{ color: MUTED }}>No data</td></tr>}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Signals */}
        {tab === "signals" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className={card} style={{ borderColor: BORDER }}>
              <div className="text-[12px] font-bold mb-2" style={{ color: BUY }}>BUY ({buyCount})</div>
              <div className="space-y-1 max-h-72 overflow-y-auto">
                {scanRows.filter((r) => /buy|bull/i.test(r.signal)).map((r) => (
                  <button key={r.symbol} onClick={() => { setSelectedSymbol(r.symbol); setTab("analysis"); }}
                    className="w-full flex justify-between px-2 py-1.5 rounded-lg text-[11px] hover:bg-[#F5F7FB]">
                    <span className="font-semibold" style={{ color: TEXT }}>{r.symbol}</span>
                    <span className="font-bold" style={{ color: BUY }}>{r.score}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className={card} style={{ borderColor: BORDER }}>
              <div className="text-[12px] font-bold mb-2" style={{ color: SELL }}>SELL ({sellCount})</div>
              <div className="space-y-1 max-h-72 overflow-y-auto">
                {scanRows.filter((r) => /sell|bear/i.test(r.signal)).map((r) => (
                  <button key={r.symbol} onClick={() => { setSelectedSymbol(r.symbol); setTab("analysis"); }}
                    className="w-full flex justify-between px-2 py-1.5 rounded-lg text-[11px] hover:bg-[#F5F7FB]">
                    <span className="font-semibold" style={{ color: TEXT }}>{r.symbol}</span>
                    <span className="font-bold" style={{ color: SELL }}>{r.score}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Watchlist */}
        {tab === "watchlist" && (
          <div className={card} style={{ borderColor: BORDER }}>
            <div className="text-[12px] font-bold mb-2" style={{ color: TEXT }}>Watchlist ({watchlist.length})</div>
            {watchlist.length === 0 && <div className="py-6 text-center text-[12px]" style={{ color: MUTED }}>No stocks in watchlist</div>}
            <div className="space-y-1">
              {watchlist.map((sym) => (
                <div key={sym} className="flex items-center justify-between px-2 py-1.5 rounded-lg" style={{ borderBottom: `1px solid ${BORDER}` }}>
                  <button onClick={() => { setSelectedSymbol(sym); setTab("analysis"); }} className="font-semibold text-[12px]" style={{ color: BLUE }}>{sym}</button>
                  <button onClick={() => toggleWatch(sym)} className="text-[10px]" style={{ color: MUTED }}>Remove</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Search suggestions dropdown (global) */}
        {search.trim() && suggestions.length > 0 && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-80 rounded-xl border shadow-lg overflow-y-auto max-h-60" style={{ background: CARD, borderColor: BORDER }}>
            {suggestions.map((s: any) => (
              <button key={s.symbol} onClick={() => { setSelectedSymbol(s.symbol); setSearch(""); setSuggestions([]); setTab("analysis"); }}
                className="w-full text-left px-3 py-2 text-[12px] hover:bg-[#F5F7FB] flex justify-between">
                <span className="font-semibold" style={{ color: TEXT }}>{s.symbol}</span>
                <span style={{ color: MUTED }} className="truncate ml-2">{s.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
