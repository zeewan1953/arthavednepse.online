import { NextRequest, NextResponse } from "next/server";
import { execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = String(body?.token ?? "").trim();
    const userId = String(body?.userId ?? body?.user_id ?? "anonymous").trim();
    const platform = String(body?.platform ?? "android").trim();
    if (!token) {
      return NextResponse.json({ ok: false, error: "token required" }, { status: 400 });
    }
    const now = Date.now();
    await execute(
      `INSERT INTO fcm_tokens(user_id, token, platform, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id, platform=excluded.platform, updated_at=excluded.updated_at`,
      [userId, token, platform, now, now]
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error)?.message ?? "failed" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const token = searchParams.get("token");
    if (!token) return NextResponse.json({ ok: false, error: "token required" }, { status: 400 });
    await execute("DELETE FROM fcm_tokens WHERE token = ?", [token]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error)?.message ?? "failed" }, { status: 500 });
  }
}