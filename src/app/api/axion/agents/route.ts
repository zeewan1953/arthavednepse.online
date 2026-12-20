import { NextRequest } from "next/server";
import { createClient } from "@libsql/client";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const d = createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") });
  const rows = await d.execute("SELECT * FROM agent_runs ORDER BY created_at DESC LIMIT 100");
  await d.close();
  return Response.json({ agents: rows.rows });
}
