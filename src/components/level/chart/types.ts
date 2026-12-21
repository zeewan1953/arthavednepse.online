export type ChartType =
  | "candles" | "hollow" | "bars" | "line" | "area" | "baseline" | "heikin"
  | "renko" | "linebreak" | "kagi" | "pnf" | "range";

export type IndicatorCategory =
  | "Trend" | "Momentum" | "Volume" | "Volatility" | "Support & Resistance" | "Statistical" | "Custom";

export type IndicatorPane = "overlay" | "lower";

export type IndicatorConfig = {
  id: string;
  key: string;
  label: string;
  category: IndicatorCategory;
  pane: IndicatorPane;
  color: string;
  color2?: string;
  width: 1 | 2 | 3;
  visible: boolean;
  params: Record<string, number>;
  source?: "close" | "open" | "high" | "low";
};

export type CompareItem = { symbol: string; color: string; description?: string };

export type ChartSettings = {
  theme: "light" | "dark";
  showSymbolInfo: boolean;
  showOHLC: boolean;
  showVolumeValue: boolean;
  showIndicatorLegend: boolean;
  scaleMode: "auto" | "percent" | "log" | "indexed100" | "reverse";
  showRightScale: boolean;
  showTimeScale: boolean;
  bgColor: string;
  textColor: string;
  gridColor: string;
  gridVisible: boolean;
  borderColor: string;
  crosshairColor: string;
  crosshairMode: "normal" | "magnet" | "hidden";
  watermark: string;
  rightMargin: number;
  lineWidth: 1 | 2 | 3;
  showTradingObjects: boolean;
  showEvents: boolean;
  showDrawings: boolean;
  lockDrawings: boolean;
};

export type DrawingTool = "cursor" | "trend" | "ray" | "extended" | "hline" | "hray" | "vline" | "cross"
  | "arrow" | "infoLine" | "angle" | "channel" | "pitchfork" | "fib" | "fibExtension" | "fibChannel"
  | "fibTime" | "fibFan" | "rect" | "ellipse" | "triangle" | "text" | "priceLabel" | "priceRange" | "dateRange";

export const THREE_POINT_TOOLS: DrawingTool[] = ["channel", "pitchfork", "fibExtension", "fibChannel", "triangle"];

export type Drawing = {
  id: string;
  tool: string;
  t1: number;
  p1: number;
  t2?: number;
  p2?: number;
  t3?: number;
  p3?: number;
  text?: string;
  width?: number;
  levels?: number[];
  showLabels?: boolean;
  extendLeft?: boolean;
  extendRight?: boolean;
  reverse?: boolean;
  color: string;
  visible: boolean;
  locked: boolean;
};

export type SavedLayout = {
  id: string;
  name: string;
  savedAt: number;
  state: {
    symbol: string;
    resolution: string;
    chartType: ChartType;
    indicators: IndicatorConfig[];
    compare: CompareItem[];
    drawings: Drawing[];
    settings: ChartSettings;
  };
};

export type AlertRecord = {
  id: number;
  alert_type: "price" | "signal";
  symbol: string | null;
  signal_name?: string | null;
  condition: "above" | "below" | "crosses_up" | "crosses_down";
  threshold: number;
  is_active: number;
  created_at: number;
  last_triggered_at?: number | null;
};

export const DEFAULT_SETTINGS: ChartSettings = {
  theme: "light",
  showSymbolInfo: true,
  showOHLC: true,
  showVolumeValue: true,
  showIndicatorLegend: true,
  scaleMode: "auto",
  showRightScale: true,
  showTimeScale: true,
  bgColor: "#ffffff",
  textColor: "#131722",
  gridColor: "#f0f1f3",
  gridVisible: true,
  borderColor: "#e0e3eb",
  crosshairColor: "#9b9fa9",
  crosshairMode: "normal",
  watermark: "",
  rightMargin: 6,
  lineWidth: 2,
  showTradingObjects: false,
  showEvents: false,
  showDrawings: true,
  lockDrawings: false,
};

