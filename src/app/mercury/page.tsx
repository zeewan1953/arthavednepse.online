"use client";
import { useEffect, useState } from "react";

type Row = {
  symbol: string; sector: string; ltp: number | null; changePct: number | null;
  detected: number; total: number; activeSignals: string[]; readiness: number;
  gate: string; status: string;
};

export default function MercuryEnginePage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setErr(null);
    fetch("/api/mercury/scan-all")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("scan failed"))))
      .then((d) => setRows(d.rows ?? []))
      .catch((e) => setErr(e?.message ?? "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">MERCURY Engine</h1>
        <button onClick={load} disabled={loading} className="rounded bg-white/10 px-3 py-1 text-xs text-white/80 disabled:opacity-50">
          {loading ? "Scanning…" : "Re-scan"}
        </button>
      </div>
      {err && <div className="text-red-400 text-xs">{err}</div>}
      {loading && rows.length === 0 && <div className="text-white/50 text-xs">Scanning all symbols…</div>}
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-xs">
          <thead className="bg-white/5 text-white/70">
            <tr>
              <th className="p-2 text-left">Symbol</th>
              <th className="p-2 text-left">Sector</th>
              <th className="p-2 text-right">LTP</th>
              <th className="p-2 text-right">Change %</th>
              <th className="p-2 text-right">Detected</th>
              <th className="p-2 text-right">Readiness</th>
              <th className="p-2 text-left">Signals</th>
              <th className="p-2 text-left">Gate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.symbol} className="border-t border-white/10 hover:bg-white/5">
                <td className="p-2 font-semibold text-white">{r.symbol}</td>
                <td className="p-2 text-white/60">{r.sector}</td>
                <td className="p-2 text-right text-white/80">{r.ltp?.toFixed(2) ?? "—"}</td>
                <td className={`p-2 text-right ${ (r.changePct ?? 0) >= 0 ? "text-emerald-400" : "text-red-400" }`}>{r.changePct ?? "—"}</td>
                <td className="p-2 text-right text-white/80">{r.detected}/{r.total}</td>
                <td className="p-2 text-right text-white/80">{r.readiness}%</td>
                <td className="p-2 text-white/60">{r.activeSignals?.join(", ") || "—"}</td>
                <td className="p-2 text-white/60">{r.gate}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && rows.length === 0 && <div className="text-white/50 text-xs">No data</div>}
    </div>
  );
}