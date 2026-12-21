import type { IndicatorCategory, IndicatorConfig, IndicatorPane } from "./types";

export type IndicatorDef = {
  key: string;
  name: string;
  category: IndicatorCategory;
  pane: IndicatorPane;
  color: string;
  color2?: string;
  params: Array<{ key: string; label: string; def: number; min: number; max: number }>;
  supported: boolean;
  note?: string;
  desc: string;
};

/** Indicators whose maths AND chart rendering are implemented in this engine. */
export const INDICATOR_CATALOG: IndicatorDef[] = [
  // ── Trend ────────────────────────────────────────────────
  { key: "sma", name: "SMA", category: "Trend", pane: "overlay", color: "#2962ff", params: [{ key: "length", label: "Length", def: 20, min: 1, max: 500 }], supported: true, desc: "Simple Moving Average of source price." },
  { key: "ema", name: "EMA", category: "Trend", pane: "overlay", color: "#38bdf8", params: [{ key: "length", label: "Length", def: 21, min: 1, max: 500 }], supported: true, desc: "Exponential Moving Average." },
  { key: "wma", name: "WMA", category: "Trend", pane: "overlay", color: "#f59e0b", params: [{ key: "length", label: "Length", def: 20, min: 1, max: 500 }], supported: true, desc: "Weighted Moving Average." },
  { key: "tma", name: "TMA", category: "Trend", pane: "overlay", color: "#a855f7", params: [{ key: "length", label: "Length", def: 20, min: 2, max: 200 }], supported: true, desc: "Triangular Moving Average (SMA of SMA)." },
  { key: "dma", name: "DMA", category: "Trend", pane: "overlay", color: "#14b8a6", params: [{ key: "length", label: "Length", def: 20, min: 2, max: 200 }, { key: "displacement", label: "Displacement", def: 5, min: 1, max: 50 }], supported: true, desc: "Displaced Moving Average (SMA shifted forward)." },
  { key: "vwap", name: "VWAP", category: "Trend", pane: "overlay", color: "#06b6d4", params: [], supported: true, desc: "Session-anchored volume weighted average price." },
  { key: "supertrend", name: "Supertrend", category: "Trend", pane: "overlay", color: "#22c55e", color2: "#ef5350", params: [{ key: "length", label: "ATR Length", def: 10, min: 1, max: 100 }, { key: "mult", label: "Factor", def: 3, min: 0.1, max: 20 }], supported: true, desc: "ATR band trend line." },
  { key: "ichimoku", name: "Ichimoku Cloud", category: "Trend", pane: "overlay", color: "#2962ff", color2: "#e91e63", params: [{ key: "tenkan", label: "Conversion", def: 9, min: 1, max: 200 }, { key: "kijun", label: "Base", def: 26, min: 1, max: 200 }, { key: "senkou", label: "Span B", def: 52, min: 1, max: 300 }], supported: true, desc: "Tenkan, Kijun, Senkou spans and Chikou." },
  { key: "psar", name: "Parabolic SAR", category: "Trend", pane: "overlay", color: "#f59e0b", params: [{ key: "step", label: "Step", def: 0.02, min: 0.001, max: 0.2 }, { key: "max", label: "Max", def: 0.2, min: 0.01, max: 1 }], supported: true, desc: "Stop and reverse dots." },
  { key: "adx", name: "ADX", category: "Trend", pane: "lower", color: "#2962ff", color2: "#ef5350", params: [{ key: "length", label: "DI Length", def: 14, min: 1, max: 100 }], supported: true, desc: "Average Directional Index with +DI and -DI." },
  // ── Momentum ─────────────────────────────────────────────
  { key: "rsi", name: "RSI", category: "Momentum", pane: "lower", color: "#7e57c2", params: [{ key: "length", label: "Length", def: 14, min: 2, max: 100 }], supported: true, desc: "Relative Strength Index (Wilder)." },
  { key: "macd", name: "MACD", category: "Momentum", pane: "lower", color: "#2962ff", color2: "#ff9800", params: [{ key: "fast", label: "Fast", def: 12, min: 1, max: 100 }, { key: "slow", label: "Slow", def: 26, min: 2, max: 200 }, { key: "signal", label: "Signal", def: 9, min: 1, max: 100 }], supported: true, desc: "Moving Average Convergence Divergence." },
  { key: "stoch", name: "Stochastic", category: "Momentum", pane: "lower", color: "#2962ff", color2: "#ef5350", params: [{ key: "length", label: "%K Length", def: 14, min: 1, max: 100 }, { key: "smooth", label: "%D Smooth", def: 3, min: 1, max: 20 }], supported: true, desc: "Stochastic oscillator %K and %D." },
  { key: "cci", name: "CCI", category: "Momentum", pane: "lower", color: "#8b5cf6", params: [{ key: "length", label: "Length", def: 20, min: 2, max: 100 }], supported: true, desc: "Commodity Channel Index." },
  { key: "willr", name: "Williams %R", category: "Momentum", pane: "lower", color: "#e91e63", params: [{ key: "length", label: "Length", def: 14, min: 2, max: 100 }], supported: true, desc: "Williams Percent Range." },
  // ── Volume ───────────────────────────────────────────────
  { key: "obv", name: "OBV", category: "Volume", pane: "lower", color: "#0ea5e9", params: [], supported: true, desc: "On Balance Volume." },
  { key: "mfi", name: "MFI", category: "Volume", pane: "lower", color: "#14b8a6", params: [{ key: "length", label: "Length", def: 14, min: 2, max: 100 }], supported: true, desc: "Money Flow Index." },
  { key: "cmf", name: "CMF", category: "Volume", pane: "lower", color: "#f97316", params: [{ key: "length", label: "Length", def: 20, min: 2, max: 100 }], supported: true, desc: "Chaikin Money Flow." },
  { key: "volprofile", name: "Volume Profile", category: "Volume", pane: "overlay", color: "#64748b", params: [{ key: "rows", label: "Rows", def: 24, min: 4, max: 100 }], supported: false, note: "Profile renderer is not built in this chart engine yet.", desc: "Volume by price histogram." },
  // ── Volatility ───────────────────────────────────────────
  { key: "bb", name: "Bollinger Bands", category: "Volatility", pane: "overlay", color: "#64748b", params: [{ key: "length", label: "Length", def: 20, min: 2, max: 200 }, { key: "mult", label: "Std Dev", def: 2, min: 0.1, max: 6 }], supported: true, desc: "Middle band with upper and lower standard deviation bands." },
  { key: "atr", name: "ATR", category: "Volatility", pane: "lower", color: "#ec4899", params: [{ key: "length", label: "Length", def: 14, min: 1, max: 100 }], supported: true, desc: "Average True Range." },
  { key: "kc", name: "Keltner Channels", category: "Volatility", pane: "overlay", color: "#795548", params: [{ key: "length", label: "Length", def: 20, min: 1, max: 200 }, { key: "mult", label: "ATR Mult", def: 2, min: 0.1, max: 10 }], supported: true, desc: "EMA channel with ATR bands." },
  { key: "dc", name: "Donchian Channels", category: "Volatility", pane: "overlay", color: "#64748b", params: [{ key: "length", label: "Length", def: 20, min: 1, max: 200 }], supported: true, desc: "Highest high and lowest low channel." },
  // ── Support & Resistance ─────────────────────────────────
  { key: "pivot", name: "Pivot Points", category: "Support & Resistance", pane: "overlay", color: "#64748b", params: [], supported: true, desc: "Classic floor pivots (P, R1-R3, S1-S3) from the last bar." },
  { key: "fibauto", name: "Fibonacci Retracement (Auto)", category: "Support & Resistance", pane: "overlay", color: "#f59e0b", params: [], supported: true, desc: "Auto Fib levels from the loaded swing high/low." },
  // ── Statistical / Custom ─────────────────────────────────
  { key: "stdev", name: "Standard Deviation", category: "Statistical", pane: "lower", color: "#64748b", params: [{ key: "length", label: "Length", def: 20, min: 2, max: 200 }], supported: true, desc: "Rolling standard deviation of close." },
  { key: "custom", name: "Custom Indicator (Pine-like)", category: "Custom", pane: "overlay", color: "#2962ff", params: [], supported: false, note: "Custom script execution is not built.", desc: "User-authored indicator scripts." },
];

