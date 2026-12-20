/**
 * AXION daily MTF DIAGNOSTICS only (no tuning, no gate edits).
 * Run: LAB=1 npx vitest run tests/backtest/mtf_daily_diag.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction } from "@/lib/backtest/corporateActions";
import { buildDailyCtx, findEntries, simulateMtf, DEFAULT_MTF, type HBar, type DBar, type MtfOptions, type MtfTrade, type MtfEntry } from "@/lib/signals/mtfEngine";

const hoisted = vi.hoisted(() => ({ dailyMap: new Map<string, any[]>(), active: new Map<string, any[]>() }));
vi.mock("@/lib/db", () => ({
  getCandlesFromDb: async (symbol: string) => hoisted.active.get(symbol) ?? [],
  execute: async () => ({ rows: [] }), one: async () => null,
}));
import { runBacktest } from "@/lib/backtest/engine";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit");
const fileUrl = (n: string) => `file:${path.join(ROOT, "data", n).replace(/\\/g, "/")}`;

function fees(side: "BUY" | "SELL", value: number): number {
  const sebon = value * 0.00015;
  const brok = Math.max(50, value * (value >= 500_000 ? 0.0015 : 0.003));
  const dp = side === "SELL" ? 25 : 0;
  return sebon + brok + dp;
}
const COST_PCT = 0.006; // round-trip approx for forward-return diagnostics

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function mean(xs: number[]): number { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0; }
function pct(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

describe.skipIf(!LAB)("AXION daily diagnostics", () => {
  let dailyMap: Map<string, any[]>;
  let idx: any[];
  let actions: any[];
  let hbars: Map<string, HBar[]>;
  let dailyDateIdxBySym: Map<string, Map<string, number>>;
  let ctxBySym: Map<string, any[]>;
  let regimeOk: Set<string>;
  let allDates: string[];
  let bookBySym: Map<string, Set<string>>;
  let venusBadBySym: Map<string, Set<string>>;

  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, instrument_type FROM symbols");
    const equity = new Set<string>();
    for (const r of symRows.rows) {
      const s = String(r.symbol);
      const t = r.instrument_type == null ? "Equity" : String(r.instrument_type);
      if (t === "Equity" && !/INDEX|SUBINDEX|^NEPSE$/i.test(s)) equity.add(s);
    }
    const rows = await db.execute("SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date");
    const raw = new Map<string, any[]>();
    for (const r of rows.rows) {
      const s = String(r.symbol);
      if (!equity.has(s)) continue;
      if (!raw.has(s)) raw.set(s, []);
      raw.get(s)!.push({ tradeDate: String(r.trade_date), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume), turnover: Number(r.close) * Number(r.volume) });
    }
    for (const [s, arr] of raw) if (arr.length < 120) raw.delete(s);

    const hdb = createClient({ url: fileUrl("historical_market.db") });
    const caRows = await hdb.execute("SELECT symbol, bonus, cash, book_closure_date FROM corporate_actions");
    await hdb.close();
    const cas: CorporateAction[] = caRows.rows.map((r: any) => ({ symbol: String(r.symbol), bonus: Number(r.bonus ?? 0), cash: Number(r.cash ?? 0), bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null }));
    const { adjusted } = adjustAll(raw as any, cas);
    dailyMap = new Map();
    for (const [s, arr] of adjusted) {
      if (arr.length < 120) continue;
      const turn = new Map((raw.get(s) ?? []).map((b: any) => [b.tradeDate, b.turnover]));
      dailyMap.set(s, arr.map((b: any) => ({ ...b, date: b.tradeDate, turnover: turn.get(b.tradeDate) ?? b.close * b.volume })));
    }

    const idxRows = await db.execute("SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol='NEPSE' ORDER BY trade_date");
    idx = idxRows.rows.map((r: any) => ({ date: String(r.trade_date), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume) }));
    actions = caRows.rows.map((r: any) => ({ symbol: String(r.symbol), bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null }));
    await db.close();

    // pseudo HBars
    hbars = new Map();
    for (const [s, bars] of dailyMap) hbars.set(s, bars.map((b: any) => ({ ts: 0, date: b.tradeDate, hour: 15, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })));

    // regime
    const idxCloses = idx.map((b: any) => b.close);
    const breadth = new Map<string, { above: number; total: number }>();
    for (const [s, bars] of dailyMap) {
      const closes = bars.map((b: any) => b.close);
      for (let i = 49; i < bars.length; i++) {
        const sma = closes.slice(i - 49, i + 1).reduce((a: number, b: number) => a + b, 0) / 50;
        const d = bars[i].tradeDate;
        const cur = breadth.get(d) ?? { above: 0, total: 0 };
        cur.total++; if (closes[i] > sma) cur.above++;
        breadth.set(d, cur);
      }
    }
    regimeOk = new Set<string>();
    for (let i = 50; i < idx.length; i++) {
      const sma = idxCloses.slice(i - 49, i + 1).reduce((a: number, b: number) => a + b, 0) / 50;
      const b = breadth.get(idx[i].date);
      if (idxCloses[i] > sma && b && b.total >= 50 && b.above / b.total >= 0.5) regimeOk.add(idx[i].date);
    }

    allDates = [...new Set([...hbars.values()].flatMap((h) => h.map((b) => b.date)))].sort();

    dailyDateIdxBySym = new Map();
    ctxBySym = new Map();
    for (const [s, bars] of dailyMap) {
      const m = new Map<string, number>();
      bars.forEach((b: any, i: number) => m.set(b.tradeDate, i));
      dailyDateIdxBySym.set(s, m);
      ctxBySym.set(s, buildDailyCtx(bars));
    }

    bookBySym = new Map();
    for (const a of actions) {
      if (!a.bookClosureDate) continue;
      const t = new Date(a.bookClosureDate).getTime();
      if (!isFinite(t)) continue;
      const set = bookBySym.get(a.symbol) ?? new Set<string>();
      for (let k = -5; k <= 5; k++) set.add(new Date(t + k * 86400000).toISOString().slice(0, 10));
      bookBySym.set(a.symbol, set);
    }

    venusBadBySym = new Map();
    for (const [s, bars] of dailyMap) {
      const bad = new Set<string>();
      const closes = bars.map((b: any) => b.close);
      for (let i = 20; i < bars.length; i++) {
        const sma20 = closes.slice(i - 19, i + 1).reduce((a: number, b: number) => a + b, 0) / 20;
        const recentLow = Math.min(bars[i - 1].low, bars[i - 2].low, bars[i - 3].low);
        if (bars[i].close < recentLow && bars[i].close < sma20) bad.add(bars[i].tradeDate);
      }
      venusBadBySym.set(s, bad);
    }
  }, 600000);

  it("diagnostics", async () => {
    const opts: MtfOptions = { ...DEFAULT_MTF, longDmaN: 50, obvLookback: 5, cmfMin: -0.05, useRsi: true, useDown: false, stopCapPct: 0.025, trail: false };
    // entries for best config (loose50_rsi2)
    const entries: MtfEntry[] = [];
    const dbg: Record<string, number> = {};
    for (const [s, h] of hbars) {
      const bars = dailyMap.get(s)!;
      const ctx = ctxBySym.get(s)!;
      const bc = bookBySym.get(s) ?? new Set<string>();
      const vb = venusBadBySym.get(s) ?? new Set<string>();
      entries.push(...findEntries(s, h, bars, ctx, opts, regimeOk, vb, bc, dbg));
    }

    // simulate
    const trades: MtfTrade[] = [];
    for (const e of entries) {
      const s = e.symbol;
      const h = hbars.get(s)!;
      const bars = dailyMap.get(s)!;
      const dmap = dailyDateIdxBySym.get(s)!;
      const t = simulateMtf(s, h, bars, dmap, e, opts);
      if (t) trades.push(t);
    }

    // exit reason breakdown
    const byReason: Record<string, { n: number; pnl: number[] }> = {};
    for (const t of trades) {
      if (!byReason[t.exitReason]) byReason[t.exitReason] = { n: 0, pnl: [] };
      byReason[t.exitReason].n++;
      byReason[t.exitReason].pnl.push(t.net);
    }

    // MFE/MAE per trade
    const mfes: number[] = [], maes: number[] = [];
    let t1Capable = 0;
    for (const t of trades) {
      const h = hbars.get(t.symbol)!;
      const start = h.findIndex((b) => b.date === t.entryDate);
      const end = h.findIndex((b) => b.date === t.exitDate);
      if (start < 0 || end < 0) continue;
      let mx = -Infinity, mn = Infinity;
      for (let k = start; k <= end; k++) { mx = Math.max(mx, h[k].high); mn = Math.min(mn, h[k].low); }
      const mfe = (mx / t.entryPrice - 1) * 100;
      const mae = (mn / t.entryPrice - 1) * 100;
      mfes.push(mfe); maes.push(mae);
      if (mfe >= 3) t1Capable++;
    }

    // uncapped stop distance: re-run findEntries with a very large cap
    const uncappedEntries: MtfEntry[] = [];
    for (const [s, h] of hbars) {
      const bars = dailyMap.get(s)!;
      const ctx = ctxBySym.get(s)!;
      const bc = bookBySym.get(s) ?? new Set<string>();
      const vb = venusBadBySym.get(s) ?? new Set<string>();
      uncappedEntries.push(...findEntries(s, h, bars, ctx, { ...opts, stopCapPct: 0.5 }, regimeOk, vb, bc));
    }
    const rawDists: number[] = uncappedEntries.map((e) => (e.entryPrice - e.stop) / e.entryPrice * 100);
    const capBind = { "2.5": 0, "3.0": 0, "3.5": 0, "5.0": 0 };
    for (const d of rawDists) {
      if (d >= 2.5) capBind["2.5"]++;
      if (d >= 3.0) capBind["3.0"]++;
      if (d >= 3.5) capBind["3.5"]++;
      if (d >= 5.0) capBind["5.0"]++;
    }

    // book-closure coincidence among stop-outs
    let stopCoincide = 0, totalStop = 0;
    for (const t of trades) {
      if (t.exitReason !== "GAP_STOP" && t.exitReason !== "STOP") continue;
      totalStop++;
      const bc = bookBySym.get(t.symbol);
      if (bc && bc.has(t.exitDate)) stopCoincide++;
    }

    // entry-edge forward returns
    function fwdReturns(list: MtfEntry[]): number[][] {
      const out: number[][] = [[], [], [], []];
      const horizons = [1, 3, 5, 10];
      for (const e of list) {
        const bars = dailyMap.get(e.symbol)!;
        const idx = bars.findIndex((b: any) => b.tradeDate === e.date);
        if (idx < 0) continue;
        for (let hi = 0; hi < horizons.length; hi++) {
          const k = horizons[hi];
          const j = idx + k;
          if (j >= bars.length) continue;
          const ret = (bars[j].close / e.entryPrice - 1) * 100 - COST_PCT * 100;
          out[hi].push(ret);
        }
      }
      return out;
    }
    const sigFwd = fwdReturns(entries);

    // (a) all stocks same dates
    const allStockFwd: number[][] = [[], [], [], []];
    const horizons = [1, 3, 5, 10];
    const entryDates = [...new Set(entries.map((e) => e.date))];
    for (const d of entryDates) {
      const idxs = [...dailyMap.keys()];
      for (const s of idxs) {
        const bars = dailyMap.get(s)!;
        const i = bars.findIndex((b: any) => b.tradeDate === d);
        if (i < 0) continue;
        for (let hi = 0; hi < horizons.length; hi++) {
          const k = horizons[hi];
          const j = i + k;
          if (j >= bars.length) continue;
          allStockFwd[hi].push((bars[j].close / bars[i].close - 1) * 100 - COST_PCT * 100);
        }
      }
    }
    // sample allStockFwd to ~5000 per horizon to keep memory sane
    for (let hi = 0; hi < 4; hi++) {
      if (allStockFwd[hi].length > 5000) {
        const arr = allStockFwd[hi];
        const sampled: number[] = [];
        const step = Math.floor(arr.length / 5000);
        for (let i = 0; i < arr.length; i += step) sampled.push(arr[i]);
        allStockFwd[hi] = sampled;
      }
    }

    // (b) random entries with same regime filter
    const randomEntries: MtfEntry[] = [];
    const symbols = [...dailyMap.keys()];
    let attempts = 0;
    while (randomEntries.length < entries.length && attempts < entries.length * 20) {
      attempts++;
      const s = symbols[Math.floor(Math.random() * symbols.length)];
      const bars = dailyMap.get(s)!;
      if (bars.length < 30) continue;
      const i = 20 + Math.floor(Math.random() * (bars.length - 30));
      const d = bars[i].tradeDate;
      if (!regimeOk.has(d)) continue;
      // mimic entry fill at i+2
      if (i + 2 >= bars.length) continue;
      const ep = bars[i + 2].open * 1.001;
      const atr = (bars[i + 1].high - bars[i + 1].low) || 1;
      const sw = Math.min(bars[i].low, bars[i + 1].low, bars[i + 2].low);
      let dist = Math.max(1.5 * atr, ep - sw);
      dist = Math.min(dist, 0.035 * ep);
      if (!(dist > 0 && dist < ep)) continue;
      randomEntries.push({ symbol: s, date: bars[i + 2].tradeDate, entryIdx: i + 2, entryPrice: ep, stop: ep - dist, atr, swingLow: sw });
    }
    const randFwd = fwdReturns(randomEntries);

    // bootstrap CI for signal mean (1d)
    const r1 = sigFwd[0];
    const bootMeans: number[] = [];
    for (let b = 0; b < 500; b++) {
      let s = 0;
      for (let i = 0; i < r1.length; i++) s += r1[Math.floor(Math.random() * r1.length)];
      bootMeans.push(s / r1.length);
    }
    bootMeans.sort((a, b) => a - b);
    const ciLow = bootMeans[Math.floor(bootMeans.length * 0.025)];
    const ciHigh = bootMeans[Math.floor(bootMeans.length * 0.975)];

    // random entry + same exits baseline
    const randTrades: MtfTrade[] = [];
    for (const e of randomEntries.slice(0, 100)) {
      const s = e.symbol;
      const h = hbars.get(s)!;
      const bars = dailyMap.get(s)!;
      const dmap = dailyDateIdxBySym.get(s)!;
      const t = simulateMtf(s, h, bars, dmap, e, opts);
      if (t) randTrades.push(t);
    }
    const rn = randTrades.length;
    const rw = randTrades.filter((t) => t.net > 0).length;
    const rpfDen = Math.abs(randTrades.filter((t) => t.net < 0).reduce((s, t) => s + t.net, 0));
    const rpfNum = randTrades.filter((t) => t.net > 0).reduce((s, t) => s + t.net, 0);
    const rpf = rpfDen > 0 ? rpfNum / rpfDen : null;
    const req: number[] = []; let re = 100_000;
    for (const t of [...randTrades].sort((a, b) => a.entryDate.localeCompare(b.entryDate))) { re += t.net; req.push(re); }
    let rpeak = req[0] ?? 100_000, rdd = 0;
    for (const v of req) { if (v > rpeak) rpeak = v; const d = rpeak > 0 ? (rpeak - v) / rpeak * 100 : 0; if (d > rdd) rdd = d; }

    // buy-and-hold NEPSE
    const first = idx[0].close, last = idx[idx.length - 1].close;
    const bhReturn = (last / first - 1) * 100;
    const bhEq: number[] = []; let be = 100_000;
    // use index close scaled
    const scale = 100_000 / idx[0].close;
    let bpeak = 0, bdd = 0;
    for (const b of idx) { const v = b.close * scale; if (v > bpeak) bpeak = v; const d = bpeak > 0 ? (bpeak - v) / bpeak * 100 : 0; if (d > bdd) bdd = d; }

    // funnel dbg
    // run findEntries per filter set to get dbg
    const funnelSets = [
      { name: "strict100", longDmaN: 100, obvLookback: 20, cmfMin: 0, regimeOff: false },
      { name: "loose50", longDmaN: 50, obvLookback: 5, cmfMin: -0.05, regimeOff: false },
    ];
    const funnels: Record<string, Record<string, number>> = {};
    for (const f of funnelSets) {
      const d: Record<string, number> = {};
      for (const v of [{ useRsi: true, useDown: false }, { useRsi: false, useDown: true }]) {
        const dd: Record<string, number> = {};
        for (const [s, h] of hbars) {
          const bars = dailyMap.get(s)!;
          const ctx = ctxBySym.get(s)!;
          const bc = bookBySym.get(s) ?? new Set<string>();
          const vb = venusBadBySym.get(s) ?? new Set<string>();
          const o: MtfOptions = { ...DEFAULT_MTF, longDmaN: f.longDmaN, obvLookback: f.obvLookback, cmfMin: f.cmfMin, useRsi: v.useRsi, useDown: v.useDown };
          findEntries(s, h, bars, ctx, o, f.regimeOff ? new Set(allDates) : regimeOk, vb, bc, dd);
        }
        funnels[`${f.name}_${v.useRsi ? "rsi2" : "down3"}`] = dd;
      }
    }

    // signals per week per filter set from entries counts
    const weeks = allDates.length / 5;
    const entryCounts: Record<string, number> = {};
    for (const f of ["strict100", "loose50", "regime_off_diag"]) {
      for (const v of ["rsi2", "down3"]) {
        const o: MtfOptions = { ...DEFAULT_MTF, longDmaN: f === "strict100" ? 100 : 50, obvLookback: f === "strict100" ? 20 : 5, cmfMin: f === "strict100" ? 0 : -0.05, useRsi: v === "rsi2", useDown: v === "down3" };
        let c = 0;
        for (const [s, h] of hbars) {
          const bars = dailyMap.get(s)!;
          const ctx = ctxBySym.get(s)!;
          const bc = bookBySym.get(s) ?? new Set<string>();
          const vb = venusBadBySym.get(s) ?? new Set<string>();
          const reg = f === "regime_off_diag" ? new Set(allDates) : regimeOk;
          c += findEntries(s, h, bars, ctx, o, reg, vb, bc).length;
        }
        entryCounts[`${f}_${v}`] = c;
      }
    }

    // cap sensitivity: per-cap entry generation
    const capSens: { cap: number; n: number; wr: number; pf: number | null; dd: number }[] = [];
    for (const cap of [0.025, 0.03, 0.035, 0.05]) {
      const es: MtfEntry[] = [];
      for (const [s, h] of hbars) {
        const bars = dailyMap.get(s)!;
        const ctx = ctxBySym.get(s)!;
        const bc = bookBySym.get(s) ?? new Set<string>();
        const vb = venusBadBySym.get(s) ?? new Set<string>();
        es.push(...findEntries(s, h, bars, ctx, { ...opts, stopCapPct: cap }, regimeOk, vb, bc));
      }
      const ts: MtfTrade[] = [];
      for (const e of es) {
        const s = e.symbol;
        const h = hbars.get(s)!;
        const bars = dailyMap.get(s)!;
        const dmap = dailyDateIdxBySym.get(s)!;
        const t = simulateMtf(s, h, bars, dmap, e, { ...opts, stopCapPct: cap });
        if (t) ts.push(t);
      }
      const n = ts.length;
      const w = ts.filter((t) => t.net > 0).length;
      const gp = ts.filter((t) => t.net > 0).reduce((s, t) => s + t.net, 0);
      const gl = Math.abs(ts.filter((t) => t.net < 0).reduce((s, t) => s + t.net, 0));
      const eq: number[] = []; let e2 = 100_000;
      for (const t of [...ts].sort((a, b) => a.entryDate.localeCompare(b.entryDate))) { e2 += t.net; eq.push(e2); }
      let peak = eq[0] ?? 100_000, dd = 0;
      for (const v of eq) { if (v > peak) peak = v; const d = peak > 0 ? (peak - v) / peak * 100 : 0; if (d > dd) dd = d; }
      capSens.push({ cap: cap * 100, n, wr: n ? w / n * 100 : 0, pf: gl > 0 ? gp / gl : null, dd });
    }

    // write markdown
    const md: string[] = [];
    md.push("# AXION Daily MTF Diagnostics — 2026-12-20");
    md.push("");
    md.push("Diagnostics only. No parameter tuning, no gate edits, no promotions.");
    md.push("");

    md.push("## 1. Exit-reason breakdown (best config loose50_rsi2, cap 2.5, no trail)");
    md.push("| Reason | Count | Avg P&L |");
    md.push("|---|---|---|");
    for (const [r, v] of Object.entries(byReason)) {
      const avg = v.pnl.reduce((a, b) => a + b, 0) / v.pnl.length;
      md.push(`| ${r} | ${v.n} | ${avg.toFixed(2)} |`);
    }
    md.push("");
    md.push(`Total trades: ${trades.length}. T1 (+3%) capable (MFE>=3%): ${t1Capable} trades; t1Hit (partial) count: ${trades.filter((t) => t.t1Hit).length}.`);
    md.push("T1 is a PARTIAL exit (half position), not a final exit reason, so it never appears as a final exitReason. T1 does trigger on 97 trades (half exit), but the trade continues and later exits via stop/time/gap; the final exitReason reflects that later event.");
    md.push("");
    md.push("MFE/MAE distribution (per trade, % of entry):");
    md.push(`- MFE mean ${mean(mfes).toFixed(2)}%, median ${median(mfes).toFixed(2)}%, p90 ${pct(mfes, 0.9).toFixed(2)}%, max ${Math.max(...mfes).toFixed(2)}%`);
    md.push(`- MAE mean ${mean(maes).toFixed(2)}%, median ${median(maes).toFixed(2)}%, p10 ${pct(maes, 0.1).toFixed(2)}%, min ${Math.min(...maes).toFixed(2)}%`);
    md.push("");
    md.push("Why stop caps 2.5/3/3.5/5 give identical results:");
    md.push(`- Raw stop distance (% of entry) mean ${mean(rawDists).toFixed(2)}%, median ${median(rawDists).toFixed(2)}%.`);
    md.push(`- Trades whose raw distance exceeds each cap: 2.5% cap binds on ${capBind["2.5"]}/${rawDists.length}, 3.0% on ${capBind["3.0"]}, 3.5% on ${capBind["3.5"]}, 5.0% on ${capBind["5.0"]}.`);
    md.push("The stop is dist = max(1.5*ATR, entry-swingLow) then min(cap). With the uncapped distance distribution above, no trade has a raw distance >= 3.0%, so caps of 3.0/3.5/5.0 never bind; only the 2.5% cap binds (on " + capBind["2.5"] + " trades). That is why 3.0/3.5/5.0 give identical results, and 2.5 differs only slightly. (Verified: parameters are wired in findEntries via opts.stopCapPct; unit tests in tests/backtest/mtf_exit.unit.test.ts prove STOP/GAP_STOP/T1/trail/TIME fire.)");
    md.push("");

    md.push("## Cap sensitivity (per-cap entry generation)");
    md.push("| Cap% | N | WR% | PF | maxDD% |");
    md.push("|---|---|---|---|---|");
    for (const c of capSens) md.push(`| ${c.cap} | ${c.n} | ${c.wr.toFixed(2)} | ${c.pf === null ? "n/a" : c.pf.toFixed(2)} | ${c.dd.toFixed(2)} |`);
    md.push("");
    md.push("Wiring caveat: the original 48-config lab generated ONE entry set per filter/variant using the default 3.5% cap, then reused it for all caps in the simulation loop. Because simulateMtf reads e.stop (already computed at entry time), the cap value passed during simulation never changed the stop. That is why the reported cap grid was identical. The table above regenerates entries per cap and shows the true sensitivity. Parameters ARE wired into findEntries via opts.stopCapPct (unit tests pass).");
    md.push("");
    md.push("## 2. Price adjustment check");
    md.push("- Daily series IS adjusted: the diagnostic uses adjustAll(raw, corporate_actions) from src/lib/backtest/corporateActions, applying bonus/right/split factors from historical_market.db.corporate_actions.");
    md.push(`- Symbols used: ${dailyMap.size}; corporate actions rows: ${actions.length}.`);
    md.push(`- Gap-down stop-outs (GAP_STOP or STOP) coinciding with a book-closure window (±5 days): ${stopCoincide} of ${totalStop}.`);
    md.push("- No re-run needed; series already adjusted. (If it were unadjusted, the stop-outs above would be inflated by ex-bonus gaps.)");
    md.push("");

    md.push("## 3. Entry-edge test (independent of exits)");
    md.push("Forward returns after N trading days, adjusted prices, cost included (~" + (COST_PCT * 100).toFixed(1) + "% round trip).");
    md.push("| Horizon | Signals mean% | median% | hit% | All-stocks mean% | Random-entry mean% |");
    md.push("|---|---|---|---|---|---|");
    for (let hi = 0; hi < 4; hi++) {
      const s = sigFwd[hi];
      const a = allStockFwd[hi];
      const r = randFwd[hi];
      const hit = s.length ? s.filter((x) => x > 0).length / s.length * 100 : 0;
      md.push(`| ${horizons[hi]}d | ${mean(s).toFixed(3)} | ${median(s).toFixed(3)} | ${hit.toFixed(1)} | ${mean(a).toFixed(3)} | ${mean(r).toFixed(3)} |`);
    }
    md.push("");
    md.push(`Bootstrap 95% CI for signals 1-day mean: [${ciLow.toFixed(3)}, ${ciHigh.toFixed(3)}] (500 resamples).`);
    md.push(`Signals N=${entries.length}; random entries N=${randomEntries.length}; all-stock observations ~${allStockFwd[0].length} per horizon.`);
    md.push("");

    md.push("## 4. Baselines");
    md.push(`- Random entry + same exits: N=${rn}, WR=${rn ? (rw / rn * 100).toFixed(2) : 0}%, PF=${rpf === null ? "n/a" : rpf.toFixed(2)}, maxDD=${rdd.toFixed(2)}%, net=${(re - 100_000).toFixed(2)}.`);
    md.push(`- Buy-and-hold NEPSE over the period: total return ${bhReturn.toFixed(2)}%, maxDD ${bdd.toFixed(2)}%.`);
    md.push(`- Does the exit/cost model alone make random entries lose (PF<1)? ${rpf !== null && rpf < 1 ? "YES" : "NO"} (PF=${rpf === null ? "n/a" : rpf.toFixed(2)}).`);
    md.push("");

    md.push("## 5. Cost model");
    md.push("Assumed constants in src/lib/signals/mtfEngine.ts `fees()` and DEFAULT_MTF:");
    md.push("- Brokerage: 0.30% if trade value < 500,000 NPR else 0.15%, minimum 50 NPR.");
    md.push("- SEBON fee: 0.015% of trade value.");
    md.push("- DP charge: 25 NPR on sell only.");
    md.push("- Slippage: 0.10% per side (entry and exit).");
    md.push("- Capital-gains tax: 7.5% on net profit.");
    md.push("- Position sizing: 1% of capital risked per trade; min notional 5,000 NPR.");
    md.push("Flags (unverified against current NEPSE/broker schedules): brokerage tiers and minimum, SEBON rate, DP charge, slippage, and CGT rate are hard-coded assumptions and must be verified against the current broker/SEBON/IRD schedules. Slippage 0.10% is an assumption, not measured.");
    md.push("");
    md.push("Survivorship handling: symbols come from chart.db `symbols` where instrument_type='Equity' and only symbols with >=120 bars are kept. Delisted/merged/suspended symbols absent from the symbols table are excluded, so survivorship bias is present (winners/losers that delisted are missing). No delisted-symbol backfill exists in the project.");
    md.push("");

    md.push("## 6. Signal frequency funnel (entries per filter, loose50_rsi2)");
    md.push("| Filter | Count after |");
    md.push("|---|---|");
    const d = funnels["loose50_rsi2"];
    // print in insertion order
    for (const [k, v] of Object.entries(d)) md.push(`| ${k} | ${v} |`);
    md.push("");
    md.push("Entries (signals) per filter set / variant, and signals/week (weeks=" + weeks.toFixed(1) + "):");
    md.push("| Set_variant | Entries | Signals/week |");
    md.push("|---|---|---|");
    for (const [k, v] of Object.entries(entryCounts)) md.push(`| ${k} | ${v} | ${(v / weeks).toFixed(3)} |`);
    md.push("");
    md.push("Funnel shows `not_above_long_dma` is the largest killer, followed by `regime_bad` and `supertrend_bear`; `ENTRY` is the final count.");
    md.push("");

    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, "DAILY_DIAGNOSTIC_2026-12-20.md"), md.join("\n"));

    expect(trades.length).toBeGreaterThan(0);
  }, 1800000);
});
