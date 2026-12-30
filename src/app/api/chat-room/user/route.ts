import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema, ensureAnId, followerCount, followingCount, isFollowing, mutualCount } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  const url = new URL(req.url);
  const target = (url.searchParams.get("id") ?? "").trim();
  if (!target) return NextResponse.json({ ok: false, error: "missing id" }, { status: 400 });
  await ensureAnId(target).catch(() => {});
  const r = await db.execute({ sql: "SELECT id,name,email,profilePicture,chatAnId FROM users WHERE id=? LIMIT 1", args: [target] });
  const row = r.rows[0] as any;
  let bio: string | null = null;
  try {
    const p = await db.execute({ sql: "SELECT bio FROM chat_profiles WHERE userId=?", args: [target] });
    bio = p.rows[0]?.bio ? String(p.rows[0].bio) : null;
  } catch {}
  if (!row) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  const fc = await followerCount(target);
  const fg = await followingCount(target);
  const mc = await mutualCount(target);
  const iFollow = target === me ? false : await isFollowing(me, target);
  const followsMe = target === me ? false : await isFollowing(target, me);
  return NextResponse.json({
    ok: true,
    user: {
      id: String(row.id),
      name: row.name ? String(row.name) : "User",
      email: row.email ? String(row.email) : null,
      bio,
      profilePicture: row.profilePicture ? String(row.profilePicture) : null,
      anId: row.chatAnId ? String(row.chatAnId) : null,
      followersCount: fc,
      followingCount: fg,
      mutualCount: mc,
      isFollowing: iFollow,
      followsMe,
      mutual: iFollow && followsMe,
      isSelf: target === me,
    },
  });
}