import { createClient } from "@libsql/client";
import fs from "fs";
import path from "path";
const env = Object.fromEntries(fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/).map(l => l.split(/=(.*)/s)).filter(x => x[0]).map(([k, v]) => [k.trim(), (v || "").trim()]));
const db = createClient({ url: env.CHART_TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN });
const fri = await db.execute(`SELECT trade_date d, COUNT(*) n FROM ohlcv_daily WHERE strftime('%w',trade_date)='5' AND trade_date < '2026-04-06' GROUP BY trade_date ORDER BY n DESC LIMIT 15`);
console.log("top old-Friday dates:", fri.rows.map(r => `${r.d}:${r.n}`).join(" "));
const ex = fri.rows[0]?.d;
if (ex) {
  const r = await db.execute({ sql: `SELECT symbol, trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol IN (SELECT symbol FROM ohlcv_daily WHERE trade_date=? LIMIT 3) AND trade_date BETWEEN date(?,'-3 day') AND date(?,'+3 day') ORDER BY symbol, trade_date`, args: [ex, ex, ex] });
  for (const x of r.rows) console.log(x.symbol, x.trade_date, "dow" + new Date(x.trade_date + "T12:00:00Z").getUTCDay(), x.open, x.close, x.volume);
}
const sat = await db.execute(`SELECT trade_date d, COUNT(*) n FROM ohlcv_daily WHERE strftime('%w',trade_date)='6' GROUP BY trade_date ORDER BY n DESC LIMIT 10`);
console.log("Saturday dates:", sat.rows.map(r => `${r.d}:${r.n}`).join(" "));
const friNew = await db.execute(`SELECT trade_date d, COUNT(*) n FROM ohlcv_daily WHERE strftime('%w',trade_date)='5' AND trade_date >= '2026-04-06' GROUP BY trade_date ORDER BY trade_date DESC LIMIT 6`);
console.log("new-Friday dates:", friNew.rows.map(r => `${r.d}:${r.n}`).join(" "));
