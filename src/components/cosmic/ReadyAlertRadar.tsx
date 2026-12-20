"use client";
import { useEffect, useState } from "react";

type Factor = { smcOrderBlock: number; liquiditySweep: number; volumeSurge: number; priceAction: number; fvgMitigation: number };
type Alert = {
  state: "SCANNING" | "APPROACHING_ZONE" | "READY_ALERT" | "CONFIRMED_SIGNAL" | "INVALIDATED";
  price: number;
  zoneKind?: string;
  distancePct: number;
  score: number;
  factors: Factor;
  triggerPrice?: number;
  invalidationPrice?: number;
  leadTimeBars?: number | null;
};

type Resp = { symbol: string; alert: Alert | null; daily: { winRate: number; pf: number; n: number; gate: string }; intraday: { winRate: number; pf: number; n: number; gate: string } };

export default function ReadyAlertRadar({ symbol }: { symbol: string }) {
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/mercury/ready-alert?symbol=${encodeURIComponent(symbol)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) setData(d); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [symbol]);

  const alert = data?.alert;
  const stateColor = alert?.state === "READY_ALERT" ? "text-amber-400" : alert?.state === "CONFIRMED_SIGNAL" ? "text-emerald-400" : "text-white/60";

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white/90">Ready Alert Radar — {symbol}</span>
        <span className={`rounded px-2 py-0.5 text-[10px] ${stateColor} bg-white/10`}>{alert?.state ?? "SCANNING"}</span>
      </div>
      {loading && <div className="text-white/50">Loading…</div>}
      {!loading && !alert && <div className="text-white/50">No active ready alert</div>}
      {alert && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div>Price: <span className="text-white">{alert.price}</span></div>
            <div>Distance: <span className="text-white">{alert.distancePct.toFixed(2)}%</span></div>
            <div>Trigger: <span className="text-white">{alert.triggerPrice ?? "n/a"}</span></div>
            <div>Invalidation: <span className="text-white">{alert.invalidationPrice ?? "n/a"}</span></div>
            <div>Score: <span className="text-white">{alert.score}/100</span></div>
            <div>Lead time: <span className="text-white">{alert.leadTimeBars ?? "n/a"} bars</span></div>
          </div>
          <div className="flex flex-wrap gap-1">
            {Object.entries(alert.factors).map(([k, v]) => (
              <span key={k} className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">
                {k}: {Math.round((v as number) * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-2 text-[10px]">
        <div>
          <div className="text-white/60">Daily</div>
          <div className="text-white/80">WR {data?.daily.winRate ?? 0}% · PF {data?.daily.pf ?? 0} · n={data?.daily.n ?? 0}/30</div>
          <div className="text-white/50">{data?.daily.gate ?? "KEEP_BLOCKED"}</div>
        </div>
        <div>
          <div className="text-white/60">Intraday</div>
          <div className="text-white/80">WR {data?.intraday.winRate ?? 0}% · PF {data?.intraday.pf ?? 0} · n={data?.intraday.n ?? 0}/30</div>
          <div className="text-white/50">{data?.intraday.gate ?? "KEEP_BLOCKED"}</div>
        </div>
      </div>
    </div>
  );
}
