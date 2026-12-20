/**
 * Win-rate calibration sweep (read-only). Find filter/exit combos with WR > 60%.
 * Run: LAB=1 npx vitest run tests/backtest/winrate_calibration.run.test.ts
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
  meta: new Map<string, { sector: string; instrument: string }>(),
  symbols: [] as string[],
  sectorBySymbol: {} as Record<string, string>,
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
const HOLDOUT = { from: "2025-07-01", to: "2026-12-11" };
const LIQ = 1_000_000;

function fileUrl(name: string) { return `file:${path.join(ROOT, "data", name).replace(/\\/g, "/")}`; }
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
  for (const t of trades) { e += t.netPnl; eq.push(e); }
  let peak = eq[0] ?? CAP, dd = 0;
  for (const v of eq) { if (v > peak) peak = v; const d = peak > 0 ? (peak - v) / peak * 100 : 0; if (d > dd) dd = d; }
  return {
    n: trades.length,
    winPct: trades.length ? Number((wins / trades.length * 100).toFixed(2)) : 0,
    pf: gl > 0 ? Number((gp / gl).toFixed(2)) : null,
    exp: trades.length ? Number((trades.reduce((s, t) => s + t.netPnl, 0) / trades.length).toFixed(2)) : 0,
    net: Number(trades.reduce((s, t) => s + t.netPnl, 0).toFixed(2)),
    dd: Number(dd.toFixed(2)),
    lowSample: trades.length < 30,
  };
}

describe.skipIf(!LAB)("winrate calibration", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, instrument_type FROM symbols");
    for (const r of symRows.rows) hoisted.meta.set(String(r.symbol), {
      sector: r.sector ? String(r.sector) : "MISSING_TELEMETRY",
      instrument: String(r.instrument_type ?? "UNKNOWN"),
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
    hoisted.adjusted = adjusted; hoisted.active = adjusted;
    fs.mkdirSync(OUT, { recursive: true });
    await db.close();
  }, 300000);

  it("sweeps filters and exits for WR > 60%", async () => {
    const yieldTick = () => new Promise((r) => setTimeout(r, 0));
    const bools = [false, true];
    const variants: any[] = [];
    let run = 0;
    for (const trendAlign of bools)
      for (const regimeFilter of bools)
        for (const liquidityGate of bools)
          for (const volumeConfirm of bools)
            for (const consensus of bools)
              for (const exit of ["baseline", "be12"] as const) {
                if (++run % 8 === 0) await yieldTick();
                const filters = { trendAlign, regimeFilter, liquidityGate, volumeConfirm, consensus, atrStop: true, minAvgTurnover: LIQ };
                const opts: any = { initialCapital: CAP, sectorBySymbol: hoisted.sectorBySymbol, filters };
                if (exit === "be12") { opts.beTriggerR = 1.2; opts.beTrail = false; opts.beFeeBufferPct = 0.0083; }
                const r = await runBacktest(hoisted.symbols, HOLDOUT.from, HOLDOUT.to, "mercury_only", "LONG", opts);
                const m = metrics(r.trades as BacktestTrade[]);
                variants.push({ ...filters, exit, ...m });
              }

    const valid = variants.filter((v) => v.n >= 30);
    const byWr = [...valid].sort((a, b) => b.winPct - a.winPct || (b.pf ?? 0) - (a.pf ?? 0));
    const byPf = [...valid].sort((a, b) => (b.pf ?? 0) - (a.pf ?? 0) || b.winPct - a.winPct);
    const best = byWr[0] ?? null;
    const above60 = valid.filter((v) => v.winPct > 60);

    // best combo trade profile: winners vs losers
    let profile: any = null;
    if (best) {
      const opts: any = { initialCapital: CAP, sectorBySymbol: hoisted.sectorBySymbol, filters: {
        trendAlign: best.trendAlign, regimeFilter: best.regimeFilter, liquidityGate: best.liquidityGate,
        volumeConfirm: best.volumeConfirm, consensus: best.consensus, atrStop: true, minAvgTurnover: LIQ,
      } };
      if (best.exit === "be12") { opts.beTriggerR = 1.2; opts.beTrail = false; opts.beFeeBufferPct = 0.0083; }
      const r = await runBacktest(hoisted.symbols, HOLDOUT.from, HOLDOUT.to, "mercury_only", "LONG", opts);
      const tr = r.trades as BacktestTrade[];
      const winners = tr.filter((t) => t.netPnl > 0);
      const losers = tr.filter((t) => t.netPnl <= 0);
      const avg = (a: BacktestTrade[], f: (t: BacktestTrade) => number) => a.length ? Number((a.reduce((s, t) => s + f(t), 0) / a.length).toFixed(3)) : 0;
      const sectorCount = (a: BacktestTrade[]) => {
        const m = new Map<string, number>();
        for (const t of a) { const s = hoisted.sectorBySymbol[t.symbol] ?? "UNKNOWN"; m.set(s, (m.get(s) ?? 0) + 1); }
        return [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([s, n]) => `${s} (${n})`);
      };
      profile = {
        winners: winners.length, losers: losers.length,
        winner: { mfeR: avg(winners, (t) => t.mfeR ?? 0), maeR: avg(winners, (t) => t.maeR ?? 0), hold: avg(winners, (t) => t.durationBars), turnover: avg(winners, (t) => t.avgTurnover20 ?? 0), atr: avg(winners, (t) => t.atr ?? 0) },
        loser: { mfeR: avg(losers, (t) => t.mfeR ?? 0), maeR: avg(losers, (t) => t.maeR ?? 0), hold: avg(losers, (t) => t.durationBars), turnover: avg(losers, (t) => t.avgTurnover20 ?? 0), atr: avg(losers, (t) => t.atr ?? 0) },
        winnerSectors: sectorCount(winners), loserSectors: sectorCount(losers),
      };
    }

    const md: string[] = [];
    md.push("# Win-Rate Calibration (holdout)");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Holdout ${HOLDOUT.from} to ${HOLDOUT.to}. Read-only. No threshold cut on live gates.`);
    md.push("");
    md.push(`Variants tested: ${variants.length}. Valid with N>=30: ${valid.length}. Variants above 60% WR: ${above60.length}.`);
    md.push("");
    md.push("## 1. Best win-rate variants (N>=30)");
    md.push("");
    md.push(table(byWr.slice(0, 12), [
      { key: "trendAlign", head: "A trend" }, { key: "regimeFilter", head: "B regime" },
      { key: "liquidityGate", head: "C liq" }, { key: "volumeConfirm", head: "D vol" },
      { key: "consensus", head: "E cons" }, { key: "exit", head: "Exit" },
      { key: "n", head: "N" }, { key: "winPct", head: "WR%" },
      { key: "pf", head: "PF", fmt: (v) => fmt(v) }, { key: "dd", head: "DD%", fmt: (v) => fmt(v) + "%" },
    ]));
    md.push("");
    md.push("## 2. Best PF variants (N>=30)");
    md.push("");
    md.push(table(byPf.slice(0, 8), [
      { key: "trendAlign", head: "A" }, { key: "regimeFilter", head: "B" },
      { key: "liquidityGate", head: "C" }, { key: "volumeConfirm", head: "D" },
      { key: "consensus", head: "E" }, { key: "exit", head: "Exit" },
      { key: "n", head: "N" }, { key: "winPct", head: "WR%" },
      { key: "pf", head: "PF", fmt: (v) => fmt(v) }, { key: "dd", head: "DD%", fmt: (v) => fmt(v) + "%" },
    ]));
    md.push("");
    md.push("## 3. What a good trade looks like (best WR combo)");
    md.push("");
    if (profile) {
      md.push(table([
        { side: "Winners", ...profile.winner }, { side: "Losers", ...profile.loser },
      ], [
        { key: "side", head: "Group" }, { key: "mfeR", head: "Avg MFE R" }, { key: "maeR", head: "Avg MAE R" },
        { key: "hold", head: "Avg Hold" }, { key: "turnover", head: "Avg Turnover" }, { key: "atr", head: "Avg ATR" },
      ]));
      md.push("");
      md.push(`Winner sectors: ${profile.winnerSectors.join(", ")}.`);
      md.push(`Loser sectors: ${profile.loserSectors.join(", ")}.`);
    } else {
      md.push("No valid variant with N>=30.");
    }
    md.push("");
    md.push("## 4. Verdict");
    md.push("");
    if (above60.length) md.push(`Some variants exceed 60% WR on the holdout (${above60.length}). This is in-sample selection; it needs OOS confirmation before use.`);
    else md.push(`No valid variant exceeds 60% WR on the holdout. Best WR: ${best ? best.winPct + "%" : "n/a"} with N=${best?.n ?? 0}. The 60% target is NOT reached.`);
    md.push("");
    md.push("Status: SHADOW_ONLY. REAL_BROKER_EXECUTION = false.");
    md.push("");
    md.push("## 5. Limits");
    md.push("");
    md.push("- Holdout sweep selects filters on the same window. Treat it as in-sample.");
    md.push("- Daily bars only. 500-bar cap.");
    md.push("- No synthetic metrics. Missing values are n/a.");

    fs.writeFileSync(path.join(OUT, "WINRATE_CALIBRATION.md"), md.join("\n"));
    fs.writeFileSync(path.join(OUT, "winrate_calibration_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), holdout: HOLDOUT,
      tested: variants.length, valid: valid.length, above60: above60.length,
      best, topByWr: byWr.slice(0, 12), topByPf: byPf.slice(0, 8), profile,
      verdict: above60.length ? "IN_SAMPLE_ABOVE_60" : "NOT_REACHED",
    }, null, 2));

    expect(variants.length).toBeGreaterThan(0);
  }, 1800000);
});
