import path from "node:path";
import fs from "node:fs";
const envPath = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
  }
}
const url = process.env.CHART_TURSO_DATABASE_URL || process.env.CHART_DATABASE_URL;
const token = process.env.CHART_TURSO_AUTH_TOKEN;
let client;
if (url && /^libsql:\/\//.test(url) && token) {
  const { createClient } = await import("@libsql/client");
  client = createClient({ url, authToken: token });
} else {
  const Database = (await import("better-sqlite3")).default;
  const db = new Database(path.join(process.cwd(), "data", "chart.db"));
  client = { execute: async ({ sql }) => { db.exec(sql); return { rows: [] }; } };
}
const stmts = [
  "CREATE INDEX IF NOT EXISTS idx_ohlcv_symbol_date ON ohlcv_daily(symbol, trade_date)",
  "CREATE INDEX IF NOT EXISTS idx_ohlcv_date ON ohlcv_daily(trade_date)",
  "CREATE INDEX IF NOT EXISTS idx_symbols_kind_listed ON symbols(kind, listed)",
  "CREATE INDEX IF NOT EXISTS idx_ohlcv_symbol ON ohlcv_daily(symbol)",
];
for (const s of stmts) {
  try { await client.execute({ sql: s, args: [] }); console.log("ok", s); }
  catch (e) { console.log("skip", s, e?.message); }
}
if (client.close) client.close();
