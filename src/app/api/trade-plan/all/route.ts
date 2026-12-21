import { NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await execute("SELECT * FROM paper_trade_plan ORDER BY created_at DESC LIMIT 200");
    return NextResponse.json({ plans: rows.rows });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e), plans: [] }, { status: 500 });
  }
}