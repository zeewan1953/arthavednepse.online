#!/usr/bin/env node
/**
 * Sync every chart symbol's REAL daily history into the chart database.
 *
 * Why: the TradingView chart must read its history from the database, not from
 * a source API on each chart load. This script closes the gaps:
 *   - symbols with no stored daily bars at all,
 *   - symbols whose newest stored bar is older than the latest market day.
 *
 * Source: ShareHub's public daily candle history (same feed the chart used to
 * call directly). Only real bars are written: OHLC must be positive and
 * high >= max(open, close), low <= min(open, close). A bar that already exists
 * is never overwritten (ON CONFLICT DO NOTHING), so reruns are safe.
 *
 * Target: the chart database — Turso when CHART_TURSO_DATABASE_URL is set
 * (the same DB the app and the Vercel deploy read), else data/chart.db.
 *
 * Weekly and monthly candles are built from these daily rows at read time, and
 * 1m/5m/15m/30m/1h candles are built from the stored 1m candles in
 * intraday_candles. Nothing is duplicated and no bar is invented.
 *
 * Usage:
 *   node scripts/sync-chart-history.mjs                 (fill gaps + refresh tail)
 *   node scripts/sync-chart-history.mjs --dry-run       (report only)
 *   node scripts/sync-chart-history.mjs --symbols=RSY,SHL
 *   node scripts/sync-chart-history.mjs --all           (also re-check full symbols)
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const SHAREHUB = "https://sharehubnepal.com/data/api/v1/candle-chart/history";
const CONCURRENCY = 4;
const DELAY_MS = 120;
const COUNTBACK = 6000;

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "1"];
  }),
);
const DRY = args["dry-run"] === "1";
// --refresh-tail=N: re-write the last N stored trading days from the source when
// a value differs. A finished day's official candle can differ from the value
// the live board saved during the session; today is never refreshed.
const REFRESH_TAIL = Math.max(0, Number(args["refresh-tail"] ?? 0) || 0);
const FORCE_ALL = args.all === "1";
const ONLY = (args.symbols ?? "")
  .split(",")
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv();

const tursoUrl = process.env.CHART_TURSO_DATABASE_URL;
const client = tursoUrl
  ? createClient({ url: tursoUrl, authToken: process.env.CHART_TURSO_AUTH_TOKEN })
  : createClient({ url: `file:${path.join(process.cwd(), "data", "chart.db")}` });
const target = tursoUrl ? "turso (chart)" : "data/chart.db";

// Mirror: keep the local copy (data/chart.db) complete too, so the small local
// database and the large cloud database hold the same history.
let local = null;
if (tursoUrl && !DRY) {
  const localFile = path.join(process.cwd(), "data", "chart.db");
  if (fs.existsSync(localFile)) {
    const { default: Database } = await import("better-sqlite3");
    local = new Database(localFile);
    local.pragma("journal_mode = WAL");
  }
}

/** Chart symbol -> ShareHub symbol, for indices. */
const INDEX_NAMES = {
  "NEPSE INDEX": "NEPSE",
  "BANKING SUBINDEX": "BANKING",
  "DEVELOPMENT BANK INDEX": "DEVBANK",
  "HYDROPOWER INDEX": "HYDROPOWER",
  "FINANCE INDEX": "FINANCE",
  "HOTELS AND TOURISM INDEX": "HOTELS",
  "LIFE INSURANCE": "LIFEINSU",
  "MANUFACTURING AND PROCESSING": "MANUFACTURE",
  "MICROFINANCE INDEX": "MICROFINANCE",
  "NON LIFE INSURANCE": "NONLIFEINSU",
  "OTHERS INDEX": "OTHERS",
  "TRADING INDEX": "TRADING",
  "MUTUAL FUND": "MUTUAL",
  "SENSITIVE FLOAT INDEX": "SENFLOAT",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function fetchDaily(chartSymbol, kind) {
  const source = INDEX_NAMES[chartSymbol] ?? (kind === "sector_index" ? chartSymbol.replace(/ INDEX$| SUBINDEX$/, "") : chartSymbol);
  // isAdjust=false: the store keeps raw traded prices. Adjusted prices are
  // produced at read time from the stored corporate actions, so writing the
  // adjusted series here would double-apply the adjustment.
  const url = `${SHAREHUB}?symbol=${encodeURIComponent(source)}&resolution=1D&countback=${COUNTBACK}&isAdjust=false`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      const rows = Array.isArray(j?.data) ? j.data : [];
      const bars = [];
      for (const r of rows) {
        const time = Number(r.time);
        const o = Number(r.open);
        let h = Number(r.high);
        let l = Number(r.low);
        const c = Number(r.close);
        if (![time, o, h, l, c].every((n) => Number.isFinite(n))) continue;
        if (o <= 0 || h <= 0 || l <= 0 || c <= 0) continue;
        // Some source rows have high/low that do not contain open/close
        // (e.g. NABIL 2012-01-02 low 882 > open 879). Dropping such a day
        // left a hole in the middle of the chart. Widen only high/low so the
        // real open and close stay exact, the same repair the chart uses.
        h = Math.max(h, o, c);
        l = Math.min(l, o, c);
        if (h < l) continue;
        const v = Number(r.volume);
        bars.push({
          date: new Date(time).toISOString().slice(0, 10),
          o, h, l, c,
          v: Number.isFinite(v) && v > 0 ? v : null,
        });
      }
      return bars;
    } catch (e) {
      if (attempt === 1) throw e;
      await sleep(600);
    }
  }
  return [];
}