export const RESOLUTION_GROUPS: Array<{
  group: string;
  items: Array<{ id: string; label: string; supported: boolean; note?: string }>;
}> = [
  {
    group: "Seconds",
    items: [
      { id: "1s", label: "1s", supported: false, note: "No stored second data" },
      { id: "5s", label: "5s", supported: false, note: "No stored second data" },
      { id: "15s", label: "15s", supported: false, note: "No stored second data" },
      { id: "30s", label: "30s", supported: false, note: "No stored second data" },
    ],
  },
  {
    group: "Minutes",
    items: [
      { id: "1", label: "1m", supported: true },
      { id: "3", label: "3m", supported: true },
      { id: "5", label: "5m", supported: true },
      { id: "15", label: "15m", supported: true },
      { id: "30", label: "30m", supported: true },
      { id: "45", label: "45m", supported: true },
    ],
  },
  {
    group: "Hours",
    items: [
      { id: "60", label: "1H", supported: true },
      { id: "120", label: "2H", supported: false, note: "Not built by backend" },
      { id: "180", label: "3H", supported: false, note: "Not built by backend" },
      { id: "240", label: "4H", supported: false, note: "Not built by backend" },
      { id: "720", label: "12H", supported: false, note: "Not built by backend" },
    ],
  },
  {
    group: "Days",
    items: [
      { id: "1D", label: "1D", supported: true },
      { id: "2D", label: "2D", supported: false, note: "Not built by backend" },
      { id: "3D", label: "3D", supported: false, note: "Not built by backend" },
    ],
  },
  {
    group: "Weeks",
    items: [
      { id: "1W", label: "1W", supported: true },
      { id: "2W", label: "2W", supported: false, note: "Not built by backend" },
      { id: "3W", label: "3W", supported: false, note: "Not built by backend" },
    ],
  },
  {
    group: "Months",
    items: [
      { id: "1M", label: "1M", supported: true },
      { id: "3M", label: "3M", supported: false, note: "Not built by backend" },
      { id: "6M", label: "6M", supported: false, note: "Not built by backend" },
      { id: "12M", label: "12M", supported: false, note: "Not built by backend" },
    ],
  },
];

export const RESOLUTION_LABEL: Record<string, string> = Object.fromEntries(
  RESOLUTION_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label])),
);

export const CHART_TYPES: Array<{ id: ChartType; name: string; desc: string; supported: boolean; note?: string }> = [
  { id: "candles", name: "Candles", desc: "Open, high, low, close candles", supported: true },
  { id: "hollow", name: "Hollow Candles", desc: "Candles with hollow up bodies", supported: false, note: "Not available in current chart engine" },
  { id: "bars", name: "Bars", desc: "OHLC bars", supported: true },
  { id: "line", name: "Line", desc: "Close price line", supported: true },
  { id: "area", name: "Area", desc: "Close line with filled area", supported: true },
  { id: "baseline", name: "Baseline", desc: "Line with colored baseline at first close", supported: true },
  { id: "heikin", name: "Heikin Ashi", desc: "Smoothed average candles", supported: true },
  { id: "renko", name: "Renko", desc: "Brick chart built on price moves", supported: false, note: "Needs brick-size engine; not built" },
  { id: "linebreak", name: "Line Break", desc: "Three-line break chart", supported: false, note: "Not built in current chart engine" },
  { id: "kagi", name: "Kagi", desc: "Reversal-based Kagi chart", supported: false, note: "Not built in current chart engine" },
  { id: "pnf", name: "Point & Figure", desc: "Box-size Point & Figure chart", supported: false, note: "Not built in current chart engine" },
  { id: "range", name: "Range", desc: "Fixed-range candles", supported: false, note: "Not built in current chart engine" },
];

export const COMPARE_COLORS = ["#f59e0b", "#8b5cf6", "#ec4899", "#0891b2", "#84cc16", "#f97316"];
