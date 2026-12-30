const { createClient } = require("@libsql/client");
const db = createClient({ url: "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io", authToken: process.env.TURSO_AUTH_TOKEN || "" });

const rows = [
  // NEPSE spelling: add Dec 29 (has Dec 28 already)
  { symbol: "NEPSE", tradeDate: "2026-12-29", open: 2570.56, high: 2579.19, low: 2564.74, close: 2566.86, volume: 4437166, source: "sharehub-recovery" },
  // NEPSE INDEX spelling: backfill Dec 28 (copy from NEPSE Dec 28) and Dec 29
  { symbol: "NEPSE INDEX", tradeDate: "2026-12-28", open: 2571.9, high: 2576.67, low: 2546.46, close: 2576.29, volume: 14118758, source: "sharehub-recovery" },
  { symbol: "NEPSE INDEX", tradeDate: "2026-12-29", open: 2570.56, high: 2579.19, low: 2564.74, close: 2566.86, volume: 4437166, source: "sharehub-recovery" },
];

async function main() {
  for (const r of rows) {
    await db.execute({
      sql: `INSERT INTO ohlcv_daily (symbol, trade_date, open, high, low, close, prev_close, volume, turnover, trades, source, fetched_at, status)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(symbol, trade_date) DO UPDATE SET
              open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close,
              volume=excluded.volume, source=excluded.source, fetched_at=excluded.fetched_at, status=excluded.status
            WHERE excluded.fetched_at > ohlcv_daily.fetched_at`,
      args: [r.symbol, r.tradeDate, r.open, r.high, r.low, r.close, null, r.volume, null, null, r.source, new Date().toISOString(), "ok"],
    });
    console.log("upserted", r.symbol, r.tradeDate);
  }
  // verify
  const v = await db.execute("SELECT symbol, MAX(trade_date) d, COUNT(*) n FROM ohlcv_daily WHERE UPPER(symbol) IN ('NEPSE','NEPSE INDEX') GROUP BY symbol");
  console.log("after:", v.rows);
}
main().catch(e=>{console.error(e);process.exit(1);});