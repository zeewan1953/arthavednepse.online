const { createClient } = require("D:/nepse/Action_Nepse_Backup/node_modules/@libsql/client/lib-cjs/node.js");
const tdb = createClient({ url: "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io", authToken: "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTcxODk2NjgsImlkIjoiMDE5ZWFlYWMtYWQwMS03OTMyLWE0MTgtODUzMjg2ZDRjMDJlIiwia2lkIjoiZ1BuRURGbEVnRXh5OEZtQkFLZnBwWUZ1ZURnNzZFSXpaZ1U0ejdqVTd0VSIsInJpZCI6ImNhODMxMjgxLWRkOWItNGY2OS1iMjc1LTYyMDcyM2M1NGZiNiJ9.S5KKlA7CXOYclD5hnTf2IJCYzNrrLAZhHIwBHHHBsRgJWDIeh72iHp5pf0pnrnjfXlailxw2djAw8uGzu7PzAA" });
(async () => {
  const runId = "BT-1797656410333";
  const tr = await tdb.execute({ sql: "SELECT * FROM backtest_trade WHERE run_id = ?", args: [runId] });
  const trades = tr.rows;
  // exit reasons
  const reasons = {};
  for (const t of trades) reasons[t.exit_reason] = (reasons[t.exit_reason]||0)+1;
  console.log("exit reasons:", JSON.stringify(reasons));
  // R-multiples
  const Rs = trades.map(t => t.net_pnl / Math.max(0.0001, Math.abs(t.entry_price - t.stop_loss)*t.quantity));
  const avgR = Rs.reduce((a,b)=>a+b,0)/Rs.length;
  const wins = trades.filter(t=>t.net_pnl>0);
  const losses = trades.filter(t=>t.net_pnl<0);
  const avgWinR = wins.reduce((s,t)=>s + t.net_pnl/Math.max(0.0001,Math.abs(t.entry_price-t.stop_loss)*t.quantity),0)/wins.length;
  const avgLossR = losses.reduce((s,t)=>s + t.net_pnl/Math.max(0.0001,Math.abs(t.entry_price-t.stop_loss)*t.quantity),0)/losses.length;
  console.log("avg R:", avgR.toFixed(4));
  console.log("avg win R:", avgWinR.toFixed(4));
  console.log("avg loss R:", avgLossR.toFixed(4));
  console.log("win rate:", (wins.length/trades.length*100).toFixed(2));
  console.log("expectancy R:", ( (wins.length/trades.length)*avgWinR + (losses.length/trades.length)*avgLossR ).toFixed(4));
  await tdb.close();
})();
