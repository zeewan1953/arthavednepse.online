"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {

  createChart,

  createSeriesMarkers,

  CandlestickSeries,

  BarSeries,

  LineSeries,

  AreaSeries,

  BaselineSeries,

  HistogramSeries,

  ColorType,

  CrosshairMode,

  LineStyle,

  PriceScaleMode,

  type IChartApi,

  type ISeriesApi,

  type UTCTimestamp,

  type Time,

} from "lightweight-charts";

import {

  sma, ema, wma, hma, vwap, bollinger, supertrend, donchian, keltner,

  rsi, macd, stochastic, cci, roc, williamsR, awesomeOscillator, trix, ppo,

  obv, mfi, cmf, accumulationDistribution, forceIndex, volumeOscillator,

  atr, stdev, historicalVolatility, pivotLevels, normalizePct,

  ichimoku, psar, adx, aroon, ultimateOscillator, zigzag, fractals,

  dema, tema, kama, vortex, dpo, stochRsi, rvi, kvo, eom, nvi, elderRay, cmo, tsi, squeezeMomentum,

  vwma, dmi, alligator, momentum, chaikinOscillator, rvol, volumeProfile, chandelierExit, bbWidth,

  prevDayLevels, prevWeekLevels, camarillaLevels, cprLevels, vwapBands, anchoredVwap,

  linRegChannel, mcgInley, volatilityStop, ttmSqueeze, marketStructure, structureBreaks, candlePatterns,

  zlema, alma, frama, vidya, lsma, tma, smma, rma, maRibbon, tii, aroonOsc, stc, ttf, elderImpulse, chandeKroll, gannHiLo,

  sslChannel, halfTrend, trendMagic, superSmoother, coral, smiErgodic, rangeFilter, qqe, mostStop, vhf,

  connorsRsi, rmi, fisherTransform, smi, qstick, kst, coppock, pmo, laguerreRsi, inertia, twiggsMomentum,

  chandeForecast, balanceOfPower, pvi, vpt, twiggsMoneyFlow, demandIndex, rvolAtTime, upDownVolRatio, vwapOscillator,

  intradayIntensity, volumeImbalances, choppiness, relVolIndex, chaikinVolatility, ulcerIndex, massIndex, hvPercentile,

  volQuality, starcBands, projBands, chaosBands, seBands, volRatio, garmanKlass, parkinsonVol, yangZhang, donchianWidth,

  squeezePro, rangeExpansion, hvCone, liquiditySweeps, equalHighLows, fairValueGaps, orderBlocks, premiumDiscount,

  displacements, supplyDemandZones, zScore, linRegSlope, linRegR2, stdError, percentileRank, volPercentileRank,

  rollingSharpe, rollingSortino, rollingCalmar, hurstExponent, fractalDimension, entropyIndicator, autocorrelation,

  kalmanFilter, gaussianChannel, betaCoeff, alphaCoeff, correlationCoeff, covarianceCoeff, relPerformance,

  doubleTopBottom, tripleTopBottom, headShoulders, cupHandle, flagPennant, wedgeTriangle, turnoverMomentum,

  liquidityScore, consecutiveDays,

  type Bar, type Pt,

} from "@/lib/charting/indicators";

import { earlyBuySellSignals, classifyTrend, majorSwings, type TrendClass } from "@/lib/charting/early-signals";

import { type GlassCandleData } from "./glassCandles";

/* ───────────────────────────── types ───────────────────────────── */

type Resolution = "1" | "2" | "3" | "5" | "10" | "15" | "30" | "45" | "60" | "1D" | "1W" | "1M";

type ChartType = "candles" | "hollow" | "heikin" | "bars" | "line" | "area" | "baseline";

const CHART_TYPE_DEFS: Array<{ key: ChartType; name: string }> = [

  { key: "candles", name: "Candlestick" },

  { key: "hollow", name: "Hollow candles" },

  { key: "heikin", name: "Heikin Ashi" },

  { key: "bars", name: "Bars" },

  { key: "line", name: "Line" },

  { key: "area", name: "Area" },

  { key: "baseline", name: "Baseline" },

];

const chartTypeName = (t: ChartType) => CHART_TYPE_DEFS.find((d) => d.key === t)?.name ?? t;

function ChartTypeIcon({ t, active }: { t: ChartType; active: boolean }) {

  const c = active ? "text-primary" : "text-muted";

  if (t === "baseline") {

    return (

      <svg viewBox="0 0 24 24" className={`h-4 w-4 ${c}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">

        <path d="M3 9l5 4 4-3 6 5" />

        <path d="M3 15h18" strokeDasharray="3 2" />

      </svg>

    );

  }

  if (t === "bars") {

    return (

      <svg viewBox="0 0 24 24" className={`h-4 w-4 ${c}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">

        <path d="M7 5v14M5 8h4M7 16h4" />

        <path d="M17 5v14M15 8h4M17 12h4" />

      </svg>

    );

  }

  if (t === "line") {

    return (

      <svg viewBox="0 0 24 24" className={`h-4 w-4 ${c}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">

        <path d="M3 17l5-6 4 3 6-8" />

      </svg>

    );

  }

  if (t === "area") {

    return (

      <svg viewBox="0 0 24 24" className={`h-4 w-4 ${c}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">

        <path d="M3 17l5-6 4 3 6-8v9H3z" fill="currentColor" fillOpacity="0.18" />

        <path d="M3 17l5-6 4 3 6-8" />

      </svg>

    );

  }

  const hollow = t === "hollow";

  const heikin = t === "heikin";

  return (

    <svg viewBox="0 0 24 24" className={`h-4 w-4 ${c}`} fill="none" stroke="currentColor" strokeWidth="1.6">

      <path d="M7 3v4M7 17v4M7 7h4v10H7z" fill={hollow ? "none" : "currentColor"} fillOpacity={heikin ? 0.75 : 1} />

      <path d="M16 5.5v3M16 15.5v3M16 8.5h4v7h-4z" fill={hollow ? "currentColor" : "none"} fillOpacity={hollow ? 0.18 : 0} />

    </svg>

  );

}

/* Heikin Ashi transform. It uses the same real bars, so the data stays true.

   HA close = average of open/high/low/close, HA open = average of previous

   HA open and previous HA close. */

const heikinAshi = (list: Bar[]): Bar[] => {

  const out: Bar[] = [];

  let prevOpen = 0;

  let prevClose = 0;

  for (let i = 0; i < list.length; i++) {

    const b = list[i];

    const close = (b.o + b.h + b.l + b.c) / 4;

    const open = i === 0 ? (b.o + b.c) / 2 : (prevOpen + prevClose) / 2;

    out.push({ t: b.t, o: r2(open), h: r2(Math.max(b.h, open, close)), l: r2(Math.min(b.l, open, close)), c: r2(close), v: b.v });

    prevOpen = open;

    prevClose = close;

  }

  return out;

};

type IndicatorInstance = {

  id: string;

  key: string;

  name: string;

  pane: "overlay" | "pane";

  length: number;

  length2?: number;

  mult?: number;

  color: string;

  visible: boolean;

  lineStyle?: "solid" | "dashed" | "dotted";

  width?: number;

};

type Point = { time: number; price: number };

type Drawing = {

  id: string;

  tool: string;

  points: Point[];

  color: string;

  symbol?: string;

  label?: string;

  width?: number;

  lineStyle?: "solid" | "dashed" | "dotted";

  opacity?: number;

  visible?: boolean;

  locked?: boolean;

  fibLevels?: Array<{ v: number; color?: string; off?: boolean }>;

  fibBg?: boolean;

  fibExtendL?: boolean;

  fibExtendR?: boolean;

  fibShowPct?: boolean;

  fibShowPrice?: boolean;

};

const escXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const DRAWING_NAMES: Record<string, string> = {

  hline: "Horizontal Line", hray: "Horizontal Ray", vline: "Vertical Line", trend: "Trend Line", ext: "Extended Line",

  ray: "Ray", rect: "Rectangle", ellipse: "Ellipse", triangle: "Triangle", brush: "Brush", arrowmark: "Arrow",

  fib: "Fibonacci Retracement", fibext: "Fibonacci Extension", fibchannel: "Fibonacci Channel", gann: "Gann Fan",

  channel: "Parallel Channel", text: "Text", note: "Note", callout: "Callout",

  ruler: "Ruler / Measure", pricerange: "Price Range", daterange: "Date Range",

  long: "Long Position", short: "Short Position", rr: "Risk/Reward",

};

const drawingName = (d: Drawing) => DRAWING_NAMES[d.tool] ?? d.tool;

const FIB_RETRACE_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

const FIB_EXT_LEVELS = [1, 1.272, 1.618, 2];

const fibLevelsOf = (d: Drawing): Array<{ v: number; color?: string; off?: boolean }> =>

  d.fibLevels ?? (d.tool === "fibext" ? FIB_EXT_LEVELS : FIB_RETRACE_LEVELS).map((v) => ({ v }));

type SavedState = {

  symbol: string;

  resolution: Resolution;

  chartType: ChartType;

  theme: "dark" | "light";

  indicators: IndicatorInstance[];

  drawings: Drawing[];

  compare: string[];

  compareScale?: "pct" | "same";

  scaleMode?: "normal" | "log" | "percent";

  inverted?: boolean;

  tfFavorites?: Resolution[];

  favIndicators?: string[];

  adjustMode?: "adj" | "unadj";

  savedLayouts?: Array<{ name: string; state: SavedState }>;

};

const STORAGE_KEY = "axion-chart-layout-v3";

const BARS_CACHE_KEY = "axion-chart-bars-v4";

// Candle `t` values are UTC seconds; the market day is Asia/Kathmandu

// (UTC+5:45). fmtCandle shows a candle's date + time in NPT, e.g.

// "11 Dec 2026, 11:30". fmtDT stays for real local times (e.g. Loaded).

const fmtCandle = (sec: number) => {

  const d = new Date((sec + 20700) * 1000);

  const dd = String(d.getUTCDate()).padStart(2, "0");

  const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getUTCMonth()];

  const hh = String(d.getUTCHours()).padStart(2, "0");

  const mm = String(d.getUTCMinutes()).padStart(2, "0");

  return `${dd} ${mon} ${d.getUTCFullYear()}, ${hh}:${mm}`;

};

const fmtDT = (ts: number) => new Date(ts).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

type CachedBars = { key: string; bars: Bar[]; savedAt: number };

const readCachedBars = (key: string): CachedBars | null => {

  try {

    const raw = localStorage.getItem(BARS_CACHE_KEY);

    if (!raw) return null;

    const c = JSON.parse(raw) as CachedBars;

    return c && c.key === key && Array.isArray(c.bars) && c.bars.length ? c : null;

  } catch { return null; }

};

const saveCachedBars = (key: string, bars: Bar[]) => {

  try { localStorage.setItem(BARS_CACHE_KEY, JSON.stringify({ key, bars: bars.slice(-4000), savedAt: Date.now() })); } catch { /* ignore */ }

};

/* Old cache (before the no-volume fix) stored v:0 for unknown volume.
   A real candle with zero volume on a traded day is a suspended-symbol
   flat bar, never a real intraday bar, so in the cache 0 = unknown.
   Map it to the -1 unknown marker; real positive volumes pass through. */

const normalizeCachedBars = (list: Bar[]): Bar[] => list.map((b) => (b.v === 0 ? { ...b, v: -1 } : b));

const INDEX_NAMES = ["NEPSE INDEX","SENSITIVE INDEX","FLOAT INDEX","SENSITIVE FLOAT INDEX","BANKING SUBINDEX","DEVELOPMENT BANK INDEX","FINANCE INDEX","HOTELS AND TOURISM INDEX","HYDROPOWER INDEX","INVESTMENT INDEX","LIFE INSURANCE","MANUFACTURING AND PROCESSING","MICROFINANCE INDEX","MUTUAL FUND","NON LIFE INSURANCE","OTHERS INDEX","TRADING INDEX"];

const TIMEFRAMES: Array<{ key: Resolution; label: string; enabled: boolean }> = [

  { key: "1", label: "1m", enabled: true },

  { key: "3", label: "3m", enabled: true },

  { key: "5", label: "5m", enabled: true },

  { key: "15", label: "15m", enabled: true },

  { key: "30", label: "30m", enabled: true },

  { key: "60", label: "1h", enabled: true },

  { key: "1D", label: "1D", enabled: true },

  { key: "1W", label: "1W", enabled: true },

  { key: "1M", label: "1M", enabled: true },

];

const isIntradayRes = (r: Resolution) => r !== "1D" && r !== "1W" && r !== "1M";

/* A candle is real inside the era-aware NEPSE session (client copy of

   isNepseSessionMinute / isNepseTradingDay from charting/calendar; the

   client cannot import the server calendar). Before 6 Apr 2026 Sunday

   trades and Friday is closed except verified 2022 Friday sessions.

   Daily candle times are 00:00 UTC of the trade date, so the NPT date is

   that UTC date plus 5:45: before midnight UTC the date is still the

   same calendar day; the weekday read below shifts by +20700s to match

   the server isNepseTradingDay result. */

const nptWeekdayOf = (ymd: string): number => new Date(`${ymd}T12:00:00+05:45`).getUTCDay();

const isClientTradingDay = (ymd: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const dow = nptWeekdayOf(ymd);
  if (ymd < "2026-04-06") {
    if (dow === 6) return false;
    if (dow === 5 && !(ymd >= "2022-05-01" && ymd <= "2022-09-30")) return false;
  } else {
    if (dow === 6 || dow === 0) return false;
  }
  return true;
};

const isRealCandleT = (t: number, intraday: boolean) => {
  if (!Number.isFinite(t)) return false;
  const dSec = intraday ? t + 20700 : t;
  const d = new Date(dSec * 1000);
  const ymd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  if (!isClientTradingDay(ymd)) return false;
  if (!intraday) return true;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= 660 && mins < 900;
};

const onlyRealBars = (list: Bar[], intraday: boolean) => {
  const real = list.filter((b) => isRealCandleT(b.t, intraday));
  if (intraday) return real;
  // Daily fake-fill bars (flat, no volume) are dropped from the DRAWN
  // series, so they must also be dropped here at ingestion. Otherwise
  // the ordinal map and every view-fit use the longer count while the
  // candles end earlier — e.g. NEPSE INDEX 1D dropped 2143 of 4000
  // bars and the last-120 view landed on empty space. Only applied
  // when the series carries real volume somewhere; a close-only
  // (no-volume) series keeps its bars untouched.
  if (!real.some((b) => b.v > 0)) return real;
  return real.filter((b) => !(b.o === b.h && b.h === b.l && b.l === b.c && !(b.v > 0)));
};

/* Strict OHLC guard for fetched bars: impossible candles (high below

   open/close, low above it, non-positive or non-finite) are dropped

   BEFORE they reach state, so chart, indicators, legend and volume

   never see a bad candle. Nothing is repaired or invented. */

const isValidOhlc = (b: Bar) =>

  [b.o, b.h, b.l, b.c].every((n) => typeof n === "number" && Number.isFinite(n) && n > 0) &&

  b.h >= b.l && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c);

const onlyValidBars = (list: Bar[]) => list.filter(isValidOhlc);

