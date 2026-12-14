import { createClient } from "@libsql/client";
import fs from "fs"; import path from "path";
const env = Object.fromEntries(fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/).map(l => l.split(/=(.*)/s)).filter(x => x[0]).map(([k, v]) => [k.trim(), (v || "").trim()]));
const db = createClient({ url: env.CHART_TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN });
async function rows(sql, args = []) { return (await db.execute({ sql, args })).rows; }
async function exec(sql, args = []) { const r = await db.execute({ sql, args }); return Number(r.rowsAffected ?? 0); }
const dry = process.argv.includes('--dry');
const cands = await rows(`SELECT symbol, COUNT(*) n FROM ohlcv_daily GROUP BY symbol HAVING SUM(CASE WHEN volume>0 THEN 1 ELSE 0 END)=0 AND SUM(CASE WHEN open=high AND high=low AND low=close THEN 1 ELSE 0 END)=COUNT(*) ORDER BY symbol`);
console.log(`all-flat zero-volume symbols: ${cands.length}`);
console.log(cands.map(x => `${x.symbol}:${x.n}`).join(", ").slice(0, 1200));
if (!dry) {
  for (const c of cands) {
    const d1 = await exec(`DELETE FROM ohlcv_daily WHERE symbol=?`, [c.symbol]);
    const d2 = await exec(`DELETE FROM stock_daily_ohlcv WHERE symbol=?`, [c.symbol]);
    console.log(`deleted ${c.symbol} ohlcv=${d1} stock=${d2}`);
  }
}
