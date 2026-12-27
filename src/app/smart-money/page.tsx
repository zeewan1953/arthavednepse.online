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
type SectorRow = { sector: string; turnover: number; stocks: number; trades: number; advancing: number; declining: number; unchanged: number; netActivity: null; buyValue: null; sellValue: null };
type SectorPayload = { s: string; asOf: string | null; sectors: SectorRow[]; sectorTransferAvailable: boolean; note: string };

const BG = "#0B1220", CARD = "#111A2B", NAVY = "#EAF0F8", BLUE = "#3478F6", SOFT = "#1A2740", BORDER = "#1F2D45", MUTED = "#8491A5", GREEN = "#16A477", RED = "#E45B65", AMBER = "#E5A52B";

function buyScore(r: ScannerRow): number {
  let s = 0;
  if (r.mfi != null) { if (r.mfi >= 70) s += 30; else if (r.mfi >= 55) s += 15; else if (r.mfi <= 30) s -= 30; else if (r.mfi <= 45) s -= 15; }
  if (r.ad != null && r.ad > 0) s += 15;
  if (r.relVol != null && r.relVol > 1.2) s += 15;
  if (r.buyPressure != null && r.buyPressure > 55) s += 10;
  return s;
}

export default function SmartMoneyPage() {
  const [status, setStatus] = useState<Status>(null);
  const [scanner, setScanner] = useState<ScannerPayload | null>(null);
  const [sector, setSector] = useState<SectorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [signalFilter, setSignalFilter] = useState("All");
  const [sectorFilter, setSectorFilter] = useState("All");
  const [sortKey, setSortKey] = useState("confidence");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const load = async () => {
    setLoading(true); setErr(null);
    try {
      const [s, sc, se] = await Promise.all([
        fetch("/api/smart-money/status").then((r) => r.json()),
        fetch("/api/smart-money/scanner").then((r) => r.json()),
        fetch("/api/smart-money/sector").then((r) => r.json()),
      ]);
      setStatus(s); setScanner(sc); setSector(se);
    } catch (e) { setErr((e as Error)?.message ?? "Failed"); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const sectors = useMemo(() => Array.from(new Set((scanner?.stocks ?? []).map(s => s.sector).filter(Boolean))) as string[], [scanner]);
  const filteredStocks = useMemo(() => {
    let rows = scanner?.stocks ?? [];
    if (q) rows = rows.filter(r => r.symbol.toLowerCase().includes(q.toLowerCase()) || (r.name ?? "").toLowerCase().includes(q.toLowerCase()));
    if (signalFilter !== "All") rows = rows.filter(r => r.signal === signalFilter);
    if (sectorFilter !== "All") rows = rows.filter(r => r.sector === sectorFilter);
    const dir = sortDir === "asc" ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const av = (a as any)[sortKey]; const bv = (b as any)[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string") return av.localeCompare(bv) * dir;
      return ((av as number) - (bv as number)) * dir;
    });
    return rows;
  }, [scanner, q, signalFilter, sectorFilter, sortKey, sortDir]);

  const topBuy = useMemo(() => {
    if (!scanner) return [];
    return [...scanner.stocks].map((r) => ({ r, score: buyScore(r) })).sort((a, b) => b.score - a.score).slice(0, 5);
  }, [scanner]);
  const topSell = useMemo(() => {
    if (!scanner) return [];
    return [...scanner.stocks].map((r) => ({ r, score: buyScore(r) })).sort((a, b) => a.score - b.score).slice(0, 5);
  }, [scanner]);

  const totalTurnover = useMemo(() => (sector?.sectors ?? []).reduce((s, r) => s + (r.turnover || 0), 0), [sector]);
  const totalTrades = useMemo(() => (sector?.sectors ?? []).reduce((s, r) => s + (r.trades || 0), 0), [sector]);
  const totalStocks = useMemo(() => (sector?.sectors ?? []).reduce((s, r) => s + (r.stocks || 0), 0), [sector]);

  const counts = scanner?.counts ?? {};

  return (
    <div className="min-h-screen" style={{ background: BG, color: NAVY }}>
      <div className="border-b px-4 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: BORDER, background: CARD }}>
        <div>
          <h1 className="text-[18px] font-bold">SMART MONEY INTELLIGENCE</h1>
          <p className="text-[11px]" style={{ color: MUTED }}>NEPAL STOCK EXCHANGE — NEPSE · Sector turnover & estimated pressure</p>
        </div>
        <div className="flex items-center gap-2 text-[11px] flex-wrap">
          <span className="px-2 py-1 rounded border" style={{ borderColor: BORDER, background: SOFT }}>
            Status: <span style={{ color: status?.connectionState === "live" ? GREEN : AMBER }}>{status?.connectionState ?? "—"}</span>
          </span>
          <span className="px-2 py-1 rounded border" style={{ borderColor: BORDER, background: SOFT }}>
            Last: {status?.lastLiveEvent ? new Date(status.lastLiveEvent).toLocaleString() : (scanner?.asOf ?? "—")}
          </span>
          <button onClick={load} className="px-3 py-1 rounded text-white font-semibold" style={{ background: BLUE }}>Refresh</button>
        </div>
      </div>

      {loading && !scanner && <div className="py-12 text-center" style={{ color: MUTED }}>Loading…</div>}
      {err && <div className="py-6 text-center" style={{ color: RED }}>{err}</div>}

      {scanner && (
        <div className="p-4 space-y-4">
          {/* KPI cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {[
              { label: "Total turnover", value: totalTurnover.toFixed(0), color: BLUE },
              { label: "Sectors", value: (sector?.sectors?.length ?? 0).toString(), color: NAVY },
              { label: "Stocks in sectors", value: totalStocks.toString(), color: NAVY },
              { label: "Trades", value: totalTrades.toString(), color: MUTED },
              { label: "Scanned", value: `${scanner.scanned}/${scanner.totalEligible}`, color: NAVY },
              { label: "Strong Positive", value: (counts.strongPositive ?? 0).toString(), color: GREEN },
              { label: "Positive", value: (counts.positive ?? 0).toString(), color: GREEN },
              { label: "Negative", value: (counts.negative ?? 0).toString(), color: RED },
            ].map(k => (
              <div key={k.label} className="rounded-lg border p-2 text-center" style={{ background: CARD, borderColor: BORDER }}>
                <div className="text-[9px]" style={{ color: MUTED }}>{k.label}</div>
                <div className="text-[14px] font-bold" style={{ color: k.color }}>{k.value}</div>
              </div>
            ))}
          </div>

          {/* Methodology note */}
          <div className="rounded-lg border p-3 text-[11px]" style={{ background: CARD, borderColor: BORDER, color: MUTED }}>
            <span className="font-bold" style={{ color: NAVY }}>Methodology: </span>
            Sector turnover is the sum of actual traded contract amounts per sector. NEPSE floorsheet does not expose buyer/seller sector identity, so true sector-to-sector capital transfers are <b>not computable</b> and are not shown. Buying/selling pressure scores are <b>estimated</b> from MFI, A/D line, and relative volume. They are not actual money transferred. Missing data is shown as "—", never as zero.
          </div>

          {/* Sector turnover ranking */}
          {sector && (
            <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Sector Turnover Ranking · {sector.asOf ?? "—"}</div>
              <div className="space-y-1.5">
                {(sector.sectors ?? []).map((s) => {
                  const maxT = Math.max(...(sector.sectors ?? []).map((x) => x.turnover), 1);
                  return (
                    <div key={s.sector} className="flex items-center gap-2">
                      <span className="w-24 sm:w-36 text-[10px] truncate" style={{ color: NAVY }}>{s.sector}</span>
                      <div className="flex-1 min-w-0 h-2 rounded-full overflow-hidden" style={{ background: SOFT }}>
                        <div className="h-full rounded-full" style={{ width: `${(s.turnover / maxT) * 100}%`, background: BLUE }} />
                      </div>
                      <span className="w-16 sm:w-20 text-right text-[9px] tabular-nums" style={{ color: MUTED }}>{s.turnover.toFixed(0)}</span>
                      <span className="w-12 sm:w-16 text-right text-[9px]" style={{ color: MUTED }}>{s.advancing}↑{s.declining}↓</span>
                      <span className="w-10 text-right text-[9px]" style={{ color: MUTED }}>{s.stocks}st</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 text-[10px]" style={{ color: MUTED }}>{sector.note}</div>
            </div>
          )}

          {/* HD Flow Bar Chart */}
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Capital Flow Bars · Top 12 by turnover pressure</div>
            <div className="space-y-1.5">
              {[...filteredStocks]
                .sort((a, b) => (b.buyValue + b.sellValue) - (a.buyValue + a.sellValue))
                .slice(0, 12)
                .map((r) => {
                  const total = r.buyValue + r.sellValue || 1;
                  const buyPct = (r.buyValue / total) * 100;
                  const sellPct = (r.sellValue / total) * 100;
                  return (
                    <div key={r.symbol} className="flex items-center gap-2">
                      <span className="w-14 text-[10px] font-semibold" style={{ color: NAVY }}>{r.symbol}</span>
                      <div className="flex-1 min-w-0 flex h-3 rounded overflow-hidden" style={{ background: SOFT }}>
                        <div className="h-full transition-all duration-700 ease-out" style={{ width: `${buyPct}%`, background: "#0B7A4B" }} />
                        <div className="h-full transition-all duration-700 ease-out" style={{ width: `${sellPct}%`, background: "#9B1C2A" }} />
                      </div>
                      <span className="w-10 text-right text-[9px] tabular-nums" style={{ color: GREEN }}>{buyPct.toFixed(0)}%</span>
                      <span className="w-10 text-right text-[9px] tabular-nums" style={{ color: RED }}>{sellPct.toFixed(0)}%</span>
                    </div>
                  );
                })}
            </div>
            <div className="mt-2 flex items-center gap-3 text-[9px]" style={{ color: MUTED }}>
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-2 rounded" style={{ background: "#0B7A4B" }} /> Buy (deep green)</span>
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-2 rounded" style={{ background: "#9B1C2A" }} /> Sell (deep red)</span>
            </div>
          </div>

          {/* Top 5 Buying / Selling pressure */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[11px] font-bold mb-2" style={{ color: GREEN }}>Top 5 Buying Pressure (estimated)</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead><tr style={{ borderBottom: `1px solid ${BORDER}` }}>
                    <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>#</th>
                    <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>Symbol</th>
                    <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>Sector</th>
                    <th className="px-2 py-1.5 text-right" style={{ color: MUTED }}>MFI</th>
                    <th className="px-2 py-1.5 text-right" style={{ color: MUTED }}>RelVol</th>
                    <th className="px-2 py-1.5 text-right" style={{ color: MUTED }}>Score</th>
                  </tr></thead>
                  <tbody>
                    {topBuy.map(({ r, score }, i) => (
                      <tr key={r.symbol} style={{ borderBottom: `1px solid ${BORDER}` }}>
                        <td className="px-2 py-1.5 font-bold" style={{ color: NAVY }}>{i + 1}</td>
                        <td className="px-2 py-1.5 font-semibold"><Link href={`/smart-money/stock/${encodeURIComponent(r.symbol)}`} style={{ color: BLUE }}>{r.symbol}</Link></td>
                        <td className="px-2 py-1.5" style={{ color: MUTED }}>{r.sector ?? "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.mfi != null ? r.mfi.toFixed(1) : "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.relVol != null ? r.relVol.toFixed(2) : "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums font-bold" style={{ color: GREEN }}>{score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[11px] font-bold mb-2" style={{ color: RED }}>Top 5 Selling Pressure (estimated)</div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead><tr style={{ borderBottom: `1px solid ${BORDER}` }}>
                    <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>#</th>
                    <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>Symbol</th>
                    <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>Sector</th>
                    <th className="px-2 py-1.5 text-right" style={{ color: MUTED }}>MFI</th>
                    <th className="px-2 py-1.5 text-right" style={{ color: MUTED }}>RelVol</th>
                    <th className="px-2 py-1.5 text-right" style={{ color: MUTED }}>Score</th>
                  </tr></thead>
                  <tbody>
                    {topSell.map(({ r, score }, i) => (
                      <tr key={r.symbol} style={{ borderBottom: `1px solid ${BORDER}` }}>
                        <td className="px-2 py-1.5 font-bold" style={{ color: NAVY }}>{i + 1}</td>
                        <td className="px-2 py-1.5 font-semibold"><Link href={`/smart-money/stock/${encodeURIComponent(r.symbol)}`} style={{ color: BLUE }}>{r.symbol}</Link></td>
                        <td className="px-2 py-1.5" style={{ color: MUTED }}>{r.sector ?? "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.mfi != null ? r.mfi.toFixed(1) : "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{r.relVol != null ? r.relVol.toFixed(2) : "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums font-bold" style={{ color: RED }}>{score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* All stocks intelligence table */}
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-[11px] font-bold" style={{ color: NAVY }}>Stock Intelligence · {filteredStocks.length} stocks</div>
              <div className="flex flex-wrap items-center gap-2">
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search symbol/name" className="px-2 py-1 rounded border text-[10px]" style={{ borderColor: BORDER, background: SOFT, color: NAVY }} />
                <select value={signalFilter} onChange={e => setSignalFilter(e.target.value)} className="px-2 py-1 rounded border text-[10px]" style={{ borderColor: BORDER, background: SOFT, color: NAVY }}>
                  <option>All</option><option>Strong Positive</option><option>Positive</option><option>Early Watch</option><option>Neutral</option><option>Negative</option><option>Unavailable</option>
                </select>
                <select value={sectorFilter} onChange={e => setSectorFilter(e.target.value)} className="px-2 py-1 rounded border text-[10px]" style={{ borderColor: BORDER, background: SOFT, color: NAVY }}>
                  <option>All</option>{sectors.map(s => <option key={s}>{s}</option>)}
                </select>
                <select value={sortKey} onChange={e => setSortKey(e.target.value)} className="px-2 py-1 rounded border text-[10px]" style={{ borderColor: BORDER, background: SOFT, color: NAVY }}>
                  <option value="confidence">Confidence</option><option value="symbol">Symbol</option><option value="mfi">MFI</option><option value="relVol">RelVol</option><option value="buyValue">BuyValue</option><option value="sellValue">SellValue</option><option value="signal">Signal</option>
                </select>
                <button onClick={() => setSortDir(d => d === "asc" ? "desc" : "asc")} className="px-2 py-1 rounded border text-[10px]" style={{ borderColor: BORDER, background: SOFT, color: NAVY }}>{sortDir === "asc" ? "↑" : "↓"}</button>
              </div>
            </div>
            <div className="overflow-auto" style={{ maxHeight: 460 }}>
              <table className="w-full text-[10px]">
                <thead>
                  <tr style={{ background: SOFT }}>
                    {["Symbol","Sector","MFI","OBV","A/D","VWAP","RelVol","BuyValue","SellValue","Signal","Conf","Quality"].map(h => (
                      <th key={h} className="px-2 py-1 text-left font-semibold" style={{ color: MUTED }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredStocks.map(r => (
                    <tr key={r.symbol} style={{ borderTop: `1px solid ${BORDER}` }} className="hover:bg-blue-900/20">
                      <td className="px-2 py-1 font-semibold"><Link href={`/smart-money/stock/${encodeURIComponent(r.symbol)}`} style={{ color: BLUE }}>{r.symbol}</Link></td>
                      <td className="px-2 py-1" style={{ color: MUTED }}>{r.sector ?? "—"}</td>
                      <td className="px-2 py-1 tabular-nums">{r.mfi != null ? r.mfi.toFixed(1) : "—"}</td>
                      <td className="px-2 py-1 tabular-nums">{r.obv != null ? r.obv : "—"}</td>
                      <td className="px-2 py-1 tabular-nums">{r.ad != null ? r.ad : "—"}</td>
                      <td className="px-2 py-1 tabular-nums">{r.vwap != null ? r.vwap.toFixed(2) : "—"}</td>
                      <td className="px-2 py-1 tabular-nums">{r.relVol != null ? r.relVol.toFixed(2) : "—"}</td>
                      <td className="px-2 py-1 tabular-nums">{r.buyValue.toFixed(0)}</td>
                      <td className="px-2 py-1 tabular-nums">{r.sellValue.toFixed(0)}</td>
                      <td className="px-2 py-1" style={{ color: r.signal === "Strong Positive" || r.signal === "Positive" ? GREEN : r.signal === "Negative" ? RED : MUTED }}>{r.signal}</td>
                      <td className="px-2 py-1 tabular-nums">{r.confidence}</td>
                      <td className="px-2 py-1" style={{ color: MUTED }}>{r.dataQuality}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Capital rotation note */}
          <div className="rounded-lg border p-3 text-[11px]" style={{ background: CARD, borderColor: BORDER, color: MUTED }}>
            <span className="font-bold" style={{ color: NAVY }}>Capital Rotation: </span>
            Sector-to-sector and stock-to-stock capital transfers are <b>not computable</b> from available NEPSE data (no buyer/seller sector attribution). Observed flow relationships are labeled as "Potential Capital Rotation" / "Inferred Rotation Signal" only. Do not treat turnover as net capital inflow.
          </div>

          {/* Data quality */}
          <div className="rounded-lg border p-3 text-[10px]" style={{ background: CARD, borderColor: BORDER, color: MUTED }}>
            <span className="font-bold" style={{ color: NAVY }}>Data quality: </span>
            DB {status?.db ?? "—"} · Provider {status?.dataProvider ?? "—"} · Trades {status?.historicalCoverage?.totalTrades ?? 0} · Symbols {status?.historicalCoverage?.distinctSymbols ?? 0} · Sector-to-sector transfers: <b>unavailable</b>.
          </div>
        </div>
      )}
    </div>
  );
}
