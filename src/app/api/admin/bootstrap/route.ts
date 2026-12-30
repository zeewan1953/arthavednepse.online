import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    // Check if any admin exists
    const existing = await db.execute("SELECT COUNT(*) as c FROM admin_users");
    if ((existing.rows[0] as any)?.c > 0) {
      return NextResponse.json({ error: "Admin already exists" }, { status: 403 });
    }

    const { email, password } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ error: "Email and password required" }, { status: 400 });
    }

    const id = crypto.randomUUID();
    const hash = hashPassword(password);
    await db.execute({
      sql: "INSERT INTO admin_users (id, email, passwordHash, role, createdAt) VALUES (?, ?, ?, ?, ?)",
      args: [id, email, hash, "owner", Date.now()],
    });

    return NextResponse.json({ success: true, message: "Owner account created" });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}