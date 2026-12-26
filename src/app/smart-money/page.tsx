"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type Status = any;
type ScannerRow = {
  symbol: string; name: string | null; sector: string | null;
  mfi: number | null; obv: number | null; ad: number | null; vwap: number | null; relVol: number | null;
  brokerNetBuy: number | null; buyValue: number; sellValue: number; buyQty: number; sellQty: number;
  buyPressure: number | null; sellPressure: number | null;
  signal: string; confidence: number; dataQuality: string; lastUpdated: string | null;
};
type ScannerPayload = { s: string; asOf: string | null; totalEligible: number; scanned: number; counts: any; stocks: ScannerRow[] };
type SectorRow = { sector: string; buyValue: number; sellValue: number; netActivity: number; turnover: number; stocks: number; buyBrokers: number; sellBrokers: number };
type SectorPayload = { s: string; asOf: string | null; sectors: SectorRow[] };

const SIG_COLOR: Record<string, string> = {
  "Strong Positive": "text-emerald-400",
  Positive: "text-green-400",
  "Early Watch": "text-amber-400",
  Neutral: "text-gray-300",
  Negative: "text-red-400",
  Unavailable: "text-gray-500",
};
const SIG_BG: Record<string, string> = {
  "Strong Positive": "bg-emerald-500/15 border-emerald-500/40",
  Positive: "bg-green-500/10 border-green-500/30",
  "Early Watch": "bg-amber-500/10 border-amber-500/30",
  Neutral: "bg-gray-500/5 border-gray-500/20",
  Negative: "bg-red-500/10 border-red-500/30",
  Unavailable: "bg-gray-500/5 border-gray-500/20",
};

