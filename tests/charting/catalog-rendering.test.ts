import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INDICATOR_CATALOG } from "../../src/components/level/chart/catalog";
import * as I from "../../src/lib/charting/indicators";

// Deterministic test fixtures only. The application always uses stored market bars.
const bars: I.Bar[] = Array.from({length: 320}, (_, i) => {
  const c = 100 + i * .12 + 4 * Math.sin(i / 7);
  return {t: 1700000000+i*86400, o: c-.3, h: c+1, l: c-1, c, v: 1000+(i%17)*40};
});

const calculations: Record<string, () => unknown> = {
  sma: () => I.sma(bars,20), ema: () => I.ema(bars,21), wma: () => I.wma(bars,20),
  tma: () => I.tma(bars,20), dma: () => I.dma(bars,20,5), vwap: () => I.vwap(bars),
  supertrend: () => I.supertrend(bars,10,3), ichimoku: () => I.ichimoku(bars),
  psar: () => I.psar(bars), adx: () => I.adx(bars), rsi: () => I.rsi(bars),
  macd: () => I.macd(bars), stoch: () => I.stochastic(bars), cci: () => I.cci(bars),
  willr: () => I.williamsR(bars), obv: () => I.obv(bars), mfi: () => I.mfi(bars),
  cmf: () => I.cmf(bars),   bb: () => I.bollinger(bars,20,2), bop: () => I.balanceOfPower(bars), atr: () => I.atr(bars),
  kc: () => I.keltner(bars,20,2), dc: () => I.donchian(bars,20), pivot: () => I.pivotLevels(bars),
  fibauto: () => I.autoFibLevels(bars), stdev: () => I.stdev(bars),
  hma: () => I.hma(bars,20), dema: () => I.dema(bars,20), tema: () => I.tema(bars,20),
  kama: () => I.kama(bars,10), vwma: () => I.vwma(bars,20), zlema: () => I.zlema(bars,21),
  roc: () => I.roc(bars), ao: () => I.awesomeOscillator(bars), trix: () => I.trix(bars),
  ppo: () => I.ppo(bars), aroon: () => I.aroon(bars), uo: () => I.ultimateOscillator(bars),
  stochrsi: () => I.stochRsi(bars), cmo: () => I.cmo(bars), tsi: () => I.tsi(bars),
  momentum: () => I.momentum(bars), vortex: () => I.vortex(bars),
  adl: () => I.accumulationDistribution(bars), pvt: () => I.priceVolumeTrend(bars), force: () => I.forceIndex(bars),
  volosc: () => I.volumeOscillator(bars), histvol: () => I.historicalVolatility(bars),
  dpo: () => I.dpo(bars), elder: () => I.elderRay(bars), ppohist: () => I.ppoHist(bars),
  nvi: () => I.nvi(bars), bbwidth: () => I.bollingerStudies(bars).width,
  bbpercent: () => I.bollingerStudies(bars).percentB,
  alma: () => I.alma(bars), lsma: () => I.lsma(bars), rma: () => I.rma(bars),
  regchannel: () => I.linRegChannel(bars), chandelier: () => I.chandelierExit(bars),
  starc: () => I.starcBands(bars), dcwidth: () => I.donchianWidth(bars),
  chaikin: () => I.chaikinOscillator(bars), rvol: () => I.rvol(bars),
  zscore: () => I.zScore(bars), regr2: () => I.linRegR2(bars),
};

function numericValues(value: unknown): number[] {
  if (typeof value === "number") return [value];
  if (Array.isArray(value)) return value.flatMap(numericValues);
  if (value && typeof value === "object") return Object.values(value).flatMap(numericValues);
  return [];
}

describe("chart indicator coverage", () => {
  it("has a renderer for every available indicator", () => {
    const paths = {
      overlay: "src/components/level/TradingChart.tsx",
      lower: "src/components/level/chart/LowerPane.tsx",
    };
    for (const pane of ["overlay", "lower"] as const) {
      const source = readFileSync(paths[pane], "utf8");
      const cases = new Set([...source.matchAll(/case\s+"([^"]+)"/g)].map(m => m[1]));
      const missing = INDICATOR_CATALOG.filter(d => d.supported && d.pane === pane && !cases.has(d.key));
      expect(missing.map(d => d.key)).toEqual([]);
    }
    expect(new Set(INDICATOR_CATALOG.map(d => d.key)).size).toBe(INDICATOR_CATALOG.length);
  });

  it("calculates every available indicator on a complete market series", () => {
    for (const def of INDICATOR_CATALOG.filter(d => d.supported)) {
      expect(calculations[def.key], def.key).toBeTypeOf("function");
      const values = numericValues(calculations[def.key]());
      expect(values.length, def.key).toBeGreaterThan(0);
      expect(values.every(Number.isFinite), def.key).toBe(true);
    }
  });

  it("calculates finite Bollinger studies and handles a flat market", () => {
    const out = I.bollingerStudies(bars, 20, 2);
    expect(out.width).toHaveLength(301);
    expect(out.percentB).toHaveLength(301);
    expect(out.width.every(p => Number.isFinite(p.value) && p.value >= 0)).toBe(true);
    const flat = bars.map(b => ({...b, o: 100, h: 100, l: 100, c: 100}));
    expect(I.bollingerStudies(flat, 20).width.every(p => p.value === 0)).toBe(true);
    expect(I.bollingerStudies(flat, 20).percentB).toEqual([]);
  });

  it("computes the newly exposed studies from real input values", () => {
    const studies = [I.dpo(bars), I.elderRay(bars).bull, I.elderRay(bars).bear,
      I.ppoHist(bars), I.nvi(bars), I.bollingerStudies(bars).width, I.bollingerStudies(bars).percentB];
    for (const points of studies) {
      expect(points.length).toBeGreaterThan(0);
      expect(points.every(p => Number.isFinite(p.time) && Number.isFinite(p.value))).toBe(true);
      expect(points.every((p, i) => i === 0 || p.time > points[i-1].time)).toBe(true);
    }
  });
});
