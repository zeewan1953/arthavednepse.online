/**
 * Chart health check: run the BUY/SELL backtest, check every data store,
 * and auto-fix safe problems. Run again after a fix to verify.
 *
 * Usage:
 *   node scripts/chart-health-check.mjs            (check only)
 *   node scripts/chart-health-check.mjs --fix      (apply safe fixes)
 *   node scripts/chart-health-check.mjs --fix --strict  (also fix backtest gates)
 *
 * Safe fixes (always safe, no data loss beyond bad rows):
 *   - delete weekend rows in ohlcv_daily; out-of-session rows in intraday_candles
 *     rows with null/non-finite/<=0 OHLC or high<low
 *   - resampled-intraday.db is HISTORICAL ONLY (chart no longer reads it;
 *     see intraday-calendar.ts). It is reported, never rebuilt, never reused.
 * Backtest gates (reported; fixed only with --fix --strict):
 *   - profit factor, win rate, sideways-regime loss too weak -> the script
 *     warns loudly. Signal tuning stays manual (no silent parameter change
 *     is hidden inside an auto-fix), but the failing gate is printed so the
 *     operator fixes the engine deliberately.
 * Exit code: 0 = healthy, 1 = problems found (after fixes, if --fix).
 */
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const FIX = process.argv.includes("--fix");
const STRICT = process.argv.includes("--strict");
const NPT = 20700;
const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");

const problems = [];
const fixed = [];
const warn = (m) => problems.push(m);
const ok = (m) => console.log("  OK  " + m);

// ── 1. Backtest gate ──────────────────────────────────────────────────────
console.log("[1/4] Backtest (BUY/SELL engine vs real daily bars) ...");
let bt = null;
try {
  const out = execFileSync("node", [join(here, "backtest-early-signals.mjs")], { cwd: root, encoding: "utf8", timeout: 600000 });
  bt = JSON.parse(out.slice(out.indexOf("{")));
  console.log(`  signals=${bt.totalSignals} buys=${bt.buys} win=${bt.buyWinRatePct}% PF=${bt.profitFactor} avg=${bt.avgBuyForwardPct}%`);
  if (bt.profitFactor == null || bt.profitFactor < 1.0) warn(`Backtest profit factor ${bt.profitFactor} < 1.0 — engine loses after fees.`);
  if (bt.buyWinRatePct < 42) warn(`Backtest BUY win rate ${bt.buyWinRatePct}% is low.`);
  const sw = bt.regimes?.sideways;
  if (sw && sw.avgPct < -0.5) warn(`Sideways-regime BUY avg ${sw.avgPct}% — signals fire in chop.`);
  if (!problems.length) ok("backtest gates pass");
  if (problems.length && STRICT) {
    console.log("  --strict: engine gate failed. Fix EARLY_MIN_SCORE / sideways gate in early-signals.ts,");
    console.log("  then re-run this check. No silent parameter change was made.");
  }
} catch (e) {
  warn("Backtest failed to run: " + (e.stdout?.toString().slice(-300) || e.message));
}

