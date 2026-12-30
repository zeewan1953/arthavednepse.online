import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/auth-server";

export const runtime = "nodejs";

const ADMIN_SESSION_COOKIE = "an_admin_session";

export async function POST(req: Request) {
  try {
    const { email, password } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ error: "Email and password required" }, { status: 400 });
    }

    const r = await db.execute({
      sql: "SELECT id, email, passwordHash, role FROM admin_users WHERE email = ?",
      args: [email],
    });
    const row = r.rows[0] as any;
    if (!row) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    if (!verifyPassword(password, row.passwordHash)) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    // Create session token
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
    await db.execute({
      sql: "INSERT INTO admin_sessions (token, adminId, expiresAt, createdAt) VALUES (?, ?, ?, ?)",
      args: [token, row.id, expiresAt, Date.now()],
    });

    // Update last login
    await db.execute({
      sql: "UPDATE admin_users SET lastLogin = ? WHERE id = ?",
      args: [Date.now(), row.id],
    });

    // Audit log
    await db.execute({
      sql: "INSERT INTO audit_logs (id, timestamp, actorId, actorRole, action, module, success) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [crypto.randomUUID(), Date.now(), row.id, row.role, "login", "auth", 1],
    });

    const cookieStore = await cookies();
    cookieStore.set(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      expires: new Date(expiresAt),
      path: "/",
    });

    return NextResponse.json({ success: true, role: row.role });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Login failed" }, { status: 500 });
  }
}