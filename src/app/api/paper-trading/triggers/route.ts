import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const r = await db.execute("SELECT * FROM auto_trade_log ORDER BY trigger_ts DESC LIMIT 200");
    const rows = r.rows.map((row: any) => ({
      id: Number(row.id),
      symbol: String(row.symbol),
      side: String(row.side),
      trigger_price: Number(row.trigger_price),
      trigger_ts: Number(row.trigger_ts),
      consensus_votes: Number(row.consensus_votes),
      supporting: row.supporting ? JSON.parse(String(row.supporting)) : [],
      requested_qty: Number(row.requested_qty),
      floorsheet_qty: row.floorsheet_qty != null ? Number(row.floorsheet_qty) : null,
      filled_qty: row.filled_qty != null ? Number(row.filled_qty) : null,
      pending_qty: row.pending_qty != null ? Number(row.pending_qty) : null,
      status: String(row.status),
      created_at: Number(row.created_at),
    }));
    return NextResponse.json({ ok: true, count: rows.length, triggers: rows });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "Failed" }, { status: 500 });
  }
}