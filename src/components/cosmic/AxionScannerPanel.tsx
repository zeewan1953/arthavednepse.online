"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

export default function AxionScannerPanel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const run = () => {
    setLoading(true);
    fetch("/api/axion/scan")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("scan failed"))))
      .then((d) => setData(d))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  };

  useEffect(() => { run(); const timer=setInterval(run,300000); return ()=>clearInterval(timer); }, []);

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white/90">ARTHAVED NEPSE v2 Scanner</span>
        <Link href="/scanner" className="text-[10px] text-cyan-300 hover:underline">Open full →</Link>
      </div>
      {loading && !data && <div className="text-white/50">Scanning…</div>}
      {data && (
        <div className="space-y-1 text-white/70">
          <div>Regime: <span className="text-white">{data.regime?.type ?? "—"}</span></div>
          <div>Universe: {data.universeSize} · Published setups: {data.top20?.length ?? 0}</div>
          {!data.validation?.passed && <div className="text-amber-300">Historical validation has not passed.</div>}
          <div>Excluded: {data.excluded?.length ?? 0}</div>
        </div>
      )}
      <button onClick={run} disabled={loading} className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80 disabled:opacity-50">
        {loading ? "Scanning…" : "Re-scan"}
      </button>
    </div>
  );
}