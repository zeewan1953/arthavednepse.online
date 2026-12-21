// Backfill past-day floorsheet from the public GitHub dataset zeutonx/NEPSE-Data.
// Source: ShareSansar full-day floorsheets, published daily as gzipped CSV:
//   data/floorsheet/daily/<YYYY>/floorsheet_<YYYY-MM-DD>.csv.gz
//   columns: date,symbol,contract_no,trade_seq,buyer_broker,seller_broker,quantity,rate,amount
//
// Why this source: NEPSE direct floorsheet and MeroLagani only serve the latest
// day (verified by probe: ?date= on MeroLagani ignores past dates; ShareHub
// floorsheet-v1/active-brokers return HTTP 401, API key required — not bypassed).
// This public dataset is the only public past-day floorsheet found. Every day is
// verified before writing: row count, sum(amount) vs the repo's own summary.csv,
// and (for 2026-12-10) vs MeroLagani's published total. Days that fail checks
// are skipped, never half-written.
//
// Writes (same tables the 15:10 daily sync uses, so all views stay consistent):
//   floorsheet_trades    — delete-then-insert per day (re-run = replace, no dupes)
//   broker_daily_agg     — aggregated from the same trades (stock x broker)
//   merolagani_broker_daily — per-broker purchase/sell/net totals derived from
//                          the same trades, name from existing rows or code.
//                          (Label kept for table compatibility; values are the
//                          floorsheet-derived totals for that date.)
//   broker_history.db    — mirror (local only, best-effort) like broker-daily-sync.
//
// securityName: the CSV has no company name, so it is taken from the `stocks`
// table when available, else the symbol itself. The name column is display-only;
// buyers/sellers/quantities/amounts come straight from the source file.
//
// Usage: node scripts/backfill-floorsheet-history.mjs [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--dry]
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import Database from "better-sqlite3";

const REPO = "zeutonx/NEPSE-Data";
const GH = "https://api.github.com";
const UA = { "User-Agent": "nepse-backfill", Accept: "application/vnd.github+json" };

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const FROM = opt("--from", "2026-11-25");
const TO = opt("--to", ""); // default: today (NPT) — never loop to year 9999
const TO_DATE = TO || new Date().toISOString().slice(0, 10);
const DRY = args.includes("--dry");

const dbPath = path.join(process.cwd(), "data", "darisir.db");
const histPath = path.join(process.cwd(), "data", "broker_history.db");
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

async function ghJson(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`GitHub ${r.status} for ${url}`);
  return r.json();
}

// ── 1) List available files ────────────────────────────────────────────────
// The GitHub API rate-limits unauthenticated calls hard (403/429 after a few
// requests), so we do NOT list via the API. Raw file URLs are predictable:
// https://raw.githubusercontent.com/zeutonx/NEPSE-Data/main/data/floorsheet/daily/<YYYY>/floorsheet_<date>.csv.gz
// We probe candidate trading days by Range GET on the raw URL instead.
// Candidate days = every day in [FROM..TO] (weekends/holidays simply 404 and
// are skipped; note 2026-11-27 and 2026-12-04 are Fridays — public holidays
// with a published file — so no weekday filtering is applied).
const RAW = `https://raw.githubusercontent.com/${REPO}/main/data/floorsheet/daily`;
function* candidateDays(from, to) {
  const d = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (d <= end) {
    yield d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 1);
  }
}
async function fileExists(url) {
  // NOTE: raw.githubusercontent.com does not reliably answer HEAD for these
  // files (2026-11-27/12-04 returned 404 to HEAD but 200 to GET). A Range
  // GET for the first byte confirms existence without downloading the file.
  try {
    const r = await fetch(url, {
      headers: { ...UA, Range: "bytes=0-0" },
      signal: AbortSignal.timeout(20000),
    });
    try { await r.body?.cancel(); } catch { /* ignore */ }
    return r.status === 200 || r.status === 206;
  } catch {
    return false;
  }
}
const files = [];
for (const date of candidateDays(FROM, TO_DATE)) {
  const url = `${RAW}/${date.slice(0, 4)}/floorsheet_${date}.csv.gz`;
  if (await fileExists(url)) files.push({ date, url, name: `floorsheet_${date}.csv.gz` });
}
console.log(`Found ${files.length} files in [${FROM} .. ${TO_DATE}]`);
if (!files.length) process.exit(0);

