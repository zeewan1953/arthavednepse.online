import { makeEnvelope, type DataStatus } from "./envelope";

export type Sentiment = "POSITIVE" | "NEGATIVE" | "NEUTRAL" | "UNCERTAIN";

export interface NewsEvent {
  headline: string; sentiment: Sentiment; relevance: number; reliability: number;
  affected_sectors: string[]; duration: string; published_at: string;
}

export function runNewsMacro(events: NewsEvent[]): NewsEvent[] { return events; }

export function classifyEvent(headline: string): { sentiment: Sentiment; event_risk_window: boolean } {
  const h = headline.toLowerCase();
  const risk = /nrb|policy|rate|budget|earnings|dividend/.test(h);
  const sentiment: Sentiment = /profit|growth|positive|buyback/.test(h) ? "POSITIVE" : /loss|default|crash|negative/.test(h) ? "NEGATIVE" : "NEUTRAL";
  return { sentiment, event_risk_window: risk };
}

export function envelope(runId: string, key: string, ev: NewsEvent[], dataStatus: DataStatus) {
  return makeEnvelope("agent03", runId, key, dataStatus, { events: ev }, 0.7, "OK");
}