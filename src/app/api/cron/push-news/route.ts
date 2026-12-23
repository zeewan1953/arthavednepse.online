import { NextResponse } from "next/server";
import webpush from "web-push";
import { db, execute } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function ensureTables() {
  await execute(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at INTEGER NOT NULL
  )`);
  await execute(`CREATE TABLE IF NOT EXISTS sent_news (
    id TEXT PRIMARY KEY,
    sent_at INTEGER NOT NULL
  )`);
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureTables();
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";
    if (!pub || !priv) return NextResponse.json({ ok: false, error: "VAPID keys missing" }, { status: 500 });
    webpush.setVapidDetails(subject, pub, priv);

    const origin = new URL(req.url).origin;
    const res = await fetch(`${origin}/api/news`, { cache: "no-store" });
    if (!res.ok) return NextResponse.json({ ok: false, error: "news fetch failed" }, { status: 502 });
    const json = await res.json();
    const items: Array<{ id: string; title: string; image?: string }> = json?.news ?? [];

    // Determine which are new
    const existing = await db.execute(`SELECT id FROM sent_news`);
    const seen = new Set((existing.rows as any[]).map((r) => String(r.id)));
    const isFirstRun = seen.size === 0;
    const newItems = items.filter((n) => !seen.has(n.id));

    // First run: seed without pushing (avoid spam burst)
    if (isFirstRun) {
      const now = Date.now();
      for (const n of items) {
        await execute(`INSERT OR IGNORE INTO sent_news (id, sent_at) VALUES (?, ?)`, [n.id, now]).catch(() => {});
      }
      return NextResponse.json({ ok: true, seeded: items.length, pushed: 0 });
    }

    if (newItems.length === 0) return NextResponse.json({ ok: true, new: 0, pushed: 0 });

    // Get subscribers
    const subs = await db.execute(`SELECT endpoint, p256dh, auth FROM push_subscriptions`);
    const subscribers = subs.rows as any[];

    let pushed = 0;
    for (const item of newItems) {
      const payload = JSON.stringify({
        title: "📰 NEPSE News",
        body: (item.title || "").slice(0, 140),
        tag: `news-${item.id}`,
        url: "/news",
        notificationId: item.id,
      });
      for (const s of subscribers) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            payload
          );
          pushed++;
        } catch (e: any) {
          // Remove invalid subscriptions
          if (e?.statusCode === 404 || e?.statusCode === 410) {
            await execute(`DELETE FROM push_subscriptions WHERE endpoint = ?`, [s.endpoint]).catch(() => {});
          }
        }
      }
      await execute(`INSERT OR IGNORE INTO sent_news (id, sent_at) VALUES (?, ?)`, [item.id, Date.now()]).catch(() => {});
    }

    return NextResponse.json({ ok: true, new: newItems.length, pushed });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "failed" }, { status: 500 });
  }
}