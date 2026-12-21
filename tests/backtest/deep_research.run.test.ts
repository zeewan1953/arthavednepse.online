/**
 * Deep research: test several long-only strategy families and exits with real costs.
 * Read-only. Run: LAB=1 npx vitest run tests/backtest/deep_research.run.test.ts
 */
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction } from "@/lib/backtest/corporateActions";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit/lab");
const CAP = 100_000;
const RISK = 1000;
const SLIP = 0.001;
const LIQ = 1_000_000;

type Bar = { d: string; o: number; h: number; l: number; c: number; v: number };
type Ind = {
  closes: number[]; vols: number[]; turnover: number[];
  s20: number[]; s50: number[]; rsi14: number[]; atr14: number[];
  std20: number[]; high20: number[]; volSma20: number[];
};

const data = new Map<string, Bar[]>();
const inds = new Map<string, Ind>();
const sectors = new Map<string, string>();

function fileUrl(name: string) { return `file:${path.join(ROOT, "data", name).replace(/\\/g, "/")}`; }
function fmt(v: any, d = 2) { return v == null ? "n/a" : Number(v).toFixed(d); }
function table(rows: any[], cols: { key: string; head: string; fmt?: (v: any) => string }[]) {
  return `| ${cols.map((c) => c.head).join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |\n` +
    rows.map((r) => `| ${cols.map((c) => (c.fmt ? c.fmt(r[c.key]) : String(r[c.key] ?? ""))).join(" | ")} |`).join("\n");
}

function precompute(bars: Bar[]): Ind {
  const n = bars.length;
  const closes = bars.map((b) => b.c);
  const vols = bars.map((b) => b.v);
  const turnover = bars.map((b) => b.c * b.v);
  const s20 = new Array(n).fill(NaN), s50 = new Array(n).fill(NaN), std20 = new Array(n).fill(NaN);
  const high20 = new Array(n).fill(NaN), volSma20 = new Array(n).fill(NaN);
  const rsi14 = new Array(n).fill(NaN), atr14 = new Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (i >= 19) {
      let s = 0, sv = 0, st = 0, hi = -Infinity;
      for (let j = i - 19; j <= i; j++) { s += closes[j]; sv += vols[j]; st += turnover[j]; hi = Math.max(hi, bars[j].h); }
      const m = s / 20;
      s20[i] = m; volSma20[i] = sv / 20; high20[i] = hi;
      let sd = 0; for (let j = i - 19; j <= i; j++) sd += (closes[j] - m) ** 2;
      std20[i] = Math.sqrt(sd / 20);
      if (!isFinite(std20[i])) std20[i] = 0;
    }
    if (i >= 49) { let s = 0; for (let j = i - 49; j <= i; j++) s += closes[j]; s50[i] = s / 50; }
    if (i >= 14) {
      let g = 0, l = 0;
      for (let j = i - 13; j <= i; j++) { const d = closes[j] - closes[j - 1]; if (d > 0) g += d; else l -= d; }
      rsi14[i] = l === 0 ? 100 : 100 - 100 / (1 + (g / 14) / (l / 14));
      let tr = 0;
      for (let j = i - 13; j <= i; j++) tr += Math.max(bars[j].h - bars[j].l, Math.abs(bars[j].h - bars[j - 1].c), Math.abs(bars[j].l - bars[j - 1].c));
      atr14[i] = tr / 14;
    }
  }
  return { closes, vols, turnover, s20, s50, rsi14, atr14, std20, high20, volSma20 };
}

function fees(side: "BUY" | "SELL", value: number) {
  const sebon = value * 0.00015;
  const brokerage = Math.max(50, value * (value >= 500_000 ? 0.0015 : 0.003));
  const dp = side === "SELL" ? 25 : 0;
  return sebon + brokerage + dp;
}

type Trade = { symbol: string; sector: string; entry: string; exitDate: string; net: number; r: number; mfe: number; mae: number; hold: number; exitReason: string };

