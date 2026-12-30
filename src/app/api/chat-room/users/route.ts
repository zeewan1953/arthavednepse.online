import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-server";
import { ensureChatSchema, ensureAnId, normalizeAnId, isValidAnId } from "@/lib/chat-room-db";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await ensureChatSchema();
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    await ensureAnId(user.id);

    const url = new URL(req.url);
    const rawQ = (url.searchParams.get("q") ?? "").trim();
    const filter = (url.searchParams.get("filter") ?? "all").trim();
    const normQ = normalizeAnId(rawQ);

    let sql = `SELECT u.id, u.name, u.email, u.profilePicture, u.chatAnId,
                      p.status, p.lastSeen, p.bio
               FROM users u
               LEFT JOIN chat_profiles p ON p.userId = u.id
               WHERE u.id <> ?`;
    const args: any[] = [user.id];

    if (rawQ) {
      if (isValidAnId(normQ)) {
        sql += " AND u.chatAnId = ?";
        args.push(normQ);
      } else {
        const like = `%${rawQ}%`;
        sql += " AND (u.name LIKE ? OR u.chatAnId LIKE ? OR u.email LIKE ?)";
        args.push(like, like, like);
      }
    }
    sql += " ORDER BY u.name LIMIT 200";

    const r = await db.execute({ sql, args });

    // Ensure every returned user has an AN ID (lazy), capped.
    for (const row of r.rows) {
      if (!row.chatAnId) {
        await ensureAnId(String(row.id)).catch(() => {});
      }
    }
    const needsRefetch = r.rows.some((row: any) => !row.chatAnId);
    const rFinal = needsRefetch ? await db.execute({ sql, args }) : r;

    const ids = rFinal.rows.map((row: any) => String(row.id));
    if (ids.length === 0) {
      return NextResponse.json({ ok: true, users: [] });
    }

    // Batch counts in single queries instead of per-user calls.
    const ph = ids.map(() => "?").join(",");
    const followerRows = await db.execute({ sql: `SELECT followeeId AS id, COUNT(*) AS c FROM chat_follows WHERE followeeId IN (${ph}) GROUP BY followeeId`, args: ids });
    const followingRows = await db.execute({ sql: `SELECT followerId AS id, COUNT(*) AS c FROM chat_follows WHERE followerId IN (${ph}) GROUP BY followerId`, args: ids });
    const myFollows = await db.execute({ sql: `SELECT followeeId AS id FROM chat_follows WHERE followerId = ? AND followeeId IN (${ph})`, args: [user.id, ...ids] });
    const theirFollows = await db.execute({ sql: `SELECT followerId AS id FROM chat_follows WHERE followeeId = ? AND followerId IN (${ph})`, args: [user.id, ...ids] });

    const fcount = new Map<string, number>();
    for (const row of followerRows.rows as any[]) fcount.set(String(row.id), Number(row.c));
    const fgcount = new Map<string, number>();
    for (const row of followingRows.rows as any[]) fgcount.set(String(row.id), Number(row.c));
    const iFollowSet = new Set<string>((myFollows.rows as any[]).map((x) => String(x.id)));
    const followsMeSet = new Set<string>((theirFollows.rows as any[]).map((x) => String(x.id)));

    let rows = rFinal.rows.map((row: any) => {
      const uid = String(row.id);
      const iFollow = iFollowSet.has(uid);
      const followsMe = followsMeSet.has(uid);
      return {
        id: uid,
        name: row.name ? String(row.name) : "User",
        email: row.email ? String(row.email) : null,
        profilePicture: row.profilePicture ? String(row.profilePicture) : null,
        anId: row.chatAnId ? normalizeAnId(row.chatAnId) : null,
        status: row.status ? String(row.status) : "offline",
        lastSeen: row.lastSeen ? Number(row.lastSeen) : null,
        bio: row.bio ? String(row.bio) : null,
        followersCount: fcount.get(uid) ?? 0,
        followingCount: fgcount.get(uid) ?? 0,
        isFollowing: iFollow,
        followsMe,
        mutual: iFollow && followsMe,
      };
    });
    if (filter === "online") rows = rows.filter((x) => x.status === "online");

    return NextResponse.json({ ok: true, users: rows });
  } catch (e) {
    console.error("chat-room users", e);
    return NextResponse.json({ ok: false, error: "server error" }, { status: 500 });
  }
}