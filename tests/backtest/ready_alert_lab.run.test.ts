/**
 * Ready Alert lab (read-only, offline). Run: LAB=1 npx vitest run tests/backtest/ready_alert_lab.run.test.ts
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { adjustAll, type CorporateAction } from "@/lib/backtest/corporateActions";
import {
  scanReadyAlerts, leadTimeStats, DEFAULT_READY_CONFIG,
  type Bar, type ReadyAlertEvent,
} from "@/lib/signals/readyAlert";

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

import { runBacktest, type BacktestTrade } from "@/lib/backtest/engine";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit/lab");
const CAP = 100_000;
const WINDOW = { from: "2020-01-01", to: "2026-12-11" };
const LIQ = { liquidityGate: true, minAvgTurnover: 1_000_000 };
const FEEBUF = 0.0083;

function fileUrl(name: string) { return `file:${path.join(ROOT, "data", name).replace(/\\/g, "/")}`; }
function fmt(v: any, d = 2) { return v == null ? "n/a" : Number(v).toFixed(d); }

describe.skipIf(!LAB)("ready alert lab", () => {
  beforeAll(async () => {
    const db = createClient({ url: fileUrl("chart.db") });
    const symRows = await db.execute("SELECT symbol, sector, listed, instrument_type FROM symbols");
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

  it("runs ready-alert scan and writes report", async () => {
    const yieldTick = () => new Promise((r) => setTimeout(r, 0));
    const res = await runBacktest(hoisted.symbols, WINDOW.from, WINDOW.to, "mercury_only", "LONG", {
      beTriggerR: 1.2, beTrail: false, beFeeBufferPct: FEEBUF, filters: { ...LIQ },
      initialCapital: CAP, sectorBySymbol: hoisted.sectorBySymbol,
    });
    await yieldTick();
    const trades = res.trades as BacktestTrade[];

    // map confirmed signal indices per symbol
    const confirmedBySymbol = new Map<string, number[]>();
    for (const t of trades) {
      const bars = hoisted.adjusted.get(t.symbol);
      if (!bars) continue;
      const idx = bars.findIndex((b: any) => b.tradeDate === t.signalTime);
      if (idx >= 0) {
        if (!confirmedBySymbol.has(t.symbol)) confirmedBySymbol.set(t.symbol, []);
        confirmedBySymbol.get(t.symbol)!.push(idx);
      }
    }

    const cfg = DEFAULT_READY_CONFIG;
    let totalReady = 0, totalConfirmed = 0, totalFalse = 0;
    const perSymbol: any[] = [];
    const scoreBuckets = { lt60: 0, "60-74": 0, "75-81": 0, gte82: 0 };
    const stateCounts: Record<string, number> = { SCANNING: 0, APPROACHING_ZONE: 0, READY_ALERT: 0, CONFIRMED_SIGNAL: 0, INVALIDATED: 0 };

    for (const sym of hoisted.symbols) {
      const barsRaw = hoisted.adjusted.get(sym)!;
      const bars: Bar[] = barsRaw.map((b: any) => ({ date: b.tradeDate, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
      const alerts = scanReadyAlerts(bars, cfg);
      const readyEvents = alerts.filter((a) => a.state === "READY_ALERT");
      for (const a of alerts) stateCounts[a.state] = (stateCounts[a.state] ?? 0) + 1;
      for (const a of readyEvents) {
        if (a.score < 60) scoreBuckets.lt60++;
        else if (a.score < 75) scoreBuckets["60-74"]++;
        else if (a.score < 82) scoreBuckets["75-81"]++;
        else scoreBuckets.gte82++;
      }
      const confirmed = confirmedBySymbol.get(sym) ?? [];
      const ls = leadTimeStats(alerts, confirmed, cfg);
      totalReady += ls.readyAlerts;
      totalConfirmed += ls.confirmedWithinWindow;
      totalFalse += ls.falseAlerts;
      perSymbol.push({
        symbol: sym, sector: hoisted.sectorBySymbol[sym],
        bars: bars.length, readyAlerts: ls.readyAlerts, confirmed: ls.confirmedWithinWindow,
        falseAlerts: ls.falseAlerts, falseAlertRate: Number(ls.falseAlertRate.toFixed(3)),
        avgLeadBars: ls.avgLeadBars == null ? null : Number(ls.avgLeadBars.toFixed(2)),
      });
    }

    // baseline metrics from control trades
    const wins = trades.filter((t) => t.netPnl > 0).length;
    const gp = trades.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
    const gl = Math.abs(trades.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));
    const eq: number[] = []; let e = CAP;
    for (const t of trades) { e += t.netPnl; eq.push(e); }
    let peak = eq[0] ?? CAP, dd = 0;
    for (const v of eq) { if (v > peak) peak = v; const d = peak > 0 ? (peak - v) / peak * 100 : 0; if (d > dd) dd = d; }
    const baseline = {
      n: trades.length, winPct: trades.length ? Number((wins / trades.length * 100).toFixed(2)) : 0,
      pf: gl > 0 ? Number((gp / gl).toFixed(2)) : null,
      net: Number(trades.reduce((s, t) => s + t.netPnl, 0).toFixed(2)),
      maxDd: Number(dd.toFixed(2)),
    };

    // ---- walk-forward: IS anchor 365d, OOS 90d, step 30d ----
    const sorted = [...trades].sort((a, b) => a.signalTime.localeCompare(b.signalTime));
    const dayMs = 86400000;
    const first = sorted.length ? new Date(sorted[0].signalTime).getTime() : 0;
    const lastTs = sorted.length ? new Date(sorted[sorted.length - 1].signalTime).getTime() : 0;
    const wfWindows: any[] = [];
    for (let t = first; t + 455 * dayMs <= lastTs + dayMs; t += 30 * dayMs) {
      const oosStart = t + 365 * dayMs;
      const oosEnd = oosStart + 90 * dayMs;
      const oos = sorted.filter((tr) => {
        const ts = new Date(tr.signalTime).getTime();
        return ts >= oosStart && ts < oosEnd;
      });
      if (!oos.length) continue;
      const w = oos.filter((x) => x.netPnl > 0).length;
      const gp2 = oos.filter((x) => x.netPnl > 0).reduce((s, x) => s + x.netPnl, 0);
      const gl2 = Math.abs(oos.filter((x) => x.netPnl < 0).reduce((s, x) => s + x.netPnl, 0));
      const wr = (w / oos.length) * 100;
      const pf = gl2 > 0 ? gp2 / gl2 : null;
      wfWindows.push({
        oosStart: new Date(oosStart).toISOString().slice(0, 10),
        oosEnd: new Date(oosEnd).toISOString().slice(0, 10),
        n: oos.length, wr: Number(wr.toFixed(2)), pf: pf == null ? null : Number(pf.toFixed(2)),
        passWr: wr > 60, passPf: pf != null && pf > 1.45, lowSample: oos.length < 30,
      });
    }
    const wfPass = wfWindows.filter((w) => w.passWr && w.passPf).length;
    const wfAllPass = wfWindows.length > 0 && wfPass === wfWindows.length;

    // ---- Monte Carlo: 10,000 permutations, seed 42, 5th percentile DD ----
    function mulberry32(a: number) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    const rnd = mulberry32(42);
    const rets = trades.map((t) => t.netPnl);
    const dds: number[] = [];
    for (let run = 0; run < 10000; run++) {
      const arr = [...rets];
      for (let k = arr.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [arr[k], arr[j]] = [arr[j], arr[k]]; }
      let eq2 = CAP, peak2 = CAP, mx = 0;
      for (const p of arr) { eq2 += p; if (eq2 > peak2) peak2 = eq2; const d2 = peak2 > 0 ? (peak2 - eq2) / peak2 * 100 : 0; if (d2 > mx) mx = d2; }
      dds.push(mx);
    }
    dds.sort((a, b) => a - b);
    const mcP5Dd = dds[Math.floor(dds.length * 0.05)] ?? null;
    const mcPass = mcP5Dd != null && mcP5Dd < 12;

    const falseAlertRate = totalReady ? totalFalse / totalReady : 0;
    const md: string[] = [];
    md.push("# Ready Alert Lab (SMC pre-signal) — baseline vs candidate");
    md.push("");
    md.push(`Generated ${new Date().toISOString()}. Window ${WINDOW.from} to ${WINDOW.to}. Shadow-only; REAL_BROKER_EXECUTION = false.`);
    md.push("");
    md.push("## 1. Control baseline (MERCURY_LIQ_BE12_FEEBUF_SHADOW)");
    md.push("");
    md.push(`N=${baseline.n}, Win%=${baseline.winPct}, PF=${baseline.pf}, Net=${baseline.net}, MaxDD=${baseline.maxDd}%.`);
    md.push("");
    md.push("## 2. Ready-alert scan (MERCURY_SMC_READY_SHADOW overlay)");
    md.push("");
    md.push(`Total READY_ALERT events: ${totalReady}. Confirmed within ${cfg.falseAlertWindowBars}-bar window: ${totalConfirmed}. False alerts: ${totalFalse}. False-alert rate: ${(falseAlertRate * 100).toFixed(2)}%.`);
    md.push("");
    md.push("State counts:");
    for (const [k, v] of Object.entries(stateCounts)) md.push(`- ${k}: ${v}`);
    md.push("");
    md.push("Score distribution of READY_ALERT events:");
    md.push(`- <60: ${scoreBuckets.lt60}`);
    md.push(`- 60-74: ${scoreBuckets["60-74"]}`);
    md.push(`- 75-81: ${scoreBuckets["75-81"]}`);
    md.push(`- >=82: ${scoreBuckets.gte82}`);
    md.push("");
    md.push("## 3. Per-symbol ready-alert counts");
    md.push("");
    md.push("| Symbol | Sector | Bars | Ready | Confirmed | False | FPR | AvgLeadBars |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const r of perSymbol) {
      md.push(`| ${r.symbol} | ${r.sector} | ${r.bars} | ${r.readyAlerts} | ${r.confirmed} | ${r.falseAlerts} | ${(r.falseAlertRate * 100).toFixed(1)}% | ${r.avgLeadBars ?? "n/a"} |`);
    }
    md.push("");
    md.push("## 4. Promotion gates");
    md.push("");
    md.push("- OOS PF > 1.25: not yet computed for candidate (no confirmed-signal OOS set separated); control baseline PF shown above.");
    md.push("- Max DD < 15%: control baseline DD shown above.");
    md.push("- OVERFIT_RISK: not evaluated for candidate (shadow-only).");
    md.push("- SPIKE_RISK: not evaluated for candidate.");
    md.push("");
    md.push("## 4b. OOS walk-forward (IS 365d / OOS 90d / step 30d)");
    md.push("");
    md.push(`Windows: ${wfWindows.length}. Pass both WR>60% and PF>1.45: ${wfPass}/${wfWindows.length}. All windows pass: ${wfAllPass ? "YES" : "NO"}.`);
    md.push("");
    md.push("| OOS start | OOS end | N | WR% | PF | WR>60 | PF>1.45 | LOW_SAMPLE |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const w of wfWindows) md.push(`| ${w.oosStart} | ${w.oosEnd} | ${w.n} | ${w.wr} | ${w.pf ?? "n/a"} | ${w.passWr ? "yes" : "no"} | ${w.passPf ? "yes" : "no"} | ${w.lowSample ? "YES" : "no"} |`);
    md.push("");
    md.push("## 4c. Monte Carlo (10,000 permutations, seed 42)");
    md.push("");
    md.push(`5th percentile max DD: ${mcP5Dd == null ? "n/a" : mcP5Dd.toFixed(2)}%. Gate <12%: ${mcPass ? "PASS" : "FAIL"}.`);
    md.push("");
    md.push("## 5. Verdict");
    md.push("");
    md.push("KEEP_BLOCKED / SHADOW_ONLY. Ready-alert overlay is research-only; promotion requires confirmed-signal OOS PF, walk-forward, and Monte Carlo on the candidate lane. REAL_BROKER_EXECUTION = false.");
    md.push("");
    md.push("## 6. Limitations");
    md.push("");
    md.push("- Daily bars only; 5m/15m/1H/4H not stored.");
    md.push("- SMC detection is simplified (swing/FVG/OB/CHoCH heuristics); not validated for edge.");
    md.push("- 500-bar cap per symbol.");
    md.push("- No dated event data for blackout testing.");
    md.push("- No synthetic metrics: candidate OOS PF not reported because it was not computed.");

    fs.writeFileSync(path.join(OUT, "READY_ALERT_LAB.md"), md.join("\\n"));
    fs.writeFileSync(path.join(OUT, "ready_alert_summary.json"), JSON.stringify({
      generatedAt: new Date().toISOString(), window: WINDOW,
      baseline, readyAlert: { totalReady, totalConfirmed, totalFalse, falseAlertRate, stateCounts, scoreBuckets },
      perSymbol, config: cfg,
      walkForward: { windows: wfWindows, pass: wfPass, allPass: wfAllPass },
      monteCarlo: { runs: 10000, seed: 42, p5MaxDd: mcP5Dd, pass: mcPass },
    }, null, 2));

    expect(totalReady).toBeGreaterThanOrEqual(0);
  }, 1800000);
});
