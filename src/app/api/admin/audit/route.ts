import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const url = new URL(req.url);
    const page = parseInt(url.searchParams.get("page") ?? "1", 10);
    const limit = 50;
    const offset = (page - 1) * limit;

    const r = await db.execute({
      sql: "SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ? OFFSET ?",
      args: [limit, offset],
    });
    const countR = await db.execute("SELECT COUNT(*) as c FROM audit_logs");
    const total = (countR.rows[0] as any)?.c ?? 0;

    return NextResponse.json({ logs: r.rows, total, page, limit });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 401 });
  }
}