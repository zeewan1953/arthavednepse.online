import { describe, it, expect } from "vitest";
import {
  scanEarlyEntrySeries,
  evaluateEarlyEntry,
  DEFAULT_DAILY_EARLY_CONFIG,
  type EarlyBar,
} from "@/lib/signals/earlyEntry";

function dateAfter(start: string, days: number): string {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function bar(date: string, o: number, h: number, l: number, c: number, v: number): EarlyBar {
  return { date, open: o, high: h, low: l, close: c, volume: v, turnover: c * v };
}

/** Deterministic base series: long base with resistance ~100, higher lows, then approach. */
function buildBase(): EarlyBar[] {
  const bars: EarlyBar[] = [];
  let d = "2025-01-01";
  let i = 0;
  // 34 bars drifting down from 104 to ~92 (creates resistance ~100 and a base low ~90)
  for (let k = 0; k < 34; k++) {
    const c = 100 - k * 0.3;
    bars.push(bar(dateAfter(d, i++), c + 0.2, c + 0.8, c - 0.8, c, 400_000));
  }
  // 18 bars base oscillation 90..95 with higher lows
  for (let k = 0; k < 18; k++) {
    const c = 91 + (k % 4) * 0.9;
    const lo = 89.5 + k * 0.1;
    bars.push(bar(dateAfter(d, i++), c - 0.3, c + 0.9, lo, c, 350_000 + k * 4_000));
  }
  // 12 bars recovering to 95..96 with rising lows and shrinking ranges (compression)
  for (let k = 0; k < 12; k++) {
    const c = 95 + k * 0.2;
    bars.push(bar(dateAfter(d, i++), c - 0.35, c + 0.42, c - 0.55 + k * 0.025, c, 420_000 + k * 25_000));
  }
  return bars;
}

/** Demand zone + BOS + volume expansion approach bar(s). */
function appendApproach(bars: EarlyBar[], opts: { volMult?: number; chochUp?: boolean } = {}): EarlyBar[] {
  const out = bars.slice();
  let i = out.length;
  const lastDate = out[out.length - 1].date;
  // red demand candle then impulse above its high (demand zone + reaction)
  const c1 = 97.6;
  out.push(bar(dateAfter(lastDate, i - out.length + 1), c1 + 0.2, c1 + 0.4, c1 - 0.8, c1, 500_000));
  i++;
  const d = out[out.length - 1].date;
  // 2 strong green bars with rising volume (above demand zone), approaching 99.3 (below resistance 100)
  const g1 = 98.9;
  out.push(bar(dateAfter(d, 1), 97.7, 99.2, 97.6, g1, 900_000 * (opts.volMult ?? 1)));
  const g2 = 99.35;
  out.push(bar(dateAfter(d, 2), 98.85, 99.6, 98.7, g2, 1_150_000 * (opts.volMult ?? 1)));
  return out;
}

function idxFrom(bars: EarlyBar[]): EarlyBar[] {
  // index drifts slightly down so the stock shows positive relative strength
  return bars.map((b, k) => {
    const c = 2000 - k * 0.3;
    return bar(b.date, c - 5, c + 6, c - 8, c, 10_000_000);
  });
}

describe("earlyEntry — stage progression", () => {
  it("detects stage-1/2 pre-breakout setup before resistance breaks, with stop + RR pre-computed", () => {
    const bars = appendApproach(buildBase());
    const res = scanEarlyEntrySeries(bars, idxFrom(bars), { applyStaleToLast: false });
    const states = res.assessments.map((a) => a.state);
    expect(states.some((s) => s === "EARLY_BUY_SETUP" || s === "PRE_BREAKOUT_WATCH")).toBe(true);
    const early = res.assessments.filter((a) => a.state === "PRE_BREAKOUT_WATCH" || a.state === "EARLY_BUY_SETUP" || a.state === "EARLY_BUY_CANDIDATE");
    expect(early.length).toBeGreaterThan(0);
    for (const a of early) {
      expect(a.close).toBeLessThanOrEqual(a.resistance * 1.001);
      expect(a.stopLoss).not.toBeNull();
      expect(a.stopLoss!).toBeLessThan(a.close);
      expect(a.invalidationLevel).toBe(a.stopLoss);
      expect(a.target1!).toBeGreaterThan(a.close);
      expect(a.rr).toBeGreaterThanOrEqual(2);
      expect(a.overextension.overextended).toBe(false);
      expect(a.stage).toBe(1);
    }
    // watch/setup carry zero risk (no giant early position)
    expect(early.every((a) => a.suggestedRiskPct === 0)).toBe(true);
    const cands = res.assessments.filter((a) => a.state === "EARLY_BUY_CANDIDATE");
    for (const a of cands) {
      expect(a.stage).toBe(2);
      expect(a.suggestedRiskPct).toBeGreaterThan(0);
      expect(a.suggestedRiskPct).toBeLessThanOrEqual(0.5);
      expect(a.factors.nearResistance).toBe(true);
      expect(a.factors.higherLow).toBe(true);
      expect(a.factors.emaMomentum).toBe(true);
      expect(a.factors.volumeExpansion).toBe(true);
      expect(a.factors.regimeAllowed).toBe(true);
      expect(a.regime).toBe("BULL");
    }
  });

  it("stage 3 confirmed breakout: actual close above resistance with strong volume + candle strength", () => {
    const approach = appendApproach(buildBase());
    const res = scanEarlyEntrySeries(approach, idxFrom(approach), { applyStaleToLast: false });
    const candBefore = res.assessments.some((a) => a.state === "EARLY_BUY_CANDIDATE");
    const lastDate = approach[approach.length - 1].date;
    const confirmed = approach.concat([
      bar(dateAfter(lastDate, 1), 99.4, 101.9, 99.3, 101.6, 2_600_000),
    ]);
    const res2 = scanEarlyEntrySeries(confirmed, idxFrom(confirmed), { applyStaleToLast: false });
    const last = res2.assessments[res2.assessments.length - 1];
    expect(res2.assessments.some((a) => a.stage >= 1)).toBe(true);
    expect(last.state).toBe("CONFIRMED_BUY");
    expect(last.stage).toBe(3);
    expect(last.factors.breakout).toBe(true);
    expect(last.factors.volumeStrong).toBe(true);
    expect(last.factors.candleStrength).toBe(true);
    expect(last.suggestedRiskPct).toBeGreaterThan(0);
    // timeline links the earlier setup to confirmation
    expect(last.timeline.firstWatchIndex).not.toBeNull();
    expect(last.timeline.watchToConfirmedBars).not.toBeNull();
  });

  it("blocks overextended breakout → MISSED ENTRY — DO NOT CHASE (huge candle / far from EMA)", () => {
    const bars = buildBase();
    // already extended run-up into breakout: 6 bars of big gains, then a +8% breakout candle
    let b = bars.slice();
    let d = dateAfter(b[b.length - 1].date, 1);
    let c = 99.2;
    for (let k = 0; k < 5; k++) {
      const o = c - 0.2;
      c = c * 1.045;
      b.push(bar(dateAfter(b[b.length - 1].date, 1), o, c + 0.3, o - 0.2, c, 1_600_000));
    }
    const o = c;
    c = c * 1.095;
    b.push(bar(dateAfter(b[0].date, b.length), o, c + 0.4, o - 0.1, c, 3_000_000));
    const res = scanEarlyEntrySeries(b, idxFrom(b), { applyStaleToLast: false });
    const last = res.assessments[res.assessments.length - 1];
    expect(last.state).toBe("MISSED_ENTRY_DO_NOT_CHASE");
    expect(last.overextension.overextended).toBe(true);
    expect(last.overextension.reasons.length).toBeGreaterThan(0);
    expect(last.suggestedRiskPct).toBe(0);
    expect(last.overextension.distEma10Pct).toBeGreaterThan(DEFAULT_DAILY_EARLY_CONFIG.overext.distEma10Pct);
  });

  it("invalidates an active setup when close breaks its pre-computed invalidation level", () => {
    const bars = appendApproach(buildBase());
    const res = scanEarlyEntrySeries(bars, idxFrom(bars), { applyStaleToLast: false });
    const activeIdx = res.assessments.findIndex(
      (a) => a.state === "EARLY_BUY_CANDIDATE" || a.state === "EARLY_BUY_SETUP" || a.state === "PRE_BREAKOUT_WATCH",
    );
    expect(activeIdx).toBeGreaterThanOrEqual(0);
    const active = res.assessments[activeIdx];
    const sl = active.invalidationLevel!;
    const crashBar = bar(dateAfter(active.date, 1), active.close * 0.985, active.close * 0.985, sl * 0.97, sl * 0.975, 1_800_000);
    const cut = bars.slice(0, active.index + 1).concat([crashBar]);
    const res2 = scanEarlyEntrySeries(cut, idxFrom(cut), { applyStaleToLast: false });
    const last = res2.assessments[res2.assessments.length - 1];
    expect(last.state).toBe("INVALIDATED");
    expect(last.invalidatedFrom).toBe(active.state);
    expect(last.suggestedRiskPct).toBe(0);
    expect(last.reasons.some((r) => r.includes("invalidated"))).toBe(true);
  });

  it("blocks entries on stale data (evaluation date far past last bar)", () => {
    const bars = buildBase();
    const res = evaluateEarlyEntry({
      symbol: "TEST",
      bars,
      indexBars: idxFrom(bars),
      asOfDate: dateAfter(bars[bars.length - 1].date, 30),
    });
    const last = res.series[res.series.length - 1];
    expect(last.state).toBe("STALE_DATA");
    expect(last.stale).toBe(true);
    expect(last.suggestedRiskPct).toBe(0);
    expect(last.dataAgeDays).toBeGreaterThan(DEFAULT_DAILY_EARLY_CONFIG.staleAfterDays);
  });

  it("blocks early/candidate entries in a BEAR index regime", () => {
    const bars = appendApproach(buildBase());
    const idx = idxFrom(bars);
    // invert index into a clear downtrend
    const bearIdx = idx.map((b, k) => {
      const c = 3000 - k * 12;
      return bar(b.date, c + 5, c + 6, c - 6, c, 10_000_000);
    });
    const res = scanEarlyEntrySeries(bars, bearIdx, { applyStaleToLast: false });
    const actionables = res.assessments.filter((a) => a.state === "EARLY_BUY_CANDIDATE" || a.state === "CONFIRMED_BUY");
    expect(actionables.length).toBe(0);
    const bear = res.assessments.filter((a) => a.regime === "BEAR");
    expect(bear.length).toBeGreaterThan(0);
    expect(bear.every((a) => !a.regimeAllowed && a.suggestedRiskPct === 0)).toBe(true);
  });
});

describe("earlyEntry — causal / no look-ahead", () => {
  it("assessment at bar i is identical whether or not future bars exist", () => {
    const full = appendApproach(buildBase());
    const fullRes = scanEarlyEntrySeries(full, idxFrom(full), { applyStaleToLast: false });
    for (const cutIdx of [full.length - 1, full.length - 3, full.length - 8]) {
      const cut = full.slice(0, cutIdx + 1);
      const idxCut = idxFrom(full).slice(0, cutIdx + 1);
      const cutRes = scanEarlyEntrySeries(cut, idxCut, { applyStaleToLast: false });
      const a = fullRes.byIndex.get(cutIdx)!;
      const b = cutRes.byIndex.get(cutIdx)!;
      expect(b.state).toBe(a.state);
      expect(b.score).toBe(a.score);
      expect(b.stopLoss).toBe(a.stopLoss);
      expect(b.resistance).toBe(a.resistance);
      expect(b.rr).toBe(a.rr);
      expect(b.regime).toBe(a.regime);
      expect(b.factors).toEqual(a.factors);
    }
  });
});