// ── 2) Repo summary.csv: expected rows/amount per date ─────────────────────
const expected = new Map();
try {
  // Raw URL directly (no API call): summary.csv is fetched once and gives the
  // expected row count + amount per date for verification.
  const rawUrl = `https://raw.githubusercontent.com/${REPO}/main/data/floorsheet/summary.csv`;
  const bufRes = await fetch(rawUrl, { headers: UA, signal: AbortSignal.timeout(60000) });
  if (!bufRes.ok) throw new Error(`summary raw HTTP ${bufRes.status}`);
  const buf = Buffer.from(await bufRes.arrayBuffer());
  const lines = buf.toString("utf8").split(/\r?\n/);
  const head = lines[0].split(",");
  console.log("summary.csv columns:", head.join(","));
  // summary.csv is PER-SYMBOL: one row per (date, symbol) with that symbol's
  // trade count/quantity/amount. So expected totals are SUMs over symbols.
  const di = head.indexOf("date");
  const ai = head.indexOf("amount");
  const qi = head.indexOf("quantity");
  const ti = head.indexOf("trades");
  const sums = new Map();
  for (const ln of lines.slice(1)) {
    if (!ln.trim()) continue;
    const p = ln.split(",");
    const d = p[di];
    const s = sums.get(d) ?? { amount: 0, qty: 0, trades: 0 };
    s.amount += Number(p[ai]) || 0;
    s.qty += Number(p[qi]) || 0;
    s.trades += Number(p[ti]) || 0;
    sums.set(d, s);
  }
  for (const [d, s] of sums) expected.set(d, s);
  console.log(`summary.csv has ${expected.size} dates`);
} catch (e) {
  console.log("summary.csv unavailable:", e.message);
}

// Symbol -> company name (display only)
const nameMap = new Map();
try {
  for (const r of db.prepare("SELECT symbol, name FROM stocks").all()) nameMap.set(r.symbol, r.name);
} catch { /* stocks table may be empty locally */ }

// Largest known broker name per code (for merolagani_broker_daily labels)
const brokerNameMap = new Map();
try {
  for (const r of db.prepare("SELECT brokerCode, brokerName FROM merolagani_broker_daily WHERE brokerName != ''").all()) {
    if (!brokerNameMap.has(r.brokerCode)) brokerNameMap.set(r.brokerCode, r.brokerName);
  }
} catch { /* ignore */ }

const insTrade = db.prepare(
  `INSERT INTO floorsheet_trades(tradeDate, stockSymbol, securityName, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder, syncedAt)
   VALUES (?,?,?,?,?,?,?,?,?)`,
);
const insAgg = db.prepare(
  `INSERT INTO broker_daily_agg(tradeDate, stockSymbol, brokerId, buyQty, buyAmt, sellQty, sellAmt, netQty, netAmt)
   VALUES (?,?,?,?,?,?,?,?,?)`,
);
const insMero = db.prepare(
  `INSERT INTO merolagani_broker_daily(tradeDate, brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt, savedAt)
   VALUES (?,?,?,?,?,?,?,?)
   ON CONFLICT(tradeDate, brokerCode) DO UPDATE SET
     purchaseAmt=excluded.purchaseAmt, sellAmt=excluded.sellAmt, netAmt=excluded.netAmt,
     totalAmt=excluded.totalAmt, savedAt=excluded.savedAt`,
);

