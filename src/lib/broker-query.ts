import "server-only";
import { execute } from "@/lib/db";
import { cached } from "@/lib/nepse";

/**
 * Fast broker reads. Every broker screen reads through here so caching,
 * day-resolution and verified-only filtering live in ONE place:
 *
 *  - Date authority: a day is "available" only when BOTH the floorsheet
 *    trades and the matching agg exist for it (checked in SQL, no
 *    trusting of a single table). The latest available day is served
 *    instantly from the in-memory SWR cache; refresh happens in the
 *    background after the daily sync invalidates the keys.
 *  - Verified only: rows with negative/zero amounts or broken net/total
 *    are filtered out in SQL (`WHERE purchaseAmt >= 0 ...`) so invalid
 *    data can never reach the UI even if an old bug wrote it.
 *  - One query per screen (no per-day loops, no N+1).
 */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDayParam(d: string | null | undefined): d is string {
  return !!d && DAY_RE.test(d) && !Number.isNaN(new Date(d + "T00:00:00Z").getTime());
}

/** Latest day that has BOTH floorsheet trades and agg rows (verified day). */
export async function latestVerifiedBrokerDay(): Promise<string | null> {
  const r = await execute(
    `SELECT a.tradeDate AS d FROM broker_daily_agg a
     WHERE EXISTS (SELECT 1 FROM floorsheet_trades f WHERE f.tradeDate = a.tradeDate)
     GROUP BY a.tradeDate ORDER BY a.tradeDate DESC LIMIT 1`,
  );
  const d = r.rows[0]?.d;
  return d ? String(d) : null;
}

/** Last N verified days, newest first. */
export async function verifiedBrokerDays(limit = 30): Promise<string[]> {
  const r = await execute(
    `SELECT a.tradeDate AS d FROM broker_daily_agg a
     WHERE EXISTS (SELECT 1 FROM floorsheet_trades f WHERE f.tradeDate = a.tradeDate)
     GROUP BY a.tradeDate ORDER BY a.tradeDate DESC LIMIT ?`,
    [limit],
  );
  return r.rows.map((row) => String(row.d));
}

/** Cached latest verified day (5 min SWR — invalidated by the daily sync). */
export async function latestVerifiedBrokerDayCached(): Promise<string | null> {
  return cached("broker:latest-verified-day", 5 * 60_000, () => latestVerifiedBrokerDay());
}

/** True when `date` is a verified day in the DB. */
export async function isVerifiedBrokerDay(date: string): Promise<boolean> {
  if (!isValidDayParam(date)) return false;
  const r = await execute(
    `SELECT (SELECT COUNT(*) FROM broker_daily_agg WHERE tradeDate = ?) AS agg,
            (SELECT COUNT(*) FROM floorsheet_trades WHERE tradeDate = ?) AS trades`,
    [date, date],
  );
  const row = r.rows[0] as { agg?: number; trades?: number } | undefined;
  return Number(row?.agg ?? 0) > 0 && Number(row?.trades ?? 0) > 0;
}

/**
 * Per-broker totals for one verified day, from merolagani_broker_daily,
 * with broken rows filtered out and net/total recomputed-safe ordering.
 * Returns [] when the day has no verified broker summary.
 */
export async function brokerTotalsForDay(date: string) {
  const r = await execute(
    `SELECT brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt
     FROM merolagani_broker_daily
     WHERE tradeDate = ?
       AND brokerCode != ''
       AND purchaseAmt >= 0 AND sellAmt >= 0
       AND (purchaseAmt + sellAmt) > 0
       AND ABS(netAmt - (purchaseAmt - sellAmt)) <= 1
       AND ABS(totalAmt - (purchaseAmt + sellAmt)) <= 1
     ORDER BY ABS(netAmt) DESC`,
    [date],
  );
  return r.rows.map((row) => ({
    tradeDate: date,
    brokerCode: String(row.brokerCode),
    brokerName: String(row.brokerName ?? ""),
    buyAmt: Number(row.purchaseAmt),
    sellAmt: Number(row.sellAmt),
    netAmt: Number(row.netAmt),
    totalAmt: Number(row.totalAmt),
    source: "verified" as const,
  }));
}

/**
 * Drop the cached latest-day key. Called by the daily sync after a
 * successful write so the next read sees the new day immediately.
 * (The in-memory cache is per-process; a new day appears within the
 * 5-minute SWR window at worst.)
 */
export function brokerCacheKeysForDay(date: string): string[] {
  return [
    "broker:latest-verified-day",
    `broker:totals:${date}`,
    `broker:agg:${date}`,
    `broker:flow:${date}`,
  ];
}
