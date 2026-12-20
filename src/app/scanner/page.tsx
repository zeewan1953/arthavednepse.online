"use client";
import { useEffect, useState } from "react";

type Pick = {
  symbol: string; sector: string; score: { total: number }; setup: string;
  triggerPrice: number; stopPrice: number; target1: number; target2: number; reasons: string[];
};

export default function ScannerPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = (refresh = false) => {
    setLoading(true);
    setRefreshing(refresh);
    fetch(refresh ? "/api/axion/scan?refresh=1" : "/api/axion/scan")
      .then((r) => r.json())
      .then((d) => { setData(d); setLoading(false); setRefreshing(false); })
      .catch((e) => { setErr(String(e)); setLoading(false); setRefreshing(false); });
  };
  useEffect(() => { load(false); }, []);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold">AXION v2 Setup Scanner</h1>
          <button onClick={() => load(true)} disabled={loading} className="px-3 py-1 rounded bg-slate-800 text-slate-200 text-sm disabled:opacity-50">
            {refreshing ? "Updating…" : "Refresh"}
          </button>
          <span className="text-xs px-2 py-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">PAPER MODE</span>
        </div>
        {loading && <div className="text-slate-400">Loading scan…</div>}
        {err && <div className="text-red-400">{err}</div>}
        {data && (
          <>
            <div className="mb-4 text-sm text-slate-400">
              Regime: <span className="text-slate-100 font-semibold">{data.regime?.type}</span> · Universe {data.universeSize} · Excluded {data.excluded?.length} · Top {data.top20?.length}
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-sm">
                <thead className="bg-slate-900 text-slate-300">
                  <tr>
                    <th className="p-2 text-left">#</th>
                    <th className="p-2 text-left">Symbol</th>
                    <th className="p-2 text-left">Sector</th>
                    <th className="p-2 text-left">Setup</th>
                    <th className="p-2 text-right">Score</th>
                    <th className="p-2 text-right">Trigger</th>
                    <th className="p-2 text-right">Stop</th>
                    <th className="p-2 text-right">T1</th>
                    <th className="p-2 text-right">T2</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.top20 || []).map((p: Pick, i: number) => (
                    <tr key={p.symbol} className="border-t border-slate-800 hover:bg-slate-900/60">
                      <td className="p-2">{i + 1}</td>
                      <td className="p-2 font-semibold">{p.symbol}</td>
                      <td className="p-2 text-slate-400">{p.sector}</td>
                      <td className="p-2">{p.setup}</td>
                      <td className="p-2 text-right">{p.score?.total}</td>
                      <td className="p-2 text-right">{p.triggerPrice?.toFixed(2)}</td>
                      <td className="p-2 text-right text-red-300">{p.stopPrice?.toFixed(2)}</td>
                      <td className="p-2 text-right text-green-300">{p.target1?.toFixed(2)}</td>
                      <td className="p-2 text-right text-green-300">{p.target2?.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(!data.top20 || data.top20.length === 0) && (
              <div className="mt-4 text-slate-400">No picks this scan.</div>
            )}
          </>
        )}
      </div>
    </main>
  );
}