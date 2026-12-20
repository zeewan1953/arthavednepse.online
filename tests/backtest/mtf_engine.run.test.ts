/**
 * AXION multi-timeframe engine lab (research only).
 * Daily regime + 1h pullback entries. Real costs. No live calls.
 * Run: LAB=1 npx vitest run tests/backtest/mtf_engine.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction } from "@/lib/backtest/corporateActions";
import { analyzeVenus } from "@/lib/venus/smc";

const hoisted = vi.hoisted(() => ({
  dailyMap: new Map<string, any[]>(),
  active: new Map<string, any[]>(),
}));

vi.mock("@/lib/db", () => ({
  getCandlesFromDb: async (symbol: string) => (hoisted.active.get(symbol) ?? []).slice(-500),
  execute: async () => ({ rows: [] }),
  one: async () => null,
}));

import { runBacktest } from "@/lib/backtest/engine";
import {
  resample1h, buildDailyCtx, findEntries, simulateMtf, DEFAULT_MTF,
  type HBar, type DBar, type MtfOptions, type MtfTrade,
} from "@/lib/signals/mtfEngine";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit/lab");
const fileUrl = (n: string) => `file:${path.join(ROOT, "data", n).replace(/\\/g, "/")}`;
const FULL = { from: "2026-08-19", to: "2026-12-11" };

function stats(trades: MtfTrade[], weeks = 2.8) {
  const n = trades.length;
  const wins = trades.filter((t) => t.net > 0);
  const losses = trades.filter((t) => t.net < 0);
  const gp = wins.reduce((s, t) => s + t.net, 0);
  const gl = Math.abs(losses.reduce((s, t) => s + t.net, 0));
  const eq: number[] = []; let e = 100_000;
  for (const t of [...trades].sort((a, b) => a.entryDate.localeCompare(b.entryDate))) { e += t.net; eq.push(e); }
  let peak = eq[0] ?? 100_000, dd = 0;
  for (const v of eq) { if (v > peak) peak = v; const d = peak > 0 ? (peak - v) / peak * 100 : 0; if (d > dd) dd = d; }
  return {
    n, winPct: n ? Number((wins.length / n * 100).toFixed(2)) : 0,
    pf: gl > 0 ? Number((gp / gl).toFixed(2)) : (gp > 0 ? null : 0),
    net: Number(trades.reduce((s, t) => s + t.net, 0).toFixed(2)),
    dd: Number(dd.toFixed(2)),
    avgWin: wins.length ? Number((gp / wins.length).toFixed(2)) : 0,
    avgLoss: losses.length ? Number((gl / losses.length).toFixed(2)) : 0,
    exp: n ? Number((trades.reduce((s, t) => s + t.net, 0) / n).toFixed(2)) : 0,
    signalsPerWeek: Number((n / weeks).toFixed(2)),
    avgHold: n ? Number((trades.reduce((s, t) => s + t.holdDays, 0) / n).toFixed(2)) : 0,
  };
}

describe.skipIf(!LAB)("AXION MTF", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, instrument_type FROM symbols");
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
      const arr = raw.get(s)!;
      arr.push({ tradeDate: String(r.trade_date), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume), turnover: Number(r.close) * Number(r.volume) });
    }
    for (const [s, arr] of raw) if (arr.length >= 60) raw.set(s, arr.slice(-320)); else raw.delete(s);

    const hdb = createClient({ url: fileUrl("historical_market.db") });
    const caRows = await hdb.execute("SELECT symbol, bonus, cash, book_closure_date FROM corporate_actions");
    await hdb.close();
    const actions: CorporateAction[] = caRows.rows.map((r: any) => ({ symbol: String(r.symbol), bonus: Number(r.bonus ?? 0), cash: Number(r.cash ?? 0), bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null }));
    const { adjusted } = adjustAll(raw as any, actions);
    for (const [s, arr] of adjusted) {
      if (arr.length < 60) continue;
      const turn = new Map((raw.get(s) ?? []).map((b: any) => [b.tradeDate, b.turnover]));
      hoisted.dailyMap.set(s, arr.map((b: any) => ({ ...b, date: b.tradeDate, turnover: turn.get(b.tradeDate) ?? b.close * b.volume })));
      hoisted.active.set(s, arr);
    }

    // NEPSE index
    const idx = await db.execute("SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol='NEPSE' ORDER BY trade_date");
    (hoisted as any).index = idx.rows.map((r: any) => ({ date: String(r.trade_date), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume) }));
    (hoisted as any).actions = caRows.rows.map((r: any) => ({ symbol: String(r.symbol), bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null }));
    await db.close();

    // 1m -> 1h
    const idb = createClient({ url: fileUrl("darisir.db") });
    const irows = await idb.execute("SELECT symbol, ts, open, high, low, close, volume FROM intraday_candles ORDER BY symbol, ts");
    await idb.close();
    const bySym = new Map<string, any[]>();
    for (const r of irows.rows) {
      const s = String(r.symbol);
      if (!hoisted.dailyMap.has(s)) continue;
      if (!bySym.has(s)) bySym.set(s, []);
      bySym.get(s)!.push({ ts: Number(r.ts), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume) });
    }
    const hmap = new Map<string, HBar[]>();
    for (const [s, arr] of bySym) {
      const h = resample1h(arr);
      if (h.length >= 20) hmap.set(s, h);
    }
    (hoisted as any).hbars = hmap;
  }, 300000);

  it("runs the daily/1h engine and the gate", async () => {
    const hbars = (hoisted as any).hbars as Map<string, HBar[]>;
    const idx = (hoisted as any).index as DBar[];
    const actions = (hoisted as any).actions as Array<{ symbol: string; bookClosureDate: string | null }>;

    // --- regime: NEPSE > 50DMA and breadth >= 50% ---
    const idxCloses = idx.map((b) => b.close);
    const breadth = new Map<string, { above: number; total: number }>();
    for (const [s, bars] of hoisted.dailyMap) {
      const closes = bars.map((b: any) => b.close);
      for (let i = 49; i < bars.length; i++) {
        const sma = closes.slice(i - 49, i + 1).reduce((a: number, b: number) => a + b, 0) / 50;
        const d = bars[i].tradeDate;
        const cur = breadth.get(d) ?? { above: 0, total: 0 };
        cur.total++; if (closes[i] > sma) cur.above++;
        breadth.set(d, cur);
      }
    }
    const regimeOk = new Set<string>();
    for (let i = 50; i < idx.length; i++) {
      const sma = idxCloses.slice(i - 49, i + 1).reduce((a, b) => a + b, 0) / 50;
      const b = breadth.get(idx[i].date);
      if (idxCloses[i] > sma && b && b.total >= 50 && b.above / b.total >= 0.5) regimeOk.add(idx[i].date);
    }

    // --- book closure windows and Venus-bad sets ---
    const bookBySym = new Map<string, Set<string>>();
    for (const a of actions) {
      if (!a.bookClosureDate) continue;
      const t = new Date(a.bookClosureDate).getTime();
      if (!isFinite(t)) continue;
      const set = bookBySym.get(a.symbol) ?? new Set<string>();
      for (let k = -5; k <= 5; k++) set.add(new Date(t + k * 86400000).toISOString().slice(0, 10));
      bookBySym.set(a.symbol, set);
    }

    const dailyDateIdxBySym = new Map<string, Map<string, number>>();
    const ctxBySym = new Map<string, any[]>();
    for (const [s, bars] of hoisted.dailyMap) {
      const m = new Map<string, number>();
      bars.forEach((b: any, i: number) => m.set(b.tradeDate, i));
      dailyDateIdxBySym.set(s, m);
      ctxBySym.set(s, buildDailyCtx(bars));
    }

    const venusBadBySym = new Map<string, Set<string>>();
    for (const [s, h] of hbars) {
      const bars = hoisted.dailyMap.get(s)!;
      const dmap = dailyDateIdxBySym.get(s)!;
      const bad = new Set<string>();
      const dates = new Set(h.map((b) => b.date));
      for (const d of dates) {
        const di = dmap.get(d);
        if (di == null || di < 60) continue;
        const feats = analyzeVenus(s, bars.slice(0, di) as any, "1D");
        if (feats.some((f: any) => f.status === "DETECTED" && String(f.detail ?? "").toLowerCase().includes("bearish"))) bad.add(d);
      }
      venusBadBySym.set(s, bad);
    }

    const allDates = [...new Set([...hbars.values()].flatMap((h) => h.map((b) => b.date)))].sort();
    const allDatesSet = new Set(allDates);

    // --- entries: 3 filter sets x 2 entry variants ---
    const variants = [
      { name: "rsi2", useRsi: true, useDown: false },
      { name: "down3", useRsi: false, useDown: true },
    ];
    const filterSets = [
      { name: "strict100", longDmaN: 100, obvLookback: 20, cmfMin: 0 },
      { name: "loose50", longDmaN: 50, obvLookback: 5, cmfMin: -0.05, regimeOff: false },
      { name: "regime_off_diag", longDmaN: 50, obvLookback: 5, cmfMin: -0.05, regimeOff: true },
    ];
    const entryMap = new Map<string, ReturnType<typeof findEntries>>();
    const dbg: Record<string, number> = {};
    for (const f of filterSets) {
      for (const v of variants) {
        const all: ReturnType<typeof findEntries> = [];
        for (const [s, h] of hbars) {
          const bars = hoisted.dailyMap.get(s)!;
          const ctx = ctxBySym.get(s)!;
          const bc = bookBySym.get(s) ?? new Set<string>();
          const vb = venusBadBySym.get(s) ?? new Set<string>();
          const opts: MtfOptions = { ...DEFAULT_MTF, longDmaN: f.longDmaN, obvLookback: f.obvLookback, cmfMin: f.cmfMin, useRsi: v.useRsi, useDown: v.useDown };
          all.push(...findEntries(s, h, bars, ctx, opts, f.regimeOff ? allDatesSet : regimeOk, vb, bc, f.name === "loose50" && v.name === "rsi2" ? dbg : undefined));
        }
        entryMap.set(`${f.name}_${v.name}`, all);
      }
    }

    // --- config grid: 2 filter sets x 2 entry variants x 4 caps x trail on/off = 32 ---
    const caps = [0.025, 0.030, 0.035, 0.050];
    // 3 filter sets x 2 variants x 4 caps x 2 trail = 48
    const results: any[] = [];
    let count = 0;
    const allTradesByConfig = new Map<string, MtfTrade[]>();
    for (const f of filterSets) {
      for (const v of variants) {
        const entries = entryMap.get(`${f.name}_${v.name}`)!;
        for (const cap of caps) {
          for (const trail of [true, false]) {
            const name = `${f.name}_${v.name}_cap${(cap * 100).toFixed(1)}_${trail ? "trail" : "notrail"}`;
            const opts: MtfOptions = { ...DEFAULT_MTF, longDmaN: f.longDmaN, obvLookback: f.obvLookback, cmfMin: f.cmfMin, useRsi: v.useRsi, useDown: v.useDown, stopCapPct: cap, trail };
            const trades: MtfTrade[] = [];
            for (const e of entries) {
              const s = e.symbol;
              const h = hbars.get(s)!;
              const bars = hoisted.dailyMap.get(s)!;
              const dmap = dailyDateIdxBySym.get(s)!;
              const t = simulateMtf(s, h, bars, dmap, e, opts);
              if (t) trades.push(t);
            }
            allTradesByConfig.set(name, trades);
            results.push({ config: name, filterSet: f.name, entryVariant: v.name, capPct: cap * 100, trail, entries: entries.length, ...stats(trades) });
            count++;
            if (count % 4 === 0) await new Promise((r) => setTimeout(r, 0));
          }
        }
      }
    }

    // --- pick best by PF with N>=30, else best PF ---
    const ranked = [...results].filter((r) => r.n > 0).sort((a, b) => (b.pf ?? 0) - (a.pf ?? 0));
    if (!ranked.length) {
      const none = { generatedAt: new Date().toISOString(), period: FULL, intradayDays: 14, configsTested: results.length, gate: { n150: false, fiveYears: false, wr60: false, pf13: false, dd20: false, wf3of4: false }, pass: false, best: null, results, note: "No entry passed the daily filter set. Gate fails on N=0." };
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, "mtf_summary.json"), JSON.stringify(none, null, 2));
      fs.writeFileSync(path.join(OUT, "MTF_RESULTS.md"), `# AXION MTF Lab Results\n\nNo entry passed the daily filter set in the 14-day 1h sample. N=0. Verdict: FAIL -> KEEP_BLOCKED.\n`);
      expect(results.length).toBe(48);
      return;
    }
    const best = ranked.find((r) => r.n >= 30) ?? ranked[0];
    const bestTrades = allTradesByConfig.get(best.config) ?? [];

    // --- 4 walk-forward windows over the 14 trading days ---
    const chunks: string[][] = [];
    const base = Math.floor(allDates.length / 4);
    for (let w = 0; w < 4; w++) chunks.push(allDates.slice(w * base, w === 3 ? allDates.length : (w + 1) * base));
    const wf = chunks.map((dates, i) => {
      const set = new Set(dates);
      const tr = bestTrades.filter((t) => set.has(t.entryDate));
      return { window: i + 1, from: dates[0], to: dates[dates.length - 1], ...stats(tr) };
    });

    // --- holdout: first 11 dates select, last 3 dates OOS ---
    const isDates = new Set(allDates.slice(0, 11));
    const oosDates = new Set(allDates.slice(11));
    const isRanked = results.filter((r) => r.n > 0).map((r) => {
      const tr = (allTradesByConfig.get(r.config) ?? []).filter((t) => isDates.has(t.entryDate));
      return { config: r.config, ...stats(tr) };
    }).sort((a, b) => (b.pf ?? 0) - (a.pf ?? 0));
    const isBest = isRanked.find((r) => r.n >= 20) ?? isRanked[0];
    const oosTrades = (allTradesByConfig.get(isBest.config) ?? []).filter((t) => oosDates.has(t.entryDate));
    const oos = stats(oosTrades);

    // --- neighbour stability for the best config ---
    const neighbours = results.filter((r) => r.filterSet === best.filterSet && r.entryVariant === best.entryVariant && r.trail === best.trail)
      .sort((a, b) => Math.abs(a.capPct - best.capPct) - Math.abs(b.capPct - best.capPct))
      .map((r) => ({ config: r.config, capPct: r.capPct, n: r.n, winPct: r.winPct, pf: r.pf, dd: r.dd }));

    // --- baseline Mercury on the same period ---
    let baseline: any = { n: 0 };
    try {
      const r = await runBacktest([...hoisted.dailyMap.keys()], FULL.from, FULL.to, "mercury_only", "LONG", {
        initialCapital: 100_000, filters: { liquidityGate: true, minAvgTurnover: 1_000_000 },
      });
      baseline = { n: r.metrics.totalTrades, winPct: r.metrics.winRate, pf: r.metrics.profitFactor, dd: r.metrics.maxDrawdownPct, net: r.metrics.netPnl };
    } catch (e) { baseline = { error: String(e) }; }

    const gate = {
      n150: best.n >= 150,
      fiveYears: false,
      wr60: best.winPct >= 60,
      pf13: (best.pf ?? 0) >= 1.3,
      dd20: best.dd <= 20,
      wf3of4: wf.filter((w) => (w.pf ?? 0) > 1.1).length >= 3,
    };
    const pass = gate.n150 && gate.wr60 && gate.pf13 && gate.dd20 && gate.wf3of4;

    const summary = {
      generatedAt: new Date().toISOString(),
      period: FULL,
      intradayDays: allDates.length,
      intradaySpanNote: "14 trading days in two clusters (2026-08-19..25 and 2026-11-19..12-11); 1h history < 0.5y, LOW_CONFIDENCE",
      symbolsWith1h: hbars.size,
      configsTested: results.length,
      entriesByVariant: Object.fromEntries([...entryMap.entries()].map(([k, v]) => [k, v.length])),
      gate, pass, best, results, wf, oos, isBest, neighbours, baseline,
      bestTradesCount: bestTrades.length,
      exitReasons: bestTrades.reduce((m: any, t) => { m[t.exitReason] = (m[t.exitReason] ?? 0) + 1; return m; }, {}),
      gapStopCount: bestTrades.filter((t) => t.exitReason === "GAP_STOP").length,
    };
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, "mtf_summary.json"), JSON.stringify(summary, null, 2));

    const md: string[] = [];
    md.push("# AXION MTF Lab Results");
    md.push("");
    md.push(`Generated ${summary.generatedAt}. Period ${FULL.from} to ${FULL.to}. 1h days: ${allDates.length}. Symbols with 1h: ${hbars.size}. LOW_CONFIDENCE: 1h history is 14 trading days, not 2 years.`);
    md.push("");
    md.push("## Best config");
    md.push(`| Config | N | WR% | PF | DD% | Net | Signals/week |`);
    md.push(`| --- | --- | --- | --- | --- | --- | --- |`);
    md.push(`| ${best.config} | ${best.n} | ${best.winPct} | ${best.pf ?? "n/a"} | ${best.dd} | ${best.net} | ${best.signalsPerWeek} |`);
    md.push("");
    md.push("## Walk-forward");
    md.push(`| W | From | To | N | WR% | PF |`);
    md.push(`| --- | --- | --- | --- | --- | --- |`);
    for (const w of wf) md.push(`| ${w.window} | ${w.from} | ${w.to} | ${w.n} | ${w.winPct} | ${w.pf ?? "n/a"} |`);
    md.push("");
    md.push("## Holdout");
    md.push(`In-sample best: ${isBest.config} (N=${isBest.n}, WR=${isBest.winPct}%, PF=${isBest.pf ?? "n/a"}). OOS last 3 days: N=${oos.n}, WR=${oos.winPct}%, PF=${oos.pf ?? "n/a"}, DD=${oos.dd}%.`);
    md.push("");
    md.push("## Gate");
    md.push(`N>=150: ${gate.n150} | WR>=60: ${gate.wr60} | PF>=1.3: ${gate.pf13} | DD<=20: ${gate.dd20} | 3/4 WF PF>1.1: ${gate.wf3of4} | 5y data: NO`);
    md.push("");
    md.push(`Verdict: ${pass ? "PASS -> SHADOW_ONLY" : "FAIL -> KEEP_BLOCKED"}`);
    fs.writeFileSync(path.join(OUT, "MTF_RESULTS.md"), md.join("\n"));

    expect(results.length).toBe(48);
  }, 1800000);
});
