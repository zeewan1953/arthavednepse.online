import { NextResponse } from "next/server";
import { db, execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function ensureTable() {
  await execute(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at INTEGER NOT NULL
  )`);
}

export async function POST(req: Request) {
  try {
    await ensureTable();
    const body = await req.json();
    const sub = body?.subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
      return NextResponse.json({ s: "error", error: "invalid subscription" }, { status: 400 });
    }
    const ua = req.headers.get("user-agent") || "";
    await execute(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
      [sub.endpoint, sub.keys.p256dh, sub.keys.auth, ua, Date.now()]
    );
    return NextResponse.json({ s: "ok" });
  } catch (e: any) {
    return NextResponse.json({ s: "error", error: e?.message ?? "failed" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    await ensureTable();
    const body = await req.json().catch(() => ({}));
    const endpoint = body?.endpoint;
    if (!endpoint) return NextResponse.json({ s: "error", error: "endpoint required" }, { status: 400 });
    await execute(`DELETE FROM push_subscriptions WHERE endpoint = ?`, [endpoint]);
    return NextResponse.json({ s: "ok" });
  } catch (e: any) {
    return NextResponse.json({ s: "error", error: e?.message ?? "failed" }, { status: 500 });
  }
}