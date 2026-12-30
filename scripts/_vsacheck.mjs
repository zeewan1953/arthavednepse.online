import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";
const env = readFileSync(".env.local", "utf8");
for (const line of env.split(/\n/)) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }
const db = createClient({ url: process.env.CHART_TURSO_DATABASE_URL, authToken: process.env.CHART_TURSO_AUTH_TOKEN });
// total listed stocks in symbols
const r = await db.execute({ sql: "SELECT COUNT(*) c FROM symbols WHERE kind='stock' AND (listed=1 OR listed=TRUE)", args: [] });
console.log("Total listed stocks in symbols table:", r.rows[0].c);
// stocks with at least 5 daily bars
const r2 = await db.execute({ sql: "SELECT s.symbol FROM symbols s WHERE s.kind='stock' AND (s.listed=1 OR s.listed=TRUE) AND (SELECT COUNT(*) FROM ohlcv_daily d WHERE d.symbol=s.symbol) >= 5", args: [] });
console.log("Stocks with >=5 daily bars:", r2.rows.length);
// stocks with 0 bars
const r3 = await db.execute({ sql: "SELECT COUNT(*) c FROM symbols s WHERE s.kind='stock' AND (s.listed=1 OR s.listed=TRUE) AND NOT EXISTS (SELECT 1 FROM ohlcv_daily d WHERE d.symbol=s.symbol)", args: [] });
console.log("Stocks with 0 daily bars:", r3.rows[0].c);
