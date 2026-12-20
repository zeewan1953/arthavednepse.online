/**
 * Anti-overfitting validation harness.
 *
 * Splits trades into rolling / anchored in-sample (IS) and out-of-sample (OOS)
 * windows, flags OVERFIT_RISK, and runs a seeded Monte Carlo trade shuffle.
 * Pure functions only.
 */
import { bucketMetrics, type AttributionTrade } from "./attribution";

export type WindowSpec = { label: string; isStart: string; isEnd: string; oosStart: string; oosEnd: string };

export type WindowResult = {
  label: string;
  is: ReturnType<typeof bucketMetrics>;
  oos: ReturnType<typeof bucketMetrics>;
  overfitRisk: boolean;
  reasons: string[];
};

export type WalkForwardReport = {
  windows: WindowResult[];
  anyOverfitRisk: boolean;
  note: string;
};

export function splitByDate(trades: AttributionTrade[], start: string, end: string): AttributionTrade[] {
  return trades.filter((t) => t.signalTime >= start && t.signalTime <= end);
}

function evaluateWindow(w: WindowSpec, trades: AttributionTrade[]): WindowResult {
  const is = bucketMetrics(`${w.label}-IS`, splitByDate(trades, w.isStart, w.isEnd));
  const oos = bucketMetrics(`${w.label}-OOS`, splitByDate(trades, w.oosStart, w.oosEnd));
  const reasons: string[] = [];
  if (is.profitFactor != null && oos.profitFactor != null && is.profitFactor > 0) {
    if (oos.profitFactor < 0.75 * is.profitFactor) reasons.push("OOS_PF_BELOW_75PCT_OF_IS");
  }
  if (is.winRate > 0 && oos.winRate < is.winRate - 15) reasons.push("OOS_WINRATE_DROP_GT_15PTS");
  if (oos.lowSample) reasons.push("OOS_LOW_SAMPLE");
  return { label: w.label, is, oos, overfitRisk: reasons.includes("OOS_PF_BELOW_75PCT_OF_IS") || reasons.includes("OOS_WINRATE_DROP_GT_15PTS"), reasons };
}

export function evaluateWalkForward(windows: WindowSpec[], trades: AttributionTrade[]): WalkForwardReport {
  const rows = windows.map((w) => evaluateWindow(w, trades));
  return {
    windows: rows,
    anyOverfitRisk: rows.some((r) => r.overfitRisk),
    note: "OVERFIT_RISK uses the pre-registered rule: OOS_PF < 0.75 * IS_PF or OOS win rate drops more than 15 points.",
  };
}

/** Deterministic PRNG so Monte Carlo results are reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type MonteCarloResult = {
  iterations: number;
  seed: number;
  startingCapital: number;
  p50MaxDdPct: number;
  p95MaxDdPct: number;
  worstMaxDdPct: number;
  probRuinPct: number;
  netPnlTotal: number;
  note: string;
};

export function monteCarlo(
  trades: AttributionTrade[],
  opts: { iterations?: number; seed?: number; startingCapital?: number } = {}
): MonteCarloResult {
  const iterations = Math.max(1, opts.iterations ?? 1000);
  const seed = opts.seed ?? 42;
  const startingCapital = opts.startingCapital ?? 100000;
  const pnls = trades.map((t) => t.netPnl);
  if (!pnls.length) {
    return { iterations: 0, seed, startingCapital, p50MaxDdPct: 0, p95MaxDdPct: 0, worstMaxDdPct: 0, probRuinPct: 0, netPnlTotal: 0, note: "NO_TRADES" };
  }
  const rand = mulberry32(seed);
  const dds: number[] = [];
  const netPnlTotal = Number(pnls.reduce((a, b) => a + b, 0).toFixed(2));
  let ruinCount = 0;
  for (let it = 0; it < iterations; it++) {
    const order = pnls.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    let eq = startingCapital;
    let peak = eq;
    let maxDd = 0;
    let ruined = false;
    for (const idx of order) {
      eq += pnls[idx];
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 100;
      if (dd > maxDd) maxDd = dd;
      if (eq <= 0) ruined = true;
    }
    dds.push(maxDd);
    if (ruined) ruinCount++;
  }
  const pct = (arr: number[], p: number) => {
    const s = [...arr].sort((a, b) => a - b);
    const i = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
    return Number(s[i].toFixed(2));
  };
  return {
    iterations,
    seed,
    startingCapital,
    p50MaxDdPct: pct(dds, 50),
    p95MaxDdPct: pct(dds, 95),
    worstMaxDdPct: Number(Math.max(...dds).toFixed(2)),
    probRuinPct: Number(((ruinCount / iterations) * 100).toFixed(2)),
    netPnlTotal,
    note: "Shuffle assumes independence. Total net P&L is invariant under shuffling, so only drawdown and ruin are simulated.",
  };
}

export const DEFAULT_WINDOWS: WindowSpec[] = [
  { label: "W1", isStart: "2024-12-18", isEnd: "2025-08-29", oosStart: "2025-09-01", oosEnd: "2026-01-29" },
  { label: "W2", isStart: "2025-03-01", isEnd: "2025-12-31", oosStart: "2026-01-01", oosEnd: "2026-06-30" },
  { label: "W3", isStart: "2025-06-01", isEnd: "2026-03-31", oosStart: "2026-04-01", oosEnd: "2026-12-18" },
];
