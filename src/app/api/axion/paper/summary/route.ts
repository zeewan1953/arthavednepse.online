import { NextRequest } from "next/server";
import { createClient } from "@libsql/client";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function db() { return createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") }); }

export async function GET(req: NextRequest) {
  const d = db();
  const acc = await d.execute("SELECT * FROM paper_trading_account LIMIT 1");
  const orders = await d.execute("SELECT COUNT(*) c FROM paper_order");
  const trades = await d.execute("SELECT COUNT(*) c FROM paper_trade_history");
  await d.close();
  return Response.json({ account: acc.rows[0] ?? null, orders: orders.rows[0].c, trades: trades.rows[0].c });
}