const extraIndicators: Array<[string, string, IndicatorCategory, IndicatorPane, number | null]> = [
  ["hma", "Hull Moving Average", "Trend", "overlay", 20],
  ["dema", "Double EMA", "Trend", "overlay", 20],
  ["tema", "Triple EMA", "Trend", "overlay", 20],
  ["kama", "Kaufman Adaptive MA", "Trend", "overlay", 10],
  ["vwma", "Volume Weighted MA", "Volume", "overlay", 20],
  ["zlema", "Zero Lag EMA", "Trend", "overlay", 21],
  ["roc", "Rate of Change", "Momentum", "lower", 12],
  ["ao", "Awesome Oscillator", "Momentum", "lower", null],
  ["trix", "TRIX", "Momentum", "lower", 15],
  ["ppo", "Percentage Price Oscillator", "Momentum", "lower", null],
  ["aroon", "Aroon", "Trend", "lower", 14],
  ["uo", "Ultimate Oscillator", "Momentum", "lower", null],
  ["stochrsi", "Stochastic RSI", "Momentum", "lower", null],
  ["cmo", "Chande Momentum Oscillator", "Momentum", "lower", 14],
  ["tsi", "True Strength Index", "Momentum", "lower", null],
  ["momentum", "Momentum", "Momentum", "lower", 12],
  ["vortex", "Vortex", "Trend", "lower", 14],
  ["adl", "Accumulation / Distribution", "Volume", "lower", null],
  ["force", "Force Index", "Volume", "lower", 13],
  ["volosc", "Volume Oscillator", "Volume", "lower", null],
  ["histvol", "Historical Volatility", "Volatility", "lower", 20],
  ["bop", "Balance of Power", "Momentum", "lower", null],
  ["pvt", "Price Volume Trend", "Volume", "lower", null],
];
for (const [key, name, category, pane, length] of extraIndicators) {
  INDICATOR_CATALOG.push({
    key, name, category, pane, color: "#38bdf8", color2: "#ef5350",
    params: length == null ? [] : [{ key: "length", label: "Length", def: length, min: 2, max: 500 }],
    supported: true, desc: name + " calculated from the loaded market bars.",
  });
}

