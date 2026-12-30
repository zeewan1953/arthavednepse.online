import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const r = await db.execute({ sql: "SELECT * FROM chat_calls WHERE id=?", args: [id] });
  const row = r.rows[0] as any;
  if (!row) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  if (String(row.callerId) !== user.id && String(row.calleeId) !== user.id) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  // candidates
  const cands = await db.execute({ sql: "SELECT side, candidate, createdAt FROM chat_call_candidates WHERE callId=? ORDER BY createdAt ASC", args: [id] });
  return NextResponse.json({
    ok: true,
    call: {
      id: String(row.id),
      callerId: String(row.callerId),
      calleeId: String(row.calleeId),
      type: String(row.type),
      status: String(row.status),
      offer: row.offer ? JSON.parse(String(row.offer)) : null,
      answer: row.answer ? JSON.parse(String(row.answer)) : null,
      createdAt: Number(row.createdAt),
      ringingAckAt: row.ringingAckAt ? Number(row.ringingAckAt) : null,
      acceptedAt: row.acceptedAt ? Number(row.acceptedAt) : null,
      endedAt: row.endedAt ? Number(row.endedAt) : null,
      endedReason: row.endedReason ? String(row.endedReason) : null,
    },
    candidates: cands.rows.map((c: any) => ({ side: String(c.side), candidate: JSON.parse(String(c.candidate)), createdAt: Number(c.createdAt) })),
  });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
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
  const status = body?.status ? String(body.status) : null;
  const answer = body?.answer;
  if (answer) {
    await db.execute({ sql: "UPDATE chat_calls SET answer=? WHERE id=?", args: [JSON.stringify(answer), id] });
  }
  if (status) {
    const now = Date.now();
    const endedAt = status === "ended" || status === "rejected" || status === "missed" || status === "failed" || status === "cancelled" ? now : null;
    // Timestamps for ack/accept.
    if (status === "ringing") {
      await db.execute({ sql: "UPDATE chat_calls SET status=?, ringingAckAt=COALESCE(ringingAckAt, ?), endedAt=COALESCE(?, endedAt) WHERE id=?", args: [status, now, endedAt, id] });
    } else if (status === "connected" || status === "accepted") {
      await db.execute({ sql: "UPDATE chat_calls SET status=?, acceptedAt=COALESCE(acceptedAt, ?), endedAt=COALESCE(?, endedAt) WHERE id=?", args: [status === "accepted" ? "accepted" : "connected", now, endedAt, id] });
    } else {
      const reason = body?.reason ? String(body.reason) : null;
      await db.execute({ sql: "UPDATE chat_calls SET status=?, endedAt=COALESCE(?, endedAt), endedReason=COALESCE(?, endedReason) WHERE id=?", args: [status, endedAt, reason, id] });
    }
  }
  return NextResponse.json({ ok: true });
}