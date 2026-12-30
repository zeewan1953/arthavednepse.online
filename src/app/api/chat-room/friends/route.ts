import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function now() { return Date.now(); }

async function isBlocked(a: string, b: string) {
  const r = await db.execute({ sql: "SELECT 1 FROM chat_blocks WHERE (blockerId=? AND blockedId=?) OR (blockerId=? AND blockedId=?) LIMIT 1", args: [a, b, b, a] });
  return r.rows.length > 0;
}

export async function GET() {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  // friends: accepted requests either direction
  const acc = await db.execute({
    sql: `SELECT * FROM chat_friend_requests WHERE status='accepted' AND (fromUserId=? OR toUserId=?)`,
    args: [me, me],
  });
  const friendIds = new Set<string>(acc.rows.map((r: any) => (String(r.fromUserId) === me ? String(r.toUserId) : String(r.fromUserId))));
  // Also count mutual follows as friends (one-way follow alone is not enough).
  try {
    const mf = await db.execute({
      sql: `SELECT f1.followeeId AS otherId FROM chat_follows f1 JOIN chat_follows f2 ON f1.followeeId = f2.followerId AND f1.followerId = f2.followeeId WHERE f1.followerId = ?`,
      args: [me],
    });
    for (const r of mf.rows as any[]) friendIds.add(String(r.otherId));
  } catch {}
  const friendList = Array.from(friendIds);
  // pending incoming
  const inc = await db.execute({ sql: "SELECT * FROM chat_friend_requests WHERE toUserId=? AND status='pending'", args: [me] });
  const out = await db.execute({ sql: "SELECT * FROM chat_friend_requests WHERE fromUserId=? AND status='pending'", args: [me] });
  // blocked
  const bl = await db.execute({ sql: "SELECT blockedId FROM chat_blocks WHERE blockerId=?", args: [me] });
  return NextResponse.json({
    ok: true,
    friends: friendList,
    incoming: inc.rows.map((r: any) => ({ id: r.id, fromUserId: r.fromUserId, createdAt: r.createdAt })),
    outgoing: out.rows.map((r: any) => ({ id: r.id, toUserId: r.toUserId, createdAt: r.createdAt })),
    blocked: bl.rows.map((r: any) => String(r.blockedId)),
  });
}

export async function POST(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const action = String(body?.action ?? "");
  const target = String(body?.targetUserId ?? "");
  if (!target || target === me) return NextResponse.json({ ok: false, error: "invalid target" }, { status: 400 });

  if (action === "request") {
    if (await isBlocked(me, target)) return NextResponse.json({ ok: false, error: "blocked" }, { status: 403 });
    // prevent duplicate pending/accepted
    const existing = await db.execute({
      sql: "SELECT id,status FROM chat_friend_requests WHERE (fromUserId=? AND toUserId=?) OR (fromUserId=? AND toUserId=?)",
      args: [me, target, target, me],
    });
    if (existing.rows.length) return NextResponse.json({ ok: false, error: "request already exists" }, { status: 409 });
    await db.execute({ sql: "INSERT INTO chat_friend_requests (fromUserId,toUserId,status,createdAt,updatedAt) VALUES (?,?,?,?,?)", args: [me, target, "pending", now(), now()] });
    return NextResponse.json({ ok: true });
  }
  if (action === "accept") {
    const r = await db.execute({ sql: "SELECT id FROM chat_friend_requests WHERE fromUserId=? AND toUserId=? AND status='pending'", args: [target, me] });
    if (!r.rows.length) return NextResponse.json({ ok: false, error: "no pending request" }, { status: 404 });
    await db.execute({ sql: "UPDATE chat_friend_requests SET status='accepted', updatedAt=? WHERE fromUserId=? AND toUserId=?", args: [now(), target, me] });
    return NextResponse.json({ ok: true });
  }
  if (action === "reject") {
    await db.execute({ sql: "UPDATE chat_friend_requests SET status='rejected', updatedAt=? WHERE fromUserId=? AND toUserId=? AND status='pending'", args: [now(), target, me] });
    return NextResponse.json({ ok: true });
  }
  if (action === "cancel") {
    await db.execute({ sql: "DELETE FROM chat_friend_requests WHERE fromUserId=? AND toUserId=? AND status='pending'", args: [me, target] });
    return NextResponse.json({ ok: true });
  }
  if (action === "unfriend") {
    await db.execute({ sql: "DELETE FROM chat_friend_requests WHERE status='accepted' AND ((fromUserId=? AND toUserId=?) OR (fromUserId=? AND toUserId=?))", args: [me, target, target, me] });
    return NextResponse.json({ ok: true });
  }
  if (action === "block") {
    await db.execute({ sql: "INSERT OR IGNORE INTO chat_blocks (blockerId,blockedId,createdAt) VALUES (?,?,?)", args: [me, target, now()] });
    await db.execute({ sql: "DELETE FROM chat_friend_requests WHERE (fromUserId=? AND toUserId=?) OR (fromUserId=? AND toUserId=?)", args: [me, target, target, me] });
    return NextResponse.json({ ok: true });
  }
  if (action === "unblock") {
    await db.execute({ sql: "DELETE FROM chat_blocks WHERE blockerId=? AND blockedId=?", args: [me, target] });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}