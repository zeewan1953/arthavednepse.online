import "server-only";

/**
 * NEPSE Alpha ingester (second feed).
 *
 * It fetches one public page (the live market page), turns the quote table into
 * the standard row shape, and rejects rows that fail hard checks. It never
 * writes to the database itself: the caller stores the rows with
 * `upsertMarketLive("nepsealpha", …)`, so every feed shares one table and one
 * `source` column.
 *
 * Safety:
 *  - Off unless NEPSEALPHA_ENABLED=1, because the site has its own terms and
 *    Cloudflare protection. Turning it on is the operator's decision.
 *  - Only the public page is requested. Their /api and /rest/v1 paths are
 *    disallowed by robots.txt, so this module never calls them.
 *  - A parse that yields no usable row is reported as an error, never as an
 *    empty board.
 */

export type StandardLiveRow = {
  symbol: string;
  ltp: number | null;
  pct: number | null;
  volume: number | null;
  value: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
};

export type IngestOutcome = {
  ok: boolean;
  source: "nepsealpha";
  rows: StandardLiveRow[];
  tradeDate: string | null;
  errors: string[];
  durationMs: number;
  status: number | null;
  /** True when the response looked like a bot wall, not a quote page. */
  blocked: boolean;
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const BASE = (process.env.NEPSEALPHA_BASE_URL ?? "https://nepsealpha.com").replace(/\/+$/, "");
const LIVE_PATH = process.env.NEPSEALPHA_LIVE_PATH ?? "/live-market";
const TIMEOUT_MS = Number(process.env.NEPSEALPHA_TIMEOUT_MS ?? 9000) || 9000;

export function nepseAlphaEnabled(): boolean {
  return process.env.NEPSEALPHA_ENABLED === "1";
}

function nptDate(d = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
}

function numFrom(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const cleaned = String(v).replace(/,/g, "").replace(/%/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === "—") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const SYMBOL_KEYS = ["symbol", "s", "ticker", "scrip", "securitySymbol", "securityName", "stockSymbol", "name"];
const LTP_KEYS = ["ltp", "lastTradedPrice", "lastPrice", "close", "price", "last", "lp"];
const PCT_KEYS = ["pct", "percentageChange", "changePct", "percentChange", "pc", "changePercent", "diffPercent"];
const VOLUME_KEYS = ["volume", "q", "quantity", "totalTradeQuantity", "tradedQuantity", "shareTraded", "totalTradedQuantity"];
const VALUE_KEYS = ["value", "turnover", "amount", "totalTradeValue", "tradedValue", "totalTurnover"];
const OPEN_KEYS = ["open", "openPrice", "op"];
const HIGH_KEYS = ["high", "highPrice", "h"];
const LOW_KEYS = ["low", "lowPrice", "l"];

function pick(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (obj[k] != null) return obj[k];
  }
  return null;
}

/** One object -> one standard row, or null when it is not a quote. */
function toRow(obj: Record<string, unknown>): StandardLiveRow | null {
  const rawSymbol = pick(obj, SYMBOL_KEYS);
  const symbol = String(rawSymbol ?? "").trim().toUpperCase();
  if (!symbol || !/^[A-Z0-9._-]{1,20}$/.test(symbol)) return null;
  const ltp = numFrom(pick(obj, LTP_KEYS));
  if (ltp == null || ltp <= 0) return null;
  const high = numFrom(pick(obj, HIGH_KEYS));
  const low = numFrom(pick(obj, LOW_KEYS));
  if (high != null && low != null && high > 0 && low > 0 && high < low) return null;
  return {
    symbol,
    ltp,
    pct: numFrom(pick(obj, PCT_KEYS)),
    volume: numFrom(pick(obj, VOLUME_KEYS)),
    value: numFrom(pick(obj, VALUE_KEYS)),
    open: numFrom(pick(obj, OPEN_KEYS)),
    high,
    low,
  };
}

/**
 * Find quote rows anywhere in a JSON payload: the page may embed the same
 * table under several keys, and the key names change between releases.
 */
export function rowsFromJson(payload: unknown): StandardLiveRow[] {
  const out = new Map<string, StandardLiveRow>();
  const seen = new Set<unknown>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 8 || value == null || typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          const row = toRow(item as Record<string, unknown>);
          if (row) out.set(row.symbol, row);
        }
      }
      for (const item of value) walk(item, depth + 1);
      return;
    }
    for (const child of Object.values(value as Record<string, unknown>)) walk(child, depth + 1);
  };
  walk(payload, 0);
  return [...out.values()];
}

const HEADER_ALIASES: Record<keyof StandardLiveRow, string[]> = {
  symbol: ["symbol", "scrip", "ticker", "stock"],
  ltp: ["ltp", "last traded price", "last price", "close", "price"],
  pct: ["% change", "change %", "change", "percent"],
  volume: ["volume", "qty", "quantity", "shares"],
  value: ["turnover", "value", "amount"],
  open: ["open"],
  high: ["high"],
  low: ["low"],
};

