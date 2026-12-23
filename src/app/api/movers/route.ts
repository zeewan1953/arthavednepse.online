import { getNepse, cached, safeNepseCall } from "@/lib/nepse";
import { getAllStocks } from "@/lib/db";
import { listChartSymbols } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";
import { fetchMeroLaganiSummary, calcMeroGainers, calcMeroLosers, calcMeroPercent } from "@/lib/merolagani";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Mover = { symbol: string; ltp: number; points?: number; percentage?: number; percentChange?: number; cp?: number; turnover?: number; volume?: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

type MoversResp = {
  gainers: Mover[];
  losers: Mover[];
  turnover: Mover[];
  volume: Mover[];
  transactions: Mover[];
  source: string;
};

// Fetch movers from MeroLagani as PRIMARY source
async function fetchMoversFromMeroLagani(): Promise<MoversResp | null> {
  const mero = await fetchMeroLaganiSummary();
  if (!mero?.stock?.detail?.length) return null;

  const stocks = mero.stock.detail;
  const bySymbol = new Map(stocks.map((s) => [s.s, s]));

  const toMover = (s: { s: string; lp: number }): Mover | null => {
    const info = bySymbol.get(s.s);
    if (!info) return null;
    const pct = calcMeroPercent(info);
    return {
      symbol: info.s,
      ltp: info.lp,
      points: info.c,
      percentage: round2(pct),
      percentChange: round2(pct),
      cp: round2(info.lp - info.c),
      volume: info.q,
    };
  };

  // Top gainers / losers by real % change
  const gainers = calcMeroGainers(stocks, 10).flatMap((s) => {
    const m = toMover(s);
    return m ? [m] : [];
  });
  const losers = calcMeroLosers(stocks, 10).flatMap((s) => {
    const m = toMover(s);
    return m ? [m] : [];
  });

  // Top turnover: real traded value from the turnover block, change from the stock block.
  const turnover: Mover[] = (mero.turnover?.detail ?? [])
    .slice()
    .sort((a, b) => b.t - a.t)
    .slice(0, 10)
    .flatMap((s) => {
      const m = toMover(s);
      return m ? [{ ...m, turnover: s.t }] : [];
    });

  // Top volume: real traded quantity
  const volume: Mover[] = [...stocks]
    .sort((a, b) => b.q - a.q)
    .slice(0, 10)
    .flatMap((s) => {
      const m = toMover(s);
      return m ? [m] : [];
    });

  // Transaction counts are not part of this feed, so nothing is invented here.
  const transactions: Mover[] = [];

  if (gainers.length > 0 || losers.length > 0) {
    return { gainers, losers, turnover, volume, transactions, source: "merolagani" };
  }
  return null;
}

// Calculate movers from database stocks when all else fails
async function getMoversFromDb(): Promise<MoversResp> {
  const stocks = await getAllStocks().catch(() => []);
  if (!stocks.length) {
    return { gainers: [], losers: [], turnover: [], volume: [], transactions: [], source: "empty" };
  }

  const mapped: Mover[] = stocks.map((s) => {
    const ltp = s.lastTradedPrice ?? 0;
    const qty = s.totalTradeQuantity ?? 0;
    const pct = s.percentageChange ?? 0;
    // previous close from the % change, so point change matches the real price step
    const prevClose = pct > -100 ? ltp / (1 + pct / 100) : ltp;
    return {
      symbol: s.symbol,
      ltp,
      points: round2(ltp - prevClose),
      percentage: round2(pct),
      percentChange: round2(pct),
      cp: round2(prevClose),
      volume: qty,
    };
  });

  const gainers = [...mapped].sort((a, b) => (b.percentage ?? 0) - (a.percentage ?? 0)).slice(0, 10);
  const losers = [...mapped].sort((a, b) => (a.percentage ?? 0) - (b.percentage ?? 0)).slice(0, 10);
  // The stock snapshot has quantity and last price, but no traded value.
  const turnover: Mover[] = [];
  const volume: Mover[] = [...stocks]
    .sort((a, b) => (b.totalTradeQuantity ?? 0) - (a.totalTradeQuantity ?? 0))
    .slice(0, 10)
    .flatMap((s) => {
      const m = mapped.find((x) => x.symbol === s.symbol);
      return m ? [m] : [];
    });
  const transactions: Mover[] = [];

  return { gainers, losers, turnover, volume, transactions, source: "database" };
}

/**
 * Movers show ordinary shares only. Instrument kind comes from the chart DB,
 * so a debenture like EBLD91 never appears as a "top gainer".
 */
async function ordinaryOnly(): Promise<(symbol: string) => boolean> {
  const map = new Map<string, { name: string; kind: string }>();
  try {
    for (const s of await listChartSymbols(5000)) {
      const sym = String(s.symbol ?? "").toUpperCase();
      if (sym) map.set(sym, { name: String(s.name ?? ""), kind: String(s.kind ?? "") });
    }
  } catch {
    /* no universe: fall back to the name rule alone */
  }
  return (symbol: string) => {
    const m = map.get(symbol.toUpperCase());
    return isOrdinaryShare(symbol, m?.name ?? null, m?.kind ?? null);
  };
}

export async function GET() {
  // 10 s server cache while the poll is 15 s: the client sees a fresh set on
  // almost every request, and the upstream feed is never hammered.
  const data = await cached("movers-all", 10_000, async () => {
    // 1. Try MeroLagani first (real NEPSE data)
    const meroMovers = await fetchMoversFromMeroLagani();
    if (meroMovers) return meroMovers;

    // 2. Try direct NEPSE
    try {
      const nepse = getNepse();
      const nepseData = await cached("movers", 8_000, async () => {
        const [gainers, losers, turnover, volume, transactions] = await Promise.all([
          safeNepseCall(() => nepse.getTopTenGainers(), "Top Gainers"),
          safeNepseCall(() => nepse.getTopTenLosers(), "Top Losers"),
          safeNepseCall(() => nepse.getTopTenTurnoverScrips(), "Top Turnover"),
          safeNepseCall(() => nepse.getTopTenTradeScrips(), "Top Volume"),
          safeNepseCall(() => nepse.getTopTenTransactionScrips(), "Top Transactions"),
        ]);
        const normalize = (m: { symbol: string; ltp: number; pointChange: number; percentChange: number }): Mover =>
          ({ symbol: m.symbol, ltp: m.ltp, points: m.pointChange, percentage: m.percentChange });
        return {
          gainers: gainers.map(normalize), losers: losers.map(normalize),
          turnover: turnover.map(m => ({ symbol: m.symbol, ltp: m.closingPrice, turnover: m.turnover })),
          volume: volume.map(m => ({ symbol: m.symbol, ltp: m.closingPrice, volume: m.shareTraded })),
          transactions, source: "nepse"
        };
      });
      const hasData = nepseData.gainers?.length > 0 || nepseData.losers?.length > 0;
      if (hasData) return nepseData;
    } catch {
      // NEPSE failed
    }

    // 3. Database fallback
    try {
      return await getMoversFromDb();
    } catch {
      return { gainers: [], losers: [], turnover: [], volume: [], transactions: [], source: "empty" };
    }
  });
  const keep = await ordinaryOnly();
  const filtered = {
    ...data,
    gainers: data.gainers.filter((m) => keep(m.symbol)),
    losers: data.losers.filter((m) => keep(m.symbol)),
    turnover: data.turnover.filter((m) => keep(m.symbol)),
    volume: data.volume.filter((m) => keep(m.symbol)),
    transactions: data.transactions.filter((m) => keep(m.symbol)),
  };
  // Public data only: short shared cache at the edge, with a background
  // refresh window. Authenticated/user data never passes through here.
  return Response.json(filtered, {
    headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=45" },
  });
}
