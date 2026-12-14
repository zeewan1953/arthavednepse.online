import { createClient } from "@libsql/client";
import fs from "fs"; import path from "path";
const env = Object.fromEntries(fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/).map(l => l.split(/=(.*)/s)).filter(x => x[0]).map(([k, v]) => [k.trim(), (v || "").trim()]));
const db = createClient({ url: env.CHART_TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN });
for (const sym of ['AVU','BSL']) {
  const before = await db.execute({sql:`SELECT COUNT(*) n FROM ohlcv_daily WHERE symbol=?`, args:[sym]});
  const del = await db.execute({sql:`DELETE FROM ohlcv_daily WHERE symbol=? AND open=high AND high=low AND low=close AND (volume IS NULL OR volume<=0)`, args:[sym]});
  const after = await db.execute({sql:`SELECT COUNT(*) n FROM ohlcv_daily WHERE symbol=?`, args:[sym]});
  console.log(sym, 'before', before.rows[0].n, 'deleted', del.rowsAffected, 'after', after.rows[0].n);
}
