"use client";

/**
 * Custom studies for the Advanced Chart.
 *
 * Both indicators are registered through `custom_indicators_getter`, so they
 * appear in the normal Indicators dialog and use the library's own settings
 * window. The calculation code is ES5-style because the library constructs
 * these objects itself.
 *
 * Display name: the library has no rename API, so the name is applied when the
 * widget starts. The chart header saves a custom name and re-creates the widget
 * so the legend and dialog use it.
 */

import { emaStep, volumeWeightedMedian, zlemaLag, zlemaStep } from "@/lib/tradingview/indicatorMath";

export const ZL_MACD_NAME_KEY = "av-zlmacd-display-name";
export const ZL_MACD_STUDY = "Zero Lag MACD";
export const VWMO_STUDY = "Volume Weighted Median Oscillator";

function savedName(fallback: string): string {
  try {
    const value = window.localStorage.getItem(ZL_MACD_NAME_KEY)?.trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

function num(input: (i: number) => unknown, i: number, fallback: number, min: number): number {
  const n = Math.round(Number(input(i)));
  return Number.isFinite(n) ? Math.max(min, n) : fallback;
}

export function getCustomIndicators(PineJS: any): Promise<any[]> {
  const zlName = savedName(ZL_MACD_STUDY);

  const zeroLagMacd = {
    name: ZL_MACD_STUDY,
    metainfo: {
      _metainfoVersion: 53,
      id: "Zero Lag MACD@tv-basicstudies-1",
      description: zlName,
      shortDescription: zlName,
      isCustomIndicator: true,
      is_price_study: false,
      linkedToSeries: false,
      format: { type: "price", precision: 4 },
      plots: [
        { id: "macd", type: "line" },
        { id: "signal", type: "line" },
        { id: "hist", type: "histogram" },
      ],
      defaults: {
        styles: {
          macd: { linestyle: 0, linewidth: 1, plottype: 0, trackPrice: false, transparency: 0, visible: true, color: "#0ea5e9" },
          signal: { linestyle: 0, linewidth: 1, plottype: 0, trackPrice: false, transparency: 0, visible: true, color: "#f59e0b" },
          hist: { linestyle: 0, linewidth: 1, plottype: 1, trackPrice: false, transparency: 20, visible: true, color: "#94a3b8" },
        },
        inputs: { fast: 12, slow: 26, signal: 9 },
      },
      styles: {
        macd: { title: "Zero Lag MACD", histogramBase: 0, joinPoints: false },
        signal: { title: "Signal", histogramBase: 0, joinPoints: false },
        hist: { title: "Histogram", histogramBase: 0, joinPoints: false },
      },
      inputs: [
        { id: "fast", name: "Fast length", defval: 12, type: "integer", min: 2, max: 500 },
        { id: "slow", name: "Slow length", defval: 26, type: "integer", min: 3, max: 1000 },
        { id: "signal", name: "Signal length", defval: 9, type: "integer", min: 2, max: 500 },
      ],
    },
    constructor: function (this: any) {
      this.init = function (context: any) {
        this._context = context;
        this._fastLag = context.new_var();
        this._slowLag = context.new_var();
        this._fast = context.new_var();
        this._slow = context.new_var();
        this._macd = context.new_var();
        this._signal = context.new_var();
      };
      this.main = function (context: any, input: (i: number) => unknown) {
        this._context = context;
        const fast = num(input, 0, 12, 2);
        const slow = Math.max(fast + 1, num(input, 1, 26, 3));
        const signalLen = num(input, 2, 9, 2);
        const close = PineJS.Std.close(context);
        const fastLagEma = emaStep(this._fastLag.get(1), close, zlemaLag(fast));
        const slowLagEma = emaStep(this._slowLag.get(1), close, zlemaLag(slow));
        const fastValue = zlemaStep(this._fast.get(1), fastLagEma, close, fast);
        const slowValue = zlemaStep(this._slow.get(1), slowLagEma, close, slow);
        this._fastLag.set(fastLagEma);
        this._slowLag.set(slowLagEma);
        this._fast.set(fastValue);
        this._slow.set(slowValue);
        const macd = fastValue - slowValue;
        this._macd.set(macd);
        const signal = emaStep(this._signal.get(1), macd, signalLen);
        this._signal.set(signal);
        return [macd, signal, macd - signal];
      };
    },
  };

  const vwmo = {
    name: VWMO_STUDY,
    metainfo: {
      _metainfoVersion: 53,
      id: "Volume Weighted Median Oscillator@tv-basicstudies-1",
      description: VWMO_STUDY,
      shortDescription: "VWMO",
      isCustomIndicator: true,
      is_price_study: false,
      linkedToSeries: false,
      format: { type: "price", precision: 2 },
      plots: [
        { id: "osc", type: "line" },
        { id: "signal", type: "line" },
      ],
      defaults: {
        styles: {
          osc: { linestyle: 0, linewidth: 1, plottype: 0, trackPrice: false, transparency: 0, visible: true, color: "#7c3aed" },
          signal: { linestyle: 0, linewidth: 1, plottype: 0, trackPrice: false, transparency: 0, visible: true, color: "#f59e0b" },
        },
        inputs: { length: 20, smoothing: 3, signal: 9 },
      },
      styles: {
        osc: { title: "VWMO", histogramBase: 0, joinPoints: false },
        signal: { title: "Signal", histogramBase: 0, joinPoints: false },
      },
      inputs: [
        { id: "length", name: "Median window", defval: 20, type: "integer", min: 2, max: 500 },
        { id: "smoothing", name: "Smoothing", defval: 3, type: "integer", min: 1, max: 200 },
        { id: "signal", name: "Signal smoothing", defval: 9, type: "integer", min: 1, max: 200 },
      ],
    },
    constructor: function (this: any) {
      this.init = function () {
        // Plain arrays are deliberate: they keep the full window and make a
        // re-calculated last bar (a live tick) replace its own value instead of
        // appending a duplicate bar.
        this._prices = [];
        this._volumes = [];
        this._smooths = [];
        this._signals = [];
        this._lastTime = null;
      };
      this.main = function (context: any, input: (i: number) => unknown) {
        const length = num(input, 0, 20, 2);
        const smoothing = num(input, 1, 3, 1);
        const signalLen = num(input, 2, 9, 1);
        if (!this._prices) {
          this._prices = [];
          this._volumes = [];
          this._smooths = [];
          this._signals = [];
          this._lastTime = null;
        }
        try {
          const high = PineJS.Std.high(context);
          const low = PineJS.Std.low(context);
          const close = PineJS.Std.close(context);
          const price = (high + low + close) / 3;
          const volume = Math.max(0, PineJS.Std.volume(context) || 0);
          const time = PineJS.Std.time(context);
          if (this._lastTime === time && this._prices.length) {
            this._prices[this._prices.length - 1] = price;
            this._volumes[this._volumes.length - 1] = volume;
          } else {
            this._prices.push(price);
            this._volumes.push(volume);
            this._lastTime = time;
          }
          const n = this._prices.length;
          if (n < length) return [NaN, NaN];
          const prices = this._prices.slice(n - length);
          const volumes = this._volumes.slice(n - length);
          const vwm = volumeWeightedMedian(prices, volumes);
          if (vwm == null || vwm === 0) return [NaN, NaN];
          const raw = ((close - vwm) / vwm) * 100;
          const smooth = emaStep(n >= 2 ? this._smooths[n - 2] : NaN, raw, smoothing);
          const signal = emaStep(n >= 2 ? this._signals[n - 2] : NaN, smooth, signalLen);
          this._smooths[n - 1] = smooth;
          this._signals[n - 1] = signal;
          return [smooth, Math.abs(signal) < 1e-9 ? 0 : signal];
        } catch {
          return [NaN, NaN];
        }
      };
    },
  };

  return Promise.resolve([zeroLagMacd, vwmo]);
}