const CATALOG: Array<{

  key: string;

  name: string;

  category: "Trend" | "Momentum" | "Volume" | "Volatility" | "Support & Resistance" | "Pattern" | "Other";

  pane: "overlay" | "pane";

  length?: number;

  mult?: number;

  available: boolean;

  note?: string;

}> = [

  { key: "sma", name: "SMA", category: "Trend", pane: "overlay", length: 20, available: true },

  { key: "ema", name: "EMA", category: "Trend", pane: "overlay", length: 21, available: true },

  { key: "wma", name: "WMA", category: "Trend", pane: "overlay", length: 20, available: true },

  { key: "hma", name: "HMA", category: "Trend", pane: "overlay", length: 16, available: true },

  { key: "vwap", name: "VWAP", category: "Trend", pane: "overlay", available: true },

  { key: "supertrend", name: "Supertrend", category: "Trend", pane: "overlay", length: 10, available: true },

  { key: "smartbuysell", name: "Smart Signals", category: "Trend", pane: "overlay", available: true },

  { key: "ichimoku", name: "Ichimoku Cloud (9,26,52)", category: "Trend", pane: "overlay", available: true },

  { key: "psar", name: "Parabolic SAR", category: "Trend", pane: "overlay", available: true },

  { key: "adx", name: "ADX (14)", category: "Trend", pane: "pane", available: true },

  { key: "aroon", name: "Aroon (14)", category: "Trend", pane: "pane", available: true },

  { key: "keltner", name: "Keltner Channels", category: "Trend", pane: "overlay", length: 20, available: true },

  { key: "donchian", name: "Donchian Channels", category: "Trend", pane: "overlay", length: 20, available: true },

  { key: "rsi", name: "RSI", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "macd", name: "MACD", category: "Momentum", pane: "pane", available: true },

  { key: "stoch", name: "Stochastic", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "cci", name: "CCI", category: "Momentum", pane: "pane", length: 20, available: true },

  { key: "roc", name: "ROC", category: "Momentum", pane: "pane", length: 12, available: true },

  { key: "williams", name: "Williams %R", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "uo", name: "Ultimate Oscillator", category: "Momentum", pane: "pane", available: true },

  { key: "ao", name: "Awesome Oscillator", category: "Momentum", pane: "pane", available: true },

  { key: "trix", name: "TRIX", category: "Momentum", pane: "pane", length: 15, available: true },

  { key: "ppo", name: "PPO", category: "Momentum", pane: "pane", available: true },

    { key: "obv", name: "OBV", category: "Volume", pane: "pane", available: true },

  { key: "mfi", name: "MFI", category: "Volume", pane: "pane", length: 14, available: true },

  { key: "cmf", name: "CMF", category: "Volume", pane: "pane", length: 20, available: true },

  { key: "ad", name: "Accumulation/Distribution", category: "Volume", pane: "pane", available: true },

  { key: "force", name: "Force Index", category: "Volume", pane: "pane", length: 13, available: true },

  { key: "volosc", name: "Volume Oscillator", category: "Volume", pane: "pane", available: true },

  { key: "volma", name: "Volume + Volume MA", category: "Volume", pane: "pane", length: 20, available: true },

  { key: "bb", name: "Bollinger Bands", category: "Volatility", pane: "overlay", length: 20, mult: 2, available: true },

  { key: "volume", name: "Volume", category: "Volume", pane: "pane", available: true },

  { key: "atr", name: "ATR", category: "Volatility", pane: "pane", length: 14, available: true },

  { key: "stdev", name: "Standard Deviation", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "hv", name: "Historical Volatility", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "pivot", name: "Pivot Points", category: "Other", pane: "overlay", available: true },

  { key: "zigzag", name: "ZigZag", category: "Other", pane: "overlay", available: true },

  { key: "fractals", name: "Fractals", category: "Other", pane: "overlay", available: true },

  { key: "dema", name: "DEMA (21)", category: "Trend", pane: "overlay", length: 21, available: true },

  { key: "tema", name: "TEMA (21)", category: "Trend", pane: "overlay", length: 21, available: true },

  { key: "kama", name: "KAMA (10)", category: "Trend", pane: "overlay", length: 10, available: true },

  { key: "vortex", name: "Vortex Indicator (14)", category: "Trend", pane: "pane", length: 14, available: true },

  { key: "dpo", name: "Detrended Price Oscillator (20)", category: "Momentum", pane: "pane", length: 20, available: true },

  { key: "stochrsi", name: "Stochastic RSI (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "rvi", name: "Relative Vigor Index (10)", category: "Momentum", pane: "pane", length: 10, available: true },

  { key: "cmo", name: "Chande Momentum Oscillator (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "tsi", name: "True Strength Index (25,13)", category: "Momentum", pane: "pane", length: 25, available: true },

  { key: "squeeze", name: "Squeeze Momentum", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "kvo", name: "Klinger Volume Oscillator", category: "Volume", pane: "pane", available: true },

  { key: "eom", name: "Ease of Movement (14)", category: "Volume", pane: "pane", length: 14, available: true },

  { key: "nvi", name: "Negative Volume Index", category: "Volume", pane: "pane", available: true },

  { key: "elderray", name: "Elder-Ray (13)", category: "Other", pane: "pane", length: 13, available: true },

  { key: "vwma", name: "VWMA (20)", category: "Trend", pane: "overlay", length: 20, available: true },

  { key: "alligator", name: "Alligator (13,8,5)", category: "Trend", pane: "overlay", available: true },

  { key: "momentum", name: "Momentum (12)", category: "Momentum", pane: "pane", length: 12, available: true },

  { key: "dmi", name: "DMI (14)", category: "Trend", pane: "pane", length: 14, available: true },

  { key: "chaikin", name: "Chaikin Oscillator (3,10)", category: "Volume", pane: "pane", available: true },

  { key: "rvol", name: "Relative Volume (RVOL) (20)", category: "Volume", pane: "pane", length: 20, available: true },

  { key: "volprofile", name: "Volume Profile", category: "Volume", pane: "overlay", available: true },

  { key: "chandelier", name: "Chandelier Exit (22,3)", category: "Volatility", pane: "overlay", length: 22, available: true },

  { key: "bbwidth", name: "BB Width (20,2)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "cpr", name: "CPR (Central Pivot Range)", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "camarilla", name: "Camarilla Pivot", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "prevday", name: "Previous Day High/Low", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "prevweek", name: "Previous Week High/Low", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "swinghl", name: "Swing High/Low", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "fibauto", name: "Fibonacci (Auto)", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "vwapbands", name: "VWAP Bands (1)", category: "Volatility", pane: "overlay", available: true },

  { key: "anchoredvwap", name: "Anchored VWAP", category: "Trend", pane: "overlay", available: true },

  { key: "linreg", name: "Linear Regression Channel (20,2)", category: "Trend", pane: "overlay", length: 20, available: true },

  { key: "mcginley", name: "McGinley Dynamic (12)", category: "Trend", pane: "overlay", length: 12, available: true },

  { key: "volstop", name: "Volatility Stop (14,3)", category: "Volatility", pane: "overlay", length: 14, available: true },

  { key: "ttmsqueeze", name: "TTM Squeeze", category: "Volatility", pane: "pane", available: true },

  { key: "mktstruct", name: "Market Structure (HH/HL/LH/LL)", category: "Pattern", pane: "overlay", available: true },

  { key: "candlesig", name: "Candlestick Patterns", category: "Pattern", pane: "overlay", available: true },

  { key: "zlema", name: "ZLEMA (21)", category: "Trend", pane: "overlay", length: 21, available: true },

  { key: "alma", name: "ALMA (9)", category: "Trend", pane: "overlay", length: 9, available: true },

  { key: "frama", name: "FRAMA (16)", category: "Trend", pane: "overlay", length: 16, available: true },

  { key: "vidya", name: "VIDYA (14)", category: "Trend", pane: "overlay", length: 14, available: true },

  { key: "lsma", name: "LSMA (25)", category: "Trend", pane: "overlay", length: 25, available: true },

  { key: "tma", name: "TMA (20)", category: "Trend", pane: "overlay", length: 20, available: true },

  { key: "smma", name: "SMMA (14)", category: "Trend", pane: "overlay", length: 14, available: true },

  { key: "rma", name: "RMA (14)", category: "Trend", pane: "overlay", length: 14, available: true },

  { key: "maribbon", name: "MA Ribbon (5,10,20,30,50,100)", category: "Trend", pane: "overlay", available: true },

  { key: "tii", name: "Trend Intensity Index (60)", category: "Momentum", pane: "pane", available: true },

  { key: "aroonosc", name: "Aroon Oscillator (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "stc", name: "Schaff Trend Cycle (23,50)", category: "Momentum", pane: "pane", available: true },

  { key: "ttf", name: "Trend Trigger Factor (15)", category: "Trend", pane: "pane", length: 15, available: true },

  { key: "elderimpulse", name: "Elder Impulse System", category: "Momentum", pane: "pane", available: true },

  { key: "chandekroll", name: "Chande Kroll Stop (10,3)", category: "Volatility", pane: "overlay", length: 10, available: true },

  { key: "gannhilo", name: "Gann Hi-Lo Activator (10)", category: "Trend", pane: "overlay", length: 10, available: true },

  { key: "ssl", name: "SSL Channel (10)", category: "Trend", pane: "overlay", length: 10, available: true },

  { key: "halftrend", name: "HalfTrend (14,2)", category: "Trend", pane: "overlay", length: 14, available: true },

  { key: "trendmagic", name: "Trend Magic (10,3)", category: "Trend", pane: "overlay", available: true },

  { key: "supersmoother", name: "Super Smoother Filter (10)", category: "Trend", pane: "overlay", length: 10, available: true },

  { key: "coral", name: "Coral Trend (23)", category: "Trend", pane: "overlay", length: 23, available: true },

  { key: "smierg", name: "SMI Ergodic (50)", category: "Momentum", pane: "pane", length: 50, available: true },

  { key: "rangefilter", name: "Range Filter (14,3)", category: "Volatility", pane: "overlay", length: 14, available: true },

  { key: "qqe", name: "QQE (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "most", name: "MOST (10,3)", category: "Volatility", pane: "overlay", length: 10, available: true },

  { key: "vhf", name: "VHF (28)", category: "Momentum", pane: "pane", length: 28, available: true },

  { key: "connorsrsi", name: "Connors RSI", category: "Momentum", pane: "pane", available: true },

  { key: "rmi", name: "Relative Momentum Index (10,5)", category: "Momentum", pane: "pane", length: 10, available: true },

  { key: "fisher", name: "Fisher Transform (10)", category: "Momentum", pane: "pane", length: 10, available: true },

  { key: "stochmom", name: "Stochastic Momentum Index (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "qstick", name: "Qstick (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "kst", name: "KST (Know Sure Thing)", category: "Momentum", pane: "pane", available: true },

  { key: "coppock", name: "Coppock Curve", category: "Momentum", pane: "pane", available: true },

  { key: "pmo", name: "PMO (35)", category: "Momentum", pane: "pane", length: 35, available: true },

  { key: "laguerre", name: "Laguerre RSI (0.5)", category: "Momentum", pane: "pane", available: true },

  { key: "inertiax", name: "Inertia (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "twiggsmom", name: "Twiggs Momentum (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "chandeforecast", name: "Chande Forecast Oscillator (20)", category: "Momentum", pane: "pane", length: 20, available: true },

  { key: "bop", name: "Balance of Power (14)", category: "Momentum", pane: "pane", length: 14, available: true },

  { key: "pvi", name: "Positive Volume Index", category: "Volume", pane: "pane", available: true },

  { key: "vpt", name: "Volume Price Trend", category: "Volume", pane: "pane", available: true },

  { key: "twiggsmf", name: "Twiggs Money Flow (21)", category: "Volume", pane: "pane", length: 21, available: true },

  { key: "demandidx", name: "Demand Index", category: "Volume", pane: "pane", available: true },

  { key: "rvtime", name: "Relative Volume at Time (20)", category: "Volume", pane: "pane", length: 20, available: true },

  { key: "udvol", name: "Up/Down Volume Ratio (14)", category: "Volume", pane: "pane", length: 14, available: true },

  { key: "vwosc", name: "VWAP Oscillator", category: "Volume", pane: "pane", available: true },

  { key: "intintensity", name: "Intraday Intensity Index", category: "Volume", pane: "pane", available: true },

  { key: "volimb", name: "Volume Imbalance", category: "Volume", pane: "overlay", available: true },

  { key: "choppiness", name: "Choppiness Index (14)", category: "Volatility", pane: "pane", length: 14, available: true },

  { key: "relvolidx", name: "Relative Volatility Index (14)", category: "Volatility", pane: "pane", length: 14, available: true },

  { key: "chaikinvol", name: "Chaikin Volatility (10)", category: "Volatility", pane: "pane", length: 10, available: true },

  { key: "ulcer", name: "Ulcer Index (14)", category: "Volatility", pane: "pane", length: 14, available: true },

  { key: "massidx", name: "Mass Index", category: "Volatility", pane: "pane", available: true },

  { key: "hvperc", name: "Historical Volatility Percentile (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "volquality", name: "Volatility Quality Index (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "starc", name: "STARC Bands (20,1)", category: "Volatility", pane: "overlay", length: 20, available: true },

  { key: "projbands", name: "Projection Bands (20,2)", category: "Volatility", pane: "overlay", length: 20, available: true },

  { key: "chaosbands", name: "Fractal Chaos Bands (20,2)", category: "Volatility", pane: "overlay", length: 20, available: true },

  { key: "sebands", name: "Standard Error Bands (20,2)", category: "Volatility", pane: "overlay", length: 20, available: true },

  { key: "volratio", name: "Volatility Ratio (14)", category: "Volatility", pane: "pane", length: 14, available: true },

  { key: "garklass", name: "Garman-Klass Volatility (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "parkinson", name: "Parkinson Volatility (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "yangzhang", name: "Yang-Zhang Volatility (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "donwidth", name: "Donchian Width (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "squeezepro", name: "Squeeze Pro", category: "Volatility", pane: "pane", available: true },

  { key: "rangeexp", name: "Range Expansion Index (14)", category: "Volatility", pane: "pane", length: 14, available: true },

  { key: "hvcone", name: "Volatility Cone (10,20,60)", category: "Volatility", pane: "pane", available: true },

  { key: "liquidsweep", name: "Liquidity Sweep", category: "Pattern", pane: "overlay", available: true },

  { key: "eqhl", name: "Equal Highs / Equal Lows", category: "Pattern", pane: "overlay", available: true },

  { key: "fvg", name: "Fair Value Gap (FVG)", category: "Pattern", pane: "overlay", available: true },

  { key: "orderblock", name: "Order Blocks", category: "Pattern", pane: "overlay", available: true },

  { key: "premdisc", name: "Premium & Discount Zones", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "displacement", name: "Displacement", category: "Pattern", pane: "overlay", available: true },

  { key: "supdem", name: "Supply & Demand Zones", category: "Support & Resistance", pane: "overlay", available: true },

  { key: "zscore", name: "Z-Score (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "linslope", name: "Linear Regression Slope (20)", category: "Momentum", pane: "pane", length: 20, available: true },

  { key: "linr2", name: "Linear Regression R-Squared (20)", category: "Momentum", pane: "pane", length: 20, available: true },

  { key: "stderr", name: "Standard Error (20)", category: "Volatility", pane: "pane", length: 20, available: true },

  { key: "percrank", name: "Percentile Rank (100)", category: "Momentum", pane: "pane", length: 100, available: true },

  { key: "volpercrank", name: "Volume Percentile Rank (100)", category: "Volume", pane: "pane", length: 100, available: true },

  { key: "sharpe", name: "Rolling Sharpe Ratio (60)", category: "Momentum", pane: "pane", length: 60, available: true },

  { key: "sortino", name: "Sortino Ratio (60)", category: "Momentum", pane: "pane", length: 60, available: true },

  { key: "calmar", name: "Calmar Ratio (60)", category: "Momentum", pane: "pane", length: 60, available: true },

  { key: "hurst", name: "Hurst Exponent (100)", category: "Momentum", pane: "pane", length: 100, available: true },

  { key: "fractalidx", name: "Fractal Dimension Index", category: "Momentum", pane: "pane", available: true },

  { key: "entropy", name: "Entropy Indicator (50)", category: "Momentum", pane: "pane", length: 50, available: true },

  { key: "autocorr", name: "Autocorrelation (50)", category: "Momentum", pane: "pane", length: 50, available: true },

  { key: "kalman", name: "Kalman Filter", category: "Trend", pane: "overlay", available: true },

  { key: "gaussianch", name: "Gaussian Channel (14,2)", category: "Volatility", pane: "overlay", length: 14, available: true },

  { key: "beta", name: "Beta Coefficient (60, vs Compare)", category: "Momentum", pane: "pane", length: 60, available: true },

  { key: "alpha", name: "Alpha (60, vs Compare)", category: "Momentum", pane: "pane", length: 60, available: true },

  { key: "corrcoef", name: "Correlation Coefficient (60, vs Compare)", category: "Momentum", pane: "pane", length: 60, available: true },

  { key: "covcoef", name: "Covariance (60, vs Compare)", category: "Momentum", pane: "pane", length: 60, available: true },

  { key: "relperf", name: "Stock vs NEPSE Rel. Performance (vs Compare)", category: "Momentum", pane: "pane", available: true },

  { key: "dbltopbot", name: "Double Top/Bottom Detector", category: "Pattern", pane: "overlay", available: true },

  { key: "trptopbot", name: "Triple Top/Bottom Detector", category: "Pattern", pane: "overlay", available: true },

  { key: "hsdet", name: "Head & Shoulders Detector", category: "Pattern", pane: "overlay", available: true },

  { key: "cuphandle", name: "Cup & Handle Detector", category: "Pattern", pane: "overlay", available: true },

  { key: "flagpenn", name: "Flag & Pennant Detector", category: "Pattern", pane: "overlay", available: true },

  { key: "wedgetri", name: "Wedge & Triangle Detector", category: "Pattern", pane: "overlay", available: true },

  { key: "turnmom", name: "NEPSE Turnover Momentum", category: "Volume", pane: "pane", available: true },

  { key: "liqscore", name: "Liquidity Strength Score", category: "Volume", pane: "pane", available: true },

  { key: "consdays", name: "Consecutive Bullish/Bearish Days", category: "Momentum", pane: "pane", available: true },

];

/* Official per-indicator default colors (§7): EMA sky, RSI violet,

   MACD blue, VWAP cyan, Bollinger slate. Others fall back to PALETTE. */

const DEFAULT_INDICATOR_COLORS: Record<string, string> = {

  ema: "#38BDF8",

  sma: "#2563EB",

  vwap: "#06B6D4",

  rsi: "#A78BFA",

  macd: "#3B82F6",

  bb: "#64748B",

};

const DRAW_TOOLS = [

  { key: "hline", name: "Horizontal Line", points: 1 },

  { key: "vline", name: "Vertical Line", points: 1 },

  { key: "trend", name: "Trend Line", points: 2 },

  { key: "ray", name: "Ray", points: 2 },

  { key: "rect", name: "Rectangle", points: 2 },

  { key: "fib", name: "Fibonacci Retracement", points: 2 },

  { key: "fibext", name: "Fibonacci Extension", points: 2 },

  { key: "channel", name: "Parallel Channel", points: 2 },

  { key: "ext", name: "Extended Line", points: 2 },

  { key: "hray", name: "Horizontal Ray", points: 1 },

  { key: "ellipse", name: "Ellipse", points: 2 },

  { key: "triangle", name: "Triangle", points: 2 },

  { key: "brush", name: "Brush", points: 99 },

  { key: "arrowmark", name: "Arrow", points: 2 },

  { key: "fibchannel", name: "Fibonacci Channel", points: 2 },

  { key: "gann", name: "Gann Fan", points: 2 },

  { key: "note", name: "Note", points: 1 },

  { key: "callout", name: "Callout", points: 1 },

  { key: "ruler", name: "Ruler / Measure", points: 2 },

  { key: "pricerange", name: "Price Range", points: 2 },

  { key: "daterange", name: "Date Range", points: 2 },

  { key: "text", name: "Text", points: 1 },

  { key: "long", name: "Long Position", points: 2 },

  { key: "short", name: "Short Position", points: 2 },

  { key: "rr", name: "Risk/Reward", points: 2 },

] as const;

const PALETTE = ["#38BDF8", "#2563EB", "#06B6D4", "#A78BFA", "#26A69A", "#F59E0B", "#EC4899", "#3B82F6"];

const r2 = (n: number) => Math.round(n * 100) / 100;

// UI cleanup: range buttons (visible range only, never reloads data).

type RangeKey = "1M" | "3M" | "6M" | "1Y" | "5Y" | "ALL";

const RANGE_KEYS: RangeKey[] = ["1M", "3M", "6M", "1Y"];

// bars per range button: trading bars only (~21/month). ALL = everything.

const RANGE_BARS: Record<Exclude<RangeKey, "ALL">, number> = { "1M": 21, "3M": 63, "6M": 126, "1Y": 252, "5Y": 1260 };

// Reference viewport: 17px per bar. Desktop: width/122 (0.82% of width

// per bar). Mobile portrait (<768px): ~48 bars at ~825px = width/17.2

// (17px fixed, 2.1% of width per bar). Right space: 10 desktop, 8 mobile.

const targetSpacingForWidth = (w: number) => (w > 0 ? Math.max(6, w * 0.0082) : 17);

const isPortraitPhoneWidth = (w: number) => w > 0 && w < 768;

const barsForTargetSpacing = (w: number, total: number) => {

  if (!w) return Math.min(total, 120);

  if (isPortraitPhoneWidth(w)) return Math.max(1, Math.min(total, Math.round(w / 17.2)));

  return Math.max(1, Math.min(total, Math.round(w / targetSpacingForWidth(w))));

};

const rightSpaceForWidth = (w: number) => (isPortraitPhoneWidth(w) ? 8 : 10);

const RIGHT_SPACE_BARS = 10;

// Default visible bars for a fresh open by timeframe (spec section 1).

const defaultBarsForRes = (res: Resolution, total: number): number => {

  if (isIntradayRes(res)) return Math.min(total, 150);

  if (res === "1D") return Math.min(total, 120);

  if (res === "1W") return Math.min(total, 104);

  return total; // 1M: all bars

};

const defaultRangeKeyForRes = (res: Resolution): RangeKey =>

res === "1D" ? "6M" : res === "1W" ? "1Y" : res === "1M" ? "ALL" : "6M";

// BS (Bikram Sambat) month names for the time-axis labels. Month lengths per

// BS year; anchor: 2081-01-01 BS = 2024-04-13 AD.

const BS_MONTH_NAMES = ["Baishakh", "Jestha", "Ashadh", "Shrawan", "Bhadra", "Ashwin", "Kartik", "Mangshir", "Poush", "Magh", "Falgun", "Chaitra"];

const BS_YEAR_DAYS: Record<number, number[]> = {

  2065: [31,32,31,32,31,30,30,30,29,29,30,31], 2066: [31,31,31,32,31,31,29,30,30,29,29,31],

  2067: [31,31,32,31,31,31,30,29,30,29,30,30], 2068: [31,31,32,32,31,30,30,29,30,29,30,30],

  2069: [31,32,31,32,31,30,30,30,29,29,30,31], 2070: [31,31,31,32,31,31,29,30,30,29,30,30],

  2071: [31,31,32,31,31,31,30,29,30,29,30,30], 2072: [31,32,31,32,31,30,30,29,30,29,30,30],

  2073: [31,32,31,32,31,30,30,30,29,29,30,31], 2074: [31,31,31,32,31,31,30,29,30,29,30,30],

  2075: [31,31,32,31,31,31,30,29,30,29,30,30], 2076: [31,32,31,32,31,30,30,30,29,29,30,30],

  2077: [31,32,31,32,31,30,30,30,29,30,29,31], 2078: [31,31,31,32,31,31,29,30,30,29,30,30],

  2079: [31,31,32,31,31,31,30,29,30,29,30,30], 2080: [31,32,31,32,31,30,30,30,29,29,30,30],

  2081: [31,32,31,32,31,30,30,30,29,30,29,31], 2082: [31,31,32,31,31,31,30,29,30,29,30,30],

  2083: [31,31,32,31,31,31,30,29,30,29,30,30], 2084: [31,31,32,31,31,30,30,30,29,30,30,30],

  2085: [31,32,31,32,30,31,30,30,29,30,30,30], 2086: [30,32,31,32,31,30,30,30,29,30,30,30],

  2087: [31,31,32,31,31,31,30,29,30,30,30,30], 2088: [30,31,32,32,30,31,30,30,29,30,30,30],

  2089: [30,32,31,32,31,30,30,30,29,30,30,30], 2090: [30,32,31,32,31,30,30,30,29,30,30,30],

};

const bsYmOfAd = (adMs: number): { y: number; m: number } => {

  let d = Math.floor((adMs - Date.UTC(2024, 3, 13)) / 86400000);

  let year = 2081;

  const lenOf = (y: number) => (BS_YEAR_DAYS[y] ?? BS_YEAR_DAYS[2081]).reduce((a, b) => a + b, 0);

  while (d < 0) { year--; d += lenOf(year); }

  while (d >= lenOf(year)) { d -= lenOf(year); year++; }

  const arr = BS_YEAR_DAYS[year] ?? BS_YEAR_DAYS[2081];

  let m = 0;

  while (m < 11 && d >= arr[m]) { d -= arr[m]; m++; }

  return { y: year, m };

};

/* Exact chart colour theme:

   Bullish candles and up volume: bright green (#22C55E).

   Bearish candles and down volume: bright red (#EF4444).

   Wicks and borders use the same colour as the body.

   Current price line: green dashed line (#22C55E). See applyOptions below. */

const CANDLE_UP = "#00cc44";

const CANDLE_DOWN = "#e60000";

const VOL_UP = "#00cc44";

const VOL_DOWN = "#e60000";

/* Price line colour. lightweight-charts draws the line in the candle colour

   by default, so we set an explicit green dashed line here. */

const PRICE_LINE_COLOR = "#00cc44";

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/* Drop / repair bad points before they reach lightweight-charts: null, NaN or

   missing values become whitespace gaps (no fake line, no crash). Callers map

   null-valued indicator points to { time } only — this guards the rest. */

const safeLine = <T extends { value?: unknown }>(pts: T[]) =>

  pts.filter((p) => finite(p.value as number)).map((p) => ({ ...p, value: r2(p.value as number) }));

/* Strict OHLC validation: a candle is shown only if every value is finite and

   positive, high >= max(open,close), low <= min(open,close), high >= low.

   Bad rows are dropped, never repaired — the shown candle is the stored one. */

/* Round to 2 decimals, then clamp high/low back around open/close so

   rounding can never invert the range (high < open after rounding). */

const r2C = (o: number, h: number, l: number, c: number) => {

  const ro = r2(o), rc = r2(c);

  return { open: ro, close: rc, high: Math.max(r2(h), ro, rc), low: Math.min(r2(l), ro, rc) };

};

const safeCandle = <T extends { o: number; h: number; l: number; c: number }>(pts: T[]) =>

  pts

    .filter((b) => [b.o, b.h, b.l, b.c].every(finite) && b.o > 0 && b.h > 0 && b.l > 0 && b.c > 0 && b.h >= b.l && b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c))

    .map((b) => ({ ...b, o: r2(b.o), h: r2(b.h), l: r2(b.l), c: r2(b.c) }));

const fmtVal = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

const isoDay = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

/* Every chart is drawn on a continuous trading-bar number (0, 1, 2, …),

   never on the calendar date — daily, weekly, monthly AND intraday.

   After the 300th bar, ordinal 300 is YYYY-04-28 in the library's synthetic

   date, so weekend, holiday and overnight gaps disappear exactly as in

   standard charts. All real dates/times (legend, axis, drawings,

   crosshair) are recovered from the bar itself. */

const ordinalTime = (i: number): Time => isoDay(i * 86400) as Time;

const ordinalIndex = (t: Time): number => {

  if (typeof t === "string") return Math.floor(new Date(`${t}T00:00:00Z`).getTime() / 1000 / 86400);

  return Math.floor((t as number) / 86400);

};

/* `tm` is now ordinal-only: the `intraday` flag is kept for signature

   compatibility with existing call sites but no longer switches the axis. */

const tm = (_t: number, _intraday: boolean, ordinal: number | null = null): Time => ordinalTime(ordinal ?? 0);

/* Default clean chart: candles + volume bars + our Smart Reversal

   BUY/SELL indicator only. Used on first open (no saved layout) and on

   Reset layout. Saved layouts still restore the user's own settings. */

const defaultCleanIndicators = (): IndicatorInstance[] => [

  {

    id: "smartbuysell-default",

    key: "smartbuysell",

    name: "Smart Signals",

    pane: "overlay",

    length: 14,

    color: DEFAULT_INDICATOR_COLORS["smartbuysell"] ?? "#16A34A",

    visible: true,

  },

];

/* ───────────────────────────── component ───────────────────────────── */

export type PlanLevel = { price: number; title: string; color: string };

export default function TradingChart({ planLevels, planSymbol, initialSymbol, fill = false }: { planLevels?: PlanLevel[]; planSymbol?: string; initialSymbol?: string; fill?: boolean } = {}) {

  const urlSymbol = (initialSymbol ?? "").trim().toUpperCase();

  const [symbol, setSymbol] = useState(urlSymbol || "NEPSE INDEX");

  const [symbolName, setSymbolName] = useState("NEPSE Index");

  const [kind, setKind] = useState<"index" | "stock">("index");

  const [resolution, setResolution] = useState<Resolution>("1D");

  /* ADJ is the chart default on every open/refresh. Stored layout may only

     keep the session choice after the user taps the bottom toggle. */

  const [adjustMode, setAdjustMode] = useState<"adj" | "unadj">("adj");

  const [chartType, setChartType] = useState<ChartType>("candles");

  const [chartTypeVersion, setChartTypeVersion] = useState(0);

  const [theme] = useState<"dark" | "light">("light");

  const [expanded, setExpanded] = useState(fill);

  const [bars, setBars] = useState<Bar[]>([]);

  /* Daily bars are drawn on a continuous trading-bar scale (see

     ordinalTime above). This ref is the mapping keyed by real bar time;

     replay keeps the same full-series mapping so its bars stay put. */

  const ordinalByTimeRef = useRef<Map<number, number> | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "empty" | "error">("loading");

  const [note, setNote] = useState("");

  /* Market overview + data-status summary from /api/chart/market-overview.

     null fields stay null (UI shows "-"); nothing is estimated. */

  const [overview, setOverview] = useState<{

    marketStatus: string; dataKind: string; latestDate: string | null;

    index: { close: number | null; prevClose: number | null; change: number | null; changePct: number | null; date: string } | null;

    symbolBar: { close: number | null; prevClose: number | null; change: number | null; changePct: number | null; date: string; volume: number | null; turnover: number | null; source: string | null } | null;

    totalVolume: number | null; totalTurnover: number | null; turnoverSymbols: number;

    dataStatus: { source: string; valid: number; invalid: number; duplicatesRemoved: number };

  } | null>(null);

  const [loadedAt, setLoadedAt] = useState<number | null>(null);

  const [marketOpen, setMarketOpen] = useState(false);

  const [indicators, setIndicators] = useState<IndicatorInstance[]>(defaultCleanIndicators());

  const [drawings, setDrawings] = useState<Drawing[]>([]);

  const [compare, setCompare] = useState<string[]>([]);

  const [compareBars, setCompareBars] = useState<Record<string, Bar[]>>({});

  const [openMenu, setOpenMenu] = useState<"tf" | "type" | "ind" | "draw" | "settings" | null>(null);

  const [searchOpen, setSearchOpen] = useState<null | "symbol" | "compare">(null);

  // ── mobile full-screen chart layout ──

  // isMobileView defined below

  const [mobileExpanded, setMobileExpanded] = useState(false);

  const [mobileToolsOpen, setMobileToolsOpen] = useState(true);

  /* Mobile left tool panels: drag handle (⤢) moves them. Null = default

     spot (left edge). Web/desktop panels stay fixed. */

  const [toolsPos, setToolsPos] = useState<{ x: number; y: number } | null>(null);

  const [mobileBarPos, setMobileBarPos] = useState<{ x: number; y: number } | null>(null);

  const [rightPanelPos, setRightPanelPos] = useState<{ x: number; y: number } | null>(null);

  /* Desktop left drawing panel: visible by default like desktop TradingView;

     the small arrow hides it fully, and tapping the arrow brings it back. */

  const [leftToolsOpen, setLeftToolsOpen] = useState(true);

  const [drawHint, setDrawHint] = useState(false);

  const [tfOpen, setTfOpen] = useState(false);

  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

  const wrapHolderRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState("");

  const [results, setResults] = useState<Array<{ symbol: string; description: string; type: string; sector?: string | null }>>([]);

  const [indQuery, setIndQuery] = useState("");

  const [hover, setHover] = useState<Bar | null>(null);

  // Visible-range buttons + Smart Signals eye + touch crosshair (UI only).

  const [rangeKey, setRangeKey] = useState<RangeKey>("6M");

  const [signalsVisible, setSignalsVisible] = useState(true);

  const rangeKeyRef = useRef<RangeKey>("6M");

  rangeKeyRef.current = rangeKey;

  const crossTouchRef = useRef<{ timer: number; active: boolean }>({ timer: 0, active: false });

  const hoverBarRef = useRef<Bar | null>(null);

  const [tool, setTool] = useState<string | null>(null);

  const [interact, setInteract] = useState(false);

  const holderHeight = expanded ? 620 : 150;

  const [isMobile, setIsMobile] = useState(false);

  const isMobileView = fill && isMobile;

  useEffect(() => {

    const mq = window.matchMedia("(max-width: 767px)");

    const apply = () => setIsMobile(mq.matches);

    apply();

    mq.addEventListener("change", apply);

    return () => mq.removeEventListener("change", apply);

  }, []);

  const [pendingPoint, setPendingPoint] = useState<Point | null>(null);

  // mirrors are synced right after their state declarations below

  const [settingsFor, setSettingsFor] = useState<IndicatorInstance | null>(null);

  const [showVolume, setShowVolume] = useState(true);

  const [refreshNonce, setRefreshNonce] = useState(0);

  const [toolVariant, setToolVariant] = useState<string | null>(null);

  const [magnet, setMagnet] = useState(false);

  const [stayMode, setStayMode] = useState(false);

  const [drawLocked, setDrawLocked] = useState(false);

  const [drawingsHidden, setDrawingsHidden] = useState(false);

  const [selectedDrawing, setSelectedDrawing] = useState<string | null>(null);

  const [flyout, setFlyout] = useState<string | null>(null);

  const [compareScale, setCompareScale] = useState<"pct" | "same">("pct");

  const [scaleMode, setScaleMode] = useState<"normal" | "log" | "percent">("normal");

  const [scaleInverted, setScaleInverted] = useState(false);

  const [tfFavorites, setTfFavorites] = useState<Resolution[]>([]);

  const [rightPanel, setRightPanel] = useState(false);

  const [panelTab, setPanelTab] = useState<"data" | "details" | "signals" | "objects" | "alerts">("data");

  const [bottomOpen, setBottomOpen] = useState(false);

  const [bottomTab, setBottomTab] = useState<"ohlc" | "indicators" | "signals" | "alerts" | "data">("ohlc");

  const [favIndicators, setFavIndicators] = useState<string[]>([]);

  const [savedLayouts, setSavedLayouts] = useState<Array<{ name: string; state: SavedState }>>([]);

  const [layoutName, setLayoutName] = useState("");

  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);

  const [watchlist, setWatchlist] = useState<string[]>([]);

  const [watchPrices, setWatchPrices] = useState<Record<string, { close: number | null; chg: number | null }>>({});

  const [alerts, setAlerts] = useState<Array<{ id: string; symbol: string; price: number; cond: string; msg: string }>>([]);

  const [alertPrice, setAlertPrice] = useState("");

  const [scaleMenuOpen, setScaleMenuOpen] = useState(false);

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; price: number | null; time: number | null; drawingId?: string | null } | null>(null);

  const [replayOn, setReplayOn] = useState(false);

  const replayOnRef = useRef(false);

  const lastTailSigRef = useRef<string>("");

  const [replayIdx, setReplayIdx] = useState(-1);

  const [countdown, setCountdown] = useState<string>("—");

  const [textDraft, setTextDraft] = useState<{ x: number; y: number; point: Point } | null>(null);

  const [textValue, setTextValue] = useState("");

  const [barCount, setBarCount] = useState("");

  const dragRef = useRef<{ id: string; handle: number; moved: boolean; grab?: Point } | null>(null);

  const [drawPreview, setDrawPreview] = useState<Point | null>(null);

  const drawPreviewRef = useRef<Point | null>(null);

  const pendingRef = useRef<Point | null>(null);

  const mouseClientRef = useRef<{ x: number; y: number } | null>(null);

  const changeCursorRef = useRef(false);

  const hoverPointRef = useRef<Point | null>(null);

  const toolRef = useRef<string | null>(null);

  const [hoverPoint, setHoverPoint] = useState<Point | null>(null);

  const [hoverCursor, setHoverCursor] = useState("default");

  toolRef.current = tool;

  pendingRef.current = pendingPoint;

  hoverPointRef.current = hoverPointRef.current; // pointermove owns this ref

  drawPreviewRef.current = drawPreviewRef.current;

  const brushRef = useRef<Point[] | null>(null);

  const dragOrigRef = useRef<Drawing | null>(null);

  const pinchRef = useRef<{ dist: number } | null>(null);

  const pointersRef = useRef(new Map<number, { x: number; y: number }>());

  const panRef = useRef<{ pointerId: number; startX: number; from: number; to: number; width: number } | null>(null);

  const lastEditRef = useRef<{ id: string; t: number } | null>(null);

  const clampingRef = useRef(false);

  const liveBarsRef = useRef<Bar[]>([]);

  const wrapRef = useRef<HTMLDivElement>(null);

  const holderRef = useRef<HTMLDivElement>(null);

  const overlayRef = useRef<SVGSVGElement>(null);

  const chartRef = useRef<IChartApi | null>(null);

  const seriesRef = useRef<Record<string, ISeriesApi<any>>>({});

  const barsRef = useRef<Bar[]>([]);

  const resolutionRef = useRef<Resolution>(resolution);

  const symbolRef = useRef<string>(symbol);

  const legendRef = useRef<HTMLDivElement>(null);

  const paneCounter = useRef(1);

  const lastFitKey = useRef("");

  const priceLines = useRef<Array<ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>>>([]);

  const rsiRefLines = useRef<Array<ReturnType<ISeriesApi<any>["createPriceLine"]>>>([]);

  const markersRef = useRef<{ detach: () => void } | null>(null);
  // Server-calculated Smart Signals (backend first). Keyed by
  // symbol|resolution|bars-length so stale data never draws.
  const serverSigsRef = useRef<{ key: string; sigs: Array<{ time: number; side: "BUY" | "SELL" }> } | null>(null);
  const renderIndicatorsRef = useRef<(() => void) | null>(null);

  // Symbol|resolution the current candle/volume series were built for.
  // On a switch the old series are removed and rebuilt fresh (the same
  // path as first load); reusing them left the plot blank because the
  // library kept the previous timeframe's time points.
  const seriesBuiltForRef = useRef("");

  const justRebuiltRef = useRef(false);

  /* Fit the visible range to the data just set. Call this right after
     setData: fitContent sizes both the price axis and the volume pane
     from the first bars, so the NEPSE index strip and the volume bars
     line up with the candles from the first frame. Without it the plot
     kept the previous timeframe's range and the first bars (often the
     tall volume ones) were scaled out of view. */
  const fitContentAfterData = useCallback(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          const ch = chartRef.current;
          if (!ch) return;
          const list = barsRef.current;
          const ts = ch.timeScale();
          if (!list.length) { ts.fitContent(); return; }
          // Same data already fitted by the fetch effect: do not fight it.
          const fitKey = `${symbolRef.current}|${resolutionRef.current}|${list.length}`;
          if (lastFitKey.current === fitKey) return;
          // Zoomed first view: last trading day for intraday, last ~120
          // bars for daily — candles and volume bars stay large and
          // readable (fitContent showing every bar made them tiny).
          const res: string = resolutionRef.current;
          let n: number;
          if (isIntradayRes(res as Resolution)) {
            const lastT = list[list.length - 1]?.t ?? 0;
            const nptDay = new Date((lastT + 20700) * 1000).toISOString().slice(0, 10);
            const dayBars = list.filter((b) => new Date((b.t + 20700) * 1000).toISOString().slice(0, 10) === nptDay).length;
            n = Math.max(1, Math.min(list.length, Math.min(150, dayBars || 150)));
          } else if (res === "1W") {
            n = Math.min(list.length, 104);
          } else if (res === "1M") {
            ts.fitContent(); return;
          } else {
            n = Math.max(1, Math.min(list.length, barsForTargetSpacing(holderRef.current?.clientWidth || 0, list.length)));
          }
          const to = (list.length - 1) + rightSpaceForWidth(holderRef.current?.clientWidth || 0);
          ts.setVisibleLogicalRange({ from: (to - n) as never, to: to as never });
        } catch { try { chartRef.current?.timeScale().fitContent(); } catch { /* view not ready */ } }
      });
    });
  }, []);

  /* ARTHAVED NEPSE – Smart Reversal trendline anchors (confirmed major swings).

     Rendered by drawOverlay as plain SVG lines; never a series or panel. */

  const reversalLinesRef = useRef<{

    support: { aTime: number; aPrice: number; bTime: number; bPrice: number } | null;

    resistance: { aTime: number; aPrice: number; bTime: number; bPrice: number } | null;

  }>({ support: null, resistance: null });

  const planPriceLines = useRef<Array<ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>>>([]);

  const past = useRef<Drawing[][]>([]);

  const future = useRef<Drawing[][]>([]);

  /* ── Trade-plan levels (entry / stop / T1–T3) drawn on the chart ── */

  useEffect(() => {

    const candles = seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

    for (const pl of planPriceLines.current) { try { candles?.removePriceLine(pl); } catch {} }

    planPriceLines.current = [];

    if (!candles || !planLevels?.length) return;

    if (planSymbol && symbol.toUpperCase() !== planSymbol.toUpperCase()) return;

    for (const lvl of planLevels) {

      try {

        planPriceLines.current.push(candles.createPriceLine({ price: lvl.price, color: lvl.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: lvl.title }));

      } catch {}

    }

  }, [planLevels, planSymbol, symbol, bars]);

  /* ── Escape closes every popup and cancels the active tool ── */

  useEffect(() => {

    const onKey = (e: KeyboardEvent) => {

      const tag = (e.target as HTMLElement)?.tagName;

      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.altKey && (e.key === "t" || e.key === "T")) { e.preventDefault(); setTool("trend"); setToolVariant(null); setPendingPoint(null); setFlyout(null); return; }

      if (e.altKey && (e.key === "h" || e.key === "H")) { e.preventDefault(); setTool("hline"); setToolVariant(null); setPendingPoint(null); setFlyout(null); return; }

      if (e.altKey && (e.key === "f" || e.key === "F")) { e.preventDefault(); setTool("fib"); setToolVariant(null); setPendingPoint(null); setFlyout(null); return; }

      if ((e.key === "Delete" || e.key === "Backspace") && selectedDrawing) {

        const selD = drawings.find((d) => d.id === selectedDrawing);

        if (selD && !drawLocked && !selD.locked) {

          e.preventDefault();

          past.current.push(drawings);

          future.current = [];

          setDrawings((ds) => ds.filter((d) => d.id !== selectedDrawing));

          setSelectedDrawing(null);

        }

        return;

      }

      if (e.key !== "Escape") return;

      setOpenMenu(null);

      setSearchOpen(null);

      setSettingsFor(null);

      setTool(null);

      pendingRef.current = null;

      drawPreviewRef.current = null;

      setPendingPoint(null);

      setDrawPreview(null);

      setFlyout(null);

      setCtxMenu(null);

      setScaleMenuOpen(false);

      setTextDraft(null);

      brushRef.current = null;

    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);

  }, [selectedDrawing, drawings, drawLocked]);

  /* ── persisted layout ── */

  useEffect(() => {

    try {

      const raw = localStorage.getItem(STORAGE_KEY);

      if (!raw) return;

      const s = JSON.parse(raw) as SavedState;

      /* RULE: the chart default symbol is always NEPSE INDEX. A plain

         /chart open (no ?symbol= in URL) must never restore a saved stock

         (e.g. NABIL) from localStorage — only an explicit ?symbol= or a

         user search/watchlist pick may change the symbol. */

      if (!urlSymbol) setSymbol("NEPSE INDEX");

      /* Daily-first: a saved intraday resolution (e.g. 15m with only a

         few minutes of today) must not reopen an almost-empty chart.

         Only a saved daily resolution is honoured. */

      if (s.resolution && !isIntradayRes(s.resolution)) setResolution(s.resolution);

      if (s.chartType) setChartType(s.chartType);

      // Theme is fixed to the normal white NEPSE-style chart. A saved dark

      // layout from older versions must not bring the dark chart back.

      if (s.theme) { /* ignored on purpose */ }

      /* Restore saved indicators once. A saved empty list means the user

         removed everything on purpose only if they saved after removing;

         the clean default (Smart BUY/SELL) is restored instead so the

         chart never opens with indicators missing by accident. */

      /* Clean default on every open: candles + volume + Smart BUY/SELL

         only. Old saved indicator sets are NOT restored. */

      setIndicators(defaultCleanIndicators());

      if (Array.isArray(s.drawings)) setDrawings(s.drawings);

      if (Array.isArray(s.compare)) setCompare(s.compare);

      if (s.compareScale === "same" || s.compareScale === "pct") setCompareScale(s.compareScale);

      if (s.scaleMode === "normal" || s.scaleMode === "log" || s.scaleMode === "percent") setScaleMode(s.scaleMode);

      if (typeof s.inverted === "boolean") setScaleInverted(s.inverted);

      if (Array.isArray(s.tfFavorites)) setTfFavorites(s.tfFavorites.filter((r) => TIMEFRAMES.some((t) => t.key === r)) as Resolution[]);

      if (Array.isArray((s as SavedState & { favIndicators?: unknown }).favIndicators)) setFavIndicators(((s as SavedState & { favIndicators?: string[] }).favIndicators ?? []).filter((k) => typeof k === "string" && CATALOG.some((c) => c.key === k)));

      if (Array.isArray((s as SavedState & { savedLayouts?: unknown }).savedLayouts)) setSavedLayouts(((s as SavedState & { savedLayouts?: Array<{ name: string; state: SavedState }> }).savedLayouts ?? []).filter((l) => l && typeof l.name === "string" && l.state));

      /* RULE: chart always starts in ADJ. Do not restore adjustMode from a

         saved layout; refresh and new chart open reset to ADJ. */

      setAdjustMode("adj");

    } catch {

      /* ignore a broken layout */

    }

  }, []);

  /* Refresh re-centers like a fresh open (default range per timeframe).

      Runs on refreshNonce bumps only. */

  useEffect(() => {

    if (!refreshNonce) return;

    const ch = chartRef.current;

    const list = barsRef.current;

    if (!ch || !list.length) return;

    try {

const res = resolutionRef.current;

      const key = defaultRangeKeyForRes(res);

      if (key === "ALL") {

        ch.timeScale().fitContent();

      } else {

        const want = isIntradayRes(res) ? defaultBarsForRes(res, list.length) : key === "6M" && res === "1D" ? barsForTargetSpacing(holderRef.current?.clientWidth || 0, list.length) : Math.min(list.length, RANGE_BARS[key]);

        const n = Math.max(1, Math.min(list.length, want));

const to = (list.length - 1) + rightSpaceForWidth(holderRef.current?.clientWidth || 0);

        try { ch.timeScale().setVisibleLogicalRange({ from: (to - n) as never, to: to as never }); }

        catch { ch.timeScale().fitContent(); }

      }

    } catch { /* optional */ }

  }, [refreshNonce]);

  const saveTimerRef = useRef<number>(0);

  useEffect(() => {

    window.clearTimeout(saveTimerRef.current);

    saveTimerRef.current = window.setTimeout(() => {

      try {

        const state: SavedState = { symbol, resolution, chartType, theme, indicators, drawings, compare, compareScale, scaleMode, inverted: scaleInverted, tfFavorites, favIndicators, savedLayouts, adjustMode };

        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

      } catch { /* storage full/blocked: chart still works in-memory */ }

    }, 300);

  }, [symbol, resolution, chartType, theme, indicators, drawings, compare, compareScale, scaleMode, scaleInverted, tfFavorites, favIndicators, savedLayouts, adjustMode]);

  useEffect(() => {

    try {

      const raw = localStorage.getItem("axion-watchlist-v1");

      if (raw) { const w = JSON.parse(raw) as string[]; if (Array.isArray(w)) setWatchlist(w.filter((x) => typeof x === "string")); }

      const a = localStorage.getItem("axion-alerts-v1");

      if (a) { const list = JSON.parse(a) as typeof alerts; if (Array.isArray(list)) setAlerts(list); }

    } catch { /* ignore */ }

  }, []);

  useEffect(() => { try { localStorage.setItem("axion-watchlist-v1", JSON.stringify(watchlist)); } catch { /* ignore */ } }, [watchlist]);

  useEffect(() => { try { localStorage.setItem("axion-alerts-v1", JSON.stringify(alerts)); } catch { /* ignore */ } }, [alerts]);

  /* watchlist live prices: last daily close + change vs previous close, from the same history API */

  useEffect(() => {

    if (!watchlist.length) { setWatchPrices({}); return; }

    let dead = false;

    (async () => {

      const next: Record<string, { close: number | null; chg: number | null }> = {};

      for (const s of watchlist.slice(0, 40)) {

        if (s === symbol && bars.length) {

          const lastB = bars[bars.length - 1];

          const prevB = bars[bars.length - 2];

          next[s] = { close: lastB.c, chg: prevB && prevB.c ? ((lastB.c - prevB.c) / prevB.c) * 100 : null };

          continue;

        }

        try {

          const res = await fetch(`/api/chart/udf/history?symbol=${encodeURIComponent(s)}&resolution=1D&countback=3`, { cache: "no-store" });

          const j = await res.json();

          if (j.s === "ok" && j.c?.length) {

            const lastC = j.c[j.c.length - 1];

            const prevC = j.c.length > 1 ? j.c[j.c.length - 2] : null;

            next[s] = { close: lastC, chg: prevC ? ((lastC - prevC) / prevC) * 100 : null };

          } else next[s] = { close: null, chg: null };

        } catch { next[s] = { close: null, chg: null }; }

      }

      if (!dead) setWatchPrices(next);

    })();

    return () => { dead = true; };

  }, [watchlist, symbol, bars]);

  /* market open check (NPT 11:00-15:00 Mon-Fri weekdays, rough) */

  useEffect(() => {

    const check = () => {

      try {

        const npt = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kathmandu" }));

        const mins = npt.getHours() * 60 + npt.getMinutes();

        const day = npt.getDay();

        setMarketOpen(day >= 1 && day <= 5 && mins >= 660 && mins < 900);

      } catch { setMarketOpen(false); }

    };

    check();

    const id = window.setInterval(check, 60_000);

    return () => window.clearInterval(id);

  }, []);

  /* market overview + data status (stored bars only; null stays "-").

     Bound at script load together with the chart bars: start the request

     on the first render, retry twice on a slow first response, and keep

     the last good values instead of blanking the strip on a refresh.

     The NEPSE index numbers come from the same stored daily bars, so

     they bind on the same tick as the candles, not seconds later. */

  useEffect(() => {

    let dead = false;

    const loadOverview = async () => {

      let lastErr: unknown = null;

      for (let attempt = 0; attempt < 3 && !dead; attempt++) {

        try {

          const ctl = new AbortController();

          const timer = window.setTimeout(() => ctl.abort(), 12000);

          try {

            const res = await fetch(`/api/chart/market-overview?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store", signal: ctl.signal });

            if (!res.ok) throw new Error(`overview ${res.status}`);

            const j = await res.json();

            if (j && !j.error && (j.index || j.symbolBar)) { if (!dead) setOverview(j); return; }

          } finally { window.clearTimeout(timer); }

        } catch (e) { lastErr = e; }

        if (attempt < 2) await new Promise((r) => setTimeout(r, 600 + attempt * 900));

      }

      /* All attempts failed: keep the last good strip (if any) rather

         than blanking to "-"; only the first-ever load stays empty. */

      void lastErr;

    };

    void loadOverview();

    const onRefreshOv = () => { void loadOverview(); };

    window.addEventListener("axion-chart-refresh", onRefreshOv);

    return () => { dead = true; window.removeEventListener("axion-chart-refresh", onRefreshOv); };

  }, [symbol]);

  /* ── data ── */

  // One retry on a failed/slow fetch: a single dropped request must not

  // blank the chart until the user refreshes 4-5 times.

  const fetchJsonRetry = async (url: string, ms = 25000): Promise<any> => {

    let lastErr: unknown = null;

    for (let attempt = 0; attempt < 2; attempt++) {

      try {

        const ctl = new AbortController();

        const timer = window.setTimeout(() => ctl.abort(), ms);

        try {

          const res = await fetch(url, { cache: "no-store", signal: ctl.signal });

          return await res.json();

        } finally { window.clearTimeout(timer); }

      } catch (e) { lastErr = e; }

    }

    throw lastErr instanceof Error ? lastErr : new Error("Request failed");

  };

  useEffect(() => {

    let dead = false;

    const onRefresh = () => {

      // Instant: re-center on the latest bars exactly like a fresh open.

      lastTailSigRef.current = "";

      lastFitKey.current = "";

      setRefreshNonce((n) => n + 1);

    };

    window.addEventListener("axion-chart-refresh", onRefresh);

    const cleanupRefresh = () => window.removeEventListener("axion-chart-refresh", onRefresh);

    const cacheKey = `${symbol}|${resolution}|${adjustMode}`;

    const cached = readCachedBars(cacheKey);

    if (cached) { setBars(onlyRealBars(normalizeCachedBars(cached.bars), isIntradayRes(resolution))); setStatus("ready"); setLoadedAt(cached.savedAt); }

    else { setStatus((s) => (s === "ready" && barsRef.current.length ? s : "loading")); }

    setNote("");

    (async () => {

      try {

        const infoRes = await fetch(`/api/chart/udf/symbols?symbol=${encodeURIComponent(symbol)}`);

        const info = infoRes.ok ? await infoRes.json() : null;

        if (!dead && info?.description) setSymbolName(info.description);

        const isIdx = INDEX_NAMES.includes(symbol.toUpperCase()) || info?.type === "index";

        if (!dead) setKind(isIdx ? "index" : "stock");

        const json = await fetchJsonRetry(

          `/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&countback=${isIntradayRes(resolution) ? 1500 : 4000}&adjust=${adjustMode}`,

        );

        if (dead) return;

        if (json.s === "ok" && Array.isArray(json.t) && json.t.length) {

          const list: Bar[] = onlyRealBars(json.t.map((t: number, i: number) => ({

            t,

            o: json.o[i],

            h: json.h[i],

            l: json.l[i],

            c: json.c[i],

            v: json.v ? json.v[i] : 0,

          })), isIntradayRes(resolution));

          // Honest volume: when the source gives no volume (no_volume),

          // volume stays unknown. This client keeps v as a number for the

          // indicators, so unknown is marked with -1 and treated as

          // unknown everywhere volume is drawn or summed: the volume pane

          // is skipped, and OBV/MFI-style math sees v <= 0 as no volume.
          // Real volume is always > 0, so -1 can never be a real candle.

          const noVol = !!json.no_volume || !json.v;

          const withVol = noVol ? list.map((b) => ({ ...b, v: -1 })) : list;

          setBars(withVol);

          setStatus("ready");

          setLoadedAt(Date.now());

          saveCachedBars(cacheKey, withVol);

          /* fit once per new symbol/resolution only */

          lastFitKey.current = `${symbol}|${resolution}|${list.length}`;

          requestAnimationFrame(() => {

            const ch = chartRef.current;

            if (!ch) return;

            if (isIntradayRes(resolution)) {

// Small timeframe: the last trading day, or ~150 bars if fewer

              // (the axis is the continuous bar number, not real time).

              const lastT = list[list.length - 1]?.t ?? 0;

              const nptDay = new Date((lastT + 20700) * 1000).toISOString().slice(0, 10);

              const dayBars = list.filter((b) => new Date((b.t + 20700) * 1000).toISOString().slice(0, 10) === nptDay).length;

              const vis = Math.min(list.length, Math.max(1, Math.min(150, dayBars || 150)));

const toL = (list.length - 1) + rightSpaceForWidth(holderRef.current?.clientWidth || 0);

              try { ch.timeScale().setVisibleLogicalRange({ from: (toL - vis) as never, to: toL as never }); }

              catch { ch.timeScale().fitContent(); }

            } else {

/* Spec section 1: never fit-all on load. Show only the most recent

                  bars (1D ~120, 1W ~104, 1M all) with ~8 bars of space on

the right. History is reached by drag/scroll only. */

              {

                const key = defaultRangeKeyForRes(resolution);

                setRangeKey(key);

                if (key === "ALL") {

                  ch.timeScale().fitContent();

                } else {

                  const want = isIntradayRes(resolution) ? defaultBarsForRes(resolution, list.length) : resolution === "1W" ? Math.min(list.length, 104) : barsForTargetSpacing(holderRef.current?.clientWidth || 0, list.length);

                  const n = Math.max(1, Math.min(list.length, want));

const to = (list.length - 1) + rightSpaceForWidth(holderRef.current?.clientWidth || 0);

                  try { ch.timeScale().setVisibleLogicalRange({ from: (to - n) as never, to: to as never }); }

                  catch { ch.timeScale().fitContent(); }

                }

              }

            }

          });

          if (!json.v) setNote("The source gave no volume for these bars.");

        } else if (!cached) {

          setBars([]);

          setStatus("empty");

          setNote(json.errmsg ?? "No bars for this selection yet.");

        } else {

          setStatus("ready");

          setNote("Last loaded data shown.");

        }

      } catch (e) {

        if (!dead && !cached) {

          setBars([]);

          setStatus("error");

          setNote((e as Error).message);

        } else if (!dead) {

          setStatus("ready");

          setNote("Last loaded data shown.");

        }

      }

    })();

    return () => { dead = true; cleanupRefresh(); };

  }, [symbol, resolution, adjustMode]);

  /* Live refresh: while the market is open, refetch the tail every 5

     seconds on EVERY timeframe (daily and intraday) so today's candle and

     intraday bars keep moving fast. Outside a real session there is no

     poll at all. View, drawings and selection stay untouched. */

  useEffect(() => {

    if (status !== "ready") return;

    let dead = false;

    const id = window.setInterval(async () => {

      if (!marketOpen) return;

      try {

        const json = await fetchJsonRetry(

                    `/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&countback=${isIntradayRes(resolution) ? 1500 : 4000}&adjust=${adjustMode}&_t=${Date.now()}`,

        );

        if (dead || json.s !== "ok") return;

                  const list: Bar[] = onlyRealBars(json.t.map((t: number, i: number) => ({ t, o: json.o[i], h: json.h[i], l: json.l[i], c: json.c[i], v: json.v ? json.v[i] : 0 })), isIntradayRes(resolution));

        const noVol = !!json.no_volume || !json.v;

        const listV = noVol ? list.map((b) => ({ ...b, v: -1 })) : list;

        setBars((prev) => {

          const last = prev[prev.length - 1];

          const tail = last ? listV.filter((b) => b.t > last.t) : listV;

          const head = last ? listV.find((b) => b.t === last.t) : undefined;

          if (!tail.length && (!head || (head.o === last.o && head.h === last.h && head.l === last.l && head.c === last.c && head.v === last.v))) return prev;

          const merged = head ? [...prev.slice(0, -1), head, ...tail] : [...prev, ...tail];

          const clean = onlyValidBars(onlyRealBars(merged, isIntradayRes(resolution))).slice(-5000);

          saveCachedBars(`${symbol}|${resolution}|${adjustMode}`, clean);

          return clean;

        });

      } catch { /* next tick retries */ }

    }, 5000);

    return () => { dead = true; window.clearInterval(id); };

  }, [symbol, resolution, status, marketOpen]);

  /* ── compare series data ── */

  useEffect(() => {

    let dead = false;

    (async () => {

      const next: Record<string, Bar[]> = {};

      for (const s of compare) {

        try {

          const res = await fetch(`/api/chart/udf/history?symbol=${encodeURIComponent(s)}&resolution=${resolution}&countback=${isIntradayRes(resolution) ? 1500 : 4000}`);

          const json = await res.json();

          if (json.s === "ok") {

            next[s] = onlyRealBars(json.t.map((t: number, i: number) => ({ t, o: json.o[i], h: json.h[i], l: json.l[i], c: json.c[i], v: json.v ? json.v[i] : (json.no_volume ? -1 : 0) })), isIntradayRes(resolution));

          }

        } catch {

          /* leave this compare line out */

        }

      }

      if (!dead) setCompareBars(next);

    })();

    return () => { dead = true; };

  }, [compare, resolution]);

  /* The chart always matches its holder box: a ResizeObserver follows

     window resizes, panel changes and expand/collapse, and the chart is

     removed with the observer on unmount (no leaks, no overflow). */

  useEffect(() => {

    const el = holderRef.current;

    if (!el) return;

    const fit = () => {

      const chart = chartRef.current;

      if (!chart) return;

      const w = el.clientWidth, h = el.clientHeight;

      if (w > 0 && h > 0 && (el.dataset.cw !== String(w) || el.dataset.ch !== String(h))) {

        el.dataset.cw = String(w); el.dataset.ch = String(h);

        chart.resize(w, h);

        drawOverlay();

      }

      /* The holder grows after mount (page layout settles: 150px -> full

         height), but the library's own ResizeObserver does not always

         notice it, so the drawing buffer stays 300x150 while the holder

         is far taller. Resize when the buffer is clearly smaller than

         the holder, regardless of the dataset cache. */

      const pane = el.querySelector("canvas") as HTMLCanvasElement | null;

      if (pane && h >= 300 && Math.abs(pane.height - h) > 4) {

        try { chart.resize(w, h); } catch { /* chart gone */ }

      }

    };

    fit();

    const id = window.setTimeout(fit, 60);

    const id2 = window.setTimeout(fit, 400);

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;

    ro?.observe(el);

    return () => { window.clearTimeout(id); window.clearTimeout(id2); ro?.disconnect(); };

  }, [expanded, holderHeight, theme]);

  /* ── chart create ── */

  useEffect(() => {

    if (!holderRef.current) return;

    const dark = theme === "dark";

    /* Seed the buffer from the holder box so the first frame is already

       the right size (autoSize read 150px while the layout settled). */

    const seedW = holderRef.current.clientWidth || 1;

    const seedH = holderRef.current.clientHeight || 150;

    const chart = createChart(holderRef.current, {

      width: seedW,

      height: seedH,

      autoSize: false,

      /* Hide the TradingView attribution logo: the attribution link text

         stays in the holder DOM (see below), only the logo is turned off. */

            layout: {

        attributionLogo: false,

        background: { type: ColorType.Solid, color: dark ? "#131F32" : "#FFFFFF" },

        textColor: dark ? "#A5B4C8" : "#374151",

        fontSize: 11,

        fontFamily: "'Space Grotesk', 'Inter', system-ui, sans-serif",

      },

      grid: {

        vertLines: { color: dark ? "rgba(148,163,184,0.08)" : "rgba(148,163,184,0.16)" },

        horzLines: { color: dark ? "rgba(148,163,184,0.08)" : "rgba(148,163,184,0.16)" },

      },

      crosshair: {

        mode: CrosshairMode.Normal,

        vertLine: { color: "rgba(212,175,55,0.55)", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#d4af37" },

        horzLine: { color: "rgba(212,175,55,0.55)", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#d4af37" },

      },

      handleScroll: { pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false,

        mouseWheel: true },

      handleScale: { axisPressedMouseMove: true, axisDoubleClickReset: true,

        mouseWheel: true, pinch: true },

      kineticScroll: { mouse: true, touch: true },

      // Price axis auto-fits to visible bars (library normal mode); margins ~8%.

rightPriceScale: { borderColor: dark ? "#26364A" : "#E5EAF0", scaleMargins: { top: 0.06, bottom: 0.08 } },

      timeScale: {

        borderColor: dark ? "#26364A" : "#E5EAF0",

        // Ordinal axis is a synthetic date-scale for every resolution, so

        // the time part is never shown on the axis itself; real times are

        // shown by tickMarkFormatter / timeFormatter below.

        timeVisible: false,

        secondsVisible: false,

rightOffset: 2,

        minBarSpacing: 1,

        maxBarSpacing: 60,

        barSpacing: Math.max(6, ((typeof window !== "undefined" ? holderRef.current?.clientWidth || 0 : 0) || 2080) * 0.0082),

tickMarkFormatter: (t: any, tickType: any) => {

          // Axis labels come from the real bar at this ordinal position.

          const idx = ordinalIndex(t as Time);

          const arr = barsRef.current;

          const bar = arr[idx];

          if (!bar) return "";

          const intradayNow = isIntradayRes(resolutionRef.current);

          if (intradayNow) {

            const npt = new Date((bar.t + 20700) * 1000);

            const hh = String(npt.getUTCHours()).padStart(2, "0");

            const mm = String(npt.getUTCMinutes()).padStart(2, "0");

            const dd = String(npt.getUTCDate()).padStart(2, "0");

            const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][npt.getUTCMonth()];

            return `${dd} ${mon} ${hh}:${mm}`;

          }

          const npt = new Date(bar.t * 1000);

          const dd = String(npt.getUTCDate()).padStart(2, "0");

          const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][npt.getUTCMonth()];

          // One BS month label per month at normal zoom (tick types 0/1 =

          // year/month boundaries). Far zoomed in, day labels return.

          let spacingNow = 0;

          try { const rNow = chartRef.current?.timeScale().getVisibleLogicalRange(); const wNow = holderRef.current?.clientWidth || 0; if (rNow && wNow) spacingNow = wNow / Math.max(1, (rNow.to - rNow.from)); } catch { /* not ready */ }

          if (spacingNow >= 50) return `${dd} ${mon}`;

          if (tickType === 0 || tickType === 1) { const bs = bsYmOfAd(bar.t * 1000); return tickType === 0 ? String(bs.y) : BS_MONTH_NAMES[bs.m]; }

          return "";

        },

      },

      localization: {

        priceFormatter: (p: number) => p.toLocaleString("en-IN", { maximumFractionDigits: 2 }),

                timeFormatter: (t: any) => {

          const bar = barsRef.current[ordinalIndex(t as Time)];

          if (!bar) return "";

          if (!isIntradayRes(resolutionRef.current)) {

            const sec = bar.t;

            const npt = new Date(sec * 1000);

            const dd = String(npt.getUTCDate()).padStart(2, "0");

            const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][npt.getUTCMonth()];

            return `${dd} ${mon} ${npt.getUTCFullYear()}`;

          }

          const npt = new Date((bar.t + 20700) * 1000);

          const hh = String(npt.getUTCHours()).padStart(2, "0");

          const mm = String(npt.getUTCMinutes()).padStart(2, "0");

          const dd = String(npt.getUTCDate()).padStart(2, "0");

          const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][npt.getUTCMonth()];

          const yy = npt.getUTCFullYear();

          return `${dd} ${mon} ${yy} ${hh}:${mm}`;

        },

      },

    });

    chartRef.current = chart;

    /* One defensive resize in case the holder changed size between

       creation and first paint (layout settling, panel changes). */

    requestAnimationFrame(() => {

      const el = holderRef.current;

      if (!el) return;

      const w = el.clientWidth, h = el.clientHeight;

      if (w > 0 && h > 0) { try { chart.resize(w, h); } catch { /* gone */ } }

    });

    /* a theme change rebuilds the chart, so old series handles are stale */

    seriesRef.current = {};

    paneCounter.current = 1;

    priceLines.current = [];

chart.panes()[0].setStretchFactor(holderRef.current && isPortraitPhoneWidth(holderRef.current.clientWidth) ? 87 : 17);

    /* Built-in flat candles only. No custom renderer, no effects. */

    const candles = chart.addSeries(CandlestickSeries, {

      upColor: CANDLE_UP, downColor: CANDLE_DOWN,

      wickUpColor: CANDLE_UP, wickDownColor: CANDLE_DOWN,

      borderUpColor: CANDLE_UP, borderDownColor: CANDLE_DOWN,

      priceLineColor: PRICE_LINE_COLOR,

      priceLineStyle: LineStyle.Dashed,

      priceLineWidth: 1,

      title: "",

      priceFormat: { type: "price", precision: 2, minMove: 0.01 },

    });

    seriesRef.current.candles = candles as never;

    chart.subscribeCrosshairMove((p) => {

      const toT = (time: Time) => {

        const bar = barsRef.current[ordinalIndex(time)];

        return bar ? bar.t : -1;

      };

      if (!p.time) {

        // Keep the nearest bar when the cursor is in the volume pane too:

        // fall back to the logical index under the cursor.

        try {

          const lg = p.logical;

          if (lg != null && Number.isFinite(lg)) {

            const idx = Math.round(lg as number);

            const arr = barsRef.current;

            if (idx >= 0 && idx < arr.length) { setHover(arr[idx]); drawOverlay(); return; }

          }

        } catch { /* ignore */ }

        setHover(null);

        drawOverlay();

        return;

      }

      let handled = false;

      try {

        const cd = seriesRef.current.candles ? (p.seriesData.get(seriesRef.current.candles) as { time: Time; open: number; high: number; low: number; close: number } | undefined) : undefined;

        if (cd) {

          const t = toT(cd.time);

          const bar = (() => { const arr = barsRef.current; let lo = 0, hi = arr.length - 1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid].t === t) return arr[mid]; if (arr[mid].t < t) lo = mid + 1; else hi = mid - 1; } return undefined; })();

          setHover(bar ?? { t, o: cd.open, h: cd.high, l: cd.low, c: cd.close, v: 0 });

          handled = true;

        }

      } catch { /* stale series */ }

      if (!handled) {

        try {

          const active = seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

          const ld = active ? (p.seriesData.get(active) as { time: Time; value: number } | undefined) : undefined;

          if (ld) {

            const t = toT(ld.time);

            const bar = (() => { const arr = barsRef.current; let lo = 0, hi = arr.length - 1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid].t === t) return arr[mid]; if (arr[mid].t < t) lo = mid + 1; else hi = mid - 1; } return undefined; })();

            setHover(bar ?? { t, o: ld.value, h: ld.value, l: ld.value, c: ld.value, v: 0 });

          } else {

            const idx2 = ordinalIndex(p.time);

            const arr2 = barsRef.current;

            setHover(idx2 >= 0 && idx2 < arr2.length ? arr2[idx2] : null);

          }

        } catch { setHover(null); }

      }

      if (!crossRafRef.current) { crossRafRef.current = requestAnimationFrame(() => { crossRafRef.current = 0; drawOverlay(); }); }

    });

    const redraw = () => drawOverlay();

    chart.timeScale().subscribeVisibleTimeRangeChange(redraw);

    return () => {

      chart.remove();

      chartRef.current = null;

      seriesRef.current = {};

      paneCounter.current = 1;

    };

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, [theme]);

  /* ── replay ── */

  /* Daily bars get a permanent 0,1,2,… position keyed by real time, so

     prepending older bars never shifts existing drawings or markers. */

  useLayoutEffect(() => {

    const map = new Map<number, number>();

    for (let i = 0; i < bars.length; i++) map.set(bars[i].t, i);

    ordinalByTimeRef.current = map;

    return undefined;

  }, [bars, resolution]);

  const displayBars = useMemo(() => {

    return bars;

  }, [bars]);

  const displayBarsForReplay = useMemo(() => {

    const src = liveBarsRef.current.length ? liveBarsRef.current : bars;

    if (!replayOn) return src;

    const end = Math.max(50, Math.min(replayIdx, src.length));

    return src.slice(0, end);

  }, [bars, replayOn, replayIdx]);

  /* ── price series + volume ── */

  const renderBarSeries = useCallback(() => {

    const chart = chartRef.current;

    if (!chart) return;

    /* Fast path: only the tail changed (same symbol/resolution/chartType,

       same bar count, first bar unchanged). Patch the last candle +

       volume with update() instead of rebuilding every series. View,

       drawings and indicators stay untouched. */

    if (!replayOnRef.current && chartType === "candles" && !compare.length && showVolume && seriesBuiltForRef.current === `${symbol}|${resolution}`) {

      const src = liveBarsRef.current.length ? liveBarsRef.current : barsRef.current;

      if (src.length && seriesRef.current.candles && seriesRef.current.volume) {

        const first = src[0];

        const lastB = src[src.length - 1];

        const sig = `${symbol}|${resolution}|${src.length}|${first?.t ?? 0}|${lastB?.t ?? 0}|${lastB?.c ?? 0}|${lastB?.v ?? 0}`;

        const prevSig = lastTailSigRef.current;

        // Fast path only when symbol/res/count/first/last all match the
        // previous tail signature. A timeframe switch must rebuild fully.
        if (prevSig && prevSig.split("|").slice(0, 5).join("|") === sig.split("|").slice(0, 5).join("|")) {

          try {

            const idx = ordinalByTimeRef.current?.get(lastB.t);

            if (idx != null) {

              if (!isValidOhlc(lastB)) throw new Error("bad tail bar");

              seriesRef.current.candles.update({ time: ordinalTime(idx), open: r2(lastB.o), high: r2(lastB.h), low: r2(lastB.l), close: r2(lastB.c) } as never);

            seriesRef.current.volume.update({ time: ordinalTime(idx), value: lastB.v, color: lastB.c >= lastB.o ? VOL_UP : VOL_DOWN } as never);

            }

            lastTailSigRef.current = sig;

            seriesBuiltForRef.current = `${symbol}|${resolution}`;

            drawOverlay();

            return;

          } catch { /* fall through to full rebuild */ }

        }

      }

    }

    const intraday = isIntradayRes(resolution);

    /* Keep the glass candle series: renderBarSeries usually re-adds the

       price series itself, but the glass series is created once above and

       only needs setData. Remove every other price series. */

    // Symbol/timeframe switch: the previous series still hold the old
    // timeframe's time points, and re-feeding them with new ordinal times
    // left the plot blank (the library's time scale did not rebuild).
    // Remove candle+volume and let the code below recreate them fresh,
    // exactly like the first load which always worked.
    const buildKey = `${symbol}|${resolution}`;
    const newDataReady = lastFitKey.current.startsWith(`${buildKey}|`);
    if (seriesBuiltForRef.current && seriesBuiltForRef.current !== buildKey && newDataReady) {
      seriesBuiltForRef.current = buildKey;
      try { markersRef.current?.detach(); } catch { /* old series gone */ }
      markersRef.current = null;
      for (const k of ["candles", "volume"]) {
        const old = seriesRef.current[k];
        if (old) { try { chart.removeSeries(old); } catch { /* stale */ } delete seriesRef.current[k]; }
      }
      lastTailSigRef.current = "";
      justRebuiltRef.current = true;
    }
    if (!seriesBuiltForRef.current) seriesBuiltForRef.current = buildKey;

    for (const key of ["bars", "line", "area", "baseline", "compare", ...Object.keys(seriesRef.current).filter((k) => k.startsWith("cmp-"))]) {

      const s = seriesRef.current[key];

      if (s) { chart.removeSeries(s); delete seriesRef.current[key]; }

    }

    if (!seriesRef.current.candles && (chartType === "candles" || chartType === "hollow" || chartType === "heikin")) {

      try {

        seriesRef.current.candles = chart.addSeries(CandlestickSeries, {

          upColor: CANDLE_UP, downColor: CANDLE_DOWN,

          wickUpColor: CANDLE_UP, wickDownColor: CANDLE_DOWN,

          borderUpColor: CANDLE_UP, borderDownColor: CANDLE_DOWN,

          priceLineColor: PRICE_LINE_COLOR,

          priceLineStyle: LineStyle.Dashed,

          priceLineWidth: 1,

          title: "",

          priceFormat: { type: "price", precision: 2, minMove: 0.01 },

        }) as never;

      } catch { /* chart gone */ }

    }

    // Replay is ordinal-indexed too (uniform spacing at every resolution),

    // so replay slices draw from the same continuous bar scale.

    const srcBars = displayBarsForReplay;

    const candleLike: Array<{ o: number; h: number; l: number; c: number; t: number }> = chartType === "heikin" ? heikinAshi(srcBars) : srcBars;

    const timeOf = (t: number, fallbackIndex?: number) => {

      const map = ordinalByTimeRef.current;

      const idx = map ? map.get(t) : undefined;

      return ordinalTime(idx ?? fallbackIndex ?? 0);

    };

    void intraday;

    const toBar = (b: { o: number; h: number; l: number; c: number; t: number }, i: number) => ({ time: timeOf(b.t, i), ...r2C(b.o, b.h, b.l, b.c) });

    /* One filtered source for candles AND volume so both series share

       the exact same ordinal times. Flat (O=H=L=C) rows with zero

       volume are fake (suspended/holiday fills): dropping them from

       BOTH series also removes the dot candles seen in old index data.

       Flat rows WITH real volume are real trades and stay. */

    // Flat bars (O=H=L=C) with no volume are fake fills on daily bars
    // (suspended/holiday rows) and stay dropped there. Intraday flat bars
    // are real session minutes where the price simply did not change;
    // dropping them (72% of 1m bars) leaves gaps and an empty-looking
    // chart, so intraday keeps them. Nothing is invented either way.
    const drawBars = srcBars.filter((b) => isValidOhlc(b) && (intraday || !(b.o === b.h && b.h === b.l && b.l === b.c && !(b.v > 0))));

    void intraday;

    if (chartType === "bars") {

      if (!seriesRef.current.bars) {

        seriesRef.current.bars = chart.addSeries(BarSeries, {

          upColor: CANDLE_UP, downColor: CANDLE_DOWN,

          thinBars: false,

        });

      }

      if (drawBars.length) { try { seriesRef.current.bars.setData(drawBars.map(toBar)); } catch { /* switch in progress */ } }

    } else if (chartType === "candles" || chartType === "hollow" || chartType === "heikin") {

      const hollow = chartType === "hollow";

      const flatData = (chartType === "heikin" ? heikinAshi(drawBars) : drawBars).map((b, i) => { const v = r2C(b.o, b.h, b.l, b.c); return {

        time: timeOf(b.t, i) as never,

        open: v.open, high: v.high, low: v.low, close: v.close,

      }; });

      if (hollow) {

        type HollowCandleSeries = ISeriesApi<"Candlestick"> & { applyOptions(o: any): void };

        const s = seriesRef.current.candles as HollowCandleSeries;

        s.applyOptions({ upColor: "rgba(255,255,255,0)", downColor: CANDLE_DOWN, borderUpColor: CANDLE_UP, borderDownColor: CANDLE_DOWN, wickUpColor: CANDLE_UP, wickDownColor: CANDLE_DOWN });

      } else {

        type FlatSeries = ISeriesApi<"Candlestick"> & { applyOptions(o: any): void };

        (seriesRef.current.candles as FlatSeries).applyOptions({ upColor: CANDLE_UP, downColor: CANDLE_DOWN, borderUpColor: CANDLE_UP, borderDownColor: CANDLE_DOWN, wickUpColor: CANDLE_UP, wickDownColor: CANDLE_DOWN, priceLineColor: PRICE_LINE_COLOR, priceLineStyle: LineStyle.Dashed, priceLineWidth: 1 });

      }

      // Never feed an empty array: lightweight-charts throws while the
      // time scale is empty during a timeframe switch. Keep the previous
      // points until real bars for the new timeframe are ready.
      if (flatData.length) { try { seriesRef.current.candles?.setData(flatData as never); } catch { /* switch in progress */ } }

      // Fresh series after a switch start with an empty time scale; the
      // fetch effect's fit ran before the series existed. Re-fit in the
      // next frame so the new bars are actually in view.
      if (justRebuiltRef.current) {
        justRebuiltRef.current = false;
        // Fresh series just received their data above: fit the visible
        // range to it now (price + volume together), instead of keeping
        // the previous timeframe's range.
        fitContentAfterData();
        try { seriesRef.current.volume?.priceScale().applyOptions({ autoScale: true }); } catch { /* optional */ }
      }

    } else if (chartType === "baseline") {

      const firstClose = srcBars.length ? srcBars[0].c : 0;

      const base = chart.addSeries(BaselineSeries, {

        baseValue: { type: "price", price: firstClose },

        topFillColor1: CANDLE_UP + "55", topFillColor2: CANDLE_UP + "0A",

        bottomFillColor1: CANDLE_DOWN + "0A", bottomFillColor2: CANDLE_DOWN + "55",

        topLineColor: CANDLE_UP, bottomLineColor: CANDLE_DOWN, lineWidth: 2,

      });

      try { base.setData(safeLine(srcBars.map((b, i) => ({ time: timeOf(b.t, i), value: b.c })))); } catch { /* switch in progress */ }

      seriesRef.current.baseline = base;

    } else {

      if (chartType === "area") {

        const area = chart.addSeries(AreaSeries, { lineColor: "#2563EB", topColor: "#2563EB33", bottomColor: "#2563EB08", lineWidth: 2 });

        try { area.setData(safeLine(srcBars.map((b, i) => ({ time: timeOf(b.t, i), value: b.c })))); } catch { /* switch in progress */ }

        seriesRef.current.area = area;

      } else {

        const line = chart.addSeries(LineSeries, { color: "#2563EB", lineWidth: 2 });

        try { line.setData(safeLine(srcBars.map((b, i) => ({ time: timeOf(b.t, i), value: b.c })))); } catch { /* switch in progress */ }

        seriesRef.current.line = line;

      }

    }

    if (showVolume && drawBars.some((b) => b.v > 0)) {

      // Volume gets its OWN pane (index 1) so it zooms/hides independently

      // of the candle pane: drag the volume axis or the splitter between

      // the two panes to resize it.

      //

      // The series is created ONCE (like candles) and only re-fed data

      // after that. Removing/re-adding it every rebuild made the strip

      // flash out during pan/zoom.

      const volData = drawBars.filter((b) => finite(b.v) && b.v > 0).map((b, i) => ({ time: timeOf(b.t, i), value: b.v, color: b.c >= b.o ? VOL_UP : VOL_DOWN }));

      if ((seriesRef.current.volume as never) == null) {

        let volPane = 1;

        try {

if (chart.panes().length < 2) { const np = chart.addPane(); np.setStretchFactor(3); }

chart.panes()[0].setStretchFactor(holderRef.current && isPortraitPhoneWidth(holderRef.current.clientWidth) ? 87 : 17);

chart.panes()[1].setStretchFactor(holderRef.current && isPortraitPhoneWidth(holderRef.current.clientWidth) ? 13 : 3);

          volPane = 1;

        } catch { volPane = 0; }

        const vol = chart.addSeries(HistogramSeries, {

          priceLineVisible: false,

          lastValueVisible: true,

          priceFormat: { type: "volume" },

          // Volume gets its own hidden scale ("vol") in the volume pane.

          // Sharing the price scale made the first volume value drag the

          // whole axis; autoscale now fits the visible volume range from

          // the first bar, with 0 pinned at the pane bottom.

          priceScaleId: "vol",

          // Autoscale from the VISIBLE range only, not all history:
          // max over every bar made the recent volume bars tiny when a
          // few old/huge bars exist. The library calls this after a
          // pan/zoom, so it tracks what is on screen.
          autoscaleInfoProvider: (original?: any) => {
            const r = (original as any)?.() ?? null;
            if (!r?.priceRange) return r;
            const pr = r.priceRange;
            const visMax = Number(pr.maxValue);
            if (!Number.isFinite(visMax) || visMax <= 0) return r;
            return { priceRange: { minValue: 0, maxValue: visMax }, margins: { above: 4, below: 0 } };
          },

        }, volPane);

        if (volData.length) { try { vol.setData(volData); } catch { /* switch in progress */ } try { vol.priceScale().applyOptions({ autoScale: true }); } catch { /* optional */ } }

        seriesRef.current.volume = vol;

      } else {

        if (volData.length) { try { seriesRef.current.volume.setData(volData); } catch { /* switch in progress */ } try { seriesRef.current.volume.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.05, bottom: 0 } }); } catch { /* optional */ } }

      }

    } else if (seriesRef.current.volume) {

      // No volume bars in this view (e.g. pre-2016 index years): keep the

      // pane but clear the data so the empty strip never flashes stale bars.

      try { seriesRef.current.volume.setData([]); } catch { /* optional */ }

    }

    const compareColors = ["#38BDF8", "#A78BFA", "#06B6D4"];

    compare.slice(0, 3).forEach((sym, i) => {

      const cb = compareBars[sym];

      if (!cb || cb.length === 0) return;

      const sameScale = compareScale === "same";

      const ls = chart.addSeries(LineSeries, {

        color: compareColors[i],

        lineWidth: 1,

        ...(sameScale ? {} : { priceScaleId: `cmp${i}` }),

        priceLineVisible: false,

        lastValueVisible: false,

      });

      const mapBar = (b: Bar) => ({ time: timeOf(b.t), value: b.c });

      ls.setData(sameScale ? cb.filter((b) => ordinalByTimeRef.current?.has(b.t)).map(mapBar) : normalizePct(cb).filter((p) => ordinalByTimeRef.current?.has(p.time)).map((p) => ({ time: timeOf(p.time), value: p.value })));

      seriesRef.current[`cmp-${sym}`] = ls;

    });

    try {

      const tail = displayBarsForReplay[displayBarsForReplay.length - 1];

      const head = displayBarsForReplay[0];

      lastTailSigRef.current = `${symbol}|${resolution}|${displayBarsForReplay.length}|${head?.t ?? 0}|${tail?.t ?? 0}|${tail?.c ?? 0}|${tail?.v ?? 0}`;

    } catch { /* signature optional */ }

    drawOverlay();

      }, [displayBars, displayBarsForReplay, chartType, chartTypeVersion, showVolume, compare, compareBars, compareScale, theme, resolution]);

  /* ── indicator series ── */

  const renderIndicators = useCallback(() => {
    renderIndicatorsRef.current = renderIndicators;

    const chart = chartRef.current;

    if (!chart) return;

    const intraday = isIntradayRes(resolution);

    // drop old pivot price lines so they do not stack up

    const candles0 = seriesRef.current.candles;

    if (candles0 && priceLines.current) {

      for (const pl of priceLines.current) {

        try { candles0.removePriceLine(pl); } catch { /* series replaced */ }

      }

    }

    priceLines.current = [];

    // drop old RSI reference lines (30/50/70) so they do not stack

    for (const pl of rsiRefLines.current) {

      for (const s of Object.values(seriesRef.current)) {

        try { s.removePriceLine(pl); } catch { /* series replaced */ }

      }

    }

    rsiRefLines.current = [];

    // remove old indicator series

    for (const key of Object.keys(seriesRef.current)) {

      if (key.startsWith("ind-") || key === "vol-series") {

        chart.removeSeries(seriesRef.current[key]);

        delete seriesRef.current[key];

      }

    }

    // One shared indicator pane. Removed when no pane indicator is visible

    // or no series drew data, so an empty strip never stays on screen.

    // (Cleanup happens on symbol/resolution change below.)

    try {

      const wantPane = indicators.some((i) => i.visible && i.pane === "pane");

      // Pane 1 belongs to the main volume series; indicator panes live at

      // index 2+. Never remove pane 1 here or the volume strip vanishes.

if (wantPane && chart.panes().length < 3) { const np = chart.addPane(); np.setStretchFactor(1.5); }

      if (!wantPane && chart.panes().length > 2) chart.removePane(chart.panes().length - 1);

    } catch { /* panes optional */ }

    const add = (id: string, ind: IndicatorInstance | null, color: string, data: Pt[], style: "line" | "hist" = "line", paneArg = 0) => {

      if (!data.length) return;

      const ls = ind ? lsOf(ind) : LineStyle.Solid;

      const s = chart.addSeries(

        style === "hist" ? HistogramSeries : LineSeries,

        style === "hist"

          ? { color, priceLineVisible: false, lastValueVisible: true, priceLineColor: color }

          : { color, lineWidth: (ind?.width ?? 1) as any, lineStyle: ls, priceLineVisible: true, lastValueVisible: true, priceLineColor: color },

        paneArg,

      );

      s.setData(data.filter((p) => finite(p.value) && ordinalByTimeRef.current?.has(p.time)).map((p) => ({ time: ordinalTime(ordinalByTimeRef.current!.get(p.time)!), value: r2(p.value) })));

      seriesRef.current[`ind-${id}`] = s;

    };

    let pane = 2;

    const lsOf = (ind: IndicatorInstance): any => ind.lineStyle === "dashed" ? LineStyle.Dashed : ind.lineStyle === "dotted" ? LineStyle.Dotted : LineStyle.Solid;

    const renderBars = displayBarsForReplay;

    const origBars = bars;

    void intraday;

    for (const ind of indicators) {

      if (!ind.visible) continue;

      const isOverlay = ind.pane === "overlay";

      if (isOverlay) pane = 0;

      else pane = 1;

      const L = ind.length;

      const color = ind.color;

      switch (ind.key) {

        case "sma": add(ind.id, ind, color, sma(renderBars, L), "line", pane); break;

        case "ema": add(ind.id, ind, color, ema(renderBars, L), "line", pane); break;

        case "wma": add(ind.id, ind, color, wma(renderBars, L), "line", pane); break;

        case "hma": add(ind.id, ind, color, hma(renderBars, L), "line", pane); break;

        case "vwap": {

          // Session/day reset handled inside vwap(); index has no volume, so

          // fall back to a typical-price average that always draws.

          const v = vwap(renderBars);

          if (v.length) { add(ind.id, ind, color, v, "line", 0); break; }

          {

            let pv = 0, vol = 0, prevDay = "";

            const pts = renderBars.map((b) => { const day = new Date((b.t + 5.75 * 3600) * 1000).toISOString().slice(0, 10); if (day !== prevDay) { pv = 0; vol = 0; prevDay = day; } const tp = (b.h + b.l + b.c) / 3; pv += tp * (b.v || 1); vol += (b.v || 1); return { time: b.t, value: Math.round((pv / vol) * 100) / 100 }; });

            add(ind.id, ind, color, pts, "line", 0);

          }

          break;

        }

        case "supertrend": {

          const st = supertrend(renderBars, L, ind.mult ?? 3);

          add(`${ind.id}-up`, ind, CANDLE_UP, st.up, "line", 0);

          add(`${ind.id}-down`, ind, CANDLE_DOWN, st.down, "line", 0);

          break;

        }

        case "bb": {

          const bb = bollinger(renderBars, L, ind.mult ?? 2);

          add(`${ind.id}-u`, ind, color, bb.upper, "line", 0);

          add(`${ind.id}-b`, ind, "#64748B", bb.basis, "line", 0);

          add(`${ind.id}-l`, ind, color, bb.lower, "line", 0);

          break;

        }

        case "donchian": {

          const d = donchian(renderBars, L);

          add(`${ind.id}-u`, ind, color, d.upper, "line", 0);

          add(`${ind.id}-l`, ind, color, d.lower, "line", 0);

          break;

        }

        case "keltner": {

          const k = keltner(renderBars, L, ind.mult ?? 2);

          add(`${ind.id}-m`, ind, color, k.mid, "line", 0);

          add(`${ind.id}-u`, ind, color, k.upper, "line", 0);

          add(`${ind.id}-l`, ind, color, k.lower, "line", 0);

          break;

        }

        case "pivot": {

          const pv = pivotLevels(renderBars);

          const candles = seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

          if (pv && candles) {

            priceLines.current.push(

              candles.createPriceLine({ price: pv.p, color: "#F59E0B", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "P" }),

              candles.createPriceLine({ price: pv.r1, color: CANDLE_DOWN, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "R1" }),

              candles.createPriceLine({ price: pv.s1, color: CANDLE_UP, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "S1" }),

              candles.createPriceLine({ price: pv.r2, color: CANDLE_DOWN, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "R2" }),

              candles.createPriceLine({ price: pv.s2, color: CANDLE_UP, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "S2" }),

              candles.createPriceLine({ price: pv.r3, color: CANDLE_DOWN, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "R3" }),

              candles.createPriceLine({ price: pv.s3, color: CANDLE_UP, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "S3" }),

            );

          }

          break;

        }

        case "smartbuysell": {

          if (!signalsVisible) {

            try { markersRef.current?.detach(); } catch { /* old series gone */ }

            markersRef.current = null;

            reversalLinesRef.current = { support: null, resistance: null };

            break;

          }

          // ARTHAVED NEPSE – Smart Reversal BUY/SELL (same engine, renamed).

          // Visible output ONLY: BUY/SELL markers + support/resistance lines.

          // Bollinger/RSI/StochRSI/TMA/DMA/Supertrend/ADX/ATR are internal.

          const priceSer = seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

          try { markersRef.current?.detach(); } catch { /* old series gone */ }

          markersRef.current = null;

          if (priceSer) {

            // Server calculation first (/api/chart/smart-signals).
            // Client calculation runs only until the server answer
            // arrives (state in serverSigsRef), then takes over.
            let sigs = earlyBuySellSignals(renderBars);
            const ssKey = `${symbol}|${resolution}|${renderBars.length}`;
            const cached = serverSigsRef.current;
            if (cached && cached.key === ssKey && cached.sigs.length) {
              const idxByTime = new Map(renderBars.map((b, i) => [b.t, i]));
              const fromServer = cached.sigs
                .filter((x) => idxByTime.has(x.time))
                .map((x) => ({ time: x.time, side: x.side, tier: "confirmed" as const, index: idxByTime.get(x.time)! }));
              if (fromServer.length) sigs = fromServer;
            }

// Declutter (UI only, same signals): text only when zoomed in

            // (bar spacing >= ~8px); nearby signals collapse to the latest.

            const ordered = sigs.filter((s) => ordinalByTimeRef.current?.has(s.time));

            const tsNow = chartRef.current?.timeScale();

            const visNow = tsNow?.getVisibleLogicalRange();

            const holderWNow = holderRef.current?.clientWidth || 0;

            const spacingNow = visNow && holderWNow ? holderWNow / Math.max(1, (visNow.to - visNow.from)) : 8;

            const zoomedIn = spacingNow >= 8;

            const kept: typeof ordered = [];

            for (const s of ordered) {

              const ord = ordinalByTimeRef.current!.get(s.time)!;

              const prev = kept[kept.length - 1];

              const prevOrd = prev ? ordinalByTimeRef.current!.get(prev.time)! : -999;

              // When labels would collide (bars closer than ~5px apart),

              // keep only the most recent (strongest = latest-ish rule).

              if (zoomedIn && prev && ord - prevOrd < 5) { kept[kept.length - 1] = s; continue; }

              kept.push(s);

            }

            const mk = kept.map((s) => ({

              time: ordinalTime(ordinalByTimeRef.current!.get(s.time)!),

              position: s.side === "BUY" ? ("belowBar" as const) : ("aboveBar" as const),

              shape: s.side === "BUY" ? ("arrowUp" as const) : ("arrowDown" as const),

              color: s.side === "BUY" ? "#00cc44" : "#e60000",

              text: zoomedIn ? s.side : "",

              size: zoomedIn ? 1 : 0.8,

            }));

            if (mk.length) markersRef.current = createSeriesMarkers(priceSer, mk);

            // Fetch the server calculation once per symbol/resolution/
            // bar-count. On arrival, store it and redraw from server data.
            if (!cached || cached.key !== ssKey) {
              void (async () => {
                try {
                  const res = await fetch(
                    `/api/chart/smart-signals?symbol=${encodeURIComponent(symbol)}&resolution=${encodeURIComponent(resolution)}&countback=4000`,
                    { cache: "no-store" },
                  );
                  if (!res.ok) return;
                  const j = (await res.json()) as { s?: string; signals?: Array<{ time: number; side: "BUY" | "SELL" }> };
                  if (j.s !== "ok" || !Array.isArray(j.signals)) return;
                  serverSigsRef.current = { key: ssKey, sigs: j.signals };
                  renderIndicatorsRef.current?.();
                } catch { /* client calculation stays */ }
              })();
            }

            // Trendlines/swings stay INTERNAL (trend evidence only). This

            // indicator draws BUY/SELL markers only.

            reversalLinesRef.current = { support: null, resistance: null };

          }

          break;

        }

        case "rsi": {

          const pts = rsi(renderBars, 14);

          add(ind.id, ind, color, pts, "line", pane);

          const rs = seriesRef.current[`ind-${ind.id}`] as ISeriesApi<any> | undefined;

          if (rs) {

            try { rs.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.1 } }); } catch { /* optional */ }

            try {

              rsiRefLines.current.push(

                rs.createPriceLine({ price: 70, color: "#DC2626", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "70" }),

                rs.createPriceLine({ price: 50, color: "#94A3B8", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "50" }),

                rs.createPriceLine({ price: 30, color: "#16A34A", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "30" }),

              );

            } catch { /* price lines optional */ }

          }

          break;

        }

        case "macd": {

          const m = macd(renderBars);

          add(`${ind.id}-m`, ind, color, m.macd, "line", pane);

          add(`${ind.id}-s`, ind, "#F59E0B", m.signal, "line", pane);

          add(`${ind.id}-h`, ind, "#64748B", m.hist, "hist", pane);

          break;

        }

        case "stoch": {

          const s = stochastic(renderBars, L, 3);

          add(`${ind.id}-k`, ind, color, s.k, "line", pane);

          add(`${ind.id}-d`, ind, "#F59E0B", s.d, "line", pane);

          break;

        }

        case "cci": add(ind.id, ind, color, cci(renderBars, L), "line", pane); break;

        case "roc": add(ind.id, ind, color, roc(renderBars, L), "line", pane); break;

        case "williams": add(ind.id, ind, color, williamsR(renderBars, L), "line", pane); break;

        case "ao": add(ind.id, ind, color, awesomeOscillator(renderBars), "hist", pane); break;

        case "trix": add(ind.id, ind, color, trix(renderBars, L), "line", pane); break;

        case "ppo": add(ind.id, ind, color, ppo(renderBars), "line", pane); break;

        case "obv": add(ind.id, ind, color, obv(renderBars), "line", pane); break;

        case "mfi": add(ind.id, ind, color, mfi(renderBars, L), "line", pane); break;

        case "cmf": add(ind.id, ind, color, cmf(renderBars, L), "hist", pane); break;

        case "ad": add(ind.id, ind, color, accumulationDistribution(renderBars), "line", pane); break;

        case "force": add(ind.id, ind, color, forceIndex(renderBars, L), "line", pane); break;

        case "volosc": add(ind.id, ind, color, volumeOscillator(renderBars), "hist", pane); break;

        case "atr": add(ind.id, ind, color, atr(renderBars, L), "line", pane); break;

        case "stdev": add(ind.id, ind, color, stdev(renderBars, L), "line", pane); break;

        case "hv": add(ind.id, ind, color, historicalVolatility(renderBars, L), "line", pane); break;

        case "ichimoku": {

          const ic = ichimoku(renderBars);

          add(`${ind.id}-ten`, ind, "#2563EB", ic.tenkan, "line", 0);

          add(`${ind.id}-kij`, ind, CANDLE_DOWN, ic.kijun, "line", 0);

          add(`${ind.id}-sa`, ind, CANDLE_UP, ic.senkouA, "line", 0);

          add(`${ind.id}-sb`, ind, "#F59E0B", ic.senkouB, "line", 0);

          add(`${ind.id}-chi`, ind, "#64748B", ic.chikou, "line", 0);

          break;

        }

        case "psar": add(ind.id, ind, color, psar(renderBars), "line", 0); break;

        case "adx": {

          const dx = adx(renderBars, L);

          add(`${ind.id}-adx`, ind, color, dx.adx, "line", pane);

          add(`${ind.id}-pdi`, ind, CANDLE_UP, dx.plusDi, "line", pane);

          add(`${ind.id}-mdi`, ind, CANDLE_DOWN, dx.minusDi, "line", pane);

          break;

        }

        case "aroon": {

          const ar = aroon(renderBars, L);

          add(`${ind.id}-up`, ind, CANDLE_UP, ar.up, "line", pane);

          add(`${ind.id}-dn`, ind, CANDLE_DOWN, ar.down, "line", pane);

          break;

        }

        case "uo": add(ind.id, ind, color, ultimateOscillator(renderBars), "line", pane); break;

        case "zigzag": add(ind.id, ind, color, zigzag(renderBars, 5), "line", 0); break;

        case "fractals": {

          const fr = fractals(renderBars);

          add(`${ind.id}-up`, ind, CANDLE_UP, fr.up, "line", 0);

          add(`${ind.id}-dn`, ind, CANDLE_DOWN, fr.down, "line", 0);

          break;

        }

        case "dema": add(ind.id, ind, color, dema(renderBars, L), "line", 0); break;

        case "tema": add(ind.id, ind, color, tema(renderBars, L), "line", 0); break;

        case "kama": add(ind.id, ind, color, kama(renderBars, L), "line", 0); break;

        case "vortex": { const vx = vortex(renderBars, L); add(`${ind.id}-p`, ind, color, vx.plus, "line", pane); add(`${ind.id}-m`, ind, CANDLE_DOWN, vx.minus, "line", pane); add(`${ind.id}-d`, ind, "#64748B", vx.diff, "hist", pane); break; }

        case "dpo": add(ind.id, ind, color, dpo(renderBars, L), "line", pane); break;

        case "stochrsi": add(ind.id, ind, color, stochRsi(renderBars, L), "line", pane); break;

        case "rvi": add(ind.id, ind, color, rvi(renderBars, L), "hist", pane); break;

        case "cmo": add(ind.id, ind, color, cmo(renderBars, L), "line", pane); break;

        case "tsi": add(ind.id, ind, color, tsi(renderBars), "line", pane); break;

        case "squeeze": add(ind.id, ind, color, squeezeMomentum(renderBars), "hist", pane); break;

        case "kvo": { const kv = kvo(renderBars); add(`${ind.id}-l`, ind, color, kv.line, "line", pane); add(`${ind.id}-s`, ind, "#F59E0B", kv.signal, "line", pane); add(`${ind.id}-h`, ind, "#64748B", kv.hist, "hist", pane); break; }

        case "eom": add(ind.id, ind, color, eom(renderBars, L), "line", pane); break;

        case "nvi": add(ind.id, ind, color, nvi(renderBars), "line", pane); break;

        case "elderray": { const er2 = elderRay(renderBars, L); add(`${ind.id}-b`, ind, CANDLE_UP, er2.bull, "line", pane); add(`${ind.id}-s`, ind, CANDLE_DOWN, er2.bear, "line", pane); break; }

        case "volma": {

          if (renderBars.some((b) => b.v > 0)) {

            const vma = sma(renderBars.map((b) => ({ ...b, c: b.v })), L);

            const vs = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: true }, pane);

            vs.setData(renderBars.map((b) => ({ time: ordinalTime(ordinalByTimeRef.current?.get(b.t) ?? 0), value: b.v, color: "#2563EB66" })));

            seriesRef.current[`ind-${ind.id}`] = vs;

            if (vma.length) {

              const vm = chart.addSeries(LineSeries, { color: ind.color, lineWidth: 1, lineStyle: lsOf(ind), priceLineVisible: true, lastValueVisible: true, priceLineColor: ind.color }, pane);

              vm.setData(vma.map((pp) => ({ time: ordinalTime(ordinalByTimeRef.current?.get(pp.time) ?? 0), value: pp.value })));

              seriesRef.current[`ind-${ind.id}-ma`] = vm;

            }

          }

          break;

        }

        case "volume": {

          if (renderBars.some((b) => b.v > 0)) {

            const volSeries = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: true }, pane);

            volSeries.setData(renderBars.map((b) => ({ time: ordinalTime(ordinalByTimeRef.current?.get(b.t) ?? 0), value: b.v, color: "#2563EB66" })));

            seriesRef.current[`ind-${ind.id}`] = volSeries;

          }

          break;

        }

        case "vwma": add(ind.id, ind, color, vwma(renderBars, L), "line", 0); break;

        case "alligator": { const al = alligator(renderBars); add(`${ind.id}-j`, ind, "#2563EB", al.jaw, "line", 0); add(`${ind.id}-t`, ind, CANDLE_DOWN, al.teeth, "line", 0); add(`${ind.id}-l`, ind, CANDLE_UP, al.lips, "line", 0); break; }

        case "momentum": add(ind.id, ind, color, momentum(renderBars, L), "hist", pane); break;

        case "dmi": { const dm = dmi(renderBars, L); add(`${ind.id}-p`, ind, CANDLE_UP, dm.plus, "line", pane); add(`${ind.id}-m`, ind, CANDLE_DOWN, dm.minus, "line", pane); add(`${ind.id}-x`, ind, "#64748B", dm.dx, "line", pane); break; }

        case "chaikin": add(ind.id, ind, color, chaikinOscillator(renderBars), "hist", pane); break;

        case "rvol": add(ind.id, ind, color, rvol(renderBars, L), "hist", pane); break;

        case "volprofile": {

          const rows = volumeProfile(renderBars);

          if (rows.length && renderBars.length) {

            const t0 = renderBars[0].t;

            const t1 = renderBars[renderBars.length - 1].t;

            for (const r of rows) {

              if (r.vol <= 0) continue;

              const pc = r.poc ? "#F59E0B" : "#2563EB";

              add(`${ind.id}-${r.lo}-${r.hi}`, ind, pc, [{ time: t0, value: r.lo }, { time: t1, value: r.lo }], "line", 0);

              add(`${ind.id}-t-${r.lo}-${r.hi}`, ind, pc, [{ time: t0, value: r.hi }, { time: t1, value: r.hi }], "line", 0);

            }

          }

          break;

        }

        case "chandelier": { const ch = chandelierExit(renderBars, L, ind.mult ?? 3); add(`${ind.id}-l`, ind, CANDLE_UP, ch.long, "line", 0); add(`${ind.id}-s`, ind, CANDLE_DOWN, ch.short, "line", 0); break; }

        case "bbwidth": add(ind.id, ind, color, bbWidth(renderBars, L, ind.mult ?? 2), "line", pane); break;

        case "cpr": {

          const cp = cprLevels(renderBars);

          const candles = seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

          if (cp && candles) {

            priceLines.current.push(

              candles.createPriceLine({ price: cp.p, color: "#F59E0B", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "CPR P" }),

              candles.createPriceLine({ price: cp.tc, color: CANDLE_DOWN, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "TC" }),

              candles.createPriceLine({ price: cp.bc, color: CANDLE_UP, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "BC" }),

            );

          }

          break;

        }

        case "camarilla": {

          const cm = camarillaLevels(renderBars);

          const candles = seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

          if (cm && candles) {

            priceLines.current.push(

              candles.createPriceLine({ price: cm.p, color: "#F59E0B", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "P" }),

              candles.createPriceLine({ price: cm.r1, color: CANDLE_DOWN, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "R1" }),

              candles.createPriceLine({ price: cm.s1, color: CANDLE_UP, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "S1" }),

              candles.createPriceLine({ price: cm.r2, color: CANDLE_DOWN, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "R2" }),

              candles.createPriceLine({ price: cm.s2, color: CANDLE_UP, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "S2" }),

              candles.createPriceLine({ price: cm.r3, color: CANDLE_DOWN, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "R3" }),

              candles.createPriceLine({ price: cm.s3, color: CANDLE_UP, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "S3" }),

            );

          }

          break;

        }

        case "prevday": {

          const lv = prevDayLevels(renderBars);

          add(`${ind.id}-h`, ind, CANDLE_DOWN, lv.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdh })), "line", 0);

          add(`${ind.id}-l`, ind, CANDLE_UP, lv.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdl })), "line", 0);

          break;

        }

        case "prevweek": {

          const lv = prevWeekLevels(renderBars);

          add(`${ind.id}-h`, ind, CANDLE_DOWN, lv.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdh })), "line", 0);

          add(`${ind.id}-l`, ind, CANDLE_UP, lv.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdl })), "line", 0);

          break;

        }

        case "swinghl": { const sw = fractals(renderBars); add(`${ind.id}-up`, ind, CANDLE_UP, sw.up, "line", 0); add(`${ind.id}-dn`, ind, CANDLE_DOWN, sw.down, "line", 0); break; }

        case "fibauto": {

          const candles = seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

          if (candles && renderBars.length >= 2) {

            const lastN = renderBars.slice(-250);

            const hi = Math.max(...lastN.map((b) => b.h));

            const lo = Math.min(...lastN.map((b) => b.l));

            for (const f of [0.236, 0.382, 0.5, 0.618, 0.786]) {

              priceLines.current.push(candles.createPriceLine({ price: Math.round((hi - (hi - lo) * f) * 100) / 100, color: "#F59E0B", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: `${(f * 100).toFixed(1)}%` }));

            }

          }

          break;

        }

        case "vwapbands": { const vb = vwapBands(renderBars, ind.mult ?? 1); add(`${ind.id}-v`, ind, color, vb.vwap, "line", 0); add(`${ind.id}-u`, ind, "#64748B", vb.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", vb.lower, "line", 0); break; }

        case "anchoredvwap": add(ind.id, ind, color, anchoredVwap(renderBars), "line", 0); break;

        case "linreg": { const lr = linRegChannel(renderBars, L, ind.mult ?? 2); add(`${ind.id}-m`, ind, color, lr.mid, "line", 0); add(`${ind.id}-u`, ind, "#64748B", lr.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", lr.lower, "line", 0); break; }

        case "mcginley": add(ind.id, ind, color, mcgInley(renderBars, L), "line", 0); break;

        case "volstop": { const vs = volatilityStop(renderBars, L, ind.mult ?? 3); add(`${ind.id}-l`, ind, CANDLE_UP, vs.long, "line", 0); add(`${ind.id}-s`, ind, CANDLE_DOWN, vs.short, "line", 0); break; }

        case "ttmsqueeze": add(ind.id, ind, color, ttmSqueeze(renderBars), "hist", pane); break;

        case "mktstruct": {

          const ms = marketStructure(renderBars);

          const byLabel: Record<string, Pt[]> = { HH: [], HL: [], LH: [], LL: [] };

          for (const m of ms) byLabel[m.label]?.push({ time: m.time, value: m.price });

          const cols: Record<string, string> = { HH: CANDLE_UP, HL: "#38BDF8", LH: "#F59E0B", LL: CANDLE_DOWN };

          for (const lab of Object.keys(byLabel)) add(`${ind.id}-${lab}`, ind, cols[lab], byLabel[lab], "line", 0);

          const br = structureBreaks(renderBars);

          const bos = br.filter((x) => x.kind === "BOS").map((x) => ({ time: x.time, value: x.price }));

          const choch = br.filter((x) => x.kind === "CHoCH").map((x) => ({ time: x.time, value: x.price }));

          if (bos.length) add(`${ind.id}-bos`, ind, "#A78BFA", bos, "hist", 0);

          if (choch.length) add(`${ind.id}-choch`, ind, "#EC4899", choch, "hist", 0);

          break;

        }

        case "candlesig": {

          const pats = candlePatterns(renderBars);

          const lastP = pats.slice(-40);

          if (lastP.length) add(ind.id, ind, "#F59E0B", lastP.map((x) => ({ time: x.time, value: x.price })), "hist", 0);

          break;

        }

        case "zlema": add(ind.id, ind, color, zlema(renderBars, L), "line", 0); break;

        case "alma": add(ind.id, ind, color, alma(renderBars, L), "line", 0); break;

        case "frama": add(ind.id, ind, color, frama(renderBars, L), "line", 0); break;

        case "vidya": add(ind.id, ind, color, vidya(renderBars, L), "line", 0); break;

        case "lsma": add(ind.id, ind, color, lsma(renderBars, L), "line", 0); break;

        case "tma": add(ind.id, ind, color, tma(renderBars, L), "line", 0); break;

        case "smma": add(ind.id, ind, color, smma(renderBars, L), "line", 0); break;

        case "rma": add(ind.id, ind, color, rma(renderBars, L), "line", 0); break;

        case "maribbon": { const cols = ["#2563EB", CANDLE_UP, "#F59E0B", CANDLE_DOWN, "#A855F7", "#64748B"]; maRibbon(renderBars).forEach((r, i) => add(`${ind.id}-${r.label}`, ind, cols[i % cols.length], r.pts, "line", 0)); break; }

        case "tii": add(ind.id, ind, color, tii(renderBars), "hist", pane); break;

        case "aroonosc": add(ind.id, ind, color, aroonOsc(renderBars, L), "hist", pane); break;

        case "stc": add(ind.id, ind, color, stc(renderBars), "line", pane); break;

        case "ttf": add(ind.id, ind, color, ttf(renderBars, L), "hist", pane); break;

        case "elderimpulse": add(ind.id, ind, color, elderImpulse(renderBars), "hist", pane); break;

        case "chandekroll": { const ck = chandeKroll(renderBars, L, ind.mult ?? 3); add(`${ind.id}-l`, ind, CANDLE_UP, ck.long, "line", 0); add(`${ind.id}-s`, ind, CANDLE_DOWN, ck.short, "line", 0); break; }

        case "gannhilo": add(ind.id, ind, color, gannHiLo(renderBars, L), "line", 0); break;

        case "ssl": { const sl = sslChannel(renderBars, L); add(`${ind.id}-h`, ind, "#2563EB", sl.high, "line", 0); add(`${ind.id}-l`, ind, CANDLE_DOWN, sl.low, "line", 0); break; }

        case "halftrend": add(ind.id, ind, color, halfTrend(renderBars, L), "line", 0); break;

        case "trendmagic": { const tm2 = trendMagic(renderBars); add(`${ind.id}-u`, ind, CANDLE_UP, tm2.up, "line", 0); add(`${ind.id}-d`, ind, CANDLE_DOWN, tm2.down, "line", 0); break; }

        case "supersmoother": add(ind.id, ind, color, superSmoother(renderBars, L), "line", 0); break;

        case "coral": add(ind.id, ind, color, coral(renderBars, L), "line", 0); break;

        case "smierg": add(ind.id, ind, color, smiErgodic(renderBars, L), "hist", pane); break;

        case "rangefilter": { const rf = rangeFilter(renderBars, L); add(`${ind.id}-f`, ind, color, rf.filter, "line", 0); add(`${ind.id}-u`, ind, "#64748B", rf.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", rf.lower, "line", 0); break; }

        case "qqe": { const qq = qqe(renderBars, L); add(`${ind.id}-q`, ind, color, qq.qqe, "line", pane); add(`${ind.id}-s`, ind, "#64748B", qq.signal, "line", pane); add(`${ind.id}-h`, ind, "#2563EB", qq.hist, "hist", pane); break; }

        case "most": add(ind.id, ind, color, mostStop(renderBars, L), "line", 0); break;

        case "vhf": add(ind.id, ind, color, vhf(renderBars, L), "hist", pane); break;

        case "connorsrsi": add(ind.id, ind, color, connorsRsi(renderBars), "line", pane); break;

        case "rmi": add(ind.id, ind, color, rmi(renderBars, L), "line", pane); break;

        case "fisher": add(ind.id, ind, color, fisherTransform(renderBars, L), "line", pane); break;

        case "stochmom": { const sm2 = smi(renderBars, L); add(`${ind.id}-k`, ind, color, sm2.k, "line", pane); add(`${ind.id}-d`, ind, "#64748B", sm2.d, "line", pane); break; }

        case "qstick": add(ind.id, ind, color, qstick(renderBars, L), "hist", pane); break;

        case "kst": { const kk = kst(renderBars); add(`${ind.id}-k`, ind, color, kk.line, "line", pane); add(`${ind.id}-s`, ind, "#64748B", kk.signal, "line", pane); break; }

        case "coppock": add(ind.id, ind, color, coppock(renderBars), "line", pane); break;

        case "pmo": add(ind.id, ind, color, pmo(renderBars, L), "line", pane); break;

        case "laguerre": add(ind.id, ind, color, laguerreRsi(renderBars), "line", pane); break;

        case "inertiax": add(ind.id, ind, color, inertia(renderBars, L), "line", pane); break;

        case "twiggsmom": add(ind.id, ind, color, twiggsMomentum(renderBars, L), "line", pane); break;

        case "chandeforecast": add(ind.id, ind, color, chandeForecast(renderBars, L), "hist", pane); break;

        case "bop": add(ind.id, ind, color, balanceOfPower(renderBars, L), "hist", pane); break;

        case "pvi": add(ind.id, ind, color, pvi(renderBars), "line", pane); break;

        case "vpt": add(ind.id, ind, color, vpt(renderBars), "line", pane); break;

        case "twiggsmf": add(ind.id, ind, color, twiggsMoneyFlow(renderBars), "line", pane); break;

        case "demandidx": add(ind.id, ind, color, demandIndex(renderBars), "line", pane); break;

        case "rvtime": add(ind.id, ind, color, rvolAtTime(renderBars, L), "hist", pane); break;

        case "udvol": add(ind.id, ind, color, upDownVolRatio(renderBars, L), "line", pane); break;

        case "vwosc": add(ind.id, ind, color, vwapOscillator(renderBars), "line", pane); break;

        case "intintensity": add(ind.id, ind, color, intradayIntensity(renderBars), "line", pane); break;

        case "volimb": { const im = volumeImbalances(renderBars); if (im.length) add(ind.id, ind, "#F59E0B", [{ time: renderBars[0].t, value: im[0].price }, { time: renderBars[renderBars.length - 1].t, value: im[0].price }], "line", 0); break; }

        case "choppiness": add(ind.id, ind, color, choppiness(renderBars, L), "line", pane); break;

        case "relvolidx": add(ind.id, ind, color, relVolIndex(renderBars, L), "line", pane); break;

        case "chaikinvol": add(ind.id, ind, color, chaikinVolatility(renderBars, L), "line", pane); break;

        case "ulcer": add(ind.id, ind, color, ulcerIndex(renderBars, L), "line", pane); break;

        case "massidx": add(ind.id, ind, color, massIndex(renderBars), "line", pane); break;

        case "hvperc": add(ind.id, ind, color, hvPercentile(renderBars, L), "line", pane); break;

        case "volquality": add(ind.id, ind, color, volQuality(renderBars, L), "line", pane); break;

        case "starc": { const sb = starcBands(renderBars, L); add(`${ind.id}-m`, ind, color, sb.mid, "line", 0); add(`${ind.id}-u`, ind, "#64748B", sb.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", sb.lower, "line", 0); break; }

        case "projbands": { const pb = projBands(renderBars, L); add(`${ind.id}-m`, ind, color, pb.mid, "line", 0); add(`${ind.id}-u`, ind, "#64748B", pb.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", pb.lower, "line", 0); break; }

        case "chaosbands": { const cb = chaosBands(renderBars, L); add(`${ind.id}-m`, ind, color, cb.mid, "line", 0); add(`${ind.id}-u`, ind, "#64748B", cb.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", cb.lower, "line", 0); break; }

        case "sebands": { const eb = seBands(renderBars, L); add(`${ind.id}-m`, ind, color, eb.mid, "line", 0); add(`${ind.id}-u`, ind, "#64748B", eb.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", eb.lower, "line", 0); break; }

        case "volratio": add(ind.id, ind, color, volRatio(renderBars, L), "line", pane); break;

        case "garklass": add(ind.id, ind, color, garmanKlass(renderBars, L), "line", pane); break;

        case "parkinson": add(ind.id, ind, color, parkinsonVol(renderBars, L), "line", pane); break;

        case "yangzhang": add(ind.id, ind, color, yangZhang(renderBars, L), "line", pane); break;

        case "donwidth": add(ind.id, ind, color, donchianWidth(renderBars, L), "line", pane); break;

        case "squeezepro": add(ind.id, ind, color, squeezePro(renderBars), "hist", pane); break;

        case "rangeexp": add(ind.id, ind, color, rangeExpansion(renderBars, L), "line", pane); break;

        case "hvcone": hvCone(renderBars).forEach((c5, i5) => add(`${ind.id}-${c5.label}`, ind, ["#2563EB", CANDLE_UP, "#F59E0B"][i5 % 3], c5.pts, "line", pane)); break;

        case "liquidsweep": { const ls = liquiditySweeps(renderBars); if (ls.length) add(`${ind.id}-t`, ind, CANDLE_DOWN, ls.filter((x) => x.kind === "top").map((x) => ({ time: x.time, value: x.price })), "hist", 0); if (ls.some((x) => x.kind === "bottom")) add(`${ind.id}-b`, ind, CANDLE_UP, ls.filter((x) => x.kind === "bottom").map((x) => ({ time: x.time, value: x.price })), "hist", 0); break; }

        case "eqhl": { const eq = equalHighLows(renderBars); add(`${ind.id}-h`, ind, CANDLE_DOWN, eq.highs, "line", 0); add(`${ind.id}-l2`, ind, CANDLE_UP, eq.lows, "line", 0); break; }

        case "fvg": { const fv = fairValueGaps(renderBars); for (const g of fv) { const c = g.bull ? "#22C55E88" : "#EF444488"; add(`${ind.id}-${g.t0}-${g.lo}`, ind, c, [{ time: g.t0, value: g.lo }, { time: g.t1, value: g.lo }], "line", 0); add(`${ind.id}-h${g.t0}-${g.hi}`, ind, c, [{ time: g.t0, value: g.hi }, { time: g.t1, value: g.hi }], "line", 0); } break; }

        case "orderblock": { const ob = orderBlocks(renderBars); for (const o of ob) { const c = o.bull ? "#2563EB88" : "#EF444488"; add(`${ind.id}-${o.t0}-${o.lo}`, ind, c, [{ time: o.t0, value: o.lo }, { time: o.t1, value: o.lo }], "line", 0); add(`${ind.id}-h${o.t0}-${o.hi}`, ind, c, [{ time: o.t0, value: o.hi }, { time: o.t1, value: o.hi }], "line", 0); } break; }

        case "premdisc": { const pd = premiumDiscount(renderBars); const candles2 = seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline; if (candles2) for (const lv of pd) priceLines.current.push(candles2.createPriceLine({ price: lv.price, color: "#A855F7", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: lv.label })); break; }

        case "displacement": add(ind.id, ind, "#F59E0B", displacements(renderBars), "hist", 0); break;

        case "supdem": { const sd2 = supplyDemandZones(renderBars); for (const z of sd2) { const c = z.demand ? "#22C55E88" : "#EF444488"; add(`${ind.id}-${z.from}-${z.lo}`, ind, c, [{ time: z.from, value: z.lo }, { time: z.to, value: z.lo }], "line", 0); add(`${ind.id}-h${z.from}-${z.hi}`, ind, c, [{ time: z.from, value: z.hi }, { time: z.to, value: z.hi }], "line", 0); } break; }

        case "zscore": add(ind.id, ind, color, zScore(renderBars, L), "hist", pane); break;

        case "linslope": add(ind.id, ind, color, linRegSlope(renderBars, L), "hist", pane); break;

        case "linr2": add(ind.id, ind, color, linRegR2(renderBars, L), "line", pane); break;

        case "stderr": add(ind.id, ind, color, stdError(renderBars, L), "line", pane); break;

        case "percrank": add(ind.id, ind, color, percentileRank(renderBars, L), "line", pane); break;

        case "volpercrank": add(ind.id, ind, color, volPercentileRank(renderBars, L), "line", pane); break;

        case "sharpe": add(ind.id, ind, color, rollingSharpe(renderBars, L), "line", pane); break;

        case "sortino": add(ind.id, ind, color, rollingSortino(renderBars, L), "line", pane); break;

        case "calmar": add(ind.id, ind, color, rollingCalmar(renderBars, L), "line", pane); break;

        case "hurst": add(ind.id, ind, color, hurstExponent(renderBars, L), "line", pane); break;

        case "fractalidx": add(ind.id, ind, color, fractalDimension(renderBars), "line", pane); break;

        case "entropy": add(ind.id, ind, color, entropyIndicator(renderBars, L), "line", pane); break;

        case "autocorr": add(ind.id, ind, color, autocorrelation(renderBars, L), "hist", pane); break;

        case "kalman": add(ind.id, ind, color, kalmanFilter(renderBars), "line", 0); break;

        case "gaussianch": { const gc = gaussianChannel(renderBars, L); add(`${ind.id}-m`, ind, color, gc.mid, "line", 0); add(`${ind.id}-u`, ind, "#64748B", gc.upper, "line", 0); add(`${ind.id}-l`, ind, "#64748B", gc.lower, "line", 0); break; }

        case "beta": add(ind.id, ind, color, betaCoeff(renderBars, compare.length ? (compareBars[compare[0]] ?? []) : [], L), "line", pane); break;

        case "alpha": add(ind.id, ind, color, alphaCoeff(renderBars, compare.length ? (compareBars[compare[0]] ?? []) : [], L), "line", pane); break;

        case "corrcoef": add(ind.id, ind, color, correlationCoeff(renderBars, compare.length ? (compareBars[compare[0]] ?? []) : [], L), "line", pane); break;

        case "covcoef": add(ind.id, ind, color, covarianceCoeff(renderBars, compare.length ? (compareBars[compare[0]] ?? []) : [], L), "line", pane); break;

        case "relperf": add(ind.id, ind, color, relPerformance(renderBars, compare.length ? (compareBars[compare[0]] ?? []) : []), "line", pane); break;

        case "dbltopbot": { const dt = doubleTopBottom(renderBars); if (dt.length) add(ind.id, ind, "#F59E0B", dt.map((x) => ({ time: x.time, value: x.price })), "hist", 0); break; }

        case "trptopbot": { const tp = tripleTopBottom(renderBars); if (tp.length) add(ind.id, ind, "#A855F7", tp.map((x) => ({ time: x.time, value: x.price })), "hist", 0); break; }

        case "hsdet": { const hs = headShoulders(renderBars); if (hs.length) add(ind.id, ind, "#EC4899", hs.map((x) => ({ time: x.time, value: x.price })), "hist", 0); break; }

        case "cuphandle": { const ch3 = cupHandle(renderBars); if (ch3.length) add(ind.id, ind, CANDLE_UP, ch3.map((x) => ({ time: x.time, value: x.price })), "hist", 0); break; }

        case "flagpenn": { const fp = flagPennant(renderBars); if (fp.length) add(ind.id, ind, "#2563EB", fp.map((x) => ({ time: x.time, value: x.price })), "hist", 0); add(`${ind.id}-x`, ind, "#64748B", flagPennant(renderBars).map((x) => ({ time: x.time, value: x.price })), "hist", 0); break; }

        case "wedgetri": { const wt = wedgeTriangle(renderBars); if (wt.length) add(ind.id, ind, "#F59E0B", wt.map((x) => ({ time: x.time, value: x.price })), "hist", 0); break; }

        case "turnmom": add(ind.id, ind, color, turnoverMomentum(renderBars), "line", pane); break;

        case "liqscore": add(ind.id, ind, color, liquidityScore(renderBars), "line", pane); break;

        case "consdays": add(ind.id, ind, color, consecutiveDays(renderBars), "hist", pane); break;

        default: break;

      }

    }

    // Pane 1 is the main volume pane (added in renderBarSeries). Only

    // indicator panes at index 2+ may be removed here; removing pane 1

    // would delete the volume strip on every indicator rebuild.

    try {

      for (let pi = chart.panes().length - 1; pi >= 2; pi--) chart.removePane(pi);

    } catch { /* optional */ }

  }, [displayBars, displayBarsForReplay, indicators, theme, signalsVisible]);

  useEffect(() => { renderBarSeries(); }, [renderBarSeries]);

  useEffect(() => { renderIndicators(); }, [renderIndicators]);

  /* Professional move/zoom: always on, crosshair always shown (no click-first lock).

     Also refresh the time-axis formatter on timeframe change: intraday shows

     full date + NPT time ("11 Dec 11:30"), daily shows date only. */

  useEffect(() => {

    const c = chartRef.current;

    if (!c) return;

    const intraday = isIntradayRes(resolution);

    c.applyOptions({

      handleScroll: true,

      handleScale: true,

      crosshair: { mode: CrosshairMode.Normal },

      timeScale: { timeVisible: intraday, secondsVisible: false },

    } as any);

    resolutionRef.current = resolution;

    symbolRef.current = symbol;

    setInteract(true);

  }, [bars.length, resolution]);

  /* Keep the view clamped: never scroll the candles out of sight, and

     never zoom so far that only a sliver stays. Runs after every move. */

  const clampViewSafeRef = useRef<(() => void) | null>(null);

  const clampView = useCallback(() => {


    const chart = chartRef.current;

    if (!chart || barsRef.current.length < 2) return;

    if (clampingRef.current) return; // ignore the event our own correction fires

    try {

      const ts = chart.timeScale();

      const range = ts.getVisibleLogicalRange();

      if (!range) return;


      const count = barsRef.current.length;

      // Room past the first/last bar on both sides, so left (older) and right

      // (empty-ahead) panning never feel blocked at the edge.

      const pad = Math.max(40, Math.round(count * 0.25));

      const minFrom = -pad, maxTo = count + pad;

      let from: number = range.from as number, to: number = range.to as number;

      let span = to - from;

      const maxSpan = Math.max(30, count + pad * 2);

      if (span > maxSpan) { const mid = (from + to) / 2; from = mid - maxSpan / 2; to = mid + maxSpan / 2; span = maxSpan; }

      // Full zoom-in open: allow down to 5 visible bars (library

      // minBarSpacing: 1, maxBarSpacing: 60). No minimum-span block here.

      {

        const minSpan = 5;

        if (span < minSpan) { const mid = (from + to) / 2; from = mid - minSpan / 2; to = mid + minSpan / 2; span = minSpan; }

      }

      // Only clamp when the range is truly outside the allowed
      // bounds. The old else-branch re-anchored every in-bounds range
      // to (maxTo - span), which for a fresh 120-bar view on 4000 bars
      // teleported the plot to the pad area (empty candles). Keep a
      // valid range exactly as set.
      if (from < minFrom) { to += minFrom - from; from = minFrom; }
      else if (to > maxTo) { from -= to - maxTo; to = maxTo; }

      if (Math.abs(from - range.from) > 0.5 || Math.abs(to - range.to) > 0.5) {

        clampingRef.current = true;

        ts.setVisibleLogicalRange({ from: from as any, to: to as any });

        requestAnimationFrame(() => { clampingRef.current = false; });

      }

    } catch { /* view not ready */ }

  }, []);

  useEffect(() => { clampViewSafeRef.current = clampView; }, [clampView]);

  useEffect(() => {

    const chart = chartRef.current;

    if (!chart) return;

    const h = () => { try { clampViewSafeRef.current?.(); } catch { /* clamp not ready yet */ } };

    chart.timeScale().subscribeVisibleLogicalRangeChange(h);

    return () => chart.timeScale().unsubscribeVisibleLogicalRangeChange(h);

  }, [clampView]);

  /* Range buttons highlight + BUY/SELL declutter follow the visible span.

     Debounced so panning/zooming stays smooth (no jank). */

  useEffect(() => {

    const chart = chartRef.current;

    if (!chart) return;

    let raf = 0;

    let lastTextMode = "";

    const h = () => {

      cancelAnimationFrame(raf);

      raf = requestAnimationFrame(() => {

        try {

          const ts = chart.timeScale();

          const r = ts.getVisibleLogicalRange();

          if (!r) return;

          const total = barsRef.current.length;

          const span = r.to - r.from;

          const w = holderRef.current?.clientWidth || 0;

          const spacing = w ? w / Math.max(1, span) : 8;

          const textMode = spacing >= 8 ? "text" : "arrow";

          if (textMode !== lastTextMode) {

            lastTextMode = textMode;

            renderIndicators();

          }

          if (!total) return;

          const nearEnd = Math.abs(r.to - (total - 1 + rightSpaceForWidth(holderRef.current?.clientWidth || 0))) < 2;

          let next: RangeKey | null = null;

          if (span >= total - 2) next = "ALL";

          else if (nearEnd) {

            for (const k of ["1M", "3M", "6M", "1Y", "5Y"] as const) {

              if (Math.abs(span - RANGE_BARS[k]) <= 3) { next = k; break; }

            }

          }

          if (next && next !== rangeKeyRef.current) setRangeKey(next);

        } catch { /* view not ready */ }

      });

    };

    chart.timeScale().subscribeVisibleLogicalRangeChange(h);

    return () => { cancelAnimationFrame(raf); chart.timeScale().unsubscribeVisibleLogicalRangeChange(h); };

  }, [renderIndicators]);

  /* Scrolling to the far left loads older bars (if the server has them)

     and prepends them without moving the view, so history never seems to

     "end" before the real first bar. */

  const loadingOlderRef = useRef(false);

  const noOlderRef = useRef(false);

  useEffect(() => { noOlderRef.current = false; loadingOlderRef.current = false; }, [symbol, resolution]);

  useEffect(() => {

    const chart = chartRef.current;

    if (!chart) return;

    let raf = 0;

    const h = () => {

      cancelAnimationFrame(raf);

      raf = requestAnimationFrame(() => {

        if (loadingOlderRef.current || noOlderRef.current) return;

        const cur = barsRef.current;

        if (cur.length < 50) return;

        let range: { from: number; to: number } | null = null;

        try { range = chart.timeScale().getVisibleLogicalRange(); } catch { return; }

        if (!range || (range.from as number) > 40) return; // only near the left edge

        loadingOlderRef.current = true;

        const oldest = cur[0].t;

        fetchJsonRetry(`/api/chart/udf/history?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&to=${oldest - 1}&countback=2000`)

          .then((json) => {

            if (json.s === "ok" && Array.isArray(json.t) && json.t.length) {

              const older: Bar[] = json.t.map((t: number, i: number) => ({ t, o: json.o[i], h: json.h[i], l: json.l[i], c: json.c[i], v: json.v ? json.v[i] : (json.no_volume ? -1 : 0) })).filter((b: Bar) => b.t < oldest);

              if (older.length >= 20) {

                setBars((prev) => {

                  const seen = new Set(prev.map((b) => b.t));

                  const merged = [...older.filter((b) => !seen.has(b.t)), ...prev].sort((a, b) => a.t - b.t);

                  saveCachedBars(`${symbol}|${resolution}|${adjustMode}`, merged);

                  return onlyRealBars(merged, isIntradayRes(resolution));

                });

              } else noOlderRef.current = true;

            } else noOlderRef.current = true;

          })

          .catch(() => { noOlderRef.current = true; })

          .finally(() => { loadingOlderRef.current = false; });

      });

    };

    chart.timeScale().subscribeVisibleLogicalRangeChange(h);

    return () => { chart.timeScale().unsubscribeVisibleLogicalRangeChange(h); cancelAnimationFrame(raf); };

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, [symbol, resolution]);

  /* While the drawing SVG layer covers the chart, the library never sees

     wheel events. Forward them here as cursor-anchored zoom (non-passive

     so the page does not scroll), and remove the listener on unmount. */

  useEffect(() => {

    const el = overlayRef.current;

    if (!el) return;

    const onWheel = (e: WheelEvent) => {

      if (!chartRef.current) return;

      e.preventDefault();

      const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);

      zoomAtClientX(e.clientX, Math.exp(d * 0.0011));

    };

    el.addEventListener("wheel", onWheel, { passive: false });

    return () => el.removeEventListener("wheel", onWheel);

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);

  useEffect(() => {

    const chart = chartRef.current;

    if (!chart) return;

    const mode = scaleMode === "log" ? PriceScaleMode.Logarithmic : scaleMode === "percent" ? PriceScaleMode.Percentage : PriceScaleMode.Normal;

    chart.priceScale("right").applyOptions({ mode, invertScale: scaleInverted });

  }, [scaleMode, scaleInverted, bars.length, resolution]);

  useEffect(() => {

    const chart = chartRef.current;

    if (!chart) return;

    try {

      const total = chart.panes().length;

      for (let pi = total - 1; pi >= 2; pi--) chart.removePane(pi);

    } catch { /* panes optional */ }

    for (const key of Object.keys(seriesRef.current)) {

      if (key.startsWith("ind-") || key === "volume") { try { chart.removeSeries(seriesRef.current[key]); } catch { /* stale */ } delete seriesRef.current[key]; }

    }

  }, [resolution, symbol]);

  /* ── replay (displayBars defined above renderBarSeries) ── */

  useEffect(() => { if (replayOn) setReplayIdx(bars.length); }, [replayOn, bars]);

  useEffect(() => {

    if (!replayOn) return;

    const id = window.setInterval(() => setReplayIdx((i) => (i >= bars.length ? i : i + 1)), 350);

    return () => window.clearInterval(id);

  }, [replayOn, bars.length]);

  /* ── countdown to bar close ── */

  useEffect(() => {

    const tick = () => {

      const now = Date.now() / 1000;

      const lastB = bars[bars.length - 1];

      if (!lastB) { setCountdown("—"); return; }

      const mins = resolution === "1W" ? 7 * 24 * 60 : resolution === "1M" ? 30 * 24 * 60 : resolution === "1D" ? 24 * 60 : resolution === "60" ? 60 : resolution === "15" ? 15 : resolution === "5" ? 5 : 1;

      const stepSec = mins * 60;

      const rem = stepSec - ((now - lastB.t) % stepSec);

      const hh = Math.floor(rem / 3600), mm = Math.floor((rem % 3600) / 60), ss = Math.floor(rem % 60);

      setCountdown(hh > 0 ? `${hh}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${mm}:${String(ss).padStart(2, "0")}`);

    };

    tick();

    const id = window.setInterval(tick, 1000);

    return () => window.clearInterval(id);

  }, [bars, resolution]);

  const takeScreenshot = () => {

    const chart = chartRef.current;

    if (!chart) return;

    try {

      Object.values(seriesRef.current).forEach((s) => { try { s.applyOptions({ priceLineVisible: false } as any); } catch { /* noop */ } });

    } catch { /* noop */ }

    const canvas = chart.takeScreenshot(true, false);

    const a = document.createElement("a");

    a.download = `${symbol.replace(/\s+/g, "-")}-${resolution}-${new Date().toISOString().slice(0, 10)}.png`;

    a.href = canvas.toDataURL("image/png");

    a.click();

    try {

      Object.values(seriesRef.current).forEach((s) => { try { s.applyOptions({ priceLineVisible: true } as any); } catch { /* noop */ } });

    } catch { /* noop */ }

  };

  /* ── drawings overlay ── */

  const priceSeries = () => seriesRef.current.candles ?? seriesRef.current.bars ?? seriesRef.current.line ?? seriesRef.current.area ?? seriesRef.current.baseline;

  function priceToY(price: number): number | null {

    const s = priceSeries();

    if (!s) return null;

    return s.priceToCoordinate(price);

  }

  function yToPrice(y: number): number | null {

    const s = priceSeries();

    if (!s) return null;

    return s.coordinateToPrice(y);

  }

  function timeToX(time: number): number | null {

    const chart = chartRef.current;

    if (!chart) return null;

    const t: Time = ordinalTime(ordinalByTimeRef.current?.get(time) ?? 0);

    return chart.timeScale().timeToCoordinate(t);

  }

  function xToTime(x: number): number | null {

    const chart = chartRef.current;

    if (!chart) return null;

    const t = chart.timeScale().coordinateToTime(x);

    if (t == null) return null;

    const bar = barsRef.current[ordinalIndex(t)];

    const prev = barsRef.current[Math.max(0, ordinalIndex(t) - 1)];

    return bar ? bar.t : prev?.t ?? null;

  }

  const visibleDrawings = drawings.filter((d) => (!d.symbol || d.symbol === symbol) && d.visible !== false);

  const crossRafRef = useRef(0);

  const magnetRef = useRef(magnet);

  magnetRef.current = magnet;

  const snapPoint = (t: number, price: number): Point => {

    const src = barsRef.current.length ? barsRef.current : bars;

    if (!magnetRef.current || !src.length) return { time: t, price: r2(price) };

    let best = src[0], bd = Math.abs(src[0].t - t);

    for (const b of src) { const dd = Math.abs(b.t - t); if (dd < bd) { bd = dd; best = b; } }

    const cands = [best.o, best.h, best.l, best.c];

    let bp = cands[0], bpbd = Math.abs(cands[0] - price);

    for (const c of cands) { const dd = Math.abs(c - price); if (dd < bpbd) { bpbd = dd; bp = c; } }

    const tol = Math.max(0.01, (best.h - best.l) * 0.03);

    return { time: best.t, price: bpbd <= tol ? r2(bp) : r2(price) };

  };

  const xyToPoint = (clientX: number, clientY: number): Point | null => {

    const rect = holderRef.current?.getBoundingClientRect();

    if (!rect) return null;

    const t = xToTime(clientX - rect.left);

    const price = yToPrice(clientY - rect.top);

    if (t == null || price == null) return null;

    return snapPoint(t, price);

  };

  const hitDrawing = (clientX: number, clientY: number): { d: Drawing; handle: number } | null => {

    const rect = holderRef.current?.getBoundingClientRect();

    const chart = chartRef.current;

    if (!rect || !chart) return null;

    const mx = clientX - rect.left, my = clientY - rect.top;

    const px = (pt: Point) => {

      const x = chart.timeScale().timeToCoordinate(ordinalTime(ordinalByTimeRef.current?.get(pt.time) ?? 0));

      const y = priceToY(pt.price);

      return x != null && y != null ? { x: x as number, y } : null;

    };

    const segDist = (a: { x: number; y: number }, b: { x: number; y: number }) => {

      const dx = b.x - a.x, dy = b.y - a.y;

      const l2 = dx * dx + dy * dy;

      const t = l2 ? Math.max(0, Math.min(1, ((mx - a.x) * dx + (my - a.y) * dy) / l2)) : 0;

      return Math.hypot(mx - (a.x + t * dx), my - (a.y + t * dy));

    };

    const HL = 11, LN = 7; // handle grab radius / line tolerance (px)

    for (let i = visibleDrawings.length - 1; i >= 0; i--) {

      const d = visibleDrawings[i];

      const pts = d.points.map(px);

      for (let hi = 0; hi < pts.length; hi++) {

        const p = pts[hi];

        if (p && Math.hypot(mx - p.x, my - p.y) <= HL) return { d, handle: hi };

      }

      const p0 = pts[0], p1 = pts[1];

      if (d.tool === "hline" || d.tool === "hray") {

        if (p0 && (d.tool === "hline" || mx >= p0.x - LN) && Math.abs(my - p0.y) <= LN) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "vline") {

        if (p0 && Math.abs(mx - p0.x) <= LN) return { d, handle: -1 };

        continue;

      }

      if ((d.tool === "text" || d.tool === "note" || d.tool === "callout") && p0) {

        const bw = Math.max(40, (d.label || "").length * 7 + 16);

        if (mx >= p0.x - 4 && mx <= p0.x + bw && my >= p0.y - 16 && my <= p0.y + 6) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "brush") {

        for (let k = 1; k < pts.length; k++) {

          { const pa = pts[k - 1], pb = pts[k]; if (pa && pb && segDist(pa, pb) <= LN) return { d, handle: -1 }; }

        }

        continue;

      }

      if (!p0 || !p1) continue;

      if (d.tool === "rect" || d.tool === "long" || d.tool === "short" || d.tool === "rr") {

        const x1 = Math.min(p0.x, p1.x), x2 = Math.max(p0.x, p1.x);

        const y1 = Math.min(p0.y, p1.y), y2 = Math.max(p0.y, p1.y);

        if (mx >= x1 - LN && mx <= x2 + LN && my >= y1 - LN && my <= y2 + LN) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "ellipse") {

        const cx = (p0.x + p1.x) / 2, cy = (p0.y + p1.y) / 2;

        const rx = Math.max(1, Math.abs(p1.x - p0.x) / 2), ry = Math.max(1, Math.abs(p1.y - p0.y) / 2);

        const q = ((mx - cx) / rx) ** 2 + ((my - cy) / ry) ** 2;

        if (q >= 0.5 && q <= 1.7) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "triangle") {

        const p2 = { x: p1.x, y: p0.y };

        const tp = { x: mx, y: my };

        const sg = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

        const s1 = sg(p2, p0, tp), s2 = sg(p0, p1, tp), s3 = sg(p1, p2, tp);

        const neg = s1 < 0 || s2 < 0 || s3 < 0, pos = s1 > 0 || s2 > 0 || s3 > 0;

        if (!(neg && pos)) return { d, handle: -1 };

        if (segDist(p0, p1) <= LN || segDist(p1, p2) <= LN || segDist(p2, p0) <= LN) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "channel") {

        const offY = Math.max(12, Math.abs(p1.y - p0.y) * 0.35);

        const abx = p1.x - p0.x;

        if (Math.abs(abx) > 1) {

          const u = (mx - p0.x) / abx;

          if (u >= -0.03 && u <= 1.03) {

            const v = (my - (p0.y + u * (p1.y - p0.y))) / offY;

            if (v >= -0.12 && v <= 1.12) return { d, handle: -1 };

          }

        } else if (segDist(p0, p1) <= LN) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "fib" || d.tool === "fibext" || d.tool === "fibchannel") {

        const exL = d.fibExtendL ? 0 : Math.min(p0.x, p1.x);

        const exR = d.fibExtendR ? rect.width : Math.max(p0.x, p1.x);

        if (mx >= exL - LN && mx <= exR + LN) {

          for (const l of fibLevelsOf(d)) {

            if (l.off) continue;

            const y = p0.y + (p1.y - p0.y) * l.v;

            if (Math.abs(my - y) <= LN) return { d, handle: -1 };

          }

        }

        if (segDist(p0, p1) <= LN) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "gann") {

        const ends = [p1,

          { x: p1.x, y: p0.y + (p1.y - p0.y) * 0.5 },

          { x: p1.x, y: p0.y + (p1.y - p0.y) * 0.25 },

          { x: p0.x + (p1.x - p0.x) * 0.5, y: p1.y },

          { x: p0.x + (p1.x - p0.x) * 0.25, y: p1.y }];

        if (ends.some((e) => segDist(p0, e) <= LN)) return { d, handle: -1 };

        continue;

      }

      if (d.tool === "ray" || d.tool === "ext") {

        const dx = p1.x - p0.x, dy = p1.y - p0.y;

        const l2 = dx * dx + dy * dy;

        if (l2) {

          const t = ((mx - p0.x) * dx + (my - p0.y) * dy) / l2;

          const dist = Math.hypot(mx - (p0.x + t * dx), my - (p0.y + t * dy));

          if (dist <= LN && (d.tool === "ext" || t >= -0.02)) return { d, handle: -1 };

        }

        continue;

      }

      if (segDist(p0, p1) <= LN) return { d, handle: -1 };

    }

    return null;

  };

  const drawOverlay = useCallback(() => {

    const svg = overlayRef.current;

    const holder = holderRef.current;

    if (!svg || !holder) return;

    const w = holder.clientWidth;

    const h = holder.clientHeight;

    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

    svg.setAttribute("width", String(w));

    svg.setAttribute("height", String(h));

    const chart = chartRef.current;

    if (!chart) return;

    const priceOf = (pp: number) => { const ser = priceSeries(); return ser ? ser.priceToCoordinate(pp) : null; };

    const xOf = (tt: number) => chart.timeScale().timeToCoordinate(ordinalTime(ordinalByTimeRef.current?.get(tt) ?? 0));

    const dashOf = (st?: string) => st === "dashed" ? ' stroke-dasharray="6 4"' : st === "dotted" ? ' stroke-dasharray="2 3"' : "";

    let out = "";

    const list = drawingsHidden ? [] : drawings.filter((d) => !d.symbol || d.symbol === symbol);

    for (const d of list) {

      if (d.visible === false) continue;

      const color = d.color;

      const sw = d.width ?? 1.5;

      const op = d.opacity ?? 1;

      const sel = d.id === selectedDrawing;

      const selStroke = sel ? ' stroke="#2563EB" stroke-width="2.5"' : "";

      const wrap = (inner: string) => { out += `<g opacity="${op}">${inner}</g>`; };

      const L = (x1: any, y1: any, x2: any, y2: any, extra = "") => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dashOf(d.lineStyle)}${extra}/>`;

      if ((d.tool === "hline" || d.tool === "hray") && d.points[0]) {

        const y = priceOf(d.points[0].price);

        if (y != null) { const x = xOf(d.points[0].time); wrap(L(0, y, d.tool === "hray" && x != null ? w : w, y) + `<circle cx="${x ?? 0}" cy="${y}" r="3" fill="${color}"/>`); }

      }

      if (d.tool === "vline" && d.points[0]) {

        const x = xOf(d.points[0].time);

        if (x != null) wrap(L(x, 0, x, h));

      }

      if ((d.tool === "text" || d.tool === "note" || d.tool === "callout") && d.points[0]) {

        const x = xOf(d.points[0].time); const y = priceOf(d.points[0].price);

        if (x != null && y != null) {

          const label = escXml(d.label || drawingName(d));

          const box = d.tool === "callout" ? `<rect x="${x}" y="${y - 18}" width="${Math.max(40, label.length * 7 + 12)}" height="18" fill="${color}22" stroke="${color}"/>` : d.tool === "note" ? `<rect x="${x - 4}" y="${y - 16}" width="${Math.max(30, label.length * 7 + 10)}" height="18" fill="${color}33" stroke="${color}"/>` : "";

          wrap(box + `<text x="${x + 3}" y="${y}" fill="${color}" font-size="12">${label}</text>`);

        }

      }

      if (d.tool === "brush" && d.points.length > 1) {

        const pts = d.points.map((pt) => { const x = xOf(pt.time); const y = priceOf(pt.price); return x != null && y != null ? `${x},${y}` : null; }).filter(Boolean).join(" ");

        if (pts) wrap(`<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`);

      }

      if (d.points.length >= 2 && d.tool !== "brush") {

        const [a, b] = d.points;

        const x1 = xOf(a.time), y1 = priceOf(a.price), x2 = xOf(b.time), y2 = priceOf(b.price);

        if (x1 != null && y1 != null && x2 != null && y2 != null) {

          if (d.tool === "trend" || d.tool === "ray" || d.tool === "ext") {

            let ex = x2, ey = y2;

            if (d.tool !== "trend") { const slope = x2 - x1 !== 0 ? (y2 - y1) / (x2 - x1) : 0; if (d.tool === "ray") { ex = Number(w) as typeof ex; ey = Number(y1 + slope * (w - x1)) as typeof ey; } else { ex = Number(w) as typeof ex; ey = Number(y1 + slope * (w - x1)) as typeof ey; const bx2 = 0, by2 = y1 + slope * (0 - x1); wrap(L(bx2, by2, ex, ey, dashOf(d.lineStyle))); ex = -1 as typeof ex; } }

            if (ex >= 0) wrap(L(x1, y1, ex, ey));

          }

          if (d.tool === "rect") wrap(`<rect x="${Math.min(x1, x2)}" y="${Math.min(y1, y2)}" width="${Math.abs(x2 - x1)}" height="${Math.abs(y2 - y1)}" fill="${color}22" stroke="${color}" stroke-width="${sw}"/>`);

          if (d.tool === "ellipse") wrap(`<ellipse cx="${(x1 + x2) / 2}" cy="${(y1 + y2) / 2}" rx="${Math.abs(x2 - x1) / 2}" ry="${Math.abs(y2 - y1) / 2}" fill="${color}1A" stroke="${color}" stroke-width="${sw}"/>`);

          if (d.tool === "triangle") wrap(`<polygon points="${x1},${y1} ${x2},${y2} ${x1},${y2}" fill="${color}1A" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round"/>`);

          if (d.tool === "arrowmark") wrap(L(x1, y1, x2, y2) + `<polygon points="${x2},${y2} ${x2 - 8},${y2 - 4} ${x2 - 8},${y2 + 4}" fill="${color}"/>`);

          if (d.tool === "fib" || d.tool === "fibext" || d.tool === "fibchannel") {

            const lvls = fibLevelsOf(d).filter((l) => !l.off);

            const exL = d.fibExtendL ? 0 : Math.min(x1, x2);

            const exR = d.fibExtendR ? Number(w) : Math.max(x1, x2);

            let inner = "";

            if (d.fibBg) {

              for (let li = 0; li < lvls.length - 1; li++) {

                const ya = y1 + (y2 - y1) * lvls[li].v;

                const yb = y1 + (y2 - y1) * lvls[li + 1].v;

                inner += `<rect x="${exL}" y="${Math.min(ya, yb)}" width="${exR - exL}" height="${Math.abs(yb - ya)}" fill="${lvls[li].color ?? color}1F"/>`;

              }

            }

            for (const l of lvls) {

              const y = y1 + (y2 - y1) * l.v;

              const price = a.price + (b.price - a.price) * l.v;

              const lc = l.color ?? color;

              const parts: string[] = [];

              if (d.fibShowPct !== false) parts.push(`${(l.v * 100).toFixed(1)}%`);

              if (d.fibShowPrice !== false) parts.push(fmtVal(price));

              const lbl = parts.join(" · ");

              inner += `<line x1="${exL}" y1="${y}" x2="${exR}" y2="${y}" stroke="${lc}" stroke-width="1" stroke-dasharray="3 3"/>${lbl ? `<text x="${exR + 4}" y="${y}" fill="${lc}" font-size="10">${lbl}</text>` : ""}`;

            }

            if (d.tool === "fibchannel") {

              const off = (y2 - y1) * 0.618;

              inner += `<line x1="${exL}" y1="${y1 + off}" x2="${exR}" y2="${y1 + off}" stroke="${color}" stroke-width="1"/>`;

            }

            wrap(inner);

          }

          if (d.tool === "gann") {

            let inner = L(x1, y1, x2, y2);

            for (const f of [0.5, 0.25]) { inner += L(x1, y1, x1 + (x2 - x1), y1 + (y2 - y1) * f); }

            for (const f of [0.5, 0.25]) { inner += L(x1, y1, x1 + (x2 - x1) * f, y2); }

            wrap(inner);

          }

          if (d.tool === "channel") {

            const off = Math.max(12, Math.abs(y2 - y1) * 0.35);

            wrap(`<path d="M${x1},${y1} L${x2},${y2} L${x2},${y2 + off} L${x1},${y1 + off} Z" fill="${color}14" stroke="${color}" stroke-width="1.5"/>`);

          }

          if (d.tool === "long" || d.tool === "short" || d.tool === "rr") {

            const profit = d.tool === "short" ? y2 : y1;

            const loss = d.tool === "short" ? y1 : y2;

            const top = Math.min(profit, loss), bottom = Math.max(profit, loss);

            const rrTxt = Math.abs(y2 - y1) > 0 ? `R:R 1:${(Math.abs(profit - (d.tool === "short" ? y1 : y2)) / Math.max(1, Math.abs(loss - profit)) || 0).toFixed(2)}` : "";

            wrap(`<rect x="${Math.min(x1, x2)}" y="${top}" width="${Math.abs(x2 - x1)}" height="${bottom - top}" fill="#2563EB22" stroke="#2563EB" stroke-width="1"/><text x="${Math.min(x1, x2) + 4}" y="${top + 12}" fill="${color}" font-size="10">${rrTxt}</text>`);

          }

          if (d.tool === "ruler" || d.tool === "pricerange" || d.tool === "daterange") {

            const dp = Math.abs(b.price - a.price);

            const dt = Math.abs(b.time - a.time);

            const days = Math.round(dt / 86400);

            const lbl = d.tool === "pricerange" ? `${dp.toFixed(2)} (${a.price ? ((dp / a.price) * 100).toFixed(2) : "0.00"}%)` : d.tool === "daterange" ? `${days}d` : `${dp.toFixed(2)} · ${days}d`;

            wrap(L(x1, y1, x2, y2) + `<text x="${(x1 + x2) / 2 + 4}" y="${(y1 + y2) / 2 - 4}" fill="${color}" font-size="10">${escXml(lbl)}</text>`);

          }

        }

      }

      if (sel) {

        let handles = "";

        for (const pt of d.points) { const hx = xOf(pt.time); const hy = priceOf(pt.price); if (hx != null && hy != null) handles += `<rect x="${hx - 5}" y="${hy - 5}" width="10" height="10" rx="2" fill="#fff" stroke="#2563EB" stroke-width="1.5"/>`; }

        out += `<g>${handles}</g>`;

      }

    }

    if (brushRef.current && brushRef.current.length > 1) {

      const pts = brushRef.current.map((pt) => { const x = xOf(pt.time); const y = priceOf(pt.price); return x != null && y != null ? `${x},${y}` : null; }).filter(Boolean).join(" ");

      if (pts) out += `<polyline points="${pts}" fill="none" stroke="#F59E0B" stroke-width="1.5"/>`;

    }

    if (pendingRef.current ?? pendingPoint) {

      const pp0 = pendingRef.current ?? pendingPoint!;

      const x = xOf(pp0.time);

      const y = priceOf(pp0.price);

      if (x != null && y != null) out += `<circle cx="${x}" cy="${y}" r="3" fill="#2563EB"/>`;

    }

    /* live preview: elastic line from first point (or the single anchor) to the mouse */

    const effTool = toolRef.current ?? tool;

    const effPending = pendingRef.current ?? pendingPoint;

    const effHover = hoverPointRef.current ?? hoverPoint;

    const anchor = effPending ?? (effTool && DRAW_TOOLS.find((d) => d.key === effTool)?.points === 1 ? effHover : null);

    const mousePt = drawPreviewRef.current ?? drawPreview ?? effHover;

    if (effTool && mousePt && anchor && (effPending || DRAW_TOOLS.find((d) => d.key === effTool)?.points === 1)) {

      const ax = xOf(anchor.time), ay = priceOf(anchor.price);

      const mxp = xOf(mousePt.time), myp = priceOf(mousePt.price);

      if (ax != null && ay != null && mxp != null && myp != null) {

        const c = "#F59E0B";

        if (effTool === "fib") {

          let inner = "";

          const lx1 = Math.min(ax, mxp), lx2 = Math.max(ax, mxp);

          for (const lv of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]) { const y = ay + (myp - ay) * lv; const pv = anchor.price + (mousePt.price - anchor.price) * lv; inner += `<line x1="${lx1}" y1="${y}" x2="${lx2}" y2="${y}" stroke="${c}" stroke-width="1" stroke-dasharray="3 3"/><text x="${lx2 + 4}" y="${y}" fill="${c}" font-size="10">${(lv * 100).toFixed(1)}% ${fmtVal(pv)}</text>`; }

          out += inner;

        } else if (effTool === "fibext") {

          let inner = "";

          for (const lv of [1.272, 1.618, 2.0]) { const y = myp + (ay - myp) * (lv - 1); inner += `<line x1="${Math.min(ax, mxp)}" y1="${y}" x2="${Math.max(ax, mxp)}" y2="${y}" stroke="${c}" stroke-width="1" stroke-dasharray="3 3"/><text x="${Math.max(ax, mxp) + 4}" y="${y}" fill="${c}" font-size="10">${lv.toFixed(3)}</text>`; }

          out += inner;

        } else if (effTool === "fibchannel") {

          let inner = `<line x1="${ax}" y1="${ay}" x2="${mxp}" y2="${myp}" stroke="${c}" stroke-width="1.5" stroke-dasharray="5 3"/>`;

          const offY = (myp - ay) * 0.618;

          inner += `<line x1="${ax}" y1="${ay + offY}" x2="${mxp}" y2="${myp + offY}" stroke="${c}" stroke-width="1" stroke-dasharray="3 3"/>`;

          out += inner;

        } else if (effTool === "trend" || tool === "ray" || tool === "ext" || tool === "channel" || tool === "gann" || tool === "ruler" || tool === "pricerange" || tool === "daterange" || tool === "rect" || tool === "ellipse" || tool === "triangle" || tool === "arrowmark" || tool === "fibchannel" || tool === "long" || tool === "short" || tool === "rr") {

          out += `<line x1="${ax}" y1="${ay}" x2="${mxp}" y2="${myp}" stroke="${c}" stroke-width="1.5" stroke-dasharray="5 3"/>`;

        } else {

          out += `<line x1="${ax}" y1="${ay}" x2="${mxp}" y2="${myp}" stroke="${c}" stroke-width="1.5" stroke-dasharray="5 3"/>`;

        }

        out += `<circle cx="${mxp}" cy="${myp}" r="3" fill="${c}"/>`;

      }

    }

    // ── ARTHAVED NEPSE – Smart Reversal automatic trendlines (SVG only) ──

    // Two most recent CONFIRMED major swing lows -> support (green), highs

    // -> resistance (red). Anchored to exact swing candle times/prices via

    // the ordinal map, extended to the right edge of the chart. No labels.

    {

      const rl = reversalLinesRef.current;

      const drawLine = (seg: { aTime: number; aPrice: number; bTime: number; bPrice: number } | null, color: string) => {

        if (!seg) return;

        const xa = xOf(seg.aTime);

        const xb = xOf(seg.bTime);

        if (xa == null || xb == null || Math.abs(xb - xa) < 1) return;

        const ya = priceOf(seg.aPrice);

        const yb = priceOf(seg.bPrice);

        if (ya == null || yb == null) return;

        const slopePx = (yb - ya) / (xb - xa);

        const yEnd = yb + slopePx * (w - xb);

        out += `<line x1="${xa}" y1="${ya}" x2="${w}" y2="${yEnd}" stroke="${color}" stroke-width="1.5" stroke-linecap="round" opacity="0.85"/>`;

      };

      drawLine(rl.support, "#16A34A");

      drawLine(rl.resistance, "#DC2626");

    }

    svg.innerHTML = out;

  }, [drawings, pendingPoint, selectedDrawing, drawingsHidden, symbol, drawPreview, hoverPoint, tool]);

  useEffect(() => { drawOverlay(); }, [drawOverlay, bars]);

  /* keep drawings aligned while the user zooms or pans */

  useEffect(() => {

    const chart = chartRef.current;

    if (!chart) return;

    const handler = () => drawOverlay();

    chart.timeScale().subscribeVisibleLogicalRangeChange(handler);

    return () => chart.timeScale().unsubscribeVisibleLogicalRangeChange(handler);

  }, [drawOverlay]);

  /* ── pointer handling for drawing ── */

  const commitDrawings = (next: Drawing[]) => { past.current.push(drawings); future.current = []; setDrawings(next); };

  const finishTool = () => { pendingRef.current = null; drawPreviewRef.current = null; if (!stayMode) { setTool(null); setToolVariant(null); } setPendingPoint(null); };

  const onOverlayClick = (e: React.MouseEvent<SVGSVGElement>) => {

    if (!toolsAllowed) { toolsBlocked(); return; }

    // eraser / select cursors

    if (!tool && (toolVariant === "eraser" || toolVariant === "arrow" || toolVariant === "dot")) {

      const hit = hitDrawing(e.clientX, e.clientY);

      if (toolVariant === "eraser") {

        if (hit && !drawLocked && !hit.d.locked) { commitDrawings(drawings.filter((d) => d.id !== hit.d.id)); if (selectedDrawing === hit.d.id) setSelectedDrawing(null); }

      } else {

        setSelectedDrawing(hit ? hit.d.id : null);

      }

      return;

    }

    if (!tool) return;

    const pt = xyToPoint(e.clientX, e.clientY);

    if (!pt) return;

    const t = pt.time, pr = pt.price;

    const def = DRAW_TOOLS.find((d) => d.key === tool);

    if (!def) return;

    if (tool === "brush") return; // handled by mouse down/move/up

    if (tool === "text" || tool === "note" || tool === "callout") {

      const rect = holderRef.current?.getBoundingClientRect();

      setTextValue("");

      setTextDraft({ x: rect ? e.clientX - rect.left : 0, y: rect ? e.clientY - rect.top : 0, point: { time: t, price: pr } });

      return;

    }

    if (def.points === 1) {

      commitDrawings([...drawings, { id: `${Date.now()}-${tool}`, tool, points: [{ time: t, price: pr }], color: "#F59E0B", symbol }]);

      finishTool();

      return;

    }

    if (!pendingRef.current && !pendingPoint) { pendingRef.current = { time: t, price: pr }; setPendingPoint(pendingRef.current); return; }

    const firstPt = pendingRef.current ?? pendingPoint ?? { time: t, price: pr };

    commitDrawings([...drawings, { id: `${Date.now()}-${tool}`, tool, points: [firstPt, { time: t, price: pr }], color: "#F59E0B", symbol }]);

    pendingRef.current = null;

    drawPreviewRef.current = null;

    setPendingPoint(null);

    setDrawPreview(null);

    finishTool();

  };

  /* Cursor-anchored zoom shared by the wheel forwarder and pinch. */

  const zoomAtClientX = (clientX: number, factor: number) => {

    const chart = chartRef.current;

    const holder = holderRef.current;

    if (!chart || !holder || !isFinite(factor) || factor <= 0) return;

    const rect = holder.getBoundingClientRect();

    const ts = chart.timeScale();

    const range = ts.getVisibleLogicalRange();

    if (!range) return;

    const anchor = ts.coordinateToLogical(clientX - rect.left);

    if (anchor == null) return;

    const span = range.to - range.from;

    if (span <= 0) return;

    const count = barsRef.current.length || Math.round(span);

    const maxSpan = Math.max(30, count);

    const ns = Math.max(5, Math.min(maxSpan, span * factor));

    const ratio = (anchor - range.from) / span;

    const from = anchor - ratio * ns;

    ts.setVisibleLogicalRange({ from: from as any, to: (from + ns) as any });

    clampView();

  };

  const pinchDist = () => {

    const pts = [...pointersRef.current.values()];

    return pts.length >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;

  };

  const pinchMidX = () => {

    const pts = [...pointersRef.current.values()];

    return pts.length >= 2 ? (pts[0].x + pts[1].x) / 2 : 0;

  };

  const onOverlayPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {

    /* Small mobile mode: drawing is blocked (tap shows hint), but

       pan/pinch/crosshair must still work, so fall through without

       letting a tool/drag start. */

    const smallMobile = isMobileView && !mobileExpanded;

    if (smallMobile) {

      toolsBlocked();

      // Tap/click anywhere (candle pane or volume pane) pins that bar:

      // the legend and overlay then show its Date, OHLC and Volume.

      const pt = xyToPoint(e.clientX, e.clientY);

if (pt) {

        const arr = barsRef.current;

        const bar = arr[pt.time];

        if (bar) setHover(bar);

      }

      // Touch long-press shows the crosshair + legend; release hides it.

      if (e.pointerType !== "mouse") {

        window.clearTimeout(crossTouchRef.current.timer);

        crossTouchRef.current.timer = window.setTimeout(() => { crossTouchRef.current.active = true; }, 220);

      }

    }

    if (e.pointerType === "mouse" && e.button !== 0) return; // right-drag stays free for the context menu

    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {

      pinchRef.current = { dist: pinchDist() };

      dragRef.current = null;

      panRef.current = null;

      return;

    }

    if (pointersRef.current.size > 2) return;

    if (!smallMobile && tool === "brush") { const pt = xyToPoint(e.clientX, e.clientY); if (pt) { brushRef.current = [pt]; drawOverlay(); } return; }

    if (!smallMobile && tool) return; // placement happens on click

    if (!smallMobile && toolVariant === "eraser") return; // click deletes

    if (smallMobile) {

      const chart2 = chartRef.current;

      const holder2 = holderRef.current;

      if (chart2 && holder2) {

        const range2 = chart2.timeScale().getVisibleLogicalRange();

        if (range2) panRef.current = { pointerId: e.pointerId, startX: e.clientX, from: range2.from as number, to: range2.to as number, width: Math.max(1, holder2.clientWidth) };

      }

      return;

    }

    const hit = hitDrawing(e.clientX, e.clientY);

    if (hit) {

      setSelectedDrawing(hit.d.id);

      if (!drawLocked && !hit.d.locked) {

        dragRef.current = { id: hit.d.id, handle: hit.handle, moved: false, grab: xyToPoint(e.clientX, e.clientY) ?? undefined };

        dragOrigRef.current = hit.d;

      }

      return;

    }

    // Missed every drawing: pan the chart ourselves (the SVG is on top,

    // so the library cannot pan for us while drawings are on screen).

    const chart = chartRef.current;

    const holder = holderRef.current;

    if (chart && holder) {

      const range = chart.timeScale().getVisibleLogicalRange();

      if (range) panRef.current = { pointerId: e.pointerId, startX: e.clientX, from: range.from as number, to: range.to as number, width: Math.max(1, holder.clientWidth) };

    }

  };

  const onOverlayPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {

    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinchRef.current && pointersRef.current.size >= 2) {

      const nd = pinchDist();

      if (nd > 0 && pinchRef.current.dist > 0) zoomAtClientX(pinchMidX(), pinchRef.current.dist / nd);

      pinchRef.current = { dist: nd };

      return;

    }

    const hp = xyToPoint(e.clientX, e.clientY);

    if (hp) {

      hoverPointRef.current = hp;

      if (pendingRef.current || pendingPoint) drawPreviewRef.current = hp;

      if (toolRef.current || tool) drawOverlay();

    }

    if (tool === "brush" && brushRef.current) {

      const pt = xyToPoint(e.clientX, e.clientY);

      if (pt) { const lastP = brushRef.current[brushRef.current.length - 1]; if (!lastP || Math.abs(pt.time - lastP.time) > 1 || Math.abs(pt.price - lastP.price) > 0.005) brushRef.current.push(pt); drawOverlay(); }

      return;

    }

    const drag = dragRef.current;

    if (drag && e.pointerType === "mouse" && e.buttons === 0) dragRef.current = null;

    if (drag) {

      const pt = xyToPoint(e.clientX, e.clientY);

      if (pt) {

        const orig = dragOrigRef.current;

        if (orig) {

          if (!drag.moved) { drag.moved = true; past.current.push(drawings); future.current = []; }

          const grab = drag.grab ?? orig.points[0];

          setDrawings((ds) => ds.map((d) => {

            if (d.id !== drag.id) return d;

            if (drag.handle >= 0) { const pts = d.points.slice(); pts[drag.handle] = snapPoint(pt.time, pt.price); return { ...d, points: pts }; }

            const dt = pt.time - grab.time;

            const dp = pt.price - grab.price;

            return { ...d, points: orig.points.map((o) => ({ time: Math.round(o.time + dt), price: r2(o.price + dp) })) };

          }));

        }

      }

      return;

    }

    if (panRef.current && e.pointerId === panRef.current.pointerId) {

      const chart = chartRef.current;

      if (chart) {

        const p = panRef.current;

        const span = p.to - p.from;

        const dxBars = (e.clientX - p.startX) * (span / p.width);

        chart.timeScale().setVisibleLogicalRange({ from: (p.from - dxBars) as any, to: (p.to - dxBars) as any });

        clampView();

      }

      return;

    }

    if (e.pointerType === "mouse" && !e.buttons && !tool) {

      const hit = hitDrawing(e.clientX, e.clientY);

      setHoverCursor(hit ? (hit.handle >= 0 ? "move" : "move") : "default");

    }

  };

  const onOverlayPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {

    // Release ends the touch crosshair (legend returns to latest bar).

    window.clearTimeout(crossTouchRef.current.timer);

    if (crossTouchRef.current.active) {

      crossTouchRef.current.active = false;

      if (e.pointerType !== "mouse") setHover(null);

    }

    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size < 2) pinchRef.current = null;

    if (tool === "brush" && brushRef.current && brushRef.current.length > 1) {

      commitDrawings([...drawings, { id: `${Date.now()}-brush`, tool: "brush", points: brushRef.current, color: "#F59E0B", symbol }]);

      brushRef.current = null;

      finishTool();

      return;

    }

    brushRef.current = null;

    dragRef.current = null;

    dragOrigRef.current = null;

    panRef.current = null;

    drawPreviewRef.current = null;

    setDrawPreview(null);

  };

  const onOverlayPointerCancel = onOverlayPointerUp;

  const zoomBy = (dir: 1 | -1) => {

    const chart = chartRef.current; if (!chart) return;

    const ts = chart.timeScale();

    const range = ts.getVisibleLogicalRange();

    if (!range) { ts.fitContent(); return; }

    const count = barsRef.current.length || displayBars.length;

    const span = range.to - range.from;

    const mid = (range.from + range.to) / 2;

    const maxSpan = Math.max(30, count);

    let ns = dir === 1 ? span * 0.65 : span * 1.5;

    ns = Math.max(5, Math.min(maxSpan, ns));

    ts.setVisibleLogicalRange({ from: (mid - ns / 2) as any, to: (mid + ns / 2) as any });

  };

  /* Show the last `count` bars with ~8 bars of space right of the last

candle. Pure view change: never reloads data. */

  /* Range counts scaled so 6M on 1D gives ~17px/bar at any width. */

  const countForRangeKey = useCallback((key: RangeKey) => {

    const total = barsRef.current.length;

    const base = barsForTargetSpacing(holderRef.current?.clientWidth || 0, Math.max(total, 120));

    if (key === "6M") return base;

    return Math.round(RANGE_BARS[key as Exclude<RangeKey, "ALL">] * (base / 120));

  }, []);

  const setVisibleBars = useCallback((count: number) => {

    const chart = chartRef.current;

    const list = barsRef.current;

    if (!chart || !list.length) return;

    const n = Math.max(1, Math.min(list.length, Math.round(count)));

const to = (list.length - 1) + rightSpaceForWidth(holderRef.current?.clientWidth || 0);

    const from = to - n;

    try { chart.timeScale().setVisibleLogicalRange({ from: from as never, to: to as never }); } catch { /* optional */ }

  }, []);

  const fitAll = () => {

    const chart = chartRef.current;

    if (!chart) return;

    try { chart.timeScale().fitContent(); } catch { /* optional */ }

  };

  /* Reset view = default range for the current timeframe (spec section 1). */

  const resetToDefaultView = useCallback(() => {

    const res = resolutionRef.current;

    const key = defaultRangeKeyForRes(res);

    setRangeKey(key);

    const total = barsRef.current.length;

    if (!total) return;

    if (key === "ALL") fitAll();

    else if (isIntradayRes(res)) setVisibleBars(defaultBarsForRes(res, total));

    else setVisibleBars(key === "6M" && res === "1D" ? countForRangeKey(key) : Math.min(total, RANGE_BARS[key]));

  }, [setVisibleBars, countForRangeKey]);

  /* Range buttons 1M..ALL: set the visible range only. */

  const applyRange = useCallback((key: RangeKey) => {

    setRangeKey(key);

    const total = barsRef.current.length;

    if (!total) return;

    if (key === "ALL") fitAll();

    else setVisibleBars(key === "6M" ? countForRangeKey(key) : Math.min(total, RANGE_BARS[key]));

  }, [setVisibleBars, countForRangeKey]);

  const updateDrawing = (id: string, patch: Partial<Drawing>) => {

    // record one history step per edit burst (a colour drag must not flood undo)

    const now = Date.now();

    const le = lastEditRef.current;

    if (!le || le.id !== id || now - le.t > 800) { past.current.push(drawings); future.current = []; }

    lastEditRef.current = { id, t: now };

    setDrawings((ds) => ds.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  };

  const deleteDrawing = (id: string) => {

    const tgt = drawings.find((d) => d.id === id);

    if (!tgt || drawLocked || tgt.locked) return;

    commitDrawings(drawings.filter((d) => d.id !== id));

    if (selectedDrawing === id) setSelectedDrawing(null);

  };

  const duplicateDrawing = (id: string) => {

    const src = drawings.find((d) => d.id === id);

    if (!src) return;

    const dt = src.points.length > 1 ? (src.points[1].time - src.points[0].time) * 0.1 || 86400 : 86400;

    const dp = src.points.length > 1 ? (src.points[1].price - src.points[0].price) * 0.05 : 0;

    const copy: Drawing = {

      ...src,

      id: `${Date.now()}-copy`,

      locked: false,

      points: src.points.map((p) => ({ time: p.time + dt, price: r2(p.price + dp) })),

    };

    commitDrawings([...drawings, copy]);

    setSelectedDrawing(copy.id);

  };

  const toggleWatch = (sym: string) => setWatchlist((w) => (w.includes(sym) ? w.filter((x) => x !== sym) : [...w, sym].slice(0, 40)));

  const addAlertAt = (price: number | null) => {

    if (price == null || !isFinite(price)) return;

    const lastC = bars[bars.length - 1]?.c;

    const cond = lastC == null ? "Cross" : price >= lastC ? "Above" : "Below";

    setAlerts((a) => [{ id: `${Date.now()}`, symbol, price: r2(price), cond, msg: `${symbol} ${cond} ${r2(price)}` }, ...a].slice(0, 50));

    setRightPanel(true);

  };

  const undo = () => {

    const prev = past.current.pop();

    if (!prev) return;

    future.current.push(drawings);

    setDrawings(prev);

  };

  const redo = () => {

    const next = future.current.pop();

    if (!next) return;

    past.current.push(drawings);

    setDrawings(next);

  };

  /* ── symbol search ── */

  useEffect(() => {

    if (!searchOpen) return;

    const id = setTimeout(async () => {

      try {

        const res = await fetch(`/api/chart/udf/search?query=${encodeURIComponent(query)}&limit=25`);

        const json = await res.json();

        setResults(Array.isArray(json) ? json : []);

      } catch {

        setResults([]);

      }

    }, 200);

    return () => clearTimeout(id);

  }, [query, searchOpen]);

  const pickSymbol = (sym: string) => {

    if (searchOpen === "compare") setCompare((c) => (c.includes(sym) ? c : [...c, sym].slice(0, 3)));

    else {

      setSymbol(sym);

      if (INDEX_NAMES.includes(sym.toUpperCase())) { setKind("index"); setResolution("1D"); }

    }

    setSearchOpen(null);

    setQuery("");

  };

  /* ── indicators ── */

  const addIndicator = (key: string) => {

    const def = CATALOG.find((c) => c.key === key);

    if (!def || !def.available) return;

    const id = `${key}-${Date.now()}`;

    setIndicators((list) => [

      ...list,

      {

        id,

        key,

        name: def.length ? `${def.name} (${def.length})` : def.name,

        pane: def.pane,

        length: def.length ?? 14,

        mult: def.mult,

        color: DEFAULT_INDICATOR_COLORS[key] ?? PALETTE[list.length % PALETTE.length],

        visible: true,

      },

    ]);

    setOpenMenu(null);

  };

  const removeIndicator = (id: string) => setIndicators((list) => list.filter((i) => i.id !== id));

  /* keep the "(length)" suffix in the legend in sync with the settings.

     The smartbuysell instance was renamed (id preserved) — migrate any

     saved instance still carrying the old "Smart Buy/Sell" label. */

  const indLabel = (ind: IndicatorInstance) => {

    if (ind.key === "smartbuysell") return "Smart Signals";

    return /\(\d+\)$/.test(ind.name) ? ind.name.replace(/\(\d+\)$/, `(${ind.length})`) : ind.name;

  };

  const updateIndicator = (id: string, patch: Partial<IndicatorInstance>) =>

    setIndicators((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  /* ── fullscreen ── */

  const toggleFullscreen = async () => {

    const el = wrapRef.current;

    if (!el) return;

    const target = isMobileView ? wrapHolderRef.current ?? el : el;

    try {

      if (document.fullscreenElement) await document.exitFullscreen();

      else await target.requestFullscreen();

    } catch { /* CSS expanded layout still applies */ }

  };

  /* Expand/minimise: same mounted chart, no reload, so drawings,

     indicators and timeframe are preserved exactly. */

  const toggleMobileExpanded = async () => {

    if (!mobileExpanded) {

      setMobileExpanded(true);

      setMobileToolsOpen(true);

      setLeftToolsOpen(true);

      setDrawHint(false);

    } else {

      setMobileExpanded(false);

      setTool(null);

      setToolVariant(null);

      setRightPanel(false);

      setBottomOpen(false);

      setTextDraft(null);

    }

    await toggleFullscreen();

  };

  /* While the mobile chart is small, drawing tools stay off. */

  const toolsAllowed = !isMobileView || mobileExpanded;

  useEffect(() => { if (isMobileView && !mobileExpanded && (tool || toolVariant)) { setTool(null); setToolVariant(null); } }, [isMobileView, mobileExpanded, tool, toolVariant]);

  const toolsBlocked = useCallback(() => {

    if (!toolsAllowed) {

      setDrawHint(true);

      window.setTimeout(() => setDrawHint(false), 2500);

      return true;

    }

    return false;

  }, [toolsAllowed]);

  const filteredCatalog = useMemo(() => {

    const q = indQuery.trim().toLowerCase();

    return CATALOG.filter((c) => !q || c.name.toLowerCase().includes(q) || c.key.includes(q));

  }, [indQuery]);

  const grouped = useMemo(() => {

    const out: Record<string, typeof filteredCatalog> = {};

    if (!indQuery.trim() && favIndicators.length) {

      const favs = CATALOG.filter((c) => favIndicators.includes(c.key));

      if (favs.length) out["★ Favorites"] = favs;

    }

    for (const c of filteredCatalog) {

      out[c.category] = out[c.category] ?? [];

      out[c.category].push(c);

    }

    return out;

  }, [filteredCatalog, favIndicators, indQuery]);

  const trendInfo = useMemo(() => {

    if (bars.length < 60) return null;

    try {

      const closes = bars.map((b) => b.c);

      const byT = (pts: Array<{ time: number; value: number }>) => {

        const mp = new Map(pts.map((pp) => [pp.time, pp.value] as const));

        return bars.map((b) => mp.get(b.t) ?? null);

      };

      const at = (arr: Array<number | null>, i: number) => (i >= 0 && i < arr.length ? arr[i] : null);

      const i = bars.length - 1;

      const e9 = byT(ema(bars, 9)); const e21 = byT(ema(bars, 21)); const e50 = byT(ema(bars, 50)); const e200 = byT(ema(bars, 200));

      const adxV = (() => { try { const a = adx(bars, 14) as unknown as Array<{ time: number; value: number }>; return byT(a.map((x) => ({ time: x.time, value: (x as { adx?: number }).adx ?? x.value }))); } catch { return bars.map(() => null); } })();

      const st = (() => { try { const sres = supertrend(bars, 10, 3) as unknown as Array<{ time: number; dir?: number; value: number }>; return byT(sres.map((x) => ({ time: x.time, value: x.dir ?? x.value }))); } catch { return bars.map(() => null); } })();

      const atrV = byT(atr(bars, 14));

      const tmaSlope = (() => {

        const p = Math.max(0, i - 5);

        const avg = (k: number) => { const a = bars.slice(Math.max(0, k - 9), k + 1); return a.length ? a.reduce((x, b) => x + b.c, 0) / a.length : closes[i]; };

        return avg(i) - avg(p);

      })();

      const swings = majorSwings(bars, atrV);

      const cls: TrendClass = classifyTrend(bars, i, {

        ema9: at(e9, i), ema21: at(e21, i), ema50: at(e50, i), ema200: at(e200, i),

        adx: adxV[i], tmaSlope, stDir: st[i], swings,

      });

      const sigs = earlyBuySellSignals(bars);

      const lastSig = sigs.length ? sigs[sigs.length - 1] : null;

      return { cls, adx: adxV[i], ema21: at(e21, i), ema50: at(e50, i), ema200: at(e200, i), lastSig, sigCount: sigs.length, sigs: sigs.slice(-8) };

    } catch { return null; }

  }, [bars]);

  const trendLabel = (c: TrendClass | null | undefined) => c === "strongBullish" ? "Strong Bullish" : c === "weakBullish" ? "Weak Bullish" : c === "strongBearish" ? "Strong Bearish" : c === "weakBearish" ? "Weak Bearish" : c === "potentialReversal" ? "Potential Reversal" : "Sideways";

  const last = bars[bars.length - 1] ?? null;

  // Crosshair is always live: hover (or touch pin) wins, else latest bar.

  const shown = hover ?? last;

  hoverBarRef.current = shown;

  const dark = theme === "dark";

  barsRef.current = bars;

  replayOnRef.current = replayOn;

  /* Indicator values per bar, shown in the legend bar above the chart.

     Memoised by bars+indicators so hovering only does a time lookup. */

  const indicatorValueSeries = useMemo(() => {

    const out: Record<string, Array<{ label: string; pts: Pt[] }>> = {};

    if (!bars.length) return out;

    for (const ind of indicators) {

      if (!ind.visible) continue;

      const L = ind.length;

      switch (ind.key) {

        case "sma": out[ind.id] = [{ label: "", pts: sma(displayBars, L) }]; break;

        case "ema": out[ind.id] = [{ label: "", pts: ema(displayBars, L) }]; break;

        case "wma": out[ind.id] = [{ label: "", pts: wma(displayBars, L) }]; break;

        case "hma": out[ind.id] = [{ label: "", pts: hma(displayBars, L) }]; break;

        case "vwap": out[ind.id] = [{ label: "", pts: vwap(displayBars) }]; break;

        case "supertrend": { const st = supertrend(displayBars, L, ind.mult ?? 3); out[ind.id] = [{ label: "ST", pts: [...st.up, ...st.down].sort((a, b) => a.time - b.time) }]; break; }

        case "bb": { const b = bollinger(displayBars, L, ind.mult ?? 2); out[ind.id] = [{ label: "U", pts: b.upper }, { label: "Mid", pts: b.basis }, { label: "L", pts: b.lower }]; break; }

        case "donchian": { const d = donchian(displayBars, L); out[ind.id] = [{ label: "U", pts: d.upper }, { label: "L", pts: d.lower }]; break; }

        case "keltner": { const k = keltner(displayBars, L, ind.mult ?? 2); out[ind.id] = [{ label: "Mid", pts: k.mid }, { label: "U", pts: k.upper }, { label: "L", pts: k.lower }]; break; }

        case "rsi": out[ind.id] = [{ label: "", pts: rsi(displayBars, 14) }]; break;

        case "macd": { const m = macd(displayBars); out[ind.id] = [{ label: "MACD", pts: m.macd }, { label: "Signal", pts: m.signal }, { label: "Hist", pts: m.hist }]; break; }

        case "stoch": { const s = stochastic(displayBars, L, 3); out[ind.id] = [{ label: "%K", pts: s.k }, { label: "%D", pts: s.d }]; break; }

        case "cci": out[ind.id] = [{ label: "", pts: cci(displayBars, L) }]; break;

        case "roc": out[ind.id] = [{ label: "", pts: roc(displayBars, L) }]; break;

        case "williams": out[ind.id] = [{ label: "", pts: williamsR(displayBars, L) }]; break;

        case "ao": out[ind.id] = [{ label: "", pts: awesomeOscillator(displayBars) }]; break;

        case "trix": out[ind.id] = [{ label: "", pts: trix(displayBars, L) }]; break;

        case "ppo": out[ind.id] = [{ label: "", pts: ppo(displayBars) }]; break;

        case "obv": out[ind.id] = [{ label: "", pts: obv(displayBars) }]; break;

        case "mfi": out[ind.id] = [{ label: "", pts: mfi(displayBars, L) }]; break;

        case "cmf": out[ind.id] = [{ label: "", pts: cmf(displayBars, L) }]; break;

        case "ad": out[ind.id] = [{ label: "", pts: accumulationDistribution(displayBars) }]; break;

        case "force": out[ind.id] = [{ label: "", pts: forceIndex(displayBars, L) }]; break;

        case "volosc": out[ind.id] = [{ label: "", pts: volumeOscillator(displayBars) }]; break;

        case "atr": out[ind.id] = [{ label: "", pts: atr(displayBars, L) }]; break;

        case "stdev": out[ind.id] = [{ label: "", pts: stdev(displayBars, L) }]; break;

        case "hv": out[ind.id] = [{ label: "", pts: historicalVolatility(displayBars, L) }]; break;

        case "ichimoku": { const ic = ichimoku(displayBars); out[ind.id] = [{ label: "Tenkan", pts: ic.tenkan }, { label: "Kijun", pts: ic.kijun }, { label: "SenkouA", pts: ic.senkouA }, { label: "SenkouB", pts: ic.senkouB }, { label: "Chikou", pts: ic.chikou }]; break; }

        case "psar": out[ind.id] = [{ label: "", pts: psar(displayBars) }]; break;

        case "adx": { const dx = adx(displayBars, L); out[ind.id] = [{ label: "ADX", pts: dx.adx }, { label: "+DI", pts: dx.plusDi }, { label: "-DI", pts: dx.minusDi }]; break; }

        case "aroon": { const ar = aroon(displayBars, L); out[ind.id] = [{ label: "Up", pts: ar.up }, { label: "Down", pts: ar.down }]; break; }

        case "uo": out[ind.id] = [{ label: "", pts: ultimateOscillator(displayBars) }]; break;

        case "zigzag": out[ind.id] = [{ label: "", pts: zigzag(displayBars, 5) }]; break;

        case "fractals": { const fr = fractals(displayBars); out[ind.id] = [{ label: "Up", pts: fr.up }, { label: "Down", pts: fr.down }]; break; }

        case "dema": out[ind.id] = [{ label: "", pts: dema(displayBars, L) }]; break;

        case "tema": out[ind.id] = [{ label: "", pts: tema(displayBars, L) }]; break;

        case "kama": out[ind.id] = [{ label: "", pts: kama(displayBars, L) }]; break;

        case "vortex": { const vx2 = vortex(displayBars, L); out[ind.id] = [{ label: "+VI", pts: vx2.plus }, { label: "-VI", pts: vx2.minus }, { label: "Diff", pts: vx2.diff }]; break; }

        case "dpo": out[ind.id] = [{ label: "", pts: dpo(displayBars, L) }]; break;

        case "stochrsi": out[ind.id] = [{ label: "", pts: stochRsi(displayBars, L) }]; break;

        case "rvi": out[ind.id] = [{ label: "", pts: rvi(displayBars, L) }]; break;

        case "cmo": out[ind.id] = [{ label: "", pts: cmo(displayBars, L) }]; break;

        case "tsi": out[ind.id] = [{ label: "", pts: tsi(displayBars) }]; break;

        case "squeeze": out[ind.id] = [{ label: "", pts: squeezeMomentum(displayBars) }]; break;

        case "kvo": { const kv2 = kvo(displayBars); out[ind.id] = [{ label: "KVO", pts: kv2.line }, { label: "Signal", pts: kv2.signal }, { label: "Hist", pts: kv2.hist }]; break; }

        case "eom": out[ind.id] = [{ label: "", pts: eom(displayBars, L) }]; break;

        case "nvi": out[ind.id] = [{ label: "", pts: nvi(displayBars) }]; break;

        case "elderray": { const er3 = elderRay(displayBars, L); out[ind.id] = [{ label: "Bull", pts: er3.bull }, { label: "Bear", pts: er3.bear }]; break; }

        case "volume": out[ind.id] = [{ label: "Vol", pts: displayBars.map((b) => ({ time: b.t, value: b.v })) }]; break;

        case "volma": out[ind.id] = [{ label: "Vol", pts: displayBars.map((b) => ({ time: b.t, value: b.v })) }, { label: "MA", pts: sma(displayBars.map((b) => ({ ...b, c: b.v })), L) }]; break;

        case "vwma": out[ind.id] = [{ label: "", pts: vwma(displayBars, L) }]; break;

        case "alligator": { const al2 = alligator(displayBars); out[ind.id] = [{ label: "Jaw", pts: al2.jaw }, { label: "Teeth", pts: al2.teeth }, { label: "Lips", pts: al2.lips }]; break; }

        case "momentum": out[ind.id] = [{ label: "", pts: momentum(displayBars, L) }]; break;

        case "dmi": { const dm2 = dmi(displayBars, L); out[ind.id] = [{ label: "+DI", pts: dm2.plus }, { label: "-DI", pts: dm2.minus }, { label: "DX", pts: dm2.dx }]; break; }

        case "chaikin": out[ind.id] = [{ label: "", pts: chaikinOscillator(displayBars) }]; break;

        case "rvol": out[ind.id] = [{ label: "", pts: rvol(displayBars, L) }]; break;

        case "chandelier": { const ch2 = chandelierExit(displayBars, L, ind.mult ?? 3); out[ind.id] = [{ label: "Long", pts: ch2.long }, { label: "Short", pts: ch2.short }]; break; }

        case "bbwidth": out[ind.id] = [{ label: "", pts: bbWidth(displayBars, L, ind.mult ?? 2) }]; break;

        case "vwapbands": { const vb2 = vwapBands(displayBars, ind.mult ?? 1); out[ind.id] = [{ label: "VWAP", pts: vb2.vwap }, { label: "U", pts: vb2.upper }, { label: "L", pts: vb2.lower }]; break; }

        case "anchoredvwap": out[ind.id] = [{ label: "", pts: anchoredVwap(displayBars) }]; break;

        case "linreg": { const lr2 = linRegChannel(displayBars, L, ind.mult ?? 2); out[ind.id] = [{ label: "Mid", pts: lr2.mid }, { label: "U", pts: lr2.upper }, { label: "L", pts: lr2.lower }]; break; }

        case "mcginley": out[ind.id] = [{ label: "", pts: mcgInley(displayBars, L) }]; break;

        case "volstop": { const vs2 = volatilityStop(displayBars, L, ind.mult ?? 3); out[ind.id] = [{ label: "Long", pts: vs2.long }, { label: "Short", pts: vs2.short }]; break; }

        case "ttmsqueeze": out[ind.id] = [{ label: "On(1)", pts: ttmSqueeze(displayBars) }]; break;

        case "prevday": { const lv2 = prevDayLevels(displayBars); out[ind.id] = [{ label: "PDH", pts: lv2.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdh })) }, { label: "PDL", pts: lv2.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdl })) }]; break; }

        case "prevweek": { const lv3 = prevWeekLevels(displayBars); out[ind.id] = [{ label: "PWH", pts: lv3.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdh })) }, { label: "PWL", pts: lv3.filter((x): x is { time: number; pdh: number; pdl: number } => !!x).map((x) => ({ time: x.time, value: x.pdl })) }]; break; }

        case "swinghl": { const sw2 = fractals(displayBars); out[ind.id] = [{ label: "SH", pts: sw2.up }, { label: "SL", pts: sw2.down }]; break; }

        case "volprofile": { const rows = volumeProfile(displayBars); const poc = rows.find((r) => r.poc); out[ind.id] = poc && displayBars.length ? [{ label: "POC", pts: [{ time: displayBars[displayBars.length - 1].t, value: Math.round(((poc.lo + poc.hi) / 2) * 100) / 100 }] }] : []; break; }

        case "mktstruct": { const ms2 = marketStructure(displayBars); out[ind.id] = [{ label: "Last", pts: ms2.length ? [{ time: ms2[ms2.length - 1].time, value: ms2[ms2.length - 1].price }] : [] }]; break; }

        case "candlesig": { const cps = candlePatterns(displayBars); out[ind.id] = cps.length ? [{ label: cps[cps.length - 1].name, pts: [{ time: cps[cps.length - 1].time, value: cps[cps.length - 1].price }] }] : []; break; }

        case "zlema": out[ind.id] = [{ label: "", pts: zlema(displayBars, L) }]; break;

        case "alma": out[ind.id] = [{ label: "", pts: alma(displayBars, L) }]; break;

        case "frama": out[ind.id] = [{ label: "", pts: frama(displayBars, L) }]; break;

        case "vidya": out[ind.id] = [{ label: "", pts: vidya(displayBars, L) }]; break;

        case "lsma": out[ind.id] = [{ label: "", pts: lsma(displayBars, L) }]; break;

        case "tma": out[ind.id] = [{ label: "", pts: tma(displayBars, L) }]; break;

        case "smma": out[ind.id] = [{ label: "", pts: smma(displayBars, L) }]; break;

        case "rma": out[ind.id] = [{ label: "", pts: rma(displayBars, L) }]; break;

        case "maribbon": out[ind.id] = maRibbon(displayBars).map((r) => ({ label: r.label, pts: r.pts })); break;

        case "tii": out[ind.id] = [{ label: "", pts: tii(displayBars) }]; break;

        case "aroonosc": out[ind.id] = [{ label: "", pts: aroonOsc(displayBars, L) }]; break;

        case "stc": out[ind.id] = [{ label: "", pts: stc(displayBars) }]; break;

        case "ttf": out[ind.id] = [{ label: "", pts: ttf(displayBars, L) }]; break;

        case "elderimpulse": out[ind.id] = [{ label: "", pts: elderImpulse(displayBars) }]; break;

        case "chandekroll": { const ck2 = chandeKroll(displayBars, L); out[ind.id] = [{ label: "Long", pts: ck2.long }, { label: "Short", pts: ck2.short }]; break; }

        case "gannhilo": out[ind.id] = [{ label: "", pts: gannHiLo(displayBars, L) }]; break;

        case "ssl": { const sl2 = sslChannel(displayBars, L); out[ind.id] = [{ label: "High", pts: sl2.high }, { label: "Low", pts: sl2.low }]; break; }

        case "halftrend": out[ind.id] = [{ label: "", pts: halfTrend(displayBars, L) }]; break;

        case "trendmagic": { const tm3 = trendMagic(displayBars); out[ind.id] = [{ label: "Up", pts: tm3.up }, { label: "Down", pts: tm3.down }]; break; }

        case "supersmoother": out[ind.id] = [{ label: "", pts: superSmoother(displayBars, L) }]; break;

        case "coral": out[ind.id] = [{ label: "", pts: coral(displayBars, L) }]; break;

        case "smierg": out[ind.id] = [{ label: "", pts: smiErgodic(displayBars, L) }]; break;

        case "rangefilter": { const rf2 = rangeFilter(displayBars, L); out[ind.id] = [{ label: "Filter", pts: rf2.filter }, { label: "Upper", pts: rf2.upper }, { label: "Lower", pts: rf2.lower }]; break; }

        case "qqe": { const qq2 = qqe(displayBars, L); out[ind.id] = [{ label: "QQE", pts: qq2.qqe }, { label: "Signal", pts: qq2.signal }, { label: "Hist", pts: qq2.hist }]; break; }

        case "most": out[ind.id] = [{ label: "", pts: mostStop(displayBars, L) }]; break;

        case "vhf": out[ind.id] = [{ label: "", pts: vhf(displayBars, L) }]; break;

        case "connorsrsi": out[ind.id] = [{ label: "", pts: connorsRsi(displayBars) }]; break;

        case "rmi": out[ind.id] = [{ label: "", pts: rmi(displayBars, L) }]; break;

        case "fisher": out[ind.id] = [{ label: "", pts: fisherTransform(displayBars, L) }]; break;

        case "stochmom": { const sm3 = smi(displayBars, L); out[ind.id] = [{ label: "K", pts: sm3.k }, { label: "D", pts: sm3.d }]; break; }

        case "qstick": out[ind.id] = [{ label: "", pts: qstick(displayBars, L) }]; break;

        case "kst": { const kk2 = kst(displayBars); out[ind.id] = [{ label: "KST", pts: kk2.line }, { label: "Signal", pts: kk2.signal }]; break; }

        case "coppock": out[ind.id] = [{ label: "", pts: coppock(displayBars) }]; break;

        case "pmo": out[ind.id] = [{ label: "", pts: pmo(displayBars, L) }]; break;

        case "laguerre": out[ind.id] = [{ label: "", pts: laguerreRsi(displayBars) }]; break;

        case "inertiax": out[ind.id] = [{ label: "", pts: inertia(displayBars, L) }]; break;

        case "twiggsmom": out[ind.id] = [{ label: "", pts: twiggsMomentum(displayBars, L) }]; break;

        case "chandeforecast": out[ind.id] = [{ label: "", pts: chandeForecast(displayBars, L) }]; break;

        case "bop": out[ind.id] = [{ label: "", pts: balanceOfPower(displayBars, L) }]; break;

        case "pvi": out[ind.id] = [{ label: "", pts: pvi(displayBars) }]; break;

        case "vpt": out[ind.id] = [{ label: "", pts: vpt(displayBars) }]; break;

        case "twiggsmf": out[ind.id] = [{ label: "", pts: twiggsMoneyFlow(displayBars) }]; break;

        case "demandidx": out[ind.id] = [{ label: "", pts: demandIndex(displayBars) }]; break;

        case "rvtime": out[ind.id] = [{ label: "", pts: rvolAtTime(displayBars, L) }]; break;

        case "udvol": out[ind.id] = [{ label: "", pts: upDownVolRatio(displayBars, L) }]; break;

        case "vwosc": out[ind.id] = [{ label: "", pts: vwapOscillator(displayBars) }]; break;

        case "intintensity": out[ind.id] = [{ label: "", pts: intradayIntensity(displayBars) }]; break;

        case "choppiness": out[ind.id] = [{ label: "", pts: choppiness(displayBars, L) }]; break;

        case "relvolidx": out[ind.id] = [{ label: "", pts: relVolIndex(displayBars, L) }]; break;

        case "chaikinvol": out[ind.id] = [{ label: "", pts: chaikinVolatility(displayBars, L) }]; break;

        case "ulcer": out[ind.id] = [{ label: "", pts: ulcerIndex(displayBars, L) }]; break;

        case "massidx": out[ind.id] = [{ label: "", pts: massIndex(displayBars) }]; break;

        case "hvperc": out[ind.id] = [{ label: "", pts: hvPercentile(displayBars, L) }]; break;

        case "volquality": out[ind.id] = [{ label: "", pts: volQuality(displayBars, L) }]; break;

        case "volratio": out[ind.id] = [{ label: "", pts: volRatio(displayBars, L) }]; break;

        case "garklass": out[ind.id] = [{ label: "", pts: garmanKlass(displayBars, L) }]; break;

        case "parkinson": out[ind.id] = [{ label: "", pts: parkinsonVol(displayBars, L) }]; break;

        case "yangzhang": out[ind.id] = [{ label: "", pts: yangZhang(displayBars, L) }]; break;

        case "donwidth": out[ind.id] = [{ label: "", pts: donchianWidth(displayBars, L) }]; break;

        case "squeezepro": out[ind.id] = [{ label: "On.Count", pts: squeezePro(displayBars) }]; break;

        case "rangeexp": out[ind.id] = [{ label: "", pts: rangeExpansion(displayBars, L) }]; break;

        case "zscore": out[ind.id] = [{ label: "", pts: zScore(displayBars, L) }]; break;

        case "linslope": out[ind.id] = [{ label: "", pts: linRegSlope(displayBars, L) }]; break;

        case "linr2": out[ind.id] = [{ label: "", pts: linRegR2(displayBars, L) }]; break;

        case "stderr": out[ind.id] = [{ label: "", pts: stdError(displayBars, L) }]; break;

        case "percrank": out[ind.id] = [{ label: "", pts: percentileRank(displayBars, L) }]; break;

        case "volpercrank": out[ind.id] = [{ label: "", pts: volPercentileRank(displayBars, L) }]; break;

        case "sharpe": out[ind.id] = [{ label: "", pts: rollingSharpe(displayBars, L) }]; break;

        case "sortino": out[ind.id] = [{ label: "", pts: rollingSortino(displayBars, L) }]; break;

        case "calmar": out[ind.id] = [{ label: "", pts: rollingCalmar(displayBars, L) }]; break;

        case "hurst": out[ind.id] = [{ label: "", pts: hurstExponent(displayBars, L) }]; break;

        case "fractalidx": out[ind.id] = [{ label: "", pts: fractalDimension(displayBars) }]; break;

        case "entropy": out[ind.id] = [{ label: "", pts: entropyIndicator(displayBars, L) }]; break;

        case "autocorr": out[ind.id] = [{ label: "", pts: autocorrelation(displayBars, L) }]; break;

        case "kalman": out[ind.id] = [{ label: "", pts: kalmanFilter(displayBars) }]; break;

        case "gaussianch": { const gc2 = gaussianChannel(displayBars, L); out[ind.id] = [{ label: "Mid", pts: gc2.mid }, { label: "Upper", pts: gc2.upper }, { label: "Lower", pts: gc2.lower }]; break; }

        case "beta": out[ind.id] = compare.length ? [{ label: "vs Compare", pts: betaCoeff(displayBars, compareBars[compare[0]] ?? [], L) }] : []; break;

        case "alpha": out[ind.id] = compare.length ? [{ label: "vs Compare", pts: alphaCoeff(displayBars, compareBars[compare[0]] ?? [], L) }] : []; break;

        case "corrcoef": out[ind.id] = compare.length ? [{ label: "vs Compare", pts: correlationCoeff(displayBars, compareBars[compare[0]] ?? [], L) }] : []; break;

        case "covcoef": out[ind.id] = compare.length ? [{ label: "vs Compare", pts: covarianceCoeff(displayBars, compareBars[compare[0]] ?? [], L) }] : []; break;

        case "relperf": out[ind.id] = compare.length ? [{ label: "vs Compare %", pts: relPerformance(displayBars, compareBars[compare[0]] ?? []) }] : []; break;

        case "turnmom": out[ind.id] = [{ label: "", pts: turnoverMomentum(displayBars) }]; break;

        case "liqscore": out[ind.id] = [{ label: "", pts: liquidityScore(displayBars) }]; break;

        case "consdays": out[ind.id] = [{ label: "", pts: consecutiveDays(displayBars) }]; break;

        default: break;

      }

    }

    return out;

  }, [displayBars, indicators]);

  const lookupPt = (pts: Pt[], t: number): number | null => {

    let lo = 0, hi = pts.length - 1;

    while (lo <= hi) {

      const mid = (lo + hi) >> 1;

      if (pts[mid].time === t) return pts[mid].value;

      if (pts[mid].time < t) lo = mid + 1; else hi = mid - 1;

    }

    return null;

  };

  const indValueText = (ind: IndicatorInstance): string => {

    if (ind.key === "cpr") {

      const cp = cprLevels(displayBars);

      return cp ? `P ${fmtVal(cp.p)} · TC ${fmtVal(cp.tc)} · BC ${fmtVal(cp.bc)} · Width ${fmtVal(cp.width)}` : "";

    }

    if (ind.key === "camarilla") {

      const cm = camarillaLevels(displayBars);

      return cm ? `P ${fmtVal(cm.p)} · R1 ${fmtVal(cm.r1)} · R2 ${fmtVal(cm.r2)} · R3 ${fmtVal(cm.r3)} · S1 ${fmtVal(cm.s1)} · S2 ${fmtVal(cm.s2)} · S3 ${fmtVal(cm.s3)}` : "";

    }

    if (ind.key === "fibauto") {

      if (displayBars.length < 2) return "";

      const lastN = displayBars.slice(-250);

      const hi = Math.max(...lastN.map((b) => b.h));

      const lo = Math.min(...lastN.map((b) => b.l));

      return [0.236, 0.382, 0.5, 0.618, 0.786].map((f) => `${(f * 100).toFixed(1)}% ${fmtVal(hi - (hi - lo) * f)}`).join(" · ");

    }

    if (ind.key === "pivot") {

      const pv = pivotLevels(displayBars);

      return pv ? `P ${fmtVal(pv.p)} · R1 ${fmtVal(pv.r1)} · R2 ${fmtVal(pv.r2)} · R3 ${fmtVal(pv.r3)} · S1 ${fmtVal(pv.s1)} · S2 ${fmtVal(pv.s2)} · S3 ${fmtVal(pv.s3)}` : "";

    }

    const series = indicatorValueSeries[ind.id];

    if (!series || !shown) return "";

    const parts: string[] = [];

    for (const s of series) {

      const v = lookupPt(s.pts, shown.t);

      if (v != null) parts.push(s.label ? `${s.label} ${fmtVal(v)}` : fmtVal(v));

    }

    return parts.join(" · ");

  };

  const shownVol = shown ? (bars.find((b) => b.t === shown.t)?.v ?? shown.v) : 0;

  const shownVolText = shown && shownVol > 0 ? fmtVal(shownVol) : "—";

  /* RSI/MACD sync check: the value in the legend and the pane's last point

     come from the same bars, the same period and the same function, so they

     must match. If not, show a sync error instead of a wrong number. */

  const syncInfo = useMemo(() => {

    const src = displayBarsForReplay;

    if (!src.length) return null;

    const rp = rsi(src, 14);

    const mp = macd(src);

    const rLast = rp.length ? rp[rp.length - 1].value : null;

    const mLast = mp.macd.length ? mp.macd[mp.macd.length - 1].value : null;

    const sLast = mp.signal.length ? mp.signal[mp.signal.length - 1].value : null;

    const hLast = mp.hist.length ? mp.hist[mp.hist.length - 1].value : null;

    return { rsi: rLast, macd: mLast, signal: sLast, hist: hLast, bars: src.length, lastT: src[src.length - 1].t };

  }, [displayBarsForReplay]);

  const rsiSyncOk = !syncInfo || syncInfo.rsi == null || (() => {

    const series = indicatorValueSeries[indicators.find((i) => i.key === "rsi" && i.visible)?.id ?? ""];

    const pts = series?.[0]?.pts;

    const lv = pts?.length ? pts[pts.length - 1].value : null;

    return lv == null || Math.abs(lv - syncInfo.rsi) < 0.005;

  })();

  /* Heikin Ashi candles are smoothed. To keep the held bar true, show the

     real bar OHLC in the legend when Heikin Ashi is active. */

  const shownDisplay = chartType === "heikin" && shown ? (() => { const ha = heikinAshi(bars).find((b) => b.t === shown.t); return ha ?? shown; })() : shown;

  const selDrawing = drawings.find((d) => d.id === selectedDrawing) ?? null;

  const selLocked = drawLocked || !!selDrawing?.locked;

  const selIsFib = !!selDrawing && (selDrawing.tool === "fib" || selDrawing.tool === "fibext" || selDrawing.tool === "fibchannel");

  const FLYOUTS: Record<string, Array<{ key: string; name: string }>> = {

    cursors: [{ key: "cross", name: "Cross" }, { key: "dot", name: "Dot" }, { key: "arrow", name: "Arrow" }, { key: "eraser", name: "Eraser" }],

    trend: [{ key: "trend", name: "Trend Line" }, { key: "ray", name: "Ray" }, { key: "ext", name: "Extended Line" }, { key: "hline", name: "Horizontal Line" }, { key: "hray", name: "Horizontal Ray" }, { key: "vline", name: "Vertical Line" }, { key: "channel", name: "Parallel Channel" }],

    fib: [{ key: "fib", name: "Fib Retracement" }, { key: "fibext", name: "Fib Extension" }, { key: "fibchannel", name: "Fib Channel" }, { key: "gann", name: "Gann Fan" }],

    shapes: [{ key: "rect", name: "Rectangle" }, { key: "ellipse", name: "Ellipse" }, { key: "triangle", name: "Triangle" }, { key: "brush", name: "Brush" }, { key: "arrowmark", name: "Arrow" }],

    text: [{ key: "text", name: "Text" }, { key: "note", name: "Note" }, { key: "callout", name: "Callout" }],

    measure: [{ key: "ruler", name: "Ruler / Measure" }, { key: "pricerange", name: "Price Range" }, { key: "daterange", name: "Date Range" }, { key: "long", name: "Long Position" }, { key: "short", name: "Short Position" }, { key: "rr", name: "Risk/Reward" }],

  };

  const activateTool = (key: string) => {

    // Small mobile: a drawing tool tap expands the chart first, then

    // the tool works (same expanded toolsAllowed path as desktop).

    if (isMobileView && !mobileExpanded && key !== "cross") { void toggleMobileExpanded(); }

    if (key === "cross") { setTool(null); setToolVariant(null); setFlyout(null); return; }

    if (key === "dot" || key === "arrow" || key === "eraser") { setTool(null); setToolVariant(key); setPendingPoint(null); setFlyout(null); return; }

    pendingRef.current = null; drawPreviewRef.current = null; setTool(key); setToolVariant(null); setPendingPoint(null); setFlyout(null);

  };

  /* Drag a mobile tool panel by its ⤢ handle. Pointer capture, touch-none

     so the finger drag moves the panel instead of scrolling the page. */

  const dragPanelTo = (e: React.PointerEvent, setPos: (p: { x: number; y: number } | null) => void) => {

    const el = e.currentTarget as HTMLElement;

    const panel = el.closest("[data-toolpanel]") as HTMLElement | null;

    const wrap = wrapRef.current;

    if (!panel || !wrap) return;

    const startX = e.clientX, startY = e.clientY;

    const r0 = panel.getBoundingClientRect(), w0 = wrap.getBoundingClientRect();

    const ox = r0.left - w0.left, oy = r0.top - w0.top;

    try { el.setPointerCapture(e.pointerId); } catch { /* noop */ }

    const pid = e.pointerId;

    const move = (ev: PointerEvent) => {

      try {

        const live = panel.querySelector<HTMLElement>('[aria-label="Move tools panel"]');

        if (live && !(live as any).__dragCap) { try { live.setPointerCapture(pid); } catch { /* noop */ } (live as any).__dragCap = true; }

      } catch { /* noop */ }

      const w = wrap.getBoundingClientRect();

      const wMax = Math.max(0, w.width - panel.offsetWidth);

      const hMax = Math.max(0, w.height - panel.offsetHeight);

      const x = Math.min(wMax, Math.max(0, ox + (ev.clientX - startX)));

      const y = Math.min(hMax, Math.max(0, oy + (ev.clientY - startY)));

      setPos({ x, y });

    };

    const up = () => {

      window.removeEventListener("pointermove", move);

      window.removeEventListener("pointerup", up);

      window.removeEventListener("pointercancel", up);

      document.removeEventListener("pointermove", move);

      document.removeEventListener("pointerup", up);

      document.removeEventListener("pointercancel", up);

      el.removeEventListener("pointermove", move);

      el.removeEventListener("pointerup", up);

      el.removeEventListener("pointercancel", up);

    };

    window.addEventListener("pointermove", move);

    window.addEventListener("pointerup", up);

    window.addEventListener("pointercancel", up);

    document.addEventListener("pointermove", move);

    document.addEventListener("pointerup", up);

    document.addEventListener("pointercancel", up);

    el.addEventListener("pointermove", move);

    el.addEventListener("pointerup", up);

    el.addEventListener("pointercancel", up);

  };

  const panelHandle = (setPos: (p: { x: number; y: number } | null) => void) => (

    <button type="button" aria-label="Move tools panel" title="Drag to move" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); dragPanelTo(e, setPos); }} onClick={(e) => e.stopPropagation()} className="grid h-8 w-11 touch-none place-items-center rounded text-foreground/70 hover:bg-primary/15" style={{ cursor: "grab" }}>⤢</button>

  );

  const btn = (active = false) =>

    `px-1.5 py-0.5 whitespace-nowrap rounded text-[11px] font-semibold transition ${

      active

        ? "bg-primary text-text-inverse"

        : dark

          ? "text-muted hover:bg-surface-hover hover:text-foreground"

          : "text-muted hover:bg-surface-hover hover:text-foreground"

    }`;

  const menu = `absolute z-40 mt-1 min-w-[160px] rounded-lg border p-1 shadow-xl ${

    dark ? "border-border bg-surface text-foreground" : "border-border bg-surface text-foreground"

  }`;

  return (

    <section

      ref={wrapRef}

      className={`glass-panel relative mx-auto w-full max-w-full overflow-hidden ${fill ? "flex h-full min-h-0 flex-col rounded-none border-0" : "rounded-md"} ${isMobileView && mobileExpanded ? "fixed inset-0 z-[70] flex flex-col bg-surface" : ""} ${dark ? "" : ""}`}

    >

    <div

      ref={wrapHolderRef}

      className={isMobileView && mobileExpanded ? "flex h-full min-h-0 flex-1 flex-col bg-surface" : "contents"}

    >

      {/* indicator menu */}

      {openMenu === "ind" && (

        <div className="fixed inset-0 z-[80] flex items-start justify-center bg-background/40 p-3 pt-20" onClick={() => setOpenMenu(null)}>

          <div

            onClick={(e) => e.stopPropagation()}

            className={`w-full max-w-md rounded-lg border p-2 shadow-2xl ${dark ? "border-border bg-surface text-foreground" : "border-border bg-surface text-foreground"}`}

          >

            <div className="mb-1 flex items-center justify-between">

              <span className="text-[11px] font-bold">Indicators</span>

              <button onClick={() => setOpenMenu(null)} className="text-[11px] opacity-60">✕</button>

            </div>

            <input

              autoFocus

              value={indQuery}

              onChange={(e) => setIndQuery(e.target.value)}

              placeholder="Search indicators…"

              className={`mb-2 w-full rounded border px-2 py-1.5 text-[12px] outline-none ${dark ? "border-border bg-surface-2 text-text-inverse" : "border-border bg-surface text-foreground"}`}

            />

            <div className="max-h-[320px] overflow-y-auto">

              {Object.entries(grouped).map(([cat, list]) => (

                <div key={cat} className="mb-2">

                  <div className={`px-1 text-[9px] font-bold uppercase tracking-wider ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>{cat}</div>

                  {list.map((c) => {

                    const inst = indicators.find((i) => i.key === c.key);

                    const checked = !!inst;

                    return (

                    <button

                      key={c.key}

                      disabled={!c.available}

                      onClick={() => { if (!c.available) return; if (checked) removeIndicator(inst!.id); else addIndicator(c.key); }}

                      title={c.note}

                      className={`flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-[11px] ${

                        c.available ? "hover:bg-primary/15" : "cursor-not-allowed opacity-40"

                      }`}

                      aria-pressed={checked}

                    >

                      <span className="flex items-center gap-1.5"><input type="checkbox" readOnly checked={checked} disabled={!c.available} aria-label={c.name} />{c.name}</span>

                      <span className="flex items-center gap-1">

                        <span role="button" tabIndex={0} title={favIndicators.includes(c.key) ? "Remove favorite" : "Add favorite"}

                          onClick={(e) => { e.stopPropagation(); setFavIndicators((f) => f.includes(c.key) ? f.filter((k) => k !== c.key) : [...f, c.key]); }}

                          className={favIndicators.includes(c.key) ? "px-0.5 text-warning" : "px-0.5 text-muted"}>{favIndicators.includes(c.key) ? "★" : "☆"}</span>

                        {!c.available && <span className="text-[9px]">not built</span>}

                      </span>

                    </button>

                    );

                  })}

                </div>

              ))}

            </div>

          </div>

        </div>

      )}

      {/* symbol search */}

      {searchOpen && (

        <div className="fixed inset-0 z-[80] flex items-start justify-center bg-background/40 p-3 pt-24" onClick={() => setSearchOpen(null)}>

          <div

            onClick={(e) => e.stopPropagation()}

            className={`w-full max-w-md rounded-lg border p-2 shadow-2xl ${dark ? "border-border bg-surface" : "border-border bg-surface"}`}

          >

            <input

              autoFocus

              value={query}

              onChange={(e) => setQuery(e.target.value)}

              placeholder={searchOpen === "compare" ? "Add symbol to compare…" : "Search index first, then stock…"}

              className={`w-full rounded border px-2 py-1.5 text-[12px] outline-none ${dark ? "border-border bg-surface-2 text-text-inverse" : "border-border bg-surface text-foreground"}`}

            />

            <div className="mt-1 max-h-64 overflow-y-auto">

              {results.length === 0 ? (

                <div className={`px-2 py-4 text-center text-[11px] ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>

                  {query.trim() ? "No matching instrument" : "No indices found"}

                </div>

              ) : (

                (["index", "other"] as const).map((grp) => {

                  const list = results.filter((r) => (r.type === "index" ? "index" : "other") === grp);

                  if (!list.length) return null;

                  return (

                    <div key={grp} className="mb-1">

                      <div className="px-2 pt-1 text-[9px] font-bold uppercase tracking-wider text-muted">

                        {grp === "index" ? "Indices" : "Stocks & others"}

                      </div>

                      {list.map((r) => (

                        <button

                          key={r.symbol}

                          onClick={() => pickSymbol(r.symbol)}

                          className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15"

                        >

                          <span className="font-bold">{r.symbol}</span>

                          <span className={`ml-2 flex-1 truncate text-muted`}>{r.description}</span>

                          <span className={`ml-2 text-[9px] ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>{r.sector ?? r.type}</span>

                        </button>

                      ))}

                    </div>

                  );

                })

              )}

            </div>

          </div>

        </div>

      )}

      {/* ── app header (full chart page only; visual, reuses marketOpen) ── */}

      {fill && !isMobileView && (

        <div className="relative z-20 flex items-center gap-2 border-b border-border bg-surface px-2 py-1.5">

          <a href="/dashboard" className="text-[11px] font-bold text-muted hover:text-foreground">← Dashboard</a>

          <span className="flex items-center gap-1.5">

            <span className="grid h-5 w-5 place-items-center rounded bg-[#2563EB] text-[10px] font-black text-white">A</span>

            <span className="text-[11px] font-black tracking-wide text-foreground">ARTHAVED NEPSE</span>

          </span>

          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${marketOpen ? "bg-[#087A50] text-white" : "bg-surface-2 text-muted"}`}>{marketOpen ? "LIVE DATA" : "LAST DATA"}</span>

          <span className="ml-auto hidden text-[10px] text-muted sm:inline">NEPSE terminal · real stored data</span>

        </div>

      )}

      {/* ── toolbar (desktop / non-fill only) ── */}

      {!isMobileView && (

      <div className="chart-toolbar relative z-20 flex flex-wrap items-center gap-x-0.5 gap-y-0.5 border-b border-border/60 bg-surface px-1.5 py-1">

        <button onClick={() => setSearchOpen("symbol")} className="flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[12px] font-bold hover:bg-surface-hover/60">

          <span className="text-muted">⌕</span>

          <span className="text-foreground">{symbol}</span>

          <span className={`hidden max-w-[160px] truncate text-[10px] font-normal text-muted sm:inline`}>

            {symbolName}

          </span>

        </button>

        <div className="mx-0.5 flex items-center flex-wrap" role="group" aria-label="Timeframe">

          {TIMEFRAMES.map((tf) => {

            const disabled = !tf.enabled;

            const active = resolution === tf.key;

            return (

              <span key={tf.key} className="inline-flex items-center">

              <button

                disabled={disabled}

                title={disabled ? "Not available for this chart" : tf.label}

                onClick={() => { if (!disabled) { setResolution(tf.key as Resolution); setOpenMenu(null); } }}

                className={`whitespace-nowrap px-1.5 py-0.5 text-[11px] ${

                  active

                    ? "rounded bg-primary font-bold text-text-inverse"

                    : "rounded text-muted hover:bg-surface-hover hover:text-foreground"

                } ${disabled ? "cursor-not-allowed opacity-30" : ""}`}

              >

                {tf.label}

              </button>

              </span>

            );

          })}

        </div>

        <span className="mx-1 hidden h-4 w-px bg-border sm:block" />

        <span className="mx-0.5 hidden items-center gap-0.5 md:flex" role="group" aria-label="Visible range">

          {RANGE_KEYS.map((k) => (

            <button key={k} onClick={() => applyRange(k)} aria-pressed={rangeKey === k} className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] ${rangeKey === k ? "bg-[#d4af37] font-bold text-black" : "text-muted hover:bg-surface-hover hover:text-foreground"}`}>{k}</button>

          ))}

        </span>

        <span className="mx-1 hidden h-4 w-px bg-border sm:block" />

        <button onClick={() => setOpenMenu(openMenu === "type" ? null : "type")} className={btn()} title={chartTypeName(chartType)} aria-label={`Chart type: ${chartTypeName(chartType)}`}>

          <ChartTypeIcon t={chartType} active={false} /><span className="text-[8px]">▾</span>

        </button>

        <button onClick={() => setOpenMenu(openMenu === "ind" ? null : "ind")} className={btn()}>

          Indicators

        </button>

        <button onClick={() => setSearchOpen("compare")} className={btn(compare.length > 0)}>

          Compare

        </button>

        <button onClick={() => setOpenMenu(openMenu === "draw" ? null : "draw")} className={btn(tool !== null)}>

          Draw

        </button>

        <button onClick={() => { setRightPanel((v) => !v); }} className={btn(rightPanel)} title="Alerts / Watchlist panel">Alert</button>

        <button onClick={() => toggleWatch(symbol)} className={btn(watchlist.includes(symbol))} title="Add/remove current symbol from watchlist">{watchlist.includes(symbol) ? "★" : "☆"}</button>

        <button onClick={() => { setReplayOn((v) => !v); setReplayIdx(bars.length); }} className={btn(replayOn)} title="Replay">Replay</button>

        <button onClick={takeScreenshot} className={btn()} title="Screenshot / Save image">📷</button>

        <button onClick={undo} className={btn()} title="Undo drawing">↶</button>

        <button onClick={redo} className={btn()} title="Redo drawing">↷</button>

        <button onClick={() => setLayoutMenuOpen((v) => !v)} className={btn()} title="Save / load chart layout">Layout</button>

        <button onClick={() => { setBottomOpen((v) => !v); }} className={btn(bottomOpen)} title="Data window / bottom panel">Panel</button>

        <button onClick={() => setOpenMenu(openMenu === "settings" ? null : "settings")} className={btn()}>⚙</button>

        <button onClick={toggleFullscreen} className={btn()} title="Fullscreen chart">⛶</button>

        <button onClick={() => setExpanded((e) => !e)} className={btn()} title={expanded ? "Small chart" : "Big chart"}>{expanded ? "⟲" : "⤢"}</button>

        <span className={`ml-auto flex items-center gap-1.5 text-[9px] ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>

          {loadedAt && <span>Loaded {fmtDT(loadedAt)}</span>}

          <span className={marketOpen ? "font-bold text-profit" : "text-warning"}>{marketOpen ? "● Market open" : "● Market closed · last data"}</span>

          <span>{status === "ready" ? `${bars.length} bars · ${countdown}` : status === "loading" ? "loading" : "no data"}</span>

        </span>

      </div>

      )}

      {isMobileView && (

        <div className="relative z-30 flex items-center gap-1 border-b border-border bg-surface px-2" style={{ paddingTop: "max(0.375rem, env(safe-area-inset-top))", paddingBottom: "0.375rem", minHeight: "52px" }} role="toolbar" aria-label="Chart header">

          <a href="/dashboard" aria-label="Back to Dashboard" className="grid h-11 w-10 shrink-0 place-items-center rounded text-[18px] font-bold text-muted hover:text-foreground">←</a>

          <button onClick={() => { setTfOpen(false); setSearchOpen("symbol"); }} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-1 rounded px-1.5 text-left" aria-label="Search symbol">

            <span className="text-muted">⌕</span>

            <span className="truncate text-[13px] font-bold text-foreground">{symbol}</span>

          </button>

          <div className="relative shrink-0">

            <button onClick={() => setTfOpen((v) => !v)} aria-haspopup="menu" aria-expanded={tfOpen} className="flex min-h-[44px] items-center gap-1 rounded border border-border bg-surface-2 px-2.5 text-[12px] font-bold text-foreground" title="Timeframe">

              {TIMEFRAMES.find((t) => t.key === resolution)?.label ?? resolution}<span className="text-[9px]">▾</span>

            </button>

            {tfOpen && (

              <div className="fixed inset-0 z-[85]" onClick={() => setTfOpen(false)} role="menu" aria-label="Timeframe">

                <div className="absolute right-2 top-[52px] grid w-[168px] grid-cols-4 gap-1 rounded-lg border border-border bg-surface p-2 shadow-2xl" onClick={(e) => e.stopPropagation()}>

                  {TIMEFRAMES.map((tf) => (

                    <button key={tf.key} disabled={!tf.enabled} onClick={() => { if (tf.enabled) { setResolution(tf.key as Resolution); } setTfOpen(false); }} className={`min-h-[40px] rounded px-2 text-[12px] font-bold ${resolution === tf.key ? "bg-primary text-white" : "text-muted hover:bg-primary/15"} ${!tf.enabled ? "cursor-not-allowed opacity-30" : ""}`} role="menuitemradio" aria-checked={resolution === tf.key}>{tf.label}</button>

                  ))}

                </div>

              </div>

            )}

          </div>

          <span className="hidden shrink-0 items-center gap-0.5 min-[420px]:flex" role="group" aria-label="Visible range">

            {RANGE_KEYS.map((k) => (

              <button key={k} onClick={() => applyRange(k)} aria-pressed={rangeKey === k} className={`min-h-[36px] rounded px-1.5 text-[11px] font-bold ${rangeKey === k ? "bg-[#d4af37] text-black" : "text-muted"}`}>{k}</button>

            ))}

          </span>

          <button onClick={() => setOpenMenu(openMenu === "ind" ? null : "ind")} aria-haspopup="dialog" className="flex min-h-[44px] shrink-0 items-center gap-1 rounded border border-border bg-surface-2 px-2.5 text-[12px] font-bold text-foreground" title="Indicators">

            <span aria-hidden="true">ƒx</span><span className="hidden min-[360px]:inline">Indicators</span>

          </button>

          <button onClick={() => { if (mobileExpanded && !leftToolsOpen) { setLeftToolsOpen(true); } else { void toggleMobileExpanded(); } }} aria-label={mobileExpanded ? "Minimize chart" : "Expand chart"} title={mobileExpanded ? "Minimize" : "Expand"} className="grid h-11 w-11 shrink-0 place-items-center rounded border border-border bg-surface-2 text-foreground">

            {mobileExpanded ? (

              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square"><path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5"/></svg>

            ) : (

              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square"><path d="M3 8h5V3M16 3h5v5M21 16h-5v5M8 21H3v-5"/></svg>

            )}

          </button>

        </div>

      )}

      {layoutMenuOpen && (

        <div className="relative z-30 border-b border-border bg-surface px-2 py-2 text-[11px]">

          <div className="flex flex-wrap items-center gap-1">

            <input value={layoutName} onChange={(e) => setLayoutName(e.target.value)} placeholder="Layout name" className="w-36 rounded border border-border bg-surface px-1.5 py-1" />

            <button className="rounded bg-primary px-2 py-1 font-bold text-text-inverse"

              onClick={() => { const name = layoutName.trim(); if (!name) return; const cur: SavedState = { symbol, resolution, chartType, theme, indicators, drawings, compare, compareScale, scaleMode, inverted: scaleInverted, tfFavorites, favIndicators, savedLayouts, adjustMode }; setSavedLayouts((list) => [...list.filter((l) => l.name !== name), { name, state: cur }]); setLayoutName(""); }}>Save layout</button>

            <button className="rounded border border-border px-2 py-1" onClick={() => setLayoutMenuOpen(false)}>Close</button>

          </div>

          <div className="mt-1 flex flex-wrap gap-1">

            {savedLayouts.length === 0 && <span className="text-muted">No saved layouts on this device.</span>}

            {savedLayouts.map((l) => (

              <span key={l.name} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5">

                <button className="font-bold" onClick={() => { const st = l.state; setSymbol(st.symbol); setResolution(st.resolution); setChartType(st.chartType); setIndicators(st.indicators); setDrawings(st.drawings); setCompare(st.compare); setCompareScale(st.compareScale ?? "pct"); setScaleMode(st.scaleMode ?? "normal"); setScaleInverted(!!st.inverted); setTfFavorites(st.tfFavorites ?? []); }}>Load {l.name}</button>

                <button className="text-loss" title="Delete layout" onClick={() => setSavedLayouts((list) => list.filter((x) => x.name !== l.name))}>✕</button>

              </span>

            ))}

          </div>

        </div>

      )}

      {/* chart: small white NEPSE-style box by default; click to expand + unlock */}

      <div

        className={`relative w-full max-w-full overflow-hidden ${fill ? "flex min-h-0 flex-1 flex-col" : ""}`}

        onClick={() => { if (!interact) setInteract(true); }}

        onContextMenu={(e) => { e.preventDefault(); const pt = xyToPoint(e.clientX, e.clientY); const wrapRect = wrapRef.current?.getBoundingClientRect(); const hit = hitDrawing(e.clientX, e.clientY); if (hit) setSelectedDrawing(hit.d.id); setCtxMenu({ x: wrapRect ? e.clientX - wrapRect.left : 0, y: wrapRect ? e.clientY - wrapRect.top : 0, price: pt ? pt.price : null, time: pt ? pt.time : null, drawingId: hit ? hit.d.id : null }); }}

        onDoubleClick={(e) => { const r = holderRef.current?.getBoundingClientRect(); if (!r) return; const x = e.clientX - r.left; const priceW = 70; if (x >= r.width - priceW) { resetToDefaultView(); return; } resetToDefaultView(); clampView(); }}

        title={interact ? undefined : "Click to move / enlarge chart"}

      >

      {/* legend + active indicators */}

      <div className={`pointer-events-none absolute left-0 top-0 z-30 max-w-[72%] flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-br bg-surface/70 px-2 py-1 font-mono text-[11px] backdrop-blur-sm ${isMobileView ? "hidden" : "flex"}`}>

        {shown ? (

          <>

            <span className="font-bold">{symbol}</span>

            <span className="font-mono">O {shownDisplay.o != null ? r2(shownDisplay.o) : "—"} H {shownDisplay.h != null ? r2(shownDisplay.h) : "—"} L {shownDisplay.l != null ? r2(shownDisplay.l) : "—"} C {shownDisplay.c != null ? r2(shownDisplay.c) : "—"}</span>

            <span className="font-mono">Vol {shownVol > 0 ? fmtVal(shownVol) : "—"}</span>

            <span className={`font-mono ${shown.c != null && shown.o != null && shown.c >= shown.o ? "text-profit" : "text-loss"}`}>

              {shown.o ? `${(((shown.c - shown.o) / shown.o) * 100).toFixed(2)}%` : "—"}

            </span>

            <span>{isIntradayRes(resolution) ? fmtCandle(shown.t) : resolution === "1D" ? isoDay(shown.t) : `${resolution} bar · ${isoDay(shown.t)}`}</span>

          </>

        ) : (

          <span>{status === "loading" ? "Loading bars…" : "No bars"}</span>

        )}

        {indicators.some((i) => i.visible && ["obv","mfi","cmf","ad","force","volosc","volma","volume"].includes(i.key)) && bars.length && !bars.some((b) => b.v > 0) && (

          <span className="text-warning">volume indicator needs volume data · index intraday has none</span>

        )}

{indicators.filter((ind) => ind.key !== "smartbuysell").map((ind) => {

          const val = ind.visible ? indValueText(ind) : "";

          return (

          <button

            key={ind.id}

            onClick={() => setSettingsFor(ind)}

            className="pointer-events-auto rounded px-1 hover:bg-primary/15"

            style={{ color: ind.color }}

            title="Open indicator settings"

          >

            {indLabel(ind)}{val ? `: ${val}` : ""}

          </button>

          );

        })}

        {indicators.some((i) => i.key === "smartbuysell") && (

          <span className="pointer-events-auto inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold text-foreground">

            Smart Signals

            <button onClick={() => setSignalsVisible((v) => !v)} aria-label={signalsVisible ? "Hide signals" : "Show signals"} aria-pressed={signalsVisible} title={signalsVisible ? "Hide signals" : "Show signals"} className="text-[11px] leading-none">{signalsVisible ? "👁" : "🚫"}</button>

          </span>

        )}

        {compare.map((c) => (

          <span key={c} className="pointer-events-auto inline-flex items-center gap-1 text-warning">{c} {compareScale === "pct" ? "%" : ""}<button title="Remove compare" onClick={() => setCompare((list) => list.filter((x) => x !== c))} className="text-muted hover:text-loss">✕</button></span>

        ))}

        {compare.length > 0 && (

          <span className="pointer-events-auto inline-flex items-center gap-1">

            <button onClick={() => setCompareScale("pct")} className={compareScale === "pct" ? "text-primary font-bold" : "text-muted"}>% scale</button>

            <button onClick={() => setCompareScale("same")} className={compareScale === "same" ? "text-primary font-bold" : "text-muted"}>Same scale</button>

          </span>

        )}

{/* Internal values stay hidden by default (only a user-added RSI/MACD

            shows its own legend values). Sync check itself is unchanged. */}

        {!rsiSyncOk && indicators.some((i) => i.visible && i.key === "rsi") && (

          <span className="pointer-events-none rounded px-1.5 py-0.5 text-[9px] font-bold bg-loss text-white">Data Sync Error</span>

        )}

        <span ref={legendRef} />

      </div>

        <div ref={holderRef} className="tv-no-attribution touch-none" style={fill ? { flex: "1 1 auto", minHeight: 0, width: "100%", maxWidth: "100%", overflow: "hidden", touchAction: "none" } : { height: expanded ? "min(620px, 72dvh)" : isMobile ? "min(300px, 44dvh)" : "150px", width: "100%", maxWidth: "100%", overflow: "hidden", touchAction: "none" }} />

        {/* ── mobile in-canvas overlays (pointer-events none except controls) ── */}

        {isMobileView && (

          <>

            {/* top-left OHLC + indicator chips; tap OHLC for market detail */}

            <div className="pointer-events-none absolute left-2 top-2 z-20 max-w-[72%] font-mono text-[10px] leading-tight">

              <button type="button" onClick={() => setMobileInfoOpen((v) => !v)} aria-expanded={mobileInfoOpen} aria-label="Toggle previous close, turnover and volume detail" className="pointer-events-auto rounded bg-surface/70 px-1.5 py-1 text-left backdrop-blur-sm">

                {shown ? (

                  <span className="block">

                    <span className="font-bold text-foreground">{symbol}</span>{" "}

                    <span>O {shownDisplay.o != null ? r2(shownDisplay.o) : "—"} H {shownDisplay.h != null ? r2(shownDisplay.h) : "—"} L {shownDisplay.l != null ? r2(shownDisplay.l) : "—"} C {shownDisplay.c != null ? r2(shownDisplay.c) : "—"}</span>{" "}

                    <span className={shownDisplay.c != null && shownDisplay.o != null && shownDisplay.c >= shownDisplay.o ? "text-profit" : "text-loss"}>

                      {shownDisplay.o ? `${shownDisplay.c >= shownDisplay.o ? "+" : ""}${(((shownDisplay.c - shownDisplay.o) / shownDisplay.o) * 100).toFixed(2)}% candle` : "—"}

                    </span>

                    {" "}

                    <span className="text-muted">{resolution === "1D" ? isoDay(shown.t) : isIntradayRes(resolution) ? fmtCandle(shown.t) : isoDay(shown.t)} · Vol {shownVol > 0 ? fmtVal(shownVol) : "—"}</span>

                  </span>

                ) : (

                  <span className="block text-muted">{status === "loading" ? "Loading bars…" : "No bars"}</span>

                )}

              </button>

              {mobileInfoOpen && (

                <div className="pointer-events-auto mt-1 rounded bg-surface/80 px-1.5 py-1 text-[10px] text-muted backdrop-blur-sm">

                  <div>Prev close: {overview?.symbolBar?.prevClose != null ? fmtVal(overview.symbolBar.prevClose) : "—"}</div>

                  <div>Change from prev close: {overview?.symbolBar?.changePct != null ? `${overview.symbolBar.changePct >= 0 ? "+" : ""}${overview.symbolBar.changePct.toFixed(2)}%` : "—"}</div>

                  <div>Turnover: {overview?.symbolBar?.turnover != null ? fmtVal(overview.symbolBar.turnover) : overview?.totalTurnover != null ? fmtVal(overview.totalTurnover) : "—"}</div>

                  <div>Volume: {shownVol > 0 ? fmtVal(shownVol) : overview?.symbolBar?.volume != null ? fmtVal(overview.symbolBar.volume) : "—"}</div>

                </div>

              )}

              <div className="mt-1 flex flex-wrap gap-1">

                {indicators.filter((i) => i.visible && i.key !== "smartbuysell").map((ind) => {

                  const val = indValueText(ind);

                  return (

                    <span key={ind.id} className="rounded bg-surface/70 px-1.5 py-0.5 text-[9px] font-bold backdrop-blur-sm" style={{ color: ind.color }}>

                      {indLabel(ind)}{val ? `: ${val}` : ""}

                    </span>

                  );

                })}

                {indicators.some((i) => i.key === "smartbuysell") && (

                  <span className="inline-flex items-center gap-1 rounded bg-surface/70 px-1.5 py-0.5 text-[9px] font-bold text-foreground backdrop-blur-sm">

                    Smart Signals

                    <button type="button" onClick={() => setSignalsVisible((v) => !v)} aria-label={signalsVisible ? "Hide signals" : "Show signals"} aria-pressed={signalsVisible} className="pointer-events-auto text-[11px] leading-none">{signalsVisible ? "👁" : "🚫"}</button>

                  </span>

                )}

                {!rsiSyncOk && <span className="rounded bg-loss/90 px-1.5 py-0.5 text-[9px] font-bold text-white">Data Sync Error</span>}

              </div>

            </div>

            {/* top-right: Volume + ADJ/UNADJ (below price-axis label area) */}

            <div className="pointer-events-none absolute right-[72px] top-2 z-20 hidden flex-col items-end gap-1" aria-hidden="true">

              <button type="button" aria-pressed={showVolume} onClick={() => setShowVolume((v) => !v)} className={`pointer-events-auto min-h-[32px] rounded border px-2 text-[10px] font-bold backdrop-blur-sm ${showVolume ? "border-primary bg-primary text-white" : "border-border bg-surface/70 text-muted"}`} title="Show volume bars">

                Volume {showVolume ? "ON" : "OFF"}

              </button>

              <span className="pointer-events-auto inline-flex overflow-hidden rounded border border-border bg-surface/70 backdrop-blur-sm" role="group" aria-label="Price adjustment">

                <button type="button" aria-pressed={adjustMode === "adj"} onClick={() => setAdjustMode("adj")} className={`min-h-[32px] px-2 text-[10px] font-bold ${adjustMode === "adj" ? "bg-primary text-white" : "text-muted"}`}>ADJ</button>

                <button type="button" aria-pressed={adjustMode === "unadj"} onClick={() => setAdjustMode("unadj")} className={`min-h-[32px] px-2 text-[10px] font-bold ${adjustMode === "unadj" ? "bg-primary text-white" : "text-muted"}`}>UNADJ</button>

              </span>

            </div>

            {/* bottom-left: market status, load time, bar count */}

            <div className="pointer-events-none absolute bottom-2 left-2 z-20 max-w-[70%] rounded bg-surface/70 px-1.5 py-1 font-mono text-[9px] leading-tight text-muted backdrop-blur-sm" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>

              <span className={marketOpen ? "font-bold text-profit" : "text-warning"}>{marketOpen ? "● Market open" : "● Market closed · last data"}</span>

              <span> · Loaded {loadedAt ? fmtDT(loadedAt) : "—"} · {status === "ready" ? `${bars.length} bars` : status === "loading" ? "loading" : "no data"}</span>

            </div>

            {/* draw hint in small mode */}

            {drawHint && !mobileExpanded && (

              <div className="pointer-events-none absolute bottom-12 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded bg-primary px-3 py-1.5 text-[11px] font-bold text-white shadow-lg">

                Expand to draw

              </div>

            )}

            {/* expanded mode: top overlay Undo/Redo */}

            {mobileExpanded && (

              <div className="absolute right-2 top-2 z-30 flex gap-1" style={{ marginTop: "env(safe-area-inset-top)" }}>

                <button onClick={undo} aria-label="Undo drawing" className="grid h-11 w-11 place-items-center rounded border border-border bg-surface/90 text-foreground shadow-sm backdrop-blur-sm">↶</button>

                <button onClick={redo} aria-label="Redo drawing" className="grid h-11 w-11 place-items-center rounded border border-border bg-surface/90 text-foreground shadow-sm backdrop-blur-sm">↷</button>

              </div>

            )}          </>

        )}

      {/* chart type menu */}

      {openMenu === "type" && (

        <div className={`${menu} left-2 top-10 w-[220px] max-w-[calc(100%-1rem)] p-0 overflow-hidden`} role="menu" aria-label="Chart type">

          <div className="px-2.5 py-1.5 text-[9px] font-bold uppercase tracking-wider text-muted">Chart type</div>

          {CHART_TYPE_DEFS.map((d) => (

            <button

              key={d.key}

              onClick={() => { setChartType(d.key); setChartTypeVersion((v) => v + 1); setOpenMenu(null); }}

              className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px] hover:bg-primary/15 ${chartType === d.key ? "bg-primary/10 font-bold" : ""}`}

              role="menuitemradio"

              aria-checked={chartType === d.key}

            >

              <ChartTypeIcon t={d.key} active={chartType === d.key} />

              <span>{d.name}</span>

              {chartType === d.key && <span className="ml-auto text-primary">✓</span>}

            </button>

          ))}

        </div>

      )}

      {/* settings menu */}

      {openMenu === "settings" && (

        <div className={`${menu} right-2 top-10`}>

          <button onClick={() => setShowVolume((v) => !v)} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">

            {showVolume ? "Hide volume (main chart)" : "Show volume (main chart)"}

          </button>

          <button onClick={() => addIndicator("volume")} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">

            Add Volume pane

          </button>

          <button onClick={() => { setIndicators([]); setOpenMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">

            Remove all indicators

          </button>

          <button onClick={() => setShowVolume((v) => !v)} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">

            {showVolume ? "Hide volume" : "Show volume"}

          </button>

          <button

            onClick={() => { localStorage.removeItem(STORAGE_KEY); setIndicators([]); setShowVolume(true); setChartType("candles"); setDrawings([]); setCompare([]); setSymbol("NEPSE INDEX"); setSymbolName("NEPSE Index"); setKind("index"); setResolution("1D"); lastTailSigRef.current = ""; lastFitKey.current = ""; setOpenMenu(null); }}

            className="block w-full rounded px-2 py-1 text-left text-[11px] text-loss hover:bg-loss/15"

          >

            Reset layout

          </button>

          <div className="px-2 pt-1 text-[9px] font-bold uppercase tracking-wider text-muted">Price scale</div>

          <button onClick={() => { setScaleMode("normal"); setOpenMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">{scaleMode === "normal" ? "✓ " : ""}Auto</button>

          <button onClick={() => { setScaleMode("log"); setOpenMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">{scaleMode === "log" ? "✓ " : ""}Logarithmic</button>

          <button onClick={() => { setScaleMode("percent"); setOpenMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">{scaleMode === "percent" ? "✓ " : ""}Percent</button>

          <button onClick={() => setScaleInverted((v) => !v)} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">{scaleInverted ? "✓ " : ""}Invert scale</button>

        </div>

      )}

      {/* chart refresh: small button at the candle/volume boundary */}

      <button

        type="button"

        aria-label="Refresh chart data"

        title="Refresh chart data"

        onClick={() => { lastTailSigRef.current = ""; lastFitKey.current = ""; window.dispatchEvent(new CustomEvent("axion-chart-refresh")); setShowVolume(true); }}

        className="absolute bottom-[19%] left-1/2 z-20 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-card/90 text-foreground shadow-sm backdrop-blur hover:bg-primary/15"

      >

        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>

      </button>

      {/* draw menu */}

      {openMenu === "draw" && (

        <div className={`${menu} left-2 top-10 max-h-[calc(100%-3rem)] overflow-y-auto`}>

          {DRAW_TOOLS.map((d) => (

            <button

              key={d.key}

              onClick={() => { pendingRef.current = null; drawPreviewRef.current = null; setTool(d.key); setPendingPoint(null); setOpenMenu(null); }}

              className={`block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15 ${tool === d.key ? "bg-primary/20" : ""}`}

            >

              {d.name}

            </button>

          ))}

          <button onClick={() => { setDrawings([]); past.current = []; future.current = []; setOpenMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] text-loss hover:bg-loss/15">

            Clear drawings

          </button>

        </div>

      )}

      {/* indicator menu */}

      {openMenu === "ind" && (

        <div className="fixed inset-0 z-[80] flex items-start justify-center bg-background/40 p-3 pt-20" onClick={() => setOpenMenu(null)}>

          <div

            onClick={(e) => e.stopPropagation()}

            className={`w-full max-w-md rounded-lg border p-2 shadow-2xl ${dark ? "border-border bg-surface text-foreground" : "border-border bg-surface text-foreground"}`}

          >

            <div className="mb-1 flex items-center justify-between">

              <span className="text-[11px] font-bold">Indicators</span>

              <button onClick={() => setOpenMenu(null)} className="text-[11px] opacity-60">✕</button>

            </div>

            <input

              autoFocus

              value={indQuery}

              onChange={(e) => setIndQuery(e.target.value)}

              placeholder="Search indicators…"

              className={`mb-2 w-full rounded border px-2 py-1.5 text-[12px] outline-none ${dark ? "border-border bg-surface-2 text-text-inverse" : "border-border bg-surface text-foreground"}`}

            />

            <div className="max-h-[320px] overflow-y-auto">

              {Object.entries(grouped).map(([cat, list]) => (

                <div key={cat} className="mb-2">

                  <div className={`px-1 text-[9px] font-bold uppercase tracking-wider ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>{cat}</div>

                  {list.map((c) => (

                    <button

                      key={c.key}

                      disabled={!c.available}

                      onClick={() => addIndicator(c.key)}

                      title={c.note}

                      className={`flex w-full items-center justify-between rounded px-1.5 py-1 text-left text-[11px] ${

                        c.available ? "hover:bg-primary/15" : "cursor-not-allowed opacity-40"

                      }`}

                    >

                      <span>{c.name}</span>

                      <span className="flex items-center gap-1">

                        <span role="button" tabIndex={0} title={favIndicators.includes(c.key) ? "Remove favorite" : "Add favorite"}

                          onClick={(e) => { e.stopPropagation(); setFavIndicators((f) => f.includes(c.key) ? f.filter((k) => k !== c.key) : [...f, c.key]); }}

                          className={favIndicators.includes(c.key) ? "px-0.5 text-warning" : "px-0.5 text-muted"}>{favIndicators.includes(c.key) ? "★" : "☆"}</span>

                        {!c.available && <span className="text-[9px]">not built</span>}

                      </span>

                    </button>

                  ))}

                </div>

              ))}

            </div>

          </div>

        </div>

      )}

      {/* symbol search */}

      {searchOpen && (

        <div className="fixed inset-0 z-[80] flex items-start justify-center bg-background/40 p-3 pt-24" onClick={() => setSearchOpen(null)}>

          <div

            onClick={(e) => e.stopPropagation()}

            className={`w-full max-w-md rounded-lg border p-2 shadow-2xl ${dark ? "border-border bg-surface" : "border-border bg-surface"}`}

          >

            <input

              autoFocus

              value={query}

              onChange={(e) => setQuery(e.target.value)}

              placeholder={searchOpen === "compare" ? "Add symbol to compare…" : "Search index first, then stock…"}

              className={`w-full rounded border px-2 py-1.5 text-[12px] outline-none ${dark ? "border-border bg-surface-2 text-text-inverse" : "border-border bg-surface text-foreground"}`}

            />

            <div className="mt-1 max-h-64 overflow-y-auto">

              {results.length === 0 ? (

                <div className={`px-2 py-4 text-center text-[11px] ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>

                  {query.trim() ? "No matching instrument" : "No indices found"}

                </div>

              ) : (

                (["index", "other"] as const).map((grp) => {

                  const list = results.filter((r) => (r.type === "index" ? "index" : "other") === grp);

                  if (!list.length) return null;

                  return (

                    <div key={grp} className="mb-1">

                      <div className="px-2 pt-1 text-[9px] font-bold uppercase tracking-wider text-muted">

                        {grp === "index" ? "Indices" : "Stocks & others"}

                      </div>

                      {list.map((r) => (

                        <button

                          key={r.symbol}

                          onClick={() => pickSymbol(r.symbol)}

                          className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15"

                        >

                          <span className="font-bold">{r.symbol}</span>

                          <span className={`ml-2 flex-1 truncate text-muted`}>{r.description}</span>

                          <span className={`ml-2 text-[9px] ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>{r.sector ?? r.type}</span>

                        </button>

                      ))}

                    </div>

                  );

                })

              )}

            </div>

          </div>

        </div>

      )}

        <svg

          ref={overlayRef}

          onClick={onOverlayClick}

          onPointerDown={onOverlayPointerDown}

          onPointerMove={onOverlayPointerMove}

          onPointerUp={onOverlayPointerUp}

          onPointerCancel={onOverlayPointerCancel}

          className="absolute inset-0 h-full w-full max-w-full touch-none"

          style={{ pointerEvents: isMobileView && !mobileExpanded ? "auto" : (tool || toolVariant === "eraser" || toolVariant === "arrow" || toolVariant === "dot" || selectedDrawing || visibleDrawings.length > 0 ? "auto" : "none"), cursor: tool ? "crosshair" : toolVariant === "eraser" ? "cell" : toolVariant === "dot" ? "cell" : hoverCursor, zIndex: 5 }}

        />

        {status !== "ready" && (

          <div className={`absolute inset-0 grid place-items-center ${dark ? "bg-background/85" : "bg-surface/85"} px-6`}>

            <div className="max-w-sm text-center">

              <p className={`text-sm font-bold text-foreground`}>

                {status === "loading" ? "Loading real bars…" : status === "error" ? "Chart data request failed" : "No data for this selection"}

              </p>

              {note && <p className={`mt-1 text-[11px] text-muted`}>{note}</p>}

            </div>

          </div>

        )}

        {tool && (

          <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-primary px-2 py-1 text-[10px] font-bold text-text-inverse">

            {pendingPoint ? "Click the second point" : "Click the chart to place"} · Esc to cancel

          </div>

        )}

      </div>

      {/* ── mobile expanded: slim vertical tool toolbar (left, collapsible) ── */}

      {isMobileView && mobileExpanded && (

        <div data-toolpanel="mobilebar" className="absolute z-30 flex flex-col items-center gap-1 rounded-md border border-border bg-surface/90 p-1 shadow-lg backdrop-blur-sm touch-none" style={mobileBarPos ? { left: mobileBarPos.x, top: mobileBarPos.y } : { left: 4, top: 56, marginTop: "env(safe-area-inset-top)" }} role="toolbar" aria-label="Chart tools">

          {panelHandle(setMobileBarPos)}

          <button onClick={() => setMobileToolsOpen((v) => !v)} aria-expanded={mobileToolsOpen} aria-label={mobileToolsOpen ? "Collapse tools" : "Expand tools"} className="grid h-11 w-11 place-items-center rounded text-foreground hover:bg-primary/15">{mobileToolsOpen ? "‹" : "›"}</button>

          {mobileToolsOpen && (

            <>

              <button onClick={() => setOpenMenu(openMenu === "draw" ? null : "draw")} aria-pressed={tool !== null} title="Draw" className={`grid h-11 w-11 place-items-center rounded text-[11px] font-bold ${tool !== null ? "bg-primary text-white" : "text-foreground hover:bg-primary/15"}`}>Draw</button>

              <button onClick={() => setSearchOpen("compare")} title="Compare" className={`grid h-11 w-11 place-items-center rounded text-[10px] font-bold ${compare.length ? "bg-primary text-white" : "text-foreground hover:bg-primary/15"}`}>Cmp</button>

              <button onClick={() => { setRightPanel((v) => !v); }} aria-pressed={rightPanel} title="Alert" className={`grid h-11 w-11 place-items-center rounded text-[11px] font-bold ${rightPanel ? "bg-primary text-white" : "text-foreground hover:bg-primary/15"}`}>Alert</button>

              <button onClick={() => { setReplayOn((v) => !v); setReplayIdx(bars.length); }} aria-pressed={replayOn} title="Replay" className={`grid h-11 w-11 place-items-center rounded text-[10px] font-bold ${replayOn ? "bg-primary text-white" : "text-foreground hover:bg-primary/15"}`}>Replay</button>

              <button onClick={takeScreenshot} title="Screenshot" aria-label="Screenshot" className="grid h-11 w-11 place-items-center rounded text-foreground hover:bg-primary/15">📷</button>

              <button onClick={() => setLayoutMenuOpen((v) => !v)} aria-pressed={layoutMenuOpen} title="Layout" className={`grid h-11 w-11 place-items-center rounded text-[10px] font-bold ${layoutMenuOpen ? "bg-primary text-white" : "text-foreground hover:bg-primary/15"}`}>Layout</button>

              <button onClick={() => setBottomOpen((v) => !v)} aria-pressed={bottomOpen} title="Panel" className={`grid h-11 w-11 place-items-center rounded text-[11px] font-bold ${bottomOpen ? "bg-primary text-white" : "text-foreground hover:bg-primary/15"}`}>Panel</button>

              <button onClick={() => setOpenMenu(openMenu === "settings" ? null : "settings")} title="Settings" aria-label="Settings" className="grid h-11 w-11 place-items-center rounded text-[16px] text-foreground hover:bg-primary/15">⚙</button>

            </>

          )}

        </div>

      )}

      {/* ── left drawing toolbar (desktop; collapses on mobile via hidden md:flex) ── */}

      {leftToolsOpen && (

      <div data-toolpanel={isMobileView ? "drawtools" : undefined} className={`absolute ${isMobileView && toolsPos ? "touch-none" : "left-1"} ${isMobileView && toolsPos ? "" : isMobileView ? "top-14" : "top-[104px]"} z-30 flex w-[42px] flex-col items-center gap-1 rounded-md border border-[#E9EDF2] bg-white/85 py-1 shadow-sm backdrop-blur-sm`} style={isMobileView ? (toolsPos ? { left: toolsPos.x, top: toolsPos.y } : { marginTop: "env(safe-area-inset-top)" }) : undefined} onClick={(e) => e.stopPropagation()}>

        {isMobileView && panelHandle(setToolsPos)}

        {Object.entries(FLYOUTS).map(([g, items]) => (

          <div key={g} className="relative">

            <button onClick={() => setFlyout(flyout === g ? null : g)} className={btn(tool !== null && items.some((i) => i.key === tool) || toolVariant !== null && items.some((i) => i.key === toolVariant))} title={g}>{g === "cursors" ? "✛" : g === "trend" ? "╱" : g === "fib" ? "☰" : g === "shapes" ? "□" : g === "text" ? "T" : "📐"}<span className="text-[8px]">▸</span></button>

            {flyout === g && (

              <div className={`${menu} left-8 top-0 w-[170px]`}>

                {items.map((it) => (

                  <button key={it.key} onClick={() => activateTool(it.key)} className={`block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15 ${tool === it.key || toolVariant === it.key ? "bg-primary/20 font-bold" : ""}`}>{it.name}</button>

                ))}

              </div>

            )}

          </div>

        ))}

        <div className="my-0.5 h-px bg-border" />

        <button onClick={() => zoomBy(1)} className={btn()} title="Zoom in">+</button>

        <button onClick={() => zoomBy(-1)} className={btn()} title="Zoom out">−</button>

        <button onClick={() => setMagnet((v) => !v)} className={btn(magnet)} title="Magnet mode (snap to OHLC)">🧲</button>

        <button onClick={() => setStayMode((v) => !v)} className={btn(stayMode)} title="Stay in drawing mode">📌</button>

        <button onClick={() => setDrawLocked((v) => !v)} className={btn(drawLocked)} title="Lock all drawings">{drawLocked ? "🔒" : "🔓"}</button>

        <button onClick={() => setDrawingsHidden((v) => !v)} className={btn(drawingsHidden)} title="Hide / show all drawings">{drawingsHidden ? "👁‍🗨" : "👁"}</button>

        <button onClick={() => { commitDrawings(drawings.filter((d) => d.symbol && d.symbol !== symbol)); }} className={btn()} title="Remove all drawings for this symbol">🗑</button>

        <div className="my-0.5 h-px bg-border" />

        <button onClick={() => setLeftToolsOpen(false)} className={btn()} aria-label="Hide drawing tools panel" title="Hide tools panel">‹</button>

      </div>

      )}

            {!leftToolsOpen && !isMobileView && (

        <button type="button" onClick={() => setLeftToolsOpen(true)} aria-label="Show drawing tools panel" title="Show tools panel" className="absolute left-1 top-[104px] z-20 hidden h-9 w-6 place-items-center rounded-r-md border border-[#E9EDF2] border-l-0 bg-white/90 text-[12px] font-bold text-muted shadow-sm backdrop-blur-sm hover:text-foreground md:grid">›</button>

      )}

      {!leftToolsOpen && isMobileView && (

        <button type="button" onClick={() => setLeftToolsOpen(true)} aria-label="Show drawing tools panel" title="Show tools panel" className="absolute z-30 grid h-11 w-8 place-items-center rounded-r-md border border-border border-l-0 bg-surface/90 text-[14px] font-bold text-foreground shadow-sm backdrop-blur-sm touch-none" style={toolsPos ? { left: toolsPos.x, top: toolsPos.y } : { left: 4, top: 56, marginTop: "env(safe-area-inset-top)" }}>›</button>

      )}

      {/* ── mobile small-mode: right panel button (number panel) ── */}

      {isMobileView && !mobileExpanded && !rightPanel && (

        <button type="button" onClick={() => setRightPanel(true)} aria-label="Open data panel" title="Data panel" className="absolute z-30 grid h-11 w-8 place-items-center rounded-md border border-border bg-surface/90 text-[11px] font-bold text-foreground shadow-sm backdrop-blur-sm touch-none" style={rightPanelPos ? { left: rightPanelPos.x, top: rightPanelPos.y } : { right: 4, top: 56, marginTop: "env(safe-area-inset-top)" }}>☰</button>

      )}

      {/* ── right-click context menu ── */}

      {ctxMenu && (

        <div className="absolute z-50 min-w-[170px] rounded-lg border border-border bg-surface p-1 shadow-xl" style={{ left: ctxMenu.x, top: ctxMenu.y }} onClick={(e) => e.stopPropagation()}>

          <button onClick={() => { addAlertAt(ctxMenu.price); setCtxMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">Add alert{ctxMenu.price != null ? ` at ${r2(ctxMenu.price)}` : ""}</button>

          {ctxMenu.drawingId && (() => {

            const hd = drawings.find((d) => d.id === ctxMenu.drawingId);

            if (!hd) return null;

            const locked = drawLocked || !!hd.locked;

            return locked

              ? <div className="block w-full rounded px-2 py-1 text-left text-[11px] text-muted">🔒 Drawing locked — unlock it to delete</div>

              : <button onClick={() => { deleteDrawing(ctxMenu.drawingId as string); setCtxMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] font-bold text-loss hover:bg-loss/15">🗑 Delete drawing</button>;

          })()}

          <button onClick={() => { setRightPanel(true); setCtxMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">Open watchlist panel</button>

          <button onClick={() => { setScaleMenuOpen(true); setCtxMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">Price scale settings</button>

          <button onClick={() => { pendingRef.current = null; drawPreviewRef.current = null; setTool("hline"); setPendingPoint(null); setCtxMenu(null); }} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">Add horizontal line</button>

        </div>

      )}

      {scaleMenuOpen && (

        <div className="fixed inset-0 z-[85] grid place-items-center bg-background/40 p-4" onClick={() => setScaleMenuOpen(false)}>

          <div className="w-full max-w-xs rounded-lg border border-border bg-surface p-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>

            <div className="mb-2 text-[12px] font-bold">Price scale</div>

            {(["normal", "log", "percent"] as const).map((m) => (

              <button key={m} onClick={() => setScaleMode(m)} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">{scaleMode === m ? "✓ " : ""}{m === "normal" ? "Auto" : m === "log" ? "Logarithmic" : "Percent"}</button>

            ))}

            <button onClick={() => setScaleInverted((v) => !v)} className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-primary/15">{scaleInverted ? "✓ " : ""}Invert scale</button>

            <button onClick={() => setScaleMenuOpen(false)} className="mt-2 w-full rounded bg-primary py-1.5 text-[11px] font-bold text-text-inverse">Done</button>

          </div>

        </div>

      )}

      {/* text draft */}

      {textDraft && (

        <div className="absolute z-40" style={{ left: textDraft.x + 6, top: textDraft.y - 10 }} onClick={(e) => e.stopPropagation()}>

          <input autoFocus value={textValue} onChange={(e) => setTextValue(e.target.value)} placeholder="Text…" className="w-44 rounded border border-border bg-surface px-2 py-1 text-[12px] outline-none"

            onKeyDown={(e) => { if (e.key === "Enter") { commitDrawings([...drawings, { id: `${Date.now()}-${tool ?? "text"}`, tool: tool ?? "text", points: [textDraft.point], color: "#F59E0B", symbol, label: textValue || drawingName({ tool: tool ?? "text" } as Drawing) }]); setTextDraft(null); finishTool(); } if (e.key === "Escape") setTextDraft(null); }} />

          <button onClick={() => { commitDrawings([...drawings, { id: `${Date.now()}-${tool ?? "text"}`, tool: tool ?? "text", points: [textDraft.point], color: "#F59E0B", symbol, label: textValue || drawingName({ tool: tool ?? "text" } as Drawing) }]); setTextDraft(null); finishTool(); }} className="ml-1 rounded bg-primary px-2 py-1 text-[11px] font-bold text-text-inverse">Add</button>

        </div>

      )}

      {/* selected drawing style popup */}

      {selDrawing && (

        <div className="absolute bottom-9 left-1/2 z-40 flex max-h-[48%] w-max max-w-[94%] -translate-x-1/2 flex-wrap items-center gap-2 overflow-y-auto rounded-lg border border-border bg-surface px-2 py-1.5 shadow-xl" onClick={(e) => e.stopPropagation()}>

          <span className="text-[10px] font-bold">{drawingName(selDrawing)}{selLocked ? " 🔒" : ""}</span>

          <span className="flex items-center gap-1" title="Colour presets">

            {PALETTE.map((c) => (

              <button key={c} disabled={selLocked} onClick={() => updateDrawing(selDrawing.id, { color: c })} className="h-4 w-4 rounded-full border border-border disabled:opacity-40" style={{ background: c }} title={c} />

            ))}

          </span>

          <input type="color" value={selDrawing.color} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { color: e.target.value })} className="h-6 w-8 disabled:opacity-40" title="Custom colour" />

          <input key={`${selDrawing.id}-${selDrawing.color}`} defaultValue={selDrawing.color} disabled={selLocked} spellCheck={false}

            onBlur={(e) => { const v = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) updateDrawing(selDrawing.id, { color: v }); }}

            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}

            className="w-[74px] rounded border border-border bg-surface px-1 py-0.5 text-[11px] disabled:opacity-40" title="Hex colour, e.g. #2563EB" />

          <select value={selDrawing.width ?? 1.5} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { width: Number(e.target.value) })} className="rounded border border-border bg-surface px-1 py-0.5 text-[11px] disabled:opacity-40" title="Thickness">

            {[1, 1.5, 2, 3].map((sw) => <option key={sw} value={sw}>{sw}px</option>)}

          </select>

          <select value={selDrawing.lineStyle ?? "solid"} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { lineStyle: e.target.value as Drawing["lineStyle"] })} className="rounded border border-border bg-surface px-1 py-0.5 text-[11px] disabled:opacity-40" title="Line style">

            <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>

          </select>

          <label className="flex items-center gap-1 text-[10px]">Opacity

            <input type="range" min={0.2} max={1} step={0.1} disabled={selLocked} value={selDrawing.opacity ?? 1} onChange={(e) => updateDrawing(selDrawing.id, { opacity: Number(e.target.value) })} className="w-16 disabled:opacity-40" />

          </label>

          {(selDrawing.tool === "text" || selDrawing.tool === "note" || selDrawing.tool === "callout") && (

            <input value={selDrawing.label ?? ""} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { label: e.target.value })} placeholder="Label" className="w-28 rounded border border-border bg-surface px-1 py-0.5 text-[11px] disabled:opacity-40" />

          )}

          <button onClick={() => updateDrawing(selDrawing.id, { visible: selDrawing.visible === false ? true : false })} className="rounded px-1 text-[11px] hover:bg-primary/15" title="Show/hide">{selDrawing.visible === false ? "Show" : "Hide"}</button>

          <button disabled={selLocked} onClick={() => duplicateDrawing(selDrawing.id)} className="rounded px-1 text-[11px] hover:bg-primary/15 disabled:opacity-40" title="Duplicate">Duplicate</button>

          <button onClick={() => { if (drawLocked) setDrawLocked(false); else updateDrawing(selDrawing.id, { locked: !selDrawing.locked }); }} className="rounded px-1 text-[11px] hover:bg-primary/15" title={drawLocked ? "Unlock all drawings" : "Lock/unlock this drawing"}>{selLocked ? "🔓 Unlock" : "🔒 Lock"}</button>

          <button disabled={selLocked} onClick={() => deleteDrawing(selDrawing.id)} className="rounded px-1 text-[11px] font-bold text-loss hover:bg-loss/15 disabled:opacity-40" title={selLocked ? "Unlock the drawing first" : "Delete"}>🗑 Delete</button>

          <button onClick={() => setSelectedDrawing(null)} className="rounded px-1 text-[11px] hover:bg-primary/15">✕</button>

          {selIsFib && (

            <div className="w-full border-t border-border pt-1">

              <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">

                <span>Fib levels</span>

                <label className="flex items-center gap-1 font-normal"><input type="checkbox" checked={!!selDrawing.fibBg} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { fibBg: e.target.checked })} />Background</label>

                <label className="flex items-center gap-1 font-normal"><input type="checkbox" checked={!!selDrawing.fibExtendL} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { fibExtendL: e.target.checked })} />Extend left</label>

                <label className="flex items-center gap-1 font-normal"><input type="checkbox" checked={!!selDrawing.fibExtendR} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { fibExtendR: e.target.checked })} />Extend right</label>

                <label className="flex items-center gap-1 font-normal"><input type="checkbox" checked={selDrawing.fibShowPct !== false} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { fibShowPct: e.target.checked })} />% labels</label>

                <label className="flex items-center gap-1 font-normal"><input type="checkbox" checked={selDrawing.fibShowPrice !== false} disabled={selLocked} onChange={(e) => updateDrawing(selDrawing.id, { fibShowPrice: e.target.checked })} />Price labels</label>

              </div>

              <div className="mt-1 flex flex-wrap items-center gap-1">

                {fibLevelsOf(selDrawing).map((l, idx) => (

                  <span key={idx} className="inline-flex items-center gap-0.5 rounded border border-border px-1 py-0.5">

                    <input type="checkbox" checked={!l.off} disabled={selLocked} title="Show this level"

                      onChange={(e) => updateDrawing(selDrawing.id, { fibLevels: fibLevelsOf(selDrawing).map((x, i) => (i === idx ? { ...x, off: !e.target.checked } : x)) })} />

                    <input type="color" value={l.color ?? selDrawing.color} disabled={selLocked} className="h-4 w-6 disabled:opacity-40" title="Level colour"

                      onChange={(e) => updateDrawing(selDrawing.id, { fibLevels: fibLevelsOf(selDrawing).map((x, i) => (i === idx ? { ...x, color: e.target.value } : x)) })} />

                    <input type="number" step="0.001" value={l.v} disabled={selLocked} className="w-14 rounded bg-surface px-0.5 text-[11px] disabled:opacity-40" title="Level value (ratio)"

                      onChange={(e) => { const v = parseFloat(e.target.value); if (!isFinite(v)) return; updateDrawing(selDrawing.id, { fibLevels: fibLevelsOf(selDrawing).map((x, i) => (i === idx ? { ...x, v } : x)) }); }} />

                    <button disabled={selLocked} title="Remove level" className="px-0.5 text-[10px] text-muted hover:text-loss disabled:opacity-40"

                      onClick={() => updateDrawing(selDrawing.id, { fibLevels: fibLevelsOf(selDrawing).filter((_, i) => i !== idx) })}>✕</button>

                  </span>

                ))}

                <button disabled={selLocked} className="rounded border border-border px-1.5 py-0.5 text-[10px] font-bold hover:bg-primary/15 disabled:opacity-40"

                  onClick={() => { const ls = fibLevelsOf(selDrawing); const nv = ls.length ? Math.round((ls[ls.length - 1].v + 0.1) * 1000) / 1000 : 0.5; updateDrawing(selDrawing.id, { fibLevels: [...ls, { v: nv }] }); }}>+ Level</button>

              </div>

            </div>

          )}

        </div>

      )}

      {/* ── right panel ── */}

      {rightPanel && isMobileView && (

        <div className="absolute inset-0 z-[29] bg-background/40" onClick={() => setRightPanel(false)} aria-hidden="true" />

      )}

      {rightPanel && (

        <div data-toolpanel={isMobileView ? "rightpanel" : undefined} className={`absolute z-30 flex w-[360px] max-w-[85vw] flex-col border border-border bg-surface/97 shadow-xl ${isMobileView ? "" : "inset-y-0 right-0 border-y-0 border-r-0"} ${isMobileView && rightPanelPos ? "touch-none" : ""}`} style={isMobileView ? (rightPanelPos ? { left: rightPanelPos.x, top: rightPanelPos.y, height: "min(85dvh, 720px)" , maxHeight: "calc(100dvh - 16px)"} : { right: 0, top: 0, bottom: 0 }) : undefined} onClick={(e) => e.stopPropagation()}>

          <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">

            {isMobileView && panelHandle(setRightPanelPos)}

            <span className="flex-1 text-[11px] font-bold">Panel</span>

            <button onClick={() => setRightPanel(false)} className="text-[11px]">✕</button>

          </div>

          <div className="flex flex-wrap gap-0.5 border-b border-border px-1.5 py-1" role="tablist" aria-label="Panel tabs">

            {([["data","Data"],["details","Details"],["signals","Signals"],["objects","Objects"],["alerts","Alerts"]] as const).map(([k,label]) => (

              <button key={k} role="tab" aria-selected={panelTab===k} onClick={() => setPanelTab(k)} className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${panelTab===k ? "bg-primary text-text-inverse" : "text-muted hover:bg-primary/15"}`}>{label}</button>

            ))}

          </div>

          <div className="flex-1 overflow-y-auto p-2 text-[11px]">

            {overview && (

              <>

                <div className="mb-1 text-[9px] font-bold uppercase tracking-wider text-muted">Data status</div>

                <div className="mb-1 space-y-0.5 text-muted">

                  <div>Source: <span className="text-foreground">{overview.dataStatus.source}</span></div>

                  <div>Symbol: <span className="text-foreground">{symbol}</span> · Timeframe: <span className="text-foreground">{resolution}</span></div>

                  <div>Valid candles: <span className="text-foreground">{bars.length}</span> · Invalid: <span className="text-foreground">{overview.dataStatus.invalid}</span> · Duplicates removed: <span className="text-foreground">{overview.dataStatus.duplicatesRemoved}</span></div>

                  <div>Stored history valid rows: <span className="text-foreground">{overview.dataStatus.valid}</span></div>

                  <div>Last update: <span className="text-foreground">{loadedAt ? fmtDT(loadedAt) : "-"}</span> · Type: <span className="text-foreground">{overview.dataKind === "live" ? "Live" : "Historical (end-of-day)"}</span></div>

                </div>

              </>

            )}

            <div className="mb-1 text-[9px] font-bold uppercase tracking-wider text-muted">Watchlist</div>

            {watchlist.length === 0 && <div className="py-2 text-muted">Empty — tap ☆ in the toolbar to add {symbol}.</div>}

            {watchlist.map((ws) => {

              const wp = watchPrices[ws];

              return (

                <div key={ws} className="flex items-center gap-1 rounded px-1 py-0.5 hover:bg-primary/10">

                  <button onClick={() => setSymbol(ws)} className="min-w-0 flex-1 truncate text-left font-bold">{ws}<span className="block truncate text-[9px] font-normal text-muted">{ws === symbol ? symbolName : ""}</span></button>

                  <span className="text-right">{wp?.close != null ? fmtVal(wp.close) : "—"}<span className={`block text-[9px] ${wp?.chg == null ? "text-muted" : wp.chg >= 0 ? "text-profit" : "text-loss"}`}>{wp?.chg != null ? `${wp.chg >= 0 ? "+" : ""}${wp.chg.toFixed(2)}%` : "—"}</span></span>

                  <button onClick={() => toggleWatch(ws)} className="text-muted hover:text-loss" title="Remove">✕</button>

                </div>

              );

            })}

            <div className="mb-1 mt-3 text-[9px] font-bold uppercase tracking-wider text-muted">Data window</div>

            {shown ? (

              <div className="space-y-0.5 rounded border border-border p-1.5">

                <div className="font-bold">{symbol} · {resolution === "1D" ? isoDay(shown.t) : shown.t ? new Date(shown.t * 1000).toISOString().slice(0, 16).replace("T", " ") : "—"}</div>

                <div>O {r2(shown.o)}&nbsp;&nbsp;H {r2(shown.h)}</div><div>L {r2(shown.l)}&nbsp;&nbsp;C {r2(shown.c)}</div>

                <div className={shown.c >= shown.o ? "text-profit" : "text-loss"}>{shown.o ? `${(((shown.c - shown.o) / shown.o) * 100).toFixed(2)}%` : "—"}</div>

                <div>Vol {shownVol > 0 ? fmtVal(shownVol) : "—"}</div>

                {panelTab === "details" && (

                  <>

                    <div className="mb-1 mt-2 text-[9px] font-bold uppercase tracking-wider text-muted">Stock details (verified)</div>

                    <div className="space-y-0.5 text-foreground">

                      <div>{symbolName || symbol}</div>

                      <div>Last close: <span className="font-bold">{overview?.symbolBar?.close != null ? fmtVal(overview.symbolBar.close) : "—"}</span></div>

                      <div>Prev close: {overview?.symbolBar?.prevClose != null ? fmtVal(overview.symbolBar.prevClose) : "—"}</div>

                      <div>Change: {overview?.symbolBar?.changePct != null ? `${overview.symbolBar.changePct >= 0 ? "+" : ""}${overview.symbolBar.changePct.toFixed(2)}%` : "—"}</div>

                      <div>Volume: {overview?.symbolBar?.volume != null ? fmtVal(overview.symbolBar.volume) : "—"}</div>

                      <div>Turnover: {overview?.symbolBar?.turnover != null ? fmtVal(overview.symbolBar.turnover) : "—"}</div>

                      <div>Date: {overview?.symbolBar?.date ?? "—"} · Source: {overview?.symbolBar?.source ?? "—"}</div>

                      <div className="text-muted">52-week high/low and market cap: not in the stored data, so not shown.</div>

                    </div>

                  </>

                )}

                {panelTab === "signals" && (

                  <>

                    <div className="mb-1 mt-2 text-[9px] font-bold uppercase tracking-wider text-muted">Trend</div>

                    {trendInfo ? (

                      <div className="space-y-0.5">

                        <div>Trend: <span className="font-bold">{trendLabel(trendInfo.cls)}</span></div>

                        <div>ADX: {trendInfo.adx != null ? trendInfo.adx.toFixed(1) : "—"} · EMA21 {trendInfo.ema21 != null ? r2(trendInfo.ema21) : "—"} · EMA50 {trendInfo.ema50 != null ? r2(trendInfo.ema50) : "—"} · EMA200 {trendInfo.ema200 != null ? r2(trendInfo.ema200) : "—"}</div>

                        <div>Signals on chart: <span className="font-bold">{trendInfo.sigCount}</span> (Smart Signals)</div>

                        {trendInfo.lastSig ? <div>Last: <span className={trendInfo.lastSig.side === "BUY" ? "font-bold text-profit" : "font-bold text-loss"}>{trendInfo.lastSig.side}</span> · {isoDay(trendInfo.lastSig.time)}</div> : <div>No confirmed signal yet.</div>}

                        <div className="text-muted">Trend is checked first.</div>

                        <div className="mt-2 font-bold">Recent signals</div>

                        {trendInfo.sigs.map((sg, idx) => (<div key={idx} className={sg.side === "BUY" ? "text-profit" : "text-loss"}>{sg.side} · {isoDay(sg.time)} · tier {sg.tier}</div>))}

                      </div>

                    ) : <div className="text-muted">Need at least 60 real bars for trend and signals.</div>}

                  </>

                )}

                {indicators.filter((i) => i.visible).map((ind) => (<div key={ind.id} style={{ color: ind.color }}>{indLabel(ind)}: {indValueText(ind) || "—"}</div>))}

              </div>

            ) : <div className="text-muted">No bar — move the cursor over the chart.</div>}

            {panelTab === "objects" && (<><div className="mb-1 mt-3 text-[9px] font-bold uppercase tracking-wider text-muted">Objects ({visibleDrawings.length})</div>

            {visibleDrawings.length === 0 && <div className="text-muted">No drawings for {symbol}.</div>}

            {visibleDrawings.map((d) => (

              <div key={d.id} className={`flex items-center gap-1 rounded px-1 py-0.5 ${d.id === selectedDrawing ? "bg-primary/15" : "hover:bg-primary/10"}`}>

                <button onClick={() => setSelectedDrawing(d.id)} className="min-w-0 flex-1 truncate text-left"><span className="inline-block h-2 w-2 rounded-full" style={{ background: d.color }} /> {drawingName(d)}{d.label ? `: ${d.label}` : ""}</button>

                <button onClick={() => updateDrawing(d.id, { visible: d.visible === false ? true : false })} className="text-muted" title="Show/hide">{d.visible === false ? "○" : "●"}</button>

                <button onClick={() => deleteDrawing(d.id)} className="text-muted hover:text-loss" title="Delete">🗑</button>

              </div>

            ))}

            </>)}

            {panelTab === "alerts" && (<><div className="mb-1 mt-3 text-[9px] font-bold uppercase tracking-wider text-muted">Alerts</div>

            <div className="flex gap-1">

              <input value={alertPrice} onChange={(e) => setAlertPrice(e.target.value)} placeholder="Price" inputMode="decimal" className="w-24 rounded border border-border bg-surface px-1.5 py-1 text-[11px]" />

              <button onClick={() => { const v = Number(alertPrice.replace(/[^0-9.]/g, "")); if (isFinite(v) && v > 0) { addAlertAt(v); setAlertPrice(""); } }} className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-text-inverse">Add alert</button>

            </div>

            <div className="mt-1 text-[9px] text-muted">Stored on this device; checked against the last close when the chart loads.</div>

            {alerts.length === 0 && <div className="py-1 text-muted">No alerts.</div>}

            {alerts.map((al) => (

              <div key={al.id} className="flex items-center gap-1 rounded px-1 py-0.5 hover:bg-primary/10">

                <button onClick={() => { setSymbol(al.symbol); }} className="flex-1 truncate text-left">{al.msg}</button>

                <button onClick={() => setAlerts((list) => list.filter((x) => x.id !== al.id))} className="text-muted hover:text-loss">✕</button>

              </div>

            ))}

            </>)}

          </div>

        </div>

      )}

      {bottomOpen && (

        <div className="border-t border-border bg-surface">

          <div className="flex flex-wrap items-center gap-0.5 border-b border-border px-1.5 py-1" role="tablist" aria-label="Bottom panel tabs">

            <span className="mr-1 text-[10px] font-bold">Data</span>

            {([["ohlc","OHLC"],["indicators","Indicators"],["signals","Signals"],["alerts","Alerts Log"],["data","Status"]] as const).map(([k,label]) => (

              <button key={k} role="tab" aria-selected={bottomTab===k} onClick={() => setBottomTab(k)} className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${bottomTab===k ? "bg-primary text-text-inverse" : "text-muted hover:bg-primary/15"}`}>{label}</button>

            ))}

            <button onClick={() => setBottomOpen(false)} className="ml-auto text-[10px] text-muted" title="Close panel">✕</button>

          </div>

          <div className="max-h-36 overflow-y-auto px-2 py-1.5 text-[11px]">

            {bottomTab === "ohlc" && (shown ? (

              <div className="flex flex-wrap gap-x-4 gap-y-0.5">

                <span className="font-bold">{symbol} · {resolution === "1D" ? isoDay(shown.t) : shown.t ? new Date(shown.t * 1000).toISOString().slice(0,16).replace("T"," ") : "—"}</span>

                <span>O {r2(shown.o)}</span><span>H {r2(shown.h)}</span><span>L {r2(shown.l)}</span><span>C {r2(shown.c)}</span>

                <span className={shown.c >= shown.o ? "text-profit" : "text-loss"}>{shown.o ? `${(((shown.c - shown.o) / shown.o) * 100).toFixed(2)}%` : "—"}</span>

                <span>Vol {shownVol > 0 ? fmtVal(shownVol) : "—"}</span>

              </div>

            ) : <span className="text-muted">No bar — move the cursor over the chart.</span>)}

            {bottomTab === "indicators" && (indicators.length ? (

              <div className="flex flex-wrap gap-x-4 gap-y-0.5">

                {indicators.filter((i) => i.visible).map((ind) => (<span key={ind.id} style={{ color: ind.color }}>{indLabel(ind)}: {indValueText(ind) || "—"}</span>))}

                {indicators.filter((i) => i.visible).length === 0 && <span className="text-muted">No visible indicators.</span>}

              </div>

            ) : <span className="text-muted">No indicators added. Use Indicators in the toolbar.</span>)}

            {bottomTab === "signals" && (trendInfo ? (

              <div className="space-y-0.5">

                <div>Trend: <span className="font-bold">{trendLabel(trendInfo.cls)}</span> · signals: {trendInfo.sigCount} · last: {trendInfo.lastSig ? `${trendInfo.lastSig.side} ${isoDay(trendInfo.lastSig.time)}` : "none"}</div>

                {trendInfo.sigs.map((sg, idx) => (<div key={idx} className={sg.side === "BUY" ? "text-profit" : "text-loss"}>{sg.side} · {isoDay(sg.time)} · tier {sg.tier}</div>))}

              </div>

            ) : <span className="text-muted">Need at least 60 real bars.</span>)}

            {bottomTab === "alerts" && (alerts.length ? alerts.map((al) => (<div key={al.id}>{al.msg}</div>)) : <span className="text-muted">No alerts. Add one in the Alert panel.</span>)}

            {bottomTab === "data" && (

              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-muted">

                <span>Source: {overview?.dataStatus?.source ?? "—"}</span>

                <span>Bars: {bars.length} · Invalid: {overview?.dataStatus?.invalid ?? "—"} · Dups removed: {overview?.dataStatus?.duplicatesRemoved ?? "—"}</span>

                <span>Kind: {overview?.dataKind === "live" ? "Live" : "Historical (end-of-day)"}</span>

                <span>Loaded: {loadedAt ? fmtDT(loadedAt) : "—"}</span>

                <span>Status: {status}</span>

              </div>

            )}

          </div>

        </div>

      )}

      {replayOn && (

        <div className="flex flex-wrap items-center gap-2 border-t border-border px-2 py-1 text-[11px]">

          <span className="font-bold">Replay</span>

          <input type="range" min={50} max={Math.max(50, bars.length)} value={Math.min(replayIdx, bars.length)} onChange={(e) => setReplayIdx(Number(e.target.value))} className="w-48" />

          <span>{displayBars.length} / {bars.length} bars</span>

          <button onClick={() => setReplayIdx((i) => Math.max(50, i - 50))} className="rounded border border-border px-1.5 py-0.5">−50</button>

          <button onClick={() => setReplayIdx((i) => Math.min(bars.length, i + 50))} className="rounded border border-border px-1.5 py-0.5">+50</button>

          <button onClick={() => { setReplayOn(false); }} className="rounded bg-primary px-2 py-0.5 font-bold text-text-inverse">Exit replay</button>

        </div>

      )}

      {/* market overview + data status (real stored values only) */}

      {!isMobileView && overview && (

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-border px-2 py-1 text-[10px] text-muted">

          <span className="font-bold text-foreground">Market</span>

          <span>NEPSE {overview.index?.close != null ? fmtVal(overview.index.close) : "-"}{overview.index?.changePct != null ? ` (${overview.index.changePct >= 0 ? "+" : ""}${overview.index.changePct.toFixed(2)}%)` : ""} · prev {overview.index?.prevClose != null ? fmtVal(overview.index.prevClose) : "-"}</span>

          <span>{symbol} {overview.symbolBar?.close != null ? fmtVal(overview.symbolBar.close) : "-"}{overview.symbolBar?.changePct != null ? ` (${overview.symbolBar.changePct >= 0 ? "+" : ""}${overview.symbolBar.changePct.toFixed(2)}%)` : ""} · prev {overview.symbolBar?.prevClose != null ? fmtVal(overview.symbolBar.prevClose) : "-"}</span>

          <span>Turnover {overview.totalTurnover != null ? fmtVal(overview.totalTurnover) : "-"} · Volume {overview.totalVolume != null ? fmtVal(overview.totalVolume) : "-"}</span>

          <span>{overview.marketStatus === "open" ? "● Market open" : overview.marketStatus === "pre-open" ? "● Pre-open" : "● Market closed"} · {overview.dataKind === "live" ? "live" : "end-of-day"} · {overview.latestDate ?? "-"}</span>

        </div>

      )}

      {/* footer note + volume + ADJ/UNADJ toggle (volume on and ADJ default on every open) */}

      <div className={`flex-wrap items-center gap-2 border-t border-border-subtle px-2 py-1 text-[9px] text-muted ${isMobileView ? "hidden" : "flex"}`}>

        <button type="button" aria-pressed={showVolume} onClick={() => setShowVolume((v) => !v)} className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold ${showVolume ? "bg-primary text-text-inverse border-primary" : "bg-surface text-muted border-border hover:text-foreground"}`} title="Show volume bars at the bottom of the chart">Volume {showVolume ? "ON" : "OFF"}</button>

        <span className="inline-flex overflow-hidden rounded border border-border" role="group" aria-label="Price adjustment">

          <button type="button" aria-pressed={adjustMode === "adj"} onClick={() => setAdjustMode("adj")} className={`px-2 py-0.5 text-[10px] font-bold ${adjustMode === "adj" ? "bg-primary text-text-inverse" : "bg-surface text-muted hover:text-foreground"}`} title="Adjusted prices (bonus/dividend adjusted). Default.">ADJ</button>

          <button type="button" aria-pressed={adjustMode === "unadj"} onClick={() => setAdjustMode("unadj")} className={`px-2 py-0.5 text-[10px] font-bold ${adjustMode === "unadj" ? "bg-primary text-text-inverse" : "bg-surface text-muted hover:text-foreground"}`} title="Raw traded prices, not adjusted.">UNADJ</button>

        </span>

        <span className="truncate">{isIntradayRes(resolution) ? (kind === "index" ? "Real intraday (from NEPSE graph) · saved in DB · last loaded kept when market closed" : "Real intraday candles · saved in DB · last loaded kept when market closed") : kind === "index" ? "Index chart · real daily bars (archived days + today's live graph)" : "Daily bars · Weekly/Monthly built from daily"}{adjustMode === "adj" ? " · ADJ (bonus/dividend adjusted)" : " · UNADJ (raw prices)"}</span>

      </div>

      {/* indicator settings */}

      {settingsFor && (

        <div className="fixed inset-0 z-[80] grid place-items-center bg-background/40 p-4" onClick={() => setSettingsFor(null)}>

          <div

            onClick={(e) => e.stopPropagation()}

            className={`w-full max-w-sm rounded-lg border p-3 ${dark ? "border-border bg-surface text-foreground" : "border-border bg-surface text-foreground"}`}

          >

            <div className="mb-2 flex items-center justify-between">

              <span className="text-[12px] font-bold">{indLabel(settingsFor)}</span>

              <button onClick={() => { removeIndicator(settingsFor.id); setSettingsFor(null); }} className="text-[11px] text-loss">Remove</button>

            </div>

            <label className="mb-2 block text-[10px]">

              Length

              <input

                type="number"

                min={2}

                value={settingsFor.length}

                onChange={(e) => {

                  const length = Math.max(2, Number(e.target.value) || 2);

                  updateIndicator(settingsFor.id, { length });

                  setSettingsFor({ ...settingsFor, length });

                }}

                className={`mt-1 w-full rounded border px-2 py-1 text-[11px] ${dark ? "border-border bg-surface-2 text-text-inverse" : "border-border bg-surface"}`}

              />

            </label>

            {settingsFor.mult != null && (

              <label className="mb-2 block text-[10px]">

                Multiplier

                <input

                  type="number"

                  step="0.1"

                  value={settingsFor.mult}

                  onChange={(e) => {

                    const mult = Number(e.target.value) || 1;

                    updateIndicator(settingsFor.id, { mult });

                    setSettingsFor({ ...settingsFor, mult });

                  }}

                  className={`mt-1 w-full rounded border px-2 py-1 text-[11px] ${dark ? "border-border bg-surface-2 text-text-inverse" : "border-border bg-surface"}`}

                />

              </label>

            )}

            <label className="mb-2 block text-[10px]">

              Colour

              <input

                type="color"

                value={settingsFor.color}

                onChange={(e) => {

                  updateIndicator(settingsFor.id, { color: e.target.value });

                  setSettingsFor({ ...settingsFor, color: e.target.value });

                }}

                className="mt-1 h-7 w-full"

              />

            </label>

            <label className="flex items-center gap-2 text-[10px]">

              <input

                type="checkbox"

                checked={settingsFor.visible}

                onChange={(e) => {

                  updateIndicator(settingsFor.id, { visible: e.target.checked });

                  setSettingsFor({ ...settingsFor, visible: e.target.checked });

                }}

              />

              Visible on chart

            </label>

            <div className={`mt-2 text-[9px] ${dark ? "text-[#94A3B8]" : "text-[#64748B]"}`}>

              Source is always close (or the indicator&apos;s own formula). Offset is not implemented yet.

            </div>

            <button onClick={() => setSettingsFor(null)} className="mt-3 w-full rounded bg-primary py-1.5 text-[11px] font-bold text-text-inverse">

              Done

            </button>

          </div>

        </div>

      )}

    </div>

    </section>

  );

}
