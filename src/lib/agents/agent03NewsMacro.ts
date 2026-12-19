import { makeEnvelope, type DataStatus } from "./envelope";

export type Sentiment = "POSITIVE" | "NEGATIVE" | "NEUTRAL" | "UNCERTAIN";

export interface NewsEvent {
  headline: string; sentiment: Sentiment; relevance: number; reliability: number;
  affected_sectors: string[]; duration: string; published_at: string;
}

export function runNewsMacro(events: NewsEvent[]): NewsEvent[] { return events; }

export function envelope(runId: string, key: string, ev: NewsEvent[], dataStatus: DataStatus) {
  return makeEnvelope("agent03", runId, key, dataStatus, { events: ev }, 0.7, "OK");
}