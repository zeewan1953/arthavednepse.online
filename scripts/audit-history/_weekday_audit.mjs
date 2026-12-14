import { createClient } from "@libsql/client";
import fs from "fs";
import path from "path";
const env = Object.fromEntries(fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/).map(l => l.split(/=(.*)/s)).filter(x => x[0]).map(([k, v]) => [k.trim(), (v || "").trim()]));
const db = createClient({ url: env.CHART_TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN });
async function rows(sql, args = []) { return (await db.execute({ sql, args })).rows; }
const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
for (const [table, dateCol] of [["ohlcv_daily", "trade_date"], ["stock_daily_ohlcv", "tradeDate"]]) {
  console.log("===", table);
  const r = await rows(`SELECT CASE WHEN ${dateCol} < '2026-04-06' THEN 'old(Sun-Thu era)' ELSE 'new(Mon-Fri era)' END era,
    CAST(strftime('%w', ${dateCol}) AS INT) dow, COUNT(*) n FROM ${table} GROUP BY era, dow ORDER BY era, dow`);
  for (const x of r) console.log(`${x.era} ${names[Number(x.dow)]}: ${x.n}`);
  const bad = await rows(`SELECT COUNT(*) n FROM ${table} WHERE
    ((${dateCol} < '2026-04-06' AND strftime('%w', ${dateCol}) IN ('5','6')) OR
     (${dateCol} >= '2026-04-06' AND strftime('%w', ${dateCol}) IN ('0','6')))` );
  console.log("closed-day rows under era rule:", bad[0].n);
  const recent = await rows(`SELECT ${dateCol} d, COUNT(*) n FROM ${table} WHERE ${dateCol} >= '2026-12-05' GROUP BY ${dateCol} ORDER BY ${dateCol} DESC LIMIT 12`);
  console.log("recent dates:", recent.map(x => `${x.d}(${names[new Date(x.d + "T12:00:00Z").getUTCDay()]}):${x.n}`).join(" "));
}
const src = await rows(`SELECT source, CAST(strftime('%w', trade_date) AS INT) dow, COUNT(*) n FROM ohlcv_daily GROUP BY source, dow ORDER BY source, dow`);
console.log("\nohlcv_daily by source x dow:");
for (const x of src) console.log(`${x.source} ${names[Number(x.dow)]}: ${x.n}`);
