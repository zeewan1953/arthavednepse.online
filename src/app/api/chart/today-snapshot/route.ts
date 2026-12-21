import { NextRequest, NextResponse } from "next/server";
import { execute } from "@/lib/db";
import { getNPTNow, getMarketSession } from "@/lib/market-hours";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "").toUpperCase().trim();

  if (!symbol) {
    return NextResponse.json({ error: "symbol is required" }, { status: 400 });
  }

  try {
    const now = getNPTNow();
    const session = getMarketSession(now);

    if (session === "closed") {
      return NextResponse.json(null);
    }

    const todayStr = now.toISOString().slice(0, 10).replace(/-/g, "/");
    const result = await execute(
      `SELECT tradeDate, open, high, low, close, volume
       FROM stock_daily_ohlcv
       WHERE symbol = ?
         AND tradeDate LIKE ? || '%'
       ORDER BY tradeDate DESC
       LIMIT 1`,
      [symbol, todayStr]
    );

    const rows = result.rows;
    if (rows.length > 0) {
      const row = rows[0] as any;
      return NextResponse.json({
        time: Math.floor(new Date(row.tradeDate).getTime() / 1000),
        open: row.open,
        high: row.high,
        low: row.low,
        close: row.close,
        volume: row.volume,
      });
    }

    // Fallback: build a live candle from the live_ohlc + stocks tables so the
    // chart still shows the current session even before the OHLCV sync writes.
    try {
      const [ohlcRes, stockRes] = await Promise.all([
        execute("SELECT openPrice, highPrice, lowPrice FROM live_ohlc WHERE symbol = ?", [symbol]),
        execute("SELECT lastTradedPrice, totalTradeQuantity FROM stocks WHERE symbol = ?", [symbol]),
      ]);
      const o = ohlcRes.rows?.[0] as any;
      const s = stockRes.rows?.[0] as any;
      if (o && s && s.lastTradedPrice) {
        return NextResponse.json({
          time: Math.floor(Date.now() / 1000),
          open: Number(o.openPrice ?? s.lastTradedPrice),
          high: Number(o.highPrice ?? s.lastTradedPrice),
          low: Number(o.lowPrice ?? s.lastTradedPrice),
          close: Number(s.lastTradedPrice),
          volume: Number(s.totalTradeQuantity ?? 0),
        });
      }
    } catch { /* ignore */ }
    return NextResponse.json(null);
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
