import { describe, expect, test } from "vitest";
import { earlyBuySellSignals, majorSwings, activeTrendline, smartReversalTrendlines, SWING_RIGHT } from "@/lib/charting/early-signals";
import { atr } from "@/lib/charting/indicators";
import type { Bar } from "@/lib/charting/indicators";

function series(prices: number[], vols?: number[]): Bar[] {
  return prices.map((c, i) => ({
    t: 1700000000 + i * 86400,
    o: i === 0 ? c : prices[i - 1],
    h: Math.max(c, i === 0 ? c : prices[i - 1]) * 1.01,
    l: Math.min(c, i === 0 ? c : prices[i - 1]) * 0.99,
    c,
    v: vols?.[i] ?? 10000,
  }));
}

describe("earlyBuySellSignals", () => {
  test("returns [] for too few bars", () => {
    expect(earlyBuySellSignals(series([100, 101, 102]))).toEqual([]);
  });

  test("no two markers share a bar and sides never repeat consecutively", () => {
    // down-up-down-up sawtooth gives both sides chances to fire
    const prices: number[] = [];
    let p = 200;
    for (let i = 0; i < 400; i++) {
      const phase = Math.floor(i / 25) % 2;
      p += phase === 0 ? -2 : 2;
      if (p < 80) p = 80;
      if (p > 320) p = 320;
      prices.push(p);
    }
    const sigs = earlyBuySellSignals(series(prices));
    const seen = new Set<number>();
    for (let i = 0; i < sigs.length; i++) {
      expect(seen.has(sigs[i].index)).toBe(false);
      seen.add(sigs[i].index);
      if (i > 0) expect(sigs[i].side).not.toBe(sigs[i - 1].side);
    }
  });

  test("v2: strong trending market fires BUY then SELL (ADX>25 gate)", () => {
    // Noisy sideways base (200 bars), strong up-leg (180), strong
    // down-leg (220): crosses happen, ADX>25, RSI confirms; HTF
    // agreement is required once 50 HTF bars exist.
    let seed = 42;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const prices: number[] = [];
    let p = 200;
    for (let i = 0; i < 260; i++) { p += (rnd() - 0.5) * 4; prices.push(p); }
    for (let i = 0; i < 180; i++) { p += 1.8 + (rnd() - 0.5) * 3; prices.push(p); }
    for (let i = 0; i < 220; i++) { p += -1.8 + (rnd() - 0.5) * 3; prices.push(Math.max(20, p)); }
    const sigs = earlyBuySellSignals(series(prices));
    expect(sigs.length).toBeGreaterThan(0);
    expect(sigs.some((s) => s.side === "BUY")).toBe(true);
    expect(sigs.some((s) => s.side === "SELL")).toBe(true);
    for (let i = 1; i < sigs.length; i++) expect(sigs[i].side).not.toBe(sigs[i - 1].side);
  });

  test("v2: flat sideways market gives no signal (ADX filter blocks)", () => {
    const prices = Array.from({ length: 300 }, (_, i) => 200 + 0.4 * Math.sin(i / 3));
    expect(earlyBuySellSignals(series(prices))).toEqual([]);
  });

  test("signal on a bar uses only data up to that bar (prefix stability)", () => {
    const prices: number[] = [];
    let p = 150;
    for (let i = 0; i < 300; i++) {
      p += Math.sin(i / 9) * 3;
      prices.push(Math.max(20, p));
    }
    const full = series(prices);
    const prefix = full.slice(0, 220);
    const a = earlyBuySellSignals(prefix).filter((s) => s.index < 200);
    const b = earlyBuySellSignals(full).filter((s) => s.index < 200);
    expect(b).toEqual(a);
  });
});

function atrByIndex(bars: Bar[]) {
  const m = new Map(atr(bars, 14).map((p) => [p.time, p.value]));
  return bars.map((b) => m.get(b.t) ?? null);
}

describe("majorSwings + trendlines (Action Nepse – Smart Reversal)", () => {
  test("detects a confirmed swing low and high with right-side confirmation", () => {
    // V shape then inverted V: clear low at ~index 30, high at ~index 70.
    const prices: number[] = [];
    for (let i = 0; i < 40; i++) prices.push(200 - i * 2);          // 200 -> 122
    for (let i = 0; i < 40; i++) prices.push(122 + i * 3);          // 122 -> 239
    for (let i = 0; i < 40; i++) prices.push(239 - i * 2);          // 239 -> 161
    const bars = series(prices);
    const { highs, lows } = majorSwings(bars, atrByIndex(bars));
    expect(lows.length).toBeGreaterThan(0);
    expect(highs.length).toBeGreaterThan(0);
    for (const s of lows) expect(s.confirmedIndex).toBe(s.index + SWING_RIGHT);
    for (const s of highs) expect(s.confirmedIndex).toBe(s.index + SWING_RIGHT);
    // A swing is never known before its confirmation bar exists.
    for (const s of [...lows, ...highs]) expect(s.confirmedIndex < bars.length).toBe(true);
  });

  test("activeTrendline joins two swings and extends with its slope", () => {
    const bars = series(Array.from({ length: 200 }, (_, i) => 200 + 60 * Math.sin(i / 14)));
    const atrV = atrByIndex(bars);
    const { lows } = majorSwings(bars, atrV);
    if (lows.length >= 2) {
      const line = activeTrendline(lows, atrV);
      expect(line).not.toBeNull();
      if (line) {
        expect(line.a.index).toBeLessThan(line.b.index);
        expect(line.slopePerBar).toBeCloseTo((line.b.price - line.a.price) / (line.b.index - line.a.index), 10);
      }
    }
    const tl = smartReversalTrendlines(bars);
    expect(tl.support === null || tl.support.a.index < tl.support.b.index).toBe(true);
    expect(tl.resistance === null || tl.resistance.a.index < tl.resistance.b.index).toBe(true);
  });

  test("confirmed swings are prefix-stable (no repaint)", () => {
    const prices: number[] = [];
    let p = 150;
    for (let i = 0; i < 300; i++) { p += Math.sin(i / 9) * 3; prices.push(Math.max(20, p)); }
    const full = series(prices);
    const prefix = full.slice(0, 220);
    const a = majorSwings(prefix, atrByIndex(prefix));
    const b = majorSwings(full, atrByIndex(full));
    const fa = a.lows.filter((s) => s.confirmedIndex < 200);
    const fb = b.lows.filter((s) => s.confirmedIndex < 200);
    expect(fb).toEqual(fa);
  });

  test("symbol/timeframe isolation: same engine, independent inputs", () => {
    const mk = (shift: number) => {
      const prices: number[] = [];
      for (let i = 0; i < 200; i++) {
        // Sharp V / inverted-V legs (like the swing test), shifted in time.
        const k = (i + shift) % 80;
        prices.push(k < 40 ? 300 - k * 3 : 180 + (k - 40) * 3);
      }
      return series(prices);
    };
    const a = mk(0), b = mk(13);
    const sa = majorSwings(a, atrByIndex(a));
    const sb = majorSwings(b, atrByIndex(b));
    expect(sa.lows.length + sa.highs.length).toBeGreaterThan(0);
    expect(sb.lows.length + sb.highs.length).toBeGreaterThan(0);
    expect(sa.lows[0]?.index).not.toBe(sb.lows[0]?.index);
  });
});
