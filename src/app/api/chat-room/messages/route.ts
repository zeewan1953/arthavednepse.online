import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isMember(convId: string, userId: string) {
  const r = await db.execute({ sql: "SELECT 1 FROM chat_conversation_members WHERE conversationId=? AND userId=? LIMIT 1", args: [convId, userId] });
  return r.rows.length > 0;
}

async function isBlocked(a: string, b: string) {
  const r = await db.execute({ sql: "SELECT 1 FROM chat_blocks WHERE (blockerId=? AND blockedId=?) OR (blockerId=? AND blockedId=?) LIMIT 1", args: [a, b, b, a] });
  return r.rows.length > 0;
}

export async function GET(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  const url = new URL(req.url);
  const convId = url.searchParams.get("conversationId");
  if (!convId) return NextResponse.json({ ok: false, error: "conversationId required" }, { status: 400 });
  if (!(await isMember(convId, me))) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const since = Number(url.searchParams.get("since") ?? 0);
  const sql = since
    ? "SELECT * FROM chat_messages WHERE conversationId=? AND createdAt > ? ORDER BY createdAt ASC LIMIT 200"
    : "SELECT * FROM chat_messages WHERE conversationId=? ORDER BY createdAt ASC LIMIT 200";
  const args = since ? [convId, since] : [convId];
  const r = await db.execute({ sql, args });
  const msgs = r.rows.map((row: any) => ({
    id: Number(row.id),
    conversationId: String(row.conversationId),
    senderId: String(row.senderId),
    text: row.deletedAt ? "" : String(row.text),
    replyToId: row.replyToId ? Number(row.replyToId) : null,
    createdAt: Number(row.createdAt),
    editedAt: row.editedAt ? Number(row.editedAt) : null,
    deletedAt: row.deletedAt ? Number(row.deletedAt) : null,
  }));
  return NextResponse.json({ ok: true, messages: msgs });
}

export async function POST(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const convId = String(body?.conversationId ?? "");
  const text = String(body?.text ?? "").trim();
  if (!convId || !text) return NextResponse.json({ ok: false, error: "missing fields" }, { status: 400 });
  if (!(await isMember(convId, me))) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });

  // block check for direct conversations: get other member
  const members = await db.execute({ sql: "SELECT userId FROM chat_conversation_members WHERE conversationId=?", args: [convId] });
  const other = (members.rows as any[]).map((m) => String(m.userId)).find((id) => id !== me);
  if (other && (await isBlocked(me, other))) return NextResponse.json({ ok: false, error: "blocked" }, { status: 403 });

  // rate limit: max 30 messages per minute
  const recent = await db.execute({ sql: "SELECT COUNT(*) as c FROM chat_messages WHERE senderId=? AND createdAt > ?", args: [me, Date.now() - 60000] });
  if (Number((recent.rows[0] as any)?.c ?? 0) > 30) return NextResponse.json({ ok: false, error: "rate limited" }, { status: 429 });

  const replyToId = body?.replyToId ? Number(body.replyToId) : null;
  await db.execute({
    sql: "INSERT INTO chat_messages (conversationId,senderId,text,replyToId,createdAt) VALUES (?,?,?,?,?)",
    args: [convId, me, text.slice(0, 4000), replyToId, Date.now()],
  });
  const r = await db.execute({ sql: "SELECT last_insert_rowid() as id" });
  const id = Number((r.rows[0] as any)?.id);
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const messageId = Number(body?.messageId);
  if (!messageId) return NextResponse.json({ ok: false, error: "missing messageId" }, { status: 400 });
  const r = await db.execute({ sql: "SELECT senderId, conversationId FROM chat_messages WHERE id=?", args: [messageId] });
  const row = r.rows[0] as any;
  if (!row) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  if (String(row.senderId) !== me) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  await db.execute({ sql: "UPDATE chat_messages SET deletedAt=? WHERE id=?", args: [Date.now(), messageId] });
  return NextResponse.json({ ok: true });
}