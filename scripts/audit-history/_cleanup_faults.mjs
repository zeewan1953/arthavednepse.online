import { createClient } from "@libsql/client";
import fs from "fs";
import path from "path";
const env = Object.fromEntries(fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/).map(l => l.split(/=(.*)/s)).filter(x => x[0]).map(([k, v]) => [k.trim(), (v || "").trim()]));
const db = createClient({ url: env.CHART_TURSO_DATABASE_URL, authToken: env.CHART_TURSO_AUTH_TOKEN });
async function rows(sql, args = []) { return (await db.execute({ sql, args })).rows; }
async function exec(sql, args = []) { const r = await db.execute({ sql, args }); return Number(r.rowsAffected ?? 0); }
async function retry(fn, label, tries = 5) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try { return await fn(); } catch (e) { last = e; console.log(`retry ${i} ${label}: ${e.message}`); await new Promise(r => setTimeout(r, 1200 * i)); }
  }
  throw last;
}
// Era rule SQL fragments: closed days only (Sat always; Fri old era except 2022-05..09; Sun new era)
function closedWhere(col) {
  return `(
    strftime('%w', ${col}) = '6'
    OR (${col} < '2026-04-06' AND strftime('%w', ${col}) = '5' AND NOT (${col} >= '2022-05-01' AND ${col} <= '2022-09-30'))
    OR (${col} >= '2026-04-06' AND strftime('%w', ${col}) = '0')
    OR ${col} > date('now')
    OR close_price_bad
  )`;
}
async function clean(table, dateCol) {
  const badClose = table === 'ohlcv_daily' ? `(close IS NULL OR close <= 0 OR open IS NULL OR high IS NULL OR low IS NULL OR high < low OR open <= 0)` : `(close IS NULL OR close <= 0 OR open IS NULL OR high IS NULL OR low IS NULL OR high < low OR open <= 0)`;
  const where = closedWhere(dateCol).replace('close_price_bad', badClose);
  const before = (await rows(`SELECT COUNT(*) n FROM ${table}`))[0].n;
  const doomed = (await rows(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`))[0].n;
  console.log(`${table}: before=${before} closed/bad=${doomed}`);
  const deleted = await retry(() => exec(`DELETE FROM ${table} WHERE ${where}`), `delete ${table}`);
  const after = (await rows(`SELECT COUNT(*) n FROM ${table}`))[0].n;
  console.log(`${table}: deleted reported=${deleted} after=${after}`);
  // sanity examples gone?
  const ex = await rows(`SELECT symbol, ${dateCol} d FROM ${table} WHERE ${where} LIMIT 5`);
  console.log(`${table}: remaining bad examples:`, JSON.stringify(ex));
}
await clean('ohlcv_daily', 'trade_date');
await clean('stock_daily_ohlcv', 'tradeDate');
// AVU/BSL flat rows: check first, do not delete blindly. Report only.
for (const sym of ['AVU', 'BSL']) {
  const r = await rows(`SELECT COUNT(*) n, MIN(trade_date) mn, MAX(trade_date) mx, SUM(CASE WHEN open=high AND high=low AND low=close THEN 1 ELSE 0 END) flat, SUM(CASE WHEN volume>0 THEN 1 ELSE 0 END) vol FROM ohlcv_daily WHERE symbol=?`, [sym]);
  console.log(sym, JSON.stringify(r[0]));
  const sample = await rows(`SELECT trade_date, open, high, low, close, volume, source FROM ohlcv_daily WHERE symbol=? ORDER BY trade_date LIMIT 3`, [sym]);
  console.log(sym, 'first rows', JSON.stringify(sample));
}
const dates = await rows(`SELECT tradeDate d, COUNT(*) n FROM stock_daily_ohlcv WHERE tradeDate >= '2026-12-05' GROUP BY tradeDate ORDER BY tradeDate DESC LIMIT 6`);
console.log('stock recent dates now:', dates.map(x => `${x.d}:${x.n}`).join(' '));
console.log(JSON.stringify({ done: true }));
