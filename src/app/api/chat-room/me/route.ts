import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema, ensureAnId, ensureChatProfile, touchPresence } from "@/lib/chat-room-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureChatSchema();
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const anId = await ensureAnId(user.id);
    const name = user.name ?? (user.email ? user.email.split("@")[0] : "User");
    await ensureChatProfile(user.id, name);
    await touchPresence(user.id);
    const prof = await (await import("@/lib/db")).db.execute({ sql: "SELECT * FROM chat_profiles WHERE userId = ?", args: [user.id] });
    const p = prof.rows[0] as any;
    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        name,
        email: user.email,
        mobile: user.mobile,
        profilePicture: user.profilePicture ?? null,
        anId,
        bio: p?.bio ?? null,
        status: p?.status ?? "online",
        lastSeen: p?.lastSeen ?? null,
      },
    });
  } catch (e) {
    console.error("chat-room me", e);
    return NextResponse.json({ ok: false, error: "server error" }, { status: 500 });
  }
}