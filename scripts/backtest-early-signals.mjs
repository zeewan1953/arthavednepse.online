/**
 * Backtest for earlyBuySellSignals on real NEPSE daily bars.
 * Usage: node scripts/backtest-early-signals.mjs
 * Prints aggregate + per-regime stats. Fees/slippage applied.
 */
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

// Load the TS source of early-signals + its deps by transpiling on the fly
// with the project's own typescript compiler API (no new dependency).
const ts = createRequire(import.meta.url)("typescript");
function loadTs(entry) {
  const cache = {};
  function compile(path) {
    if (cache[path]) return cache[path].exports;
    const src = readFileSync(path, "utf8");
    const { outputText } = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const mod = { exports: {} };
    cache[path] = mod;
    const require2 = (spec) => {
      if (spec.startsWith(".")) {
        const base = join(dirname(path), spec);
        for (const cand of [base + ".ts", base + "/index.ts"]) {
          if (existsSync(cand)) return compile(cand);
        }
        throw new Error("cannot resolve " + spec + " from " + path);
      }
      return createRequire(path)(spec);
    };
    new Function("module", "exports", "require", outputText)(mod, mod.exports, require2);
    return mod.exports;
  }
  return compile(entry);
}

const { earlyBuySellSignals } = loadTs(join(root, "src/lib/charting/early-signals.ts"));

const Database = createRequire(import.meta.url)("better-sqlite3");
const db = new Database(join(root, "data/chart.db"), { readonly: true });
const rows = db.prepare(
  "SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date"
).all();
db.close();

const bySymbol = new Map();
for (const r of rows) {
  if (!bySymbol.has(r.symbol)) bySymbol.set(r.symbol, []);
  bySymbol.get(r.symbol).push(r);
}

const FEE = 0.006; // 0.6% round-trip-ish (brokerage+fees+slippage buffer)
const HOLD = 10;

let totalSignals = 0, buys = 0, sells = 0, confirmed = 0;
let wins = 0, grossWin = 0, grossLoss = 0;
let drawdownPeak = 0, equity = 0, maxEq = 0;
const regimeStats = {};
const fwd = []; // forward return after BUY (10 bars), net of fee
const fwdSell = []; // forward return after SELL (10 bars), net of fee

for (const [symbol, list] of bySymbol) {
  if (list.length < 200) continue;
  const bars = list.map((r) => ({
    t: Math.floor(new Date(r.trade_date + "T00:00:00Z").getTime() / 1000),
    o: Number(r.open), h: Number(r.high), l: Number(r.low),
    c: Number(r.close), v: Number(r.volume ?? 0),
  }));
  const sigs = earlyBuySellSignals(bars);
  for (const s of sigs) {
    totalSignals++;
    if (s.side === "BUY") buys++; else sells++;
    if (s.tier === "confirmed") confirmed++;
    const i = s.index;
    if (i + HOLD >= bars.length) continue;
    const entry = bars[i].c;
    const exitP = bars[i + HOLD].c;
    const ret = (exitP - entry) / entry - FEE;
    if (s.side === "BUY") {
      fwd.push(ret);
      // simple equity curve per signal (overlapping, indicative only)
      equity += ret * 100;
      if (equity > maxEq) maxEq = equity;
      if (ret > 0) { wins++; grossWin += ret; } else grossLoss += Math.abs(ret);
      // regime by 50-bar trend at signal
      const ma50 = bars.slice(Math.max(0, i - 50), i + 1).reduce((a, b) => a + b.c, 0) / Math.min(51, i + 1);
      const reg = entry > ma50 * 1.02 ? "bullish" : entry < ma50 * 0.98 ? "bearish" : "sideways";
      const rs = (regimeStats[reg] ||= { n: 0, win: 0, sum: 0 });
      rs.n++; if (ret > 0) rs.win++; rs.sum += ret;
    } else {
      fwdSell.push(-ret); // SELL good if price falls: report as avoidance gain
    }
  }
}

const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const avgWin = wins ? grossWin / wins : 0;
const losses = fwd.length - wins;
const avgLoss = losses ? grossLoss / losses : 0;
console.log(JSON.stringify({
  symbolsScanned: bySymbol.size,
  totalSignals, buys, sells, confirmed,
  buysWithForwardWindow: fwd.length,
  buyWinRatePct: fwd.length ? +(100 * wins / fwd.length).toFixed(1) : 0,
  avgBuyForwardPct: +(100 * mean(fwd)).toFixed(2),
  avgSellAvoidancePct: +(100 * mean(fwdSell)).toFixed(2),
  profitFactor: grossLoss > 0 ? +(grossWin / grossLoss).toFixed(2) : null,
  avgWinPct: +(100 * avgWin).toFixed(2),
  avgLossPct: +(100 * avgLoss).toFixed(2),
  regimes: Object.fromEntries(Object.entries(regimeStats).map(([k, v]) => [k, { n: v.n, winPct: +(100 * v.win / v.n).toFixed(1), avgPct: +(100 * v.sum / v.n).toFixed(2) }])),
  note: "10-bar forward return after BUY, net of 0.6% fee/slippage buffer. Indicative, overlapping signals.",
}, null, 2));
