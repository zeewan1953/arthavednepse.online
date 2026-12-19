const { createClient } = require("D:/nepse/Action_Nepse_Backup/node_modules/@libsql/client/lib-cjs/node.js");
const tdb = createClient({ url: "libsql://nepali-bajar-zeewan1953.aws-ap-south-1.turso.io", authToken: "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTcxODk2NjgsImlkIjoiMDE5ZWFlYWMtYWQwMS03OTMyLWE0MTgtODUzMjg2ZDRjMDJlIiwia2lkIjoiZ1BuRURGbEVnRXh5OEZtQkFLZnBwWUZ1ZURnNzZFSXpaZ1U0ejdqVTd0VSIsInJpZCI6ImNhODMxMjgxLWRkOWItNGY2OS1iMjc1LTYyMDcyM2M1NGZiNiJ9.S5KKlA7CXOYclD5hnTf2IJCYzNrrLAZhHIwBHHHBsRgJWDIeh72iHp5pf0pnrnjfXlailxw2djAw8uGzu7PzAA" });
(async () => {
  const runId = "BT-1797656410333";
  const tr = await tdb.execute({ sql: "SELECT exit_reason, duration_bars FROM backtest_trade WHERE run_id = ?", args: [runId] });
  const groups = {};
  for (const r of tr.rows) {
    const k = r.exit_reason;
    if (!groups[k]) groups[k] = [];
    groups[k].push(r.duration_bars);
  }
  for (const k of Object.keys(groups)) {
    const arr = groups[k];
    const avg = arr.reduce((a,b)=>a+b,0)/arr.length;
    const mn = Math.min(...arr), mx = Math.max(...arr);
    console.log(k, "count", arr.length, "avg days", avg.toFixed(2), "min", mn, "max", mx);
  }
  await tdb.close();
})();
