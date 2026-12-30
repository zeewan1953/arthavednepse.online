import { NextRequest, NextResponse } from "next/server";
import { execute } from "@/lib/db";
import { sendFcmToAll, getAllFcmTokens, isFcmConfigured } from "@/lib/fcm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const HIGH_VOLUME_THRESHOLD = 5000;
const MAX_TRADES_PER_RUN = 40;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  if (!isFcmConfigured()) {
    return NextResponse.json({ ok: false, error: "FCM_SERVER_KEY not configured" }, { status: 503 });
  }

  const tokens = await getAllFcmTokens();
  if (tokens.length === 0) {
    return NextResponse.json({ ok: true, note: "No FCM tokens registered", sent: 0 });
  }

  const results = { trades: 0, news: 0, sent: 0, failed: 0 };

  // 1. High-volume floorsheet trades
  try {
    const latest = await execute(
      "SELECT tradeDate FROM floorsheet_trades ORDER BY tradeDate DESC LIMIT 1"
    );
    const tradeDate = latest.rows.length ? String((latest.rows[0] as any).tradeDate) : null;
    if (tradeDate) {
      const rows = await execute(
        `SELECT stockSymbol, contractQuantity, contractAmount, tradeOrder, tradeDate
         FROM floorsheet_trades
         WHERE tradeDate = ? AND contractQuantity >= ?
         ORDER BY contractAmount DESC
         LIMIT ?`,
        [tradeDate, HIGH_VOLUME_THRESHOLD, MAX_TRADES_PER_RUN * 4]
      );
      let processed = 0;
      for (const r of rows.rows as any[]) {
        if (processed >= MAX_TRADES_PER_RUN) break;
        const symbol = String(r.stockSymbol);
        const qty = Number(r.contractQuantity);
        const amount = Number(r.contractAmount);
        const tradeOrder = Number(r.tradeOrder ?? 0);
        const price = qty > 0 ? (amount / qty) : 0;
        // dedup check
        const exists = await execute(
          "SELECT 1 FROM floorsheet_push_log WHERE trade_date = ? AND stock_symbol = ? AND trade_order = ?",
          [tradeDate, symbol, tradeOrder]
        );
        if (exists.rows.length > 0) continue;
        const res = await sendFcmToAll(tokens, {
          title: `Large trade: ${symbol}`,
          body: `${qty.toLocaleString()} shares @ ${price.toFixed(2)} (trade #${tradeOrder})`,
          data: { type: "large_trade", symbol, qty: String(qty), price: price.toFixed(2), date: tradeDate },
        });
        await execute(
          "INSERT OR IGNORE INTO floorsheet_push_log(trade_date, stock_symbol, trade_order, contract_qty, notified_at) VALUES (?, ?, ?, ?, ?)",
          [tradeDate, symbol, tradeOrder, qty, Date.now()]
        );
        results.trades++;
        results.sent += res.sent;
        results.failed += res.failed;
        processed++;
      }
    }
  } catch (e) {
    // continue to news
  }

  // 2. New news (notified = 0)
  try {
    const rows = await execute(
      "SELECT id, symbol, headline, published_at, source FROM company_news WHERE notified = 0 ORDER BY id ASC LIMIT 50"
    );
    for (const r of rows.rows as any[]) {
      const id = Number(r.id);
      const symbol = r.symbol ? String(r.symbol) : "";
      const headline = String(r.headline ?? "");
      const res = await sendFcmToAll(tokens, {
        title: symbol ? `${symbol} news` : "Market news",
        body: headline,
        data: { type: "news", symbol, id: String(id) },
      });
      await execute(
        "UPDATE company_news SET notified = 1, notified_at = ? WHERE id = ?",
        [Date.now(), id]
      );
      results.news++;
      results.sent += res.sent;
      results.failed += res.failed;
    }
  } catch (e) {
    // ignore
  }

  return NextResponse.json({ ok: true, ...results, tokens: tokens.length });
}

export async function POST(req: NextRequest) {
  return GET(req);
}