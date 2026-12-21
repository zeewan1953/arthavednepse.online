/**
 * Source and dataset registry for the intelligence layer (step 7).
 *
 * Every row here is backed by a real check made on 2026-12-14 (HTTP status and
 * robots.txt). A capability is never assumed because a file or a site "looks"
 * like it has data.
 */

export type DatasetId =
  | "daily-bars"
  | "intraday-1m"
  | "market-summary"
  | "indices"
  | "fundamentals"
  | "sectors"
  | "floorsheet"
  | "broker-summary";

export type DatasetSpec = {
  id: DatasetId;
  label: string;
  requiredFields: Array<"open" | "high" | "low" | "close" | "volume">;
  /** Source trust order for this dataset, best first. */
  authority: string[];
  description: string;
};

export const DATASETS: Record<DatasetId, DatasetSpec> = {
  "daily-bars": {
    id: "daily-bars",
    label: "Daily OHLCV",
    requiredFields: ["open", "high", "low", "close", "volume"],
    authority: ["nepalstock", "merolagani", "nepsealpha", "sharehubnepal", "nepsetrading"],
    description: "One row per symbol per trading day.",
  },
  "intraday-1m": {
    id: "intraday-1m",
    label: "1-minute candles",
    requiredFields: ["open", "high", "low", "close", "volume"],
    authority: ["nepalstock", "merolagani", "sharehubnepal", "nepsealpha", "nepsetrading"],
    description: "Per-minute OHLCV for the current or a past session.",
  },
  "market-summary": {
    id: "market-summary",
    label: "Market summary",
    requiredFields: ["close"],
    authority: ["nepalstock", "merolagani", "sharehubnepal", "nepsealpha", "nepsetrading"],
    description: "Turnover, traded shares, transactions and advancing/declining counts.",
  },
  indices: {
    id: "indices",
    label: "Indices",
    requiredFields: ["close"],
    authority: ["nepalstock", "merolagani", "nepsealpha", "sharehubnepal", "nepsetrading"],
    description: "NEPSE index and sub-indices.",
  },
  fundamentals: {
    id: "fundamentals",
    label: "Company fundamentals",
    requiredFields: [],
    authority: ["merolagani", "nepsealpha", "sharehubnepal"],
    description: "EPS, P/E, book value and similar per-company values.",
  },
  sectors: {
    id: "sectors",
    label: "Sector information",
    requiredFields: [],
    authority: ["nepalstock", "merolagani", "sharehubnepal"],
    description: "Sector membership and sector-level change.",
  },
  floorsheet: {
    id: "floorsheet",
    label: "Trade records (floorsheet)",
    requiredFields: ["close", "volume"],
    authority: ["nepalstock", "merolagani", "nepsealpha"],
    description: "Contract-level trades: buyer, seller, quantity, rate.",
  },
  "broker-summary": {
    id: "broker-summary",
    label: "Broker summary",
    requiredFields: [],
    authority: ["merolagani", "nepalstock"],
    description: "Per-broker purchase and sell amounts for one day.",
  },
};

export type SourceAccess = "public" | "restricted-api" | "auth-required";

export type IntelSource = {
  id: string;
  name: string;
  baseUrl: string;
  /** Datasets this source can actually give, with the evidence we saw. */
  gives: Array<{ dataset: DatasetId; evidence: string }>;
  access: SourceAccess;
  robots: "allow" | "restricted" | "missing";
  robotsNote: string;
  minIntervalMs: number;
  note: string;
};

