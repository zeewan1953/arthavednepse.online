import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";
const env = readFileSync(".env.local", "utf8");
const url = env.match(/CHART_TURSO_DATABASE_URL=(.+)/)?.[1]?.trim();
const token = env.match(/CHART_TURSO_AUTH_TOKEN=(.+)/)?.[1]?.trim();
const c = createClient({ url, authToken: token });
await c.execute("DELETE FROM mercury_paper");
console.log("cleared mercury_paper");
c.close();
