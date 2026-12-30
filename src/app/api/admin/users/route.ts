import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const admin = await requireAdmin();
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? "";
    const page = parseInt(url.searchParams.get("page") ?? "1", 10);
    const limit = 50;
    const offset = (page - 1) * limit;

    let sql = "SELECT id, email, mobile, name, verified, createdAt FROM users";
    const args: any[] = [];
    if (q) {
      sql += " WHERE email LIKE ? OR name LIKE ? OR id LIKE ?";
      args.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += " ORDER BY createdAt DESC LIMIT ? OFFSET ?";
    args.push(limit, offset);

    const r = await db.execute({ sql, args });
    const countR = await db.execute(q ? { sql: "SELECT COUNT(*) as c FROM users WHERE email LIKE ? OR name LIKE ? OR id LIKE ?", args: [`%${q}%`, `%${q}%`, `%${q}%`] } : "SELECT COUNT(*) as c FROM users");
    const total = (countR.rows[0] as any)?.c ?? 0;

    return NextResponse.json({ users: r.rows, total, page, limit });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 401 });
  }
}