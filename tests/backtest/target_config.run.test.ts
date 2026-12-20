/**
 * Target config search: WR > 50% and PF > 1.3 with the real engine.
 * Full history screen, then OOS check. Read-only.
 * Run: LAB=1 npx vitest run tests/backtest/target_config.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction } from "@/lib/backtest/corporateActions";

const hoisted = vi.hoisted(() => ({
  adjusted: new Map<string, any[]>(),
  active: new Map<string, any[]>(),
  sectors: {} as Record<string, string>,
  symbols: [] as string[],
  allSymbols: [] as string[],
}));

vi.mock("@/lib/db", () => ({
  getCandlesFromDb: async (symbol: string) => (hoisted.active.get(symbol) ?? []).slice(-500),
  execute: async () => ({ rows: [] }),
}));

import { runBacktest, type BacktestTrade } from "@/lib/backtest/engine";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit/lab");
const CAP = 100_000;
const FULL = { from: "2020-01-01", to: "2026-12-11" };
const OOS = { from: "2025-01-01", to: "2026-12-11" };
const LIQ = 1_000_000;

function fileUrl(n: string) { return `file:${path.join(ROOT, "data", n).replace(/\\/g, "/")}`; }
function fmt(v: any, d = 2) { return v == null ? "n/a" : Number(v).toFixed(d); }
function table(rows: any[], cols: { key: string; head: string; fmt?: (v: any) => string }[]) {
  return `| ${cols.map((c) => c.head).join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |\n` +
    rows.map((r) => `| ${cols.map((c) => (c.fmt ? c.fmt(r[c.key]) : String(r[c.key] ?? ""))).join(" | ")} |`).join("\n");
}
function metrics(trades: BacktestTrade[]) {
  const wins = trades.filter((t) => t.netPnl > 0).length;
  const gp = trades.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
  const gl = Math.abs(trades.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));
  const eq: number[] = []; let e = CAP;
  for (const t of [...trades].sort((a, b) => a.signalTime.localeCompare(b.signalTime))) { e += t.netPnl; eq.push(e); }
  let peak = eq[0] ?? CAP, dd = 0;
  for (const v of eq) { if (v > peak) peak = v; const d = peak > 0 ? (peak - v) / peak * 100 : 0; if (d > dd) dd = d; }
  return { n: trades.length, winPct: trades.length ? Number((wins / trades.length * 100).toFixed(2)) : 0, pf: gl > 0 ? Number((gp / gl).toFixed(2)) : null, exp: trades.length ? Number((trades.reduce((s, t) => s + t.netPnl, 0) / trades.length).toFixed(2)) : 0, net: Number(trades.reduce((s, t) => s + t.netPnl, 0).toFixed(2)), dd: Number(dd.toFixed(2)) };
}

describe.skipIf(!LAB)("target config", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, instrument_type FROM symbols");
    const raw = new Map<string, any[]>();
    for (const r of symRows.rows) if (String(r.instrument_type) === "Equity") hoisted.sectors[String(r.symbol)] = r.sector ? String(r.sector) : "UNKNOWN";
    const rows = await db.execute("SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date");
    for (const r of rows.rows) {
      const s = String(r.symbol);
      if (!(s in hoisted.sectors)) continue;
      if (!raw.has(s)) raw.set(s, []);
      raw.get(s)!.push({ tradeDate: String(r.trade_date), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume) });
    }
    const hdb = createClient({ url: fileUrl("historical_market.db") });
    const caRows = await hdb.execute("SELECT symbol, bonus, cash, book_closure_date FROM corporate_actions");
    await hdb.close();
    const actions: CorporateAction[] = caRows.rows.map((r: any) => ({ symbol: String(r.symbol), bonus: Number(r.bonus ?? 0), cash: Number(r.cash ?? 0), bookClosureDate: r.book_closure_date ? String(r.book_closure_date) : null }));
    const { adjusted } = adjustAll(raw as any, actions);
    for (const [s, arr] of adjusted) if (arr.length >= 60) hoisted.adjusted.set(s, arr);
    hoisted.active = hoisted.adjusted;
    hoisted.allSymbols = [...hoisted.adjusted.keys()].sort();
    // Screen on 100 symbols with the most bars to keep the sweep fast.
    hoisted.symbols = [...hoisted.adjusted.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 100).map(([s]) => s);
    fs.mkdirSync(OUT, { recursive: true });
    await db.close();
  }, 300000);

  it("searches for WR>50 and PF>1.3", async () => {
    const filterSets: Array<{ name: string; filters: any }> = [
      { name: "liq", filters: { liquidityGate: true, minAvgTurnover: LIQ } },
      { name: "liq+trend", filters: { liquidityGate: true, minAvgTurnover: LIQ, trendAlign: true } },
      { name: "liq+regime", filters: { liquidityGate: true, minAvgTurnover: LIQ, regimeFilter: true } },
      { name: "liq+vol", filters: { liquidityGate: true, minAvgTurnover: LIQ, volumeConfirm: true } },
      { name: "liq+trend+regime", filters: { liquidityGate: true, minAvgTurnover: LIQ, trendAlign: true, regimeFilter: true } },
      { name: "all+consensus", filters: { liquidityGate: true, minAvgTurnover: LIQ, trendAlign: true, regimeFilter: true, volumeConfirm: true, consensus: true } },
    ];
    const exits: Array<{ name: string; opts: any }> = [
      { name: "baseline", opts: {} },
      { name: "be0.5", opts: { exitPolicy: "breakeven_0.5R" } },
      { name: "be1.0", opts: { exitPolicy: "breakeven_1.0R" } },
      { name: "partial", opts: { exitPolicy: "partial_tp" } },
      { name: "be1.2fee", opts: { beTriggerR: 1.2, beTrail: false, beFeeBufferPct: 0.0083 } },
    ];

    const results: any[] = [];
    let run = 0;
    for (const fsx of filterSets) {
      for (const ex of exits) {
        if (++run % 6 === 0) await new Promise((r) => setTimeout(r, 0));
        const r = await runBacktest(hoisted.symbols, FULL.from, FULL.to, "mercury_only", "LONG", { initialCapital: CAP, sectorBySymbol: hoisted.sectors, filters: fsx.filters, ...ex.opts });
        results.push({ filterSet: fsx.name, exit: ex.name, full: metrics(r.trades as BacktestTrade[]) });
      }
    }

    // OOS check for the promising configs
    const good = results.filter((r) => r.full.winPct > 50 && (r.full.pf ?? 0) > 1.3 && r.full.n >= 30);
    for (const g of good) {
      const fsx = filterSets.find((f) => f.name === g.filterSet)!;
      const ex = exits.find((e) => e.name === g.exit)!;
      const r = await runBacktest(hoisted.allSymbols, OOS.from, OOS.to, "mercury_only", "LONG", { initialCapital: CAP, sectorBySymbol: hoisted.sectors, filters: fsx.filters, ...ex.opts });
      g.oos = metrics(r.trades as BacktestTrade[]);
    }

    const byPw = [...results].sort((a, b) => (b.full.pf ?? 0) - (a.full.pf ?? 0));
    const md: string[] = [];
    md.push("# Target Config Search — WR > 50% and PF > 1.3");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Full history ${FULL.from}-${FULL.to}. OOS ${OOS.from}-${OOS.to}. Real engine and costs. Read-only.`);
    md.push("");
    md.push(`Configs tested: ${results.length}. Full-history WR>50% and PF>1.3 with N>=30: ${good.length}.`);
    md.push("");
    md.push("## 1. Configs meeting the target (full history)");
    md.push("");
    if (good.length) {
      md.push(table(good, [
        { key: "filterSet", head: "Filters" }, { key: "exit", head: "Exit" },
        { key: "full", head: "Full N / WR / PF / DD / Net", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf} / ${v.dd}% / ${v.net}` },
        { key: "oos", head: "OOS N / WR / PF", fmt: (v: any) => v ? `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"}` : "n/a" },
      ]));
    } else {
      md.push("No config meets WR>50% and PF>1.3 with N>=30 on full history.");
    }
    md.push("");
    md.push("## 2. Top configs by PF");
    md.push(table(byPw.slice(0, 12), [
      { key: "filterSet", head: "Filters" }, { key: "exit", head: "Exit" },
      { key: "full", head: "N / WR / PF / DD / Net", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"} / ${v.dd}% / ${v.net}` },
    ]));
    md.push("");
    md.push("## 3. Verdict");
    md.push("");
    if (good.length) md.push("At least one config meets the target in full history. Check OOS above before any use. Do not promote on in-sample alone.");
    else md.push("The target is not met with the current engine, filters and exits. No configuration change is applied to live gates.");
    md.push("");
    md.push("Status: KEEP_BLOCKED / SHADOW_ONLY. REAL_BROKER_EXECUTION = false.");

    fs.writeFileSync(path.join(OUT, "TARGET_CONFIG.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "target_config_summary.json"), JSON.stringify({ generatedAt: new Date().toISOString(), full: FULL, oos: OOS, tested: results.length, goodCount: good.length, good, topByPf: byPw.slice(0, 12), results }, null, 2));

    expect(results.length).toBeGreaterThan(0);
  }, 1800000);
});
