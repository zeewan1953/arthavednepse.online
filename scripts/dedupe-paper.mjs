/**
 * Remove duplicate open paper trades: one pending BUY order and one open plan
 * per symbol. The oldest row is kept; later copies are cancelled/invalidated.
 * Usage: node scripts/dedupe-paper.mjs
 */
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

const env = {};
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const db = createClient({
  url: env.TURSO_DATABASE_URL ?? env.TURSO_URL,
  authToken: env.TURSO_AUTH_TOKEN ?? env.TURSO_TOKEN,
});

const before = await db.execute(`SELECT symbol, side, COUNT(*) n FROM paper_order WHERE status='PENDING' GROUP BY symbol, side`);
console.log("pending before:", before.rows.map((r) => `${r.symbol} ${r.side} x${r.n}`).join(", ") || "none");

const cancelled = await db.execute(`
  UPDATE paper_order SET status='CANCELLED'
  WHERE status='PENDING' AND id NOT IN (
    SELECT MIN(id) FROM paper_order WHERE status='PENDING' GROUP BY symbol, side
  )`);
console.log("duplicate orders cancelled:", cancelled.rowsAffected);

const plans = await db.execute(`
  UPDATE paper_trade_plan SET lifecycle_status='INVALIDATED', updated_at=?
  WHERE lifecycle_status NOT IN ('CLOSED','EXPIRED','STOP_LOSS_HIT','INVALIDATED')
    AND trade_uid NOT IN (
      SELECT trade_uid FROM paper_trade_plan
      WHERE lifecycle_status NOT IN ('CLOSED','EXPIRED','STOP_LOSS_HIT','INVALIDATED')
      GROUP BY symbol HAVING MIN(created_at)
    )`, [Date.now()]).catch((e) => ({ rowsAffected: 0, err: String(e) }));
console.log("duplicate plans invalidated:", plans.rowsAffected ?? plans.err);

const after = await db.execute(`SELECT symbol, side, COUNT(*) n FROM paper_order WHERE status='PENDING' GROUP BY symbol, side`);
console.log("pending after:", after.rows.map((r) => `${r.symbol} ${r.side} x${r.n}`).join(", ") || "none");
