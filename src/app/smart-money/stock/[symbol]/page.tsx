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

  if (loading) return <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-6 text-center text-gray-400">Loading…</div>;
  if (err) return <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-6 text-center text-red-400">{err}</div>;
  if (!data) return null;

  const SIG_COLOR: Record<string,string> = { "Strong Positive":"text-emerald-400", Positive:"text-green-400", "Early Watch":"text-amber-400", Neutral:"text-gray-300", Negative:"text-red-400", Unavailable:"text-gray-500" };

  return (
    <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[18px] font-bold">{data.symbol}</h1>
          <p className="text-[11px] text-gray-400">Smart Money Stock Detail · as of {data.asOf ?? "—"}</p>
        </div>
        <Link href="/smart-money" className="px-3 py-1 rounded bg-gray-800 border border-gray-700 text-xs hover:bg-gray-700">← Scanner</Link>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[9px] uppercase text-gray-400">Signal</div>
          <div className={`text-[16px] font-bold ${SIG_COLOR[data.signal] ?? "text-gray-300"}`}>{data.signal}</div>
        </div>
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[9px] uppercase text-gray-400">Confidence</div>
          <div className="text-[16px] font-bold">{data.confidence}</div>
        </div>
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[9px] uppercase text-gray-400">Data Quality</div>
          <div className="text-[16px] font-bold">{data.dataQuality}</div>
        </div>
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[9px] uppercase text-gray-400">Broker Net Buy</div>
          <div className={`text-[16px] font-bold ${data.flow.brokerNetBuy >= 0 ? "text-emerald-400" : "text-red-400"}`}>{(data.flow.brokerNetBuy / 1e7).toFixed(2)} Cr</div>
        </div>
      </div>

      <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
        <div className="text-[11px] font-bold mb-2">Indicator Confirmation</div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-[11px]">
          <div><span className="text-gray-400">MFI:</span> <span className="font-bold">{data.indicators.mfi ?? "—"}</span></div>
          <div><span className="text-gray-400">OBV:</span> <span className="font-bold">{data.indicators.obv ?? "—"}</span></div>
          <div><span className="text-gray-400">A/D:</span> <span className="font-bold">{data.indicators.ad ?? "—"}</span></div>
          <div><span className="text-gray-400">VWAP:</span> <span className="font-bold">{data.indicators.vwap ?? "—"}</span></div>
          <div><span className="text-gray-400">RelVol:</span> <span className="font-bold">{data.indicators.relVol ?? "—"}</span></div>
        </div>
      </div>

      <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
        <div className="text-[11px] font-bold mb-2">Flow (Estimated Pressure)</div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] mb-2">
          <div><span className="text-gray-400">Buy Value:</span> <span className="text-emerald-400 font-bold">{(data.flow.buyValue / 1e7).toFixed(2)} Cr</span></div>
          <div><span className="text-gray-400">Sell Value:</span> <span className="text-red-400 font-bold">{(data.flow.sellValue / 1e7).toFixed(2)} Cr</span></div>
          <div><span className="text-gray-400">Buy Qty:</span> <span className="font-bold">{data.flow.buyQty}</span></div>
          <div><span className="text-gray-400">Sell Qty:</span> <span className="font-bold">{data.flow.sellQty}</span></div>
        </div>
        <div className="flex h-3 overflow-hidden rounded-full bg-gray-800">
          <div className="bg-emerald-500" style={{ width: `${data.flow.buyPressure ?? 50}%` }} />
          <div className="bg-red-500" style={{ width: `${data.flow.sellPressure ?? 50}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-gray-400">
          <span className="text-emerald-400">Buy {data.flow.buyPressure?.toFixed(0) ?? "—"}%</span>
          <span className="text-red-400">Sell {data.flow.sellPressure?.toFixed(0) ?? "—"}%</span>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[11px] font-bold mb-2">Top Buyer Brokers</div>
          {data.topBuyers.length === 0 && <div className="text-[10px] text-gray-400">None</div>}
          {data.topBuyers.map((b) => (
            <div key={b.broker} className="flex justify-between text-[10px] mb-1">
              <Link href={`/smart-money/broker/${encodeURIComponent(b.broker)}`} className="text-blue-400 hover:underline">Broker {b.broker}</Link>
              <span className="text-emerald-400">{(b.amount / 1e7).toFixed(2)} Cr</span>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[11px] font-bold mb-2">Top Seller Brokers</div>
          {data.topSellers.length === 0 && <div className="text-[10px] text-gray-400">None</div>}
          {data.topSellers.map((b) => (
            <div key={b.broker} className="flex justify-between text-[10px] mb-1">
              <Link href={`/smart-money/broker/${encodeURIComponent(b.broker)}`} className="text-blue-400 hover:underline">Broker {b.broker}</Link>
              <span className="text-red-400">{(b.amount / 1e7).toFixed(2)} Cr</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}