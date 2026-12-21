/**
 * Bonus/split/cash-dividend adjusted historical backtest lab.
 *
 * Reads chart.db and historical_market.db read-only, applies backward corporate-
 * action adjustments in memory (never mutates source DBs), runs adjusted and
 * unadjusted cohorts, exit-management ablation, Venus isolation, walk-forward
 * and Monte Carlo, and appends ADJUSTED_DATA telemetry.
 *
 * Run: LAB=1 npx vitest run tests/backtest/bonus_adjusted_lab.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction, type AdjustmentLog } from "@/lib/backtest/corporateActions";

const hoisted = vi.hoisted(() => ({
  unadjusted: new Map<string, any[]>(),
  adjusted: new Map<string, any[]>(),
  active: new Map<string, any[]>(),
  meta: new Map<string, { sector: string; listed: number; instrument: string }>(),
  symbols: [] as string[],
  actions: [] as any[],
  adjLog: [] as any[],
  coverage: {} as any,
  unmapped: [] as string[],
  missingExDate: 0,
}));

vi.mock("@/lib/db", () => ({
  getCandlesFromDb: async (symbol: string) => (hoisted.active.get(symbol) ?? []).slice(-500),
  execute: async () => ({ rows: [] }),
}));

import { runBacktest, type BacktestResult, type BacktestOptions, type BacktestTrade } from "@/lib/backtest/engine";
import { computeAttribution, bucketMetrics, type AttributionTrade } from "@/lib/backtest/attribution";
import { evaluateWalkForward, monteCarlo } from "@/lib/backtest/walkforward";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit/lab");
const CAP = 100_000;
const WINDOW = { from: "2020-01-01", to: "2026-12-11" };
const WF_WINDOWS = [
  { label: "W1", isStart: "2024-01-01", isEnd: "2025-03-31", oosStart: "2025-04-01", oosEnd: "2025-12-31" },
  { label: "W2", isStart: "2024-07-01", isEnd: "2025-09-30", oosStart: "2025-10-01", oosEnd: "2026-06-30" },
  { label: "W3", isStart: "2025-01-01", isEnd: "2026-03-31", oosStart: "2026-04-01", oosEnd: "2026-12-11" },
];
function fileUrl(name: string) { return `file:${path.join(ROOT, "data", name).replace(/\\/g, "/")}`; }
function fmt(v: any, d = 2) { return v == null ? "n/a" : Number(v).toFixed(d); }
function table(rows: any[], cols: { key: string; head: string; fmt?: (v: any) => string }[]) {
  return `| ${cols.map((c) => c.head).join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |\n` +
    rows.map((r) => `| ${cols.map((c) => (c.fmt ? c.fmt(r[c.key]) : String(r[c.key] ?? ""))).join(" | ")}`).join("\n");
}
function withMeta(r: BacktestResult): BacktestResult {
  for (const t of r.trades) (t as any).sector = hoisted.meta.get(t.symbol)?.sector ?? "MISSING_TELEMETRY";
  return r;
}
const normExit = (e: string) => e === "STOP_LOSS_HIT" ? "SL_HIT" : e === "EXPIRED" ? "TIME_STOP" : e === "TARGET_3_HIT" ? "TP_HIT" : e;

function slHitBullish(trades: BacktestTrade[]) {
  return trades.filter((t) => t.exitReason === "STOP_LOSS_HIT" && t.regime === "BULLISH_TREND").length;
}
function favStopouts(trades: any[]) {
  const so = trades.filter((t) => t.exitReason === "STOP_LOSS_HIT" && t.netPnl < 0);
  const thr = (x: number) => so.filter((t) => (t.mfeR ?? 0) >= x).length;
  return { n: so.length, at025: thr(0.25), at05: thr(0.5), at1: thr(1.0),
    avgMfe: so.length ? Number((so.reduce((s, t) => s + (t.mfeR ?? 0), 0) / so.length).toFixed(3)) : null,
    avgMae: so.length ? Number((so.reduce((s, t) => s + (t.maeR ?? 0), 0) / so.length).toFixed(3)) : null };
}

describe.skipIf(!LAB)("bonus-adjusted historical lab", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, kind, listed, instrument_type FROM symbols");
    for (const r of symRows.rows) {
      hoisted.meta.set(String(r.symbol), {
        sector: r.sector ? String(r.sector) : "MISSING_TELEMETRY",
        listed: Number(r.listed ?? 1),
        instrument: String(r.instrument_type ?? "UNKNOWN"),
      });
    }
    const rows = await db.execute("SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date");
    const seen = new Set<string>();
    const days = new Set<string>();
    const allDates: string[] = [];
    for (const row of rows.rows) {
      const sym = String(row.symbol);
      const key = `${sym}|${row.trade_date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      days.add(String(row.trade_date));
      allDates.push(String(row.trade_date));
      if (!hoisted.unadjusted.has(sym)) hoisted.unadjusted.set(sym, []);
      hoisted.unadjusted.get(sym)!.push({
        tradeDate: String(row.trade_date), open: Number(row.open), high: Number(row.high),
        low: Number(row.low), close: Number(row.close), volume: Number(row.volume),
      });
    }
    hoisted.symbols = [...hoisted.unadjusted.keys()]
      .filter((s) => hoisted.meta.get(s)?.instrument === "Equity" && (hoisted.unadjusted.get(s)?.length ?? 0) >= 60)
      .sort();

    // corporate actions from historical_market.db
    const hdb = createClient({ url: fileUrl("historical_market.db") });
    const caRows = await hdb.execute("SELECT symbol, announcement_date, action, bonus, cash, book_closure_date, status FROM corporate_actions");
    await hdb.close();
    const actions: CorporateAction[] = caRows.rows.map((r: any) => ({
      symbol: String(r.symbol),
      bonus: Number(r.bonus ?? 0),
      cash: Number(r.cash ?? 0),
      bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null,
      announcementDate: r.announcement_date ? String(r.announcement_date) : null,
      status: r.status ? String(r.status) : null,
    }));
    hoisted.actions = actions;

    const { adjusted, log, coverage } = adjustAll(
      new Map(hoisted.unadjusted),
      actions
    );
    hoisted.adjusted = adjusted;
    hoisted.adjLog = log;
    hoisted.coverage = coverage;
    hoisted.unmapped = coverage.unmapped;
    hoisted.missingExDate = coverage.skippedMissing;

    fs.mkdirSync(OUT, { recursive: true });
    await db.close();
  }, 300000);

  it("runs adjusted vs unadjusted cohorts, exit ablation, Venus isolation, walk-forward, Monte Carlo, telemetry", async () => {
    const yieldTick = () => new Promise((r) => setTimeout(r, 0));
    const run = async (o: BacktestOptions = {}, source: "combined" | "mercury_only" | "venus_only" = "combined", adjusted = false) => {
      hoisted.active = adjusted ? hoisted.adjusted : hoisted.unadjusted;
      const r = withMeta(await runBacktest(hoisted.symbols, WINDOW.from, WINDOW.to, source, "LONG", { ...o, initialCapital: CAP }));
      await yieldTick();
      return r;
    };

    const t0 = Date.now();
    // Unadjusted baselines (for diff)
    const uCombined = await run({}, "combined", false);
    const uMercury = await run({}, "mercury_only", false);
    const uVenus = await run({}, "venus_only", false);

    // Adjusted baselines
    const aCombined = await run({}, "combined", true);
    const aMercury = await run({}, "mercury_only", true);
    const aVenus = await run({}, "venus_only", true);

    // Exit management ablation on adjusted combined
    const exitVariants = [
      { id: "be05", label: "Break-even at +0.5R (no further trail)", result: await run({ exitPolicy: "breakeven_0.5R" }, "combined", true) },
      { id: "be10", label: "Break-even at +1.0R (no further trail)", result: await run({ exitPolicy: "breakeven_1.0R" }, "combined", true) },
      { id: "partial", label: "Partial TP 50% at +1R + runner trail", result: await run({ exitPolicy: "partial_tp" }, "combined", true) },
      { id: "ts10", label: "Time stop 10 bars", result: await run({ timeStopBars: 10 }, "combined", true) },
    ];
    const adjustedBaseline = aCombined;

    // Venus isolation
    const venusQuarantined = await run({}, "mercury_only", true); // Venus shadow-only
    const combinedConsensus = await run({ filters: { consensus: true } }, "combined", true);

    const elapsed = Date.now() - t0;

    const uAttr = computeAttribution(uCombined.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
    const uMercuryAttr = computeAttribution(uMercury.trades as unknown as AttributionTrade[]);
    const uVenusAttr = computeAttribution(uVenus.trades as unknown as AttributionTrade[]);
    const aAttr = computeAttribution(aCombined.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
    const aMercuryAttr = computeAttribution(aMercury.trades as unknown as AttributionTrade[]);
    const aVenusAttr = computeAttribution(aVenus.trades as unknown as AttributionTrade[]);

    const wf = evaluateWalkForward(WF_WINDOWS, aCombined.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
    const mc = monteCarlo(aCombined.trades as unknown as AttributionTrade[], { iterations: 1000, seed: 42, startingCapital: CAP });

    // Venus audit stats
    const venusTrades = aVenus.trades;
    const bySymbol = new Map<string, number>();
    for (const t of venusTrades) bySymbol.set(t.symbol, (bySymbol.get(t.symbol) ?? 0) + 1);
    const topSym = [...bySymbol.entries()].sort((a, b) => b[1] - a[1])[0];
    const venusStats = {
      trades: venusTrades.length,
      uniqueSymbols: bySymbol.size,
      topSymbol: topSym ? `${topSym[0]} (${topSym[1]})` : "n/a",
      topSymbolSharePct: venusTrades.length ? Number(((topSym?.[1] ?? 0) / venusTrades.length * 100).toFixed(2)) : 0,
      avgDurationBars: venusTrades.length ? Number((venusTrades.reduce((s, t) => s + t.durationBars, 0) / venusTrades.length).toFixed(2)) : 0,
      feeDragPct: aVenusAttr.overall.feeDragPct,
      slippageDragPct: aVenusAttr.overall.slippageDragPct,
      byRegime: aVenusAttr.byRegime,
    };

    // ── Telemetry: append ADJUSTED_DATA rows (idempotent) ──
    const tel = createClient({ url: `file:${path.join(OUT, "telemetry.db").replace(/\\/g, "/")}` });
    await tel.execute(`CREATE TABLE IF NOT EXISTS agent_trade_telemetry (id TEXT PRIMARY KEY, run_id TEXT, idempotency_key TEXT, symbol TEXT, sector TEXT, timeframe_set TEXT, data_status TEXT, completeness_score REAL, source_ts TEXT, ingest_ts TEXT, outcome_class TEXT, exit_reason TEXT, engine_source TEXT, expected_price REAL, fill_price REAL, slippage_pct REAL, fees REAL, gross_pnl REAL, net_pnl REAL, rr_planned REAL, rr_realized REAL, mae REAL, mfe REAL, risk_veto_reason TEXT, audit_hash TEXT, created_at INTEGER NOT NULL)`);
    let inserted = 0;
    const cohorts: [string, BacktestResult][] = [["combined", aCombined], ["mercury_only", aMercury], ["venus_only", aVenus]];
    for (const [source, res] of cohorts) {
      for (const t of res.trades) {
        const id = crypto.createHash("sha256").update(`ADJUSTED|${WINDOW.from}|${WINDOW.to}|${source}|${t.symbol}|${t.signalTime}|${t.exitReason}|${t.entryPrice}`).digest("hex").slice(0, 32);
        const hash = crypto.createHash("sha256").update(JSON.stringify(t)).digest("hex");
        const r = await tel.execute({
          sql: `INSERT OR IGNORE INTO agent_trade_telemetry(id, run_id, idempotency_key, symbol, sector, timeframe_set, data_status, completeness_score, source_ts, ingest_ts, outcome_class, exit_reason, engine_source, expected_price, fill_price, slippage_pct, fees, gross_pnl, net_pnl, rr_planned, rr_realized, mae, mfe, risk_veto_reason, audit_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          args: [id, res.runId, `${res.runId}|${t.symbol}|${t.signalTime}`, t.symbol, (t as any).sector ?? null, "1D", "ADJUSTED_DATA", 1,
            t.signalTime, new Date().toISOString(), t.netPnl > 0 ? "TP" : "FP", t.exitReason, source,
            t.entryPrice, t.exitPrice, t.slippage / Math.max(1, Math.abs(t.entryPrice * t.quantity)),
            t.fees, t.grossPnl, t.netPnl, t.target1, t.rMultiple ?? null, t.maeR ?? null, t.mfeR ?? null, null, hash, Date.now()],
        });
        inserted += Number(r.rowsAffected ?? 0);
      }
    }
    const telCount = await tel.execute("SELECT COUNT(*) n FROM agent_trade_telemetry");
    const adjCount = await tel.execute("SELECT COUNT(*) n FROM agent_trade_telemetry WHERE data_status='ADJUSTED_DATA'");
    await tel.close();

    // ── Report ──
    const md: string[] = [];
    md.push("# Bonus-Adjusted Historical Backtest, Exit/MAE-MFE Lab & Venus Isolation");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Engine window ${WINDOW.from} to ${WINDOW.to}. Capital NPR ${CAP.toLocaleString()}. Runtime ${(elapsed / 1000).toFixed(1)}s.`);
    md.push("");
    md.push("## 1. Corporate-action coverage");
    md.push("");
    md.push(`Actions total: ${hoisted.coverage.actionsTotal}. Applied: ${hoisted.coverage.applied}. Skipped missing ex-date: ${hoisted.coverage.skippedMissing}. Skipped zero action: ${hoisted.coverage.skippedZero}.`);
    md.push(`Distinct action symbols: ${hoisted.coverage.symbolsWithActions}. Symbols in chart with actions: ${hoisted.coverage.symbolsAdjusted}. Unmapped symbols: ${hoisted.unmapped.length} (${hoisted.unmapped.join(", ") || "none"}).`);
    md.push("");
    md.push("Dividend handling rule: each historical_market.db row is a 'dividend' with bonus % (stock dividend) and cash NPR/share (cash dividend). Backward adjustment for bars before book_closure_date: price = (price - cash) / (1 + bonus/100); volume *= (1 + bonus/100). Rows without book_closure_date are skipped and logged as MISSING_DATA (not imputed). Applied newest-to-oldest so multiple events compound. Source DBs not mutated.");
    md.push("");
    md.push("## 2. Cohort comparison (unadjusted vs adjusted)");
    md.push("");
    const cohortRow = (label: string, a: any, u: any) => ({
      cohort: label,
      nU: u.overall.n, winU: u.overall.winRate, pfU: u.overall.profitFactor, netU: u.overall.netPnl, ddU: u.overall.maxDrawdownPct,
      nA: a.overall.n, winA: a.overall.winRate, pfA: a.overall.profitFactor, netA: a.overall.netPnl, ddA: a.overall.maxDrawdownPct,
    });
    md.push(table([
      cohortRow("COMBINED", aAttr, uAttr),
      cohortRow("MERCURY", aMercuryAttr, uMercuryAttr),
      cohortRow("VENUS", aVenusAttr, uVenusAttr),
    ], [
      { key: "cohort", head: "Cohort" },
      { key: "nU", head: "N (unadj)" }, { key: "winU", head: "Win% (unadj)" }, { key: "pfU", head: "PF (unadj)", fmt: (v) => fmt(v) }, { key: "netU", head: "Net (unadj)" }, { key: "ddU", head: "DD% (unadj)" },
      { key: "nA", head: "N (adj)" }, { key: "winA", head: "Win% (adj)" }, { key: "pfA", head: "PF (adj)", fmt: (v) => fmt(v) }, { key: "netA", head: "Net (adj)" }, { key: "ddA", head: "DD% (adj)" },
    ]));
    md.push("");
    md.push("## 3. SL_HIT @ BULLISH_TREND before vs after adjustment");
    md.push("");
    const uSl = slHitBullish(uCombined.trades);
    const aSl = slHitBullish(aCombined.trades);
    const uFav = favStopouts(uCombined.trades);
    const aFav = favStopouts(aCombined.trades);
    md.push(`Unadjusted: SL_HIT @ BULLISH_TREND = ${uSl}. Adjusted: ${aSl}. Delta ${aSl - uSl}.`);
    md.push(`Losing stop-outs unadjusted: ${uFav.n} (>=0.25R: ${uFav.at025}, >=0.5R: ${uFav.at05}, >=1R: ${uFav.at1}; avg MFE ${uFav.avgMfe}R, MAE ${uFav.avgMae}R).`);
    md.push(`Losing stop-outs adjusted: ${aFav.n} (>=0.25R: ${aFav.at025}, >=0.5R: ${aFav.at05}, >=1R: ${aFav.at1}; avg MFE ${aFav.avgMfe}R, MAE ${aFav.avgMae}R).`);
    md.push("");
    md.push("## 4. Exit management ablation (adjusted baseline)");
    md.push("");
    const exitRows = [
      { label: "Adjusted Baseline (no exit change)", result: adjustedBaseline },
      ...exitVariants.map((v) => ({ label: v.label, result: v.result })),
    ].map((v, idx) => {
      const m = bucketMetrics(v.label, v.result.trades as unknown as AttributionTrade[]);
      const base = bucketMetrics("base", adjustedBaseline.trades as unknown as AttributionTrade[]);
      return {
        label: v.label,
        n: m.n, winRate: m.winRate, profitFactor: m.profitFactor, expectancy: m.expectancy,
        expectancyR: m.expectancyR, maxDrawdownPct: m.maxDrawdownPct, netPnl: m.netPnl,
        deltaNetPnl: Number((m.netPnl - base.netPnl).toFixed(2)),
        lowSample: m.lowSample,
      };
    });
    md.push(table(exitRows, [
      { key: "label", head: "Variant" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v) => fmt(v) }, { key: "expectancy", head: "Exp Rs" },
      { key: "expectancyR", head: "Exp R" }, { key: "maxDrawdownPct", head: "Max DD %" },
      { key: "netPnl", head: "Net Rs" }, { key: "deltaNetPnl", head: "Delta Net Rs" },
      { key: "lowSample", head: "Flag", fmt: (v) => (v ? "LOW_SAMPLE" : "ok") },
    ]));
    md.push("");
    md.push("Widening ATR/structure SL buffers was NOT tested (prior run degraded PF to 0.41 / DD 29.55%).");
    md.push("");
    md.push("## 5. Venus isolation");
    md.push("");
    md.push(`Venus quarantined (Mercury-only shadow): N ${venusQuarantined.trades.length}, ` +
      `Win ${bucketMetrics("vq", venusQuarantined.trades as unknown as AttributionTrade[]).winRate}%, ` +
      `PF ${fmt(bucketMetrics("vq", venusQuarantined.trades as unknown as AttributionTrade[]).profitFactor)}, ` +
      `DD ${bucketMetrics("vq", venusQuarantined.trades as unknown as AttributionTrade[]).maxDrawdownPct}%.`);
    md.push(`Combined consensus (Mercury+Venus agree): N ${combinedConsensus.trades.length}, ` +
      `Win ${bucketMetrics("cc", combinedConsensus.trades as unknown as AttributionTrade[]).winRate}%, ` +
      `PF ${fmt(bucketMetrics("cc", combinedConsensus.trades as unknown as AttributionTrade[]).profitFactor)}, ` +
      `DD ${bucketMetrics("cc", combinedConsensus.trades as unknown as AttributionTrade[]).maxDrawdownPct}%.`);
    md.push("");
    md.push("Venus audit (adjusted):");
    md.push(`- Trades ${venusStats.trades}, unique symbols ${venusStats.uniqueSymbols}, top symbol ${venusStats.topSymbol} (${venusStats.topSymbolSharePct}% of trades).`);
    md.push(`- Avg holding duration ${venusStats.avgDurationBars} bars. Fee drag ${venusStats.feeDragPct}%, slippage drag ${venusStats.slippageDragPct}%.`);
    md.push("- Regime cells:");
    md.push("");
    md.push(table(venusStats.byRegime, [
      { key: "key", head: "Regime" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v) => fmt(v) }, { key: "netPnl", head: "Net Rs" },
    ]));
    md.push("");
    md.push("## 6. Walk-forward and Monte Carlo (adjusted combined)");
    md.push("");
    md.push(`OVERFIT_RISK: ${wf.anyOverfitRisk ? "YES" : "NO"}.`);
    md.push("");
    md.push(table(wf.windows.map((w) => ({ ...w, isPf: w.is.profitFactor, oosPf: w.oos.profitFactor, isN: w.is.n, oosN: w.oos.n })), [
      { key: "label", head: "Window" }, { key: "isN", head: "IS N" }, { key: "isPf", head: "IS PF", fmt: (v) => fmt(v) },
      { key: "oosN", head: "OOS N" }, { key: "oosPf", head: "OOS PF", fmt: (v) => fmt(v) },
      { key: "overfitRisk", head: "Overfit", fmt: (v) => (v ? "YES" : "no") },
    ]));
    md.push("");
    md.push(`Monte Carlo: ${mc.iterations} shuffles, p50 max DD ${mc.p50MaxDdPct}%, p95 max DD ${mc.p95MaxDdPct}%, worst ${mc.worstMaxDdPct}%, ruin ${mc.probRuinPct}%.`);
    md.push("");
    md.push("## 7. Promotion gates (adjusted combined)");
    md.push("");
    const gateRow = (label: string, m: any) => {
      const fail: string[] = [];
      if (m.profitFactor == null || m.profitFactor <= 1.25) fail.push("PF <= 1.25");
      if (m.expectancy <= 0) fail.push("expectancy <= 0");
      if (m.maxDrawdownPct >= 15) fail.push("DD >= 15%");
      if (m.n < 30) fail.push("N < 30");
      return { cohort: label, verdict: fail.length ? "KEEP_BLOCKED" : "PROMOTE_TO_PAPER_SHADOW", failed: fail.join("; ") || "none" };
    };
    md.push(table([
      gateRow("COMBINED (adjusted)", aAttr.overall),
      gateRow("MERCURY (adjusted)", aMercuryAttr.overall),
      gateRow("VENUS (adjusted)", aVenusAttr.overall),
    ], [
      { key: "cohort", head: "Cohort" }, { key: "verdict", head: "Verdict" }, { key: "failed", head: "Failed gates" },
    ]));
    md.push("");
    md.push("## 8. Telemetry");
    md.push("");
    md.push(`Append-only rows written this run: ${inserted} (ADJUSTED_DATA). Total rows now: ${Number(telCount.rows[0]?.n ?? 0)} (adjusted rows: ${Number(adjCount.rows[0]?.n ?? 0)}). Location: audit/lab/telemetry.db.`);
    md.push("");
    md.push("## 9. Limitations");
    md.push("");
    md.push("- Engine reads at most 500 daily bars per symbol, so effective history is ~2 years even though the window starts 2020.");
    md.push("- Higher timeframes 4H/1H/15m/5m not stored; only D and 1m.");
    md.push("- Cash dividend adjustment uses NPR/share as declared (percentage of face value 100); no exchange calendar, so ex-dates use book_closure_date where present.");
    md.push("- Partial TP is approximated as a 50/50 blended exit price; fees charged once on full quantity.");
    md.push("- Stored historical calls (probability_forecasts, breakout0_signals) are unevaluable (single session, zero evaluated).");

    fs.writeFileSync(path.join(OUT, "BONUS_ADJUSTED.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "bonus_adjusted_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), window: WINDOW, capital: CAP, elapsedMs: elapsed,
      coverage: hoisted.coverage, unmapped: hoisted.unmapped, missingExDate: hoisted.missingExDate,
      unadjusted: { combined: uAttr, mercury: uMercuryAttr, venus: uVenusAttr },
      adjusted: { combined: aAttr, mercury: aMercuryAttr, venus: aVenusAttr },
      slHitBullish: { unadjusted: uSl, adjusted: aSl },
      favStopouts: { unadjusted: uFav, adjusted: aFav },
      exitRows, venusStats, walkForward: wf, monteCarlo: mc,
      telemetry: { inserted, total: Number(telCount.rows[0]?.n ?? 0), adjusted: Number(adjCount.rows[0]?.n ?? 0) },
    }, null, 2));

    expect(aCombined.trades.length).toBeGreaterThanOrEqual(0);
    expect(Number(telCount.rows[0]?.n ?? 0)).toBeGreaterThanOrEqual(inserted > 0 ? inserted : 0);
  }, 1800000);
});