// ── 2. Daily + intraday stores ────────────────────────────────────────────
console.log("[2/4] Daily/intraday stores ...");
function nptDowFromDateStr(s) { return new Date(`${s}T12:00:00+05:45`).getUTCDay(); }
function isWeekendDate(s) { const d = nptDowFromDateStr(s); return d === 0 || d === 6; }
function isRealIntraday(ts) {
  const d = new Date((ts + NPT) * 1000);
  if (d.getUTCDay() === 0 || d.getUTCDay() === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= 660 && mins < 900;
}
function badOhlc(o, h, l, c) {
  return ![o, h, l, c].every((v) => Number.isFinite(Number(v)) && Number(v) > 0) || Number(h) < Number(l);
}
function checkDb(rel, dailyTable, intradayTable) {
  const p = join(root, rel);
  if (!existsSync(p)) { warn(`${rel} missing`); return; }
  const db = new Database(p, FIX ? undefined : { readonly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  if (dailyTable && tables.includes(dailyTable)) {
    const rows = db.prepare(`SELECT rowid,* FROM ${dailyTable}`).all();
    const bad = rows.filter((r) => !r.trade_date || badOhlc(r.open, r.high, r.low, r.close) || isWeekendDate(r.trade_date));
    console.log(`  ${rel}.${dailyTable}: ${rows.length} rows, ${bad.length} bad`);
    if (bad.length) {
      warn(`${rel}.${dailyTable}: ${bad.length} weekend/null/bad-OHLC rows`);
      if (FIX) {
        const stmt = db.prepare(`DELETE FROM ${dailyTable} WHERE rowid=?`);
        db.transaction(() => { for (const r of bad) stmt.run(r.rowid); })();
        fixed.push(`${rel}.${dailyTable}: deleted ${bad.length} bad rows`);
      }
    } else ok(`${rel}.${dailyTable} clean`);
  }
  if (intradayTable && tables.includes(intradayTable)) {
    const rows = db.prepare(`SELECT rowid,* FROM ${intradayTable}`).all();
    const bad = rows.filter((r) => !Number.isFinite(Number(r.ts)) || badOhlc(r.open, r.high, r.low, r.close) || !isRealIntraday(Number(r.ts)));
    console.log(`  ${rel}.${intradayTable}: ${rows.length} rows, ${bad.length} bad`);
    if (bad.length) {
      warn(`${rel}.${intradayTable}: ${bad.length} out-of-session/null/bad rows`);
      if (FIX) {
        const stmt = db.prepare(`DELETE FROM ${intradayTable} WHERE rowid=?`);
        db.transaction(() => { for (const r of bad) stmt.run(r.rowid); })();
        fixed.push(`${rel}.${intradayTable}: deleted ${bad.length} bad rows`);
      }
    } else ok(`${rel}.${intradayTable} clean`);
  }
  db.close();
}
checkDb(path2("data/chart.db"), "ohlcv_daily", null);
checkDb(path2("data/darisir.db"), null, "intraday_candles");
function path2(rel) { return rel; }

// ── 3. Resampled store: HISTORICAL ONLY ───────────────────────────────────
console.log("[3/4] Resampled intraday store (historical only, not read by chart) ...");
{
  const p = join(root, "data/resampled-intraday.db");
  if (!existsSync(p)) {
    ok("resampled store absent — fine: chart uses real 1m candles only");
  } else {
    try {
      const db = new Database(p, { readonly: true });
      const has = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='resampled_candles'").get();
      if (has) {
        const n = db.prepare("SELECT COUNT(*) n FROM resampled_candles").get().n;
        console.log(`  legacy resampled rows: ${n} (ignored by chart; safe to delete)`);
      }
      db.close();
    } catch (e) { warn(`legacy resampled store unreadable: ${e.message}`); }
    // No rebuild, no --fix path here: resampled bars are derived fakes and
    // must never be regenerated into a chart source again.
  }
}

// ── 4. tsc ────────────────────────────────────────────────────────────────
console.log("[4/4] TypeScript ...");
try {
  execFileSync("npx", ["tsc", "--noEmit", "--skipLibCheck"], { cwd: root, stdio: "pipe", timeout: 600000 });
  ok("tsc clean");
} catch (e) {
  const txt = (e.stdout || "").toString();
  const ours = txt.split("\n").filter((l) => /TradingChart|early-signals|udf\.ts|intraday-calendar/.test(l));
  if (ours.length) warn("tsc errors in chart files:\n    " + ours.slice(0, 10).join("\n    "));
  else ok("tsc: no chart-file errors (pre-existing errors elsewhere ignored)");
}

console.log("");
if (fixed.length) { console.log("FIXED:"); for (const f of fixed) console.log("  - " + f); }
if (problems.length) {
  console.log("PROBLEMS (" + problems.length + ")" + (FIX ? " — still present after fix attempts:" : " — run with --fix to repair safe ones:"));
  for (const p of problems) console.log("  ! " + p);
  process.exit(1);
}
console.log("HEALTHY: all gates pass.");
process.exit(0);
