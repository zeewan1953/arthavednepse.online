import path from "node:path";
import fs from "node:fs";
// Load .env.local
const envPath = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
  }
}
import { createClient } from "@libsql/client";
const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;
const c = createClient(url ? { url, authToken: token } : { url: "file:" + path.join(process.cwd(), "data", "chart.db") });
for (const t of ["mercury_paper", "venus_paper"]) {
  try { await c.execute(`DELETE FROM ${t}`); console.log("cleared", t); }
  catch (e) { console.log("skip", t, e?.message); }
}
c.close();
// Remove the old scanner paper db file if present.
const f = path.join(process.cwd(), "data", "axion_scanner_paper.db");
if (fs.existsSync(f)) { fs.unlinkSync(f); console.log("removed", f); }
