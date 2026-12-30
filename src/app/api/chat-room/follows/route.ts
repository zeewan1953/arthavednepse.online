import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema, followUser, unfollowUser, isFollowing, isMutualFollow, followerCount, followingCount, mutualCount, getFollowers, getFollowing, ensureAnId } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function userBrief(id: string) {
  await ensureAnId(id).catch(() => {});
  const r = await db.execute({ sql: "SELECT id, name, profilePicture, chatAnId FROM users WHERE id=? LIMIT 1", args: [id] });
  const row = r.rows[0] as any;
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name ? String(row.name) : "User",
    profilePicture: row.profilePicture ? String(row.profilePicture) : null,
    anId: row.chatAnId ? String(row.chatAnId) : null,
  };
}

export async function GET(req: Request) {
  await ensureChatSchema();
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = user.id;
  const url = new URL(req.url);
  const target = (url.searchParams.get("userId") ?? me).trim() || me;
  const wantList = url.searchParams.get("list"); // followers | following
  const counts = {
    followers: await followerCount(target),
    following: await followingCount(target),
    mutual: await mutualCount(target),
  };
  let isFollowedByMe = false;
  let followsMe = false;
  if (target !== me) {
    isFollowedByMe = await isFollowing(me, target);
    followsMe = await isFollowing(target, me);
  }
  let list: any[] = [];
  if (wantList === "followers") {
    const ids = await getFollowers(target);
    const resolved = await Promise.all(ids.map(userBrief));
    list = resolved.filter(Boolean);
  } else if (wantList === "following") {
    const ids = await getFollowing(target);
    const resolved = await Promise.all(ids.map(userBrief));
    list = resolved.filter(Boolean);
  }
  return NextResponse.json({ ok: true, userId: target, counts, isFollowing: isFollowedByMe, followsMe, mutual: isFollowedByMe && followsMe, list });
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
  if (action === "follow") {
    await followUser(me, target);
  } else if (action === "unfollow") {
    await unfollowUser(me, target);
  } else {
    return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
  }
  const counts = { followers: await followerCount(target), following: await followingCount(target) };
  const myFollowing = await followingCount(me);
  return NextResponse.json({ ok: true, counts, myFollowing, isFollowing: action === "follow" });
}