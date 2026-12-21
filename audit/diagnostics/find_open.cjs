const fs = require("node:fs");
const { createClient } = require("D:/nepse/Action_Nepse_Backup/node_modules/@libsql/client/lib-cjs/node.js");
const db = createClient({ url: "file:D:/nepse/Action_Nepse_Backup/data/audit_local.db" });
(async () => {
  const runId = "BT-1797651300002";
  const tr = await db.execute({ sql: "SELECT * FROM backtest_trade WHERE run_id = ?", args: [runId] });
  const trades = tr.rows;
  const r3 = await db.execute("SELECT symbol, tradeDate FROM stock_daily_ohlcv ORDER BY symbol, tradeDate");
  const candlesBySym = new Map();
  // need all candles with dates
  const r4 = await db.execute("SELECT symbol, tradeDate FROM stock_daily_ohlcv ORDER BY symbol, tradeDate");
  for (const row of r4.rows) {
    if (!candlesBySym.has(row.symbol)) candlesBySym.set(row.symbol, []);
    candlesBySym.get(row.symbol).push(row.tradeDate);
  }
  const enriched = trades.map((t, i) => {
    const cs = candlesBySym.get(t.symbol) || [];
    const idx = cs.indexOf(t.signal_time);
    let exitDate = t.signal_time;
    if (idx >= 0 && idx + t.duration_bars < cs.length) exitDate = cs[idx + t.duration_bars];
    return { id: i+1, symbol: t.symbol, entry: t.signal_time, exit: exitDate, qty: t.quantity, pnl: t.net_pnl };
  });
  const openOn = enriched.filter(t => t.entry <= "2026-10-02" && t.exit >= "2026-10-02");
  console.log("open on 2026-10-02:", openOn.map(t => t.id + " " + t.symbol).join(", "));
  await db.close();
})();