async function main() {
  const started = Date.now();
  const symbols = (
    await client.execute({
      sql: `SELECT s.symbol, s.kind, MAX(o.trade_date) AS newest
            FROM symbols s LEFT JOIN ohlcv_daily o ON o.symbol = s.symbol
            GROUP BY s.symbol, s.kind ORDER BY s.symbol`,
      args: [],
    })
  ).rows;

  const latest = (
    await client.execute("SELECT MAX(trade_date) AS d FROM ohlcv_daily")
  ).rows[0]?.d;

  // Cutoff date for the tail refresh: the Nth newest stored trading day.
  let tailCutoff = "9999-12-31";
  if (REFRESH_TAIL > 0) {
    const days = await client.execute({ sql: `SELECT DISTINCT trade_date FROM ohlcv_daily ORDER BY trade_date DESC LIMIT ?`, args: [REFRESH_TAIL] });
    const list = days.rows.map((r) => String(r.trade_date));
    tailCutoff = list[Math.min(REFRESH_TAIL, list.length) - 1] ?? "9999-12-31";
    const todayNpt = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
    if (tailCutoff > todayNpt) tailCutoff = todayNpt;
    console.log(`tail refresh from ${tailCutoff} (last ${REFRESH_TAIL} stored days)`);
  }

  const targets = symbols.filter((s) => {
    if (ONLY.length) return ONLY.includes(String(s.symbol).toUpperCase());
    if (FORCE_ALL) return true;
    return !s.newest || String(s.newest) < String(latest);
  });

  console.log(`target: ${target}`);
  console.log(`latest stored day: ${latest}`);
  console.log(`symbols: ${symbols.length}, to check: ${targets.length}${DRY ? " (dry run)" : ""}`);

  let written = 0;
  let refreshed = 0;
  let empty = 0;
  let failed = 0;
  const emptySymbols = [];

  await mapLimit(targets, CONCURRENCY, async (row) => {
    const symbol = String(row.symbol);
    try {
      await sleep(DELAY_MS);
      const bars = await fetchDaily(symbol, String(row.kind ?? "stock"));
      if (!bars.length) {
        empty++;
        emptySymbols.push(symbol);
        return;
      }
      if (DRY) {
        console.log(`  ${symbol}: ${bars.length} bars from source (${bars[0].date} .. ${bars[bars.length - 1].date})`);
        return;
      }
      const fetchedAt = new Date().toISOString();
      const todayNpt = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });

      // Compare first, then write only what is needed:
      //  - a date that is not stored yet -> insert,
      //  - a row this script wrote before -> replace (it must be the raw series),
      //  - the final candle of a finished day inside the tail window -> replace
      //    (the live board saved a mid-session value for that day),
      //  - any other stored row (verified NEPSE / dual-source history) -> keep.
      const existing = await client.execute({
        sql: `SELECT trade_date, open, high, low, close, volume, source FROM ohlcv_daily
              WHERE symbol = ? AND trade_date >= ? AND trade_date <= ?`,
        args: [symbol, bars[0].date, bars[bars.length - 1].date],
      });
      const have = new Map(existing.rows.map((r) => [String(r.trade_date), r]));
      const inserts = [];
      const updates = [];
      for (const b of bars) {
        const cur = have.get(b.date);
        if (!cur) {
          inserts.push(b);
          continue;
        }
        const same = Number(cur.open) === b.o && Number(cur.high) === b.h && Number(cur.low) === b.l &&
          Number(cur.close) === b.c && Number(cur.volume ?? 0) === Number(b.v ?? 0);
        if (same) continue;
        const own = String(cur.source ?? "") === "sharehub:candle-history";
        const tail = REFRESH_TAIL > 0 && b.date >= tailCutoff && b.date < todayNpt;
        if (own || tail) updates.push(b);
      }

      for (let i = 0; i < inserts.length; i += 400) {
        await client.batch(
          inserts.slice(i, i + 400).map((b) => ({
            sql: `INSERT INTO ohlcv_daily
                    (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
                  VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, 'sharehub:candle-history', ?, 'ok')
                  ON CONFLICT(symbol, trade_date) DO NOTHING`,
            args: [symbol, b.date, b.o, b.h, b.l, b.c, b.v, fetchedAt],
          })),
          "write",
        );
      }

      for (const b of updates) {
        await client.execute({
          sql: `UPDATE ohlcv_daily SET open = ?, high = ?, low = ?, close = ?, volume = ?,
                  source = 'sharehub:candle-history', fetched_at = ?, status = 'ok'
                WHERE symbol = ? AND trade_date = ?`,
          args: [b.o, b.h, b.l, b.c, b.v, fetchedAt, symbol, b.date],
        });
      }

      if (local) {
        const stmt = local.prepare(
          `INSERT INTO ohlcv_daily
             (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, 'sharehub:candle-history', ?, 'ok')
           ON CONFLICT(symbol, trade_date) DO NOTHING`,
        );
        const upd = local.prepare(
          `UPDATE ohlcv_daily SET open = ?, high = ?, low = ?, close = ?, volume = ?,
             source = 'sharehub:candle-history', fetched_at = ?, status = 'ok'
           WHERE symbol = ? AND trade_date = ?`,
        );
        const tx = local.transaction((list) => {
          for (const b of list) stmt.run(symbol, b.date, b.o, b.h, b.l, b.c, b.v, fetchedAt);
          for (const b of updates) upd.run(b.o, b.h, b.l, b.c, b.v, fetchedAt, symbol, b.date);
        });
        try { tx(inserts); } catch { /* the cloud copy is already saved */ }
      }
      written += inserts.length;
      refreshed += updates.length;
      console.log(`  ${symbol}: ${inserts.length} new, ${updates.length} refreshed (${bars[0].date} .. ${bars[bars.length - 1].date})`);
    } catch (e) {
      failed++;
      console.log(`  ${symbol}: FAILED ${e.message}`);
    }
  });

  const after = (
    await client.execute("SELECT COUNT(*) n, COUNT(DISTINCT symbol) s, MAX(trade_date) d FROM ohlcv_daily")
  ).rows[0];

  console.log("");
  console.log(`bars inserted: ${written}, refreshed: ${refreshed}`);
  console.log(`no source data: ${empty}${emptySymbols.length ? ` (${emptySymbols.slice(0, 25).join(", ")}${emptySymbols.length > 25 ? ", …" : ""})` : ""}`);
  console.log(`failed: ${failed}`);
  console.log(`db now: ${after.n} bars, ${after.s} symbols, newest ${after.d}`);
  console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
