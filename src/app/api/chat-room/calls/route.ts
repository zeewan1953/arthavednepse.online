import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema, isMutualFollow } from "@/lib/chat-room-db";
import { db } from "@/lib/db";
import crypto from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isFriend(a: string, b: string) {
  // Allow calls for mutual follows (or legacy accepted friend requests).
  try {
    if (await isMutualFollow(a, b)) return true;
  } catch {}
  const r = await db.execute({
    sql: "SELECT 1 FROM chat_friend_requests WHERE status='accepted' AND ((fromUserId=? AND toUserId=?) OR (fromUserId=? AND toUserId=?)) LIMIT 1",
    args: [a, b, b, a],
  });
  return r.rows.length > 0;
}

async function isBlocked(a: string, b: string) {
  const r = await db.execute({ sql: "SELECT 1 FROM chat_blocks WHERE (blockerId=? AND blockedId=?) OR (blockerId=? AND blockedId=?) LIMIT 1", args: [a, b, b, a] });
  return r.rows.length > 0;
}

export async function GET() {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  const r = await db.execute({ sql: "SELECT * FROM chat_calls WHERE calleeId=? AND status IN ('calling','ringing') ORDER BY createdAt DESC", args: [me] });
  return NextResponse.json({ ok: true, incoming: r.rows });
}

export async function POST(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const calleeId = String(body?.calleeId ?? "");
  const type = body?.video ? "video" : "audio";
  const offer = body?.offer ? JSON.stringify(body.offer) : null;
  if (!calleeId || calleeId === me) return NextResponse.json({ ok: false, error: "invalid callee" }, { status: 400 });
  if (await isBlocked(me, calleeId)) return NextResponse.json({ ok: false, error: "blocked" }, { status: 403 });
  if (!(await isFriend(me, calleeId))) return NextResponse.json({ ok: false, error: "calls require accepted friendship" }, { status: 403 });
  // Busy check: callee in an active call.
  const busy = await db.execute({ sql: "SELECT 1 FROM chat_calls WHERE (callerId=? OR calleeId=?) AND status IN ('calling','ringing','accepted','connecting','connected') LIMIT 1", args: [calleeId, calleeId] });
  if (busy.rows.length) return NextResponse.json({ ok: false, error: "busy" }, { status: 409 });
  const id = "call_" + crypto.randomBytes(8).toString("hex");
  const conversationId = body?.conversationId ? String(body.conversationId) : null;
  await db.execute({
    sql: "INSERT INTO chat_calls (id,conversationId,callerId,calleeId,type,status,offer,createdAt) VALUES (?,?,?,?,?,?,?,?)",
    args: [id, conversationId, me, calleeId, type, "calling", offer, Date.now()],
  });
  // Presence: callee online if lastSeen within 90s.
  const pres = await db.execute({ sql: "SELECT lastSeen FROM chat_profiles WHERE userId=?", args: [calleeId] });
  const lastSeen = pres.rows[0] ? Number((pres.rows[0] as any).lastSeen) : 0;
  const online = !!lastSeen && Date.now() - lastSeen < 90000;
  return NextResponse.json({ ok: true, id, online });
}