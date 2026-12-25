import { createClient } from "@libsql/client";
import fs from "node:fs";

// Load env from .env.local
const envText = fs.readFileSync("D:/nepse/Action_Nepse_Combined/.env.local", "utf-8");
const env = {};
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}

const chartDb = createClient({
  url: env.CHART_TURSO_DATABASE_URL,
  authToken: env.CHART_TURSO_AUTH_TOKEN,
});
const mainDb = createClient({
  url: env.TURSO_DATABASE_URL,
  authToken: env.TURSO_AUTH_TOKEN,
});

async function main() {
  // Ensure table exists on main
  await mainDb.execute(`CREATE TABLE IF NOT EXISTS stock_sector_mapping (
    symbol TEXT PRIMARY KEY,
    sector TEXT NOT NULL,
    sub_sector TEXT,
    source_vendor TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`);

  // Read symbols with sector from chart db
  const res = await chartDb.execute("SELECT symbol, sector FROM symbols WHERE sector IS NOT NULL");
  const rows = res.rows || [];
  console.log("chart symbols with sector:", rows.length);

  const now = Date.now();
  let done = 0;
  const batchSize = 50;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const stmts = batch.map((r) => ({
      sql: `INSERT INTO stock_sector_mapping (symbol, sector, source_vendor, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(symbol) DO UPDATE SET sector=excluded.sector, source_vendor=excluded.source_vendor, updated_at=excluded.updated_at`,
      args: [String(r.symbol), String(r.sector), "chart.db", now],
    }));
    await mainDb.batch(stmts, "write");
    done += batch.length;
  }
  console.log("upserted:", done);

  // verify
  const v = await mainDb.execute("SELECT COUNT(*) as c FROM stock_sector_mapping");
  console.log("main db mapping rows:", v.rows[0].c);
  await chartDb.close();
  await mainDb.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
