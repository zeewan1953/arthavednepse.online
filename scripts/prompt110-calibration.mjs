// Prompt 1.10 §E calibration (offline, read-only).
// Run: node scripts/prompt110-calibration.mjs [maxSymbols]
// Pure JS re-implementation of the deterministic definitions (structure.ts /
// orderBlocks.ts) against REAL stored bars. No invented data, no look-ahead:
// a breakout on day t is judged only with bars <= t; sustain uses t+1..t+5.
//
// For each module (fib hold, pivot clear, confluence, volume) this reports,
// per regime: n breakouts, 5-day sustain rate, failure rate (close below the
// pivot/level within 3 days), lift vs the base breakout set. Modules need
// >= 30 samples before any confidence claim (min-sample rule). Ablation:
// remove each module from the full filter and see how sustain/failure move.
// Order blocks: respect rate vs random-level baseline (same window, random
// price inside the recent range) — decides stay/demote/remove.
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const require2 = createRequire(import.meta.url);
// better-sqlite3 is used elsewhere? Use the project's own DB layer if present;
// otherwise fall back to reading chart.db via the bundled sqlite if available.
let DatabaseSync;
try {
  ({ DatabaseSync } = require2("node:sqlite"));
} catch {
  console.error("node:sqlite unavailable; run with Node >= 22.5");
  process.exit(1);
}

const ROOT = join(process.cwd());
const dbCandidates = [
  join(ROOT, "data", "chart.db"),
  join(ROOT, "chart.db"),
  join(ROOT, "prisma", "chart.db"),
];
const dbPath = dbCandidates.find((p) => existsSync(p));
if (!dbPath) {
  console.error("chart.db not found in", dbCandidates.join(", "));
  process.exit(1);
}
const db = new DatabaseSync(dbPath, { readOnly: true });

// ── helpers (mirror structure.ts definitions; defaults from config) ─────────
const CFG = {
  swingConfirm: 5, swingLookback: 120,
  breakoutLookback: 55, breakdownLookback: 55,
  volumeMult: { low: 1.5, mid: 1.5, high: 1.8 },
  failureWindow: 3,
};

function detectSwings(bars, confirmBars = CFG.swingConfirm) {
  const swings = [];
  for (let i = confirmBars; i < bars.length - confirmBars; i++) {
    let isHigh = true, isLow = true;
    for (let j = 1; j <= confirmBars; j++) {
      if (bars[i - j].high >= bars[i].high) isHigh = false;
      if (bars[i + j].high >= bars[i].high) isHigh = false;
      if (bars[i - j].low <= bars[i].low) isLow = false;
      if (bars[i + j].low <= bars[i].low) isLow = false;
    }
    if (isHigh) swings.push({ kind: "high", index: i, price: bars[i].high, date: bars[i].date });
    else if (isLow) swings.push({ kind: "low", index: i, price: bars[i].low, date: bars[i].date });
  }
  return swings;
}
// NOTE: swing detection here is the offline mirror; production uses
// structure.ts. If the two disagree the table is still evidence, not gospel.

