/**
 * Validate the top target configs on the full universe, full history and OOS.
 * Run: LAB=1 npx vitest run tests/backtest/target_validate.run.test.ts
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
  return { n: trades.length, winPct: trades.length ? Number((wins / trades.length * 100).toFixed(2)) : 0, pf: gl > 0 ? Number((gp / gl).toFixed(2)) : null, exp: trades.length ? Number((trades.reduce((s, t) => s + t.netPnl, 0) / trades.length).toFixed(2)) : 0, net: Number(trades.reduce((s, t) => s + t.netPnl, 0).toFixed(2)), dd: Number(dd.toFixed(2)), lowSample: trades.length < 30 };
}

describe.skipIf(!LAB)("target validate", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, instrument_type FROM symbols");
    for (const r of symRows.rows) if (String(r.instrument_type) === "Equity") hoisted.sectors[String(r.symbol)] = r.sector ? String(r.sector) : "UNKNOWN";
    const rows = await db.execute("SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily ORDER BY symbol, trade_date");
    const raw = new Map<string, any[]>();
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
    hoisted.symbols = [...hoisted.adjusted.keys()].sort();
    fs.mkdirSync(OUT, { recursive: true });
    await db.close();
  }, 300000);

  it("validates top configs on the full universe", async () => {
    const configs: Array<{ name: string; filters: any; opts: any }> = [
      { name: "all+consensus be1.2fee", filters: { liquidityGate: true, minAvgTurnover: LIQ, trendAlign: true, regimeFilter: true, volumeConfirm: true, consensus: true }, opts: { beTriggerR: 1.2, beTrail: false, beFeeBufferPct: 0.0083 } },
      { name: "liq+vol be1.2fee", filters: { liquidityGate: true, minAvgTurnover: LIQ, volumeConfirm: true }, opts: { beTriggerR: 1.2, beTrail: false, beFeeBufferPct: 0.0083 } },
      { name: "all+consensus baseline", filters: { liquidityGate: true, minAvgTurnover: LIQ, trendAlign: true, regimeFilter: true, volumeConfirm: true, consensus: true }, opts: {} },
      { name: "all+consensus be1.0", filters: { liquidityGate: true, minAvgTurnover: LIQ, trendAlign: true, regimeFilter: true, volumeConfirm: true, consensus: true }, opts: { exitPolicy: "breakeven_1.0R" } },
      { name: "liq+regime be1.2fee", filters: { liquidityGate: true, minAvgTurnover: LIQ, regimeFilter: true }, opts: { beTriggerR: 1.2, beTrail: false, beFeeBufferPct: 0.0083 } },
    ];
    const rows: any[] = [];
    for (const c of configs) {
      const full = metrics((await runBacktest(hoisted.symbols, FULL.from, FULL.to, "mercury_only", "LONG", { initialCapital: CAP, sectorBySymbol: hoisted.sectors, filters: c.filters, ...c.opts })).trades as BacktestTrade[]);
      const oos = metrics((await runBacktest(hoisted.symbols, OOS.from, OOS.to, "mercury_only", "LONG", { initialCapital: CAP, sectorBySymbol: hoisted.sectors, filters: c.filters, ...c.opts })).trades as BacktestTrade[]);
      rows.push({ config: c.name, full, oos });
      await new Promise((r) => setTimeout(r, 0));
    }

    const meets = rows.filter((r) => r.full.winPct > 50 && (r.full.pf ?? 0) > 1.3 && r.full.n >= 30);
    const md: string[] = [];
    md.push("# Target Validation — Full Universe");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Full ${FULL.from}-${FULL.to}. OOS ${OOS.from}-${OOS.to}. Real engine and costs. Read-only.`);
    md.push("");
    md.push(`Configs: ${rows.length}. Meet WR>50 and PF>1.3 with N>=30 on full history: ${meets.length}.`);
    md.push("");
    md.push("## 1. Full universe results");
    md.push(table(rows, [
      { key: "config", head: "Config" },
      { key: "full", head: "Full N / WR / PF / DD / Net", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"} / ${v.dd}% / ${v.net}` },
      { key: "oos", head: "OOS N / WR / PF / DD", fmt: (v: any) => `${v.n} / ${v.winPct}% / ${v.pf ?? "n/a"} / ${v.dd}%` },
    ]));
    md.push("");
    md.push("## 2. Verdict");
    md.push("");
    md.push(meets.length ? "At least one config meets the target on the full universe. Check OOS numbers before any use." : "No config meets WR>50% and PF>1.3 with N>=30 on the full universe. The target is not met.");
    md.push("");
    md.push("Status: KEEP_BLOCKED / SHADOW_ONLY. REAL_BROKER_EXECUTION = false.");

    fs.writeFileSync(path.join(OUT, "TARGET_VALIDATION.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "target_validation_summary.json"), JSON.stringify({ generatedAt: new Date().toISOString(), full: FULL, oos: OOS, meetsCount: meets.length, rows }, null, 2));

    expect(rows.length).toBeGreaterThan(0);
  }, 1800000);
});
