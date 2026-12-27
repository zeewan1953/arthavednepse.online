export type NavIconKey =
  | "dashboard"
  | "fundamental"
  | "broker"
  | "technical"
  | "market"
  | "watchlist"
  | "paper"
  | "portfolio"
  | "ipo"
  | "news"
  | "profile"
  | "chart"
  | "table"
  | "trendUp"
  | "trendDown"
  | "layers"
  | "search"
  | "compare"
  | "calendar"
  | "check"
  | "activity"
  | "sparkles"
  | "shield"
  | "bell";

export type SubTabDef = {
  id: string;
  label: string;
  href: string;
  icon: NavIconKey;
  match?: {
    path?: string;
    queryKey?: string;
    queryValue?: string;
    defaultWhenMissing?: boolean;
  };
};

export type MainNavDef = {
  id: string;
  label: string;
  href: string;
  icon: NavIconKey;
  badge?: string;
  matchPaths: string[];
  subTabs: SubTabDef[];
};

/**
 * Single source of truth for sidebar main pages and context-sensitive
 * horizontal sub-section tabs. Uses ONLY real existing application routes.
 */
export const MAIN_NAV: MainNavDef[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/dashboard",
    icon: "dashboard",
    matchPaths: ["/dashboard", "/"],
    subTabs: [
      {
        id: "overview",
        label: "Dashboard",
        href: "/dashboard",
        icon: "dashboard",
        match: { path: "/dashboard", queryKey: "view", queryValue: "", defaultWhenMissing: true },
      },
      {
        id: "market-overview",
        label: "Market Overview",
        href: "/market",
        icon: "market",
        match: { path: "/market" },
      },
      {
        id: "top-gainers",
        label: "Top Gainers",
        href: "/dashboard?focus=gainers",
        icon: "trendUp",
        match: { path: "/dashboard", queryKey: "focus", queryValue: "gainers" },
      },
      {
        id: "top-losers",
        label: "Top Losers",
        href: "/dashboard?focus=losers",
        icon: "trendDown",
        match: { path: "/dashboard", queryKey: "focus", queryValue: "losers" },
      },
      {
        id: "sectors",
        label: "Sector Analysis",
        href: "/sectors",
        icon: "layers",
        match: { path: "/sectors" },
      },
      {
        id: "index-chart",
        label: "Index Chart",
        href: "/chart?symbol=NEPSE",
        icon: "chart",
        match: { path: "/chart" },
      },
      {
        id: "universe",
        label: "3D Universe",
        href: "/dashboard?view=universe",
        icon: "sparkles",
        match: { path: "/dashboard", queryKey: "view", queryValue: "universe" },
      },
    ],
  },
  {
    id: "fundamental",
    label: "Fundamental",
    href: "/fundamental",
    icon: "fundamental",
    matchPaths: ["/fundamental", "/stock"],
    subTabs: [
      {
        id: "search",
        label: "Company Details",
        href: "/fundamental?view=search",
        icon: "search",
        match: { path: "/fundamental", queryKey: "view", queryValue: "search", defaultWhenMissing: true },
      },
      {
        id: "table",
        label: "All Companies",
        href: "/fundamental?view=table",
        icon: "table",
        match: { path: "/fundamental", queryKey: "view", queryValue: "table" },
      },
      {
        id: "overview",
        label: "Overview",
        href: "/fundamental/overview",
        icon: "fundamental",
        match: { path: "/fundamental/overview" },
      },
      {
        id: "reports",
        label: "Reports",
        href: "/fundamental/reports",
        icon: "news",
        match: { path: "/fundamental/reports" },
      },
      {
        id: "stock-vs-industry",
        label: "Stock vs Industry",
        href: "/fundamental/stock-vs-industry",
        icon: "layers",
        match: { path: "/fundamental/stock-vs-industry" },
      },
      {
        id: "compare",
        label: "Compare",
        href: "/fundamental/compare",
        icon: "compare",
        match: { path: "/fundamental/compare" },
      },
      {
        id: "dividend-analysis",
        label: "Dividend Analysis",
        href: "/fundamental/dividend-analysis",
        icon: "trendUp",
        match: { path: "/fundamental/dividend-analysis" },
      },
    ],
  },
  {
    id: "broker-analysis",
    label: "Broker Analysis",
    href: "/broker-analysis",
    icon: "broker",
    matchPaths: ["/broker-analysis", "/broker", "/accumulation", "/floorsheet", "/floorsheet-live"],
    subTabs: [
      {
        id: "stock",
        label: "Stock Wise",
        href: "/broker-analysis?tab=stock",
        icon: "table",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "stock", defaultWhenMissing: true },
      },
      {
        id: "broker",
        label: "Broker Wise",
        href: "/broker-analysis?tab=broker",
        icon: "broker",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "broker" },
      },
      {
        id: "flow",
        label: "Flow",
        href: "/broker-analysis?tab=flow",
        icon: "activity",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "flow" },
      },
      {
        id: "summary",
        label: "Summary",
        href: "/broker-analysis?tab=summary",
        icon: "fundamental",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "summary" },
      },
      {
        id: "accumulation",
        label: "Broker Accumulation",
        href: "/broker-analysis?tab=accumulation",
        icon: "trendUp",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "accumulation" },
      },
      {
        id: "floorsheet-live",
        label: "Floorsheet Live Today",
        href: "/broker-analysis?tab=floorsheet-live",
        icon: "layers",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "floorsheet-live" },
      },
      {
        id: "zero-sum",
        label: "Zero-Sum Floorsheet",
        href: "/broker-analysis?tab=zero-sum",
        icon: "compare",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "zero-sum" },
      },
      {
        id: "favorite",
        label: "Broker Favorite",
        href: "/broker-analysis?tab=favorite",
        icon: "sparkles",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "favorite" },
      },
      {
        id: "performance",
        label: "Performance",
        href: "/broker-analysis?tab=performance",
        icon: "chart",
        match: { path: "/broker-analysis", queryKey: "tab", queryValue: "performance" },
      },
    ],
  },
  {
    id: "about-stock",
    label: "ABOUT STOCK",
    href: "/about-stock",
    icon: "search",
    matchPaths: ["/about-stock"],
    subTabs: [
      {
        id: "overview",
        label: "Overview",
        href: "/about-stock",
        icon: "search",
        match: { path: "/about-stock", defaultWhenMissing: true },
      },
    ],
  },
  {
    id: "technical",
    label: "Technical & Signals",
    href: "/signals/performance",
    icon: "technical",
    matchPaths: ["/scanner", "/strategies"],
    subTabs: [],
  },
  {
    id: "indicators-signals",
    label: "Indicators & Signals",
    href: "/signals/performance",
    icon: "activity",
    matchPaths: ["/signals"],
    subTabs: [],
  },
  {
    id: "breakout",
    label: "Breakout",
    href: "/breakout",
    icon: "trendUp",
    matchPaths: ["/breakout"],
    subTabs: [],
  },
  {
    id: "level-trading",
    label: "Level Trading",
    href: "/level-trading",
    icon: "layers",
    matchPaths: ["/level-trading"],
    subTabs: [],
  },
  {
    id: "probability",
    label: "Probability Watchlist",
    href: "/probability",
    icon: "sparkles",
    matchPaths: ["/probability"],
    subTabs: [],
  },
    {
    id: "relative-strength",
    label: "Relative Strength",
    href: "/relative-strength",
    icon: "chart",
    matchPaths: ["/relative-strength"],
    subTabs: [],
  },
  {
    id: "sector-rotation",
    label: "Sector Rotation",
    href: "/sector-rotation",
    icon: "layers",
    matchPaths: ["/sector-rotation"],
    subTabs: [],
  },
  {
    id: "order-flow",
    label: "TMS & Mero share",
    href: "/orderflow",
    icon: "fundamental",
    matchPaths: ["/orderflow"],
    subTabs: [],
  },
  {
    id: "trade-strategy",
    label: "Trade Strategy",
    href: "/algo",
    icon: "technical",
    matchPaths: ["/algo"],
    subTabs: [],
  },
  {
    id: "advanced-chart",
    label: "Advanced Chart",
    href: "/chart",
    icon: "chart",
    matchPaths: ["/chart"],
    subTabs: [],
  },
  {
    id: "rsi-intelligence",
    label: "RSI Intelligence",
    href: "/rsi-intelligence",
    icon: "activity",
    matchPaths: ["/rsi-intelligence"],
    subTabs: [],
  },
  {
    id: "mfi-intelligence",
    label: "MFI Intelligence",
    href: "/mfi-intelligence",
    icon: "activity",
    matchPaths: ["/mfi-intelligence"],
    subTabs: [],
  },
  {
    id: "smart-money",
    label: "Smart Money",
    href: "/smart-money",
    icon: "chart",
    matchPaths: ["/smart-money"],
    subTabs: [],
  },
  {
    id: "price-action",
    label: "Price Action",
    href: "/price-action",
    icon: "chart",
    matchPaths: ["/price-action"],
    subTabs: [],
  },
  {
    id: "data-analysis",
    label: "Data Analysis",
    href: "/data-analysis",
    icon: "activity",
    matchPaths: ["/data-analysis"],
    subTabs: [],
  },
  {
    id: "floorsheet-live",
    label: "Floorsheet Live Today",
    href: "/floorsheet-live",
    icon: "table",
    matchPaths: ["/floorsheet-live"],
    subTabs: [],
  },
  {
    id: "broker-favorite",
    label: "Broker Favorite",
    href: "/broker-analysis?tab=favorite",
    icon: "sparkles",
    matchPaths: ["/broker-analysis"],
    subTabs: [],
  },
  {
    id: "zero-sum-floorsheet",
    label: "Zero-Sum Floorsheet",
    href: "/broker-analysis?tab=zero-sum",
    icon: "compare",
    matchPaths: ["/broker-analysis"],
    subTabs: [],
  },
  {
    id: "broker-performance",
    label: "Performance",
    href: "/broker-analysis?tab=performance",
    icon: "chart",
    matchPaths: ["/broker-analysis"],
    subTabs: [],
  },
  {
    id: "market",
    label: "Live Market",
    href: "/market",
    icon: "market",
    matchPaths: ["/market", "/sectors"],
    subTabs: [
      { id: "live-market", label: "Live Market", href: "/market", icon: "market", match: { path: "/market" } },
      { id: "sectors", label: "Sectors", href: "/sectors", icon: "layers", match: { path: "/sectors" } },
      { id: "floorsheet-live", label: "Floorsheet Live", href: "/floorsheet-live", icon: "table", match: { path: "/floorsheet-live" } },
      { id: "scanner", label: "Scanner", href: "/scanner", icon: "search", match: { path: "/scanner" } },
      { id: "compare", label: "Compare Stocks", href: "/compare", icon: "compare", match: { path: "/compare" } },
    ],
  },
  {
    id: "watchlist",
    label: "Watchlist",
    href: "/watchlist",
    icon: "watchlist",
    matchPaths: ["/watchlist", "/alerts", "/compare"],
    subTabs: [
      { id: "watchlist", label: "My Watchlist", href: "/watchlist", icon: "watchlist", match: { path: "/watchlist" } },
      { id: "alerts", label: "Alerts", href: "/alerts", icon: "bell", match: { path: "/alerts" } },
      { id: "compare", label: "Compare", href: "/compare", icon: "compare", match: { path: "/compare" } },
    ],
  },
  {
    id: "paper-trading",
    label: "Paper Trading",
    href: "/paper-trading",
    icon: "paper",
    badge: "DEMO",
    matchPaths: ["/paper-trading"],
    subTabs: [
      {
        id: "history",
        label: "Trade History",
        href: "/paper-trading?tab=history",
        icon: "table",
        match: { path: "/paper-trading", queryKey: "tab", queryValue: "history", defaultWhenMissing: true },
      },
      {
        id: "performance",
        label: "Performance",
        href: "/paper-trading?tab=performance",
        icon: "chart",
        match: { path: "/paper-trading", queryKey: "tab", queryValue: "performance" },
      },
      { id: "trade-plan", label: "Trade Plan", href: "/trade-plan", icon: "check", match: { path: "/trade-plan" } },
      { id: "portfolio", label: "Portfolio", href: "/portfolio", icon: "portfolio", match: { path: "/portfolio" } },
    ],
  },
  {
    id: "portfolio",
    label: "Portfolio",
    href: "/portfolio",
    icon: "portfolio",
    matchPaths: ["/portfolio", "/holding", "/trade-plan"],
    subTabs: [
      { id: "portfolio", label: "Holdings", href: "/portfolio", icon: "portfolio", match: { path: "/portfolio" } },
      { id: "compare", label: "Portfolio Compare", href: "/portfolio/compare", icon: "compare", match: { path: "/portfolio/compare" } },
      { id: "holding", label: "Holding View", href: "/holding", icon: "table", match: { path: "/holding" } },
      { id: "trade-plan", label: "Trade Plan", href: "/trade-plan", icon: "check", match: { path: "/trade-plan" } },
    ],
  },
  {
    id: "ipo",
    label: "IPO / FPO",
    href: "/ipo",
    icon: "ipo",
    matchPaths: ["/ipo"],
    subTabs: [
      {
        id: "open",
        label: "Open & Upcoming",
        href: "/ipo?tab=open",
        icon: "ipo",
        match: { path: "/ipo", queryKey: "tab", queryValue: "open", defaultWhenMissing: true },
      },
      {
        id: "allotment",
        label: "Allotment Checker",
        href: "/ipo?tab=allotment",
        icon: "check",
        match: { path: "/ipo", queryKey: "tab", queryValue: "allotment" },
      },
      {
        id: "calendar",
        label: "Calendar",
        href: "/ipo?tab=calendar",
        icon: "calendar",
        match: { path: "/ipo", queryKey: "tab", queryValue: "calendar" },
      },
    ],
  },
  {
    id: "news",
    label: "News & Updates",
    href: "/news",
    icon: "news",
    matchPaths: ["/news", "/ai-analysis"],
    subTabs: [
      { id: "news", label: "Latest News", href: "/news", icon: "news", match: { path: "/news" } },
      { id: "ai-analysis", label: "AI Analysis", href: "/ai-analysis", icon: "sparkles", match: { path: "/ai-analysis" } },
    ],
  },
  {
    id: "profile",
    label: "Profile & Settings",
    href: "/profile",
    icon: "profile",
    matchPaths: ["/profile", "/terms"],
    subTabs: [
      { id: "profile", label: "Profile", href: "/profile", icon: "profile", match: { path: "/profile" } },
      { id: "alerts", label: "Alerts", href: "/alerts", icon: "bell", match: { path: "/alerts" } },
      { id: "terms", label: "Terms & Conditions", href: "/terms", icon: "shield", match: { path: "/terms" } },
    ],
  },
];

