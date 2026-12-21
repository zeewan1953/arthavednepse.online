import { NextRequest } from "next/server";
import { createClient } from "@libsql/client";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function db() { return createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") }); }

export async function GET(req: NextRequest) {
  const since = req.nextUrl.searchParams.get("since") ?? "1970-01-01";
  const d = db();
  const rows = await d.execute({ sql: "SELECT * FROM change_log WHERE created_at > ? ORDER BY created_at DESC LIMIT 200", args: [since] });
  const unread = await d.execute({ sql: "SELECT COUNT(*) c FROM change_log WHERE created_at > ?", args: [since] });
  await d.close();
  return Response.json({ changes: rows.rows, unread: unread.rows[0].c });
}
