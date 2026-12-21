import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return Response.json({ error: "Please log in to like." }, { status: 401 });

    const { postId } = await req.json().catch(() => ({ postId: 0 }));
    const id = Number(postId);
    if (!id) return Response.json({ error: "postId required" }, { status: 400 });

    const existing = await db.execute({
      sql: "SELECT 1 FROM chart_club_likes WHERE postId = ? AND userId = ? LIMIT 1",
      args: [id, user.id],
    });

    if (existing.rows.length) {
      await db.execute({ sql: "DELETE FROM chart_club_likes WHERE postId = ? AND userId = ?", args: [id, user.id] });
      await db.execute({ sql: "UPDATE chart_club_posts SET likes = MAX(0, likes - 1) WHERE id = ?", args: [id] });
      return Response.json({ ok: true, liked: false });
    }

    await db.execute({
      sql: "INSERT INTO chart_club_likes (postId, userId, createdAt) VALUES (?, ?, ?)",
      args: [id, user.id, Date.now()],
    });
    await db.execute({ sql: "UPDATE chart_club_posts SET likes = likes + 1 WHERE id = ?", args: [id] });
    return Response.json({ ok: true, liked: true });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "failed" }, { status: 500 });
  }
}
