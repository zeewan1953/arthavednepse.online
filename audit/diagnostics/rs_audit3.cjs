const { createClient } = require("@libsql/client");
const db = createClient({ url: "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io", authToken: process.env.TURSO_AUTH_TOKEN || "" });
async function main() {
  const r = await db.execute("SELECT symbol, MAX(trade_date) d FROM ohlcv_daily WHERE UPPER(symbol) LIKE '%NEPSE%' GROUP BY symbol");
  console.log("index spellings max dates:", r.rows);
  const r2 = await db.execute("SELECT trade_date, COUNT(*) n FROM ohlcv_daily WHERE trade_date IN ('2026-12-28','2026-12-29') GROUP BY trade_date");
  console.log("counts:", r2.rows);
}
main().catch(e=>{console.error(e);process.exit(1);});