#!/usr/bin/env node
/**
 * Bulk sync of full historical OHLCV per symbol into the chart database.
 *
 * Fetches the complete ShareHub candle history for every chart symbol in one
 * bulk call (countback), compares it with the stored bars, and writes only
 * the missing or corrupt rows. Valid rows are never overwritten.
 *
 * Usage:
 *   node scripts/bulk-sync-chart-history.mjs                 (all symbols)
 *   node scripts/bulk-sync-chart-history.mjs --dry-run       (report only)
 *   node scripts/bulk-sync-chart-history.mjs --symbols=RSY,SHL
 *   node scripts/bulk-sync-chart-history.mjs --limit=5       (test run)
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const SHAREHUB = "https://sharehubnepal.com/data/api/v1/candle-chart/history";
const COUNTBACK = 6000;
const CONCURRENCY = 3;
const DELAY_MS = 150;
const TIMEOUT_MS = 30_000;
const MAX_RETRIES = 4;

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "1"];
  }),
);
const DRY = args["dry-run"] === "1";
const ONLY = (args.symbols ?? "")
  .split(",")
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);
const LIMIT = args.limit ? Number(args.limit) : Infinity;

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

function isNepalHoliday(d) {
  // Minimal holiday set; extend via env/config as needed.
  return false;
}

function isTradingDay(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  if (isoDate === "2019-03-09") return true;
  const dow = new Date(`${isoDate}T12:00:00+05:45`).getUTCDay();
  const eraNew = isoDate >= "2026-04-06";
  if (eraNew) {
    if (dow === 0 || dow === 6) return false;
  } else {
    if (dow === 6) return false;
    if (dow === 5 && !(isoDate >= "2022-05-01" && isoDate <= "2022-09-30")) return false;
  }
  if (isNepalHoliday(new Date(`${isoDate}T12:00:00+05:45`))) return false;
  return true;
}

function validOHLCV(o, h, l, c, v) {
  if (![o, h, l, c].every((n) => Number.isFinite(n) && n > 0)) return false;
  if (h < Math.max(o, c)) return false;
  if (l > Math.min(o, c)) return false;
  if (h < l) return false;
  if (v != null && (!Number.isFinite(v) || v < 0)) return false;
  return true;
}

function isCorrupt(row) {
  const o = Number(row.open);
  const h = Number(row.high);
  const l = Number(row.low);
  const c = Number(row.close);
  const v = row.volume == null ? null : Number(row.volume);
  if (!validOHLCV(o, h, l, c, v)) return true;
  if (v == null || v <= 0) return true;
  return false;
}

async function fetchWithRetry(url) {
  let lastErr;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 429) {
        const wait = Math.min(10_000, 1000 * 2 ** attempt);
        await sleep(wait);
        throw new Error("HTTP 429");
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      if (attempt < MAX_RETRIES) {
        const wait = Math.min(15_000, 500 * 2 ** attempt);
        await sleep(wait);
      }
    }
  }
  throw lastErr;
}

async function fetchDaily(chartSymbol, kind) {
  const source = INDEX_NAMES[chartSymbol] ?? (kind === "sector_index" ? chartSymbol.replace(/ INDEX$| SUBINDEX$/, "") : chartSymbol);
  const url = `${SHAREHUB}?symbol=${encodeURIComponent(source)}&resolution=1D&countback=${COUNTBACK}&isAdjust=false`;
  const j = await fetchWithRetry(url);
  const rows = Array.isArray(j?.data) ? j.data : [];
  const bars = [];
  const seen = new Set();
  for (const r of rows) {
    const time = Number(r.time);
    const o = Number(r.open);
    let h = Number(r.high);
    let l = Number(r.low);
    const c = Number(r.close);
    if (![time, o, h, l, c].every((n) => Number.isFinite(n))) continue;
    if (o <= 0 || h <= 0 || l <= 0 || c <= 0) continue;
    h = Math.max(h, o, c);
    l = Math.min(l, o, c);
    if (h < l) continue;
    const v = Number(r.volume);
    const vol = Number.isFinite(v) && v > 0 ? v : null;
    if (!validOHLCV(o, h, l, c, vol)) continue;
    const date = new Date(time).toISOString().slice(0, 10);
    if (seen.has(date)) continue;
    seen.add(date);
    bars.push({ date, o, h, l, c, v: vol });
  }
  return bars;
}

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

  const targets = symbols.filter((s) => {
    if (ONLY.length) return ONLY.includes(String(s.symbol).toUpperCase());
    return true;
  }).slice(0, LIMIT);

  console.log(`target: ${target}`);
  console.log(`symbols: ${symbols.length}, to sync: ${targets.length}${DRY ? " (dry run)" : ""}`);

  let totalFetched = 0;
  let totalInserted = 0;
  let totalRepaired = 0;
  let totalSkipped = 0;
  let failed = 0;
  let empty = 0;
  const failedChunks = [];
  const emptySymbols = [];
  const failedSymbols = [];
  const auditGaps = new Map();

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
      totalFetched += bars.length;

      if (DRY) {
        console.log(`  ${symbol}: ${bars.length} bars (${bars[0].date} .. ${bars[bars.length - 1].date})`);
        return;
      }

      // DB snapshot for this symbol
      const existing = await client.execute({
        sql: `SELECT trade_date, open, high, low, close, volume, source FROM ohlcv_daily WHERE symbol = ?`,
        args: [symbol],
      });
      const have = new Map(existing.rows.map((r) => [String(r.trade_date), r]));

      const inserts = [];
      const repairs = [];
      for (const b of bars) {
        const cur = have.get(b.date);
        if (!cur) {
          inserts.push(b);
          continue;
        }
        if (isCorrupt(cur)) {
          repairs.push(b);
          continue;
        }
        totalSkipped++;
      }

      const fetchedAt = new Date().toISOString();

      // Insert missing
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

      // Repair corrupt rows
      for (const b of repairs) {
        await client.execute({
          sql: `UPDATE ohlcv_daily SET open = ?, high = ?, low = ?, close = ?, volume = ?,
                  source = 'sharehub:candle-history', fetched_at = ?, status = 'ok'
                WHERE symbol = ? AND trade_date = ?`,
          args: [b.o, b.h, b.l, b.c, b.v, fetchedAt, symbol, b.date],
        });
      }

      totalInserted += inserts.length;
      totalRepaired += repairs.length;
      console.log(`  ${symbol}: fetched=${bars.length} inserted=${inserts.length} repaired=${repairs.length} skipped=${bars.length - inserts.length - repairs.length}`);

      // Remaining gaps audit
      const allDates = new Set([...have.keys(), ...bars.map((b) => b.date)]);
      const minD = bars.length ? bars[0].date : null;
      const maxD = bars.length ? bars[bars.length - 1].date : null;
      const gaps = [];
      if (minD && maxD) {
        let cur = new Date(minD + "T00:00:00Z");
        const end = new Date(maxD + "T00:00:00Z");
        while (cur <= end) {
          const iso = cur.toISOString().slice(0, 10);
          if (isTradingDay(iso) && !allDates.has(iso)) gaps.push(iso);
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
      }
      auditGaps.set(symbol, gaps);
    } catch (e) {
      failed++;
      failedSymbols.push(symbol);
      failedChunks.push({ symbol, error: e.message });
      console.log(`  ${symbol}: FAILED ${e.message}`);
    }
  });

  const after = (
    await client.execute("SELECT COUNT(*) n, COUNT(DISTINCT symbol) s, MAX(trade_date) d FROM ohlcv_daily")
  ).rows[0];

  console.log("");
  console.log("=== AUDIT REPORT ===");
  console.log(`total fetched bars: ${totalFetched}`);
  console.log(`inserted (missing): ${totalInserted}`);
  console.log(`repaired (corrupt): ${totalRepaired}`);
  console.log(`skipped (valid): ${totalSkipped}`);
  console.log(`failed symbols: ${failed}${failedSymbols.length ? ` (${failedSymbols.slice(0, 20).join(", ")})` : ""}`);
  console.log(`no source data: ${empty}${emptySymbols.length ? ` (${emptySymbols.slice(0, 20).join(", ")})` : ""}`);
  console.log(`db now: ${after.n} bars, ${after.s} symbols, newest ${after.d}`);
  console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`);

  // Remaining gaps summary
  let totalGaps = 0;
  for (const [sym, gaps] of auditGaps) {
    if (gaps.length) {
      totalGaps += gaps.length;
      console.log(`  ${sym}: ${gaps.length} remaining gaps (first 5: ${gaps.slice(0, 5).join(", ")})`);
    }
  }
  console.log(`total remaining gaps: ${totalGaps}`);
  if (failedChunks.length) {
    console.log("failed chunks:");
    for (const f of failedChunks) console.log(`  ${f.symbol}: ${f.error}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
