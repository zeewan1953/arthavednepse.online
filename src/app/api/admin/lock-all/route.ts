import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { getAdminSession } from "@/lib/admin-auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const admin = await getAdminSession();
    if (!admin || admin.role !== "owner") {
      return NextResponse.json({ error: "Owner access required" }, { status: 403 });
    }

    const { enabled } = await req.json();
    const val = enabled ? 1 : 0;

    // Get all feature keys
    const features = await db.execute("SELECT key FROM feature_flags");
    const keys = features.rows.map((r: any) => r.key);

    // Get all users
    const users = await db.execute("SELECT id FROM users");
    
    for (const u of users.rows) {
      for (const key of keys) {
        await db.execute({
          sql: `INSERT INTO user_permissions (id, userId, featureKey, enabled, updatedAt)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(userId, featureKey) DO UPDATE SET enabled = ?, updatedAt = ?`,
          args: [crypto.randomUUID(), u.id, key, val, Date.now(), val, Date.now()],
        });
      }
    }

    await db.execute({
      sql: "INSERT INTO audit_logs (id, timestamp, actorId, actorRole, action, module, targetUserId, details, success) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [crypto.randomUUID(), Date.now(), admin.id, admin.role, enabled ? "unlock_all" : "lock_all", "permissions", "all_users", `All users ${enabled ? "unlocked" : "locked"}`, 1],
    });

    return NextResponse.json({ success: true, message: `All users ${enabled ? "unlocked" : "locked"}` });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}