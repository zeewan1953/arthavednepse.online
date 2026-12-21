import { makeEnvelope, type DataStatus } from "./envelope";

export interface LiveMonitorResult {
  monitored_symbols: string[];
  triggered_alerts: { symbol: string; type: string }[];
  open_positions_health: { symbol: string; status: string }[];
}

export function runLiveMonitor(symbols: string[], prices: Record<string, number>): LiveMonitorResult {
  return {
    monitored_symbols: symbols,
    triggered_alerts: [],
    open_positions_health: symbols.map((s) => ({ symbol: s, status: typeof prices[s] === "number" ? "OK" : "NO_PRICE" })),
  };
}

export function envelope(runId: string, key: string, r: LiveMonitorResult, dataStatus: DataStatus) {
  return makeEnvelope("agent02", runId, key, dataStatus, r, 0.8, "OK");
}