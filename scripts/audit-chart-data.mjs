import Database from "better-sqlite3";
const NPT = 20700;
const day = (ts) => new Date((ts + NPT) * 1000).toISOString().slice(0, 10);
const dow = (ts) => new Date((ts + NPT) * 1000).getUTCDay();
const mins = (ts) => { const d = new Date((ts + NPT) * 1000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
function auditDb(file, table, tsCol, opts = {}) {
  console.log("\n==", file, table);
  let db; try { db = new Database(file, { readonly: true }); } catch (e) { console.log(" open fail:", e.message); return; }
  const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
  if (!t) { console.log(" no table"); db.close(); return; }
  const cols = db.pragma(`table_info(${table})`).map(c => c.name);
  console.log(" cols:", cols.join(","));
  const n = db.prepare(`SELECT count(*) n FROM ${table}`).get().n;
  console.log(" rows:", n);
  if (opts.symbolCol) {
    console.log(" symbols:", db.prepare(`SELECT count(DISTINCT ${opts.symbolCol}) s FROM ${table}`).get().s);
  }
  if (tsCol && cols.includes(tsCol)) {
    const r = db.prepare(`SELECT min(${tsCol}) mn, max(${tsCol}) mx FROM ${table}`).get();
    console.log(" ts range:", r.mn, r.mx, r.mn ? day(Number(r.mn)) + " .. " + day(Number(r.mx)) : "");
    const rows = db.prepare(`SELECT ${tsCol} ts FROM ${table} LIMIT 400000`).all();
    let weekend = 0, outside = 0, badAlign = 0;
    const days = new Set();
    for (const x of rows) { const ts = Number(x.ts); days.add(day(ts)); if (dow(ts) === 0 || dow(ts) === 6) weekend++; const m = mins(ts); if (m < 660 || m >= 900) outside++; if (ts % 60 !== 0) badAlign++; }
    console.log(" distinct NPT days:", days.size, [...days].sort().slice(-20).join(" "));
    console.log(" weekend rows:", weekend, "outside-session rows:", outside, "not-min-aligned:", badAlign);
  }
  if (cols.includes("open") && cols.includes("high")) {
    const bad = db.prepare(`SELECT count(*) n FROM ${table} WHERE open IS NULL OR high IS NULL OR low IS NULL OR close IS NULL OR open<=0 OR high<=0 OR low<=0 OR close<=0 OR high<low OR high<open OR high<close OR low>open OR low>close`).get().n;
    console.log(" badOHLC rows:", bad);
    const flat = db.prepare(`SELECT count(*) n FROM ${table} WHERE open=high AND high=low AND low=close`).get().n;
    console.log(" flat(all-equal) rows:", flat);
  }
  if (cols.includes("trade_date") || cols.includes("tradeDate")) {
    const c = cols.includes("trade_date") ? "trade_date" : "tradeDate";
    const r = db.prepare(`SELECT min(${c}) mn, max(${c}) mx, count(DISTINCT ${c}) d FROM ${table}`).get();
    console.log(" date range:", r.mn, r.mx, "distinct:", r.d);
    const rows = db.prepare(`SELECT DISTINCT ${c} d FROM ${table}`).all().map(x => x.d);
    let wk = 0; for (const d of rows) { const wd = new Date(d + "T12:00:00Z").getUTCDay(); if (wd === 0 || wd === 6) wk++; }
    console.log(" weekend distinct dates:", wk, rows.filter(d => { const wd = new Date(d + "T12:00:00Z").getUTCDay(); return wd === 0 || wd === 6; }).slice(0, 10).join(" "));
  }
  db.close();
}
auditDb("data/darisir.db", "intraday_candles", "ts", { symbolCol: "symbol" });
auditDb("data/chart.db", "ohlcv_daily", null, { symbolCol: "symbol" });
console.log("\n== resampled file ==");
try { const db = new Database("data/resampled-intraday.db", { readonly: true }); console.log(" rows:", db.prepare("SELECT count(*) n FROM resampled_candles").get().n); console.log(" intervals:", db.prepare("SELECT interval_min, count(*) n, count(DISTINCT symbol) s FROM resampled_candles GROUP BY interval_min").all()); db.close(); } catch (e) { console.log(" ", e.message); }
