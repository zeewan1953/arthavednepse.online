const { createClient } = require("@libsql/client");
const db = createClient({ url: "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io", authToken: process.env.TURSO_AUTH_TOKEN || "" });
async function main() {
  for (const sym of ["NEPSE","NEPSE INDEX"]) {
    const r = await db.execute({ sql: "SELECT trade_date, open, high, low, close, volume, source FROM ohlcv_daily WHERE symbol=? AND trade_date IN ('2026-12-23','2026-12-24','2026-12-28','2026-12-29') ORDER BY trade_date", args: [sym] });
    console.log(sym, r.rows);
  }
  // stocks missing dec28?
  const r2 = await db.execute("SELECT COUNT(DISTINCT symbol) n FROM ohlcv_daily WHERE trade_date='2026-12-28'");
  console.log("distinct symbols on 2026-12-28:", r2.rows);
  const r3 = await db.execute("SELECT COUNT(DISTINCT symbol) n FROM ohlcv_daily WHERE trade_date='2026-12-24'");
  console.log("distinct symbols on 2026-12-24:", r3.rows);
}
main().catch(e=>{console.error(e);process.exit(1);});
