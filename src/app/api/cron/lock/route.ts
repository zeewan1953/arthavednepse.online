import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TTL_MS = 5 * 60 * 1000;

async function ensureTable() {
  try {
    await db.execute(
      `CREATE TABLE IF NOT EXISTS cron_lock (
        name TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
    );
  } catch {
    /* table may already exist */
  }
}

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { action?: string; runId?: string } = {};
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Bad request" }, { status: 400 });
  }

  const action = body.action;
  const runId = String(body.runId ?? "").trim();
  if (!runId) {
    return Response.json({ ok: false, error: "Missing runId" }, { status: 400 });
  }

  await ensureTable();
  const now = Date.now();

  if (action === "acquire") {
    try {
      await db.execute({
        sql: `INSERT INTO cron_lock(name, run_id, expires_at) VALUES('global', ?, ?)
              ON CONFLICT(name) DO UPDATE SET run_id = excluded.run_id, expires_at = excluded.expires_at
              WHERE cron_lock.expires_at < ? OR cron_lock.run_id = ?`,
        args: [runId, now + TTL_MS, now, runId],
      });
      const r = await db.execute({
        sql: `SELECT run_id FROM cron_lock WHERE name = 'global'`,
        args: [],
      });
      const held = r.rows.length ? String(r.rows[0].run_id) : "";
      if (held === runId) {
        return Response.json({ ok: true });
      }
      return Response.json({ ok: false });
    } catch {
      // On DB error, allow the run (best effort, matches worker fallback).
      return Response.json({ ok: true });
    }
  }

  if (action === "release") {
    try {
      await db.execute({
        sql: `DELETE FROM cron_lock WHERE name = 'global' AND run_id = ?`,
        args: [runId],
      });
    } catch {
      /* best effort */
    }
    return Response.json({ ok: true });
  }

  return Response.json({ ok: false, error: "Unknown action" }, { status: 400 });
}
