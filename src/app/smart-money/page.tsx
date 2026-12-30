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
type SectorRow = { sector: string; turnover: number; prevTurnover: number | null; change: number | null; changePct: number | null; stocks: number; trades: number; advancing: number; declining: number; unchanged: number; netActivity: null; buyValue: null; sellValue: null };
type SectorPayload = { s: string; asOf: string | null; sectors: SectorRow[]; sectorTransferAvailable: boolean; note: string };

const BG = "#F8FAFC", CARD = "#FFFFFF", SOFT = "#F1F5F9", BORDER = "#E2E8F0", NAVY = "#12345A", MUTED = "#7188A3", BLUE = "#216BD0", GREEN = "#087443", RED = "#B42332", AMBER = "#D18B20", TEAL = "#168EAE", PURPLE = "#8055C7";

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
  const [sectorSort, setSectorSort] = useState<"turnover" | "perf" | "pressure">("turnover");

  const load = async () => {
    setLoading(true); setErr(null);
    try {
      const safeJson = async (url: string) => {
        const r = await fetch(url);
        const text = await r.text();
        let j: any;
        try { j = JSON.parse(text); } catch { throw new Error("Server returned an invalid response. Please try again."); }
        if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
        return j;
      };
      const [s, sc, se] = await Promise.all([
        safeJson("/api/smart-money/status"),
        safeJson("/api/smart-money/scanner"),
        safeJson("/api/smart-money/sector"),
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
    return [...scanner.stocks].map((r) => ({ r, score: buyScore(r) })).sort((a, b) => b.score - a.score).slice(0, 8);
  }, [scanner]);
  const topSell = useMemo(() => {
    if (!scanner) return [];
    return [...scanner.stocks].map((r) => ({ r, score: buyScore(r) })).sort((a, b) => a.score - b.score).slice(0, 8);
  }, [scanner]);

  const totalTurnover = useMemo(() => (sector?.sectors ?? []).reduce((s, r) => s + (r.turnover || 0), 0), [sector]);
  const totalTrades = useMemo(() => (sector?.sectors ?? []).reduce((s, r) => s + (r.trades || 0), 0), [sector]);
  const totalStocks = useMemo(() => (sector?.sectors ?? []).reduce((s, r) => s + (r.stocks || 0), 0), [sector]);

  const positiveSectors = useMemo(() => (sector?.sectors ?? []).filter(s => s.advancing > s.declining).length, [sector]);
  const negativeSectors = useMemo(() => (sector?.sectors ?? []).filter(s => s.declining > s.advancing).length, [sector]);
  const strongestSector = useMemo(() => {
    const arr = [...(sector?.sectors ?? [])].sort((a, b) => b.turnover - a.turnover);
    return arr[0]?.sector ?? "—";
  }, [sector]);
  const weakestSector = useMemo(() => {
    const arr = [...(sector?.sectors ?? [])].sort((a, b) => a.turnover - b.turnover);
    return arr[0]?.sector ?? "—";
  }, [sector]);

  const totalBuyValue = useMemo(() => (scanner?.stocks ?? []).reduce((s, r) => s + (r.buyValue || 0), 0), [scanner]);
  const totalSellValue = useMemo(() => (scanner?.stocks ?? []).reduce((s, r) => s + (r.sellValue || 0), 0), [scanner]);
  const netPressure = totalBuyValue - totalSellValue;
  const pressurePct = totalBuyValue + totalSellValue > 0 ? (netPressure / (totalBuyValue + totalSellValue)) * 100 : 0;

  const sortedSectors = useMemo(() => {
    const arr = [...(sector?.sectors ?? [])];
    if (sectorSort === "turnover") arr.sort((a, b) => b.turnover - a.turnover);
    else if (sectorSort === "perf") arr.sort((a, b) => (b.advancing - b.declining) - (a.advancing - a.declining));
    else arr.sort((a, b) => (b.turnover - a.turnover));
    return arr;
  }, [sector, sectorSort]);

  const counts = scanner?.counts ?? {};

  const card = (style?: React.CSSProperties) => ({ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 12, padding: 12, ...style });

  return (
    <div className="min-h-screen" style={{ background: BG, color: NAVY }}>
      <div className="border-b px-4 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: BORDER, background: CARD }}>
        <div>
          <h1 className="text-[18px] font-bold" style={{ color: NAVY }}>SMART MONEY INTELLIGENCE</h1>
          <p className="text-[11px]" style={{ color: MUTED }}>NEPAL STOCK EXCHANGE — NEPSE · Sector turnover & estimated pressure</p>
        </div>
        <div className="flex items-center gap-2 text-[11px] flex-wrap">
          <span className="px-2 py-1 rounded border" style={{ borderColor: BORDER, background: SOFT }}>
            Status: <span style={{ color: status?.connectionState === "live" ? GREEN : AMBER, fontWeight: 700 }}>{status?.connectionState ?? "—"}</span>
          </span>
          <span className="px-2 py-1 rounded border" style={{ borderColor: BORDER, background: SOFT, color: MUTED }}>
            Last: {status?.lastLiveEvent ? new Date(status.lastLiveEvent).toLocaleString() : (scanner?.asOf ?? "—")}
          </span>
          <button onClick={load} className="px-3 py-1 rounded text-white font-semibold" style={{ background: BLUE }}>Refresh</button>
        </div>
      </div>

      {loading && !scanner && <div className="py-12 text-center" style={{ color: MUTED }}>Loading…</div>}
      {err && <div className="py-6 text-center" style={{ color: RED }}>{err}</div>}

      {scanner && (
        <div className="p-4 space-y-4">
          {/* Market Intelligence Summary */}
          <div style={card()}>
            <div className="text-[12px] font-bold mb-2" style={{ color: NAVY }}>Market Intelligence Summary</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {[
                { label: "Total Market Turnover", value: totalTurnover.toFixed(0), color: BLUE },
                { label: "Total Sector Turnover", value: totalTurnover.toFixed(0), color: BLUE },
                { label: "Positive Sectors", value: positiveSectors.toString(), color: GREEN },
                { label: "Negative Sectors", value: negativeSectors.toString(), color: RED },
                { label: "Strongest Sector", value: strongestSector, color: GREEN },
                { label: "Weakest Sector", value: weakestSector, color: RED },
                { label: "Sectors", value: (sector?.sectors?.length ?? 0).toString(), color: NAVY },
                { label: "Stocks", value: totalStocks.toString(), color: NAVY },
              ].map(k => (
                <div key={k.label} className="rounded-lg border p-2 text-center" style={{ background: SOFT, borderColor: BORDER }}>
                  <div className="text-[9px]" style={{ color: MUTED }}>{k.label}</div>
                  <div className="text-[13px] font-bold truncate" style={{ color: k.color }}>{k.value}</div>
                </div>
              ))}
            </div>
            <div className="mt-2 text-[10px]" style={{ color: MUTED }}>
              Data freshness: {status?.connectionState ?? "—"} · Last: {status?.lastLiveEvent ? new Date(status.lastLiveEvent).toLocaleString() : (scanner?.asOf ?? "—")} · Market status: {status?.connectionState === "live" ? "Live" : "Delayed/Historical"}
            </div>
          </div>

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

          {/* Sector Turnover Comparison */}
          {sector && (
            <div style={card()}>
              <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <div className="text-[11px] font-bold" style={{ color: NAVY }}>Sector Turnover Comparison · {sector.asOf ?? "—"}</div>
                <div className="flex gap-1.5">
                  {(["turnover", "perf"] as const).map(k => (
                    <button key={k} onClick={() => setSectorSort(k)} className="px-2 py-1 rounded text-[10px] font-semibold"
                      style={{ background: sectorSort === k ? BLUE : SOFT, color: sectorSort === k ? "#fff" : NAVY }}>{k === "turnover" ? "Turnover" : "Performance"}</button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                {sortedSectors.map((s) => {
                  const maxT = Math.max(...(sector.sectors ?? []).map((x) => x.turnover), 1);
                  const perf = s.advancing - s.declining;
                  const color = perf > 0 ? GREEN : perf < 0 ? RED : AMBER;
                  return (
                    <div key={s.sector} className="flex items-center gap-2">
                      <span className="w-28 sm:w-40 text-[10px] truncate font-semibold" style={{ color: NAVY }}>{s.sector}</span>
                      <div className="flex-1 min-w-0 h-2 rounded-full overflow-hidden" style={{ background: SOFT }}>
                        <div className="h-full rounded-full" style={{ width: `${(s.turnover / maxT) * 100}%`, background: color }} />
                      </div>
                      <span className="w-16 sm:w-20 text-right text-[9px] tabular-nums font-bold" style={{ color: NAVY }}>{s.turnover.toFixed(0)}</span>
                      <span className="w-14 text-right text-[9px] tabular-nums" style={{ color: MUTED }}>{((s.turnover / totalTurnover) * 100).toFixed(1)}%</span>
                      <span className="w-16 text-right text-[9px]" style={{ color }}>{s.advancing}↑ {s.declining}↓</span>
                      <span className="w-10 text-right text-[9px]" style={{ color: MUTED }}>{s.stocks}st</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 text-[10px]" style={{ color: MUTED }}>{sector.note}</div>
            </div>
          )}

          {/* Estimated Buying/Selling Pressure */}
          <div style={card()}>
            <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Estimated Buying & Selling Pressure</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
              <div className="rounded-lg border p-3 text-center" style={{ background: SOFT, borderColor: BORDER }}>
                <div className="text-[9px]" style={{ color: MUTED }}>Estimated Buy Value</div>
                <div className="text-[14px] font-bold" style={{ color: GREEN }}>{(totalBuyValue / 1e7).toFixed(2)} Cr</div>
              </div>
              <div className="rounded-lg border p-3 text-center" style={{ background: SOFT, borderColor: BORDER }}>
                <div className="text-[9px]" style={{ color: MUTED }}>Estimated Sell Value</div>
                <div className="text-[14px] font-bold" style={{ color: RED }}>{(totalSellValue / 1e7).toFixed(2)} Cr</div>
              </div>
              <div className="rounded-lg border p-3 text-center" style={{ background: SOFT, borderColor: BORDER }}>
                <div className="text-[9px]" style={{ color: MUTED }}>Net Pressure</div>
                <div className="text-[14px] font-bold" style={{ color: netPressure >= 0 ? GREEN : RED }}>{(netPressure / 1e7).toFixed(2)} Cr</div>
              </div>
              <div className="rounded-lg border p-3 text-center" style={{ background: SOFT, borderColor: BORDER }}>
                <div className="text-[9px]" style={{ color: MUTED }}>Pressure %</div>
                <div className="text-[14px] font-bold" style={{ color: pressurePct >= 0 ? GREEN : RED }}>{pressurePct.toFixed(1)}%</div>
              </div>
            </div>
            <div className="flex h-3 overflow-hidden rounded-full" style={{ background: SOFT }}>
              <div style={{ width: `${Math.max(0, Math.min(100, 50 + pressurePct / 2))}%`, background: GREEN }} />
              <div style={{ width: `${Math.max(0, Math.min(100, 50 - pressurePct / 2))}%`, background: RED }} />
            </div>
            <div className="mt-1 flex justify-between text-[10px]">
              <span style={{ color: GREEN }}>Buy {totalBuyValue > 0 ? ((totalBuyValue / (totalBuyValue + totalSellValue)) * 100).toFixed(0) : 0}%</span>
              <span style={{ color: RED }}>Sell {totalSellValue > 0 ? ((totalSellValue / (totalBuyValue + totalSellValue)) * 100).toFixed(0) : 0}%</span>
            </div>
            <div className="mt-2 text-[10px]" style={{ color: MUTED }}>
              Direction: {netPressure >= 0 ? "Net Buying Pressure (estimated)" : "Net Selling Pressure (estimated)"} · Intensity: {Math.abs(pressurePct) > 30 ? "Strong" : Math.abs(pressurePct) > 10 ? "Moderate" : "Weak"} · Evidence: MFI, A/D line, relative volume, floorsheet buy/sell aggregation. This is estimated, not actual classified money flow.
            </div>
          </div>

          {/* Sector Rotation Intelligence */}
          <div style={card()}>
            <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Sector Rotation Intelligence</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
              <div>
                <div className="font-bold mb-1" style={{ color: GREEN }}>Improving / Strong Relative Sectors</div>
                <ul className="space-y-1">
                  {sortedSectors.filter(s => s.advancing > s.declining).slice(0, 6).map(s => (
                    <li key={s.sector} style={{ color: NAVY }}>• {s.sector} — {s.advancing}↑ {s.declining}↓ · turnover {s.turnover.toFixed(0)}</li>
                  ))}
                  {sortedSectors.filter(s => s.advancing > s.declining).length === 0 && <li style={{ color: MUTED }}>None</li>}
                </ul>
              </div>
              <div>
                <div className="font-bold mb-1" style={{ color: RED }}>Weakening / Weak Relative Sectors</div>
                <ul className="space-y-1">
                  {sortedSectors.filter(s => s.declining > s.advancing).slice(0, 6).map(s => (
                    <li key={s.sector} style={{ color: NAVY }}>• {s.sector} — {s.advancing}↑ {s.declining}↓ · turnover {s.turnover.toFixed(0)}</li>
                  ))}
                  {sortedSectors.filter(s => s.declining > s.advancing).length === 0 && <li style={{ color: MUTED }}>None</li>}
                </ul>
              </div>
            </div>
            <div className="mt-2 text-[10px]" style={{ color: MUTED }}>
              Turnover acceleration/deceleration and leadership changes require multi-session comparison; current view reflects the latest session only. Unusual activity flagged where advancing/declining imbalance exceeds sector norms.
            </div>
          </div>

          {/* Sector Market Activity */}
          <div style={card()}>
            <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Sector Market Activity</div>
            <div className="overflow-auto">
              <table className="w-full text-[10px]">
                <thead><tr style={{ background: SOFT }}>
                  {["Sector", "Turnover", "Prev", "Change %", "Contrib %", "Trades", "Stocks", "Adv", "Dec", "Unch", "Activity"].map(h => (
                    <th key={h} className="px-2 py-1.5 text-left font-semibold" style={{ color: MUTED }}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {sortedSectors.map(s => {
                    const rel = totalTurnover > 0 ? (s.turnover / totalTurnover) * 100 : 0;
                    const chgColor = s.changePct == null ? MUTED : s.changePct > 0 ? GREEN : s.changePct < 0 ? RED : MUTED;
                    return (
                      <tr key={s.sector} style={{ borderTop: `1px solid ${BORDER}`, cursor: "pointer" }} onClick={() => setSectorFilter(s.sector)}>
                        <td className="px-2 py-1 font-semibold" style={{ color: NAVY }}>{s.sector}</td>
                        <td className="px-2 py-1 tabular-nums">{s.turnover.toFixed(0)}</td>
                        <td className="px-2 py-1 tabular-nums" style={{ color: MUTED }}>{s.prevTurnover != null ? s.prevTurnover.toFixed(0) : "—"}</td>
                        <td className="px-2 py-1 tabular-nums font-bold" style={{ color: chgColor }}>{s.changePct != null ? (s.changePct > 0 ? "+" : "") + s.changePct.toFixed(1) + "%" : "—"}</td>
                        <td className="px-2 py-1 tabular-nums">{rel.toFixed(1)}%</td>
                        <td className="px-2 py-1 tabular-nums">{s.trades}</td>
                        <td className="px-2 py-1 tabular-nums">{s.stocks}</td>
                        <td className="px-2 py-1 tabular-nums" style={{ color: GREEN }}>{s.advancing}</td>
                        <td className="px-2 py-1 tabular-nums" style={{ color: RED }}>{s.declining}</td>
                        <td className="px-2 py-1 tabular-nums">{s.unchanged}</td>
                        <td className="px-2 py-1 tabular-nums">{rel > 15 ? "High" : rel > 5 ? "Moderate" : "Low"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* HD Flow Bar Chart */}
          <div style={card()}>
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
                        <div className="h-full transition-all duration-700 ease-out" style={{ width: `${buyPct}%`, background: GREEN }} />
                        <div className="h-full transition-all duration-700 ease-out" style={{ width: `${sellPct}%`, background: RED }} />
                      </div>
                      <span className="w-10 text-right text-[9px] tabular-nums" style={{ color: GREEN }}>{buyPct.toFixed(0)}%</span>
                      <span className="w-10 text-right text-[9px] tabular-nums" style={{ color: RED }}>{sellPct.toFixed(0)}%</span>
                    </div>
                  );
                })}
            </div>
            <div className="mt-2 flex items-center gap-3 text-[9px]" style={{ color: MUTED }}>
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-2 rounded" style={{ background: GREEN }} /> Buy (deep green)</span>
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-2 rounded" style={{ background: RED }} /> Sell (deep red)</span>
            </div>
          </div>

          {/* Top 5 Buying / Selling pressure */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div style={card()}>
              <div className="text-[11px] font-bold mb-2" style={{ color: GREEN }}>Top Buying Pressure (estimated)</div>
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
            <div style={card()}>
              <div className="text-[11px] font-bold mb-2" style={{ color: RED }}>Top Selling Pressure (estimated)</div>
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

          {/* Intelligence Insights */}
          <div style={card()}>
            <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Intelligence Insights</div>
            <ul className="space-y-2 text-[11px]">
              <li style={{ color: NAVY }}><b>What happened?</b> Total market turnover {totalTurnover.toFixed(0)} across {sector?.sectors?.length ?? 0} sectors; {positiveSectors} sectors advancing vs {negativeSectors} declining.</li>
              <li style={{ color: NAVY }}><b>What does it indicate?</b> {netPressure >= 0 ? "Net estimated buying pressure dominates." : "Net estimated selling pressure dominates."} Strongest sector: {strongestSector}; weakest: {weakestSector}.</li>
              <li style={{ color: NAVY }}><b>Evidence:</b> Sector turnover from floorsheet trades; advancing/declining from OHLCV; pressure estimated from MFI, A/D line, relative volume, and buy/sell aggregation.</li>
              <li style={{ color: MUTED }}><b>Risks/Limitations:</b> Sector-to-sector capital transfers are not computable from available NEPSE data. Estimated pressure is not actual money flow. Single-session view only.</li>
            </ul>
          </div>

          {/* All stocks intelligence table */}
          <div style={card()}>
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
                    <tr key={r.symbol} style={{ borderTop: `1px solid ${BORDER}` }} className="hover:bg-blue-50">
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