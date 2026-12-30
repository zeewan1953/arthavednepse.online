import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const messageId = Number(body?.messageId);
  const emoji = String(body?.emoji ?? "").trim();
  const remove = Boolean(body?.remove);
  if (!messageId || !emoji) return NextResponse.json({ ok: false, error: "missing fields" }, { status: 400 });
  if (remove) {
    await db.execute({ sql: "DELETE FROM chat_message_reactions WHERE messageId=? AND userId=? AND emoji=?", args: [messageId, me, emoji] });
  } else {
    await db.execute({ sql: "INSERT OR IGNORE INTO chat_message_reactions (messageId,userId,emoji,createdAt) VALUES (?,?,?,?)", args: [messageId, me, emoji, Date.now()] });
  }
  return NextResponse.json({ ok: true });
}

export async function GET(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const messageId = Number(url.searchParams.get("messageId"));
  if (!messageId) return NextResponse.json({ ok: false, error: "messageId required" }, { status: 400 });
  const r = await db.execute({ sql: "SELECT emoji, userId FROM chat_message_reactions WHERE messageId=?", args: [messageId] });
  return NextResponse.json({ ok: true, reactions: r.rows });
}