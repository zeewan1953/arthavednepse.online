import { NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol");
  if (!symbol) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const rows = await execute("SELECT * FROM paper_trade_plan WHERE symbol = ? ORDER BY created_at DESC LIMIT 20", [symbol.toUpperCase()]);
  return NextResponse.json({ symbol: symbol.toUpperCase(), plans: rows.rows });
}