function headerIndex(headers: string[], field: keyof StandardLiveRow): number {
  const aliases = HEADER_ALIASES[field];
  for (const alias of aliases) {
    const i = headers.findIndex((h) => h === alias);
    if (i >= 0) return i;
  }
  for (const alias of aliases) {
    const i = headers.findIndex((h) => h.includes(alias));
    if (i >= 0) return i;
  }
  return -1;
}

/** Last resort: read the plain HTML table the page renders. */
export function rowsFromHtml(html: string): StandardLiveRow[] {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
    [...m[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(),
    ),
  );
  if (!rows.length) return [];
  const headIdx = rows.findIndex((cells) => cells.length >= 3);
  if (headIdx < 0) return [];
  const headers = rows[headIdx].map((h) => h.toLowerCase());
  const at = {
    symbol: headerIndex(headers, "symbol"),
    ltp: headerIndex(headers, "ltp"),
    pct: headerIndex(headers, "pct"),
    volume: headerIndex(headers, "volume"),
    value: headerIndex(headers, "value"),
    open: headerIndex(headers, "open"),
    high: headerIndex(headers, "high"),
    low: headerIndex(headers, "low"),
  };
  if (at.symbol < 0 || at.ltp < 0) return [];
  const out = new Map<string, StandardLiveRow>();
  for (const cells of rows.slice(headIdx + 1)) {
    const symbol = String(cells[at.symbol] ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9._-]{1,20}$/.test(symbol)) continue;
    const ltp = numFrom(cells[at.ltp]);
    if (ltp == null || ltp <= 0) continue;
    out.set(symbol, {
      symbol,
      ltp,
      pct: at.pct >= 0 ? numFrom(cells[at.pct]) : null,
      volume: at.volume >= 0 ? numFrom(cells[at.volume]) : null,
      value: at.value >= 0 ? numFrom(cells[at.value]) : null,
      open: at.open >= 0 ? numFrom(cells[at.open]) : null,
      high: at.high >= 0 ? numFrom(cells[at.high]) : null,
      low: at.low >= 0 ? numFrom(cells[at.low]) : null,
    });
  }
  return [...out.values()];
}

function embeddedJson(html: string): unknown[] {
  const blocks: unknown[] = [];
  const nextData = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (nextData) {
    try {
      blocks.push(JSON.parse(nextData[1]));
    } catch {
      /* not JSON */
    }
  }
  for (const m of html.matchAll(/<script[^>]+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      blocks.push(JSON.parse(m[1]));
    } catch {
      /* not JSON */
    }
  }
  return blocks;
}

/** Fetch and normalise one snapshot. Never throws. */
export async function fetchNepseAlphaLive(): Promise<IngestOutcome> {
  const started = Date.now();
  const errors: string[] = [];
  const outcome = (partial: Partial<IngestOutcome>): IngestOutcome => ({
    ok: false,
    source: "nepsealpha",
    rows: [],
    tradeDate: nptDate(),
    errors,
    durationMs: Date.now() - started,
    status: null,
    blocked: false,
    ...partial,
  });

  if (!nepseAlphaEnabled()) return outcome({ errors: ["disabled: set NEPSEALPHA_ENABLED=1 to turn the second feed on"] });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let status: number | null = null;
  let body = "";
  try {
    const res = await fetch(`${BASE}${LIVE_PATH}`, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        Referer: `${BASE}/`,
      },
      signal: controller.signal,
      cache: "no-store",
    });
    status = res.status;
    body = await res.text();
    if (!res.ok) {
      const blocked = status === 403 || status === 429 || /just a moment|cf-chl|challenge/i.test(body);
      return outcome({ status, blocked, errors: [`HTTP ${status}${blocked ? " (bot wall)" : ""}`] });
    }
  } catch (e) {
    return outcome({ errors: [(e as Error)?.name === "AbortError" ? `timeout after ${TIMEOUT_MS}ms` : (e as Error)?.message ?? "fetch failed"] });
  } finally {
    clearTimeout(timer);
  }

  if (/just a moment|enable javascript and cookies|cf-chl/i.test(body)) {
    return outcome({ status, blocked: true, errors: ["bot wall: the page needs a browser challenge"] });
  }

  const bySymbol = new Map<string, StandardLiveRow>();
  for (const block of embeddedJson(body)) {
    for (const row of rowsFromJson(block)) bySymbol.set(row.symbol, row);
  }
  if (!bySymbol.size) {
    for (const row of rowsFromHtml(body)) bySymbol.set(row.symbol, row);
  }
  const rows = [...bySymbol.values()];
  if (!rows.length) errors.push("no quote rows found in the page");
  return outcome({ ok: rows.length > 0, rows, status });
}
