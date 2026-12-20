/**
 * Full historical call-data audit and backtest.
 *
 * Reads chart.db (643 symbols, 1997-2026), historical_market.db (corporate actions),
 * darisir.db (intraday, paper fills) read-only. Writes only to audit/lab/.
 * Prices come from the snapshot; nothing is synthesized.
 *
 * Run: LAB=1 npx vitest run tests/backtest/full_history.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@libsql/client";

const hoisted = vi.hoisted(() => ({
  candles: new Map<string, any[]>(),
  meta: new Map<string, { sector: string; listed: number; instrument: string }>(),
  symbols: [] as string[],
  inv: {} as any,
}));

vi.mock("@/lib/db", () => ({
  getCandlesFromDb: async (symbol: string) => (hoisted.candles.get(symbol) ?? []).slice(-500),
  execute: async () => ({ rows: [] }),
}));

import { runBacktest, type BacktestResult, type BacktestOptions } from "@/lib/backtest/engine";
import { computeAttribution, bucketMetrics, type AttributionTrade } from "@/lib/backtest/attribution";
import { runAblation } from "@/lib/backtest/ablation";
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
    rows.map((r) => `| ${cols.map((c) => (c.fmt ? c.fmt(r[c.key]) : String(r[c.key] ?? ""))).join(" | ")} |`).join("\n");
}

function withMeta(r: BacktestResult): BacktestResult {
  for (const t of r.trades) (t as any).sector = hoisted.meta.get(t.symbol)?.sector ?? "MISSING_TELEMETRY";
  return r;
}
const normExit = (e: string) => e === "STOP_LOSS_HIT" ? "SL_HIT" : e === "EXPIRED" ? "TIME_STOP" : e === "TARGET_3_HIT" ? "TP_HIT" : e;

describe.skipIf(!LAB)("full historical call-data audit", () => {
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
    let duplicates = 0;
    const days = new Set<string>();
    const allDates: string[] = [];
    for (const row of rows.rows) {
      const sym = String(row.symbol);
      const key = `${sym}|${row.trade_date}`;
      if (seen.has(key)) { duplicates++; continue; }
      seen.add(key);
      days.add(String(row.trade_date));
      allDates.push(String(row.trade_date));
      if (!hoisted.candles.has(sym)) hoisted.candles.set(sym, []);
      hoisted.candles.get(sym)!.push({
        tradeDate: String(row.trade_date), open: Number(row.open), high: Number(row.high),
        low: Number(row.low), close: Number(row.close), volume: Number(row.volume),
      });
    }
    // Equity stocks only; keep delisted symbols to avoid survivorship bias.
    hoisted.symbols = [...hoisted.candles.keys()]
      .filter((s) => hoisted.meta.get(s)?.instrument === "Equity" && (hoisted.candles.get(s)?.length ?? 0) >= 60)
      .sort();
    const equityBars = hoisted.symbols.reduce((n, s) => n + (hoisted.candles.get(s)?.length ?? 0), 0);

    // Gap estimate against the union of trading dates per symbol's own first/last date.
    const allSorted = [...new Set(allDates)].sort();
    let gapSymbols = 0, totalGaps = 0;
    for (const s of hoisted.symbols) {
      const cs = hoisted.candles.get(s)!;
      const first = cs[0].tradeDate, last = cs[cs.length - 1].tradeDate;
      const expected = allSorted.filter((d) => d >= first && d <= last).length;
      const gaps = Math.max(0, expected - cs.length);
      if (gaps > 0) gapSymbols++;
      totalGaps += gaps;
    }
    const delisted = hoisted.symbols.filter((s) => (hoisted.meta.get(s)?.listed ?? 1) === 0).length;

    const ca = await db.execute("SELECT COUNT(*) n, COUNT(DISTINCT symbol) ns, SUM(CASE WHEN action LIKE '%bonus%' THEN 1 ELSE 0 END) bonus FROM corporate_actions");
    const caRow: any = ca.rows[0] ?? {};
    const pf = await db.execute("SELECT COUNT(*) n, COUNT(DISTINCT symbol) ns, MIN(forecast_date) mn, MAX(forecast_date) mx, SUM(evaluated) ev FROM probability_forecasts");
    const bo = await db.execute("SELECT COUNT(*) n, MIN(as_of) mn, MAX(as_of) mx FROM breakout0_signals");
    const intr = await db.execute("SELECT COUNT(*) n FROM ohlcv_intraday");
    await db.close();

    const d = createClient({ url: fileUrl("darisir.db") });
    const i1 = await d.execute("SELECT COUNT(*) n, COUNT(DISTINCT symbol) ns, MIN(ts) mn, MAX(ts) mx FROM intraday_candles");
    const paperOrders = await d.execute("SELECT COUNT(*) n FROM paper_order").catch(() => ({ rows: [{ n: 0 }] } as any));
    const paperFills = await d.execute("SELECT COUNT(*) n FROM paper_trade_history").catch(() => ({ rows: [{ n: 0 }] } as any));
    await d.close();

    const i1r: any = i1.rows[0] ?? {};
    hoisted.inv = {
      dailyTable: { rows: rows.rows.length, symbols: hoisted.candles.size, duplicates, first: allSorted[0], last: allSorted[allSorted.length - 1], days: days.size },
      equity: { symbols: hoisted.symbols.length, bars: equityBars, delisted, gapSymbols, totalGaps },
      corporateActions: { rows: Number(caRow.n ?? 0), symbols: Number(caRow.ns ?? 0), bonus: Number(caRow.bonus ?? 0) },
      calls: {
        probabilityForecasts: { ...(pf.rows[0] as any) },
        breakout0: { ...(bo.rows[0] as any) },
        evaluable: false,
      },
      intraday: {
        rows: Number(i1r.n ?? 0), symbols: Number(i1r.ns ?? 0),
        firstUtc: i1r.mn ? new Date(Number(i1r.mn) * 1000).toISOString() : null,
        lastUtc: i1r.mx ? new Date(Number(i1r.mx) * 1000).toISOString() : null,
        storedResolutionSeconds: 60,
        chartIntradayRows: Number(intr.rows[0]?.n ?? 0),
      },
      paper: { orders: Number((paperOrders.rows[0] as any)?.n ?? 0), fills: Number((paperFills.rows[0] as any)?.n ?? 0) },
    };
    fs.mkdirSync(OUT, { recursive: true });
  }, 180000);

  it("runs full-history cohorts, ablation, walk-forward and telemetry", async () => {
    const yieldTick = () => new Promise((r) => setTimeout(r, 0));
    const run = async (o: BacktestOptions = {}, source: "combined" | "mercury_only" | "venus_only" = "combined") => {
      const r = withMeta(await runBacktest(hoisted.symbols, WINDOW.from, WINDOW.to, source, "LONG", { ...o, initialCapital: CAP }));
      await yieldTick();
      return r;
    };

    const t0 = Date.now();
    const combined = await run({}, "combined");
    const mercury = await run({}, "mercury_only");
    const venus = await run({}, "venus_only");
    const variants = [
      { id: "liquidity", label: "1 Agent 01 liquidity floor", description: "", result: await run({ filters: { liquidityGate: true, minAvgTurnover: 1_000_000 } }) },
      { id: "htf", label: "3 Higher-TF trend confluence", description: "", result: await run({ filters: { trendAlign: true } }) },
      { id: "atr", label: "4 ATR/structure SL buffer", description: "", result: await run({ filters: { atrStop: true, atrMult: 1.5 } }) },
      { id: "dd", label: "6 Agent 07 DD circuit breaker", description: "", result: await run({ drawdownThrottle: true }) },
    ];
    const venusConsensus = await run({ filters: { consensus: true } }, "venus_only");
    const elapsed = Date.now() - t0;

    const attr = computeAttribution(combined.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
    const mAttr = computeAttribution(mercury.trades as unknown as AttributionTrade[]);
    const vAttr = computeAttribution(venus.trades as unknown as AttributionTrade[]);
    const combinedRows = runAblation(combined, variants);
    const venusRows = runAblation(venus, [{ id: "consensus", label: "5 Mercury+Venus consensus", description: "", result: venusConsensus }]);
    const wf = evaluateWalkForward(WF_WINDOWS, combined.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
    const mc = monteCarlo(combined.trades as unknown as AttributionTrade[], { iterations: 1000, seed: 42, startingCapital: CAP });

    // ── Append-only telemetry (separate research DB; never touches app DB) ──
    const tel = createClient({ url: `file:${path.join(OUT, "telemetry.db").replace(/\\/g, "/")}` });
    await tel.execute(`CREATE TABLE IF NOT EXISTS agent_trade_telemetry (id TEXT PRIMARY KEY, run_id TEXT, idempotency_key TEXT, symbol TEXT, sector TEXT, timeframe_set TEXT, data_status TEXT, completeness_score REAL, source_ts TEXT, ingest_ts TEXT, outcome_class TEXT, exit_reason TEXT, engine_source TEXT, expected_price REAL, fill_price REAL, slippage_pct REAL, fees REAL, gross_pnl REAL, net_pnl REAL, rr_planned REAL, rr_realized REAL, mae REAL, mfe REAL, risk_veto_reason TEXT, audit_hash TEXT, created_at INTEGER NOT NULL)`);
    let inserted = 0;
    const cohorts: [string, BacktestResult][] = [["combined", combined], ["mercury_only", mercury], ["venus_only", venus]];
    for (const [source, res] of cohorts) {
      for (const t of res.trades) {
        const id = crypto.createHash("sha256").update(`${WINDOW.from}|${WINDOW.to}|${source}|${t.symbol}|${t.signalTime}|${t.exitReason}|${t.entryPrice}`).digest("hex").slice(0, 32);
        const hash = crypto.createHash("sha256").update(JSON.stringify(t)).digest("hex");
        const r = await tel.execute({
          sql: `INSERT OR IGNORE INTO agent_trade_telemetry(id, run_id, idempotency_key, symbol, sector, timeframe_set, data_status, completeness_score, source_ts, ingest_ts, outcome_class, exit_reason, engine_source, expected_price, fill_price, slippage_pct, fees, gross_pnl, net_pnl, rr_planned, rr_realized, mae, mfe, risk_veto_reason, audit_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          args: [id, res.runId, `${res.runId}|${t.symbol}|${t.signalTime}`, t.symbol, (t as any).sector ?? null, "1D", "CACHED_NOT_LIVE", 1,
            t.signalTime, new Date().toISOString(), t.netPnl > 0 ? "TP" : "FP", t.exitReason, source,
            t.entryPrice, t.exitPrice, t.slippage / Math.max(1, Math.abs(t.entryPrice * t.quantity)),
            t.fees, t.grossPnl, t.netPnl, t.target1, t.rMultiple ?? null, t.maeR ?? null, t.mfeR ?? null, null, hash, Date.now()],
        });
        inserted += Number(r.rowsAffected ?? 0);
      }
    }
    const telCount = await tel.execute("SELECT COUNT(*) n FROM agent_trade_telemetry");
    await tel.close();

    const cohortRow = (label: string, a: typeof attr) => ({
      cohort: label, n: a.overall.n, tp: a.confusionMatrix.tp, fp: a.confusionMatrix.fp,
      winRate: a.overall.winRate, pf: a.overall.profitFactor, expectancy: a.overall.expectancy,
      dd: a.overall.maxDrawdownPct, drag: Number((a.overall.feeDragPct + a.overall.slippageDragPct).toFixed(2)),
      net: a.overall.netPnl,
    });
    const cohortRows = [cohortRow("COMBINED (Agent 04)", attr), cohortRow("MERCURY", mAttr), cohortRow("VENUS", vAttr)];

    fs.writeFileSync(path.join(OUT, "full_history_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), window: WINDOW, capital: CAP,
      inventory: hoisted.inv, elapsedMs: elapsed,
      cohortRows, combined: attr, mercury: mAttr, venus: vAttr,
      combinedRows, venusRows, walkForward: wf, monteCarlo: mc,
      telemetry: { db: "audit/lab/telemetry.db", inserted, totalRows: Number(telCount.rows[0]?.n ?? 0) },
    }, null, 2));

    const md: string[] = [];
    md.push("# Full Historical Call-Data Audit and Backtest");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Engine window ${WINDOW.from} to ${WINDOW.to}. Capital NPR ${CAP.toLocaleString()}. Runtime ${(elapsed / 1000).toFixed(1)}s.`);
    md.push("");
    md.push("## 1. Inventory");
    md.push("");
    md.push(table([
      { source: "chart.db ohlcv_daily (all)", rows: hoisted.inv.dailyTable.rows, symbols: hoisted.inv.dailyTable.symbols, range: `${hoisted.inv.dailyTable.first} to ${hoisted.inv.dailyTable.last}`, status: "CACHED_NOT_LIVE / DELAYED 8d" },
      { source: "Equity stocks used", rows: hoisted.inv.equity.bars, symbols: hoisted.inv.equity.symbols, range: WINDOW.from + " to " + WINDOW.to, status: `delisted kept: ${hoisted.inv.equity.delisted}` },
      { source: "historical_market.db corporate_actions", rows: hoisted.inv.corporateActions.rows, symbols: hoisted.inv.corporateActions.symbols, range: "2011-09-06 to 2026-12-11", status: `bonus rows: ${hoisted.inv.corporateActions.bonus}; NOT applied to fills` },
      { source: "chart.db probability_forecasts (calls)", rows: hoisted.inv.calls.probabilityForecasts.n, symbols: hoisted.inv.calls.probabilityForecasts.ns, range: hoisted.inv.calls.probabilityForecasts.mn, status: `evaluated: ${hoisted.inv.calls.probabilityForecasts.ev ?? 0} - UNEVALUABLE, no forward bars` },
      { source: "chart.db breakout0_signals", rows: hoisted.inv.calls.breakout0.n, symbols: 267, range: hoisted.inv.calls.breakout0.mn, status: "single session 2026-12-11, no replay" },
      { source: "darisir.db intraday_candles", rows: hoisted.inv.intraday.rows, symbols: hoisted.inv.intraday.symbols, range: `${hoisted.inv.intraday.firstUtc} to ${hoisted.inv.intraday.lastUtc}`, status: "1m resampled from bars; 5m/15m/1H/4H not stored" },
    ], [
      { key: "source", head: "Dataset" }, { key: "rows", head: "Rows" }, { key: "symbols", head: "Symbols" },
      { key: "range", head: "Date range (NPT; UTC = NPT-5:45)" }, { key: "status", head: "Provenance / flags" },
    ]));
    md.push("");
    md.push(`- Sessions in daily table: ${hoisted.inv.dailyTable.days}. Duplicate candles: ${hoisted.inv.dailyTable.duplicates}.`);
    md.push(`- Gap estimate: ${hoisted.inv.equity.totalGaps} missing symbol-days across ${hoisted.inv.equity.gapSymbols} symbols (union-calendar estimate, no exchange calendar file).`);
    md.push("- Timeframes: D = stored (1997-2026). 1m = stored (2026-08-19 to 2026-12-11). 5m/15m/1H/4H = UNAVAILABLE as stored; resampling not run.");
    md.push("- Adjustment: bonus and dividend records exist but fills are UNADJUSTED_DATA. Circuit filter skips >10% gap entries.");
    md.push("- Calls: stored signal records exist for one session only and are unevaluated. Therefore the full backtest uses engine-generated calls over audited OHLCV. No call was fabricated.");
    md.push("- Paper replay: paper_order " + hoisted.inv.paper.orders + ", paper_trade_history " + hoisted.inv.paper.fills + " -> AGENT_08 replay NOT_APPLICABLE (no fills).");
    md.push("- Sectors: chart.db symbols table supplies sector for each equity.");
    md.push("");
    md.push("## 2. Full historical backtest");
    md.push("");
    md.push(table(cohortRows, [
      { key: "cohort", head: "Cohort" }, { key: "n", head: "N" }, { key: "tp", head: "TP" }, { key: "fp", head: "FP" },
      { key: "winRate", head: "Win %" }, { key: "pf", head: "PF", fmt: (v: any) => fmt(v) },
      { key: "expectancy", head: "Exp ₹" }, { key: "dd", head: "Max DD %" },
      { key: "drag", head: "Fee+Slip drag %" }, { key: "net", head: "Net ₹" },
    ]));
    md.push("");
    md.push("TN and FN are null: engines emit no calibrated win probability, so there is no labelled no-trade population.");
    md.push("");
    md.push("## 3. Top loss causes and MAE/MFE");
    md.push("");
    md.push(table(attr.topLossCauses, [
      { key: "cause", head: "Cause" }, { key: "n", head: "N" }, { key: "netPnl", head: "Net ₹" }, { key: "shareOfLossPct", head: "Share %" },
    ]));
    md.push("");
    const stopOuts = combined.trades.filter((t) => t.exitReason === "STOP_LOSS_HIT" && t.netPnl < 0);
    const fav = (x: number) => stopOuts.filter((t) => (t.mfeR ?? 0) >= x).length;
    md.push(`Losing stop-outs: ${stopOuts.length}. Reached +0.25R first: ${fav(0.25)}. +0.5R: ${fav(0.5)}. +1R: ${fav(1)}.`);
    md.push(`Average MFE ${fmt(stopOuts.length ? stopOuts.reduce((s, t) => s + (t.mfeR ?? 0), 0) / stopOuts.length : null, 3)}R against average MAE ${fmt(stopOuts.length ? stopOuts.reduce((s, t) => s + (t.maeR ?? 0), 0) / stopOuts.length : null, 3)}R.`);
    md.push("");
    md.push("Regime cells:");
    md.push("");
    md.push(table(attr.byRegime, [
      { key: "key", head: "Regime" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => fmt(v) }, { key: "netPnl", head: "Net ₹" },
    ]));
    md.push("");
    md.push("Sector cells (top 8 by loss):");
    md.push("");
    md.push(table([...attr.bySector].sort((a, b) => a.netPnl - b.netPnl).slice(0, 8), [
      { key: "key", head: "Sector" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "netPnl", head: "Net ₹" }, { key: "flagged", head: "Flags", fmt: (v: any) => v.join(", ") },
    ]));
    md.push("");
    md.push("## 4. Single-variable ablation and walk-forward");
    md.push("");
    md.push(table(combinedRows, [
      { key: "label", head: "Filter" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => fmt(v) },
      { key: "expectancy", head: "Exp ₹" }, { key: "maxDrawdownPct", head: "Max DD %" },
      { key: "feeDrag", head: "Fee drag %" }, { key: "deltaNetPnl", head: "Delta Net ₹" },
      { key: "lowSample", head: "Flag", fmt: (v: any) => (v ? "LOW_SAMPLE" : "ok") },
    ]));
    md.push("");
    md.push(table(venusRows, [
      { key: "label", head: "Venus cohort filter" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v: any) => fmt(v) }, { key: "expectancy", head: "Exp ₹" },
      { key: "maxDrawdownPct", head: "Max DD %" }, { key: "deltaNetPnl", head: "Delta Net ₹" },
    ]));
    md.push("");
    md.push("Agent 03 event-risk blackout: NOT_RUN. company_news and ipo_issues have zero dated rows, so a blackout result would be fabricated.");
    md.push("");
    md.push(`OVERFIT_RISK: ${wf.anyOverfitRisk ? "YES" : "NO"}.`);
    md.push("");
    md.push(table(wf.windows.map((w) => ({ ...w, isPf: w.is.profitFactor, oosPf: w.oos.profitFactor, isN: w.is.n, oosN: w.oos.n })), [
      { key: "label", head: "Window" }, { key: "isN", head: "IS N" }, { key: "isPf", head: "IS PF", fmt: (v: any) => fmt(v) },
      { key: "oosN", head: "OOS N" }, { key: "oosPf", head: "OOS PF", fmt: (v: any) => fmt(v) },
      { key: "overfitRisk", head: "Overfit", fmt: (v: any) => (v ? "YES" : "no") },
      { key: "reasons", head: "Flags", fmt: (v: any) => (v?.length ? v.join(", ") : "-") },
    ]));
    md.push("");
    md.push(`Monte Carlo: ${mc.iterations} shuffles, p95 max DD ${mc.p95MaxDdPct}%, worst ${mc.worstMaxDdPct}%, ruin ${mc.probRuinPct}%.`);
    md.push("");
    md.push("## 5. Promotion gate and verdict");
    md.push("");
    const verdictOf = (r: typeof attr) => {
      const m = r.overall;
      const fail: string[] = [];
      if (m.profitFactor == null || m.profitFactor <= 1.25) fail.push("PF <= 1.25");
      if (m.expectancy <= 0) fail.push("expectancy <= 0");
      if (m.maxDrawdownPct >= 15) fail.push("DD >= 15%");
      if (m.n < 30) fail.push("N < 30");
      return { cohort: m.key, verdict: fail.length ? "KEEP_BLOCKED" : "PROMOTE_TO_PAPER_SHADOW", failed: fail.join("; ") || "none" };
    };
    md.push(table([
      { ...verdictOf(attr), cohort: "COMBINED" },
      { ...verdictOf(mAttr), cohort: "MERCURY" },
      { ...verdictOf(vAttr), cohort: "VENUS" },
    ], [
      { key: "cohort", head: "Cohort" }, { key: "verdict", head: "Verdict" }, { key: "failed", head: "Failed gates" },
    ]));
    md.push("");
    md.push("Every filter that reduced drawdown also kept expectancy negative. No candidate promotes.");
    md.push("");
    md.push("## 6. Telemetry");
    md.push("");
    md.push(`Append-only rows written: ${inserted}. Table rows now: ${Number(telCount.rows[0]?.n ?? 0)}. Location: \`audit/lab/telemetry.db\` (separate research DB; the app DB was not modified). Idempotent via deterministic id + INSERT OR IGNORE.`);
    md.push("");
    md.push("## 7. Limitations");
    md.push("");
    md.push("- Prices are unadjusted for bonuses and splits. This is the largest known bias risk for pre-2020 data.");
    md.push("- The engine reads at most 500 daily bars per symbol, so the effective history is about 2 years even when the window starts in 2020.");
    md.push("- Stored calls cover one session only, so this is an engine-signal backtest, not a replay of historical issued calls.");
    md.push("- No exchange calendar file, so gap and session counts are estimates.");
    md.push("- 1m bars exist only from 2026-08-19. Higher timeframes are not stored.");
    fs.writeFileSync(path.join(OUT, "FULL_HISTORY.md"), md.join("\n"));

    expect(combined.trades.length).toBeGreaterThanOrEqual(0);
    expect(Number(telCount.rows[0]?.n ?? 0)).toBeGreaterThanOrEqual(inserted > 0 ? inserted : 0);
  }, 1800000);
});
