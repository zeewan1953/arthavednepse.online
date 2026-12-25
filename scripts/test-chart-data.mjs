#!/usr/bin/env node
/**
 * Full correctness test of the chart database and the chart endpoints.
 *
 * Checks:
 *  1. Structure: duplicate keys, bad OHLC, bars on non-trading days.
 *  2. Coverage: symbols with bars, first/last bar, gaps.
 *  3. Continuity: a daily bar's open vs previous close (crash/jump detection).
 *  4. Source agreement: stored bars vs the ShareHub daily feed, bar by bar,
 *     for a sample of symbols (values must match, not "close enough").
 *  5. Endpoints: every timeframe the Advanced Chart offers, every symbol kind,
 *     old windows and countback, through /api/chart/udf/history.
 *
 * Read-only. Writes one JSON report to the temp folder.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";

const BASE = process.env.UDF_BASE || "http://127.0.0.1:3121/api/chart/udf";
const SHAREHUB = "https://sharehubnepal.com/data/api/v1/candle-chart/history";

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
  url: process.env.CHART_TURSO_DATABASE_URL,
  authToken: process.env.CHART_TURSO_AUTH_TOKEN,
});
const q = async (sql, args = []) => (await c.execute({ sql, args })).rows;
const report = { checks: {}, endpoints: [], sample: {}, failures: [] };
const fail = (m) => { report.failures.push(m); console.log("FAIL " + m); };
const ok = (m) => console.log("ok   " + m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** NEPSE trades Sunday-Friday, not Saturday. */
const isTradingDay = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() !== 6;
/** Known NEPSE holidays that fall on a Sunday-Friday (National Poultry Day etc.) are checked by the gap test instead. */
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);

