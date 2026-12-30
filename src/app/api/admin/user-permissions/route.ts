import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { getAdminSession } from "@/lib/admin-auth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const admin = await getAdminSession();
    if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const url = new URL(req.url);
    const userId = url.searchParams.get("userId");

    if (userId) {
      const r = await db.execute({
        sql: "SELECT featureKey, enabled FROM user_permissions WHERE userId = ?",
        args: [userId],
      });
      return NextResponse.json({ permissions: r.rows });
    }

    // Return all users with their permission counts
    const r = await db.execute(
      "SELECT u.id, u.email, u.name, (SELECT COUNT(*) FROM user_permissions WHERE userId = u.id AND enabled = 1) as enabledCount FROM users u ORDER BY u.email"
    );
    return NextResponse.json({ users: r.rows });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const admin = await getAdminSession();
    if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { userId, featureKey, enabled } = await req.json();
    if (!userId || !featureKey) {
      return NextResponse.json({ error: "userId and featureKey required" }, { status: 400 });
    }

    await db.execute({
      sql: `INSERT INTO user_permissions (id, userId, featureKey, enabled, updatedAt)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(userId, featureKey) DO UPDATE SET enabled = ?, updatedAt = ?`,
      args: [crypto.randomUUID(), userId, featureKey, enabled ? 1 : 0, Date.now(), enabled ? 1 : 0, Date.now()],
    });

    // Audit log
    await db.execute({
      sql: "INSERT INTO audit_logs (id, timestamp, actorId, actorRole, action, module, targetUserId, details, success) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [crypto.randomUUID(), Date.now(), admin.id, admin.role, "user_permission_change", "permissions", userId, `${featureKey}=${enabled}`, 1],
    });

    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const admin = await getAdminSession();
    if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const url = new URL(req.url);
    const userId = url.searchParams.get("userId");
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 });

    await db.execute({ sql: "DELETE FROM user_permissions WHERE userId = ?", args: [userId] });
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}