export const INTEL_SOURCES: IntelSource[] = [
  {
    id: "merolagani",
    name: "MeroLagani",
    baseUrl: "https://merolagani.com",
    gives: [
      { dataset: "daily-bars", evidence: "adapter: GET /handlers/webrequesthandler.ashx?type=market_summary -> 200 JSON; turnover.detail op/h/l/lp with cumulative daily q (proven: sum q = overall.q)" },
      { dataset: "market-summary", evidence: "adapter: overall.t/q/tn in same JSON; sum turnover.t = overall.t exactly (2026-12-14)" },
      { dataset: "indices", evidence: "indices table on the summary page (used by existing merolagani.ts)" },
      { dataset: "fundamentals", evidence: "existing CompanyDetail.aspx scraper in fundamental-source.ts" },
      { dataset: "broker-summary", evidence: "existing fetchMeroLaganiSummary broker rows" },
      { dataset: "floorsheet", evidence: "adapter: GET /Floorsheet.aspx -> 200 HTML; 500 trades/page, Quantity is per-trade (amount = qty*rate for all 500 rows checked)" },
    ],
    access: "public",
    robots: "missing",
    robotsNote: "robots.txt returns the site's 404 page, so there is no robots rule. Keep the existing slow rate.",
    minIntervalMs: 60_000,
    note: "Primary free source for daily bars and broker totals.",
  },
  {
    id: "sharehubnepal",
    name: "ShareHub Nepal",
    baseUrl: "https://sharehubnepal.com",
    gives: [
      { dataset: "daily-bars", evidence: "robots allows HTML pages; the JSON API the app uses is disallowed" },
      { dataset: "intraday-1m", evidence: "trade rows appear on the public company page (HTML only)" },
    ],
    access: "restricted-api",
    robots: "restricted",
    robotsNote: "robots.txt: Disallow /api/ and query sort/page. Only HTML pages are allowed. Existing app API calls predate this rule and are flagged for review.",
    minIntervalMs: 60_000,
    note: "Use HTML pages only. Do not add new /api/ calls.",
  },
  {
    id: "nepalstock",
    name: "NEPSE (official)",
    baseUrl: "https://www.nepalstock.com.np",
    gives: [
      { dataset: "daily-bars", evidence: "existing nepse-direct.ts history call (public, rate limited)" },
      { dataset: "indices", evidence: "existing fetchNepseIndices in dual-source.ts" },
    ],
    access: "auth-required",
    robots: "missing",
    robotsNote: "robots.txt returns the app shell, so there is no readable rule; /api/nots/market-summary answered 401, so the public board API needs a token.",
    minIntervalMs: 120_000,
    note: "Highest authority when data is reachable. No new endpoints without proof.",
  },
  {
    id: "nepsetrading",
    name: "NepseTrading",
    baseUrl: "https://nepsetrading.com",
    gives: [
      { dataset: "daily-bars", evidence: "adapter: GET /live-market -> 200; full-market table Symbol/LTP/Open/High/Low/Volume/Turnover (280 rows live 2026-12-14); Volume is cumulative daily qty" },
      { dataset: "market-summary", evidence: "adapter: daily quantities summed from the same live-market table" },
      { dataset: "indices", evidence: "index cards on the public home page" },
    ],
    access: "public",
    robots: "allow",
    robotsNote: "robots.txt: Allow / ; only charting library assets are disallowed.",
    minIntervalMs: 120_000,
    note: "Lowest authority; useful for corroboration of the market summary.",
  },
  {
    id: "nepsealpha",
    name: "NEPSE Alpha",
    baseUrl: "https://nepsealpha.com",
    gives: [
      { dataset: "daily-bars", evidence: "public stock pages are allowed; robots disallows /api and /rest/v1" },
      { dataset: "fundamentals", evidence: "public company pages (existing relative-strength.ts references)" },
    ],
    access: "restricted-api",
    robots: "restricted",
    robotsNote: "robots.txt: Disallow /api/*, /rest/v1/*, /trading/*, /admin/*. Only normal pages are allowed.",
    minIntervalMs: 120_000,
    note: "Corroboration only, from HTML pages.",
  },
];

export function sourceById(id: string): IntelSource | null {
  return INTEL_SOURCES.find((s) => s.id === id) ?? null;
}

/** Sources that claim a dataset and are not blocked by robots. */
export function sourcesFor(dataset: DatasetId): IntelSource[] {
  return INTEL_SOURCES.filter((s) => s.robots !== "restricted" && s.gives.some((g) => g.dataset === dataset));
}

/** Path-level robots check for a source. Only normal pages pass a restricted source. */
export function pathAllowed(source: IntelSource, pathname: string): boolean {
  if (source.robots === "allow" || source.robots === "missing") return true;
  if (source.robots === "restricted") {
    return !/^\/(api|rest\/v1|trading|trading-menu|admin|dashboard|account|payment)\b/.test(pathname);
  }
  return true;
}

/** Plain matrix for the report and the admin API. */
export function capabilityMatrix(): Array<{ sourceId: string; dataset: DatasetId; allowed: boolean; robots: string; evidence: string }> {
  const out: Array<{ sourceId: string; dataset: DatasetId; allowed: boolean; robots: string; evidence: string }> = [];
  for (const source of INTEL_SOURCES) {
    for (const give of source.gives) {
      out.push({
        sourceId: source.id,
        dataset: give.dataset,
        allowed: source.robots !== "restricted" || give.evidence.includes("HTML"),
        robots: source.robots,
        evidence: give.evidence,
      });
    }
  }
  return out;
}
