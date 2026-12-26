import { queryRows, listStockSymbols } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";
import { rsi as rsiSeries } from "@/lib/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Tf = "daily" | "weekly" | "monthly";

type Status = "ok" | "insufficient" | "missing" | "stale" | "error";

type StockResult = {
  symbol: string;
  name: string | null;
  rsi: number | null;
  prevRsi: number | null;
  change: number | null;
  zone: "Oversold" | "Neutral" | "Overbought" | null;
  signal: string | null;
  status: Status;
};

let cache: { at: number; key: string; payload: unknown } | null = null;
const CACHE_MS = 5 * 60 * 1000;

function zoneOf(v: number | null): "Oversold" | "Neutral" | "Overbought" | null {
  if (v == null || !Number.isFinite(v)) return null;
  if (v <= 30) return "Oversold";
  if (v >= 70) return "Overbought";
  return "Neutral";
}

function classifySignal(cur: number, prev: number | null): string {
  const curZone = zoneOf(cur);
  const prevZone = prev != null ? zoneOf(prev) : null;
  if (prevZone && curZone && prevZone !== curZone) {
    if (prevZone === "Oversold" && curZone === "Neutral") return "Crossed Above 30";
    if (prevZone === "Overbought" && curZone === "Neutral") return "Crossed Below 70";
    if (prevZone === "Neutral" && curZone === "Oversold") return "Entered Oversold";
    if (prevZone === "Neutral" && curZone === "Overbought") return "Entered Overbought";
  }
  const change = prev != null ? cur - prev : 0;
  if (curZone === "Oversold") return change > 0 ? "Recovering" : "Weakening";
  if (curZone === "Overbought") return change < 0 ? "Cooling" : "Strengthening";
  if (Math.abs(change) < 0.5) return "Stable";
  return change > 0 ? "Strengthening" : "Weakening";
}

