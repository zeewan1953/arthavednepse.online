"use client";
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import PriceActionChart from "@/components/price-action/PriceActionChart";

const ENGINES = [
  { id: "volatility", name: "Volatility & Contraction", color: "#2878C7" },
  { id: "orderbook", name: "Order Book Depth", color: "#087B60" },
  { id: "moneyflow", name: "Money Flow & Rotation", color: "#7952C8" },
  { id: "volume", name: "Volume Dynamics", color: "#13A6C2" },
  { id: "breadth", name: "Market Breadth", color: "#E69A35" },
];

const TIMEFRAMES = ["Daily", "Weekly", "Monthly"];
const BG = "#EAF2FB", CARD = "#FFFFFF", NAVY = "#173858", BLUE = "#2878C7", BORDER = "#DCE7F2", MUTED = "#647C91", GREEN = "#07864C", RED = "#C52F43";

type SectorRow = { sector: string; turnover: number; stocks: number; trades: number; advancing: number; declining: number; unchanged: number };

export default function DataAnalysisPage() {
  const [engine, setEngine] = useState("volatility");
  const [tf, setTf] = useState("Daily");
  const [symbol, setSymbol] = useState("NABIL");
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [sectorData, setSectorData] = useState<{ sectors: SectorRow[]; asOf: string | null } | null>(null);
  const [breadth, setBreadth] = useState<any>(null);

  useEffect(() => {
    if (!search.trim()) { setSuggestions([]); return; }
    const ctrl = new AbortController();
    fetch(`/api/stocks?q=${encodeURIComponent(search)}`, { signal: ctrl.signal, credentials: "include" })
      .then((r) => r.json())
      .then((j) => setSuggestions((j.data ?? []).slice(0, 8)))
      .catch(() => {});
    return () => ctrl.abort();
  }, [search]);

  useEffect(() => {
    fetch("/api/smart-money/sector", { credentials: "include" })
      .then((r) => r.json())
      .then((j) => setSectorData({ sectors: j.sectors ?? [], asOf: j.asOf }))
      .catch(() => {});
  }, []);

  // breadth from a scan of overview system
  useEffect(() => {
    fetch("/api/price-action/scan?system=overview&tf=Daily&limit=80", { credentials: "include" })
      .then((r) => r.json())
      .then((j) => setBreadth(j))
      .catch(() => {});
  }, []);

  const advancing = useMemo(() => {
    if (!breadth?.rows) return 0;
    return breadth.rows.filter((r: any) => /bull|buy/i.test(r.signal)).length;
  }, [breadth]);
  const declining = useMemo(() => {
    if (!breadth?.rows) return 0;
    return breadth.rows.filter((r: any) => /bear|sell/i.test(r.signal)).length;
  }, [breadth]);

  const totalTurnover = useMemo(() => (sectorData?.sectors ?? []).reduce((s, r) => s + (r.turnover || 0), 0), [sectorData]);

  return (
    <div className="min-h-screen" style={{ background: BG }}>
      {/* Command bar */}
      <div className="border-b px-3 py-2 flex flex-wrap items-center gap-2" style={{ borderColor: BORDER, background: CARD }}>
        <div className="flex items-center gap-2">
          <span className="text-[14px] font-bold" style={{ color: NAVY }}>DATA ANALYSIS</span>
          <span className="text-[10px] px-2 py-0.5 rounded" style={{ background: "#E4F6EC", color: GREEN }}>NEPSE</span>
        </div>
        <div className="relative flex-1 min-w-[180px]">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search stock / sector / index…"
            className="w-full h-8 px-2 text-[12px] rounded border"
            style={{ borderColor: BORDER, background: "#F3F7FC" }}
          />
          {suggestions.length > 0 && (
            <div className="absolute z-10 mt-1 w-full rounded border shadow-lg max-h-40 overflow-y-auto" style={{ background: CARD, borderColor: BORDER }}>
              {suggestions.map((s: any) => (
                <button key={s.symbol} onClick={() => { setSymbol(s.symbol); setSearch(""); setSuggestions([]); }}
                  className="w-full text-left px-2 py-1 text-[12px] hover:bg-[#F3F7FC] flex justify-between">
                  <span className="font-semibold" style={{ color: NAVY }}>{s.symbol}</span>
                  <span style={{ color: MUTED }} className="truncate ml-2">{s.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 rounded border p-0.5" style={{ borderColor: BORDER, background: "#F3F7FC" }}>
          {TIMEFRAMES.map((t) => (
            <button key={t} onClick={() => setTf(t)} className="px-2 py-1 text-[10px] font-semibold rounded"
              style={{ background: tf === t ? BLUE : "transparent", color: tf === t ? "#fff" : MUTED }}>{t}</button>
          ))}
        </div>
        <div className="text-[10px]" style={{ color: MUTED }}>
          Symbol: <span className="font-bold" style={{ color: NAVY }}>{symbol}</span>
        </div>
      </div>

      {/* Engine tabs */}
      <div className="px-3 py-2 flex gap-1 overflow-x-auto border-b" style={{ borderColor: BORDER, background: CARD }}>
        {ENGINES.map((e) => (
          <button key={e.id} onClick={() => setEngine(e.id)}
            className="px-3 py-1.5 text-[11px] font-semibold rounded whitespace-nowrap"
            style={{ background: engine === e.id ? e.color : "transparent", color: engine === e.id ? "#fff" : MUTED, border: `1px solid ${engine === e.id ? e.color : BORDER}` }}>
            {e.name}
          </button>
        ))}
      </div>

      <div className="p-3 space-y-3">
        {/* Market pulse */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { label: "Advancing", value: advancing, color: GREEN },
            { label: "Declining", value: declining, color: RED },
            { label: "Active sectors", value: sectorData?.sectors?.length ?? 0, color: BLUE },
            { label: "Sector turnover", value: totalTurnover.toFixed(0), color: "#7952C8" },
          ].map((k) => (
            <div key={k.label} className="rounded-lg border p-2" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[9px] font-bold uppercase" style={{ color: MUTED }}>{k.label}</div>
              <div className="text-[14px] font-bold" style={{ color: k.color }}>{k.value}</div>
            </div>
          ))}
        </div>

        {/* Engine workspace */}
        {engine === "volatility" && (
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[12px] font-bold mb-2" style={{ color: NAVY }}>Volatility & Contraction — {symbol}</div>
            <PriceActionChart symbol={symbol} tf={tf} height={360} system="volatility-range" />
            <div className="mt-2 text-[10px]" style={{ color: MUTED }}>
              NR4/NR7 and compression zones computed from actual OHLC history. Insufficient data shows no events.
            </div>
          </div>
        )}

        {engine === "orderbook" && (
          <div className="rounded-lg border p-6 text-center" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[14px] font-bold mb-2" style={{ color: NAVY }}>Order Book Depth</div>
            <div className="text-[11px]" style={{ color: MUTED }}>
              Order-book snapshots are not available in the current NEPSE data source. Bid/ask depth, cumulative liquidity, and spread cannot be shown. To enable this engine, connect an order-book data feed.
            </div>
          </div>
        )}

        {engine === "moneyflow" && (
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[12px] font-bold mb-2" style={{ color: NAVY }}>Money Flow & Rotation — Sector Turnover</div>
            <div className="space-y-1.5">
              {(sectorData?.sectors ?? []).map((s) => {
                const maxT = Math.max(...(sectorData?.sectors ?? []).map((x) => x.turnover), 1);
                return (
                  <div key={s.sector} className="flex items-center gap-2">
                    <span className="w-20 sm:w-32 text-[10px] truncate" style={{ color: NAVY }}>{s.sector}</span>
                    <div className="flex-1 min-w-0 h-2 rounded-full overflow-hidden" style={{ background: "#F3F7FC" }}>
                      <div className="h-full rounded-full" style={{ width: `${(s.turnover / maxT) * 100}%`, background: "#7952C8" }} />
                    </div>
                    <span className="w-12 sm:w-16 text-right text-[9px] tabular-nums" style={{ color: MUTED }}>{s.turnover.toFixed(0)}</span>
                    <span className="w-12 sm:w-14 text-right text-[9px]" style={{ color: MUTED }}>{s.advancing}↑{s.declining}↓</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 text-[10px]" style={{ color: MUTED }}>
              Sector-to-sector capital transfers are not computable from available NEPSE data. Turnover shown only.
            </div>
          </div>
        )}

        {engine === "volume" && (
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[12px] font-bold mb-2" style={{ color: NAVY }}>Volume Dynamics — {symbol}</div>
            <PriceActionChart symbol={symbol} tf={tf} height={360} system="volume-flow" />
            <div className="mt-2 text-[10px]" style={{ color: MUTED }}>
              Relative volume, volume spikes, and price-volume relationship from actual OHLCV data.
            </div>
          </div>
        )}

        {engine === "breadth" && (
          <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[12px] font-bold mb-2" style={{ color: NAVY }}>Market Breadth</div>
            <div className="grid grid-cols-3 gap-2 mb-3">
              <div className="rounded p-2 text-center" style={{ background: "#E4F6EC" }}>
                <div className="text-[9px]" style={{ color: MUTED }}>Advancing</div>
                <div className="text-[16px] font-bold" style={{ color: GREEN }}>{advancing}</div>
              </div>
              <div className="rounded p-2 text-center" style={{ background: "#FCEAEC" }}>
                <div className="text-[9px]" style={{ color: MUTED }}>Declining</div>
                <div className="text-[16px] font-bold" style={{ color: RED }}>{declining}</div>
              </div>
              <div className="rounded p-2 text-center" style={{ background: "#F3F7FC" }}>
                <div className="text-[9px]" style={{ color: MUTED }}>Unchanged</div>
                <div className="text-[16px] font-bold" style={{ color: MUTED }}>{(breadth?.rows?.length ?? 0) - advancing - declining}</div>
              </div>
            </div>
            <div className="text-[10px]" style={{ color: MUTED }}>
              Breadth computed from {breadth?.rows?.length ?? 0} eligible stocks on the latest scan.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
