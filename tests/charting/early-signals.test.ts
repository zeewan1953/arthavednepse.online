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


/** Build bars where one zone test can fire:
 * flat base -> demand zone (opposite candle then strong up displacement)
 * -> fall back to the zone (touch) -> EMA(9) turn up with an up close
 * and high volume. Optional supply zone later gives the SELL exit. */
function zoneFixture(opts?: {
  touchVol?: number;
  upVol?: number;
  withSupply?: boolean;
  noVolume?: boolean;
}): Bar[] {
  const bars: Bar[] = [];
  let p = 100;
  const bar = (o: number, h: number, l: number, c: number, v = 10000) => {
    bars.push({ t: 1700000000 + bars.length * 86400, o, h, l, c, v });
  };
  // 30 rising bars then flat (EMA(20) gate: price above EMA(20) through
  // the whole touch window). Zone prices below stay near 100.
  for (let i = 0; i < 30; i++) {
    const c = 60 + i * 1.4;
    bar(c - 0.4, c + 0.2, c - 0.6, c);
  }
  for (let i = 0; i < 6; i++) bar(100, 100.6, 99.4, 100);
  // Demand zone: small opposite (down) candle at zone price 100.
  bar(100.2, 100.5, 99.5, 99.8);
  // Strong up displacement (body 3.2 > 1.2*ATR): zone becomes known here.
  bar(100, 103.4, 99.9, 103.2);
  bar(103.2, 103.5, 102.9, 103.3);
  bar(103.3, 103.6, 103.0, 103.4);
  // Fall back to the demand zone (touch near 100) on low volume.
  const tv = opts?.noVolume ? -1 : opts?.touchVol ?? 3000;
  bar(103.4, 103.5, 100.2, 100.4, tv);
  bar(100.4, 100.6, 99.6, 100.1, tv); // retest, still in zone
  // EMA(9) turn-up bar with up close. signalVolume high confirms.
  const sv = opts?.noVolume ? -1 : opts?.upVol ?? 50000;
  bar(100.1, 102.2, 100.0, 102.0, sv);
  if (opts?.withSupply) {
    // Supply zone: strong up candle then strong down displacement.
    // Whole SELL leg drifts down below EMA(20) (~97-99 after the base).
    bar(101.0, 102.0, 100.8, 101.8, 10000); // small up candle (zone candidate)
    bar(101.8, 102.1, 98.4, 99.0, 50000); // displacement -> supply zone [100.8, 102]
    // Long drift down: EMA(9) settles below EMA(20) while every close
    // stays below EMA(20) (SELL gate). Then a touch bar whose close
    // upticks EMA(9) (still below EMA(20)), then a down bar: EMA(9)
    // turns down with the gate open -> SELL.
    const drift = [98.4, 98.0, 97.6, 97.2, 96.8, 96.4, 96.0, 95.6];
    let prevClose = 99.0;
    for (const dc of drift) {
      bar(prevClose, Math.max(prevClose, dc) + 0.4, Math.min(prevClose, dc) - 0.4, dc, 3000);
      prevClose = dc;
    }
    // Big up-close (still below EMA(20)): EMA(9) ticks up on this bar.
    bar(prevClose, 101.2, prevClose - 0.3, 99.5, 50000); // touch zone wick, EMA(9) uptick, close < EMA(20)?
    bar(99.5, 99.6, 95.8, 96.2, 50000); // EMA(9) turns down, down close, close < EMA(20)
  }
  return bars;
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
      expect(sigs[i].side).toBe(i % 2 === 0 ? "BUY" : "SELL");
    }
  });

  test("demand-zone touch + EMA(9) turn up creates BUY; supply-zone exit SELLs", () => {
    const sigs = earlyBuySellSignals(zoneFixture({ withSupply: true }));
    expect(sigs.length).toBeGreaterThanOrEqual(2);
    expect(sigs[0].side).toBe("BUY");
    expect(sigs[1].side).toBe("SELL");
    expect(sigs[1].index).toBeGreaterThan(sigs[0].index);
    for (let i = 0; i < sigs.length; i++) {
      expect(sigs[i].side).toBe(i % 2 === 0 ? "BUY" : "SELL");
    }
  });

  test("no volume confirmation, no BUY (high-volume rule reduces false signals)", () => {
    // Touch and turn-up bars both have known low volume (below 1.2x the
    // prior 20-bar average). The zone touch alone must not fire BUY.
    const sigs = earlyBuySellSignals(zoneFixture({ touchVol: 3000, upVol: 3000 }));
    expect(sigs.filter((x) => x.side === "BUY").length).toBe(0);
  });

  test("unknown volume is neutral and never faked: BUY still fires", () => {
    const sigs = earlyBuySellSignals(zoneFixture({ noVolume: true }));
    expect(sigs.length).toBeGreaterThanOrEqual(1);
    expect(sigs[0].side).toBe("BUY");
  });

  test("EMA(20) gate: no BUY when price closes below EMA(20) in the window", () => {
    // Base falls steadily, so EMA(20) stays above price: the same zone
    // touch + EMA(9) turn-up that fires in the rising-base fixture must
    // NOT fire here. Wrong-side/false signals are removed by the gate.
    const bars: Bar[] = zoneFixture();
    // Rebuild with a falling base: close below EMA(20) throughout.
    const fall: Bar[] = [];
    const fb = (o: number, h: number, l: number, c: number, v = 10000) => {
      fall.push({ t: 1700000000 + fall.length * 86400, o, h, l, c, v });
    };
    for (let i = 0; i < 30; i++) {
      const c = 140 - i * 1.4;
      fb(c + 0.4, c + 0.6, c - 0.2, c);
    }
    for (let i = 0; i < 6; i++) fb(100, 100.6, 99.4, 100);
    const zoneBars = bars.slice(36); // zone + displacement + touch + turn-up (unchanged fixture)
    for (const zb of zoneBars) {
      fall.push({ ...zb, t: 1700000000 + fall.length * 86400 });
    }
    // Reuse the above-EMA(20) fixture bars after the falling base;
    // only the base differs, so any BUY difference is the EMA(20) gate.
    const sigs = earlyBuySellSignals(fall);
    expect(sigs.filter((x) => x.side === "BUY").length).toBe(0);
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
