const { createClient } = require("@libsql/client");
const url = "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io";
const token = process.env.TURSO_AUTH_TOKEN || "";
const db = createClient({ url, authToken: token });

async function main() {
  console.log("=== ohlcv_daily last 5 dates ===");
  let r = await db.execute("SELECT trade_date, COUNT(*) n FROM ohlcv_daily GROUP BY trade_date ORDER BY trade_date DESC LIMIT 5");
  console.log(r.rows);
  console.log("=== ohlcv_daily Dec 29 count ===");
  r = await db.execute("SELECT COUNT(DISTINCT symbol) n FROM ohlcv_daily WHERE trade_date='2026-12-29'");
  console.log(r.rows);
  console.log("=== intraday_candles tables? ===");
  r = await db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%intraday%'");
  console.log(r.rows);
  console.log("=== intraday_candles last ts / count ===");
  r = await db.execute("SELECT COUNT(*) n, MIN(ts) mn, MAX(ts) mx FROM intraday_candles").catch(e=>({rows:[{err:e.message}]}));
  console.log(r.rows);
  console.log("=== intraday_candles today (2026-12-29) count ===");
  // ts for 2026-12-29 NPT 11:00 = ?
  const start = Math.floor(Date.parse("2026-12-29T00:00:00+05:45")/1000);
  const end = start + 86400;
  r = await db.execute({ sql: "SELECT COUNT(*) n, COUNT(DISTINCT symbol) syms FROM intraday_candles WHERE ts >= ? AND ts < ?", args: [start, end] });
  console.log(r.rows);
  console.log("=== symbols count ===");
  r = await db.execute("SELECT COUNT(*) n FROM symbols");
  console.log(r.rows);
  console.log("=== sample symbols ===");
  r = await db.execute("SELECT symbol, kind FROM symbols LIMIT 5");
  console.log(r.rows);
}
main().catch(e=>{console.error(e);process.exit(1);});
