import "server-only";
import path from "node:path";
import { TRADING_DAYS } from "@/lib/trading-constants";
import type { Database as SqliteDb } from "better-sqlite3";

/**
 * Read-only access to the isolated broker database (data/broker_history.db).
 *
 * This module never opens data/darisir.db or data/chart.db. It is a new,
 * separate layer so the existing broker pages can later read ShareHub broker
 * data without changing their own tables.
 */

let db: SqliteDb | null = null;

async function open(): Promise<SqliteDb | null> {
  if (db) return db;
  const fs = await import("node:fs");
  let file = path.join(process.cwd(), "data", "broker_history.db");
  if (process.env.VERCEL === "1") {
    file = "/tmp/broker_history.db";
    const seedPath = path.join(process.cwd(), "seed", "broker_history.db");
    const seedGz = path.join(process.cwd(), "seed", "broker_history.db.gz");
    if (!fs.existsSync(file) && fs.existsSync(seedPath)) fs.cpSync(seedPath, file);
    else if (!fs.existsSync(file) && fs.existsSync(seedGz)) {
      const { gunzipSync } = require("node:zlib");
      fs.writeFileSync(file, gunzipSync(fs.readFileSync(seedGz)));
    }
  }
  if (!file || !fs.existsSync(file)) return null;
  const Database = (await import("better-sqlite3")).default;
  db = new Database(file, { readonly: process.env.VERCEL !== "1", fileMustExist: true });
  // Perf indexes (idempotent). This DB previously had none — a buyer-broker
  // lookup scanned all 496,775 rows (~800 ms). Locally the file is writable;
  // on Vercel the /tmp copy is writable too, so creating them always works
  // but readonly local files simply skip them via try/catch.
  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_bt_symbol_date ON broker_transactions(symbol, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bt_buyer ON broker_transactions(buyer_broker, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bt_seller ON broker_transactions(seller_broker, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bsa_broker_symbol_date ON broker_stock_activity(broker_code, symbol, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bsa_symbol_date ON broker_stock_activity(symbol, trade_date DESC);
      CREATE INDEX IF NOT EXISTS idx_bds_broker_date ON broker_daily_summary(broker_code, trade_date DESC);
    `);
  } catch { /* readonly file — indexes already applied by scripts/add-perf-indexes.py */ }
  return db;
}

export type BrokerRow = {
  code: string;
  name: string;
  tmsUrl: string | null;
  website: string | null;
  address: string | null;
  contacts: unknown[];
};

export async function listBrokers(): Promise<BrokerRow[]> {
  const conn = await open();
  if (!conn) return [];
  const rows = conn
    .prepare("SELECT code, name, tms_url, website, address, contacts FROM brokers ORDER BY CAST(code AS INTEGER)")
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    code: String(r.code),
    name: String(r.name ?? ""),
    tmsUrl: (r.tms_url as string) ?? null,
    website: (r.website as string) ?? null,
    address: (r.address as string) ?? null,
    contacts: r.contacts ? JSON.parse(String(r.contacts)) : [],
  }));
}

export async function brokerDailySummary(date?: string) {
  const conn = await open();
  if (!conn) return { date: date ?? null, available: false, rows: [] };
  const latest = date ?? (conn.prepare("SELECT MAX(trade_date) d FROM broker_daily_summary").get() as { d: string | null }).d;
  if (!latest) return { date: null, available: false, rows: [] };
  const rows = conn
    .prepare(`SELECT broker_code, buy_volume, sell_volume, buy_turnover, sell_turnover, net_turnover, transactions
      FROM broker_daily_summary WHERE trade_date=? ORDER BY net_turnover DESC`)
    .all(latest) as Array<Record<string, unknown>>;
  return { date: latest, available: true, rows };
}

export async function brokerStockActivity(symbol?: string, date?: string) {
  const conn = await open();
  if (!conn) return { date: date ?? null, available: false, rows: [] };
  const latest = date ?? (conn.prepare("SELECT MAX(trade_date) d FROM broker_stock_activity").get() as { d: string | null }).d;
  if (!latest) return { date: null, available: false, rows: [] };
  const base = symbol
    ? "SELECT broker_code, symbol, buy_volume, sell_volume, buy_turnover, sell_turnover, buy_transactions, sell_transactions FROM broker_stock_activity WHERE trade_date=? AND symbol=? ORDER BY buy_turnover DESC"
    : "SELECT broker_code, symbol, buy_volume, sell_volume, buy_turnover, sell_turnover, buy_transactions, sell_transactions FROM broker_stock_activity WHERE trade_date=? ORDER BY buy_turnover DESC";
  const rows = (symbol ? conn.prepare(base).all(latest, symbol) : conn.prepare(base).all(latest)) as Array<Record<string, unknown>>;
  return { date: latest, available: rows.length > 0, rows };
}

export async function brokerHistoryStatus(): Promise<{
  available: boolean;
  brokers: number;
  dailySummaries: number;
  stockActivity: number;
  transactions: number;
  blocked: Array<{ url: string; status: number; note: string | null; at: string }>;
  lastRun: string | null;
}> {
  const conn = await open();
  if (!conn) {
    return {
      available: false,
      brokers: 0,
      dailySummaries: 0,
      stockActivity: 0,
      transactions: 0,
      blocked: [],
      lastRun: null,
    };
  }
  const count = (table: string) =>
    Number((conn.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
  const blocked = conn
    .prepare("SELECT url, http_status, note, at FROM access_checks WHERE available = 0 ORDER BY at DESC LIMIT 20")
    .all() as Array<Record<string, unknown>>;
  const meta = conn.prepare("SELECT value FROM source_metadata WHERE key = 'last_run'").get() as
    | { value?: string }
    | undefined;

  return {
    available: true,
    brokers: count("brokers"),
    dailySummaries: count("broker_daily_summary"),
    stockActivity: count("broker_stock_activity"),
    transactions: count("broker_transactions"),
    blocked: blocked.map((b) => ({
      url: String(b.url),
      status: Number(b.http_status),
      note: (b.note as string) ?? null,
      at: String(b.at),
    })),
    lastRun: meta?.value ?? null,
  };
}


export async function favoriteRangeDates(range: string): Promise<string[]> {
  const conn = await open();
  if (!conn) return [];
  const n = TRADING_DAYS[range] ?? 1;
  const rows = conn
    .prepare("SELECT DISTINCT trade_date FROM broker_transactions ORDER BY trade_date DESC")
    .all() as Array<{ trade_date: string }>;
  return rows.slice(0, Math.min(n, rows.length)).map((r) => r.trade_date);
}

export type FavoriteBrokerTop = {
  code: string;
  name: string;
  topStocks: { symbol: string; buyQty: number; buyAmt: number }[];
};

export async function favoriteBrokerTopStocks(range: string): Promise<{
  from: string | null;
  to: string | null;
  brokers: FavoriteBrokerTop[];
}> {
  const conn = await open();
  if (!conn) return { from: null, to: null, brokers: [] };
  const dates = await favoriteRangeDates(range);
  if (!dates.length) return { from: null, to: null, brokers: [] };
  const placeholders = dates.map(() => "?").join(",");
  const brokers = await listBrokers();
  const nameMap = new Map(brokers.map((b) => [b.code, b.name]));
  const rows = conn
    .prepare(
      `SELECT buyer_broker, symbol, SUM(quantity) AS q, SUM(amount) AS a FROM broker_transactions WHERE trade_date IN (${placeholders}) AND buyer_broker IS NOT NULL AND symbol IS NOT NULL GROUP BY buyer_broker, symbol`,
    )
    .all(...dates) as Array<Record<string, unknown>>;
  const byBroker = new Map<string, { symbol: string; buyQty: number; buyAmt: number }[]>();
  for (const r of rows) {
    const code = String(r.buyer_broker);
    if (!byBroker.has(code)) byBroker.set(code, []);
    byBroker.get(code)!.push({ symbol: String(r.symbol), buyQty: Number(r.q) || 0, buyAmt: Number(r.a) || 0 });
  }
  const out: FavoriteBrokerTop[] = brokers.map((b) => {
    const list = (byBroker.get(b.code) || []).sort((x, y) => y.buyQty - x.buyQty).slice(0, 5);
    return { code: b.code, name: b.name, topStocks: list };
  });
  for (const [code, list] of byBroker) {
    if (!nameMap.has(code)) {
      out.push({ code, name: `Broker ${code}`, topStocks: list.sort((x, y) => y.buyQty - x.buyQty).slice(0, 5) });
    }
  }
  out.sort((a, b) => Number(a.code) - Number(b.code) || a.code.localeCompare(b.code));
  return { from: dates[dates.length - 1], to: dates[0], brokers: out };
}

export type FavoriteStockBroker = { code: string; name: string; buyQty: number; buyAmt: number };

export async function favoriteStockBrokers(symbol: string, range: string): Promise<{
  symbol: string;
  from: string | null;
  to: string | null;
  brokers: FavoriteStockBroker[];
}> {
  const conn = await open();
  if (!conn) return { symbol, from: null, to: null, brokers: [] };
  const dates = await favoriteRangeDates(range);
  if (!dates.length) return { symbol, from: null, to: null, brokers: [] };
  const placeholders = dates.map(() => "?").join(",");
  const brokers = await listBrokers();
  const nameMap = new Map(brokers.map((b) => [b.code, b.name]));
  const rows = conn
    .prepare(
      `SELECT buyer_broker, SUM(quantity) AS q, SUM(amount) AS a FROM broker_transactions WHERE trade_date IN (${placeholders}) AND symbol = ? AND buyer_broker IS NOT NULL GROUP BY buyer_broker`,
    )
    .all(...dates, symbol) as Array<Record<string, unknown>>;
  const out: FavoriteStockBroker[] = rows
    .map((r) => ({
      code: String(r.buyer_broker),
      name: nameMap.get(String(r.buyer_broker)) ?? `Broker ${r.buyer_broker}`,
      buyQty: Number(r.q) || 0,
      buyAmt: Number(r.a) || 0,
    }))
    .sort((a, b) => b.buyQty - a.buyQty);
  return { symbol, from: dates[dates.length - 1], to: dates[0], brokers: out };
}