function aggregateBars(
  daily: { tradeDate: string; close: number | null }[],
  tf: Tf,
): { time: string; close: number }[] {
  if (tf === "daily") {
    return daily
      .filter((b) => b.close != null && Number.isFinite(b.close))
      .map((b) => ({ time: b.tradeDate, close: b.close as number }));
  }
  // group by week/month
  const groups = new Map<string, { time: string; close: number }[]>();
  for (const b of daily) {
    if (b.close == null || !Number.isFinite(b.close)) continue;
    let key = "";
    if (tf === "weekly") {
      // ISO week key
      const d = new Date(b.tradeDate + "T00:00:00Z");
      const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const dayNum = tmp.getUTCDay() || 7;
      tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
      key = `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
    } else {
      key = b.tradeDate.slice(0, 7);
    }
    const arr = groups.get(key) ?? [];
    arr.push({ time: b.tradeDate, close: b.close });
    groups.set(key, arr);
  }
  const out: { time: string; close: number }[] = [];
  for (const [key, arr] of groups) {
    // close = last bar's close (arr sorted by date already)
    const sorted = arr.slice().sort((a, b) => a.time.localeCompare(b.time));
    const last = sorted[sorted.length - 1];
    out.push({ time: last.time, close: last.close });
  }
  out.sort((a, b) => a.time.localeCompare(b.time));
  return out;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const tfParam = (url.searchParams.get("tf") ?? "daily").toLowerCase();
  const tf: Tf = tfParam === "weekly" ? "weekly" : tfParam === "monthly" ? "monthly" : "daily";

  const cacheKey = tf;
  if (cache && cache.key === cacheKey && Date.now() - cache.at < CACHE_MS) {
    return Response.json(cache.payload, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
  }

  try {
    const symbols = await listStockSymbols();
    const ordinary = symbols.filter((s) => isOrdinaryShare(s.symbol, s.name, null));
    const meta = new Map(ordinary.map((s) => [s.symbol, s] as const));
    const symSet = new Set(ordinary.map((s) => s.symbol));

    // bulk fetch recent daily bars
    const maxRows = await queryRows("SELECT MAX(trade_date) AS d FROM ohlcv_daily", []).catch(() => [] as any[]);
    const maxDate = String((maxRows as any[])?.[0]?.d ?? "");
    const cutoff = maxDate
      ? new Date(Date.parse(maxDate + "T00:00:00Z") - 400 * 86400000).toISOString().slice(0, 10)
      : "";
    const rows = symSet.size && maxDate
      ? await queryRows(
          `SELECT symbol, trade_date, close FROM ohlcv_daily
            WHERE trade_date >= ? AND trade_date <= ? ORDER BY symbol, trade_date ASC`,
          [cutoff, maxDate],
        ).catch(() => [] as any[])
      : [];

    // group bars by symbol
    const bySymbol = new Map<string, { tradeDate: string; close: number | null }[]>();
    for (const r of rows as any[]) {
      const sym = String(r.symbol ?? "");
      if (!symSet.has(sym)) continue;
      const arr = bySymbol.get(sym) ?? [];
      arr.push({ tradeDate: String(r.trade_date ?? ""), close: r.close == null ? null : Number(r.close) });
      bySymbol.set(sym, arr);
    }

    const staleThreshold = maxDate
      ? new Date(Date.parse(maxDate + "T00:00:00Z") - 14 * 86400000).toISOString().slice(0, 10)
      : "";

    const stocks: StockResult[] = [];
    let insufficient = 0;
    let missing = 0;
    let stale = 0;
    let errors = 0;
    let pending = 0;

    for (const s of ordinary) {
      const sym = s.symbol;
      const bars = bySymbol.get(sym) ?? [];
      if (bars.length === 0) {
        missing++;
        stocks.push({ symbol: sym, name: s.name ?? null, rsi: null, prevRsi: null, change: null, zone: null, signal: null, status: "missing" });
        continue;
      }
      const latest = bars[bars.length - 1].tradeDate;
      if (staleThreshold && latest < staleThreshold) {
        stale++;
        stocks.push({ symbol: sym, name: s.name ?? null, rsi: null, prevRsi: null, change: null, zone: null, signal: null, status: "stale" });
        continue;
      }
      const series = aggregateBars(bars, tf);
      if (series.length < 16) {
        insufficient++;
        stocks.push({ symbol: sym, name: s.name ?? null, rsi: null, prevRsi: null, change: null, zone: null, signal: null, status: "insufficient" });
        continue;
      }
      try {
        const out = rsiSeries(series, 14);
        if (out.length < 1) {
          insufficient++;
          stocks.push({ symbol: sym, name: s.name ?? null, rsi: null, prevRsi: null, change: null, zone: null, signal: null, status: "insufficient" });
          continue;
        }
        const cur = out[out.length - 1].value;
        const prev = out.length >= 2 ? out[out.length - 2].value : null;
        const change = prev != null ? cur - prev : null;
        const zone = zoneOf(cur);
        const signal = classifySignal(cur, prev);
        stocks.push({
          symbol: sym,
          name: s.name ?? null,
          rsi: Number(cur.toFixed(2)),
          prevRsi: prev != null ? Number(prev.toFixed(2)) : null,
          change: change != null ? Number(change.toFixed(2)) : null,
          zone,
          signal,
          status: "ok",
        });
      } catch {
        errors++;
        stocks.push({ symbol: sym, name: s.name ?? null, rsi: null, prevRsi: null, change: null, zone: null, signal: null, status: "error" });
      }
    }

    // sort alphabetical
    stocks.sort((a, b) => a.symbol.localeCompare(b.symbol));

    const scanned = stocks.filter((s) => s.status === "ok").length;
    const payload = {
      s: missing + stale + insufficient + errors + pending > 0 ? "partial" : "ok",
      timeframe: tf,
      asOf: maxDate,
      totalEligible: ordinary.length,
      scanned,
      insufficient,
      missing,
      stale,
      errors,
      pending,
      stocks,
    };

    cache = { at: Date.now(), key: cacheKey, payload };
    return Response.json(payload, { headers: { "Cache-Control": "public, max-age=300, s-maxage=300" } });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}
