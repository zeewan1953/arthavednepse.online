import { NextRequest } from "next/server";
import { createClient } from "@libsql/client";
import path from "node:path";
import fs from "node:fs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const d = createClient({ url: "file:" + path.join(process.cwd(), "data", "darisir.db").replace(/\\/g, "/") });
  const runs = await d.execute("SELECT * FROM research_runs ORDER BY created_at DESC LIMIT 50");
  await d.close();
  let md = "";
  try { md = fs.readFileSync(path.join(process.cwd(), "audit", "HYPOTHESES_RESULTS_2026-12-20.md"), "utf8"); } catch {}
  return Response.json({ runs: runs.rows, report: md });
}
