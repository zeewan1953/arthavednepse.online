// Read-only: can 1m bars for 2026-08-26..2026-11-18 be back-filled from existing DBs?
import { createClient } from "@libsql/client";
import path from "node:path";

const ROOT = path.resolve(".");
const dbs = ["darisir.db", "broker_history.db", "historical_market.db", "chart.db"];
const out = [];
for (const name of dbs) {
  const db = createClient({ url: `file:${path.join(ROOT, "data", name).replace(/\\/g, "/")}` });
  const ts = await db.execute("SELECT name FROM sqlite_master WHERE type='table'");
  const tables = ts.rows.map((r) => String(r.name));
  for (const t of tables) {
    const c = await db.execute(`PRAGMA table_info(${t})`);
    const cols = c.rows.map((x) => String(x.name));
    const dateCol = cols.find((x) => /^(trade_date|tradeDate|date|ts|timestamp)$/i.test(x));
    const symCol = cols.find((x) => /symbol|ticker/i.test(x));
    if (!dateCol || !symCol) continue;
    try {
      const q = await db.execute({
        sql: `SELECT COUNT(*) n, COUNT(DISTINCT ${symCol}) s, MIN(${dateCol}) a, MAX(${dateCol}) b FROM ${t} WHERE ${dateCol} >= ? AND ${dateCol} <= ?`,
        args: ["2026-08-26", "2026-11-18"],
      });
      const r = q.rows[0];
      if (Number(r.n) > 0) out.push({ db: name, table: t, dateCol, rows: Number(r.n), symbols: Number(r.s), min: String(r.a), max: String(r.b) });
    } catch {
      // numeric timestamp column: try epoch seconds range
      try {
        const a = Math.floor(new Date("2026-08-26T00:00:00Z").getTime() / 1000);
        const b = Math.floor(new Date("2026-11-19T00:00:00Z").getTime() / 1000);
        const q = await db.execute({
          sql: `SELECT COUNT(*) n, COUNT(DISTINCT ${symCol}) s, MIN(${dateCol}) a, MAX(${dateCol}) b FROM ${t} WHERE ${dateCol} >= ? AND ${dateCol} <= ?`,
          args: [a, b],
        });
        const r = q.rows[0];
        if (Number(r.n) > 0) out.push({ db: name, table: t, dateCol, rows: Number(r.n), symbols: Number(r.s), min: String(r.a), max: String(r.b), numeric: true });
      } catch {}
    }
  }
  await db.close();
}
console.log(JSON.stringify({ gap: ["2026-08-26", "2026-11-18"], sources: out }, null, 2));
