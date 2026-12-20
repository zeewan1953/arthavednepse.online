/**
 * Multi-factor confluence, break-even plateau and parameter stability lab.
 * Run: LAB=1 npx vitest run tests/backtest/confluence_lab.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction } from "@/lib/backtest/corporateActions";

const hoisted = vi.hoisted(() => ({
  unadjusted: new Map<string, any[]>(),
  adjusted: new Map<string, any[]>(),
  active: new Map<string, any[]>(),
  meta: new Map<string, { sector: string; listed: number; instrument: string }>(),
  symbols: [] as string[],
  actions: [] as any[],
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
const LIQ = { liquidityGate: true, minAvgTurnover: 1_000_000 };

describe.skipIf(!LAB)("confluence lab", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, kind, listed, instrument_type FROM symbols");
    for (const r of symRows.rows) hoisted.meta.set(String(r.symbol), {
      sector: r.sector ? String(r.sector) : "MISSING_TELEMETRY",
      listed: Number(r.listed ?? 1), instrument: String(r.instrument_type ?? "UNKNOWN"),
    });
    const rows = await db.execute("SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date");
    const seen = new Set<string>();
    for (const row of rows.rows) {
      const sym = String(row.symbol); const key = `${sym}|${row.trade_date}`;
      if (seen.has(key)) continue; seen.add(key);
      if (!hoisted.unadjusted.has(sym)) hoisted.unadjusted.set(sym, []);
      hoisted.unadjusted.get(sym)!.push({ tradeDate: String(row.trade_date), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume) });
    }
    hoisted.symbols = [...hoisted.unadjusted.keys()]
      .filter((s) => hoisted.meta.get(s)?.instrument === "Equity" && (hoisted.unadjusted.get(s)?.length ?? 0) >= 60).sort();
    const hdb = createClient({ url: fileUrl("historical_market.db") });
    const caRows = await hdb.execute("SELECT symbol, bonus, cash, book_closure_date FROM corporate_actions");
    await hdb.close();
    const actions: CorporateAction[] = caRows.rows.map((r: any) => ({
      symbol: String(r.symbol), bonus: Number(r.bonus ?? 0), cash: Number(r.cash ?? 0),
      bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null,
    }));
    const { adjusted } = adjustAll(new Map(hoisted.unadjusted), actions);
    hoisted.adjusted = adjusted;
    hoisted.active = adjusted;
    fs.mkdirSync(OUT, { recursive: true });
    await db.close();
  }, 300000);

  it("runs confluence stack, BE plateau, walk-forward, Monte Carlo, telemetry", async () => {
    const yieldTick = () => new Promise((r) => setTimeout(r, 0));
    const run = async (o: BacktestOptions = {}) => {
      const r = withMeta(await runBacktest(hoisted.symbols, WINDOW.from, WINDOW.to, "mercury_only", "LONG", { ...o, initialCapital: CAP }));
      await yieldTick();
      return r;
    };
    const t0 = Date.now();

    // Confluence stack
    const base = await run({});
    const beStatic = await run({ exitPolicy: "breakeven_1.0R" });
    const liq = await run({ filters: { ...LIQ } });
    const stack = await run({ exitPolicy: "breakeven_1.0R", filters: { ...LIQ } });
    const trail = await run({ beTriggerR: 1.0, beTrail: true, filters: { ...LIQ } });

    const baseM = bucketMetrics("base", base.trades as unknown as AttributionTrade[]);
    const beM = bucketMetrics("be", beStatic.trades as unknown as AttributionTrade[]);
    const liqM = bucketMetrics("liq", liq.trades as unknown as AttributionTrade[]);
    const stackM = bucketMetrics("stack", stack.trades as unknown as AttributionTrade[]);
    const trailM = bucketMetrics("trail", trail.trades as unknown as AttributionTrade[]);

    const feeDragOf = (res: BacktestResult) => {
      const fees = res.trades.reduce((s, t) => s + (t.fees ?? 0), 0);
      const slip = res.trades.reduce((s, t) => s + (t.slippage ?? 0), 0);
      const gross = res.trades.reduce((s, t) => s + Math.abs(t.grossPnl ?? 0), 0) || 1;
      return { feeDrag: Number(((fees / gross) * 100).toFixed(2)), slipDrag: Number(((slip / gross) * 100).toFixed(2)) };
    };
    const stackRows = [
      { label: "1 Adjusted MERCURY baseline", m: baseM, res: base },
      { label: "2 + Break-Even @ +1.0R (static)", m: beM, res: beStatic },
      { label: "3 + Agent 01 liquidity floor", m: liqM, res: liq },
      { label: "4 + BE@1.0R + liquidity (stack)", m: stackM, res: stack },
      { label: "5 Trailing after +1.0R (on stack)", m: trailM, res: trail },
    ].map((v) => {
      const d = feeDragOf(v.res);
      return {
        label: v.label, n: v.m.n, winRate: v.m.winRate, profitFactor: v.m.profitFactor,
        expectancy: v.m.expectancy, maxDrawdownPct: v.m.maxDrawdownPct,
        feeDrag: d.feeDrag, slippageDrag: d.slipDrag,
        netPnl: v.m.netPnl, deltaNetPnl: Number((v.m.netPnl - baseM.netPnl).toFixed(2)),
        lowSample: v.m.lowSample,
      };
    });

    // BE plateau sweep on MERCURY + liquidity floor
    const triggers = [0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.5];
    const plateauRows: any[] = [];
    for (const tr of triggers) {
      for (const buf of [0, 0.0083]) {
        const r = await run({ beTriggerR: tr, beTrail: false, beFeeBufferPct: buf, filters: { ...LIQ } });
        const m = bucketMetrics(`be${tr}-${buf}`, r.trades as unknown as AttributionTrade[]);
        plateauRows.push({
          trigger: tr, feeBuffer: buf === 0 ? "none" : "cost",
          n: m.n, winRate: m.winRate, profitFactor: m.profitFactor, expectancy: m.expectancy,
          maxDrawdownPct: m.maxDrawdownPct, netPnl: m.netPnl,
          pfOk: m.profitFactor != null && m.profitFactor > 1.10,
          ddOk: m.maxDrawdownPct < 16,
        });
      }
    }
    // SPIKE_RISK: count adjacent triggers (no fee buffer) with PF>1.10 and DD<16
    const noBuf = plateauRows.filter((r) => r.feeBuffer === "none");
    let maxRun = 0, cur = 0;
    for (const r of noBuf) { if (r.pfOk && r.ddOk) { cur++; maxRun = Math.max(maxRun, cur); } else cur = 0; }
    const spikeRisk = maxRun < 3;

    // Top candidate = stack (BE@1.0R + liquidity) for walk-forward
    const topAttr = computeAttribution(stack.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
    const wf = evaluateWalkForward(WF_WINDOWS, stack.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
    const mc = monteCarlo(stack.trades as unknown as AttributionTrade[], { iterations: 1000, seed: 42, startingCapital: CAP });

    // Concentration audit (top candidate)
    const bySym = new Map<string, number>();
    for (const t of stack.trades) bySym.set(t.symbol, (bySym.get(t.symbol) ?? 0) + 1);
    const topSym = [...bySym.entries()].sort((a, b) => b[1] - a[1])[0];
    const top3Syms = [...bySym.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const top3SymShare = stack.trades.length ? Number((top3Syms.reduce((s, e) => s + e[1], 0) / stack.trades.length * 100).toFixed(2)) : 0;
    const bySector = new Map<string, number>();
    for (const t of stack.trades) bySector.set((t as any).sector ?? "MISSING", (bySector.get((t as any).sector ?? "MISSING") ?? 0) + 1);
    const top3Sec = [...bySector.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const top3SecShare = stack.trades.length ? Number((top3Sec.reduce((s, e) => s + e[1], 0) / stack.trades.length * 100).toFixed(2)) : 0;
    const regimeSplit = new Map<string, number>();
    for (const t of stack.trades) regimeSplit.set(t.regime ?? "MISSING", (regimeSplit.get(t.regime ?? "MISSING") ?? 0) + 1);

    // Promotion gates for top candidate
    const gateFail: string[] = [];
    if (stackM.profitFactor == null || stackM.profitFactor <= 1.25) gateFail.push("PF <= 1.25");
    if (stackM.expectancy <= 0) gateFail.push("expectancy <= 0");
    if (stackM.maxDrawdownPct >= 15) gateFail.push("DD >= 15%");
    if (mc.p95MaxDdPct >= 15) gateFail.push("MC p95 DD >= 15%");
    if (stackM.n < 30) gateFail.push("N < 30");
    if (wf.anyOverfitRisk) gateFail.push("OVERFIT_RISK YES");
    if (spikeRisk) gateFail.push("SPIKE_RISK YES");
    const verdict = gateFail.length ? "KEEP_BLOCKED" : "PROMOTE_TO_PAPER_SHADOW";

    // Telemetry (append top candidate + baseline, idempotent)
    const tel = createClient({ url: `file:${path.join(OUT, "telemetry.db").replace(/\\/g, "/")}` });
    await tel.execute(`CREATE TABLE IF NOT EXISTS agent_trade_telemetry (id TEXT PRIMARY KEY, run_id TEXT, idempotency_key TEXT, symbol TEXT, sector TEXT, timeframe_set TEXT, data_status TEXT, completeness_score REAL, source_ts TEXT, ingest_ts TEXT, outcome_class TEXT, exit_reason TEXT, engine_source TEXT, expected_price REAL, fill_price REAL, slippage_pct REAL, fees REAL, gross_pnl REAL, net_pnl REAL, rr_planned REAL, rr_realized REAL, mae REAL, mfe REAL, risk_veto_reason TEXT, audit_hash TEXT, created_at INTEGER NOT NULL)`);
    let inserted = 0;
    for (const [label, res] of [["confluence_base", base], ["confluence_stack", stack]] as [string, BacktestResult][]) {
      for (const t of res.trades) {
        const id = crypto.createHash("sha256").update(`CONFLUENCE|${label}|${WINDOW.from}|${WINDOW.to}|${t.symbol}|${t.signalTime}|${t.exitReason}|${t.entryPrice}`).digest("hex").slice(0, 32);
        const hash = crypto.createHash("sha256").update(JSON.stringify(t)).digest("hex");
        const r = await tel.execute({
          sql: `INSERT OR IGNORE INTO agent_trade_telemetry(id, run_id, idempotency_key, symbol, sector, timeframe_set, data_status, completeness_score, source_ts, ingest_ts, outcome_class, exit_reason, engine_source, expected_price, fill_price, slippage_pct, fees, gross_pnl, net_pnl, rr_planned, rr_realized, mae, mfe, risk_veto_reason, audit_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          args: [id, res.runId, `${res.runId}|${t.symbol}|${t.signalTime}`, t.symbol, (t as any).sector ?? null, "1D", "ADJUSTED_DATA", 1,
            t.signalTime, new Date().toISOString(), t.netPnl > 0 ? "TP" : "FP", t.exitReason, `mercury_${label}`,
            t.entryPrice, t.exitPrice, t.slippage / Math.max(1, Math.abs(t.entryPrice * t.quantity)),
            t.fees, t.grossPnl, t.netPnl, t.target1, t.rMultiple ?? null, t.maeR ?? null, t.mfeR ?? null, null, hash, Date.now()],
        });
        inserted += Number(r.rowsAffected ?? 0);
      }
    }
    const telCount = await tel.execute("SELECT COUNT(*) n FROM agent_trade_telemetry");
    await tel.close();

    const elapsed = Date.now() - t0;
    const md: string[] = [];
    md.push("# Multi-Factor Confluence, Break-Even Plateau & Parameter Stability Lab");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Runtime ${(elapsed/1000).toFixed(1)}s. Window ${WINDOW.from} to ${WINDOW.to}. Capital NPR ${CAP.toLocaleString()}.`);
    md.push("");
    md.push("## 1. Confluence stack (MERCURY, Venus quarantined)");
    md.push("");
    md.push(table(stackRows, [
      { key: "label", head: "Variant" }, { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v) => fmt(v) }, { key: "expectancy", head: "Exp Rs" },
      { key: "maxDrawdownPct", head: "Max DD %" }, { key: "feeDrag", head: "Fee drag %" },
      { key: "slippageDrag", head: "Slip drag %" }, { key: "netPnl", head: "Net Rs" },
      { key: "deltaNetPnl", head: "Delta Net Rs" },
    ]));
    md.push("");
    md.push("## 2. Break-even plateau (MERCURY + liquidity floor)");
    md.push("");
    md.push(table(plateauRows, [
      { key: "trigger", head: "BE trigger (R)" }, { key: "feeBuffer", head: "Fee buffer" },
      { key: "n", head: "N" }, { key: "winRate", head: "Win %" },
      { key: "profitFactor", head: "PF", fmt: (v) => fmt(v) }, { key: "expectancy", head: "Exp Rs" },
      { key: "maxDrawdownPct", head: "Max DD %" }, { key: "netPnl", head: "Net Rs" },
      { key: "pfOk", head: "PF>1.10", fmt: (v) => (v ? "yes" : "no") },
      { key: "ddOk", head: "DD<16", fmt: (v) => (v ? "yes" : "no") },
    ]));
    md.push("");
    md.push(`SPIKE_RISK: ${spikeRisk ? "YES" : "NO"} (longest run of adjacent triggers with PF>1.10 and DD<16 = ${maxRun}).`);
    md.push("");
    md.push("## 3. Walk-forward and Monte Carlo (top candidate: BE@1.0R + liquidity)");
    md.push("");
    md.push(`OVERFIT_RISK: ${wf.anyOverfitRisk ? "YES" : "NO"}.`);
    md.push("");
    md.push(table(wf.windows.map((w) => ({ ...w, isPf: w.is.profitFactor, oosPf: w.oos.profitFactor, isN: w.is.n, oosN: w.oos.n })), [
      { key: "label", head: "Window" }, { key: "isN", head: "IS N" }, { key: "isPf", head: "IS PF", fmt: (v) => fmt(v) },
      { key: "oosN", head: "OOS N" }, { key: "oosPf", head: "OOS PF", fmt: (v) => fmt(v) },
      { key: "overfitRisk", head: "Overfit", fmt: (v) => (v ? "YES" : "no") },
    ]));
    md.push("");
    md.push(`Monte Carlo: ${mc.iterations} shuffles, p50 DD ${mc.p50MaxDdPct}%, p95 DD ${mc.p95MaxDdPct}%, worst ${mc.worstMaxDdPct}%, ruin ${mc.probRuinPct}%.`);
    md.push("");
    md.push("## 4. Concentration audit (top candidate)");
    md.push("");
    md.push(`Top symbol: ${topSym?.[0]} (${topSym?.[1]} trades, ${stack.trades.length ? ((topSym?.[1] ?? 0)/stack.trades.length*100).toFixed(2) : 0}%). Top 3 symbols share ${top3SymShare}%.`);
    md.push(`Top 3 sectors: ${top3Sec.map((e) => `${e[0]} ${e[1]}`).join(", ")} (share ${top3SecShare}%).`);
    md.push("Regime split: " + [...regimeSplit.entries()].map(([k, v]) => `${k} ${v}`).join(", ") + ".");
    md.push("");
    md.push("## 5. Promotion gates (top candidate)");
    md.push("");
    md.push(`Verdict: ${verdict}. Failed: ${gateFail.join("; ") || "none"}.`);
    md.push("");
    md.push("## 6. Telemetry");
    md.push("");
    md.push(`Rows written: ${inserted}. Total rows now: ${Number(telCount.rows[0]?.n ?? 0)}.`);
    md.push("");
    md.push("## 7. Limitations");
    md.push("");
    md.push("- 500-bar cap per symbol (~2 years effective history).");
    md.push("- Higher timeframes not stored.");
    md.push("- Fee buffer uses a fixed 0.83% round-trip estimate (2x brokerage+SEBON+slippage).");

    fs.writeFileSync(path.join(OUT, "CONFLUENCE_LAB.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "confluence_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), window: WINDOW, capital: CAP, elapsedMs: elapsed,
      stackRows, plateauRows, spikeRisk, maxRun, walkForward: wf, monteCarlo: mc,
      concentration: { topSym, top3SymShare, top3Sec, top3SecShare, regimeSplit: Object.fromEntries(regimeSplit) },
      verdict, gateFail, telemetry: { inserted, total: Number(telCount.rows[0]?.n ?? 0) },
    }, null, 2));

    expect(stack.trades.length).toBeGreaterThanOrEqual(0);
  }, 1800000);
});
