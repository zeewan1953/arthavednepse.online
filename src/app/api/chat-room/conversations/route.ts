import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema, convIdFor } from "@/lib/chat-room-db";
import { db } from "@/lib/db";
import crypto from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  const convs = await db.execute({
    sql: `SELECT c.* FROM chat_conversations c
          JOIN chat_conversation_members m ON m.conversationId = c.id
          WHERE m.userId = ? ORDER BY c.createdAt DESC`,
    args: [me],
  });
  const out: any[] = [];
  for (const c of convs.rows as any[]) {
    const members = await db.execute({ sql: "SELECT userId, role FROM chat_conversation_members WHERE conversationId = ?", args: [c.id] });
    const last = await db.execute({ sql: "SELECT text, senderId, createdAt FROM chat_messages WHERE conversationId = ? ORDER BY createdAt DESC LIMIT 1", args: [c.id] });
    const lm = last.rows[0] as any;
    out.push({
      id: String(c.id),
      type: String(c.type),
      name: c.name ? String(c.name) : null,
      description: c.description ? String(c.description) : null,
      isPublic: Number(c.isPublic) === 1,
      createdBy: String(c.createdBy),
      createdAt: Number(c.createdAt),
      members: members.rows.map((m: any) => ({ userId: String(m.userId), role: String(m.role) })),
      lastMessage: lm ? { text: String(lm.text), senderId: String(lm.senderId), createdAt: Number(lm.createdAt) } : null,
    });
  }
  return NextResponse.json({ ok: true, conversations: out });
}

export async function POST(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const type = String(body?.type ?? "direct");
  if (type === "direct") {
    const other = String(body?.userId ?? "");
    if (!other || other === me) return NextResponse.json({ ok: false, error: "invalid user" }, { status: 400 });
    const id = convIdFor(me, other);
    const exists = await db.execute({ sql: "SELECT id FROM chat_conversations WHERE id = ?", args: [id] });
    if (!exists.rows.length) {
      await db.execute({ sql: "INSERT INTO chat_conversations (id,type,createdBy,createdAt) VALUES (?,?,?,?)", args: [id, "direct", me, Date.now()] });
      await db.execute({ sql: "INSERT INTO chat_conversation_members (conversationId,userId,role,joinedAt) VALUES (?,?,?,?)", args: [id, me, "member", Date.now()] });
      await db.execute({ sql: "INSERT INTO chat_conversation_members (conversationId,userId,role,joinedAt) VALUES (?,?,?,?)", args: [id, other, "member", Date.now()] });
    }
    return NextResponse.json({ ok: true, id });
  }
  // group
  const name = String(body?.name ?? "Group").trim() || "Group";
  const description = body?.description ? String(body.description) : null;
  const isPublic = body?.isPublic ? 1 : 0;
  const members: string[] = Array.isArray(body?.members) ? body.members : [];
  const id = "g_" + crypto.randomBytes(8).toString("hex");
  await db.execute({ sql: "INSERT INTO chat_conversations (id,type,name,description,isPublic,createdBy,createdAt) VALUES (?,?,?,?,?,?,?)", args: [id, "group", name, description, isPublic, me, Date.now()] });
  const all = new Set([me, ...members]);
  for (const m of all) {
    const role = m === me ? "owner" : "member";
    await db.execute({ sql: "INSERT OR IGNORE INTO chat_conversation_members (conversationId,userId,role,joinedAt) VALUES (?,?,?,?)", args: [id, m, role, Date.now()] });
  }
  return NextResponse.json({ ok: true, id });
}