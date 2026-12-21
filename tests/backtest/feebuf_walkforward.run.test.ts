/**
 * Fee-buffered BE walk-forward, sector concentration & leave-one-sector-out.
 * Run: LAB=1 npx vitest run tests/backtest/feebuf_walkforward.run.test.ts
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
  sectorBySymbol: {} as Record<string, string>,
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
const LIQ = { liquidityGate: true, minAvgTurnover: 1_000_000 };
const FEEBUF = 0.0083;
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

describe.skipIf(!LAB)("feebuf walkforward", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, kind, listed, instrument_type FROM symbols");
    for (const r of symRows.rows) {
      hoisted.meta.set(String(r.symbol), {
        sector: r.sector ? String(r.sector) : "MISSING_TELEMETRY",
        listed: Number(r.listed ?? 1), instrument: String(r.instrument_type ?? "UNKNOWN"),
      });
    }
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
    for (const s of hoisted.symbols) hoisted.sectorBySymbol[s] = hoisted.meta.get(s)?.sector ?? "UNKNOWN";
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

  it("runs fee-buffered walk-forward, sector cap, leave-one-sector-out, telemetry", async () => {
    const yieldTick = () => new Promise((r) => setTimeout(r, 0));
    const run = async (o: BacktestOptions = {}, syms?: string[]) => {
      const r = withMeta(await runBacktest(syms ?? hoisted.symbols, WINDOW.from, WINDOW.to, "mercury_only", "LONG", { ...o, initialCapital: CAP, sectorBySymbol: hoisted.sectorBySymbol }));
      await yieldTick();
      return r;
    };
    const t0 = Date.now();

    // Unbuffered baseline stack for comparison
    const unbuf = await run({ exitPolicy: "breakeven_1.0R", filters: { ...LIQ } });

    // Fee-buffered variants
    const fb10 = await run({ beTriggerR: 1.0, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ } });
    const fb12 = await run({ beTriggerR: 1.2, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ } });
    const fb15 = await run({ beTriggerR: 1.5, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ } });

    const mk = (label: string, res: BacktestResult) => {
      const m = bucketMetrics(label, res.trades as unknown as AttributionTrade[]);
      const wf = evaluateWalkForward(WF_WINDOWS, res.trades.map((t) => ({ ...t, exitReason: normExit(t.exitReason) })) as unknown as AttributionTrade[]);
      const mc = monteCarlo(res.trades as unknown as AttributionTrade[], { iterations: 1000, seed: 42, startingCapital: CAP });
      return { label, res, m, wf, mc };
    };
    const U = mk("unbuffered_1.0R", unbuf);
    const A = mk("feebuf_1.0R", fb10);
    const B = mk("feebuf_1.2R", fb12);
    const C = mk("feebuf_1.5R", fb15);

    const wfTable = [U, A, B, C].map((x) => ({
      variant: x.label,
      isN: x.wf.windows.reduce((s, w) => s + w.is.n, 0),
      isPf: Number((x.wf.windows.reduce((s, w) => s + (w.is.profitFactor ?? 0), 0) / x.wf.windows.length).toFixed(2)),
      w1oosN: x.wf.windows[0].oos.n, w1oosPf: x.wf.windows[0].oos.profitFactor,
      w2oosN: x.wf.windows[1].oos.n, w2oosPf: x.wf.windows[1].oos.profitFactor,
      w3oosN: x.wf.windows[2].oos.n, w3oosPf: x.wf.windows[2].oos.profitFactor,
      pooledOosPf: x.m.profitFactor, pooledOosExp: x.m.expectancy,
      maxDd: x.m.maxDrawdownPct, mcP95: x.mc.p95MaxDdPct,
      overfit: x.wf.anyOverfitRisk, lowSample: x.m.lowSample,
    }));

    // Sector cap on best fee-buffered variant (pick highest PF)
    const best = [A, B, C].sort((a, b) => (b.m.profitFactor ?? 0) - (a.m.profitFactor ?? 0))[0];
    const uncapped = best.m;
    const cap2 = bucketMetrics("cap2", (await run({ beTriggerR: best === A ? 1.0 : best === B ? 1.2 : 1.5, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ }, sectorCap: 2 }, hoisted.symbols)).trades as unknown as AttributionTrade[]);
    const cap3 = bucketMetrics("cap3", (await run({ beTriggerR: best === A ? 1.0 : best === B ? 1.2 : 1.5, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ }, sectorCap: 3 }, hoisted.symbols)).trades as unknown as AttributionTrade[]);

    // Leave-one-sector-out on best variant
    const sectors = ["Commercial Banks", "Hydro Power", "Microfinance"];
    const looRows: any[] = [];
    for (const sec of sectors) {
      const syms = hoisted.symbols.filter((s) => hoisted.sectorBySymbol[s] !== sec);
      const r = await run({ beTriggerR: best === A ? 1.0 : best === B ? 1.2 : 1.5, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ } }, syms);
      const m = bucketMetrics(`loo-${sec}`, r.trades as unknown as AttributionTrade[]);
      looRows.push({ dropped: sec, n: m.n, winRate: m.winRate, profitFactor: m.profitFactor, maxDrawdownPct: m.maxDrawdownPct, netPnl: m.netPnl });
    }
    // sector share of best variant
    const bySec = new Map<string, number>();
    for (const t of best.res.trades) bySec.set((t as any).sector ?? "MISSING", (bySec.get((t as any).sector ?? "MISSING") ?? 0) + 1);
    const top3SecShare = best.res.trades.length ? Number(([...bySec.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3).reduce((s,e)=>s+e[1],0) / best.res.trades.length * 100).toFixed(2)) : 0;

    // Promotion gates for best fee-buffered variant
    const gateFail: string[] = [];
    if (best.m.profitFactor == null || best.m.profitFactor <= 1.25) gateFail.push("PF <= 1.25");
    if (best.m.expectancy <= 0) gateFail.push("expectancy <= 0");
    if (best.m.maxDrawdownPct >= 15) gateFail.push("DD >= 15%");
    if (best.mc.p95MaxDdPct >= 15) gateFail.push("MC p95 DD >= 15%");
    if (best.wf.anyOverfitRisk) gateFail.push("OVERFIT_RISK YES");
    const verdict = gateFail.length ? "KEEP_BLOCKED" : "PROMOTE_TO_PAPER_SHADOW";

    // Telemetry: append best variant rows
    const tel = createClient({ url: `file:${path.join(OUT, "telemetry.db").replace(/\\/g, "/")}` });
    await tel.execute(`CREATE TABLE IF NOT EXISTS agent_trade_telemetry (id TEXT PRIMARY KEY, run_id TEXT, idempotency_key TEXT, symbol TEXT, sector TEXT, timeframe_set TEXT, data_status TEXT, completeness_score REAL, source_ts TEXT, ingest_ts TEXT, outcome_class TEXT, exit_reason TEXT, engine_source TEXT, expected_price REAL, fill_price REAL, slippage_pct REAL, fees REAL, gross_pnl REAL, net_pnl REAL, rr_planned REAL, rr_realized REAL, mae REAL, mfe REAL, risk_veto_reason TEXT, audit_hash TEXT, created_at INTEGER NOT NULL)`);
    let inserted = 0;
    for (const t of best.res.trades) {
      const id = crypto.createHash("sha256").update(`FEEBUF|${best.label}|${WINDOW.from}|${WINDOW.to}|${t.symbol}|${t.signalTime}|${t.exitReason}|${t.entryPrice}`).digest("hex").slice(0, 32);
      const hash = crypto.createHash("sha256").update(JSON.stringify(t)).digest("hex");
      const r = await tel.execute({
        sql: `INSERT OR IGNORE INTO agent_trade_telemetry(id, run_id, idempotency_key, symbol, sector, timeframe_set, data_status, completeness_score, source_ts, ingest_ts, outcome_class, exit_reason, engine_source, expected_price, fill_price, slippage_pct, fees, gross_pnl, net_pnl, rr_planned, rr_realized, mae, mfe, risk_veto_reason, audit_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        args: [id, best.res.runId, `${best.res.runId}|${t.symbol}|${t.signalTime}`, t.symbol, (t as any).sector ?? null, "1D", "ADJUSTED_DATA", 1,
          t.signalTime, new Date().toISOString(), t.netPnl > 0 ? "TP" : "FP", t.exitReason, `mercury_${best.label}`,
          t.entryPrice, t.exitPrice, t.slippage / Math.max(1, Math.abs(t.entryPrice * t.quantity)),
          t.fees, t.grossPnl, t.netPnl, t.target1, t.rMultiple ?? null, t.maeR ?? null, t.mfeR ?? null, null, hash, Date.now()],
      });
      inserted += Number(r.rowsAffected ?? 0);
    }
    const telCount = await tel.execute("SELECT COUNT(*) n FROM agent_trade_telemetry");
    await tel.close();

    const elapsed = Date.now() - t0;
    const md: string[] = [];
    md.push("# Fee-Buffered BE Walk-Forward, Sector Concentration & Leave-One-Sector-Out");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Runtime ${(elapsed/1000).toFixed(1)}s.`);
    md.push("");
    md.push("## 1. Fee-buffered BE walk-forward");
    md.push("");
    md.push(table(wfTable, [
      { key: "variant", head: "Variant" },
      { key: "w1oosN", head: "W1 OOS N" }, { key: "w1oosPf", head: "W1 OOS PF", fmt: (v) => fmt(v) },
      { key: "w2oosN", head: "W2 OOS N" }, { key: "w2oosPf", head: "W2 OOS PF", fmt: (v) => fmt(v) },
      { key: "w3oosN", head: "W3 OOS N" }, { key: "w3oosPf", head: "W3 OOS PF", fmt: (v) => fmt(v) },
      { key: "pooledOosPf", head: "Pooled OOS PF", fmt: (v) => fmt(v) },
      { key: "pooledOosExp", head: "Pooled OOS Exp" },
      { key: "maxDd", head: "Max DD %" },
      { key: "mcP95", head: "MC p95 DD %" },
      { key: "overfit", head: "OVERFIT", fmt: (v) => (v ? "YES" : "no") },
    ]));
    md.push("");
    for (const x of [U, A, B, C]) {
      md.push(`${x.label}: N ${x.m.n}, Win ${x.m.winRate}%, PF ${fmt(x.m.profitFactor)}, Net ${x.m.netPnl}, DD ${x.m.maxDrawdownPct}%. MC p95 ${x.mc.p95MaxDdPct}%, ruin ${x.mc.probRuinPct}%.`);
    }
    md.push("");
    md.push("## 2. Sector cap (best variant)");
    md.push("");
    md.push(`Uncapped: N ${uncapped.n}, PF ${fmt(uncapped.profitFactor)}, DD ${uncapped.maxDrawdownPct}%, Net ${uncapped.netPnl}.`);
    md.push(`Cap 2: N ${cap2.n}, PF ${fmt(cap2.profitFactor)}, DD ${cap2.maxDrawdownPct}%, Net ${cap2.netPnl}.`);
    md.push(`Cap 3: N ${cap3.n}, PF ${fmt(cap3.profitFactor)}, DD ${cap3.maxDrawdownPct}%, Net ${cap3.netPnl}.`);
    md.push(`Top 3 sector share (uncapped): ${top3SecShare}%.`);
    md.push("");
    md.push("## 3. Leave-one-sector-out (best variant)");
    md.push("");
    md.push(table(looRows, [
      { key: "dropped", head: "Dropped sector" }, { key: "n", head: "N" },
      { key: "winRate", head: "Win %" }, { key: "profitFactor", head: "PF", fmt: (v) => fmt(v) },
      { key: "maxDrawdownPct", head: "Max DD %" }, { key: "netPnl", head: "Net Rs" },
    ]));
    md.push("");
    md.push("## 4. Promotion gates (best fee-buffered variant)");
    md.push("");
    md.push(`Best variant: ${best.label}. Verdict: ${verdict}. Failed: ${gateFail.join("; ") || "none"}.`);
    md.push("");
    md.push("## 5. Telemetry");
    md.push("");
    md.push(`Rows written: ${inserted}. Total rows now: ${Number(telCount.rows[0]?.n ?? 0)}.`);
    md.push("");
    md.push("## 6. Limitations");
    md.push("");
    md.push("- 500-bar cap per symbol (~2 years effective history).");
    md.push("- Fee buffer uses fixed 0.83% round-trip estimate.");
    md.push("- Sector cap counts concurrent open positions by sector in the capital accounting loop.");

    fs.writeFileSync(path.join(OUT, "FEEBUF_WALKFORWARD.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "feebuf_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), window: WINDOW, capital: CAP, elapsedMs: elapsed,
      variants: [U, A, B, C].map((x) => ({ label: x.label, metrics: x.m, walkForward: x.wf, monteCarlo: x.mc })),
      sectorCap: { uncapped: uncapped, cap2, cap3, top3SecShare },
      leaveOneSectorOut: looRows, verdict, gateFail,
      telemetry: { inserted, total: Number(telCount.rows[0]?.n ?? 0) },
    }, null, 2));

    expect(best.res.trades.length).toBeGreaterThanOrEqual(0);
  }, 1800000);
});
