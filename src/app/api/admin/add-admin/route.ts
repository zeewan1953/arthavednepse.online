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

    return NextResponse.json({ success: true, message: "Admin created" });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 500 });
  }
}