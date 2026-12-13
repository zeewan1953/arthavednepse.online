// Copy verified corporate actions (bonus / cash dividends with book closures)
// from data/historical_market.db into data/chart.db so the app can adjust
// prices without an external feed. Uses the chart DB's existing schema.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const histPath = path.join(root, "data", "historical_market.db");
const chartPath = path.join(root, "data", "chart.db");
if (!fs.existsSync(histPath)) {
  console.error("missing", histPath);
  process.exit(1);
}

const hist = new Database(histPath, { readonly: true });
const chart = new Database(chartPath);
chart.pragma("journal_mode = WAL");

const rows = hist
  .prepare(
    `SELECT symbol, bonus, cash, book_closure_date, source
     FROM corporate_actions
     WHERE book_closure_date IS NOT NULL AND book_closure_date != ''
     ORDER BY symbol, book_closure_date`,
  )
  .all();
hist.close();

const stmt = chart.prepare(
  `INSERT INTO corporate_actions
     (symbol, ex_date, action, ratio_pct, right_price, cash_per_share, factor, factor_basis, source, fetched_at)
   VALUES (?, ?, ?, ?, NULL, ?, ?, 'formula', ?, ?)
   ON CONFLICT(symbol, ex_date, action) DO UPDATE SET
     ratio_pct = excluded.ratio_pct,
     cash_per_share = excluded.cash_per_share,
     factor = excluded.factor,
     source = excluded.source,
     fetched_at = excluded.fetched_at`,
);

const now = new Date().toISOString();
let written = 0;
const tx = chart.transaction((list) => {
  for (const r of list) {
    const bonus = Number(r.bonus ?? 0);
    const cash = Number(r.cash ?? 0);
    const exDate = String(r.book_closure_date).slice(0, 10);
    if (bonus > 0) {
      // ShareHub already returns cash in Rs per share (e.g. 10.8). Do NOT
      // multiply by 100: that inflated every cash dividend 100x and made the
      // adjustment guard reject all cash events.
      stmt.run(r.symbol, exDate, "bonus", bonus, cash > 0 ? cash : null, 1 / (1 + bonus / 100), "merolagani:" + (r.source ?? ""), now);
      written++;
    }
    if (cash > 0) {
      // Cash factor depends on the close before the ex-date; stored at read time.
      stmt.run(r.symbol, exDate, "cash_dividend", null, cash, 1, "merolagani:" + (r.source ?? ""), now);
      written++;
    }
  }
  return written;
});
const total = tx(rows);
const stats = chart.prepare("SELECT COUNT(DISTINCT symbol) s, COUNT(*) n FROM corporate_actions").get();
console.log(JSON.stringify({ written: total, ...stats }));
chart.close();
