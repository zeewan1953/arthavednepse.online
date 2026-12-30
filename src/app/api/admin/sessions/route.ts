import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const r = await db.execute({
      sql: "SELECT s.token, s.adminId as userId, s.expiresAt, s.createdAt, a.email, a.role FROM admin_sessions s LEFT JOIN admin_users a ON s.adminId = a.id WHERE s.expiresAt > ? ORDER BY s.createdAt DESC",
      args: [Date.now()],
    });
    return NextResponse.json({ sessions: r.rows });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 401 });
  }
}