function simulate(symbol: string, sector: string, bars: Bar[], ind: Ind, entries: number[], exitMode: "r05" | "r075" | "r1" | "r2" | "r3" | "trail", holdMax = 20): Trade[] {
  const out: Trade[] = [];
  for (const i of entries) {
    if (i + 2 >= bars.length) continue;
    const fill = bars[i + 1];
    const gap = Math.abs(fill.o - bars[i].c) / bars[i].c;
    if (gap > 0.10 || !(fill.o > 0)) continue;
    const entry = fill.o * (1 + SLIP);
    const a = ind.atr14[i];
    if (!isFinite(a) || a <= 0) continue;
    const structure = Math.min(bars[i].l, bars[i - 1].l, bars[i - 2].l);
    let sl = Math.max(entry - 1.5 * a, structure);
    if (!(sl > 0 && sl < entry)) continue;
    const risk = entry - sl;
    const qty = Math.floor(RISK / risk);
    if (qty <= 0 || qty * entry < 5000) continue;
    const targetR = exitMode === "r05" ? 0.5 : exitMode === "r075" ? 0.75 : exitMode === "p07" ? 0.7 : exitMode === "p08" ? 0.8 : exitMode === "r1" ? 1 : exitMode === "r2" ? 2 : 3;
    const target = entry + targetR * risk;
    let trailed = sl;
    let exit = bars[Math.min(i + 1 + holdMax, bars.length - 1)].c;
    let exitIdx = Math.min(i + 1 + holdMax, bars.length - 1);
    let reason = "TIME";
    let bestHigh = -Infinity, worstLow = Infinity;
    for (let j = i + 1; j < bars.length; j++) {
      const b = bars[j];
      bestHigh = Math.max(bestHigh, b.h);
      if (j > i + 1) worstLow = Math.min(worstLow, b.l);
      if (b.l <= trailed) { exit = trailed; exitIdx = j; reason = "SL"; break; }
      if (exitMode !== "trail" && b.h >= target) { exit = target; exitIdx = j; reason = "TP"; break; }
      if (exitMode === "trail" && bestHigh >= entry + risk) trailed = Math.max(trailed, b.c - risk);
      if (j - (i + 1) >= holdMax) { exit = b.c; exitIdx = j; reason = "TIME"; break; }
    }
    const exitAdj = exit * (1 - SLIP);
    const buyFee = fees("BUY", entry * qty);
    const sellFee = fees("SELL", exitAdj * qty);
    const gross = (exitAdj - entry) * qty;
    const cgt = gross > 0 ? gross * 0.075 : 0;
    const net = gross - buyFee - sellFee - cgt;
    out.push({
      symbol, sector, entry: bars[i + 1].d, exitDate: bars[exitIdx].d, net,
      r: net / (risk * qty), mfe: (bestHigh - entry) / risk, mae: (entry - worstLow) / risk,
      hold: exitIdx - (i + 1), exitReason: reason,
    });
  }
  return out;
}

