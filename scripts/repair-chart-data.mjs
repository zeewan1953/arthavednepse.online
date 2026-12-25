#!/usr/bin/env node
/**
 * Repair impossible OHLC rows in the chart database.
 *
 * An old import wrote some rows with an impossible bar, for example
 * open = high = low = 1169.9 with close = 1162: the high cannot be below the
 * close. The chart refuses such a bar, so that trading day disappears from the
 * chart. This script widens only high and low so that they contain open and
 * close:
 *
 *   high = max(high, open, close)   low = min(low, open, close)
 *
 * Open and close stay exactly as stored. No day is added or invented, and no
 * price is re-scaled. Rows with a zero/negative or null value are left alone
 * (they are not shown by the chart anyway) and only counted.
 *
 * Usage:
 *   node scripts/repair-chart-data.mjs --dry-run
 *   node scripts/repair-chart-data.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const DRY = process.argv.includes("--dry-run");

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    if (!(line.slice(0, i).trim() in process.env)) {
      process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    }
  }
}
loadEnv();

const c = createClient({
  url: process.env.CHART_TURSO_DATABASE_URL || `file:${path.join(process.cwd(), "data", "chart.db")}`,
  authToken: process.env.CHART_TURSO_AUTH_TOKEN,
});
const q = async (sql, args = []) => (await c.execute({ sql, args })).rows;

const WHERE_BAD = `high < open OR high < close OR low > open OR low > close OR high < low`;
const WHERE_ZERO = `open IS NULL OR high IS NULL OR low IS NULL OR close IS NULL
  OR open <= 0 OR high <= 0 OR low <= 0 OR close <= 0`;

async function main() {
  const before = await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE ${WHERE_BAD}`);
  console.log(`impossible OHLC rows: ${before[0].n}`);

  const zeros = await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE ${WHERE_ZERO}`);
  console.log(`zero/null rows (left as is, the chart already drops them): ${zeros[0].n}`);

  const sample = await q(
    `SELECT symbol, trade_date, open, high, low, close FROM ohlcv_daily WHERE ${WHERE_BAD} ORDER BY symbol LIMIT 5`,
  );
  console.log("sample before:", sample);

  if (DRY) {
    const after = await q(
      `SELECT symbol, trade_date, open, high, low, close FROM ohlcv_daily WHERE ${WHERE_BAD} ORDER BY symbol LIMIT 5`,
    );
    void after;
    console.log("dry run: no write");
    return;
  }

  if (Number(before[0].n) > 0) {
    await c.execute({
      sql: `UPDATE ohlcv_daily
            SET high = MAX(high, open, close),
                low  = MIN(low, open, close)
            WHERE (${WHERE_BAD}) AND NOT (${WHERE_ZERO})`,
      args: [],
    });
  }

  const after = await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE ${WHERE_BAD}`);
  const fixed = await q(
    `SELECT symbol, trade_date, open, high, low, close FROM ohlcv_daily WHERE symbol = ? ORDER BY trade_date DESC LIMIT 1`,
    [String(sample[0]?.symbol ?? "")],
  );
  console.log(`impossible rows after: ${after[0].n}`);
  console.log(`sample after (latest bar of ${sample[0]?.symbol}):`, fixed);
}

main().catch((e) => { console.error(e); process.exit(1); });
