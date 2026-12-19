const fs = require("node:fs");
const { createClient } = require("D:/nepse/Action_Nepse_Backup/node_modules/@libsql/client/lib-cjs/node.js");
const info = { runId: "BT-1797651300002" };
const db = createClient({ url: "file:D:/nepse/Action_Nepse_Backup/data/audit_local.db" });
(async () => {
  const tr = await db.execute({ sql: "SELECT * FROM backtest_trade WHERE run_id = ?", args: [info.runId] });
  const trades = tr.rows;
  // candles
  const r2 = await db.execute("SELECT symbol, tradeDate, close FROM stock_daily_ohlcv ORDER BY symbol, tradeDate");
  const closeMap = new Map();
  const candlesBySym = new Map();
  const r3 = await db.execute("SELECT symbol, tradeDate, open, high, low, close, volume FROM stock_daily_ohlcv ORDER BY symbol, tradeDate");
  for (const row of r3.rows) {
    if (!candlesBySym.has(row.symbol)) candlesBySym.set(row.symbol, []);
    candlesBySym.get(row.symbol).push(row);
  }
  for (const row of r2.rows) {
    if (!closeMap.has(row.symbol)) closeMap.set(row.symbol, new Map());
    closeMap.get(row.symbol).set(row.tradeDate, row.close);
  }
  const allDates = [...new Set(r2.rows.map(x=>x.tradeDate))].sort();

  const enriched = trades.map((t, i) => {
    const cs = candlesBySym.get(t.symbol) || [];
    const idx = cs.findIndex(c => c.tradeDate === t.signal_time);
    let exitDate = t.signal_time;
    if (idx >= 0 && idx + t.duration_bars < cs.length) exitDate = cs[idx + t.duration_bars].tradeDate;
    const allocated_value = t.entry_price * t.quantity;
    const risk_amount = Math.abs(t.entry_price - t.stop_loss) * t.quantity;
    return { id: i+1, symbol: t.symbol, entry_date: t.signal_time, exit_date: exitDate, qty: t.quantity, entry_price: t.entry_price, exit_price: t.exit_price, allocated_value, risk_amount, pnl: t.net_pnl, stopLoss: t.stop_loss };
  });

  const tlines = ["id,symbol,entry_date,exit_date,qty,entry_price,exit_price,allocated_value,risk_amount,pnl"];
  for (const t of enriched) tlines.push([t.id,t.symbol,t.entry_date,t.exit_date,t.qty,t.entry_price,t.exit_price,t.allocated_value.toFixed(2),t.risk_amount.toFixed(2),t.pnl].join(","));
  fs.writeFileSync("D:/nepse/Action_Nepse_Backup/audit/diagnostics/trades.csv", tlines.join("\n"));

  const open2 = [];
  let realized2 = 0;
  const lines = ["date,cash,open_position_value,equity,open_position_count"];
  for (const date of allDates) {
    const still = [];
    let unrealized = 0;
    for (const t of open2) {
      if (t.exit_date === date) {
        realized2 += t.pnl;
      } else {
        still.push(t);
        const close = closeMap.get(t.symbol)?.get(date);
        if (close != null) unrealized += (close - t.entry_price) * t.qty;
      }
    }
    for (const t of enriched) if (t.entry_date === date) still.push(t);
    let openVal = 0;
    for (const t of still) {
      const close = closeMap.get(t.symbol)?.get(date);
      if (close != null) openVal += close * t.qty;
    }
    open2.length = 0;
    open2.push(...still);
    const equity = 100000 + realized2 + unrealized;
    const cash = equity - openVal;
    lines.push([date, cash.toFixed(2), openVal.toFixed(2), equity.toFixed(2), still.length].join(","));
  }
  fs.writeFileSync("D:/nepse/Action_Nepse_Backup/audit/diagnostics/equity_curve.csv", lines.join("\n"));
  await db.close();
  // summary
  const neg = lines.slice(1).find(l => parseFloat(l.split(",")[3]) <= 0);
  console.log("first nonpositive equity row:", neg);
  console.log("total pnl sum:", enriched.reduce((s,t)=>s+t.pnl,0));
  // max concurrent
  let maxOpen = 0, maxAlloc = 0, maxAllocDate = "";
  for (const l of lines.slice(1)) {
    const p = l.split(",");
    const cnt = parseInt(p[4]); const alloc = parseFloat(p[2]);
    if (cnt > maxOpen) maxOpen = cnt;
    if (alloc > maxAlloc) { maxAlloc = alloc; maxAllocDate = p[0]; }
  }
  console.log("max concurrent open:", maxOpen);
  console.log("max allocated value:", maxAlloc, "on", maxAllocDate);
  // trades after first negative date
  const firstNegDate = neg ? neg.split(",")[0] : null;
  const after = enriched.filter(t => firstNegDate && t.entry_date > firstNegDate).length;
  console.log("trades opened after first negative equity date:", after);
})();