function simulatePartial(symbol: string, sector: string, bars: Bar[], ind: Ind, entries: number[], mode: "partial" | "partial_trail", holdMax = 20): Trade[] {
  const out: Trade[] = [];
  for (const i of entries) {
    if (i + 2 >= bars.length) continue;
    const fill = bars[i + 1];
    const gap = Math.abs(fill.o - bars[i].c) / bars[i].c;
    if (gap > 0.10 || !(fill.o > 0)) continue;
    const entry = fill.o * (1 + SLIP);
    const a = ind.atr14[i];
    if (!isFinite(a) || a <= 0) continue;
    const structure = Math.min(bars[i].l, bars[i - 1].l, bars[i - 2].l);
    let sl = Math.max(entry - 1.5 * a, structure);
    if (!(sl > 0 && sl < entry)) continue;
    const risk = entry - sl;
    const qty = Math.floor(RISK / risk);
    if (qty <= 0 || qty * entry < 5000) continue;
    let trailed = sl;
    let partialDone = false;
    let realizedR = 0;
    let remaining = 1;
    let exit = bars[Math.min(i + 1 + holdMax, bars.length - 1)].c;
    let exitIdx = Math.min(i + 1 + holdMax, bars.length - 1);
    let reason = "TIME";
    let bestHigh = -Infinity, worstLow = Infinity;
    for (let j = i + 1; j < bars.length; j++) {
      const b = bars[j];
      bestHigh = Math.max(bestHigh, b.h);
      if (j > i + 1) worstLow = Math.min(worstLow, b.l);
      if (b.l <= trailed) { exit = trailed; exitIdx = j; reason = partialDone ? "BE" : "SL"; break; }
      if (!partialDone && b.h >= entry + 0.5 * risk) {
        partialDone = true;
        realizedR += 0.5 * 0.5;
        remaining = 0.5;
        trailed = Math.max(trailed, entry * 1.002);
      }
      if (mode === "partial" && partialDone && b.h >= entry + 1.5 * risk) { exit = entry + 1.5 * risk; exitIdx = j; reason = "TP"; break; }
      if (mode === "partial_trail" && partialDone && bestHigh >= entry + risk) trailed = Math.max(trailed, b.c - risk);
      if (j - (i + 1) >= holdMax) { exit = b.c; exitIdx = j; reason = "TIME"; break; }
    }
    const exitAdj = exit * (1 - SLIP);
    const buyFee = fees("BUY", entry * qty);
    const sellFee = fees("SELL", (exitAdj * remaining + (entry + 0.5 * risk) * (1 - remaining)) * qty);
    const gross = (realizedR * risk + remaining * (exitAdj - entry)) * qty;
    const cgt = gross > 0 ? gross * 0.075 : 0;
    const net = gross - buyFee - sellFee - cgt;
    out.push({
      symbol, sector, entry: bars[i + 1].d, exitDate: bars[exitIdx].d, net,
      r: net / (risk * qty), mfe: (bestHigh - entry) / risk, mae: (entry - worstLow) / risk,
      hold: exitIdx - (i + 1), exitReason: reason,
    });
  }
  return out;
}

function metrics(trades: Trade[]) {
  const wins = trades.filter((t) => t.net > 0).length;
  const gp = trades.filter((t) => t.net > 0).reduce((s, t) => s + t.net, 0);
  const gl = Math.abs(trades.filter((t) => t.net < 0).reduce((s, t) => s + t.net, 0));
  const eq: number[] = []; let e = CAP;
  for (const t of [...trades].sort((a, b) => a.entry.localeCompare(b.entry))) { e += t.net; eq.push(e); }
  let peak = eq[0] ?? CAP, dd = 0;
  for (const v of eq) { if (v > peak) peak = v; const d = peak > 0 ? (peak - v) / peak * 100 : 0; if (d > dd) dd = d; }
  return {
    n: trades.length, winPct: trades.length ? Number((wins / trades.length * 100).toFixed(2)) : 0,
    pf: gl > 0 ? Number((gp / gl).toFixed(2)) : null,
    exp: trades.length ? Number((trades.reduce((s, t) => s + t.net, 0) / trades.length).toFixed(2)) : 0,
    net: Number(trades.reduce((s, t) => s + t.net, 0).toFixed(2)), dd: Number(dd.toFixed(2)),
    lowSample: trades.length < 100,
  };
}

