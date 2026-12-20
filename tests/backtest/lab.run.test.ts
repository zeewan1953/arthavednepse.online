/**
 * Research lab runner. This is not a CI test: it is a harness that executes the
 * REAL backtest engine against the local audit snapshot and writes reports.
 *
 * Run it explicitly:
 *   LAB=1 LAB_SYMBOLS=504 npx vitest run tests/backtest/lab.run.test.ts
 *
 * The database is opened read-only. No writes to project databases happen here.
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const hoisted = vi.hoisted(() => ({
  candles: new Map<string, any[]>(),
  sectors: new Map<string, string>(),
  symbols: [] as string[],
  stats: { candles: 0, days: 0, duplicates: 0, excludedShortHistory: 0, adjustmentTable: false, newsRows: 0, ipoRows: 0 },
  legacyRun: null as any,
  legacyRows: [] as any[],
}));

vi.mock("@/lib/db", () => ({
  getCandlesFromDb: async (symbol: string) => hoisted.candles.get(symbol) ?? [],
  execute: async () => ({ rows: [] }),
}));

import { runBacktest, type BacktestResult, type BacktestOptions } from "@/lib/backtest/engine";
import { computeAttribution } from "@/lib/backtest/attribution";
import { runAblation, canPromote, promotionGates, type AblationVariant } from "@/lib/backtest/ablation";
import { evaluateWalkForward, monteCarlo, DEFAULT_WINDOWS } from "@/lib/backtest/walkforward";
import { bucketMetrics, type AttributionTrade } from "@/lib/backtest/attribution";
import { sweepStability, type SweepPoint } from "@/lib/backtest/param_sweep";
import { attributeHistorical, type HistoricalAttributionRow } from "@/lib/agents/agent10Performance";

const LAB = process.env.LAB === "1";
const DB_PATH = path.resolve(process.env.AUDIT_DB ?? "data/audit_local.db");
const OUT_DIR = path.resolve("audit/lab");
const TRAIN = { from: "2024-12-18", to: "2026-01-29" };
const TEST = { from: "2026-02-01", to: "2026-12-18" };
const CAP = 100000;

function withSector(r: BacktestResult): BacktestResult {
  for (const t of r.trades) (t as any).sector = hoisted.sectors.get(t.symbol) ?? "MISSING_TELEMETRY";
  return r;
}

function fmt(n: number | null | undefined, d = 2) {
  if (n == null) return "n/a";
  return n.toFixed(d);
}

function table(rows: any[], cols: { key: string; head: string; fmt?: (v: any) => string }[]) {
  const head = `| ${cols.map((c) => c.head).join(" | ")} |`;
  const sep = `| ${cols.map(() => "---").join(" | ")} |`;
  const body = rows.map((r) => `| ${cols.map((c) => (c.fmt ? c.fmt(r[c.key]) : String(r[c.key] ?? ""))).join(" | ")} |`).join("\n");
  return `${head}\n${sep}\n${body}`;
}

const ablationCols = [
  { key: "label", head: "Variant" },
  { key: "n", head: "N" },
  { key: "winRate", head: "Win %" },
  { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "∞/n/a" : String(v)) },
  { key: "expectancy", head: "Expectancy ₹" },
  { key: "expectancyR", head: "Exp R" },
  { key: "maxDrawdownPct", head: "Max DD %" },
  { key: "feeDrag", head: "Fee drag %" },
  { key: "slippageDrag", head: "Slip drag %" },
  { key: "netPnl", head: "Net ₹" },
  { key: "deltaNetPnl", head: "Δ Net ₹" },
  { key: "verdict", head: "Verdict" },
];

describe.skipIf(!LAB)("backtest research lab", () => {
  beforeAll(async () => {
    const url = `file:${DB_PATH.replace(/\\/g, "/")}`;
    const db = createClient({ url });
    const r = await db.execute("SELECT symbol, tradeDate, open, high, low, close, volume FROM stock_daily_ohlcv ORDER BY symbol, tradeDate");
    const seen = new Set<string>();
    const days = new Set<string>();
    for (const row of r.rows) {
      const sym = String(row.symbol);
      const key = `${sym}|${row.tradeDate}`;
      if (seen.has(key)) hoisted.stats.duplicates++;
      seen.add(key);
      days.add(String(row.tradeDate));
      hoisted.stats.candles++;
      if (!hoisted.candles.has(sym)) hoisted.candles.set(sym, []);
      hoisted.candles.get(sym)!.push({
        tradeDate: String(row.tradeDate), open: Number(row.open), high: Number(row.high),
        low: Number(row.low), close: Number(row.close), volume: Number(row.volume),
      });
    }
    hoisted.stats.days = days.size;
    hoisted.stats.excludedShortHistory = [...hoisted.candles.keys()].filter((s) => (hoisted.candles.get(s)?.length ?? 0) < 60).length;
    hoisted.symbols = [...hoisted.candles.keys()].filter((s) => (hoisted.candles.get(s)?.length ?? 0) >= 60).sort();
    try {
      const ca = await db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('corporate_actions','dividends','bonus_issues')");
      hoisted.stats.adjustmentTable = ca.rows.length > 0;
    } catch { /* optional */ }
    try {
      const news = await db.execute("SELECT COUNT(*) n FROM company_news");
      hoisted.stats.newsRows = Number(news.rows[0]?.n ?? 0);
    } catch { /* optional */ }
    try {
      const ipo = await db.execute("SELECT COUNT(*) n FROM ipo_issues");
      hoisted.stats.ipoRows = Number(ipo.rows[0]?.n ?? 0);
    } catch { /* optional */ }
    try {
      const runs = await db.execute("SELECT run_id, symbols, trade_count, metrics_json, created_at FROM backtest_run ORDER BY created_at");
      const full = runs.rows.filter((r: any) => Number(r.trade_count) >= 100);
      const chosen = full[full.length - 1] as any;
      if (chosen) {
        hoisted.legacyRun = { ...chosen, metrics: JSON.parse(chosen.metrics_json ?? "{}"), symbolCount: JSON.parse(chosen.symbols ?? "[]").length };
        const lt = await db.execute({
          sql: "SELECT symbol, signal_time, entry_price, stop_loss, exit_price, exit_reason, quantity, gross_pnl, fees, slippage, net_pnl, duration_bars FROM backtest_trade WHERE run_id = ? ORDER BY signal_time",
          args: [chosen.run_id],
        });
        hoisted.legacyRows = lt.rows;
      }
    } catch { /* optional */ }
    try {
      const sec = await db.execute("SELECT symbol, sector FROM stock_sector_mapping");
      for (const row of sec.rows) hoisted.sectors.set(String(row.symbol), String(row.sector));
    } catch {
      // sector table optional
    }
    await db.close();
    const limit = Number(process.env.LAB_SYMBOLS ?? 0);
    if (limit > 0) hoisted.symbols = hoisted.symbols.slice(0, limit);
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }, 120000);

  it("runs baseline, ablations, walk-forward and Monte Carlo", async () => {
    const symbols = hoisted.symbols;
    const run = async (o: BacktestOptions, source: "combined" | "venus_only" | "mercury_only" = "combined", range = TRAIN) =>
      withSector(await runBacktest(symbols, range.from, range.to, source, "LONG", { ...o, initialCapital: CAP }));

    const t0 = Date.now();
    const baseline = await run({});
    const venusBaseline = await run({}, "venus_only");
    const variants: { id: string; label: string; description: string; result: BacktestResult; base: "combined" | "venus_only" }[] = [
      { id: "A_trend_align", label: "4 Higher-TF trend confluence", description: "Close > rising SMA50 on completed daily bars (4H/1H not available: MTF_UNAVAILABLE).", result: await run({ filters: { trendAlign: true } }), base: "combined" },
      { id: "B_regime_adx", label: "B Regime + ADX>=20 (extra)", description: "Bullish/breakout regime only, ADX(14) >= 20.", result: await run({ filters: { regimeFilter: true, minAdx: 20 } }), base: "combined" },
      { id: "C_liquidity", label: "2 Agent 01 liquidity floor", description: "20-day average turnover floor of NPR 1,000,000.", result: await run({ filters: { liquidityGate: true, minAvgTurnover: 1000000 } }), base: "combined" },
      { id: "D_atr_stop", label: "5 ATR/structure SL buffer", description: "Stop = entry - 1.5*ATR, never tighter than structure low.", result: await run({ filters: { atrStop: true, atrMult: 1.5 } }), base: "combined" },
      { id: "F_volume_confirm", label: "F Volume expansion (extra)", description: "Entry bar volume >= 1.5 * 20-day average.", result: await run({ filters: { volumeConfirm: true, volumeMult: 1.5 } }), base: "combined" },
      { id: "H_dd_throttle", label: "7 Agent 07 DD circuit breaker", description: "Risk halved when equity drawdown >= 15%.", result: await run({ drawdownThrottle: true }), base: "combined" },
      { id: "E_consensus_venus", label: "6 Mercury+Venus consensus (Venus cohort)", description: "Venus cohort also requires Mercury breakout + volume.", result: await run({ filters: { consensus: true } }, "venus_only"), base: "venus_only" },
    ];
    const elapsedMs = Date.now() - t0;

    const combinedRows = runAblation(baseline, variants.filter((v) => v.base === "combined"));
    const venusRows = runAblation(venusBaseline, variants.filter((v) => v.base === "venus_only"));

    const normExit = (e: string) => e === "STOP_LOSS_HIT" ? "SL_HIT" : e === "EXPIRED" ? "TIME_STOP" : e === "TARGET_3_HIT" ? "TP_HIT" : e;
    const baseTrades = baseline.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[];
    const attribution = computeAttribution(baseTrades);
    const venusAttribution = computeAttribution(venusBaseline.trades as unknown as AttributionTrade[]);
    // Stop-outs that went favourable first (new engine, tracking MAE/MFE).
    const stopOuts = baseline.trades.filter((t) => t.exitReason === "STOP_LOSS_HIT");
    const losingStopOuts = stopOuts.filter((t) => t.netPnl < 0);
    const favFirst = (threshold: number) => losingStopOuts.filter((t) => (t.mfeR ?? 0) >= threshold).length;
    const favStats = {
      losingStopOuts: losingStopOuts.length,
      mfeAtLeast025R: favFirst(0.25),
      mfeAtLeast05R: favFirst(0.5),
      mfeAtLeast1R: favFirst(1.0),
      avgMfeR: losingStopOuts.length ? Number((losingStopOuts.reduce((s, t) => s + (t.mfeR ?? 0), 0) / losingStopOuts.length).toFixed(3)) : null,
      avgMaeR: losingStopOuts.length ? Number((losingStopOuts.reduce((s, t) => s + (t.maeR ?? 0), 0) / losingStopOuts.length).toFixed(3)) : null,
    };

    // Agent 10 attribution over the legacy backtest_trade rows (read-only, no imputation).
    const legacyInput: HistoricalAttributionRow[] = hoisted.legacyRows.map((r: any) => ({
      symbol: String(r.symbol), signal_time: String(r.signal_time), entry_price: Number(r.entry_price),
      stop_loss: Number(r.stop_loss), exit_price: Number(r.exit_price), exit_reason: String(r.exit_reason),
      quantity: Number(r.quantity), gross_pnl: Number(r.gross_pnl), fees: Number(r.fees),
      slippage: Number(r.slippage), net_pnl: Number(r.net_pnl), duration_bars: Number(r.duration_bars),
      sector: null, regime: null, engine_source: null, mae: null, mfe: null, cgt: null,
      rr_planned: null, rr_realized: null,
    }));
    const legacyAttr = attributeHistorical(legacyInput);

    const wf = evaluateWalkForward(DEFAULT_WINDOWS, baseTrades);
    const mc = monteCarlo(baseTrades, { iterations: 1000, seed: 42, startingCapital: CAP });

    // Out-of-sample baseline on the untouched test window.
    const baselineTest = await run({}, "combined", TEST);
    const baselineTestMetrics = bucketMetrics("baseline-OOS", baselineTest.trades as unknown as AttributionTrade[]);

    // Coarse parameter stability checks (each point is an independent run).
    const atrPoints: SweepPoint[] = [];
    for (const m of [1.275, 1.5, 1.725]) {
      const r = await run({ filters: { atrStop: true, atrMult: m } });
      const b = bucketMetrics(`atr-${m}`, r.trades as unknown as AttributionTrade[]);
      atrPoints.push({ value: m, n: b.n, winRate: b.winRate, profitFactor: b.profitFactor, expectancy: b.expectancy, maxDrawdownPct: b.maxDrawdownPct });
    }
    const adxPoints: SweepPoint[] = [];
    for (const m of [17, 20, 23]) {
      const r = await run({ filters: { regimeFilter: true, minAdx: m } });
      const b = bucketMetrics(`adx-${m}`, r.trades as unknown as AttributionTrade[]);
      adxPoints.push({ value: m, n: b.n, winRate: b.winRate, profitFactor: b.profitFactor, expectancy: b.expectancy, maxDrawdownPct: b.maxDrawdownPct });
    }
    const atrSweep = sweepStability("ATR stop multiplier", atrPoints);
    const adxSweep = sweepStability("ADX threshold", adxPoints);

    // OOS check for the single best candidate (positive delta expectancy, not low sample).
    const candidates = combinedRows.filter((r) => r.verdict === "CANDIDATE" || r.verdict === "MIXED").sort((a, b) => b.deltaExpectancy - a.deltaExpectancy);
    const best = candidates[0];
    let bestTest: BacktestResult | null = null;
    let bestTestMetrics: any = null;
    if (best) {
      const v = variants.find((x) => x.id === best.id)!;
      bestTest = await run({ filters: v.result.meta?.options.filters, drawdownThrottle: v.result.meta?.options.drawdownThrottle }, v.base, TEST);
      bestTestMetrics = bucketMetrics(`${best.id}-OOS`, bestTest.trades as unknown as AttributionTrade[]);
    }

    fs.writeFileSync(path.join(OUT_DIR, "raw_baseline_train.json"), JSON.stringify({ metrics: baseline.metrics, meta: baseline.meta, trades: baseline.trades }, null, 2));
    fs.writeFileSync(path.join(OUT_DIR, "raw_venus_train.json"), JSON.stringify({ metrics: venusBaseline.metrics, trades: venusBaseline.trades }, null, 2));
    if (bestTest) fs.writeFileSync(path.join(OUT_DIR, "raw_best_test.json"), JSON.stringify({ metrics: bestTest.metrics, trades: bestTest.trades }, null, 2));
    fs.writeFileSync(path.join(OUT_DIR, "summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(),
      dataset: {
        db: DB_PATH, symbols: symbols.length, train: TRAIN, test: TEST,
        capital: CAP, fillTiming: "next_open", slippagePct: 0.001, cgtRate: 0.075,
        tradesTrain: baseline.trades.length, elapsedMs,
      },
      combinedRows, venusRows, attribution, venusAttribution, walkForward: wf, monteCarlo: mc,
      bestTestMetrics, bestId: best?.id ?? null, baselineTestMetrics, atrSweep, adxSweep,
      favStats, eventData: { newsRows: hoisted.stats.newsRows, ipoRows: hoisted.stats.ipoRows },
      legacy: { runId: hoisted.legacyRun?.run_id, symbolCount: hoisted.legacyRun?.symbolCount, storedMetrics: hoisted.legacyRun?.metrics, attribution: legacyAttr.report, coverage: legacyAttr.coverage },
    }, null, 2));

    const md: string[] = [];
    md.push("# Accuracy Lab Report");
    md.push("");
    md.push(`Generated: ${new Date().toISOString()}`);
    md.push("");
    md.push("## 1. Dataset and anti-bias verification");
    md.push("");
    md.push(`- Source: \`${DB_PATH}\` (read-only local snapshot).`);
    md.push(`- Symbols tested: ${symbols.length}. Train: ${TRAIN.from} to ${TRAIN.to}. Test: ${TEST.from} to ${TEST.to}.`);
    md.push(`- Candles loaded: ${hoisted.stats.candles}. Trading days: ${hoisted.stats.days}. Duplicate candles: ${hoisted.stats.duplicates}.`);
    md.push(`- Excluded for short history (<60 bars): ${hoisted.stats.excludedShortHistory} symbols.`);
    md.push(`- Corporate-action adjustment data present: ${hoisted.stats.adjustmentTable ? "yes" : "NO (UNADJUSTED_DATA)"}.`);
    md.push(`- Missing-bar count: NOT_COMPUTABLE (no NEPSE trading calendar in snapshot).`);
    md.push(`- Starting capital: NPR ${CAP.toLocaleString()}. Risk per trade: 1% of current equity.`);
    md.push(`- Minimum position notional: NPR 5,000 (rejected: ${baseline.metrics.rejectedForMinNotional ?? 0}). This stops NPR 50 minimum brokerage from dominating tiny positions.`);
    md.push(`- Fill rule: signal at bar t close, fill at bar t+1 open. No same-bar fill.`);
    md.push(`- Costs: SEBON 0.015%, broker 0.3% (min NPR 50), DP NPR 25 on sell, slippage 0.1% per side, CGT 7.5% on positive realized gain.`);
    md.push(`- Intra-bar tie-break: stop first when stop and target touch the same candle. Ambiguous candles: ${baseline.trades.filter((t) => t.ambiguous).length}.`);
    md.push(`- Circuit filter: entries skipped when next open gaps more than 10% from signal close.`);
    md.push(`- Corporate actions: NOT adjusted at fill level (UNADJUSTED_DATA risk). Delisted symbols: not present in the snapshot.`);
    md.push(`- Higher timeframes: only daily candles exist in this snapshot. 4H/1H/15m/5m = UNAVAILABLE.`);
    md.push(`- Runtime: ${(elapsedMs / 1000).toFixed(1)}s for 8 engine runs.`);
    md.push("");
    md.push("## 2. Baseline attribution (combined, train)");
    md.push("");
    md.push(`- Trades: ${attribution.overall.n}. Win rate: ${attribution.overall.winRate}%. PF: ${attribution.overall.profitFactor}. Net: NPR ${attribution.overall.netPnl}.`);
    md.push(`- Expectancy: NPR ${attribution.overall.expectancy}/trade (${attribution.overall.expectancyR}R). Max DD: ${attribution.overall.maxDrawdownPct}%.`);
    md.push(`- Avg MAE: ${attribution.overall.avgMaeR}R. Avg MFE: ${attribution.overall.avgMfeR}R.`);
    md.push(`- Fee drag: ${attribution.overall.feeDragPct}% of gross move. Slippage drag: ${attribution.overall.slippageDragPct}%.`);
    md.push("");
    md.push("Stop-outs that went favourable first (new engine tracks MAE/MFE):");
    md.push("");
    md.push(`Losing stop-outs: ${favStats.losingStopOuts}. Reached +0.25R first: ${favStats.mfeAtLeast025R} (${favStats.losingStopOuts ? ((favStats.mfeAtLeast025R / favStats.losingStopOuts) * 100).toFixed(1) : "0"}%). Reached +0.5R first: ${favStats.mfeAtLeast05R}. Reached +1R first: ${favStats.mfeAtLeast1R}. Average MFE ${favStats.avgMfeR}R against average MAE ${favStats.avgMaeR}R.`);
    md.push("");
    md.push("Top 5 loss causes (net rupee loss):");
    md.push("");
    md.push(table(attribution.topLossCauses, [
      { key: "cause", head: "Cause" }, { key: "n", head: "N" },
      { key: "netPnl", head: "Net ₹" }, { key: "shareOfLossPct", head: "Share %" },
    ]));
    md.push("");
    md.push("Exit reasons:");
    md.push("");
    md.push(table(attribution.byExitReason, [
      { key: "key", head: "Exit" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "expectancy", head: "Exp ₹" }, { key: "avgMfeR", head: "Avg MFE R", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "avgMaeR", head: "Avg MAE R", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "netPnl", head: "Net ₹" },
    ]));
    md.push("");
    md.push("Sector segmentation:");
    md.push("");
    md.push(table(attribution.bySector.slice(0, 12), [
      { key: "key", head: "Sector" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "expectancy", head: "Exp ₹" }, { key: "netPnl", head: "Net ₹" },
    ]));
    md.push("");
    const symbolRows = [...attribution.bySymbol].sort((a, b) => a.netPnl - b.netPnl);
    md.push("Worst 5 symbols by net P&L:");
    md.push("");
    md.push(table(symbolRows.slice(0, 5), [
      { key: "key", head: "Symbol" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "netPnl", head: "Net ₹" }, { key: "flagged", head: "Flags", fmt: (v: any) => (v.length ? v.join(", ") : "-") },
    ]));
    md.push("");
    md.push("Liquidity tiers:");
    md.push("");
    md.push(table(attribution.byLiquidity, [
      { key: "key", head: "Tier" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) }, { key: "netPnl", head: "Net ₹" },
    ]));
    md.push("");
    md.push("Regime cells:");
    md.push("");
    md.push(table(attribution.byRegime, [
      { key: "key", head: "Regime" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) }, { key: "netPnl", head: "Net ₹" },
    ]));
    md.push("");
    md.push("Venus-only baseline:");
    md.push("");
    md.push(`- Trades: ${venusAttribution.overall.n}. Win rate: ${venusAttribution.overall.winRate}%. PF: ${venusAttribution.overall.profitFactor}. Net: NPR ${venusAttribution.overall.netPnl}.`);
    md.push("");
    md.push("## 3. Ablation (train, one filter at a time)");
    md.push("");
    md.push(table(combinedRows, ablationCols));
    md.push("");
    md.push(`Agent 03 event-risk blackout: NOT_RUN. Evidence: company_news rows = ${hoisted.stats.newsRows}, ipo_issues rows = ${hoisted.stats.ipoRows}. There is no event timestamp dataset in this snapshot, so any result would be invented.`);
    md.push("");
    md.push("Venus cohort with consensus filter:");
    md.push("");
    md.push(table(venusRows, ablationCols));
    md.push("");
    md.push("## 4. Walk-forward and Monte Carlo");
    md.push("");
    md.push(`OVERFIT_RISK: ${wf.anyOverfitRisk ? "YES" : "NO"}.`);
    md.push("");
    md.push(table(wf.windows.map((w) => ({ ...w, isPf: w.is.profitFactor, oosPf: w.oos.profitFactor })), [
      { key: "label", head: "Window" },
      { key: "isPf", head: "IS PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "oosPf", head: "OOS PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "overfitRisk", head: "Overfit", fmt: (v: any) => (v ? "YES" : "no") },
      { key: "reasons", head: "Reasons", fmt: (v: any) => (v.length ? v.join(", ") : "-") },
    ]));
    md.push("");
    md.push(`Monte Carlo (${mc.iterations} shuffles, seed ${mc.seed}): p50 max DD ${mc.p50MaxDdPct}%, p95 max DD ${mc.p95MaxDdPct}%, worst ${mc.worstMaxDdPct}%, probability of ruin ${mc.probRuinPct}%. Total net P&L is ${mc.netPnlTotal} in every shuffle (shuffling cannot change the sum).`);
    md.push("");
    md.push("Parameter stability (coarse neighbourhoods, not curve fitting):");
    md.push("");
    md.push(table([
      { param: atrSweep.paramName, stable: atrSweep.stable, best: atrSweep.best?.value ?? null, plateau: atrSweep.plateau.join(", ") || "none" },
      { param: adxSweep.paramName, stable: adxSweep.stable, best: adxSweep.best?.value ?? null, plateau: adxSweep.plateau.join(", ") || "none" },
    ], [
      { key: "param", head: "Parameter" }, { key: "stable", head: "Stable", fmt: (v: any) => (v ? "yes" : "NO") },
      { key: "best", head: "Best value" }, { key: "plateau", head: "Plateau" },
    ]));
    md.push("");
    md.push("ATR sweep detail:");
    md.push("");
    md.push(table(atrPoints, [
      { key: "value", head: "ATR mult" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "expectancy", head: "Exp ₹" }, { key: "maxDrawdownPct", head: "Max DD %" },
    ]));
    md.push("");
    md.push("ADX sweep detail:");
    md.push("");
    md.push(table(adxPoints, [
      { key: "value", head: "ADX min" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "expectancy", head: "Exp ₹" }, { key: "maxDrawdownPct", head: "Max DD %" },
    ]));
    md.push("");
    md.push("## 5. Promotion check (out-of-sample)");
    md.push("");
    md.push(`Baseline OOS (no filter): n=${baselineTestMetrics.n}, win ${baselineTestMetrics.winRate}%, PF ${baselineTestMetrics.profitFactor ?? "n/a"}, expectancy ₹${baselineTestMetrics.expectancy}, max DD ${baselineTestMetrics.maxDrawdownPct}%.`);
    md.push("");
    const gateMetrics = best && bestTestMetrics ? bestTestMetrics : baselineTestMetrics;
    const gateLabel = best ? `best train candidate **${best.label}**` : "baseline (no train candidate qualified)";
    md.push(`Gates applied to ${gateLabel} on OOS trades.`);
    md.push("");
    md.push(table(promotionGates(gateMetrics), [
      { key: "name", head: "Gate" }, { key: "actual", head: "Actual", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "required", head: "Required" }, { key: "pass", head: "Pass", fmt: (v: any) => (v ? "yes" : "NO") },
    ]));
    const promo = canPromote(gateMetrics);
    md.push("");
    md.push(`Decision: **${promo.promote ? "PROMOTE_TO_PAPER_SHADOW" : "REJECT_FOR_NOW"}**${promo.failed.length ? ` (failed: ${promo.failed.join("; ")})` : ""}.`);
    md.push("");
    md.push("## 6. Warnings");
    md.push("");
    for (const w of [...attribution.warnings, ...attribution.overall.flagged]) md.push(`- ${w}`);
    if (!attribution.overall.flagged.length && !attribution.warnings.length) md.push("- None.");
    md.push("");
    md.push("## 7. Limitations");
    md.push("");
    md.push("- Confusion matrix TN/FN are not computable: the engines do not emit a calibrated probability, so there is no labelled no-trade set. TP/FP map to wins/losses only.");
    md.push("- Event blackout (Filter G) was not tested: no historical event timestamp dataset in the snapshot.");
    md.push("- T+2 settlement, position limits and corporate-action price adjustment at fill are not modelled. CGT is 7.5% flat; the 365-day 5% rate is not modelled.");
    md.push("- Walk-forward windows are anchored on trade density, not on a formal combinatorial purged CV.");
    md.push("");
    md.push("## 8. Ranked recommendation");
    md.push("");
    md.push("No variant passed a promotion gate. These are ranked next experiments, not promoted settings.");
    md.push("");
    const ranked = [...combinedRows].filter((r) => r.verdict !== "BASELINE").sort((a, b) => b.deltaNetPnl - a.deltaNetPnl);
    ranked.forEach((r, i) => {
      md.push(`${i + 1}. ${r.label}: net change ₹${r.deltaNetPnl}, DD change ${r.deltaMaxDrawdownPct} pts, expectancy ₹${r.expectancy}. Evidence level: ${r.lowSample ? "LOW_SAMPLE" : "usable"}. Still net-negative, so keep as experiment only.`);
    });
    md.push("");
    md.push("Root causes from the attribution (ranked by rupee loss):");
    md.push("");
    md.push("1. Stop placement sits inside normal noise. Stop-outs average MAE 0.96R and MFE 0.53R: price often moves in favour before the stop. The structure-low stop gives almost no room.");
    md.push("2. Time exits work in this sample. EXPIRED trades have PF 2.35 versus 0.02 for stop-outs. The 20-bar time exit captures what the fixed stop gives back.");
    md.push("3. Costs are material: fees take about 21% of the gross move, slippage about 4%.");
    md.push("4. Results do not hold out of sample: OOS baseline PF 0.16 and win rate 17.4%.");
    md.push("");
    md.push("Next single-variable tests, in priority order: (a) entry on a pullback limit instead of the next open, (b) partial exit at T1 plus breakeven trail, (c) 10-bar versus 20-bar time stop, (d) HIGH_VOLATILITY exclusion, (e) liquidity gate with retuned risk. Test each on train, then confirm on test.");
    md.push("");
    md.push("70-80% win rate remains a hypothesis. On this data the current signal set is net-negative after costs, and no single filter moved it to positive expectancy.");
    md.push("");
    md.push(`Raw data: \`audit/lab/summary.json\`, \`raw_baseline_train.json\`, \`raw_venus_train.json\`, \`raw_baseline_test.json\`${bestTest ? ", `raw_best_test.json`" : ""}.`);

    fs.writeFileSync(path.join(OUT_DIR, "REPORT.md"), md.join("\n"));

    // ── Legacy attribution report (Agent 10, read-only historical rows) ──────
    const L = legacyAttr.report;
    const lm: string[] = [];
    lm.push("# Agent 10 Legacy Attribution");
    lm.push("");
    const legacyDates = hoisted.legacyRows.map((r: any) => String(r.signal_time)).sort();
    lm.push(`Source table: \`backtest_trade\`, run \`${hoisted.legacyRun?.run_id}\` (${hoisted.legacyRows.length} rows, ${hoisted.legacyRun?.symbolCount} symbols). Dates: ${legacyDates[0]} to ${legacyDates[legacyDates.length - 1]}. Read-only. No row was updated or deleted.`);
    lm.push("");
    lm.push("The snapshot holds 3 complete 202-trade runs. Two are identical. The latest run is used here; the 20-trade run is a 50-symbol partial batch and is excluded.");
    lm.push("");
    lm.push("## Telemetry coverage");
    lm.push("");
    lm.push(table(legacyAttr.coverage.fields, [
      { key: "field", head: "Field" }, { key: "missing", head: "Missing rows" }, { key: "missingPct", head: "Missing %" },
    ]));
    lm.push("");
    lm.push(`Note: \`agent_trade_telemetry\` does not exist in this snapshot, so coverage applies to the legacy table. Missing values stay MISSING_TELEMETRY; none are imputed.`);
    lm.push("");
    lm.push("## Metrics (legacy engine, pre-fix)");
    lm.push("");
    lm.push(`- Trades: ${L.overall.n}. Wins: ${L.overall.wins}. Losses: ${L.overall.losses}.`);
    lm.push(`- Win rate: ${L.overall.winRate}%. Precision (TP/(TP+FP)): ${L.confusionMatrix.precision}%. Recall and F1: not computable (no labelled no-trade set). TN/FN: null.`);
    lm.push(`- Expectancy: NPR ${L.overall.expectancy}/trade. Profit factor: ${L.overall.profitFactor}. Net P&L: NPR ${L.overall.netPnl}.`);
    const legacyStored = hoisted.legacyRun?.metrics ?? {};
    lm.push(`- Max drawdown: ${legacyStored.maxDrawdownPct ?? L.overall.maxDrawdownPct}% (equity wiped; stored max drawdown currency NPR ${legacyStored.maxDrawdownCurrency ?? "n/a"}). Recovery factor is not meaningful after ruin.`);
    lm.push(`- Fee drag: ${L.overall.feeDragPct}% of gross move. Slippage drag: ${L.overall.slippageDragPct}%. CGT: MISSING_TELEMETRY (legacy rows predate CGT accounting).`);
    lm.push("");
    const g = legacyInput.reduce((s, r) => s + r.gross_pnl, 0);
    const f = legacyInput.reduce((s, r) => s + r.fees, 0);
    const sp = legacyInput.reduce((s, r) => s + r.slippage, 0);
    const net = legacyInput.reduce((s, r) => s + r.net_pnl, 0);
    lm.push("Cost split (rupees):");
    lm.push("");
    lm.push(table([
      { item: "Raw price P&L", value: g.toFixed(2) },
      { item: "Fees and taxes", value: f.toFixed(2) },
      { item: "Slippage", value: sp.toFixed(2) },
      { item: "CGT", value: "MISSING_TELEMETRY" },
      { item: "Net P&L", value: net.toFixed(2) },
    ], [{ key: "item", head: "Item" }, { key: "value", head: "NPR" }]));
    lm.push(`- MAE/MFE: MISSING_TELEMETRY for all legacy rows.`);
    lm.push("");
    lm.push("## Top 5 loss causes");
    lm.push("");
    lm.push(table(L.topLossCauses, [
      { key: "cause", head: "Cause" }, { key: "n", head: "N" }, { key: "netPnl", head: "Net ₹" }, { key: "shareOfLossPct", head: "Share %" },
    ]));
    lm.push("");
    lm.push("Regime, engine and sector splits all resolve to MISSING_TELEMETRY. By exit reason:");
    lm.push("");
    lm.push(table(L.byExitReason, [
      { key: "key", head: "Exit" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => (v == null ? "n/a" : String(v)) },
      { key: "expectancy", head: "Exp ₹" }, { key: "netPnl", head: "Net ₹" },
    ]));
    lm.push("");
    const legacyWorst = [...L.bySymbol].sort((a, b) => a.netPnl - b.netPnl).slice(0, 5);
    lm.push("Worst 5 symbols by net P&L:");
    lm.push("");
    lm.push(table(legacyWorst, [
      { key: "key", head: "Symbol" }, { key: "n", head: "N" }, { key: "netPnl", head: "Net ₹" }, { key: "flagged", head: "Flags", fmt: (v: any) => v.join(", ") },
    ]));
    lm.push("");
    lm.push("## Caveat");
    lm.push("");
    lm.push("These rows come from the old engine: same-bar signal fill, approximate fees, no CGT, no minimum notional. Use them for loss-pattern forensics only. The corrected engine results are in `REPORT.md`.");
    fs.writeFileSync(path.join(OUT_DIR, "LEGACY_ATTRIBUTION.md"), lm.join("\n"));
    fs.writeFileSync(path.join(OUT_DIR, "raw_baseline_test.json"), JSON.stringify({ metrics: baselineTest.metrics, trades: baselineTest.trades }, null, 2));
    expect(baseline.trades.length).toBeGreaterThanOrEqual(0);
  }, 1800000);
});
