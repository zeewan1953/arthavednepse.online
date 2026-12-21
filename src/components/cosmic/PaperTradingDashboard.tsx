"use client";
import { useEffect, useState } from "react";

type Plan = {
  trade_uid: string;
  symbol: string;
  position_type?: string;
  lifecycle_status: string;
  entry_price: number;
  entry_zone_low: number | null;
  entry_zone_high: number | null;
  stop_loss_initial: number;
  stop_loss_current: number;
  target1: number | null;
  target2: number | null;
  target3: number | null;
  rr_t1?: number | null;
  rr_t2?: number | null;
  rr_t3?: number | null;
  selected_target?: number | null;
  selected_target_rr?: number | null;
  position_size: number;
  risk_amount: number;
  activated_at: number | null;
  activated_price: number | null;
  data_timestamp: number | null;
  created_at: number;
  updated_at: number;
};

const ACTIVE = ["WATCHLIST", "SETUP_FORMING", "BUY_CANDIDATE", "ACTIVE", "TARGET 1 HIT", "TARGET 2 HIT"];
const COMPLETED = ["TARGET 3 HIT", "STOP LOSS HIT", "INVALIDATED", "CLOSED", "EXPIRED", "AMBIGUOUS"];

function rr(p: Plan) {
  const risk = p.entry_price - p.stop_loss_initial;
  const reward = (p.target1 ?? p.entry_price) - p.entry_price;
  if (risk <= 0) return "—";
  return (reward / risk).toFixed(2);
}

function statusColor(s: string) {
  if (s === "ACTIVE" || s === "BUY CANDIDATE") return "text-emerald-400";
  if (s.includes("TARGET")) return "text-sky-400";
  if (s === "STOP LOSS HIT" || s === "INVALIDATED") return "text-red-400";
  if (s === "CLOSED" || s === "EXPIRED") return "text-white/40";
  return "text-amber-400";
}