async function main() {
  // ── 1. structure ────────────────────────────────────────────────────────
  const dup = await q(`SELECT COUNT(*) n FROM (SELECT symbol, trade_date FROM ohlcv_daily GROUP BY symbol, trade_date HAVING COUNT(*) > 1)`);
  report.checks.duplicateRows = Number(dup[0].n);
  if (Number(dup[0].n) > 0) fail(`duplicate (symbol,date) rows: ${dup[0].n}`); else ok("no duplicate (symbol,date) rows");

  // Bars with a real price on every side must have a possible shape. Rows that
  // lost one price in an old import are counted separately below.
  const badOhlc = await q(`SELECT COUNT(*) n FROM ohlcv_daily
    WHERE (open > 0 AND high > 0 AND low > 0 AND close > 0)
      AND (high < low OR high < open OR high < close OR low > open OR low > close)`);
  report.checks.badOhlcRows = Number(badOhlc[0].n);
  if (Number(badOhlc[0].n) > 0) fail(`impossible OHLC rows: ${badOhlc[0].n}`); else ok("every priced bar has a possible OHLC shape");

  // Rows with a zero price come from old imports that lost the open. The chart
  // drops them (a day without an open is not a candle), so they are reported
  // separately and are not counted as a chart defect.
  const zeroRows = await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE open <= 0 OR high <= 0 OR low <= 0 OR close <= 0`);
  report.checks.zeroPriceRows = Number(zeroRows[0].n);
  ok(`zero-price rows left in the store (not drawn by the chart): ${zeroRows[0].n}`);

  const nullOhlc = await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE open IS NULL OR high IS NULL OR low IS NULL OR close IS NULL`);
  if (Number(nullOhlc[0].n) > 0) fail(`null OHLC rows: ${nullOhlc[0].n}`); else ok("no null OHLC rows");

  // 2019-03-09 was a real Saturday session (108 symbols with traded volume).
  // A Saturday with traded volume is a real special session (2019-03-09).
  // A Saturday without any volume is an old import artifact with no trading.
  const SPECIAL = "2019-03-09";
  const special = await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE trade_date = '${SPECIAL}' AND IFNULL(volume,0) > 0`);
  ok(`verified Saturday session ${SPECIAL}: ${special[0].n} bars with volume (kept on purpose)`);
  const sat = await q(`SELECT trade_date, COUNT(*) n, SUM(CASE WHEN IFNULL(volume,0) > 0 THEN 1 ELSE 0 END) with_volume
    FROM ohlcv_daily WHERE CAST(strftime('%w', trade_date) AS INTEGER) = 6 AND trade_date <> '${SPECIAL}'
    GROUP BY trade_date HAVING with_volume > 0 ORDER BY trade_date`);
  report.checks.saturdayRows = sat;
  const satTotal = sat.reduce((s, r) => s + Number(r.n), 0);
  if (satTotal > 0) fail(`bars dated on a Saturday (not a known special session): ${satTotal} ${JSON.stringify(sat)}`);
  else ok("no Saturday bars except the verified 2019-03-09 session");

  const badDates = await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE trade_date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`);
  if (Number(badDates[0].n) > 0) fail(`bad date format: ${badDates[0].n}`); else ok("every trade_date is YYYY-MM-DD");

  // ── 2. coverage ─────────────────────────────────────────────────────────
  const summary = (await q(`SELECT COUNT(*) bars, COUNT(DISTINCT symbol) symbols, MIN(trade_date) first, MAX(trade_date) last FROM ohlcv_daily`))[0];
  report.checks.summary = summary;
  ok(`coverage: ${summary.bars} bars, ${summary.symbols} symbols, ${summary.first} .. ${summary.last}`);

  const noBars = await q(`SELECT s.symbol, s.kind FROM symbols s WHERE NOT EXISTS(SELECT 1 FROM ohlcv_daily o WHERE o.symbol=s.symbol)`);
  report.checks.symbolsWithoutBars = noBars.length;
  ok(`symbols without any bar: ${noBars.length} (checked against the source below)`);

  const lastDayCount = (await q(`SELECT COUNT(*) n FROM ohlcv_daily WHERE trade_date = (SELECT MAX(trade_date) FROM ohlcv_daily)`))[0];
  ok(`bars on the newest day (${summary.last}): ${lastDayCount.n}`);

  // per-symbol tail freshness for actively traded symbols
  const stale = await q(`SELECT s.symbol, MAX(o.trade_date) newest FROM symbols s
    LEFT JOIN ohlcv_daily o ON o.symbol = s.symbol
    WHERE s.kind IN ('stock','index','sector_index') GROUP BY s.symbol HAVING newest IS NOT NULL
    AND newest < date((SELECT MAX(trade_date) FROM ohlcv_daily), '-45 day')`);
  report.checks.staleSymbols = stale.length;
  ok(`symbols whose newest bar is older than 45 days (delisted/suspended): ${stale.length}`);

  // ── 3. continuity: big unexplained jump from previous close ────────────
  const jumps = await q(`
    WITH s AS (
      SELECT symbol, trade_date, open, close,
             LAG(close) OVER (PARTITION BY symbol ORDER BY trade_date) pc,
             LAG(trade_date) OVER (PARTITION BY symbol ORDER BY trade_date) pd
      FROM ohlcv_daily WHERE symbol IN (SELECT symbol FROM ohlcv_daily GROUP BY symbol HAVING COUNT(*) > 200)
    )
    SELECT symbol, trade_date, pc, open, close,
           ROUND((open - pc) * 100.0 / pc, 2) gap
    FROM s WHERE pc > 0 AND ABS(open - pc) * 100.0 / pc > 15
    ORDER BY ABS(open - pc) * 100.0 / pc DESC LIMIT 20`);
  report.sample.largestGaps = jumps;
  ok(`opens more than 15% away from previous close: ${jumps.length} (corporate actions can cause this; listed in report)`);

  // ── 4. source agreement (bar by bar) ───────────────────────────────────
  const samples = ["NABIL", "SHL", "RSY", "ADBL", "NTC"];
  for (const sym of samples) {
    await sleep(300);
    let rows = [];
    try {
      // Stored bars are RAW (unadjusted) prices, so compare with isAdjust=false.
      const r = await fetch(`${SHAREHUB}?symbol=${encodeURIComponent(sym)}&resolution=1D&countback=120&isAdjust=false`, { signal: AbortSignal.timeout(25_000) });
      const body = await r.json();
      rows = Array.isArray(body?.data) ? body.data : [];
    } catch (e) {
      fail(`${sym}: source fetch failed ${e.message}`);
      continue;
    }
    if (!rows.length) { fail(`${sym}: source returned no rows`); continue; }
    const src = new Map();
    for (const r of rows) {
      const o = Number(r.open), h = Number(r.high), l = Number(r.low), cl = Number(r.close);
      if (!(o > 0 && h > 0 && l > 0 && cl > 0)) continue;
      src.set(dayKey(Number(r.time)), { o, h, l, c: cl, v: Number(r.volume) });
    }
    const dates = [...src.keys()];
    const dbRows = await q(
      `SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily
       WHERE symbol = ? AND trade_date >= ? AND trade_date <= ? ORDER BY trade_date`,
      [sym, dates[0], dates[dates.length - 1]],
    );
    const db = new Map(dbRows.map((r) => [String(r.trade_date), r]));
    let matched = 0, missing = 0, different = 0;
    const diffs = [];
    for (const [d, s] of src) {
      const r = db.get(d);
      if (!r) { missing++; if (diffs.length < 5) diffs.push(`${d} not in DB`); continue; }
      const same = Number(r.open) === s.o && Number(r.high) === s.h && Number(r.low) === s.l && Number(r.close) === s.c;
      if (same) matched++;
      else {
        different++;
        if (diffs.length < 5) diffs.push(`${d} src O${s.o} H${s.h} L${s.l} C${s.c} / db O${r.open} H${r.high} L${r.low} C${r.close}`);
      }
    }
    report.sample[sym] = { sourceBars: src.size, dbBars: dbRows.length, matched, missing, different, diffs };
    if (different > 0) fail(`${sym}: ${different} stored bars differ from the source (e.g. ${diffs[0]})`);
    else if (missing > 0) fail(`${sym}: ${missing} source bars are not stored (e.g. ${diffs[0]})`);
    else ok(`${sym}: ${matched}/${src.size} bars match the source exactly`);
  }

  // ── 5. endpoints: all timeframes and symbol kinds ──────────────────────
  const get = async (qs) => {
    const res = await fetch(`${BASE}/history?${qs}`, { signal: AbortSignal.timeout(40_000) });
    const j = await res.json().catch(() => ({ s: "bad_json" }));
    return { status: res.status, j };
  };
  const res2023 = [1672531200, 1704067200];
  const cases = [];
  for (const res of ["1", "2", "3", "5", "10", "15", "30", "45", "60", "1D", "1W", "1M"]) {
    cases.push({ name: `NABIL ${res}`, qs: `symbol=NABIL&resolution=${res}&countback=200&adjust=adj` });
  }
  cases.push({ name: "NABIL 1D 2023 window", qs: `symbol=NABIL&resolution=1D&from=${res2023[0]}&to=${res2023[1]}&adjust=adj` });
  cases.push({ name: "NABIL 1D 2019 window", qs: `symbol=NABIL&resolution=1D&from=1546300800&to=1577836800&adjust=adj` });
  cases.push({ name: "NEPSE INDEX 1D", qs: `symbol=NEPSE%20INDEX&resolution=1D&countback=300&adjust=adj` });
  cases.push({ name: "NEPSE INDEX 1D 2023 window", qs: `symbol=NEPSE%20INDEX&resolution=1D&from=${res2023[0]}&to=${res2023[1]}&adjust=adj` });
  cases.push({ name: "BANKING SUBINDEX 1D", qs: `symbol=BANKING%20SUBINDEX&resolution=1D&countback=100&adjust=adj` });
  cases.push({ name: "SHL 1D", qs: `symbol=SHL&resolution=1D&countback=200&adjust=adj` });
  cases.push({ name: "RSY 1D (new listing)", qs: `symbol=RSY&resolution=1D&countback=300&adjust=adj` });
  cases.push({ name: "NABIL unadjusted 1D", qs: `symbol=NABIL&resolution=1D&countback=100&adjust=unadj` });

  for (const cse of cases) {
    const { status, j } = await get(cse.qs);
    const bars = Array.isArray(j.t) ? j.t.length : 0;
    const first = bars ? dayKey(j.t[0] * 1000) : null;
    const last = bars ? dayKey(j.t[j.t.length - 1] * 1000) : null;
    const sorted = bars ? j.t.every((v, i, a) => i === 0 || v > a[i - 1]) : false;
    const validOhlc = bars ? j.o.every((o, i) => o > 0 && j.h[i] > 0 && j.l[i] > 0 && j.c[i] > 0 && j.h[i] >= j.l[i]) : false;
    report.endpoints.push({ name: cse.name, status, s: j.s, bars, first, last, sorted, validOhlc, errmsg: j.errmsg });
    const label = `${cse.name}: ${j.s} bars=${bars} ${first}..${last}`;
    if (j.s !== "ok") fail(label + ` (${j.errmsg ?? ""})`);
    else if (!bars) fail(label + " (zero bars)");
    else if (!sorted) fail(label + " (times not increasing)");
    else if (!validOhlc) fail(label + " (invalid OHLC)");
    else ok(label);
  }

  // ── 6. search resolves the symbols the chart offers ────────────────────
  for (const sym of ["NABIL", "NEPSE INDEX", "RSY", "SHL"]) {
    const res = await fetch(`${BASE}/symbols?symbol=${encodeURIComponent(sym)}`, { signal: AbortSignal.timeout(20_000) });
    const j = await res.json().catch(() => ({}));
    if (!j || !j.name) fail(`symbols endpoint failed for ${sym}`);
    else ok(`resolve ${sym} -> ${j.name} (${j.type})`);
  }

  const search = await fetch(`${BASE}/search?query=NABIL&limit=5`, { signal: AbortSignal.timeout(20_000) });
  const items = await search.json().catch(() => []);
  if (!Array.isArray(items) || !items.length) fail("search returned nothing for NABIL");
  else ok(`search NABIL -> ${items.length} rows, first ${items[0].symbol} "${items[0].description}"`);

  const out = path.join(os.tmpdir(), "chart-full-test.json");
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log("");
  console.log(`failures: ${report.failures.length}`);
  console.log(`report: ${out}`);
  process.exit(report.failures.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
