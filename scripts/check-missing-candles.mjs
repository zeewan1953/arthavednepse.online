// Check every stored stock symbol against the NEPSE INDEX trading calendar.
// A "gap" is a trading day present in the index calendar that is missing for
// a symbol, but only on/after that symbol's first stored bar (so newly listed
// symbols are not flagged). Flat zero-volume bars are also reported.
import Database from "better-sqlite3";

const db = new Database("data/chart.db", { readonly: true });
const refDays = db
  .prepare("SELECT trade_date FROM ohlcv_daily WHERE symbol='NEPSE INDEX' ORDER BY trade_date")
  .all()
  .map((r) => r.trade_date);

const symbols = db
  .prepare("SELECT symbol, name FROM symbols WHERE kind='stock' AND listed IN (1,TRUE) ORDER BY symbol")
  .all();

let totalGaps = 0;
let noDataCount = 0;
const report = [];
for (const s of symbols) {
  const rows = db
    .prepare("SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol=? ORDER BY trade_date")
    .all(s.symbol);
  if (!rows.length) {
    report.push({ symbol: s.symbol, issue: "no_data" });
    noDataCount += 1;
    continue;
  }
  const have = new Set(rows.map((r) => r.trade_date));
  const first = rows[0].trade_date;
  const last = rows[rows.length - 1].trade_date;
  // Only flag isolated gaps: a reference trading day that is missing but
  // the symbol traded on the previous and the next reference day. Those are
  // real data holes, not illiquid/no-trade days or end of listing.
  const refIdx = refDays.indexOf(first);
  const start = refIdx >= 0 ? refIdx : 0;
  const isolated = [];
  for (let i = start + 1; i < refDays.length - 1; i++) {
    const d = refDays[i];
    if (d < first || d > last) continue;
    if (have.has(d)) continue;
    // previous and next stored bars within 3 reference days
    let prevOk = false, nextOk = false;
    for (let j = i - 1; j >= Math.max(start, i - 3); j--) if (have.has(refDays[j])) { prevOk = true; break; }
    for (let j = i + 1; j <= Math.min(refDays.length - 1, i + 3); j++) if (have.has(refDays[j])) { nextOk = true; break; }
    if (prevOk && nextOk) isolated.push(d);
  }
  const flat = rows.filter(
    (r) => r.open === r.high && r.high === r.low && r.low === r.close && !(Number(r.volume) > 0),
  );
  if (isolated.length || flat.length) {
    report.push({
      symbol: s.symbol,
      name: s.name,
      firstBar: first,
      lastBar: last,
      bars: rows.length,
      isolatedMissingCount: isolated.length,
      isolatedMissing: isolated.slice(0, 12),
      flatZeroVolume: flat.length,
    });
    totalGaps += isolated.length;
  }
}

console.log("Reference trading days:", refDays.length);
console.log("Symbols checked:", symbols.length);
console.log("Symbols with gaps/flat bars:", report.length);
console.log("No-data (delisted/never traded) symbols:", noDataCount);
console.log("Total isolated (true) gaps:", totalGaps);
console.log(JSON.stringify(report.slice(0, 40), null, 2));
if (report.length > 40) console.log("... and", report.length - 40, "more (see full list by removing slice)");
db.close();