describe.skipIf(!LAB)("deep research", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, instrument_type FROM symbols");
    for (const r of symRows.rows) if (String(r.instrument_type) === "Equity") sectors.set(String(r.symbol), r.sector ? String(r.sector) : "UNKNOWN");
    const rows = await db.execute("SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date");
    const raw = new Map<string, any[]>();
    for (const r of rows.rows) {
      const s = String(r.symbol);
      if (!sectors.has(s)) continue;
      if (!raw.has(s)) raw.set(s, []);
      raw.get(s)!.push({ tradeDate: String(r.trade_date), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume) });
    }
    const hdb = createClient({ url: fileUrl("historical_market.db") });
    const caRows = await hdb.execute("SELECT symbol, bonus, cash, book_closure_date FROM corporate_actions");
    await hdb.close();
    const actions: CorporateAction[] = caRows.rows.map((r: any) => ({
      symbol: String(r.symbol), bonus: Number(r.bonus ?? 0), cash: Number(r.cash ?? 0),
      bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null,
    }));
    const { adjusted } = adjustAll(raw as any, actions);
    for (const [s, arr] of adjusted) {
      const bars: Bar[] = arr.map((b: any) => ({ d: b.tradeDate, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume }));
      if (bars.length >= 120) { data.set(s, bars); inds.set(s, precompute(bars)); }
    }
    fs.mkdirSync(OUT, { recursive: true });
    await db.close();
  }, 300000);

  it("tests strategy families and exits", async () => {
    type Sig = (b: Bar[], x: Ind, i: number) => boolean;
    const strategies: Array<{ name: string; signal: Sig }> = [
      { name: "breakout20", signal: (b, x, i) => i >= 51 && b[i].c > x.high20[i] && b[i].v > 1.5 * x.volSma20[i] && b[i].c > x.s50[i] },
      { name: "pullback_sma20", signal: (b, x, i) => i >= 51 && b[i].c > x.s50[i] && b[i].l <= x.s20[i] * 1.01 && b[i].c > x.s20[i] * 0.99 && b[i].c > b[i].o },
      { name: "rsi_reversal", signal: (b, x, i) => i >= 20 && x.rsi14[i - 1] < 30 && b[i].c > b[i - 1].h },
      {
        name: "squeeze_break", signal: (b, x, i) => {
          if (i < 21 || !(x.s20[i] > 0)) return false;
          const w = x.std20[i] / x.s20[i];
          let minW = Infinity;
          for (let j = i - 20; j < i; j++) if (x.s20[j] > 0) minW = Math.min(minW, x.std20[j] / x.s20[j]);
          return w <= minW * 1.05 && b[i].c > x.s20[i] + 2 * x.std20[i];
        },
      },
      { name: "momentum10", signal: (b, x, i) => i >= 51 && x.closes[i] / x.closes[i - 10] > 1.05 && x.closes[i] > x.s20[i] && x.s20[i] > x.s50[i] && b[i].v > x.volSma20[i] },
      { name: "trend_pullback_rsi", signal: (b, x, i) => i >= 51 && b[i].c > x.s50[i] && x.s20[i] > x.s50[i] && b[i].l <= x.s20[i] * 1.02 && x.rsi14[i] >= 30 && x.rsi14[i] <= 55 && b[i].c > b[i].o },
      { name: "oversold_uptrend", signal: (b, x, i) => i >= 51 && b[i].c > x.s50[i] && x.rsi14[i] < 35 && b[i].c > b[i - 1].h },
      {
        name: "inside_break", signal: (b, x, i) => {
          if (i < 21) return false;
          const inside = b[i - 1].h <= b[i - 2].h && b[i - 1].l >= b[i - 2].l;
          return inside && b[i].c > b[i - 1].h && b[i].v > x.volSma20[i];
        },
      },
    ];
    const exits: Array<"r05" | "r075" | "r1" | "r2" | "r3" | "trail" | "p07" | "p08" | "partial" | "partial_trail"> = ["r05", "r075", "r1", "r2", "r3", "trail", "p07", "p08", "partial", "partial_trail"];

    const symbols = [...data.keys()];
    const results: any[] = [];
    for (const st of strategies) {
      for (const ex of exits) {
        const all: Trade[] = [];
        for (const sym of symbols) {
          const bars = data.get(sym)!;
          const x = inds.get(sym)!;
          const entries: number[] = [];
          for (let i = 51; i < bars.length - 2; i++) {
            if (!(x.turnover[i] >= LIQ)) continue;
            if (st.signal(bars, x, i)) entries.push(i);
          }
          if (entries.length) {
            if (ex === "partial" || ex === "partial_trail") all.push(...simulatePartial(sym, sectors.get(sym) ?? "UNKNOWN", bars, x, entries, ex));
            else all.push(...simulate(sym, sectors.get(sym) ?? "UNKNOWN", bars, x, entries, ex));
          }
        }
        const full = metrics(all);
        const oos = metrics(all.filter((t) => t.entry >= "2025-01-01"));
        results.push({ strategy: st.name, exit: ex, full, oos });
      }
    }

    const valid = results.filter((r) => r.full.n >= 100);
    const byWr = [...valid].sort((a, b) => b.full.winPct - a.full.winPct || (b.full.pf ?? 0) - (a.full.pf ?? 0));
    const byPf = [...valid].sort((a, b) => (b.full.pf ?? 0) - (a.full.pf ?? 0) || b.full.winPct - a.full.winPct);
    const highWr = valid.filter((r) => r.full.winPct >= 70 && (r.full.pf ?? 0) > 1.2 && r.oos.n >= 50);

    const md: string[] = [];
    md.push("# Deep Research — Strategy Families and Exits (NEPSE daily)");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Real costs: brokerage, SEBON, DP, CGT 7.5%, slippage 0.1%/side, next-open fill, SL-first. Read-only.`);
    md.push("");
    md.push(`Configs tested: ${results.length}. Valid N>=100: ${valid.length}. Configs with WR>=70%, PF>1.2, OOS N>=50: ${highWr.length}.`);
    md.push("");
    md.push("## 1. Top by full-history win rate");
    md.push(table(byWr.slice(0, 12), [
      { key: "strategy", head: "Strategy" }, { key: "exit", head: "Exit" },
      { key: "full", head: "Full N / WR / PF", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"}` },
      { key: "oos", head: "OOS N / WR / PF", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"}` },
    ]));
    md.push("");
    md.push("## 2. Top by full-history PF");
    md.push(table(byPf.slice(0, 12), [
      { key: "strategy", head: "Strategy" }, { key: "exit", head: "Exit" },
      { key: "full", head: "Full N / WR / PF / DD", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"} / ${v.dd}%` },
      { key: "oos", head: "OOS N / WR / PF", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"}` },
    ]));
    md.push("");
    md.push("## 3. What the data says");
    md.push("");
    if (highWr.length) md.push(`Configs passing WR>=70% and PF>1.2 with OOS N>=50: ${highWr.map((r) => `${r.strategy}/${r.exit}`).join(", ")}. These still need OOS walk-forward.`);
    else md.push("No config reaches WR>=70% with PF>1.2 and OOS N>=50. A 70% win rate is not supported by this daily NEPSE sample.");
    md.push("");
    md.push("## 4. Verdict");
    md.push("");
    md.push("KEEP_BLOCKED / SHADOW_ONLY. No live gate change. REAL_BROKER_EXECUTION = false.");
    md.push("");
    md.push("## 5. Limits");
    md.push("");
    md.push("- Daily bars only. No intraday. No event data. No fundamentals in the sweep.");
    md.push("- Multiple testing: 24 configs; treat the best as in-sample until OOS walk-forward confirms.");

    fs.writeFileSync(path.join(OUT, "DEEP_RESEARCH.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "deep_research_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), tested: results.length, valid: valid.length,
      highWrCount: highWr.length, highWr, topByWr: byWr.slice(0, 12), topByPf: byPf.slice(0, 12), results,
    }, null, 2));

    expect(results.length).toBeGreaterThan(0);
  }, 1800000);
});
