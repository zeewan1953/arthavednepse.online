import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { Database as SqliteDb } from "better-sqlite3";

/**
 * Read-only access to data/resampled-intraday.db (built by
 * scripts/build-resampled-intraday.mjs from the cleaned daily store).
 *
 * These bars are DERIVED from real daily OHLCV — never mixed with real
 * 1-minute ticks. Callers use them only for days that have no real minute
 * candles, so real ticks always win. Missing file / Turso / Vercel = no rows.
 */

let lite: SqliteDb | null = null;
let tried = false;

async function init(): Promise<SqliteDb | null> {
  if (lite) return lite;
  if (tried) return null;
  tried = true;
  const turl = process.env.CHART_TURSO_DATABASE_URL;
  if (turl && /^libsql:\/\//.test(turl)) return null; // remote: no local file
  if (process.env.VERCEL === "1") return null; // serverless: seed has no resampled db
  const file = path.join(process.cwd(), "data", "resampled-intraday.db");
  if (!fs.existsSync(file)) return null;
  try {
    const Database = (await import("better-sqlite3")).default;
    lite = new Database(file, { readonly: true });
    return lite;
  } catch {
    return null;
  }
}

export type ResampledRow = { ts: number; open: number; high: number; low: number; close: number; volume: number };

/** Resampled bars for one symbol+interval, oldest first. `limit` keeps the
 *  newest `limit` bars ≤ toSec. Empty when the store is unavailable. */
export async function getResampledBars(
  symbol: string,
  intervalMin: number,
  fromSec = 0,
  toSec = 0,
  limit = 0,
): Promise<ResampledRow[]> {
  const db = await init();
  if (!db) return [];
  const sym = symbol.toUpperCase();
  try {
    const has = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='resampled_candles'").get();
    if (!has) return [];
    let rows: any[];
    if (limit > 0) {
      rows = db.prepare(
        `SELECT ts, open, high, low, close, volume FROM resampled_candles
         WHERE symbol = ? AND interval_min = ? AND ts >= ? AND ts <= ?
         ORDER BY ts DESC LIMIT ?`,
      ).all(sym, intervalMin, fromSec || 0, toSec || Number.MAX_SAFE_INTEGER, limit) as any[];
      rows.reverse();
    } else {
      rows = db.prepare(
        `SELECT ts, open, high, low, close, volume FROM resampled_candles
         WHERE symbol = ? AND interval_min = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC`,
      ).all(sym, intervalMin, fromSec || 0, toSec || Number.MAX_SAFE_INTEGER) as any[];
    }
    return rows.map((r) => ({
      ts: Number(r.ts),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number(r.volume ?? 0),
    }));
  } catch {
    return [];
  }
}

/** Distinct NPT trade dates (YYYY-MM-DD) present in the resampled store for
 *  one symbol+interval — lets the caller skip days that have real ticks. */
export async function getResampledDates(symbol: string, intervalMin: number): Promise<string[]> {
  const db = await init();
  if (!db) return [];
  try {
    const rows = db.prepare(
      `SELECT DISTINCT substr(datetime(ts + 20700, 'unixepoch'), 1, 10) AS d
       FROM resampled_candles WHERE symbol = ? AND interval_min = ? ORDER BY d ASC`,
    ).all(symbol.toUpperCase(), intervalMin) as Array<{ d: string }>;
    return rows.map((r) => String(r.d));
  } catch {
    return [];
  }
}
