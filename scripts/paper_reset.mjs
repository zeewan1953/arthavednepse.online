import { createClient } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

if (process.env.RESET_PAPER !== "true") {
  console.error("Refused: set RESET_PAPER=true to proceed.");
  process.exit(1);
}
const ROOT = path.resolve(".");
const backupDir = path.join(ROOT, "audit", "backup", "paper_" + new Date().toISOString().slice(0,10));
if (!fs.existsSync(backupDir)) { console.error("Backup dir missing:", backupDir); process.exit(1); }
const db = createClient({ url: "file:" + path.join(ROOT, "data", "darisir.db").replace(/\\/g, "/") });
const tables = ["paper_equity_snapshot","paper_holding","paper_order","paper_trade_history","paper_trading_account","trade_plan_ledger"];
await db.execute("BEGIN");
try {
  for (const t of tables) await db.execute(`DELETE FROM ${t}`);
  await db.execute("COMMIT");
  console.log("Wiped paper tables:", tables.join(", "));
} catch (e) {
  await db.execute("ROLLBACK");
  console.error("Rollback:", e);
  process.exit(1);
}
await db.close();
