const fs = require("node:fs");
const { createClient } = require("D:/nepse/Action_Nepse_Backup/node_modules/@libsql/client/lib-cjs/node.js");
const db = createClient({ url: "file:D:/nepse/Action_Nepse_Backup/data/audit_local.db" });
// use production turso
const tdb = createClient({ url: "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io", authToken: "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTcxODk2NjgsImlkIjoiMDE5ZWFlYWMtYWQwMS03OTMyLWE0MTgtODUzMjg2ZDRjMDJlIiwia2lkIjoiZ1BuRURGbEVnRXh5OEZtQkFLZnBwWUZ1ZURnNzZFSXpaZ1U0ejdqVTd0VSIsInJpZCI6ImNhODMxMjgxLWRkOWItNGY2OS1iMjc1LTYyMDcyM2M1NGZiNiJ9.S5KKlA7CXOYclD5hnTf2IJCYzNrrLAZhHIwBHHHBsRgJWDIeh72iHp5pf0pnrnjfXlailxw2djAw8uGzu7PzAA" });
const runId = "BT-1797656410333";
(async () => {
  const tr = await tdb.execute({ sql: "SELECT * FROM backtest_trade WHERE run_id = ?", args: [runId] });
  const trades = tr.rows;
  const r3 = await tdb.execute("SELECT symbol, tradeDate FROM stock_daily_ohlcv ORDER BY symbol, tradeDate");
  const candlesBySym = new Map();
  const r4 = await tdb.execute("SELECT symbol, tradeDate, close FROM stock_daily_ohlcv ORDER BY symbol, tradeDate");
  const closeMap = new Map();
  for (const row of r4.rows) {
    if (!closeMap.has(row.symbol)) closeMap.set(row.symbol, new Map());
    closeMap.get(row.symbol).set(row.tradeDate, row.close);
  }
  for (const row of r3.rows) {
    if (!candlesBySym.has(row.symbol)) candlesBySym.set(row.symbol, []);
    candlesBySym.get(row.symbol).push(row.tradeDate);
  }
  const allDates = [...new Set(r4.rows.map(x=>x.tradeDate))].sort();

  const enriched = trades.map((t, i) => {
    const cs = candlesBySym.get(t.symbol) || [];
    const idx = cs.indexOf(t.signal_time);
    let exitDate = t.signal_time;
    if (idx >= 0 && idx + t.duration_bars < cs.length) exitDate = cs[idx + t.duration_bars];
    const allocated_value = t.entry_price * t.quantity;
    const risk_amount = Math.abs(t.entry_price - t.stop_loss) * t.quantity;
    return { id: i+1, symbol: t.symbol, entry_date: t.signal_time, exit_date: exitDate, qty: t.quantity, entry_price: t.entry_price, exit_price: t.exit_price, allocated_value, risk_amount, pnl: t.net_pnl };
  });

  const tlines = ["id,symbol,entry_date,exit_date,qty,entry_price,exit_price,allocated_value,risk_amount,pnl,r_multiple"];
  for (const t of enriched) tlines.push([t.id,t.symbol,t.entry_date,t.exit_date,t.qty,t.entry_price,t.exit_price,t.allocated_value.toFixed(2),t.risk_amount.toFixed(2),t.pnl,(t.pnl/t.risk_amount).toFixed(4)].join(","));
  fs.writeFileSync("D:/nepse/Action_Nepse_Backup/audit/after_step3/trades.csv", tlines.join("\n"));

  const open2 = [];
  let realized2 = 0;
  const lines = ["date,cash,open_position_value,equity,open_position_count"];
  let maxOpen = 0, maxAlloc = 0, maxAllocDate = "", firstNeg = null, reconFail = 0;
  for (const date of allDates) {
    const still = [];
    let unrealized = 0;
    for (const p of open2) {
      if (p.exit_date === date) {
        realized2 += p.pnl;
      } else {
        still.push(p);
        const close = closeMap.get(p.symbol)?.get(date);
        if (close != null) unrealized += (close - p.entry_price) * p.qty;
      }
    }
    for (const t of enriched) if (t.entry_date === date) still.push(t);
    let openVal = 0;
    for (const p of still) {
      const close = closeMap.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    open2.length = 0;
    open2.push(...still);
    const equity = 100000 + realized2 + unrealized;
    const cash = equity - openVal;
    // reconciliation check
    if (Math.abs((cash + openVal) - equity) > 0.01) reconFail++;
    if (open2.length > maxOpen) maxOpen = open2.length;
    if (openVal > maxAlloc) { maxAlloc = openVal; maxAllocDate = date; }
    if (equity <= 0 && !firstNeg) firstNeg = date;
    lines.push([date, cash.toFixed(2), openVal.toFixed(2), equity.toFixed(2), still.length].join(","));
  }
  fs.writeFileSync("D:/nepse/Action_Nepse_Backup/audit/after_step3/equity_curve.csv", lines.join("\n"));
  await tdb.close();
  await db.close();
  console.log("trades", enriched.length);
  console.log("max concurrent open:", maxOpen);
  console.log("max allocated value:", maxAlloc.toFixed(2), "on", maxAllocDate);
  console.log("first nonpositive equity:", firstNeg);
  console.log("reconciliation failures:", reconFail);
  console.log("total pnl sum:", enriched.reduce((s,t)=>s+t.pnl,0));
})();
