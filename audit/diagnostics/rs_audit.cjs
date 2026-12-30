const { createClient } = require("@libsql/client");
const url = "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io";
const token = process.env.TURSO_AUTH_TOKEN || "";
const db = createClient({ url, authToken: token });

async function main() {
  console.log("=== MAX trade_date overall ===");
  let r = await db.execute("SELECT MAX(trade_date) d, COUNT(*) n FROM ohlcv_daily");
  console.log(r.rows);

  console.log("=== NEPSE index spellings ===");
  r = await db.execute("SELECT symbol, COUNT(*) bars, MIN(trade_date) first, MAX(trade_date) last FROM ohlcv_daily WHERE UPPER(symbol) IN ('NEPSE','NEPSE INDEX') GROUP BY symbol");
  console.log(r.rows);

  console.log("=== distinct trade_dates last 10 ===");
  r = await db.execute("SELECT trade_date, COUNT(*) n FROM ohlcv_daily GROUP BY trade_date ORDER BY trade_date DESC LIMIT 10");
  console.log(r.rows);

  console.log("=== stock count ===");
  r = await db.execute("SELECT COUNT(*) n FROM symbols WHERE kind='stock' AND listed IN (1,TRUE)");
  console.log(r.rows);

  console.log("=== stocks with bars on last index date? sample ===");
  r = await db.execute("SELECT COUNT(DISTINCT symbol) n FROM ohlcv_daily WHERE trade_date = (SELECT MAX(trade_date) FROM ohlcv_daily WHERE UPPER(symbol) IN ('NEPSE','NEPSE INDEX'))");
  console.log("distinct symbols on latest date:", r.rows);

  // check a stock bar max date
  r = await db.execute("SELECT symbol, MAX(trade_date) d, COUNT(*) n FROM ohlcv_daily WHERE symbol NOT LIKE '%INDEX%' GROUP BY symbol ORDER BY d DESC LIMIT 5");
  console.log("top stock by date:", r.rows);
}
main().catch(e=>{console.error(e);process.exit(1);});