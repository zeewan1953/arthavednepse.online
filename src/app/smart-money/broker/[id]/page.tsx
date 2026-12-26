"use client";
import { useEffect, useState, use } from "react";
import Link from "next/link";

type Payload = {
  s: string; broker: string; asOf: string | null;
  totalBuyValue: number; totalSellValue: number; netValue: number;
  stocks: { symbol: string; buyValue: number; sellValue: number; netValue: number; buyQty: number; sellQty: number }[];
  history: { date: string; buyValue: number; sellValue: number; netValue: number }[];
};

export default function SmartMoneyBrokerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = use(params);
  const id = decodeURIComponent(rawId);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true); setErr(null);
    fetch(`/api/smart-money/broker/${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((j) => { if (!alive) return; if (j.s === "error") throw new Error(j.error); setData(j); })
      .catch((e) => { if (alive) setErr((e as Error)?.message ?? "Failed"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id]);

  if (loading) return <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-6 text-center text-gray-400">Loading…</div>;
  if (err) return <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-6 text-center text-red-400">{err}</div>;
  if (!data) return null;

  return (
    <div className="min-h-screen bg-[#0b0f17] text-gray-100 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[18px] font-bold">Broker {data.broker}</h1>
          <p className="text-[11px] text-gray-400">Smart Money Broker Detail · as of {data.asOf ?? "—"}</p>
        </div>
        <Link href="/smart-money" className="px-3 py-1 rounded bg-gray-800 border border-gray-700 text-xs hover:bg-gray-700">← Scanner</Link>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[9px] uppercase text-gray-400">Total Buy</div>
          <div className="text-[16px] font-bold text-emerald-400">{(data.totalBuyValue / 1e7).toFixed(2)} Cr</div>
        </div>
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[9px] uppercase text-gray-400">Total Sell</div>
          <div className="text-[16px] font-bold text-red-400">{(data.totalSellValue / 1e7).toFixed(2)} Cr</div>
        </div>
        <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
          <div className="text-[9px] uppercase text-gray-400">Net</div>
          <div className={`text-[16px] font-bold ${data.netValue >= 0 ? "text-emerald-400" : "text-red-400"}`}>{(data.netValue / 1e7).toFixed(2)} Cr</div>
        </div>
      </div>

      <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
        <div className="text-[11px] font-bold mb-2">Stock-wise Activity</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-gray-800 text-gray-400">
              <th className="px-2 py-1 text-left">Symbol</th>
              <th className="px-2 py-1 text-right">Buy</th>
              <th className="px-2 py-1 text-right">Sell</th>
              <th className="px-2 py-1 text-right">Net</th>
            </tr></thead>
            <tbody>
              {data.stocks.map((s) => (
                <tr key={s.symbol} className="border-b border-gray-800/50">
                  <td className="px-2 py-1"><Link href={`/smart-money/stock/${encodeURIComponent(s.symbol)}`} className="text-blue-400 hover:underline">{s.symbol}</Link></td>
                  <td className="px-2 py-1 text-right text-emerald-400">{(s.buyValue / 1e7).toFixed(2)}</td>
                  <td className="px-2 py-1 text-right text-red-400">{(s.sellValue / 1e7).toFixed(2)}</td>
                  <td className={`px-2 py-1 text-right ${s.netValue >= 0 ? "text-emerald-400" : "text-red-400"}`}>{(s.netValue / 1e7).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-lg border border-gray-800 bg-gray-900/60 p-3">
        <div className="text-[11px] font-bold mb-2">Recent Daily History</div>
        {data.history.map((h) => (
          <div key={h.date} className="flex justify-between text-[10px] mb-1">
            <span className="text-gray-400">{h.date}</span>
            <span className="text-emerald-400">{(h.buyValue / 1e7).toFixed(2)}</span>
            <span className="text-red-400">{(h.sellValue / 1e7).toFixed(2)}</span>
            <span className={h.netValue >= 0 ? "text-emerald-400" : "text-red-400"}>{(h.netValue / 1e7).toFixed(2)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}