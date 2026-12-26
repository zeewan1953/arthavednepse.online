import { cached } from "@/lib/nepse";
import { getOhlcMap, getAllStocks } from "@/lib/db";
import { fetchMeroLaganiSummary, calcMeroPercent } from "@/lib/merolagani";
import { getDailyBars, listChartSymbols } from "@/lib/charting/store";
import { classifyInstrument, isOrdinaryShare } from "@/lib/instrument-filter";
import { jsonCompressed } from "@/lib/http/json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Full listed universe for the Live Market page.
 *
 * MeroLagani / NEPSE live boards only contain symbols that traded today
 * (about 360 of 635 listed stocks). That made the page say "388 stocks"
 * while roughly 270 listed companies were invisible.
 *
 * This route merges, without inventing any price:
 *  1. Today's live board (real LTP today) — status "live".
 *  2. Every other listed symbol from the chart database, with its LAST
 *     stored daily close and that bar's date — status "stored".
 *     The date is returned so the UI can label it honestly as the last
 *     close, never as a live price.
 *
 * Rule (user, 2026-12-12): a symbol with NO value anywhere is NOT returned
 * in `data`. The UI hides it. Its kind (stock / mutual fund / debenture)
 * is still counted in `hiddenByKind` and added to `universeTotal`, so the
 * header can show “542 shown · 248 hidden (no value) · 790 listed” and the
 * user can verify how many are shown vs hidden. The moment a real bar or
 * a live trade lands in the DB, the symbol has a value and automatically
 * appears in `data` on the next poll — nothing else needs to change.
 * Nothing is fabricated.
 */

export type MarketAllRow = {
  symbol: string;
  name: string;
  kind: string;
  status: "live" | "stored" | "listed";
  ltp: number | null;
  closeDate: string | null;
  changePct: number | null;
  volume: number | null;
  turnover: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
};

type LiveRow = {
  symbol: string;
  name: string;
  lastTradedPrice: number;
  percentageChange: number;
  totalTradeQuantity: number;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  turnover: number | null;
};

async function rowsFromDb(): Promise<LiveRow[]> {
  try {
    const [dbStocks, dbOhlc] = await Promise.all([getAllStocks(), getOhlcMap()]);
    return dbStocks.map((s) => {
      const o = dbOhlc.get(s.symbol);
      return {
        symbol: s.symbol,
        name: s.name,
        lastTradedPrice: s.lastTradedPrice,
        percentageChange: s.percentageChange,
        totalTradeQuantity: s.totalTradeQuantity,
        openPrice: o?.openPrice ?? 0,
        highPrice: o?.highPrice ?? 0,
        lowPrice: o?.lowPrice ?? 0,
        turnover: s.totalTradeQuantity * s.lastTradedPrice,
      };
    });
  } catch {
    return [];
  }
}

