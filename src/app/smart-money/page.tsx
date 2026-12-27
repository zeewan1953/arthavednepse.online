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

const BG = "#EAF3FC", CARD = "#FFFFFF", NAVY = "#173858", BLUE = "#2878C7", LIGHT = "#D9EBFC", BORDER = "#DCE7F2", MUTED = "#647C91", GREEN = "#07864C", RED = "#C52F43";

function buyScore(r: ScannerRow): number {
  let s = 0;
  if (r.mfi != null) { if (r.mfi >= 70) s += 30; else if (r.mfi >= 55) s += 15; else if (r.mfi <= 30) s -= 30; else if (r.mfi <= 45) s -= 15; }
  if (r.ad != null && r.ad > 0) s += 15;
  if (r.relVol != null && r.relVol > 1.2) s += 15;
  if (r.vwap != null && r.vwap > 0) {
    // price above vwap -> buying pressure
  }
  return s;
}
function sellScore(r: ScannerRow): number { return -buyScore(r); }

export default function SmartMoneyPage() {
  const [status, setStatus] = useState<Status>(null);
  const [scanner, setScanner] = useState<ScannerPayload | null>(null);
  const [sector, setSector] = useState<SectorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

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

  const topBuy = useMemo(() => {
    if (!scanner) return [];
    return [...scanner.stocks]
      .map((r) => ({ r, score: buyScore(r) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }, [scanner]);
  const topSell = useMemo(() => {
    if (!scanner) return [];
    return [...scanner.stocks]
      .map((r) => ({ r, score: sellScore(r) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }, [scanner]);

  const totalTurnover = useMemo(() => (sector?.sectors ?? []).reduce((s, r) => s + (r.turnover || 0), 0), [sector]);

  return (
    <div className="min-h-screen" style={{ background: BG }}>
      <div className="border-b px-4 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: BORDER, background: CARD }}>
        <div>
          <h1 className="text-[18px] font-bold" style={{ color: NAVY }}>SMART MONEY INTELLIGENCE</h1>
          <p className="text-[11px]" style={{ color: MUTED }}>NEPAL STOCK EXCHANGE — NEPSE · Sector turnover & estimated pressure</p>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="px-2 py-1 rounded border" style={{ borderColor: BORDER, background: LIGHT }}>
            Status: <span style={{ color: status?.connectionState === "live" ? GREEN : "#b45309" }}>{status?.connectionState ?? "—"}</span>
          </span>
          <span className="px-2 py-1 rounded border" style={{ borderColor: BORDER, background: LIGHT }}>
            Last: {status?.lastLiveEvent ? new Date(status.lastLiveEvent).toLocaleString() : "—"}
          </span>
          <button onClick={load} className="px-3 py-1 rounded text-white font-semibold" style={{ background: BLUE }}>Refresh</button>
        </div>
      </div>

      {loading && !scanner && <div className="py-12 text-center" style={{ color: MUTED }}>Loading…</div>}
      {err && <div className="py-6 text-center" style={{ color: RED }}>{err}</div>}

      {scanner && (
        <div className="p-4 space-y-4">
          {/* Market overview */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "Total sector turnover", value: totalTurnover.toFixed(2) + " (raw)" },
              { label: "Active sectors", value: (sector?.sectors?.length ?? 0).toString() },
              { label: "Scanned stocks", value: scanner.scanned + " / " + scanner.totalEligible },
              { label: "Data as of", value: scanner.asOf ?? "—" },
            ].map((k) => (
              <div key={k.label} className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
                <div className="text-[9px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>{k.label}</div>
                <div className="text-[14px] font-bold" style={{ color: NAVY }}>{k.value}</div>
              </div>
            ))}
          </div>

          {/* Methodology note */}
          <div className="rounded-lg border p-3 text-[11px]" style={{ background: CARD, borderColor: BORDER, color: MUTED }}>
            <span className="font-bold" style={{ color: NAVY }}>Methodology: </span>
            Sector turnover is the sum of actual traded contract amounts per sector. NEPSE floorsheet does not expose buyer/seller sector identity, so true sector-to-sector capital transfers are <b>not computable</b> and are not shown. Buying/selling pressure scores are <b>estimated</b> from MFI, A/D line, and relative volume. They are not actual money transferred.
          </div>

          {/* Sector turnover ranking */}
          {sector && (
            <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Sector Turnover Ranking</div>
              <div className="space-y-1.5">
                {(sector.sectors ?? []).map((s) => {
                  const maxT = Math.max(...(sector.sectors ?? []).map((x) => x.turnover), 1);
                  return (
                    <div key={s.sector} className="flex items-center gap-2">
                      <span className="w-20 sm:w-32 text-[10px] truncate" style={{ color: NAVY }}>{s.sector}</span>
                      <div className="flex-1 min-w-0 h-2 rounded-full overflow-hidden" style={{ background: LIGHT }}>
                        <div className="h-full rounded-full" style={{ width: `${(s.turnover / maxT) * 100}%`, background: BLUE }} />
                      </div>
                      <span className="w-14 sm:w-20 text-right text-[9px] tabular-nums" style={{ color: MUTED }}>{s.turnover.toFixed(0)}</span>
                      <span className="w-12 sm:w-16 text-right text-[9px]" style={{ color: MUTED }}>{s.advancing}↑{s.declining}↓</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 text-[10px]" style={{ color: MUTED }}>
                {sector.note}
              </div>
            </div>
          )}

          {/* Top 5 Buying Pressure */}
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[11px] font-bold mb-2" style={{ color: GREEN }}>Top 5 Buying Pressure (estimated)</div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead><tr style={{ borderBottom: `1px solid ${BORDER}` }}>
                  <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>Rank</th>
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
                      <td className="px-2 py-1.5 font-semibold">
                        <Link href={`/smart-money/stock/${encodeURIComponent(r.symbol)}`} style={{ color: BLUE }}>{r.symbol}</Link>
                      </td>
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

          {/* Top 5 Selling Pressure */}
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[11px] font-bold mb-2" style={{ color: RED }}>Top 5 Selling Pressure (estimated)</div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead><tr style={{ borderBottom: `1px solid ${BORDER}` }}>
                  <th className="px-2 py-1.5 text-left" style={{ color: MUTED }}>Rank</th>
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
                      <td className="px-2 py-1.5 font-semibold">
                        <Link href={`/smart-money/stock/${encodeURIComponent(r.symbol)}`} style={{ color: BLUE }}>{r.symbol}</Link>
                      </td>
                      <td className="px-2 py-1.5" style={{ color: MUTED }}>{r.sector ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.mfi != null ? r.mfi.toFixed(1) : "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.relVol != null ? r.relVol.toFixed(2) : "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-bold" style={{ color: RED }}>{-score}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Data quality */}
          <div className="rounded-lg border p-3 text-[10px]" style={{ background: CARD, borderColor: BORDER, color: MUTED }}>
            <span className="font-bold" style={{ color: NAVY }}>Data quality: </span>
            DB {status?.db ?? "—"} · Provider {status?.dataProvider ?? "—"} · Trades {status?.historicalCoverage?.totalTrades ?? 0} · Symbols {status?.historicalCoverage?.distinctSymbols ?? 0} · Sector-to-sector transfers: <b>unavailable</b> (no buyer/seller sector attribution in NEPSE data).
          </div>
        </div>
      )}
    </div>
  );
}
