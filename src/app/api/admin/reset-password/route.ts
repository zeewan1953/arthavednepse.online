import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth-server";
import { getAdminSession } from "@/lib/admin-auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const admin = await getAdminSession();
    if (!admin || admin.role !== "owner") {
      return NextResponse.json({ error: "Owner access required" }, { status: 403 });
    }

    const { email, newPassword } = await req.json();
    if (!email) {
      return NextResponse.json({ error: "Email required" }, { status: 400 });
    }

    const password = newPassword || "Reset@" + Math.random().toString(36).slice(2, 8);
    const hash = hashPassword(password);

    const r = await db.execute({
      sql: "UPDATE admin_users SET passwordHash = ? WHERE email = ?",
      args: [hash, email],
    });

    if (r.rowsAffected === 0) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Also delete their sessions to force re-login
    const user = await db.execute({ sql: "SELECT id FROM admin_users WHERE email = ?", args: [email] });
    if (user.rows.length > 0) {
      await db.execute({ sql: "DELETE FROM admin_sessions WHERE adminId = ?", args: [user.rows[0].id] });
    }

    await db.execute({
      sql: "INSERT INTO audit_logs (id, timestamp, actorId, actorRole, action, module, targetUserId, details, success) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [crypto.randomUUID(), Date.now(), admin.id, admin.role, "password_reset", "admin", email, "Password reset", 1],
    });

    return NextResponse.json({ success: true, password });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}