async function load(): Promise<{
  data: MarketAllRow[];
  liveCount: number;
  shownCount: number;
  hiddenCount: number;
  hiddenByKind: Record<string, number>;
  universeTotal: number;
  total: number;
}> {
  const listed = await listChartSymbols(5000).catch(() => []);
  let liveRows = await rowsFromDb().catch(() => []);

  // Always fetch MeroLagani so we have real OHLC + turnover for every live row.
  // DB rows only carry price/quantity; turnover and intraday OHLC come from here.
  let meroTurnoverMap = new Map<string, { op?: number; h?: number; l?: number; t?: number; lp?: number }>();
  let meroRows: { symbol: string; name: string; lastTradedPrice: number; percentageChange: number; totalTradeQuantity: number; openPrice: number; highPrice: number; lowPrice: number; turnover: number | null }[] | null = null;
  try {
    const mero = await fetchMeroLaganiSummary();
    if (mero?.stock?.detail?.length) {
      const tm = new Map<string, typeof mero.turnover.detail[0]>();
      if (mero.turnover?.detail) for (const t of mero.turnover.detail) tm.set(t.s, t);
      meroTurnoverMap = tm as unknown as Map<string, { op?: number; h?: number; l?: number; t?: number; lp?: number }>;
      meroRows = mero.stock.detail.map((s) => {
        const t = tm.get(s.s);
        const pc = calcMeroPercent(s);
        return {
          symbol: s.s,
          name: s.s,
          lastTradedPrice: s.lp,
          percentageChange: pc,
          totalTradeQuantity: s.q,
          openPrice: t?.op ?? 0,
          highPrice: t?.h ?? 0,
          lowPrice: t?.l ?? 0,
          turnover: t?.t ?? (s.lp * s.q),
        };
      });
      // Persist in background so next poll is fast.
      void import("@/lib/db").then(({ saveStocks, syncMeroOhlcv }) => {
        void saveStocks(mero.stock.detail.map((s) => ({
          symbol: s.s, name: s.s,
          lastTradedPrice: s.lp,
          percentageChange: calcMeroPercent(s),
          totalTradeQuantity: s.q,
        }))).catch(() => {});
        if (mero.turnover?.detail?.length && mero.turnover.date) {
          const td = mero.turnover.date.split(" ")[0].replace(/\//g, "-");
          if (/^\d{4}-\d{2}-\d{2}$/.test(td)) void syncMeroOhlcv(td, mero.turnover.detail).catch(() => {});
        }
      }).catch(() => {});
    }
  } catch { /* keep empty */ }

  // DB cold/empty: fall back to MeroLagani rows so the panel never stays empty.
  if (liveRows.length < 50 && meroRows) {
    liveRows = meroRows as unknown as typeof liveRows;
  } else if (meroRows) {
    // Patch real turnover + OHLC onto DB rows where MeroLagani has them.
    const bySym = new Map(meroRows.map((r) => [r.symbol, r]));
    liveRows = liveRows.map((r) => {
      const m = bySym.get(String(r.symbol).toUpperCase());
      if (!m) return r;
      return {
        ...r,
        openPrice: r.openPrice > 0 ? r.openPrice : m.openPrice,
        highPrice: r.highPrice > 0 ? r.highPrice : m.highPrice,
        lowPrice: r.lowPrice > 0 ? r.lowPrice : m.lowPrice,
        turnover: m.turnover,
      };
    });
  }

  const liveBySym = new Map<string, (typeof liveRows)[number]>();
  for (const r of liveRows) {
    const sym = String(r.symbol || "").toUpperCase();
    if (sym) liveBySym.set(sym, r);
  }

  const out: MarketAllRow[] = [];
  const seen = new Set<string>();
  const hiddenByKind: Record<string, number> = {};

  const kindBySym = new Map<string, string>();
  const nameBySym = new Map<string, string>();
  for (const s of listed) {
    const sym = String(s.symbol || "").toUpperCase();
    if (sym) {
      kindBySym.set(sym, s.kind);
      if (s.name) nameBySym.set(sym, s.name);
    }
  }

  // 1) Live rows first (real today values). Kind comes from the chart DB
  //    universe when known (98 of today's live rows are debentures/MFs).
  //    A live row with price 0 / null has no usable value: hide + count it.
  for (const r of liveRows) {
    const sym = String(r.symbol || "").toUpperCase();
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);
    const kind = kindBySym.get(sym) ?? "stock";
    const displayName = r.name && r.name !== sym ? r.name : nameBySym.get(sym) ?? r.name ?? sym;
    // This list shows ordinary shares only. Promoter shares, preference
    // shares, debentures and mutual funds stay out, but are counted under
    // their own type so the header totals still add up.
    if (!isOrdinaryShare(sym, displayName, kind)) {
      const type = classifyInstrument(sym, displayName, kind);
      hiddenByKind[type] = (hiddenByKind[type] ?? 0) + 1;
      continue;
    }
    const price = r.lastTradedPrice != null && r.lastTradedPrice > 0 ? r.lastTradedPrice : null;
    if (price == null) {
      hiddenByKind[kind] = (hiddenByKind[kind] ?? 0) + 1;
      continue;
    }
    out.push({
      symbol: sym,
      name: displayName,
      kind,
      status: "live",
      ltp: price,
      closeDate: null,
      changePct: r.percentageChange ?? null,
      volume: r.totalTradeQuantity ?? null,
      turnover: r.turnover ?? null,
      open: r.openPrice ?? null,
      high: r.highPrice ?? null,
      low: r.lowPrice ?? null,
    });
  }

  // 2) Listed universe from chart DB (stocks + mutual funds + debentures).
  //    Indices are excluded: they are not companies.
  const universe = listed.filter(
    (s) => s.kind === "stock" || s.kind === "mutual_fund" || s.kind === "debenture",
  );

  // One small query per symbol made this route take ~9 s (500 round trips).
  // The same calls now run 24 at a time: same data, same order, far less wait.
  const pending = universe
    .map((s) => String(s.symbol || "").toUpperCase())
    .filter((sym) => sym && !seen.has(sym));
  const nowSec = Math.floor(Date.now() / 1000);
  const barsBySym = new Map<string, Awaited<ReturnType<typeof getDailyBars>>>();
  const LANES = 24;
  for (let i = 0; i < pending.length; i += LANES) {
    const chunk = pending.slice(i, i + LANES);
    const got = await Promise.all(
      chunk.map((sym) => getDailyBars(sym, 0, nowSec, 2).catch(() => [])),
    );
    chunk.forEach((sym, k) => barsBySym.set(sym, got[k]));
  }

  for (const s of universe) {
    const sym = String(s.symbol || "").toUpperCase();
    if (!sym || seen.has(sym)) continue;
    seen.add(sym);

    const listedName = nameBySym.get(sym) ?? sym;
    if (!isOrdinaryShare(sym, listedName, s.kind)) {
      const type = classifyInstrument(sym, listedName, s.kind);
      hiddenByKind[type] = (hiddenByKind[type] ?? 0) + 1;
      continue;
    }

    const last = barsBySym.get(sym) ?? [];
    const bar = last.length ? last[last.length - 1] : null;
    const prev = last.length > 1 ? last[last.length - 2] : null;
    const close = bar?.close ?? null;
    // Rule: no value (no stored bar close) → hide the row, count it only.
    // As soon as a bar exists the close is set and the row shows again.
    if (close == null) {
      hiddenByKind[s.kind] = (hiddenByKind[s.kind] ?? 0) + 1;
      continue;
    }
    const prevClose = prev?.close ?? null;
    const changePct =
      close != null && prevClose != null && prevClose > 0
        ? ((close - prevClose) / prevClose) * 100
        : null;

    out.push({
      symbol: sym,
      name: nameBySym.get(sym) ?? sym,
      kind: s.kind,
      status: "stored",
      ltp: close,
      closeDate: bar?.tradeDate ?? null,
      changePct,
      volume: bar?.volume ?? null,
      turnover: close != null && bar?.volume != null ? close * bar.volume : null,
      open: bar?.open ?? null,
      high: bar?.high ?? null,
      low: bar?.low ?? null,
    });
  }

  out.sort((a, b) => a.symbol.localeCompare(b.symbol));
  const hiddenCount = Object.values(hiddenByKind).reduce((a, b) => a + b, 0);
  return {
    data: out,
    liveCount: liveBySym.size,
    shownCount: out.length,
    hiddenCount,
    hiddenByKind,
    universeTotal: out.length + hiddenCount,
    total: out.length + hiddenCount,
  };
}

export async function GET(req: Request) {
  try {
    const payload = await cached("market-all", 30_000, load);
    return Response.json(
      { ...payload, source: "live+chartdb" },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return Response.json(
      { error: (e as Error)?.message ?? "Failed to load full market list", data: [], count: 0 },
      { status: 502 },
    );
  }
}