export function resolveActiveMainNav(pathname: string): MainNavDef {
  if (pathname === "/" || pathname === "/dashboard") return MAIN_NAV[0];
  // Prefer exact/longest prefix match so /fundamental/overview hits Fundamental cleanly
  let best: MainNavDef | null = null;
  let bestLen = -1;
  for (const nav of MAIN_NAV) {
    for (const p of nav.matchPaths) {
      if (p === "/") continue;
      if (pathname === p || pathname.startsWith(p + "/")) {
        if (p.length > bestLen) {
          best = nav;
          bestLen = p.length;
        }
      }
    }
  }
  return best ?? MAIN_NAV[0];
}

export function isSubTabActive(
  tab: SubTabDef,
  pathname: string,
  searchParams: URLSearchParams | null,
): boolean {
  const m = tab.match;
  if (!m) return pathname === tab.href;
  const pathMatch = m.path ? pathname === m.path : true;
  if (!pathMatch) return false;
  if (!m.queryKey) return true;
  const val = searchParams?.get(m.queryKey) ?? "";
  if (!val && m.defaultWhenMissing) {
    // Also check no conflicting sibling query params on dashboard
    if (m.path === "/dashboard" && searchParams?.get("focus")) return false;
    return true;
  }
  return val === (m.queryValue ?? "");
}
