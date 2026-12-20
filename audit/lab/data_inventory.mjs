// Read-only inventory for the AXION MTF audit. Run: node audit/lab/data_inventory.mjs
import { createClient } from "@libsql/client";
import path from "node:path";
import fs from "node:fs";

const ROOT = path.resolve(".");
const url = (n) => `file:${path.join(ROOT, "data", n).replace(/\\/g, "/")}`;

async function tables(db) {
  const r = await db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  return r.rows.map((x) => String(x.name));
}
async function cols(db, t) {
  const r = await db.execute(`PRAGMA table_info(${t})`);
  return r.rows.map((x) => String(x.name));
}
async function one(db, sql, args = []) {
  const r = await db.execute({ sql, args });
  return r.rows[0] ?? {};
}

const out = { generatedAt: new Date().toISOString(), darisir: {}, chart: {}, historical: {} };

// ---- darisir.db ----
{
  const db = createClient({ url: url("darisir.db") });
  const ts = await tables(db);
  out.darisir.tables = ts;
  for (const t of ts) {
    const c = await cols(db, t);
    const info = { columns: c };
    try {
      const cnt = await one(db, `SELECT COUNT(*) n FROM ${t}`);
      info.rows = Number(cnt.n);
      const dateCol = c.find((x) => /date|time|timestamp/i.test(x));
      if (dateCol) {
        const r = await one(db, `SELECT MIN(${dateCol}) a, MAX(${dateCol}) b, COUNT(DISTINCT ${dateCol}) d FROM ${t}`);
        info.minDate = String(r.a); info.maxDate = String(r.b); info.distinctDates = Number(r.d);
      }
      const symCol = c.find((x) => /symbol|ticker|scrip/i.test(x));
      if (symCol) {
        const r = await one(db, `SELECT COUNT(DISTINCT ${symCol}) s FROM ${t}`);
        info.symbols = Number(r.s);
      }
    } catch (e) { info.error = String(e); }
    out.darisir[t] = info;
  }
  await db.close();
}

// ---- chart.db ----
{
  const db = createClient({ url: url("chart.db") });
  const ts = await tables(db);
  out.chart.tables = ts;
  for (const t of ts) {
    const c = await cols(db, t);
    const info = { columns: c };
    try {
      const cnt = await one(db, `SELECT COUNT(*) n FROM ${t}`);
      info.rows = Number(cnt.n);
      if (c.includes("trade_date")) {
        const r = await one(db, `SELECT MIN(trade_date) a, MAX(trade_date) b FROM ${t}`);
        info.minDate = String(r.a); info.maxDate = String(r.b);
      }
      if (c.includes("symbol")) {
        const r = await one(db, `SELECT COUNT(DISTINCT symbol) s FROM ${t}`);
        info.symbols = Number(r.s);
      }
    } catch (e) { info.error = String(e); }
    out.chart[t] = info;
  }
  // per-symbol daily year span for equity symbols
  try {
    const r = await db.execute(`SELECT symbol, COUNT(*) n, MIN(trade_date) a, MAX(trade_date) b
      FROM ohlcv_daily GROUP BY symbol`);
    const spans = r.rows.map((x) => ({
      symbol: String(x.symbol), n: Number(x.n), from: String(x.a), to: String(x.b),
      years: Number(((new Date(String(x.b)).getTime() - new Date(String(x.a)).getTime()) / 31557600000).toFixed(2)),
    }));
    const hist = {};
    for (const s of spans) { const k = s.years >= 5 ? ">=5y" : s.years >= 2 ? "2-5y" : s.years >= 1 ? "1-2y" : "<1y"; hist[k] = (hist[k] ?? 0) + 1; }
    out.chart.spanDistribution = hist;
    out.chart.spanSample = spans.sort((a, b) => b.n - a.n).slice(0, 5);
  } catch (e) { out.chart.spanError = String(e); }
  await db.close();
}

// ---- historical_market.db ----
{
  const db = createClient({ url: url("historical_market.db") });
  const ts = await tables(db);
  out.historical.tables = ts;
  for (const t of ts) {
    const c = await cols(db, t);
    const info = { columns: c };
    try {
      const cnt = await one(db, `SELECT COUNT(*) n FROM ${t}`);
      info.rows = Number(cnt.n);
    } catch {}
    out.historical[t] = info;
  }
  await db.close();
}

fs.writeFileSync(path.join(ROOT, "audit/lab/data_inventory.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2).slice(0, 8000));
