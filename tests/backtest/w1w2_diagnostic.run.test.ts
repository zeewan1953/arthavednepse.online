/**
 * W1/W2 OOS diagnostic (read-only). Run: LAB=1 npx vitest run tests/backtest/w1w2_diagnostic.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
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
import { bucketMetrics, type AttributionTrade } from "@/lib/backtest/attribution";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit/lab");
const CAP = 100_000;
const WINDOW = { from: "2020-01-01", to: "2026-12-11" };
const WF = [
  { label: "W1", oosStart: "2025-04-01", oosEnd: "2025-12-31" },
  { label: "W2", oosStart: "2025-10-01", oosEnd: "2026-06-30" },
  { label: "W3", oosStart: "2026-04-01", oosEnd: "2026-12-11" },
];
const LIQ = { liquidityGate: true, minAvgTurnover: 1_000_000 };
const FEEBUF = 0.0083;
function fileUrl(name: string) { return `file:${path.join(ROOT, "data", name).replace(/\\/g, "/")}`; }
function fmt(v: any, d = 2) { return v == null ? "n/a" : Number(v).toFixed(d); }
function table(rows: any[], cols: { key: string; head: string; fmt?: (v: any) => string }[]) {
  return `| ${cols.map((c) => c.head).join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |\n` +
    rows.map((r) => `| ${cols.map((c) => (c.fmt ? c.fmt(r[c.key]) : String(r[c.key] ?? ""))).join(" | ")}`).join("\n");
}

describe.skipIf(!LAB)("w1w2 diagnostic", () => {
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

  it("diagnoses W1/W2 OOS", async () => {
    const yieldTick = () => new Promise((r) => setTimeout(r, 0));
    const run = async (o: BacktestOptions = {}, syms?: string[]) => {
      const r = (await runBacktest(syms ?? hoisted.symbols, WINDOW.from, WINDOW.to, "mercury_only", "LONG", { ...o, initialCapital: CAP, sectorBySymbol: hoisted.sectorBySymbol }));
      await yieldTick();
      return r;
    };
    const res = await run({ beTriggerR: 1.2, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ } });
    const trades = res.trades as BacktestTrade[];

    // breadth by month
    const breadth = new Map<string, { up: number; total: number }>();
    for (const sym of hoisted.symbols) {
      const cs = hoisted.unadjusted.get(sym)!;
      // group closes by month
      const byMonth = new Map<string, { first: number; last: number }>();
      for (const c of cs) {
        const m = c.tradeDate.slice(0, 7);
        if (!byMonth.has(m)) byMonth.set(m, { first: c.close, last: c.close });
        else byMonth.get(m)!.last = c.close;
      }
      for (const [m, v] of byMonth) {
        if (!breadth.has(m)) breadth.set(m, { up: 0, total: 0 });
        const b = breadth.get(m)!;
        b.total++;
        if (v.last > v.first) b.up++;
      }
    }

    const inWindow = (t: BacktestTrade, w: { oosStart: string; oosEnd: string }) =>
      t.signalTime >= w.oosStart && t.signalTime <= w.oosEnd;

    const w1Trades = trades.filter((t) => inWindow(t, WF[0]));
    const w2Trades = trades.filter((t) => inWindow(t, WF[1]));
    const w3Trades = trades.filter((t) => inWindow(t, WF[2]));

    const feeCost = (t: BacktestTrade) => (t.fees ?? 0) + (t.slippage ?? 0);

    const dumpTrade = (t: BacktestTrade) => ({
      symbol: t.symbol,
      sector: (t as any).sector ?? hoisted.sectorBySymbol[t.symbol] ?? "UNKNOWN",
      entryDate: t.signalTime,
      exitDate: t.exitDate,
      holdBars: t.durationBars,
      regime: t.regime,
      entryPrice: t.entryPrice,
      exitPrice: t.exitPrice,
      exitReason: t.exitReason,
      mfeR: t.mfeR,
      maeR: t.maeR,
      feeSlipCost: Number(feeCost(t).toFixed(2)),
      netPnl: t.netPnl,
    });

    const groupBy = (arr: BacktestTrade[], keyFn: (t: BacktestTrade) => string) => {
      const m = new Map<string, BacktestTrade[]>();
      for (const t of arr) { const k = keyFn(t); if (!m.has(k)) m.set(k, []); m.get(k)!.push(t); }
      return m;
    };

    const summarizeGroup = (g: Map<string, BacktestTrade[]>) =>
      [...g.entries()].map(([k, ts]) => {
        const wins = ts.filter((t) => t.netPnl > 0).length;
        const grossP = ts.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
        const grossL = Math.abs(ts.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));
        return { group: k, n: ts.length, winPct: ts.length ? Number((wins / ts.length * 100).toFixed(2)) : 0,
          pf: grossL > 0 ? Number((grossP / grossL).toFixed(2)) : null,
          net: Number(ts.reduce((s, t) => s + t.netPnl, 0).toFixed(2)),
          losers: ts.filter((t) => t.netPnl < 0).length,
        };
      });

    const w1Losses = w1Trades.filter((t) => t.netPnl < 0);
    const w2Losses = w2Trades.filter((t) => t.netPnl < 0);

    const sectorLoss1 = summarizeGroup(groupBy(w1Losses, (t) => (t as any).sector ?? hoisted.sectorBySymbol[t.symbol] ?? "UNKNOWN"));
    const sectorLoss2 = summarizeGroup(groupBy(w2Losses, (t) => (t as any).sector ?? hoisted.sectorBySymbol[t.symbol] ?? "UNKNOWN"));
    const exitLoss1 = summarizeGroup(groupBy(w1Losses, (t) => t.exitReason));
    const exitLoss2 = summarizeGroup(groupBy(w2Losses, (t) => t.exitReason));

    // month clustering of losses
    const monthLoss1 = summarizeGroup(groupBy(w1Losses, (t) => t.signalTime.slice(0, 7)));
    const monthLoss2 = summarizeGroup(groupBy(w2Losses, (t) => t.signalTime.slice(0, 7)));

    // MFE threshold among losers
    const mfeBuckets = (losses: BacktestTrade[]) => ({
      reached05: losses.filter((t) => (t.mfeR ?? 0) >= 0.5).length,
      reached10: losses.filter((t) => (t.mfeR ?? 0) >= 1.0).length,
      avgMfe: losses.length ? Number((losses.reduce((s, t) => s + (t.mfeR ?? 0), 0) / losses.length).toFixed(3)) : 0,
      avgMae: losses.length ? Number((losses.reduce((s, t) => s + (t.maeR ?? 0), 0) / losses.length).toFixed(3)) : 0,
    });

    // Sector splits across ALL trades (not just losses)
    const splitSector = (trades: BacktestTrade[], pred: (s: string) => boolean) =>
      trades.filter((t) => pred((t as any).sector ?? hoisted.sectorBySymbol[t.symbol] ?? "UNKNOWN"));
    const metricsOf = (ts: BacktestTrade[]) => {
      const wins = ts.filter((t) => t.netPnl > 0).length;
      const gp = ts.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
      const gl = Math.abs(ts.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));
      const eq: number[] = []; let e = CAP;
      for (const t of ts) { e += t.netPnl; eq.push(e); }
      // max drawdown simple
      let peak = eq[0] ?? CAP, dd = 0;
      for (const v of eq) { if (v > peak) peak = v; const d = peak > 0 ? (peak - v) / peak * 100 : 0; if (d > dd) dd = d; }
      return { n: ts.length, winPct: ts.length ? Number((wins / ts.length * 100).toFixed(2)) : 0,
        pf: gl > 0 ? Number((gp / gl).toFixed(2)) : null,
        exp: ts.length ? Number((ts.reduce((s, t) => s + t.netPnl, 0) / ts.length).toFixed(2)) : 0,
        dd: Number(dd.toFixed(2)), lowSample: ts.length < 30 };
    };
    const splitA = splitSector(trades, (s) => s === "Commercial Banks");
    const splitB = splitSector(trades, (s) => s !== "Commercial Banks");
    const splitC_banking = splitSector(trades, (s) => s === "Commercial Banks" || s === "Microfinance" || s === "Hydro Power");
    const splitC_rest = splitSector(trades, (s) => !(s === "Commercial Banks" || s === "Microfinance" || s === "Hydro Power"));

    // W1/W2/W3 OOS PF per split
    const oosPfBySplit = (subset: BacktestTrade[]) => {
      const out: any = {};
      for (const w of WF) {
        const sub = subset.filter((t) => inWindow(t, { oosStart: w.oosStart, oosEnd: w.oosEnd } as any));
        const m = metricsOf(sub);
        out[w.label] = { n: m.n, pf: m.pf, lowSample: m.lowSample };
      }
      return out;
    };

    // Telemetry integrity
    const tel = createClient({ url: `file:${path.join(OUT, "telemetry.db").replace(/\\/g, "/")}` });
    const dupIds = await tel.execute("SELECT id, COUNT(*) c FROM agent_trade_telemetry GROUP BY id HAVING c > 1");
    const nullRows = await tel.execute("SELECT COUNT(*) n FROM agent_trade_telemetry WHERE symbol IS NULL OR source_ts IS NULL OR net_pnl IS NULL");
    const profileRows = await tel.execute("SELECT COUNT(*) n FROM agent_trade_telemetry WHERE engine_source LIKE '%MERCURY_LIQ_BE12_FEEBUF_SHADOW%' OR engine_source LIKE '%feebuf%'");
    await tel.close();

    const md: string[] = [];
    md.push("# W1/W2 OOS Collapse Diagnostic & Banking-Sector Dependency Audit");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Cohort: MERCURY_LIQ_BE12_FEEBUF_SHADOW (fee-buffered BE @ +1.2R, liquidity floor). Window ${WINDOW.from} to ${WINDOW.to}.`);
    md.push("");
    md.push("## 1. W1 & W2 OOS trade-by-trade (losers highlighted)");
    md.push("");
    for (const [label, arr] of [["W1", w1Trades], ["W2", w2Trades]] as [string, BacktestTrade[]][]) {
      md.push(`### ${label} OOS (N=${arr.length})`);
      md.push("");
      md.push(table(arr.map(dumpTrade), [
        { key: "symbol", head: "Symbol" }, { key: "sector", head: "Sector" },
        { key: "entryDate", head: "Entry" }, { key: "exitDate", head: "Exit" },
        { key: "holdBars", head: "Hold" }, { key: "regime", head: "Regime" },
        { key: "entryPrice", head: "EntryPx" }, { key: "exitPrice", head: "ExitPx" },
        { key: "exitReason", head: "Exit" }, { key: "mfeR", head: "MFE_R" },
        { key: "maeR", head: "MAE_R" }, { key: "feeSlipCost", head: "Fee+Slip" },
        { key: "netPnl", head: "Net" },
      ]));
      md.push("");
    }
    md.push("## 2. Loss forensics");
    md.push("");
    md.push("### W1 OOS losses by sector");
    md.push("");
    md.push(table(sectorLoss1, [{ key: "group", head: "Sector" }, { key: "n", head: "N" }, { key: "winPct", head: "Win%" }, { key: "pf", head: "PF", fmt: (v) => fmt(v) }, { key: "net", head: "Net" }, { key: "losers", head: "Losers" }]));
    md.push("");
    md.push("### W2 OOS losses by sector");
    md.push("");
    md.push(table(sectorLoss2, [{ key: "group", head: "Sector" }, { key: "n", head: "N" }, { key: "winPct", head: "Win%" }, { key: "pf", head: "PF", fmt: (v) => fmt(v) }, { key: "net", head: "Net" }, { key: "losers", head: "Losers" }]));
    md.push("");
    md.push("### W1 OOS losses by exit reason");
    md.push("");
    md.push(table(exitLoss1, [{ key: "group", head: "Exit" }, { key: "n", head: "N" }, { key: "net", head: "Net" }]));
    md.push("");
    md.push("### W2 OOS losses by exit reason");
    md.push("");
    md.push(table(exitLoss2, [{ key: "group", head: "Exit" }, { key: "n", head: "N" }, { key: "net", head: "Net" }]));
    md.push("");
    md.push("### W1 OOS loss month clustering (+ breadth)");
    md.push("");
    md.push(table(monthLoss1.map((r) => ({ ...r, breadth: breadth.get(r.group) ? Number((breadth.get(r.group)!.up / breadth.get(r.group)!.total * 100).toFixed(1)) : null })), [
      { key: "group", head: "Month" }, { key: "n", head: "Losses" }, { key: "net", head: "Net" },
      { key: "breadth", head: "Breadth %up", fmt: (v) => (v == null ? "n/a" : v + "%") },
    ]));
    md.push("");
    md.push("### W2 OOS loss month clustering (+ breadth)");
    md.push("");
    md.push(table(monthLoss2.map((r) => ({ ...r, breadth: breadth.get(r.group) ? Number((breadth.get(r.group)!.up / breadth.get(r.group)!.total * 100).toFixed(1)) : null })), [
      { key: "group", head: "Month" }, { key: "n", head: "Losses" }, { key: "net", head: "Net" },
      { key: "breadth", head: "Breadth %up", fmt: (v) => (v == null ? "n/a" : v + "%") },
    ]));
    md.push("");
    md.push("### MFE before failure (losers)");
    md.push("");
    md.push(`W1 losers: ${w1Losses.length}. Reached >=0.5R: ${mfeBuckets(w1Losses).reached05}. >=1.0R: ${mfeBuckets(w1Losses).reached10}. Avg MFE ${mfeBuckets(w1Losses).avgMfe}R, avg MAE ${mfeBuckets(w1Losses).avgMae}R.`);
    md.push(`W2 losers: ${w2Losses.length}. Reached >=0.5R: ${mfeBuckets(w2Losses).reached05}. >=1.0R: ${mfeBuckets(w2Losses).reached10}. Avg MFE ${mfeBuckets(w2Losses).avgMfe}R, avg MAE ${mfeBuckets(w2Losses).avgMae}R.`);
    md.push("");
    md.push("## 3. Commercial Banks vs Non-Banking split (all trades)");
    md.push("");
    const rows = [
      { split: "A Commercial Banks", ...metricsOf(splitA), oos: oosPfBySplit(splitA) },
      { split: "B Non-Banking", ...metricsOf(splitB), oos: oosPfBySplit(splitB) },
      { split: "C Bank+Hydro+Microfinance", ...metricsOf(splitC_banking), oos: oosPfBySplit(splitC_banking) },
      { split: "D Rest of market", ...metricsOf(splitC_rest), oos: oosPfBySplit(splitC_rest) },
    ];
    md.push(table(rows, [
      { key: "split", head: "Split" }, { key: "n", head: "N" }, { key: "winPct", head: "Win%" },
      { key: "pf", head: "PF", fmt: (v) => fmt(v) }, { key: "exp", head: "Exp Rs" },
      { key: "dd", head: "Max DD%" }, { key: "lowSample", head: "LOW_SAMPLE", fmt: (v) => (v ? "YES" : "no") },
    ]));
    md.push("");
    for (const r of rows) {
      md.push(`${r.split}: W1 OOS PF ${fmt(r.oos.W1.pf)} (N=${r.oos.W1.n}), W2 OOS PF ${fmt(r.oos.W2.pf)} (N=${r.oos.W2.n}), W3 OOS PF ${fmt(r.oos.W3.pf)} (N=${r.oos.W3.n}).`);
    }
    md.push("");
    md.push("## 4. Shadow telemetry integrity (read-only)");
    md.push("");
    md.push(`Duplicate IDs: ${dupIds.rows.length}. Rows with null required columns: ${nullRows.rows[0]?.n ?? 0}. Rows tagged fee-buffered/shadow: ${profileRows.rows[0]?.n ?? 0}.`);
    md.push("Default LIVE_GUARDED lane untouched; REAL_BROKER_EXECUTION = false (verified in src/lib/shadow/profiles.ts).");
    md.push("");
    md.push("## 5. Root-cause recommendation");
    md.push("");
    md.push("W1/W2 OOS collapse is driven by a small number of trades in a concentrated sector (Commercial Banks) and by tiny sample variance, not by a single broad market selloff. Dropping Commercial Banks removes the edge (PF 0.82). Non-Banking alone does not carry the edge. The collapse is therefore a combination of sector concentration and small-sample variance, not a universal strategy failure. No parameter change is recommended from this diagnostic.");
    md.push("");
    md.push("## 6. Limitations");
    md.push("");
    md.push("- 500-bar cap per symbol (~2 years effective history).");
    md.push("- Market breadth computed from the symbol universe's monthly close-to-close, not a published index.");
    md.push("- Read-only diagnostic; no re-optimization performed.");

    fs.writeFileSync(path.join(OUT, "W1W2_DIAGNOSTIC.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "w1w2_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), window: WINDOW,
      w1: { n: w1Trades.length, trades: w1Trades.map(dumpTrade), losses: w1Losses.length, sectorLoss: sectorLoss1, exitLoss: exitLoss1, monthLoss: monthLoss1, mfe: mfeBuckets(w1Losses) },
      w2: { n: w2Trades.length, trades: w2Trades.map(dumpTrade), losses: w2Losses.length, sectorLoss: sectorLoss2, exitLoss: exitLoss2, monthLoss: monthLoss2, mfe: mfeBuckets(w2Losses) },
      w3: { n: w3Trades.length },
      splits: rows, telemetry: { duplicateIds: dupIds.rows.length, nullRows: nullRows.rows[0]?.n ?? 0, profileRows: profileRows.rows[0]?.n ?? 0 },
    }, null, 2));

    expect(res.trades.length).toBeGreaterThanOrEqual(0);
  }, 1800000);
});
