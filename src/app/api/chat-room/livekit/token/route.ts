import { NextResponse } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema, isMutualFollow } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function envOrThrow(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) throw new Error(`missing env: ${name}`);
  return v.trim();
}

async function areFriends(a: string, b: string): Promise<boolean> {
  try { if (await isMutualFollow(a, b)) return true; } catch {}
  const r = await db.execute({
    sql: `SELECT 1 FROM chat_friend_requests WHERE status='accepted' AND ((fromUserId=? AND toUserId=?) OR (fromUserId=? AND toUserId=?)) LIMIT 1`,
    args: [a, b, b, a],
  });
  return r.rows.length > 0;
}

async function isBlocked(a: string, b: string): Promise<boolean> {
  const r = await db.execute({
    sql: `SELECT 1 FROM chat_blocks WHERE (blockerId=? AND blockedId=?) OR (blockerId=? AND blockedId=?) LIMIT 1`,
    args: [a, b, b, a],
  });
  return r.rows.length > 0;
}

export async function POST(req: Request) {
  try {
    await ensureChatSchema();
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const me = user.id;

    let body: any;
    try { body = await req.json(); } catch {
      return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
    }
    const room = String(body?.room ?? "").trim();
    const otherUserId = String(body?.otherUserId ?? "").trim();
    const video = body?.video !== false; // default true
    if (!room || !otherUserId) {
      return NextResponse.json({ ok: false, error: "room and otherUserId required" }, { status: 400 });
    }
    if (otherUserId === me) {
      return NextResponse.json({ ok: false, error: "invalid target" }, { status: 400 });
    }
    // friend + block checks
    if (await isBlocked(me, otherUserId)) {
      return NextResponse.json({ ok: false, error: "blocked" }, { status: 403 });
    }
    if (!(await areFriends(me, otherUserId))) {
      return NextResponse.json({ ok: false, error: "not friends" }, { status: 403 });
    }

    // env validation (fail securely)
    let apiKey: string, apiSecret: string, url: string;
    try {
      apiKey = envOrThrow("LIVEKIT_API_KEY");
      apiSecret = envOrThrow("LIVEKIT_API_SECRET");
      url = envOrThrow("LIVEKIT_URL");
    } catch (e: any) {
      return NextResponse.json({ ok: false, error: "livekit not configured" }, { status: 503 });
    }

    const name = user.name ?? (user.email ? user.email.split("@")[0] : "User");
    const at = new AccessToken(apiKey, apiSecret, {
      identity: me,
      name,
      ttl: "10m",
    });
    at.addGrant({
      roomJoin: true,
      room,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    const token = await at.toJwt();
    return NextResponse.json({ ok: true, token, url });
  } catch (e) {
    console.error("livekit token", e instanceof Error ? e.message : "error");
    return NextResponse.json({ ok: false, error: "server error" }, { status: 500 });
  }
}