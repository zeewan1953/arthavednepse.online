import Database from "better-sqlite3";
const db = new Database("data/historical_market.db", { readonly: true, fileMustExist: true });
const q = (sql, ...p) => db.prepare(sql).get(...p);
console.log("symbols table:", q("SELECT COUNT(*) n FROM symbols"));
try { console.log("verification rows:", q("SELECT COUNT(*) n, SUM(match) m, SUM(server_total_items=0) z FROM symbol_verification")); } catch (e) { console.log("no symbol_verification:", e.message); }
console.log("ohlcv2 jobs:", q("SELECT status, COUNT(*) n FROM collection_jobs WHERE job='ohlcv2' GROUP BY status"));
console.log("ohlcv2 rows_saved sum:", q("SELECT COALESCE(SUM(rows_saved),0) s FROM collection_jobs WHERE job='ohlcv2'"));
console.log("ohlcv total:", q("SELECT COUNT(*) n, COUNT(DISTINCT symbol) sym, MIN(date) mn, MAX(date) mx FROM historical_ohlcv"));
console.log("jobs not ok sample:");
for (const r of db.prepare("SELECT subject,cursor_page,total_pages,rows_saved,status,last_error FROM collection_jobs WHERE job='ohlcv2' AND status!='ok' LIMIT 20").all()) console.log(" ", r);
console.log("verification mismatch sample:");
try { for (const r of db.prepare("SELECT symbol,server_total_items,db_rows,db_min_date,db_max_date FROM symbol_verification WHERE match=0 LIMIT 20").all()) console.log(" ", r); } catch {}
console.log("integrity:", q("PRAGMA integrity_check"));
db.close();