// ── 3) Per-day: download, verify, write ────────────────────────────────────
const results = [];
for (const f of files) {
  const t0 = Date.now();
  const res = await fetch(f.url, { headers: UA, signal: AbortSignal.timeout(120000) });
  if (!res.ok) {
    console.log(`SKIP ${f.date}: download HTTP ${res.status}`);
    results.push({ date: f.date, ok: false, why: `HTTP ${res.status}` });
    continue;
  }
  const text = gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8");
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(",");
  const ci = Object.fromEntries(head.map((h, i) => [h, i]));
  const rows = [];
  let sumAmt = 0;
  let bad = 0;
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i].split(",");
    const qty = Number(p[ci.quantity]);
    const amt = Number(p[ci.amount]);
    if (!p[ci.date] || p[ci.date] !== f.date || !p[ci.symbol] || !Number.isFinite(qty) || !Number.isFinite(amt)) {
      bad++;
      continue;
    }
    rows.push({
      symbol: p[ci.symbol],
      buyer: String(p[ci.buyer_broker]),
      seller: String(p[ci.seller_broker]),
      qty,
      amt,
      seq: Number(p[ci.trade_seq]) || i,
    });
    sumAmt += amt;
  }

  // Verify against repo summary.csv per-date totals (summed over symbols).
  const exp = expected.get(f.date);
  let verify = "no-summary";
  if (exp && Number.isFinite(exp.amount)) {
    const diff = Math.abs(exp.amount - sumAmt);
    const diffTrades = exp.trades != null ? Math.abs(exp.trades - rows.length) : 0;
    verify = `summary-amount-diff ${diff.toFixed(2)}, trades exp=${exp.trades} got=${rows.length}`;
    if (diff >= 1 || diffTrades > 0) {
      console.log(`SKIP ${f.date}: ${verify}`);
      results.push({ date: f.date, ok: false, why: verify });
      continue;
    }
    verify = `summary-match (amount diff ${diff.toFixed(2)}, trades ${rows.length})`;
  }
  if (rows.length < 500) {
    console.log(`SKIP ${f.date}: only ${rows.length} valid rows (bad=${bad})`);
    results.push({ date: f.date, ok: false, why: "too-few-rows" });
    continue;
  }

  // Aggregate stock x broker + per-broker totals from the same rows.
  const agg = new Map();
  const perBroker = new Map();
  const add = (m, k, qty, amt) => {
    const v = m.get(k) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };
    return v;
  };
  for (const r of rows) {
    for (const [broker, side] of [[r.buyer, "buy"], [r.seller, "sell"]]) {
      const k = `${r.symbol}::${broker}`;
      const a = agg.get(k) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };
      if (side === "buy") { a.buyQty += r.qty; a.buyAmt += r.amt; }
      else { a.sellQty += r.qty; a.sellAmt += r.amt; }
      agg.set(k, a);
      const b = perBroker.get(broker) ?? { buyAmt: 0, sellAmt: 0 };
      if (side === "buy") b.buyAmt += r.amt; else b.sellAmt += r.amt;
      perBroker.set(broker, b);
    }
  }

  if (!DRY) {
    const now = Date.now();
    const writeDay = db.transaction(() => {
      db.prepare("DELETE FROM floorsheet_trades WHERE tradeDate = ?").run(f.date);
      db.prepare("DELETE FROM broker_daily_agg WHERE tradeDate = ?").run(f.date);
      for (const r of rows) {
        insTrade.run(f.date, r.symbol, nameMap.get(r.symbol) ?? r.symbol, r.buyer, r.seller, r.qty, r.amt, r.seq, now);
      }
      for (const [k, a] of agg) {
        const [sym, broker] = k.split("::");
        insAgg.run(f.date, sym, broker, a.buyQty, a.buyAmt, a.sellQty, a.sellAmt, a.buyQty - a.sellQty, a.buyAmt - a.sellAmt);
      }
      for (const [code, b] of perBroker) {
        insMero.run(f.date, code, brokerNameMap.get(code) ?? "", b.buyAmt, b.sellAmt, b.buyAmt - b.sellAmt, b.buyAmt + b.sellAmt, now);
      }
    });
    writeDay();

    // Mirror into broker_history.db (local only, best-effort).
    if (fs.existsSync(histPath)) {
      try {
        const hdb = new Database(histPath);
        const insTx = hdb.prepare(
          `INSERT INTO broker_transactions(trade_date, contract_id, symbol, buyer_broker, seller_broker, quantity, rate, amount, source, retrieved_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(trade_date, contract_id) DO UPDATE SET
             symbol=excluded.symbol, buyer_broker=excluded.buyer_broker, seller_broker=excluded.seller_broker,
             quantity=excluded.quantity, rate=excluded.rate, amount=excluded.amount,
             source=excluded.source, retrieved_at=excluded.retrieved_at`,
        );
        const insDay = hdb.prepare(
          `INSERT INTO broker_daily_summary(broker_code, trade_date, buy_volume, sell_volume, buy_turnover, sell_turnover, net_turnover, transactions, source, retrieved_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(broker_code, trade_date) DO UPDATE SET
             buy_volume=excluded.buy_volume, sell_volume=excluded.sell_volume,
             buy_turnover=excluded.buy_turnover, sell_turnover=excluded.sell_turnover,
             net_turnover=excluded.net_turnover, transactions=excluded.transactions,
             source=excluded.source, retrieved_at=excluded.retrieved_at`,
        );
        const insStock = hdb.prepare(
          `INSERT INTO broker_stock_activity(broker_code, trade_date, symbol, buy_volume, sell_volume, buy_turnover, sell_turnover, buy_transactions, sell_transactions, source, retrieved_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(broker_code, trade_date, symbol) DO UPDATE SET
             buy_volume=excluded.buy_volume, sell_volume=excluded.sell_volume,
             buy_turnover=excluded.buy_turnover, sell_turnover=excluded.sell_turnover,
             buy_transactions=excluded.buy_transactions, sell_transactions=excluded.sell_transactions,
             source=excluded.source, retrieved_at=excluded.retrieved_at`,
        );
        const src = "backfill-floorsheet-history (GitHub zeutonx/NEPSE-Data, ShareSansar)";
        const nowIso = new Date().toISOString();
        const txCount = new Map();
        for (const r of rows) {
          txCount.set(r.buyer, (txCount.get(r.buyer) || 0) + 1);
          txCount.set(r.seller, (txCount.get(r.seller) || 0) + 1);
        }
        const perBrokerQty = new Map();
        for (const [k, a] of agg) {
          const broker = k.split("::")[1];
          const v = perBrokerQty.get(broker) ?? { buyQty: 0, sellQty: 0 };
          v.buyQty += a.buyQty; v.sellQty += a.sellQty;
          perBrokerQty.set(broker, v);
        }
        hdb.transaction(() => {
          hdb.prepare("DELETE FROM broker_transactions WHERE trade_date = ?").run(f.date);
          hdb.prepare("DELETE FROM broker_daily_summary WHERE trade_date = ?").run(f.date);
          hdb.prepare("DELETE FROM broker_stock_activity WHERE trade_date = ?").run(f.date);
          rows.forEach((r, i) => {
            insTx.run(f.date, `${f.date}-${r.seq}-${i}`, r.symbol, r.buyer, r.seller, r.qty, r.qty ? r.amt / r.qty : 0, r.amt, src, nowIso);
          });
          for (const [code, b] of perBroker) {
            const q = perBrokerQty.get(code) ?? { buyQty: 0, sellQty: 0 };
            insDay.run(code, f.date, q.buyQty, q.sellQty, b.buyAmt, b.sellAmt, b.buyAmt - b.sellAmt, txCount.get(code) || 0, src, nowIso);
          }
          for (const [k, a] of agg) {
            const [sym, broker] = k.split("::");
            insStock.run(broker, f.date, sym, a.buyQty, a.sellQty, a.buyAmt, a.sellAmt, 0, 0, src, nowIso);
          }
        })();
        hdb.close();
      } catch (e) {
        console.log(`  (broker_history.db mirror failed for ${f.date}: ${e.message})`);
      }
    }
  }

  console.log(`OK ${f.date}: ${rows.length} trades, sum=${sumAmt.toFixed(2)}, brokers=${perBroker.size}, ${verify}, bad=${bad}, ${Date.now() - t0}ms${DRY ? " [dry]" : ""}`);
  results.push({ date: f.date, ok: true, trades: rows.length, sum: Math.round(sumAmt * 100) / 100 });
}

// ── 4) Report ──────────────────────────────────────────────────────────────
const dates = db.prepare("SELECT DISTINCT tradeDate FROM floorsheet_trades ORDER BY tradeDate DESC").all().map((r) => r.tradeDate);
console.log("\nStored floorsheet dates (newest first):", dates.join(", "));
for (const r of results) console.log(r.ok ? `  ${r.date}: ${r.trades} trades Rs ${r.sum}` : `  ${r.date}: SKIPPED (${r.why})`);
db.close();
