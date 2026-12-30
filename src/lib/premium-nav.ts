export type PremiumNavIcon =
  | "dashboard" | "market" | "fundamental" | "chart" | "activity" | "layers"
  | "broker" | "sparkles" | "table" | "portfolio" | "watchlist" | "paper"
  | "ipo" | "news" | "profile" | "search" | "trendUp" | "compare";

export type PremiumNavItem = {
  id: string;
  label: string;
  href: string;
  icon: PremiumNavIcon;
  badge?: string;
  /** path prefix or exact path used for active detection */
  matchPath: string;
  /** optional query param that must match for active state */
  matchQuery?: { key: string; value: string };
};

export type PremiumNavGroup = {
  id: string;
  label: string;
  icon: PremiumNavIcon;
  items: PremiumNavItem[];
};

export const PREMIUM_NAV_GROUPS: PremiumNavGroup[] = [
  {
    id: "overview",
    label: "OVERVIEW",
    icon: "dashboard",
    items: [
      { id: "live-market", label: "Live Market", href: "/market", icon: "market", matchPath: "/market" },
    ],
  },
  {
    id: "market-analysis",
    label: "MARKET ANALYSIS",
    icon: "chart",
    items: [
      { id: "fundamental", label: "Fundamental", href: "/fundamental", icon: "fundamental", matchPath: "/fundamental" },
      { id: "fundamental-overview", label: "Fundamental Overview", href: "/fundamental/overview", icon: "fundamental", matchPath: "/fundamental/overview" },
      { id: "fundamental-compare", label: "Fundamental Compare", href: "/fundamental/compare", icon: "compare", matchPath: "/fundamental/compare" },
      { id: "fundamental-reports", label: "Fundamental Reports", href: "/fundamental/reports", icon: "table", matchPath: "/fundamental/reports" },
      { id: "dividend-analysis", label: "Dividend Analysis", href: "/fundamental/dividend-analysis", icon: "activity", matchPath: "/fundamental/dividend-analysis" },
      { id: "stock-vs-industry", label: "Stock vs Industry", href: "/fundamental/stock-vs-industry", icon: "compare", matchPath: "/fundamental/stock-vs-industry" },
      { id: "about-stock", label: "About Stock", href: "/about-stock", icon: "search", matchPath: "/about-stock" },
      { id: "advanced-chart", label: "Advanced Chart", href: "/chart", icon: "chart", matchPath: "/chart" },
      { id: "vsa-sensor", label: "VSA Sensor", href: "/vsa-sensor", icon: "activity", matchPath: "/vsa-sensor" },
      { id: "price-action", label: "Price Action", href: "/price-action", icon: "chart", matchPath: "/price-action" },
      { id: "data-analysis", label: "Data Analysis", href: "/data-analysis", icon: "activity", matchPath: "/data-analysis" },
      { id: "ai-analysis", label: "AI Stock Analysis", href: "/ai-analysis", icon: "sparkles", matchPath: "/ai-analysis" },
      { id: "compare-stocks", label: "Compare Stocks", href: "/compare", icon: "compare", matchPath: "/compare" },
    ],
  },
  {
    id: "price-action-tools",
    label: "PRICE ACTION TOOLS",
    icon: "chart",
    items: [
      { id: "pa-overview", label: "Price Action Overview", href: "/price-action/overview", icon: "chart", matchPath: "/price-action/overview" },
      { id: "pa-candles", label: "Candle Patterns", href: "/price-action/candles", icon: "chart", matchPath: "/price-action/candles" },
      { id: "pa-chart-patterns", label: "Chart Patterns", href: "/price-action/chart-patterns", icon: "chart", matchPath: "/price-action/chart-patterns" },
      { id: "pa-fibonacci", label: "Fibonacci", href: "/price-action/fibonacci", icon: "chart", matchPath: "/price-action/fibonacci" },
      { id: "pa-zones", label: "Zones", href: "/price-action/zones", icon: "chart", matchPath: "/price-action/zones" },
      { id: "pa-structure", label: "Market Structure", href: "/price-action/structure", icon: "chart", matchPath: "/price-action/structure" },
      { id: "pa-wyckoff", label: "Wyckoff Analysis", href: "/price-action/wyckoff", icon: "chart", matchPath: "/price-action/wyckoff" },
      { id: "pa-market-profile", label: "Market Profile", href: "/price-action/market-profile", icon: "chart", matchPath: "/price-action/market-profile" },
      { id: "pa-volume-flow", label: "Volume Flow", href: "/price-action/volume-flow", icon: "activity", matchPath: "/price-action/volume-flow" },
      { id: "pa-smart-money", label: "Smart Money Analysis", href: "/price-action/smart-money", icon: "chart", matchPath: "/price-action/smart-money" },
      { id: "pa-mtf-scanner", label: "Multi-Timeframe Scanner", href: "/price-action/mtf-scanner", icon: "activity", matchPath: "/price-action/mtf-scanner" },
      { id: "pa-breakout-retest", label: "Breakout Retest", href: "/price-action/breakout-retest", icon: "trendUp", matchPath: "/price-action/breakout-retest" },
      { id: "pa-trend-momentum", label: "Trend Momentum", href: "/price-action/trend-momentum", icon: "trendUp", matchPath: "/price-action/trend-momentum" },
      { id: "pa-volatility-range", label: "Volatility Range", href: "/price-action/volatility-range", icon: "activity", matchPath: "/price-action/volatility-range" },
      { id: "pa-risk-trade-plan", label: "Risk Trade Plan", href: "/price-action/risk-trade-plan", icon: "activity", matchPath: "/price-action/risk-trade-plan" },
      { id: "pa-backtest-performance", label: "Backtest Performance", href: "/price-action/backtest-performance", icon: "activity", matchPath: "/price-action/backtest-performance" },
    ],
  },
  {
    id: "technical-signals",
    label: "TECHNICAL & SIGNALS",
    icon: "activity",
    items: [
      { id: "indicators-signals", label: "Indicators & Signals", href: "/signals/performance", icon: "activity", matchPath: "/signals" },
      { id: "dow-theory", label: "Dow Theory – Trend Analysis", href: "/dow-theory", icon: "chart", matchPath: "/dow-theory" },
      { id: "breakout", label: "Breakout", href: "/breakout", icon: "trendUp", matchPath: "/breakout" },
      { id: "level-trading", label: "Level Trading", href: "/level-trading", icon: "layers", matchPath: "/level-trading" },
      { id: "probability", label: "Probability Watchlist", href: "/probability", icon: "sparkles", matchPath: "/probability" },
      { id: "relative-strength", label: "Relative Strength", href: "/relative-strength", icon: "chart", matchPath: "/relative-strength" },
      { id: "rsi-intelligence", label: "RSI Intelligence", href: "/rsi-intelligence", icon: "activity", matchPath: "/rsi-intelligence" },
      { id: "mfi-intelligence", label: "MFI Intelligence", href: "/mfi-intelligence", icon: "activity", matchPath: "/mfi-intelligence" },
      { id: "bullish-scanner", label: "Bullish Scanner", href: "/bullish-scanner", icon: "trendUp", matchPath: "/bullish-scanner" },
      { id: "alerts", label: "Alerts", href: "/alerts", icon: "activity", matchPath: "/alerts" },
    ],
  },
  {
    id: "smart-money-flow",
    label: "SMART MONEY & FLOW",
    icon: "broker",
    items: [
      { id: "smart-money", label: "Smart Money", href: "/smart-money", icon: "chart", matchPath: "/smart-money" },
      { id: "sector-rotation", label: "Sector Rotation", href: "/sector-rotation", icon: "layers", matchPath: "/sector-rotation" },
      {
        id: "broker-analysis", label: "Broker Analysis", href: "/broker-analysis", icon: "broker", matchPath: "/broker-analysis",
        matchQuery: { key: "tab", value: "" }, // default tab
      },
      { id: "broker-favorite", label: "Broker Favorite", href: "/broker-analysis?tab=favorite", icon: "sparkles", matchPath: "/broker-analysis", matchQuery: { key: "tab", value: "favorite" } },
      { id: "zero-sum", label: "Zero-Sum Floorsheet", href: "/broker-analysis?tab=zero-sum", icon: "compare", matchPath: "/broker-analysis", matchQuery: { key: "tab", value: "zero-sum" } },
      { id: "broker-performance", label: "Performance", href: "/broker-analysis?tab=performance", icon: "chart", matchPath: "/broker-analysis", matchQuery: { key: "tab", value: "performance" } },
      { id: "tms-mero", label: "TMS & Mero Share", href: "/orderflow", icon: "fundamental", matchPath: "/orderflow" },
      { id: "floorsheet-live", label: "Floorsheet Live Today", href: "/floorsheet-live", icon: "table", matchPath: "/floorsheet-live" },
    ],
  },
  {
    id: "trading-portfolio",
    label: "TRADING & PORTFOLIO",
    icon: "portfolio",
    items: [
      { id: "trade-strategy", label: "Trade Strategy", href: "/algo", icon: "activity", matchPath: "/algo" },
      { id: "paper-trading", label: "Paper Trading", href: "/paper-trading", icon: "paper", badge: "DEMO", matchPath: "/paper-trading" },
      { id: "portfolio", label: "Portfolio", href: "/portfolio", icon: "portfolio", matchPath: "/portfolio" },
      { id: "watchlist", label: "Watchlist", href: "/watchlist", icon: "watchlist", matchPath: "/watchlist" },
      { id: "ipo", label: "IPO / FPO", href: "/ipo", icon: "ipo", matchPath: "/ipo" },
    ],
  },
  {
    id: "updates-account",
    label: "UPDATES & ACCOUNT",
    icon: "profile",
    items: [
      { id: "news", label: "News & Updates", href: "/news", icon: "news", matchPath: "/news" },
      { id: "profile", label: "Profile & Settings", href: "/profile", icon: "profile", matchPath: "/profile" },
    ],
  },
];

export function isPremiumItemActive(item: PremiumNavItem, pathname: string, searchParams: URLSearchParams | null): boolean {
  if (pathname !== item.matchPath && !pathname.startsWith(item.matchPath + "/")) return false;
  if (!item.matchQuery) return true;
  const { key, value } = item.matchQuery;
  const actual = searchParams?.get(key) ?? "";
  if (value === "") {
    // default tab: active when no tab param or tab not one of the special tabs
    if (actual === "" ) return true;
    // broker-analysis default stock tab
    if (key === "tab" && (actual === "stock" || actual === "broker" || actual === "flow" || actual === "summary" || actual === "accumulation")) return true;
    return false;
  }
  return actual === value;
}

export function filterPremiumNav(query: string): PremiumNavGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return PREMIUM_NAV_GROUPS;
  return PREMIUM_NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) => it.label.toLowerCase().includes(q)),
  })).filter((g) => g.items.length > 0);
}