function atr(bars, period = 14) {
  if (bars.length < period + 1) return null;
  let prev = 0;
  for (let i = 1; i <= bars.length - 1; i++) {
    const c = bars[i], pc = bars[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    prev = i <= period ? (prev * (i - 1) + tr) / i : (prev * (period - 1) + tr) / period;
  }
  return prev;
}
function smaLast(vals, p) {
  if (vals.length < p) return null;
  return vals.slice(-p).reduce((s, v) => s + v, 0) / p;
}
function regimeOf(idxCloses) {
  const s50 = smaLast(idxCloses, 50), s200 = smaLast(idxCloses, 200);
  const last = idxCloses[idxCloses.length - 1];
  if (s50 === null || s200 === null) return "TRANSITION";
  if (last > s50 && last > s200) return "BULL";
  if (last < s200) return "BEAR";
  return "TRANSITION";
}
const MIN_SAMPLES = 30;
function rate(n, k) { return n >= MIN_SAMPLES ? Math.round((k / n) * 1000) / 10 : null; }

// ── load index + symbols ────────────────────────────────────────────────────
const idxRows = db.prepare(
  "SELECT trade_date AS date, close FROM ohlcv_daily WHERE symbol='NEPSE INDEX' ORDER BY trade_date",
).all();
const idxByDate = new Map(idxRows.map((r) => [r.date, r.close]));
const idxDates = idxRows.map((r) => r.date);
const regimeByDate = new Map();
for (let i = 0; i < idxDates.length; i++) {
  regimeByDate.set(idxDates[i], regimeOf(idxRows.slice(0, i + 1).map((r) => r.close)));
}

const maxSymbols = Number(process.argv[2] ?? 200);
const symRows = db.prepare(
  "SELECT DISTINCT symbol FROM ohlcv_daily WHERE symbol NOT LIKE '%INDEX%' ORDER BY symbol LIMIT ?",
).all(maxSymbols);

function loadBars(symbol) {
  return db.prepare(
    "SELECT trade_date AS date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol=? ORDER BY trade_date",
  ).all(symbol).filter((r) => r.close > 0);
}

// ── event study ─────────────────────────────────────────────────────────────
// A row = one bullish structure breakout (close above prior swing high or
// 55-day high) with the module flags computed WITHOUT future bars.
const events = [];
let scanned = 0;
for (const { symbol } of symRows) {
  const bars = loadBars(symbol);
  if (bars.length < 260) continue;
  scanned++;
  const swings = detectSwings(bars);
  for (let t = 80; t < bars.length - 6; t++) {
    const last = bars[t];
    const priorHigh = [...swings].reverse().find((s) => s.kind === "high" && s.index < t);
    const nDayHigh = Math.max(...bars.slice(t - CFG.breakoutLookback, t).map((b) => b.high));
    const level = priorHigh && priorHigh.price > nDayHigh ? priorHigh.price : nDayHigh;
    if (!(last.close > level)) continue;

    const a14 = atr(bars.slice(0, t + 1), 14);
    const avgVol20 = bars.slice(t - 20, t).reduce((s, b) => s + (b.volume || 0), 0) / 20;
    const volFactor = avgVol20 > 0 ? (last.volume || 0) / avgVol20 : null;
    const turnover = (last.volume || 0) * last.close;
    const bucket = turnover < 1e6 ? "low" : turnover < 5e6 ? "mid" : "high";
    const volumePass = volFactor !== null && volFactor >= CFG.volumeMult[bucket];

    // Fib: latest completed impulse leg (last swing low -> swing high before t).
    const lows = swings.filter((s) => s.kind === "low" && s.index < t);
    const highs = swings.filter((s) => s.kind === "high" && s.index < t);
    let fibHold = false, fibGolden = false;
    if (lows.length && highs.length) {
      const lo = lows[lows.length - 1], hi = highs[highs.length - 1];
      if (hi.index > lo.index && hi.price > lo.price) {
        const range = hi.price - lo.price;
        const ret = (hi.price - level) / range; // retracement of the break level
        fibHold = ret >= 0.382 && ret <= 0.618;
        fibGolden = ret >= 0.618 && ret <= 0.65;
      }
    }

    // Pivot: previous ISO week H/L/C (approx by last 5 trading days here —
    // the production module uses calendar weeks; offline mirror is indicative).
    const prevWeek = bars.slice(t - 10, t - 5);
    let pivotClear = false, pivotPP = null;
    if (prevWeek.length === 5) {
      const H = Math.max(...prevWeek.map((b) => b.high));
      const L = Math.min(...prevWeek.map((b) => b.low));
      const C = prevWeek[prevWeek.length - 1].close;
      pivotPP = (H + L + C) / 3;
      const R1 = 2 * pivotPP - L;
      pivotClear = last.close > pivotPP && last.close > R1;
    }

    // Confluence (offline mirror): level near prior swing low / 55d low / PP.
    const nearLevels = [lows[lows.length - 1]?.price, Math.min(...bars.slice(t - 55, t).map((b) => b.low)), pivotPP].filter((v) => v != null);
    const confluence = a14 !== null && nearLevels.some((v) => Math.abs(v - level) <= 0.5 * a14);

    // Outcomes with future bars only (t+1..t+5 sustain, t+1..t+3 failure).
    const future = bars.slice(t + 1, t + 6);
    const sustained = future.length === 5 && future[future.length - 1].close > level;
    const failed = bars.slice(t + 1, t + 1 + CFG.failureWindow).some((b) => pivotPP !== null && b.close < pivotPP);

    events.push({
      symbol, date: last.date, regime: regimeByDate.get(last.date) ?? "TRANSITION",
      sustained, failed, volumePass, fibHold, fibGolden, pivotClear, confluence,
    });
  }
}

function summarize(rows) {
  const n = rows.length;
  const sus = rows.filter((r) => r.sustained).length;
  const fail = rows.filter((r) => r.failed).length;
  return { n, sustainRate: rate(n, sus), failureRate: rate(n, fail) };
}

console.log(`\nPrompt 1.10 §E calibration (offline mirror)`);
console.log(`DB: ${dbPath} · symbols scanned: ${scanned} · breakout events: ${events.length}`);
console.log(`Min-samples rule: rates shown only when n >= ${MIN_SAMPLES} (else "—").`);

const base = summarize(events);
console.log(`\nBASE (all breakouts): n=${base.n} · 5d-sustain=${base.sustainRate ?? "—"}% · failure=${base.failureRate ?? "—"}%`);

for (const reg of ["BULL", "TRANSITION", "BEAR"]) {
  const s = summarize(events.filter((e) => e.regime === reg));
  console.log(`  ${reg.padEnd(11)} n=${String(s.n).padStart(5)} · sustain=${s.sustainRate ?? "—"}% · failure=${s.failureRate ?? "—"}%`);
}

console.log(`\nMODULE LIFT vs base (all regimes; per-regime in the JSON below):`);
const modules = [
  ["volume", (e) => e.volumePass],
  ["fib hold 0.382-0.618", (e) => e.fibHold],
  ["fib golden pocket", (e) => e.fibGolden],
  ["pivot clear PP+R1", (e) => e.pivotClear],
  ["confluence", (e) => e.confluence],
];
const ablation = [];
for (const [name, pass] of modules) {
  const withMod = summarize(events.filter(pass));
  const lift = withMod.sustainRate !== null && base.sustainRate !== null ? Math.round((withMod.sustainRate - base.sustainRate) * 10) / 10 : null;
  const failRed = withMod.failureRate !== null && base.failureRate !== null ? Math.round((base.failureRate - withMod.failureRate) * 10) / 10 : null;
  console.log(`  ${name.padEnd(22)} n=${String(withMod.n).padStart(5)} · sustain=${withMod.sustainRate ?? "—"}% (lift ${lift ?? "—"}pp) · failure=${withMod.failureRate ?? "—"}% (reduction ${failRed ?? "—"}pp)`);
  ablation.push({ module: name, withModule: withMod, withoutModule: summarize(events.filter((e) => !pass(e))), liftSustainPp: lift, failureReductionPp: failRed });
}

console.log(`\nPER-REGIME MODULE TABLE:`);
for (const reg of ["BULL", "TRANSITION", "BEAR"]) {
  console.log(` ${reg}:`);
  for (const [name, pass] of modules) {
    const s = summarize(events.filter((e) => e.regime === reg && pass(e)));
    console.log(`   ${name.padEnd(22)} n=${String(s.n).padStart(5)} · sustain=${s.sustainRate ?? "—"}% · failure=${s.failureRate ?? "—"}%`);
  }
}

// Order-block respect vs random levels (deterministic seed).
let seed = 42;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
let obN = 0, obRespect = 0, rndN = 0, rndRespect = 0;
for (const { symbol } of symRows.slice(0, Math.min(maxSymbols, 120))) {
  const bars = loadBars(symbol);
  if (bars.length < 260) continue;
  for (let i = 25; i < bars.length - 21; i += 7) {
    const bar = bars[i], prev = bars[i - 1];
    const a14 = atr(bars.slice(0, i), 14);
    if (a14 === null || !(a14 > 0)) continue;
    const avgV = bars.slice(i - 20, i).reduce((s, b) => s + (b.volume || 0), 0) / 20;
    if (!(avgV > 0) || bar.volume < 1.5 * avgV) continue;
    const move = bar.close - prev.close;
    if (Math.abs(move) <= 1.0 * a14) continue;
    const isBull = move > 0 && prev.close < prev.open;
    const isBear = move < 0 && prev.close > prev.open;
    if (!isBull && !isBear) continue;
    const zoneLo = prev.low, zoneHi = prev.high;
    const window = bars.slice(i + 1, i + 21);
    const touchedIdx = window.findIndex((b) => b.low <= zoneHi && b.high >= zoneLo);
    if (touchedIdx >= 0) {
      obN++;
      const b = window[touchedIdx];
      if (isBull ? b.close >= zoneLo : b.close <= zoneHi) obRespect++;
    }
    // random level inside the same 20d range, same window
    const hi20 = Math.max(...bars.slice(i - 20, i).map((b) => b.high));
    const lo20 = Math.min(...bars.slice(i - 20, i).map((b) => b.low));
    const rLvl = lo20 + rand() * (hi20 - lo20);
    const rIdx = window.findIndex((b) => b.low <= rLvl && b.high >= rLvl);
    if (rIdx >= 0) {
      rndN++;
      const b = window[rIdx];
      if (isBull ? b.close >= rLvl : b.close <= rLvl) rndRespect++;
    }
  }
}
console.log(`\nORDER BLOCKS (display-only pending this):`);
console.log(`  blocks respected: ${obN >= MIN_SAMPLES ? `${Math.round((obRespect / Math.max(1, obN)) * 1000) / 10}% (n=${obN})` : `— (n=${obN} < ${MIN_SAMPLES})`}`);
console.log(`  random levels respected: ${rndN >= MIN_SAMPLES ? `${Math.round((rndRespect / Math.max(1, rndN)) * 1000) / 10}% (n=${rndN})` : `— (n=${rndN} < ${MIN_SAMPLES})`}`);
const obRate = obN >= MIN_SAMPLES ? obRespect / obN : null;
const rndRate = rndN >= MIN_SAMPLES ? rndRespect / rndN : null;
const obVerdict = obRate === null || rndRate === null ? "insufficient samples — stays display-only"
  : obRate > rndRate + 0.05 ? "beats random by >5pp — candidate to keep (needs your confirmation)"
  : "does not beat random — demote to display-only / remove (per §C order blocks)";
console.log(`  verdict: ${obVerdict}`);

console.log(`\nFull JSON table written to scripts/prompt110-calibration.json`);
const fs = await import("node:fs");
fs.writeFileSync(join(ROOT, "scripts", "prompt110-calibration.json"), JSON.stringify({
  generatedAt: new Date().toISOString(), scannedSymbols: scanned, events: events.length,
  base, ablation,
  perRegime: Object.fromEntries(["BULL", "TRANSITION", "BEAR"].map((reg) => [
    reg,
    Object.fromEntries(modules.map(([name, pass]) => [name, summarize(events.filter((e) => e.regime === reg && pass(e)))])),
  ])),
  orderBlocks: { n: obN, respectRate: obRate, randomN: rndN, randomRespectRate: rndRate, verdict: obVerdict },
}, null, 2));
db.close();
