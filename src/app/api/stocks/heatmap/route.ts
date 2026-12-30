import { NextRequest, NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date") || undefined;
    const limit = Math.min(400, Math.max(1, Number(searchParams.get("limit") || 200)));

    let targetDate = date;
    if (!targetDate) {
      const latest = await execute(
        `SELECT tradeDate FROM stock_daily_ohlcv ORDER BY tradeDate DESC LIMIT 1`
      );
      if (latest.rows.length === 0) {
        return NextResponse.json({ date: null, stocks: [] });
      }
      targetDate = String((latest.rows[0] as any).tradeDate).replace(/ .*$/, "");
    }

    const rows = await execute(
      `SELECT o.symbol,
              ROUND(((o.close - o.open) / NULLIF(o.open, 0)) * 100, 2) AS pct_change,
              ROUND(o.value, 2) AS turnover,
              o.close AS close
       FROM stock_daily_ohlcv o
       WHERE o.tradeDate LIKE ? || '%'
         AND o.open > 0
       ORDER BY o.value DESC
       LIMIT ?`,
      [targetDate, limit]
    );

    const stocks = (rows.rows as any[]).map(r => ({
      symbol: r.symbol,
      pctChange: r.pct_change,
      turnover: r.turnover,
      close: r.close,
    }));

    return NextResponse.json({ date: targetDate, stocks });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}