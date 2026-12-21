import { makeEnvelope, type DataStatus } from "./envelope";
import { computeAttribution, type AttributionReport, type AttributionTrade } from "@/lib/backtest/attribution";

export interface PerfResult {
  strategy_metrics: Record<string, number>;
  walk_forward_summary: string;
  recommendations: { param: string; current: unknown; proposed: unknown; evidence: string; risks: string }[];
}

export function runPerformance(metrics: Record<string, number>): PerfResult {
  return { strategy_metrics: metrics, walk_forward_summary: "n/a", recommendations: [] };
}

export interface AttributionRow { engine_source: string; n: number; wins: number; win_rate: number; }
export function attributePerformance(rows: { engine_source?: string; outcome_class?: string }[]): AttributionRow[] {
  const map = new Map<string, { n: number; wins: number }>();
  for (const r of rows) {
    const k = r.engine_source ?? "UNKNOWN";
    const v = map.get(k) ?? { n: 0, wins: 0 };
    v.n++;
    if (r.outcome_class === "TP") v.wins++;
    map.set(k, v);
  }
  return [...map.entries()].map(([engine_source, v]) => ({ engine_source, n: v.n, wins: v.wins, win_rate: v.n ? v.wins / v.n : 0 }));
}

/**
 * A row from agent_trade_telemetry or from the legacy backtest_trade table.
 * Legacy rows have no regime, sector, MAE/MFE or engine tag. Those stay null and
 * are counted as MISSING_TELEMETRY. Nothing is imputed.
 */
export interface HistoricalAttributionRow {
  symbol: string;
  signal_time: string;
  exit_date?: string | null;
  entry_price: number;
  stop_loss: number;
  exit_price: number;
  exit_reason: string;
  quantity: number;
  gross_pnl: number;
  fees: number;
  slippage: number;
  net_pnl: number;
  duration_bars: number;
  engine_source?: string | null;
  regime?: string | null;
  sector?: string | null;
  mae?: number | null;
  mfe?: number | null;
  cgt?: number | null;
  rr_planned?: number | null;
  rr_realized?: number | null;
  outcome_class?: string | null;
}

export type TelemetryCoverage = {
  rows: number;
  fields: { field: string; missing: number; missingPct: number }[];
};

const MISSING_FIELDS: (keyof HistoricalAttributionRow)[] = [
  "sector", "regime", "engine_source", "mae", "mfe", "cgt", "rr_planned", "rr_realized", "exit_date",
];

export function telemetryCoverage(rows: HistoricalAttributionRow[]): TelemetryCoverage {
  return {
    rows: rows.length,
    fields: MISSING_FIELDS.map((f) => {
      const missing = rows.filter((r) => r[f] == null || r[f] === "").length;
      return { field: String(f), missing, missingPct: rows.length ? Number(((missing / rows.length) * 100).toFixed(2)) : 0 };
    }),
  };
}

function normalizeExit(reason: string): string {
  const r = (reason || "").toUpperCase();
  if (r === "STOP_LOSS_HIT" || r === "SL_HIT") return "SL_HIT";
  if (r === "EXPIRED" || r === "TIME_STOP") return "TIME_STOP";
  if (r === "TARGET_3_HIT" || r === "TP_HIT" || r === "TARGET_1_HIT" || r === "TARGET_2_HIT") return "TP_HIT";
  if (r.includes("STRUCTURE")) return "STRUCTURE_BREAK";
  return r || "MISSING_TELEMETRY";
}

export function toAttributionTrade(r: HistoricalAttributionRow): AttributionTrade {
  const risk = Math.abs(r.entry_price - r.stop_loss) * (r.quantity || 0);
  const derivedR = risk > 0 ? r.net_pnl / risk : undefined;
  return {
    symbol: r.symbol,
    signalTime: r.signal_time,
    exitDate: r.exit_date ?? undefined,
    entryPrice: r.entry_price,
    stopLoss: r.stop_loss,
    exitPrice: r.exit_price,
    exitReason: normalizeExit(r.exit_reason),
    quantity: r.quantity,
    grossPnl: r.gross_pnl,
    fees: r.fees,
    slippage: r.slippage,
    netPnl: r.net_pnl,
    durationBars: r.duration_bars,
    rMultiple: r.rr_realized ?? derivedR,
    maeR: r.mae ?? undefined,
    mfeR: r.mfe ?? undefined,
    regime: r.regime ?? "MISSING_TELEMETRY",
    sector: r.sector ?? "MISSING_TELEMETRY",
    engineSource: r.engine_source ?? "MISSING_TELEMETRY",
    avgTurnover20: undefined,
  };
}

export function attributeHistorical(rows: HistoricalAttributionRow[]): {
  report: AttributionReport;
  coverage: TelemetryCoverage;
} {
  return {
    report: computeAttribution(rows.map(toAttributionTrade)),
    coverage: telemetryCoverage(rows),
  };
}

export function envelope(runId: string, key: string, r: PerfResult, dataStatus: DataStatus) {
  return makeEnvelope("agent10", runId, key, dataStatus, r, 0.6, "OK");
}
