"use client";
import { useEffect, useState } from "react";

type Health = {
  dataFresh: boolean;
  quality: { stale?: boolean; sourceReliability?: number } | null;
  lastRun: { status: string; started_at: number; completed_at: number | null; trades_checked: number; events_created: number; error: string | null } | null;
  lock: { owner_run_id: string; lease_expires_at: number; heartbeat_at: number } | null;
  planCount: number;
  eventCount: number;
  checkedAt: number;
  atharvSnapshotTs: number | null;
  planValidation: { total: number; invalid: number; issues: string[] } | null;
  healthStatus: string;
};

export default function WorkerHealthPanel() {
  const [h, setH] = useState<Health | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/monitor/health").then((r) => (r.ok ? r.json() : null)).then((d) => { if (alive) setH(d); }).catch(() => {});
    load();
    const id = setInterval(load, 30000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  if (!h) return <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-white/50">Loading…</div>;
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-white/90">Worker Health</span>
        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">{h.healthStatus}</span>
      </div>
      <div className="space-y-1">
        <div className="text-white/70">Worker Status: {h.lastRun?.status ?? "none"}</div>
        <div className="text-white/70">Last Successful Run: {h.lastRun?.completed_at ? new Date(h.lastRun.completed_at).toLocaleString() : "—"}</div>
        <div className="text-white/70">Last Failed Run: {h.lastRun?.status === "failed" && h.lastRun?.completed_at ? new Date(h.lastRun.completed_at).toLocaleString() : "—"}</div>
        <div className="text-white/70">Last Heartbeat: {h.lock?.heartbeat_at ? new Date(h.lock.heartbeat_at).toLocaleString() : "—"}</div>
        <div className="text-white/70">Current Lock Owner: {h.lock?.owner_run_id ?? "—"}</div>
        <div className="text-white/70">Lease Expiry: {h.lock?.lease_expires_at ? new Date(h.lock.lease_expires_at).toLocaleString() : "—"}</div>
        <div className="text-white/70">Total Trades Checked: {h.lastRun?.trades_checked ?? 0}</div>
        <div className="text-white/70">Total Events Created: {h.lastRun?.events_created ?? 0} (events {h.eventCount})</div>
        <div className="text-white/70">Plans: {h.planCount}</div>
      </div>
      <div className="mt-2 border-t border-white/10 pt-2 space-y-1">
        <div className="text-[10px] font-bold text-white/70">Data Freshness</div>
        <div className="text-white/70">Atharv Snapshot: {h.atharvSnapshotTs ? new Date(h.atharvSnapshotTs).toLocaleString() : "—"}</div>
        <div className="text-white/70">Data Fresh: {h.dataFresh ? "YES" : "NO"}</div>
        <div className="text-white/70">Data Status: {(h as any).dataStatus ?? "—"}</div>
        <div className="text-white/70">Source Reliability: {h.quality?.sourceReliability ?? "—"}</div>
        <div className="text-white/70">Checked At: {new Date(h.checkedAt).toLocaleString()}</div>
      </div>
      <div className="mt-2 border-t border-white/10 pt-2 space-y-1">
        <div className="text-[10px] font-bold text-white/70">Plan Verification</div>
        <div className="text-white/70">Total: {h.planValidation?.total ?? 0} · Invalid: {h.planValidation?.invalid ?? 0}</div>
        {h.planValidation?.issues?.slice(0, 5).map((i, idx) => (
          <div key={idx} className="text-[9px] text-red-400">{i}</div>
        ))}
      </div>
    </div>
  );
}
