"use client";
import { useEffect, useState } from "react";

type Scan = {
  totalStocks: number;
  stocksScanned: number;
  stocksPending: number;
  stocksFailed: number;
  mercurySignals: number;
  venusSignals: number;
  combinedConfirmed: number;
  lastScanTime: number;
  dataFresh: boolean;
  plansCreated: number;
};

export default function ScannerSummaryPanel() {
  const [data, setData] = useState<Scan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = () => {
    setLoading(true);
    setError(null);
    fetch("/api/scan/universe")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("scan failed"))))
      .then((d) => setData(d))
      .catch((e) => setError(e?.message ?? "error"))
      .finally(() => setLoading(false));
  };
  useEffect(() => { run(); }, []);
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-white/90">Full NEPSE Scanner</span>
        <button onClick={run} disabled={loading} className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80 disabled:opacity-50">
          {loading ? "Scanning…" : "Re-scan"}
        </button>
      </div>
      {error && <div className="text-red-400">{error}</div>}
      {loading && !data && <div className="text-white/50">Scanning full universe…</div>}
      {data && (
        <div className="space-y-1">
          <div className="text-white/70">Total NEPSE Stocks: {data.totalStocks}</div>
          <div className="text-white/70">Stocks Scanned: {data.stocksScanned}</div>
          <div className="text-white/70">Stocks Pending: {data.stocksPending}</div>
          <div className="text-white/70">Stocks Failed: {data.stocksFailed}</div>
          <div className="text-white/70">Mercury Signals Detected: {data.mercurySignals}</div>
          <div className="text-white/70">Venus Signals Detected: {data.venusSignals}</div>
          <div className="text-white/70">Combined Confirmed Signals: {data.combinedConfirmed}</div>
          <div className="text-white/70">Plans Created: {data.plansCreated}</div>
          <div className="text-white/70">Last Scan Time: {new Date(data.lastScanTime).toLocaleString()}</div>
          <div className="text-white/70">Data Freshness: {data.dataFresh ? "FRESH" : "STALE"}</div>
        </div>
      )}
    </div>
  );
}