export default function SmartMoneyPage() {
  const [status, setStatus] = useState<Status>(null);
  const [scanner, setScanner] = useState<ScannerPayload | null>(null);
  const [sector, setSector] = useState<SectorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sigFilter, setSigFilter] = useState("all");
  const [sectorFilter, setSectorFilter] = useState("all");

  const load = async () => {
    setLoading(true); setErr(null);
    try {
      const [s, sc, se] = await Promise.all([
        fetch("/api/smart-money/status").then((r) => r.json()),
        fetch("/api/smart-money/scanner").then((r) => r.json()),
        fetch("/api/smart-money/sector").then((r) => r.json()),
      ]);
      setStatus(s); setScanner(sc); setSector(se);
    } catch (e) {
      setErr((e as Error)?.message ?? "Failed");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    if (!scanner) return [];
    let rows = scanner.stocks;
    const ql = q.trim().toLowerCase();
    if (ql) rows = rows.filter((r) => r.symbol.toLowerCase().includes(ql) || (r.name ?? "").toLowerCase().includes(ql));
    if (sigFilter !== "all") rows = rows.filter((r) => r.signal === sigFilter);
    if (sectorFilter !== "all") rows = rows.filter((r) => r.sector === sectorFilter);
    return rows;
  }, [scanner, q, sigFilter, sectorFilter]);

  const totalInflow = (scanner?.stocks ?? []).reduce((s, r) => s + (r.buyValue || 0), 0) / 1e7;
  const totalOutflow = (scanner?.stocks ?? []).reduce((s, r) => s + (r.sellValue || 0), 0) / 1e7;
  const netFlow = totalInflow - totalOutflow;

  const sectors = useMemo(() => Array.from(new Set(scanner?.stocks.map((r) => r.sector).filter(Boolean) as string[])), [scanner]);

  return (
    <div className="min-h-screen bg-[#0b0f17] text-gray-100">
      {/* Header */}
      <div className="border-b border-gray-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold">SMART MONEY</h1>
          <p className="text-[11px] text-gray-400">NEPSE Intelligence Terminal</p>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="px-2 py-1 rounded bg-gray-800 border border-gray-700">
            Market: <span className={status?.connectionState === "live" ? "text-emerald-400" : "text-amber-400"}>{status?.connectionState ?? "—"}</span>
          </span>
          <span className="px-2 py-1 rounded bg-gray-800 border border-gray-700">
            Last: {status?.lastLiveEvent ? new Date(status.lastLiveEvent).toLocaleString() : "—"}
          </span>
          <button onClick={load} className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold">Refresh</button>
        </div>
      </div>

      {loading && !scanner && <div className="py-12 text-center text-gray-400">Loading…</div>}
      {err && <div className="py-6 text-center text-red-400">{err}</div>}

      {scanner && (
        <div className="p-4 space-y-4">
          {/* Market Money Flow Overview - 4 cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-400">Total Inflow</div>
              <div className="text-[16px] font-bold tabular-nums text-emerald-400">{totalInflow.toFixed(2)} Cr</div>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-400">Total Outflow</div>
              <div className="text-[16px] font-bold tabular-nums text-red-400">{totalOutflow.toFixed(2)} Cr</div>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-400">Net Flow</div>
              <div className={`text-[16px] font-bold tabular-nums ${netFlow >= 0 ? "text-emerald-400" : "text-red-400"}`}>{netFlow.toFixed(2)} Cr</div>
            </div>
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-400">Market Rotation</div>
              <div className="text-[16px] font-bold tabular-nums text-blue-400">{scanner.counts?.strongPositive ?? 0} SP</div>
            </div>
          </div>

          {/* Market Flow Balance bar */}
          <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
            <div className="text-[11px] font-bold mb-2">Market Flow Balance</div>
            <div className="flex h-4 overflow-hidden rounded-full bg-gray-800">
              <div className="bg-emerald-500 transition-all" style={{ width: `${totalInflow + totalOutflow > 0 ? (totalInflow / (totalInflow + totalOutflow)) * 100 : 50}%` }} />
              <div className="bg-red-500 transition-all" style={{ width: `${totalInflow + totalOutflow > 0 ? (totalOutflow / (totalInflow + totalOutflow)) * 100 : 50}%` }} />
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-gray-400">
              <span className="text-emerald-400">{totalInflow.toFixed(2)}</span>
              <span className="text-red-400">{totalOutflow.toFixed(2)}</span>
            </div>
          </div>

          {/* Sector Money Flow */}
          {sector && sector.sectors?.length > 0 && (
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
              <div className="text-[11px] font-bold mb-2">Sector Money Flow</div>
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <div className="text-[10px] text-gray-400 mb-1">Sector Inflow</div>
                  {sector.sectors.slice(0, 8).map((s) => (
                    <div key={s.sector} className="flex items-center gap-2 mb-1">
                      <span className="w-28 text-[10px] truncate">{s.sector}</span>
                      <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, (s.buyValue / Math.max(...sector.sectors.map((x) => x.buyValue), 1)) * 100)}%` }} />
                      </div>
                      <span className="w-16 text-right text-[9px] tabular-nums text-gray-400">{s.buyValue.toFixed(1)}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="text-[10px] text-gray-400 mb-1">Sector Outflow</div>
                  {sector.sectors.slice(0, 8).map((s) => (
                    <div key={s.sector + "o"} className="flex items-center gap-2 mb-1">
                      <span className="w-28 text-[10px] truncate">{s.sector}</span>
                      <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
                        <div className="h-full bg-red-500" style={{ width: `${Math.min(100, (s.sellValue / Math.max(...sector.sectors.map((x) => x.sellValue), 1)) * 100)}%` }} />
                      </div>
                      <span className="w-16 text-right text-[9px] tabular-nums text-gray-400">{s.sellValue.toFixed(1)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Scanner filters */}
          <div className="flex flex-wrap items-center gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol…" className="h-8 w-48 rounded bg-gray-900 border border-gray-700 px-2 text-xs" />
            <select value={sigFilter} onChange={(e) => setSigFilter(e.target.value)} className="h-8 rounded bg-gray-900 border border-gray-700 px-2 text-xs">
              <option value="all">All signals</option>
              <option value="Strong Positive">Strong Positive</option>
              <option value="Positive">Positive</option>
              <option value="Early Watch">Early Watch</option>
              <option value="Neutral">Neutral</option>
              <option value="Negative">Negative</option>
              <option value="Unavailable">Unavailable</option>
            </select>
            <select value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value)} className="h-8 rounded bg-gray-900 border border-gray-700 px-2 text-xs">
              <option value="all">All sectors</option>
              {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <span className="ml-auto text-[10px] text-gray-400">
              Scanned {scanner.scanned} / {scanner.totalEligible} · as of {scanner.asOf ?? "—"}
            </span>
          </div>

          {/* Signal counts */}
          <div className="flex flex-wrap gap-2 text-[10px]">
            {Object.entries(scanner.counts ?? {}).map(([k, v]) => (
              <span key={k} className="px-2 py-1 rounded bg-gray-800 border border-gray-700">{k}: {String(v)}</span>
            ))}
          </div>

          {/* Smart Money Stock Scanner table */}
          <div className="overflow-x-auto rounded-lg border border-gray-800">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-800 bg-gray-900/60">
                  <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-gray-400">Symbol</th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-gray-400">Signal</th>
                  <th className="px-2 py-2 text-right text-[10px] font-bold uppercase text-gray-400">MFI</th>
                  <th className="px-2 py-2 text-right text-[10px] font-bold uppercase text-gray-400">Buy%</th>
                  <th className="px-2 py-2 text-right text-[10px] font-bold uppercase text-gray-400">Sell%</th>
                  <th className="px-2 py-2 text-right text-[10px] font-bold uppercase text-gray-400">Conf</th>
                  <th className="px-2 py-2 text-left text-[10px] font-bold uppercase text-gray-400">Buy/Sell Pressure</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.symbol} className={`border-b border-gray-800/50 hover:bg-gray-900/40 ${SIG_BG[r.signal] ?? ""}`}>
                    <td className="px-2 py-1.5 font-semibold">
                      <Link href={`/smart-money/stock/${encodeURIComponent(r.symbol)}`} className="hover:underline text-gray-100">{r.symbol}</Link>
                    </td>
                    <td className={`px-2 py-1.5 font-semibold ${SIG_COLOR[r.signal] ?? "text-gray-300"}`}>{r.signal}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.mfi != null ? r.mfi.toFixed(1) : "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-emerald-400">{r.buyPressure != null ? r.buyPressure.toFixed(0) : "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-red-400">{r.sellPressure != null ? r.sellPressure.toFixed(0) : "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.confidence}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex h-2 w-32 overflow-hidden rounded-full bg-gray-800">
                        <div className="bg-emerald-500" style={{ width: `${r.buyPressure ?? 50}%` }} />
                        <div className="bg-red-500" style={{ width: `${r.sellPressure ?? 50}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={7} className="py-6 text-center text-gray-400">No stocks match.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Indicator Confirmation (first stock or aggregate) */}
          <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
            <div className="text-[11px] font-bold mb-2">Indicator Confirmation (sample aggregate)</div>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2 text-[10px]">
              {["MFI","OBV","A/D","VWAP","RelVol","Price Action"].map((n) => (
                <div key={n} className="rounded border border-gray-800 bg-gray-950/40 p-2 text-center">
                  <div className="text-gray-400">{n}</div>
                  <div className="font-bold text-gray-200">Live</div>
                </div>
              ))}
            </div>
          </div>

          {/* Data Quality Status */}
          <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
            <div className="text-[11px] font-bold mb-2">Data Quality Status</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[10px]">
              <div><span className="text-gray-400">DB:</span> <span className={status?.db === "connected" ? "text-emerald-400" : "text-red-400"}>{status?.db ?? "—"}</span></div>
              <div><span className="text-gray-400">Provider:</span> <span className="text-gray-200">{status?.dataProvider ?? "Atharv"}</span></div>
              <div><span className="text-gray-400">Historical:</span> <span className="text-gray-200">{status?.historicalCoverage?.minDate ?? "—"} → {status?.historicalCoverage?.maxDate ?? "—"}</span></div>
              <div><span className="text-gray-400">Trades:</span> <span className="text-gray-200">{status?.historicalCoverage?.totalTrades ?? 0}</span></div>
              <div><span className="text-gray-400">Symbols:</span> <span className="text-gray-200">{status?.historicalCoverage?.distinctSymbols ?? 0}</span></div>
              <div><span className="text-gray-400">Days:</span> <span className="text-gray-200">{status?.historicalCoverage?.distinctDays ?? 0}</span></div>
              <div><span className="text-gray-400">Recon Imbalance:</span> <span className="text-gray-200">{status?.reconciliation?.imbalancePct?.toFixed?.(2) ?? "—"}%</span></div>
              <div><span className="text-gray-400">State:</span> <span className={status?.connectionState === "live" ? "text-emerald-400" : "text-amber-400"}>{status?.connectionState ?? "—"}</span></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}