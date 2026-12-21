import "server-only";
// ─── Real trading days from stored market data ──────────────────────────────
// Holding counts and zone expiry use the sessions that actually traded, not a
// weekday guess: a holiday or a closed session simply is not in the list.

import { getDailyBars } from "@/lib/charting/store";
import { addSessionsIn, countSessionsIn, nextSessionIn } from "./calendar";

const cache = new Map<string, { at: number; days: string[] }>();

export async function actualTradingDays(): Promise<string[]> {
  const hit = cache.get("all");
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.days;
  const rows = await getDailyBars("NEPSE INDEX", 0, 0, 9000).catch(() => []);
  const days = rows
    .filter((r) => r.close !== null && r.close > 0)
    .map((r) => r.tradeDate)
    .sort();
  cache.set("all", { at: Date.now(), days });
  return days;
}

export async function nextActualTradingDay(dateIso: string): Promise<string | null> {
  return nextSessionIn(await actualTradingDays(), dateIso);
}

export async function addActualTradingDays(dateIso: string, n: number): Promise<string> {
  return addSessionsIn(await actualTradingDays(), dateIso, n);
}

export async function countTradingDays(fromIso: string, toIso: string): Promise<number> {
  return countSessionsIn(await actualTradingDays(), fromIso, toIso);
}
