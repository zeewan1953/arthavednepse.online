import { NextRequest } from "next/server";
import { createClient } from "@libsql/client";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function db() { return createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") }); }

export async function GET(req: NextRequest) {
  const d = db();
  const engines = await d.execute("SELECT * FROM engine_registry ORDER BY id");
  const gate = await d.execute("SELECT * FROM gate_results ORDER BY evaluated_at DESC LIMIT 100");
  await d.close();
  return Response.json({ engines: engines.rows, gateResults: gate.rows });
}
