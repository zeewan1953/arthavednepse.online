import { createClient } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(".");
const OUT = path.join(ROOT, "audit", "backup", "paper_" + new Date().toISOString().slice(0,10));
fs.mkdirSync(OUT, { recursive: true });
const db = createClient({ url: "file:" + path.join(ROOT, "data", "darisir.db").replace(/\\/g, "/") });

const tables = ["paper_trading_account","paper_order","paper_trade_history","paper_holding","paper_equity_snapshot","trade_plan_ledger"];

for (const t of tables) {
  const r = await db.execute(`SELECT * FROM ${t}`);
  const cols = r.columns ?? Object.keys(r.rows[0] ?? {});
  const header = cols.join(",");
  const lines = [header];
  for (const row of r.rows) {
    lines.push(cols.map((c) => {
      const v = row[c];
      if (v === null) return "";
      const s = String(v);
      return /[,"\n]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s;
    }).join(","));
  }
  fs.writeFileSync(path.join(OUT, t + ".csv"), lines.join("\n"));
  // SQL dump
  const sql = r.rows.map((row) => `INSERT INTO ${t} (${cols.join(",")}) VALUES (${cols.map((c) => {
    const v = row[c];
    if (v === null) return "NULL";
    if (typeof v === "number") return v;
    return "'" + String(v).replace(/'/g, "''") + "'";
  }).join(",")});`).join("\n");
  fs.writeFileSync(path.join(OUT, t + ".sql"), sql);
  console.log(t, r.rows.length, "rows");
}
// verify counts
for (const t of tables) {
  const r = await db.execute(`SELECT COUNT(*) c FROM ${t}`);
  const csvLines = fs.readFileSync(path.join(OUT, t + ".csv"), "utf8").split("\n").length - 1;
  console.log("verify", t, "db=", r.rows[0].c, "csv=", csvLines);
}
await db.close();
console.log("backup dir:", OUT);
