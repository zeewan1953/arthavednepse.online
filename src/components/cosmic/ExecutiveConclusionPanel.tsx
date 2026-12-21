"use client";

const METRICS = {
  winRate: 40.68,
  feeAdjustedPf: 1.35,
  expectancy: 163.05,
  maxDd: 14.91,
  mcP95Dd: 10.26,
  sampleN: 59,
  status: "KEEP_BLOCKED" as "KEEP_BLOCKED" | "SHADOW_ONLY" | "PROMOTE_TO_PAPER_SHADOW",
};

export default function ExecutiveConclusionPanel() {
  const breakerActive = METRICS.maxDd >= 15;
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-white/90">Executive Conclusion</span>
        <span className="rounded bg-red-500/20 px-2 py-0.5 text-[10px] text-red-300 font-bold">
          {METRICS.status}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div>Win Rate: <span className="text-white">{METRICS.winRate}%</span></div>
        <div>Fee-Adj PF: <span className="text-white">{METRICS.feeAdjustedPf}</span></div>
        <div>Expectancy: <span className="text-white">{METRICS.expectancy} NPR</span></div>
        <div>Max DD: <span className="text-white">{METRICS.maxDd}%</span></div>
        <div>MC p95 DD: <span className="text-white">{METRICS.mcP95Dd}%</span></div>
        <div>Sample: <span className="text-white">{METRICS.sampleN}/30</span></div>
      </div>
      <div className="border-t border-white/10 pt-2 space-y-1 text-[10px]">
        <div className={breakerActive ? "text-red-400" : "text-emerald-400"}>
          Drawdown breaker: {breakerActive ? "ACTIVE" : "inactive (DD < 15%)"}
        </div>
        <div className="text-amber-400">Single-sector dependency: YES (Commercial Banks carry edge; dropping Banks lowers PF to 0.82)</div>
        <div className="text-amber-400">Banking concentration: YES (top-3 sectors 67.8%)</div>
        <div className={METRICS.sampleN >= 30 ? "text-emerald-400" : "text-red-400"}>
          Sample adequacy: {METRICS.sampleN >= 30 ? "adequate (N>=30)" : "LOW_SAMPLE (N<30)"}
        </div>
        <div className="text-white/50">REAL_BROKER_EXECUTION = false. Source DBs untouched. Shadow-only.</div>
      </div>
    </div>
  );
}
