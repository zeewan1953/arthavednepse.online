import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const r = await db.execute({ sql: "SELECT callerId,calleeId FROM chat_calls WHERE id=?", args: [id] });
  const row = r.rows[0] as any;
  if (!row) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  if (String(row.callerId) !== user.id && String(row.calleeId) !== user.id) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 }); }
  const side = String(body?.side ?? "caller");
  const candidate = body?.candidate;
  if (!candidate) return NextResponse.json({ ok: false, error: "missing candidate" }, { status: 400 });
  await db.execute({ sql: "INSERT INTO chat_call_candidates (callId,side,candidate,createdAt) VALUES (?,?,?,?)", args: [id, side, JSON.stringify(candidate), Date.now()] });
  return NextResponse.json({ ok: true });
}