export default function PaperTradingDashboard() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [btRuns, setBtRuns] = useState<any[]>([]);
  const [btLoading, setBtLoading] = useState(false);
  const [btMetrics, setBtMetrics] = useState<any>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const loadBt = () => {
    fetch("/api/backtest/results").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setBtRuns(d.runs ?? []); }).catch(() => {});
  };
  const runBt = () => {
    setBtLoading(true);
    fetch("/api/backtest/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("backtest failed"))))
      .then((d) => { setBtMetrics(d.metrics); loadBt(); })
      .catch(() => {})
      .finally(() => setBtLoading(false));
  };
  useEffect(() => { loadBt(); }, []);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch("/api/trade-plan/all")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("fetch failed"))))
      .then((d) => { if (alive) setPlans(d?.plans ?? []); })
      .catch(() => { if (alive) setError("Failed to load plans"); })
      .finally(() => { if (alive) setLoading(false); });
    const id = setInterval(() => {
      fetch("/api/trade-plan/all").then((r) => (r.ok ? r.json() : null)).then((d) => { if (alive && d) setPlans(d?.plans ?? []); }).catch(() => {});
    }, 30000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const active = plans.filter((p) => ACTIVE.includes(p.lifecycle_status));
  const completed = plans.filter((p) => COMPLETED.includes(p.lifecycle_status));
  const pending = plans.filter((p) => p.lifecycle_status === "WATCHLIST" || p.lifecycle_status === "SETUP_FORMING");

  if (loading) return <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-white/50">Loading plans…</div>;
  if (error) return <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-red-400">{error}</div>;

  const renderPlan = (p: Plan) => (
    <li key={p.trade_uid} className="rounded-lg border border-white/10 bg-white/5 p-2 space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-white/90">{p.symbol}</span>
        <span className={`text-[10px] font-bold ${statusColor(p.lifecycle_status)}`}>{p.lifecycle_status}</span>
      </div>
      <div className="text-[10px] text-white/60">Entry {p.entry_price} · Zone {p.entry_zone_low ?? "—"}–{p.entry_zone_high ?? "—"}</div>
      <div className="text-[10px] text-white/60">Position: {p.position_type ?? "LONG"} POSITION · SL {p.stop_loss_current} · T1 {p.target1 ?? "—"} · T2 {p.target2 ?? "—"} · T3 {p.target3 ?? "—"}</div>
      <div className="text-[10px] text-white/60">Qty {p.position_size} · Risk {p.risk_amount} · T1 R/R {p.rr_t1 ?? rr(p)} · T2 R/R {p.rr_t2 ?? "—"} · T3 R/R {p.rr_t3 ?? "—"}</div>
      <div className="text-[10px] text-white/60">Selected Target {p.selected_target ?? "—"} · Selected R/R {p.selected_target_rr ?? "—"}</div>
      <div className="text-[9px] text-white/40">Signal: Mercury+Venus · Status: {p.activated_at ? "Activated" : "Pending"} · Updated {new Date(p.updated_at).toLocaleTimeString()}</div>
    </li>
  );

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-white/90">Paper Trading Dashboard</span>
        <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80">{plans.length} plans</span>
      </div>
      {plans.length === 0 && <div className="text-white/50">No paper trade plans yet</div>}

      {active.length > 0 && (
        <div className="mb-2">
          <div className="mb-1 text-[10px] font-bold text-white/70">Active ({active.length})</div>
          <ul className="space-y-2">{(isMobile && !expanded.active ? active.slice(0, 5) : active).map(renderPlan)}</ul>
          {isMobile && active.length > 5 && !expanded.active && (
            <button onClick={() => setExpanded((e) => ({ ...e, active: true }))} className="mt-2 w-full rounded bg-white/10 px-2 py-1 text-[10px] text-white/80">See more ({active.length - 5} more)</button>
          )}
        </div>
      )}
      {pending.length > 0 && (
        <div className="mb-2">
          <div className="mb-1 text-[10px] font-bold text-white/70">Pending ({pending.length})</div>
          <ul className="space-y-2">{(isMobile && !expanded.pending ? pending.slice(0, 5) : pending).map(renderPlan)}</ul>
          {isMobile && pending.length > 5 && !expanded.pending && (
            <button onClick={() => setExpanded((e) => ({ ...e, pending: true }))} className="mt-2 w-full rounded bg-white/10 px-2 py-1 text-[10px] text-white/80">See more ({pending.length - 5} more)</button>
          )}
        </div>
      )}
      {completed.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-bold text-white/70">Completed ({completed.length})</div>
          <ul className="space-y-2">{(isMobile && !expanded.completed ? completed.slice(0, 5) : completed).map(renderPlan)}</ul>
          {isMobile && completed.length > 5 && !expanded.completed && (
            <button onClick={() => setExpanded((e) => ({ ...e, completed: true }))} className="mt-2 w-full rounded bg-white/10 px-2 py-1 text-[10px] text-white/80">See more ({completed.length - 5} more)</button>
          )}
        </div>
      )}
      {/* Backtest + Accuracy */}
      <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold text-white/90">Backtest & Accuracy</span>
          <button onClick={runBt} disabled={btLoading} className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/80 disabled:opacity-50">
            {btLoading ? "Running…" : "Run Backtest"}
          </button>
        </div>
        {btMetrics && (
          <div className="mb-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Trades</div><div className="font-bold text-white/90">{btMetrics.totalTrades}</div></div>
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Win Rate</div><div className="font-bold text-white/90">{btMetrics.winRate}%</div></div>
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Profit Factor</div><div className="font-bold text-white/90">{btMetrics.profitFactor ?? "N/A"}</div></div>
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Net P&L</div><div className="font-bold text-white/90">{btMetrics.netPnl}</div></div>
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Expectancy</div><div className="font-bold text-white/90">{btMetrics.expectancy}</div></div>
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Max DD %</div><div className="font-bold text-white/90">{btMetrics.maxDrawdownPct}%</div></div>
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Avg R/R</div><div className="font-bold text-white/90">{btMetrics.avgRiskReward}</div></div>
            <div className="rounded bg-white/5 p-2"><div className="text-[9px] text-white/50">Wins/Losses</div><div className="font-bold text-white/90">{btMetrics.winningTrades}/{btMetrics.losingTrades}</div></div>
          </div>
        )}
        {btRuns.length > 0 && (
          <div className="text-[10px] text-white/60">
            {btRuns.length} backtest run(s). Latest: {btRuns[0]?.run_id} ({btRuns[0]?.trade_count} trades)
          </div>
        )}
        {btRuns.length === 0 && !btMetrics && <div className="text-white/50">No backtest data yet</div>}
      </div>
    </div>
  );
}
