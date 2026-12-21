import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = {
  id: number;
  userName: string;
  symbol: string | null;
  title: string | null;
  body: string;
  likes: number;
  views: number;
  comments: number;
  tab: string;
  createdAt: number;
};

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const tab = (url.searchParams.get("tab") ?? "chart_club").replace(/[^a-z_]/g, "") || "chart_club";
    const sort = url.searchParams.get("sort") === "popular" ? "popular" : "all";
    const symbol = (url.searchParams.get("symbol") ?? "").trim().toUpperCase();
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? 10)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

    const where: string[] = ["tab = ?"];
    const args: (string | number)[] = [tab];
    if (symbol) { where.push("symbol = ?"); args.push(symbol); }

    const order = sort === "popular" ? "likes DESC, views DESC, createdAt DESC" : "createdAt DESC";
    const r = await db.execute({
      sql: `SELECT id, userName, symbol, title, body, likes, views, comments, tab, createdAt
            FROM chart_club_posts WHERE ${where.join(" AND ")}
            ORDER BY ${order} LIMIT ? OFFSET ?`,
      args: [...args, limit, offset],
    });
    const countR = await db.execute({
      sql: `SELECT COUNT(*) AS n FROM chart_club_posts WHERE ${where.join(" AND ")}`,
      args,
    });

    const user = await getSessionUser().catch(() => null);
    const rows = r.rows as unknown as Row[];
    let liked = new Set<number>();
    if (user && rows.length) {
      try {
        const lr = await db.execute({
          sql: `SELECT postId FROM chart_club_likes WHERE userId = ? AND postId IN (${rows.map(() => "?").join(",")})`,
          args: [user.id, ...rows.map((x) => x.id)],
        });
        liked = new Set(lr.rows.map((x) => Number(x.postId)));
      } catch { /* likes optional */ }
    }

    return Response.json({
      posts: rows.map((x) => ({ ...x, liked: liked.has(x.id) })),
      total: Number(countR.rows[0]?.n ?? 0),
      me: user ? { name: user.name ?? "User" } : null,
    });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "failed" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return Response.json({ error: "Please log in to publish." }, { status: 401 });

    const body = await req.json().catch(() => null) as
      | { symbol?: string; title?: string; body?: string; tab?: string }
      | null;
    const text = (body?.body ?? "").trim();
    if (!text) return Response.json({ error: "Post text is required." }, { status: 400 });
    if (text.length > 2000) return Response.json({ error: "Post is too long." }, { status: 400 });

    const symbol = (body?.symbol ?? "").trim().toUpperCase().slice(0, 20) || null;
    const title = (body?.title ?? "").trim().slice(0, 120) || symbol;
    const tab = (body?.tab ?? "chart_club").replace(/[^a-z_]/g, "") || "chart_club";
    const userName = user.name?.trim() || "User";

    const r = await db.execute({
      sql: `INSERT INTO chart_club_posts (userId, userName, symbol, title, body, tab, createdAt)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [user.id, userName, symbol, title, text, tab, Date.now()],
    });

    return Response.json({ ok: true, id: Number(r.lastInsertRowid ?? 0) });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "failed" }, { status: 500 });
  }
}
