"use client";
import { useEffect, useState, use } from "react";
import Link from "next/link";

type Payload = {
  s: string; symbol: string; asOf: string | null;
  indicators: { mfi: number | null; obv: number | null; ad: number | null; vwap: number | null; relVol: number | null };
  flow: { buyValue: number; sellValue: number; buyQty: number; sellQty: number; brokerNetBuy: number; buyPressure: number | null; sellPressure: number | null };
  signal: string; confidence: number; dataQuality: string; lastUpdated: string | null;
  topBuyers: { broker: string; amount: number; qty: number }[];
  topSellers: { broker: string; amount: number; qty: number }[];
};

const BG = "#F8FAFC", CARD = "#FFFFFF", SOFT = "#F1F5F9", BORDER = "#E2E8F0", NAVY = "#12345A", MUTED = "#7188A3", BLUE = "#216BD0", GREEN = "#087443", RED = "#B42332", AMBER = "#D18B20";

export default function SmartMoneyStockDetail({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = use(params);
  const sym = decodeURIComponent(symbol);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true); setErr(null);
    fetch(`/api/smart-money/stock/${encodeURIComponent(sym)}`)
      .then((r) => r.json())
      .then((j) => { if (!alive) return; if (j.s === "error") throw new Error(j.error); setData(j); })
      .catch((e) => { if (alive) setErr((e as Error)?.message ?? "Failed"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [sym]);

  if (loading) return <div className="min-h-screen p-6 text-center" style={{ background: BG, color: MUTED }}>Loading…</div>;
  if (err) return <div className="min-h-screen p-6 text-center" style={{ background: BG, color: RED }}>{err}</div>;
  if (!data) return null;

  const sigColor = data.signal === "Strong Positive" || data.signal === "Positive" ? GREEN : data.signal === "Negative" ? RED : data.signal === "Early Watch" ? AMBER : MUTED;

  return (
    <div className="min-h-screen p-4 space-y-4" style={{ background: BG, color: NAVY }}>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-[18px] font-bold" style={{ color: NAVY }}>{data.symbol}</h1>
          <p className="text-[11px]" style={{ color: MUTED }}>Smart Money Stock Detail · as of {data.asOf ?? "—"}</p>
        </div>
        <Link href="/smart-money" className="px-3 py-1 rounded border text-xs font-semibold" style={{ borderColor: BORDER, background: SOFT, color: NAVY }}>← Scanner</Link>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "Signal", value: data.signal, color: sigColor },
          { label: "Confidence", value: data.confidence, color: NAVY },
          { label: "Data Quality", value: data.dataQuality, color: MUTED },
          { label: "Broker Net Buy", value: (data.flow.brokerNetBuy / 1e7).toFixed(2) + " Cr", color: data.flow.brokerNetBuy >= 0 ? GREEN : RED },
        ].map(k => (
          <div key={k.label} className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[9px] uppercase" style={{ color: MUTED }}>{k.label}</div>
            <div className="text-[16px] font-bold" style={{ color: k.color }}>{k.value}</div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
        <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Indicator Confirmation</div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-[11px]">
          {[
            { label: "MFI", value: data.indicators.mfi },
            { label: "OBV", value: data.indicators.obv },
            { label: "A/D", value: data.indicators.ad },
            { label: "VWAP", value: data.indicators.vwap },
            { label: "RelVol", value: data.indicators.relVol },
          ].map(i => (
            <div key={i.label} className="rounded border p-2" style={{ background: SOFT, borderColor: BORDER }}>
              <span style={{ color: MUTED }}>{i.label}: </span>
              <span className="font-bold" style={{ color: NAVY }}>{i.value != null ? (typeof i.value === "number" ? i.value.toFixed(2) : i.value) : "—"}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
        <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Flow (Estimated Pressure)</div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] mb-2">
          <div><span style={{ color: MUTED }}>Buy Value:</span> <span style={{ color: GREEN, fontWeight: 700 }}>{(data.flow.buyValue / 1e7).toFixed(2)} Cr</span></div>
          <div><span style={{ color: MUTED }}>Sell Value:</span> <span style={{ color: RED, fontWeight: 700 }}>{(data.flow.sellValue / 1e7).toFixed(2)} Cr</span></div>
          <div><span style={{ color: MUTED }}>Buy Qty:</span> <span style={{ color: NAVY, fontWeight: 700 }}>{data.flow.buyQty}</span></div>
          <div><span style={{ color: MUTED }}>Sell Qty:</span> <span style={{ color: NAVY, fontWeight: 700 }}>{data.flow.sellQty}</span></div>
        </div>
        <div className="flex h-3 overflow-hidden rounded-full" style={{ background: SOFT }}>
          <div style={{ width: `${data.flow.buyPressure ?? 50}%`, background: GREEN }} />
          <div style={{ width: `${data.flow.sellPressure ?? 50}%`, background: RED }} />
        </div>
        <div className="mt-1 flex justify-between text-[10px]">
          <span style={{ color: GREEN }}>Buy {data.flow.buyPressure?.toFixed(0) ?? "—"}%</span>
          <span style={{ color: RED }}>Sell {data.flow.sellPressure?.toFixed(0) ?? "—"}%</span>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-2" style={{ color: GREEN }}>Top Buyer Brokers</div>
          {data.topBuyers.length === 0 && <div className="text-[10px]" style={{ color: MUTED }}>None</div>}
          {data.topBuyers.map((b) => (
            <div key={b.broker} className="flex justify-between text-[10px] mb-1">
              <Link href={`/smart-money/broker/${encodeURIComponent(b.broker)}`} style={{ color: BLUE }} className="hover:underline">Broker {b.broker}</Link>
              <span style={{ color: GREEN }}>{(b.amount / 1e7).toFixed(2)} Cr</span>
            </div>
          ))}
        </div>
        <div className="rounded-lg border p-3" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-2" style={{ color: RED }}>Top Seller Brokers</div>
          {data.topSellers.length === 0 && <div className="text-[10px]" style={{ color: MUTED }}>None</div>}
          {data.topSellers.map((b) => (
            <div key={b.broker} className="flex justify-between text-[10px] mb-1">
              <Link href={`/smart-money/broker/${encodeURIComponent(b.broker)}`} style={{ color: BLUE }} className="hover:underline">Broker {b.broker}</Link>
              <span style={{ color: RED }}>{(b.amount / 1e7).toFixed(2)} Cr</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}