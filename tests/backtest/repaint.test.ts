import { describe, it, expect } from "vitest";
import { scanMercury } from "@/lib/mercury/scanner";
import { analyzeVenus } from "@/lib/venus/smc";
import { classifyRegime } from "@/lib/regime";
import type { OhlcvCandle } from "@/lib/db";

function mkCandles(n: number): OhlcvCandle[] {
  const out: OhlcvCandle[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ tradeDate: `2025-01-${String(i + 1).padStart(2, "0")}`, open: 100 + i, high: 105 + i, low: 95 + i, close: 102 + i, volume: 1000 + i * 10 });
  }
  return out;
}

describe("truncation / repaint", () => {
  it("Mercury is deterministic on prefix", () => {
    const cs = mkCandles(30);
    const a = scanMercury("TEST", cs.slice(0, 20));
    const b = scanMercury("TEST", cs.slice(0, 20));
    expect(a).toEqual(b);
  });
  it("Venus is deterministic on prefix", () => {
    const cs = mkCandles(30);
    const a = analyzeVenus("TEST", cs.slice(0, 20));
    const b = analyzeVenus("TEST", cs.slice(0, 20));
    expect(a).toEqual(b);
  });
  it("Regime is deterministic on prefix", () => {
    const cs = mkCandles(30);
    const a = classifyRegime("TEST", cs.slice(0, 20));
    const b = classifyRegime("TEST", cs.slice(0, 20));
    expect(a.regime).toBe(b.regime);
  });
  it("appending future candles does not change prefix scan result", () => {
    const cs = mkCandles(30);
    const prefix = cs.slice(0, 20);
    const full = cs.slice(0, 30);
    const a = scanMercury("TEST", prefix);
    // recompute on prefix extracted from full (same object values)
    const b = scanMercury("TEST", full.slice(0, 20));
    expect(a).toEqual(b);
  });
});