for (const [key, name, category, length] of [
  ["dpo", "Detrended Price Oscillator", "Momentum", 20],
  ["elder", "Elder Ray Index", "Momentum", 13],
  ["ppohist", "PPO Histogram", "Momentum", null],
  ["nvi", "Negative Volume Index", "Volume", null],
  ["bbwidth", "Bollinger Band Width", "Volatility", 20],
  ["bbpercent", "Bollinger Bands %B", "Volatility", 20],
] as const) {
  INDICATOR_CATALOG.push({
    key, name, category, pane: "lower", color: "#38bdf8", color2: "#ef5350", supported: true,
    params: [
      ...(length == null ? [] : [{ key: "length", label: "Length", def: length, min: 2, max: 500 }]),
      ...(["bbwidth", "bbpercent"].includes(key) ? [{ key: "mult", label: "Std Dev", def: 2, min: 0.1, max: 6 }] : []),
    ],
    desc: name + " calculated from the loaded market bars.",
  });
}

INDICATOR_CATALOG.push(
  ...([
    ["alma", "Arnaud Legoux MA", "Trend", "overlay", 9],
    ["lsma", "Least Squares MA", "Trend", "overlay", 25],
    ["rma", "Wilder's RMA", "Trend", "overlay", 14],
    ["regchannel", "Linear Regression Channel", "Trend", "overlay", 20],
    ["chandelier", "Chandelier Exit", "Volatility", "overlay", 22],
    ["starc", "STARC Bands", "Volatility", "overlay", 20],
    ["dcwidth", "Donchian Width", "Volatility", "lower", 20],
    ["chaikin", "Chaikin Oscillator", "Volume", "lower", null],
    ["rvol", "Relative Volume", "Volume", "lower", 20],
    ["zscore", "Price Z-Score", "Statistical", "lower", 20],
    ["regr2", "Regression R-Squared", "Statistical", "lower", 20],
  ] as Array<[string, string, IndicatorCategory, IndicatorPane, number | null]>).map(([key, name, category, pane, length]) => ({
    key, name, category, pane, color: "#38bdf8", color2: "#ef5350", supported: true,
    params: [
      ...(length == null ? [] : [{ key: "length", label: "Length", def: length, min: 2, max: 500 }]),
      ...(["regchannel", "chandelier", "starc"].includes(key) ? [{ key: "mult", label: "Multiplier", def: key === "chandelier" ? 3 : key === "starc" ? 1 : 2, min: 0.1, max: 10 }] : []),
      ...(key === "starc" ? [{ key: "atr", label: "ATR length", def: 14, min: 2, max: 200 }] : []),
    ],
    desc: name + " calculated from the loaded market bars.",
  })),
);

export function requiresVolume(key: string): boolean {
  return ["vwap", "vwma", "obv", "mfi", "cmf", "adl", "force", "volosc", "nvi", "chaikin", "rvol", "pvt"].includes(key);
}

export const INDICATOR_CATEGORIES: IndicatorCategory[] = ["Trend", "Momentum", "Volume", "Volatility", "Support & Resistance", "Statistical", "Custom"];

export function makeIndicator(def: IndicatorDef, overrides?: Partial<IndicatorConfig>): IndicatorConfig {
  return {
    id: `${def.key}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`,
    key: def.key,
    label: def.name,
    category: def.category,
    pane: def.pane,
    color: def.color,
    color2: def.color2,
    width: 2,
    visible: true,
    params: Object.fromEntries(def.params.map((p) => [p.key, p.def])),
    source: "close",
    ...overrides,
  };
}

export function defOf(key: string): IndicatorDef | undefined {
  return INDICATOR_CATALOG.find((d) => d.key === key);
}
