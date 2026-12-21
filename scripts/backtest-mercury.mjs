// Realistic Mercury backtest on stored daily bars.
// Costs are applied on both sides: commission + slippage.
// Writes src/lib/mercury/validation.json for the Mercury page.
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { backtestMercury } from "../src/lib/mercury/strategy.ts";

const db = new Database(path.join(process.cwd(), "data", "chart.db"), { readonly: true });

const rows = db
  .prepare(
    `SELECT d.symbol, d.trade_date, d.open, d.high, d.low, d.close, d.volume, s.sector
     FROM ohlcv_daily d JOIN symbols s ON s.symbol = d.symbol
     WHERE s.kind = 'stock'
     ORDER BY d.symbol, d.trade_date`,
  )
  .all();

const grouped = new Map();
for (const r of rows) {
  let g = grouped.get(r.symbol);
  if (!g) {
    g = { symbol: String(r.symbol), sector: String(r.sector ?? "Unknown"), bars: [] };
    grouped.set(r.symbol, g);
  }
  g.bars.push({ date: String(r.trade_date), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: Number(r.volume ?? 0) });
}

const indexRows = db
  .prepare("SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol = 'NEPSE INDEX' ORDER BY trade_date")
  .all();
const indexBars = indexRows.map((r) => ({ date: String(r.trade_date), o: Number(r.open), h: Number(r.high), l: Number(r.low), c: Number(r.close), v: Number(r.volume ?? 0) }));
db.close();

if (grouped.size === 0 || indexBars.length < 300) {
  console.error("not enough stored history");
  process.exit(1);
}

const result = backtestMercury([...grouped.values()], indexBars);
console.log(JSON.stringify(result, null, 2));

const out = { rulesVersion: result.rulesVersion, generatedAt: new Date().toISOString(), holdout: result };
fs.writeFileSync(path.join(process.cwd(), "src", "lib", "mercury", "validation.json"), JSON.stringify(out, null, 2) + "\n");
