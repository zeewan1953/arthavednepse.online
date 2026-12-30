import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";

// load .env.local
const env = readFileSync(".env.local", "utf8");
for (const line of env.split(/\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim();
}

const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;
if (!url) { console.error("no TURSO_DATABASE_URL"); process.exit(1); }

const db = createClient({ url, authToken: token });
const masterEmail = "master@mobile.arthavednepse.local";
const r1 = await db.execute({ sql: "DELETE FROM sessions WHERE userId IN (SELECT id FROM users WHERE email = ?)", args: [masterEmail] });
const r2 = await db.execute({ sql: "DELETE FROM users WHERE email = ?", args: [masterEmail] });
console.log("sessions deleted:", r1.rowsAffected);
console.log("users deleted:", r2.rowsAffected);
// also remove env hashes already removed from .env.local
process.exit(0);
